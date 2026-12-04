import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createWalletClient, http, parseEther, publicActions } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { verifyPaymongoSignature } from "@/lib/paymongo-webhook";
import { activeChain } from "@/utils/network";
import BlockBidTokenArtifact from "../../../../lib/BlockBidToken.json";

export const dynamic = "force-dynamic";

const ETH_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

interface PaymongoWebhookPayload {
  data?: {
    id?: string;
    attributes?: {
      type?: string;
      data?: {
        id?: string;
        attributes?: {
          amount?: number;
          remarks?: string | null;
          metadata?: {
            user_address?: string;
            phpb_amount?: string | number;
          } | null;
        };
      };
    };
  };
}

export async function POST(req: Request) {
  const webhookSecret = process.env.PAYMONGO_WEBHOOK_SECRET_KEY;
  if (!webhookSecret) {
    return NextResponse.json(
      { error: "Webhook verification is not configured" },
      { status: 503 },
    );
  }

  try {
    const rawBody = await req.text();
    const sigCheck = verifyPaymongoSignature(
      rawBody,
      req.headers.get("paymongo-signature"),
      webhookSecret,
    );
    if (!sigCheck.valid) {
      return NextResponse.json(
        { error: "Invalid webhook signature" },
        { status: 401 },
      );
    }

    let body: PaymongoWebhookPayload;
    try {
      body = JSON.parse(rawBody) as PaymongoWebhookPayload;
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }

    const eventType = body?.data?.attributes?.type;

    if (eventType === "link.payment.paid" || eventType === "payment.paid") {
      const resourceData = body?.data?.attributes?.data;
      const eventId = String(body?.data?.id || resourceData?.id || "").trim();
      if (!eventId) {
        return NextResponse.json({ error: "Missing webhook event ID" }, { status: 400 });
      }

      const amountPaid = Number(resourceData?.attributes?.amount) / 100;
      if (!Number.isFinite(amountPaid) || amountPaid <= 0) {
        return NextResponse.json({ error: "Invalid payment amount" }, { status: 400 });
      }

      let userWalletAddress = "";
      let amountToMint = amountPaid;

      if (eventType === "payment.paid") {
        const meta = resourceData?.attributes?.metadata;
        userWalletAddress =
          typeof meta?.user_address === "string" ? meta.user_address.trim() : "";
        amountToMint =
          meta?.phpb_amount !== undefined && meta?.phpb_amount !== null
            ? Number(meta.phpb_amount)
            : amountPaid;
      } else {
        const rawRemarks =
          typeof resourceData?.attributes?.remarks === "string"
            ? resourceData.attributes.remarks.trim()
            : "";
        userWalletAddress = rawRemarks;
        if (rawRemarks.includes("|")) {
          const parts = rawRemarks.split("|");
          userWalletAddress = parts[0].trim();
          amountToMint = Number(parts[1]);
        }
      }

      if (!ETH_ADDRESS_RE.test(userWalletAddress)) {
        return NextResponse.json(
          { error: "Invalid wallet address in payment payload" },
          { status: 400 },
        );
      }

      if (!Number.isFinite(amountToMint) || amountToMint <= 0 || amountToMint > amountPaid) {
        return NextResponse.json(
          { error: "Invalid mint amount in payment payload" },
          { status: 400 },
        );
      }

      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
      const supabaseKey =
        process.env.SUPABASE_SERVICE_ROLE_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
        "";
      const supabase = createClient(supabaseUrl, supabaseKey);

      const { error: insertError } = await supabase
        .from("processed_payment_webhooks")
        .insert({
          event_id: eventId,
          provider: "paymongo",
          wallet_address: userWalletAddress,
          amount: amountToMint,
        });

      if (insertError) {
        if (insertError.code === "23505") {
          return NextResponse.json({
            success: true,
            duplicate: true,
            message: "Event already processed",
          });
        }
        console.error("Failed to record PayMongo webhook event:", insertError);
        return NextResponse.json({ error: "Internal server error" }, { status: 500 });
      }

      const adminPrivateKey = process.env.ADMIN_PRIVATE_KEY;
      const contractAddress = process.env.NEXT_PUBLIC_PHPB_ADDRESS;
      const rpcUrl =
        process.env.NEXT_PUBLIC_RPC_URL || "https://polygon-amoy-bor-rpc.publicnode.com";

      if (adminPrivateKey && contractAddress) {
        let txHash: `0x${string}` | undefined;
        try {
          const account = privateKeyToAccount(`0x${adminPrivateKey.replace(/^0x/, "")}`);
          const client = createWalletClient({
            account,
            chain: activeChain,
            transport: http(rpcUrl),
          }).extend(publicActions);

          txHash = await client.writeContract({
            address: contractAddress as `0x${string}`,
            abi: BlockBidTokenArtifact.abi,
            functionName: "mint",
            args: [userWalletAddress as `0x${string}`, parseEther(amountToMint.toString())],
          });

          const receipt = await client.waitForTransactionReceipt({ hash: txHash });
          if (receipt.status !== "success") {
            await supabase.from("processed_payment_webhooks").delete().eq("event_id", eventId);
            console.error(`PayMongo mint transaction reverted for event ${eventId}: ${txHash}`);
            return NextResponse.json(
              { error: "Token minting failed on-chain" },
              { status: 502 },
            );
          }

          const { error: updateError } = await supabase
            .from("processed_payment_webhooks")
            .update({ tx_hash: txHash })
            .eq("event_id", eventId);

          if (updateError) {
            console.error("Failed to update processed_payment_webhooks tx_hash:", updateError);
          }

          return NextResponse.json({
            success: true,
            message: "Tokens minted",
            txHash,
          });
        } catch (mintError) {
          if (!txHash) {
            await supabase.from("processed_payment_webhooks").delete().eq("event_id", eventId);
          }
          console.error("PayMongo blockchain mint error:", mintError);
          return NextResponse.json({ error: "Token minting failed" }, { status: 502 });
        }
      }

      return NextResponse.json({
        success: true,
        message: "Simulated token mint (Missing env)",
      });
    }

    return NextResponse.json({
      success: true,
      message: `Webhook ignored (event type: ${eventType})`,
    });
  } catch (error) {
    console.error("PayMongo Webhook error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
