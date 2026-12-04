import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { isUserBanned, verifyUser } from "@/lib/auth";
import { actionRateLimiter } from "@/lib/rate-limit";
import { CheckoutSchema } from "@/lib/schemas";
import { computeTopUpBreakdown, sanitizeReturnTo } from "@/lib/topup-params";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const verifiedUserId = await verifyUser(req);
  if (!verifiedUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (actionRateLimiter) {
    const { success, limit, remaining, reset } = await actionRateLimiter.limit(
      `checkout_paymongo_${verifiedUserId}`,
    );
    if (!success) {
      return NextResponse.json(
        { error: "Too many checkout requests. Please try again later." },
        {
          status: 429,
          headers: {
            "X-RateLimit-Limit": limit.toString(),
            "X-RateLimit-Remaining": remaining.toString(),
            "X-RateLimit-Reset": reset.toString(),
          },
        },
      );
    }
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    "";
  const supabase = createClient(supabaseUrl, supabaseKey);

  try {
    if (await isUserBanned(supabase, verifiedUserId)) {
      return NextResponse.json(
        { error: "Forbidden: Account is banned" },
        { status: 403 },
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }

    const parseResult = CheckoutSchema.safeParse(rawBody);
    if (!parseResult.success) {
      return NextResponse.json(
        {
          error:
            "Minimum amount is 100 PHP and a valid payment payload with your Ethereum wallet address is required",
        },
        { status: 400 },
      );
    }

    const { amount, userAddress, method, paymentMethodId, returnTo } =
      parseResult.data;

    if (method === "card" && !paymentMethodId) {
      return NextResponse.json(
        { error: "A valid tokenized paymentMethodId is required for card payments" },
        { status: 400 },
      );
    }

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("wallet_address, nickname")
      .eq("id", verifiedUserId)
      .maybeSingle();

    if (profileError) {
      console.error("Supabase profile lookup error:", profileError);
      return NextResponse.json({ error: "Internal server error" }, { status: 500 });
    }

    if (
      !profile?.wallet_address ||
      profile.wallet_address.toLowerCase() !== userAddress.toLowerCase()
    ) {
      return NextResponse.json(
        { error: "Forbidden: Wallet address does not match your profile" },
        { status: 403 },
      );
    }

    const { amountCentavos } = computeTopUpBreakdown(amount);
    const safeReturnTo = sanitizeReturnTo(returnTo);
    const externalId = `${userAddress}|${amount}`;

    const paymongoSecretKey = process.env.PAYMONGO_SECRET_KEY;
    if (!paymongoSecretKey) {
      console.warn(
        "[WARNING] Missing PAYMONGO_SECRET_KEY in .env.local, returning mock URL",
      );
      return NextResponse.json({
        url: "https://links.paymongo.com/mock-payment-link-for-testing",
      });
    }

    const paymongoAuth = Buffer.from(`${paymongoSecretKey}:`).toString("base64");
    const paymongoHeaders = {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Basic ${paymongoAuth}`,
    };

    // Legacy path when no payment method is specified (preserves existing Links callers/tests)
    if (!method) {
      const response = await fetch("https://api.paymongo.com/v1/links", {
        method: "POST",
        headers: paymongoHeaders,
        body: JSON.stringify({
          data: {
            attributes: {
              amount: amountCentavos,
              description: `BlockBid Token Escrow Deposit (₱${amount} + 2.5% Processing Fee)`,
              remarks: externalId,
            },
          },
        }),
      });

      const data = await response.json();
      if (response.ok && data?.data?.attributes?.checkout_url) {
        return NextResponse.json({ url: data.data.attributes.checkout_url });
      }

      console.error("PayMongo API returned error:", data);
      return NextResponse.json({ error: "Payment gateway error" }, { status: 502 });
    }

    // PayMongo Payment Intents flow (Card client-tokenized & GCash redirect)
    const intentRes = await fetch("https://api.paymongo.com/v1/payment_intents", {
      method: "POST",
      headers: paymongoHeaders,
      body: JSON.stringify({
        data: {
          attributes: {
            amount: amountCentavos,
            payment_method_allowed: [method],
            currency: "PHP",
            description: `BlockBid Escrow Top-Up (₱${amount} PHPB + 2.5% Processing Fee)`,
            metadata: {
              user_address: userAddress,
              phpb_amount: String(amount),
            },
          },
        },
      }),
    });

    const intentData = await intentRes.json();
    const intentId: string | undefined = intentData?.data?.id;
    if (!intentRes.ok || !intentId) {
      console.error("PayMongo Payment Intent creation error:", intentData);
      return NextResponse.json({ error: "Payment gateway error" }, { status: 502 });
    }

    let resolvedPaymentMethodId = paymentMethodId;
    if (method === "gcash") {
      const pmRes = await fetch("https://api.paymongo.com/v1/payment_methods", {
        method: "POST",
        headers: paymongoHeaders,
        body: JSON.stringify({
          data: {
            attributes: {
              type: "gcash",
              billing: {
                name: profile.nickname || "BlockBid User",
              },
            },
          },
        }),
      });
      const pmData = await pmRes.json();
      resolvedPaymentMethodId = pmData?.data?.id;
      if (!pmRes.ok || !resolvedPaymentMethodId) {
        console.error("PayMongo GCash payment method creation error:", pmData);
        return NextResponse.json({ error: "Payment gateway error" }, { status: 502 });
      }
    }

    let origin = "http://localhost:3000";
    try {
      origin = new URL(req.url).origin;
    } catch {
      // Fallback to default origin
    }
    const returnUrl = `${origin}/dashboard/top-up?status=return&intent=${encodeURIComponent(intentId)}&amount=${encodeURIComponent(String(amount))}&returnTo=${encodeURIComponent(safeReturnTo)}`;

    const attachRes = await fetch(
      `https://api.paymongo.com/v1/payment_intents/${encodeURIComponent(intentId)}/attach`,
      {
        method: "POST",
        headers: paymongoHeaders,
        body: JSON.stringify({
          data: {
            attributes: {
              payment_method: resolvedPaymentMethodId,
              return_url: returnUrl,
            },
          },
        }),
      },
    );

    const attachData = await attachRes.json();
    if (!attachRes.ok || !attachData?.data?.attributes) {
      console.error("PayMongo Payment Intent attach error:", attachData);
      return NextResponse.json({ error: "Payment gateway error" }, { status: 502 });
    }

    const intentStatus = String(attachData.data.attributes.status || "");
    const redirectUrl: string | null =
      attachData.data.attributes.next_action?.redirect?.url ?? null;

    return NextResponse.json({
      status: intentStatus,
      url: redirectUrl,
      intentId,
    });
  } catch (error) {
    console.error("Checkout API error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

const INTENT_ID_RE = /^pi_[A-Za-z0-9_]+$/;

export async function GET(req: Request) {
  const verifiedUserId = await verifyUser(req);
  if (!verifiedUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let intentId = "";
  try {
    intentId = (new URL(req.url).searchParams.get("intent") || "").trim();
  } catch {
    return NextResponse.json({ error: "Invalid request URL" }, { status: 400 });
  }

  if (!INTENT_ID_RE.test(intentId)) {
    return NextResponse.json({ error: "Invalid payment intent ID" }, { status: 400 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    "";
  const supabase = createClient(supabaseUrl, supabaseKey);

  try {
    if (await isUserBanned(supabase, verifiedUserId)) {
      return NextResponse.json({ error: "Forbidden: Account is banned" }, { status: 403 });
    }

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("wallet_address")
      .eq("id", verifiedUserId)
      .maybeSingle();

    if (profileError) {
      console.error("Supabase profile lookup error:", profileError);
      return NextResponse.json({ error: "Internal server error" }, { status: 500 });
    }

    if (!profile?.wallet_address) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const paymongoSecretKey = process.env.PAYMONGO_SECRET_KEY;
    if (!paymongoSecretKey) {
      return NextResponse.json({ error: "Payment gateway not configured" }, { status: 503 });
    }

    const paymongoAuth = Buffer.from(`${paymongoSecretKey}:`).toString("base64");
    const intentRes = await fetch(
      `https://api.paymongo.com/v1/payment_intents/${encodeURIComponent(intentId)}`,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: `Basic ${paymongoAuth}`,
        },
      },
    );

    const intentData = await intentRes.json();
    if (!intentRes.ok || !intentData?.data?.attributes) {
      console.error("PayMongo Payment Intent lookup error:", intentData);
      return NextResponse.json({ error: "Payment gateway error" }, { status: 502 });
    }

    const intentOwner = String(intentData.data.attributes.metadata?.user_address || "");
    if (!intentOwner || intentOwner.toLowerCase() !== profile.wallet_address.toLowerCase()) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    return NextResponse.json({
      intentId,
      status: String(intentData.data.attributes.status || "unknown"),
    });
  } catch (error) {
    console.error("Checkout status GET error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
