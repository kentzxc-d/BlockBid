import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { isUserBanned, verifyUser } from "@/lib/auth";
import { actionRateLimiter } from "@/lib/rate-limit";
import { CheckoutSchema } from "@/lib/schemas";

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
    if (
      !parseResult.success ||
      !Number.isFinite(parseResult.data.amount) ||
      parseResult.data.amount < 100
    ) {
      return NextResponse.json(
        {
          error:
            "Minimum amount is 100 PHP and a valid Ethereum wallet address is required",
        },
        { status: 400 },
      );
    }

    const { amount, userAddress } = parseResult.data;

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("wallet_address")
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

    const platformFee = amount * 0.025;
    const totalAmountToPay = Math.round(amount + platformFee);
    const amountInCentavos = totalAmountToPay * 100;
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

    const response = await fetch("https://api.paymongo.com/v1/links", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Basic ${paymongoAuth}`,
      },
      body: JSON.stringify({
        data: {
          attributes: {
            amount: amountInCentavos,
            description: `BlockBid Token Escrow Deposit (₱${amount} + 2.5% Fee)`,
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
  } catch (error) {
    console.error("Checkout API error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
