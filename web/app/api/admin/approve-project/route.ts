import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createWalletClient, http, keccak256, publicActions, toHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { verifyUser } from "@/lib/auth";
import { AdminApproveSchema } from "@/lib/schemas";
import { activeChain } from "@/utils/network";

export const dynamic = 'force-dynamic';

class BlockchainTransactionError extends Error {
  constructor(message = "Blockchain transaction failed") {
    super(message);
    this.name = "BlockchainTransactionError";
  }
}

async function recordApprovalTxHash(projectId: string, reviewerId: string, reviewedAt: string): Promise<string> {
  const attestationHash = keccak256(
    toHex(JSON.stringify({ project_id: projectId, status: "open", reviewer_id: reviewerId, reviewed_at: reviewedAt }))
  );

  const rawAdminKey = process.env.ADMIN_PRIVATE_KEY;
  const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL;
  const hasValidAdminKey = Boolean(rawAdminKey && /^(0x)?[a-fA-F0-9]{64}$/.test(rawAdminKey));

  if (hasValidAdminKey) {
    try {
      const account = privateKeyToAccount(`0x${rawAdminKey!.replace(/^0x/, "")}`);
      const client = createWalletClient({
        account,
        chain: activeChain,
        transport: http(rpcUrl || "https://polygon-amoy-bor-rpc.publicnode.com"),
      }).extend(publicActions);

      const txHash = await client.sendTransaction({
        to: account.address,
        value: BigInt(0),
        data: attestationHash,
      });
      const receipt = await client.waitForTransactionReceipt({ hash: txHash });
      if (receipt.status !== "success") {
        throw new Error("On-chain approval attestation transaction reverted");
      }
      return txHash;
    } catch (rpcErr) {
      console.error("On-chain approval attestation failed:", rpcErr);
      throw new BlockchainTransactionError();
    }
  }

  return attestationHash;
}

export async function POST(request: Request) {
  const verifiedUserId = await verifyUser(request);
  if (!verifiedUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  const supabase = createClient(supabaseUrl, supabaseKey);

  try {
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', verifiedUserId)
      .maybeSingle();

    if (profileError) {
      throw profileError;
    }

    if (!profile || (profile.role !== 'admin' && profile.role !== 'ict_head')) {
      return NextResponse.json({ error: "Forbidden: Not an admin" }, { status: 403 });
    }

    const rawBody = await request.json();
    const parseResult = AdminApproveSchema.safeParse(rawBody);

    if (!parseResult.success) {
      return NextResponse.json({ error: "Invalid data", details: parseResult.error.issues }, { status: 400 });
    }

    const { project_id, status: action, reason, rejection_reason } = parseResult.data;

    let newStatus = "";
    const reviewedAt = new Date().toISOString();
    const updatePayload: Record<string, any> = {
      reviewer_id: verifiedUserId,
      reviewed_at: reviewedAt,
    };
    let txHash: string | null = null;

    if (action === "approve") {
      newStatus = "open";
      txHash = await recordApprovalTxHash(project_id, verifiedUserId, reviewedAt);
      updatePayload.status = newStatus;
      updatePayload.tx_hash = txHash;
    } else if (action === "reject") {
      newStatus = "rejected";
      updatePayload.status = newStatus;
      updatePayload.rejection_reason = (reason ?? rejection_reason ?? "").trim() || null;
    } else {
      return NextResponse.json({ error: "Invalid action. Must be 'approve' or 'reject'." }, { status: 400 });
    }

    // Update project status & audit fields only while pending_approval
    const { data: updatedRows, error: updateError } = await supabase
      .from("projects")
      .update(updatePayload)
      .eq("id", project_id)
      .eq("status", "pending_approval")
      .select("id");

    if (updateError) {
      throw updateError;
    }

    if (!updatedRows || updatedRows.length === 0) {
      const { data: existingProj } = await supabase
        .from("projects")
        .select("id, status")
        .eq("id", project_id)
        .single();

      if (!existingProj) {
        return NextResponse.json({ error: "Project not found" }, { status: 404 });
      }
      return NextResponse.json(
        { error: `Conflict: Project is currently '${existingProj.status}', not pending_approval` },
        { status: 409 }
      );
    }

    return NextResponse.json({
      success: true,
      newStatus,
      ...(txHash ? { tx_hash: txHash } : {}),
      ...(updatePayload.rejection_reason !== undefined ? { rejection_reason: updatePayload.rejection_reason } : {}),
      reviewer_id: verifiedUserId,
      reviewed_at: reviewedAt,
    }, { status: 200 });

  } catch (err: any) {
    if (err instanceof BlockchainTransactionError) {
      return NextResponse.json({ error: "Blockchain transaction failed" }, { status: 502 });
    }
    console.error("Admin Approve API Error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
