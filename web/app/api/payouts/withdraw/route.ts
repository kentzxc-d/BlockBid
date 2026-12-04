import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { recordAuditLog } from "@/lib/audit-log";
import { isUserBanned, verifyUser } from "@/lib/auth";
import { actionRateLimiter, globalRateLimiter } from "@/lib/rate-limit";
import { WithdrawalSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, private",
};

const ETH_ADDRESS_REGEX = /^0x[a-fA-F0-9]{40}$/;

function createServiceClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    "";
  return createClient(supabaseUrl, supabaseKey);
}

export async function POST(req: Request) {
  const verifiedUserId = await verifyUser(req);
  if (!verifiedUserId) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  if (actionRateLimiter) {
    const { success, limit, remaining, reset } = await actionRateLimiter.limit(
      `withdraw_${verifiedUserId}`,
    );
    if (!success) {
      return NextResponse.json(
        { error: "Too many withdrawal requests. Please try again later." },
        {
          status: 429,
          headers: {
            ...NO_STORE_HEADERS,
            "X-RateLimit-Limit": limit.toString(),
            "X-RateLimit-Remaining": remaining.toString(),
            "X-RateLimit-Reset": reset.toString(),
          },
        },
      );
    }
  }

  const supabase = createServiceClient();

  try {
    if (await isUserBanned(supabase, verifiedUserId)) {
      return NextResponse.json(
        { error: "Forbidden: Account is banned" },
        { status: 403, headers: NO_STORE_HEADERS },
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON payload" },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const parseResult = WithdrawalSchema.safeParse(rawBody);
    if (!parseResult.success) {
      return NextResponse.json(
        {
          error: parseResult.error.issues[0]?.message || "Invalid withdrawal request",
          details: parseResult.error.issues,
        },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const { amount, channelCode, accountNumber } = parseResult.data;

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("wallet_address")
      .eq("id", verifiedUserId)
      .maybeSingle();

    if (profileError) {
      throw profileError;
    }

    if (!profile?.wallet_address || !ETH_ADDRESS_REGEX.test(profile.wallet_address)) {
      return NextResponse.json(
        { error: "A linked wallet address is required to request a withdrawal" },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const { data, error: insertError } = await supabase
      .from("withdrawal_requests")
      .insert({
        user_id: verifiedUserId,
        wallet_address: profile.wallet_address,
        amount,
        channel_code: channelCode,
        account_number: accountNumber,
        status: "pending_review",
      })
      .select("*")
      .single();

    if (insertError) {
      throw insertError;
    }

    await recordAuditLog(supabase, {
      actor_id: verifiedUserId,
      action: "withdrawal_requested",
      target_type: "withdrawal_request",
      target_id: data.id,
      metadata: {
        amount,
        channel_code: channelCode,
      },
    });

    return NextResponse.json(
      { success: true, request: data },
      { status: 201, headers: NO_STORE_HEADERS },
    );
  } catch (err) {
    console.error("Withdrawal POST error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

export async function GET(req: Request) {
  const verifiedUserId = await verifyUser(req);
  if (!verifiedUserId) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  if (globalRateLimiter) {
    const { success, limit, remaining, reset } = await globalRateLimiter.limit(
      `read_withdrawals_${verifiedUserId}`,
    );
    if (!success) {
      return NextResponse.json(
        { error: "Too many requests. Please try again later." },
        {
          status: 429,
          headers: {
            ...NO_STORE_HEADERS,
            "X-RateLimit-Limit": limit.toString(),
            "X-RateLimit-Remaining": remaining.toString(),
            "X-RateLimit-Reset": reset.toString(),
          },
        },
      );
    }
  }

  const supabase = createServiceClient();

  try {
    const { data, error } = await supabase
      .from("withdrawal_requests")
      .select("*")
      .eq("user_id", verifiedUserId)
      .order("created_at", { ascending: false });

    if (error) {
      throw error;
    }

    return NextResponse.json(
      { success: true, requests: data || [] },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch (err) {
    console.error("Withdrawal GET error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
