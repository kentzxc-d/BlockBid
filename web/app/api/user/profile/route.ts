import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { isUserBanned, privy, verifyUser } from "@/lib/auth";
import { ProfileSchema, ProfileUpdateSchema } from "@/lib/schemas";

export const dynamic = 'force-dynamic';

const CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  'Pragma': 'no-cache',
  'Expires': '0',
};

function createServiceClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    "";
  return createClient(supabaseUrl, supabaseKey);
}

async function verifyLinkedWallet(
  userId: string,
  walletAddress: string | null | undefined,
): Promise<NextResponse | null> {
  const trimmed = typeof walletAddress === "string" ? walletAddress.trim() : "";
  if (!trimmed || !/^0x/i.test(trimmed)) {
    return null;
  }

  const privyUser = await privy.getUser(userId);
  const linkedWallets = (privyUser?.linkedAccounts ?? []).filter(
    (acc: any) => acc.type === "wallet" && typeof acc.address === "string",
  );
  const normalizedTarget = trimmed.toLowerCase();
  const matchesLinked =
    linkedWallets.length > 0 &&
    linkedWallets.some((acc: any) => acc.address.trim().toLowerCase() === normalizedTarget);

  if (!matchesLinked) {
    return NextResponse.json(
      { error: "Forbidden: Wallet address is not linked to your account" },
      { status: 403 },
    );
  }

  return null;
}

export async function POST(req: Request) {
  const verifiedUserId = await verifyUser(req);
  if (!verifiedUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = createServiceClient();

  try {
    if (await isUserBanned(supabase, verifiedUserId)) {
      return NextResponse.json({ error: "Forbidden: Account is banned" }, { status: 403 });
    }

    const rawBody = await req.json();
    const parseResult = ProfileSchema.safeParse(rawBody);

    if (!parseResult.success) {
      return NextResponse.json({ error: "Invalid data", details: parseResult.error.issues }, { status: 400 });
    }

    const { id, role, entity_type, nickname, wallet_address, avatar_url, location, contact_name, contact_number } = parseResult.data;

    if (id !== verifiedUserId) {
      return NextResponse.json({ error: "Forbidden: Cannot update another user's profile" }, { status: 403 });
    }

    const walletRejection = await verifyLinkedWallet(verifiedUserId, wallet_address);
    if (walletRejection) return walletRejection;

    const { data: existingProfile, error: existingError } = await supabase
      .from('profiles')
      .select('id, role')
      .eq('id', id)
      .maybeSingle();

    if (existingError) {
      console.error("Supabase profile lookup error:", existingError);
      return NextResponse.json({ error: "Internal server error" }, { status: 500 });
    }

    if (existingProfile?.role === "banned") {
      return NextResponse.json({ error: "Forbidden: Account is banned" }, { status: 403 });
    }

    // Preserve existing role on subsequent POST upserts so users cannot overwrite privileged or current roles.
    const effectiveRole = existingProfile?.role ?? role;

    const profilePayload: Record<string, any> = { id, role: effectiveRole };
    if (entity_type !== undefined) profilePayload.entity_type = entity_type;
    if (nickname !== undefined) profilePayload.nickname = nickname;
    if (wallet_address !== undefined) profilePayload.wallet_address = wallet_address;
    if (avatar_url !== undefined) profilePayload.avatar_url = avatar_url;
    if (location !== undefined) profilePayload.location = location;
    if (contact_name !== undefined) profilePayload.contact_name = contact_name;
    if (contact_number !== undefined) profilePayload.contact_number = contact_number;

    const { data, error } = await supabase
      .from('profiles')
      .upsert([profilePayload])
      .select();

    if (error) {
      console.error("Supabase insert error:", error);
      return NextResponse.json({ error: "Failed to save profile" }, { status: 400 });
    }

    return NextResponse.json({ success: true, profile: data[0] });
  } catch (err) {
    console.error("Profile POST error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const verifiedUserId = await verifyUser(req);
  if (!verifiedUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = createServiceClient();

  try {
    if (await isUserBanned(supabase, verifiedUserId)) {
      return NextResponse.json({ error: "Forbidden: Account is banned" }, { status: 403 });
    }

    const body = await req.json();
    const parseResult = ProfileUpdateSchema.safeParse(body);

    if (!parseResult.success) {
      return NextResponse.json({ error: "Invalid data", details: parseResult.error.issues }, { status: 400 });
    }

    const { id, ...safeUpdates } = parseResult.data;

    if (id !== verifiedUserId) {
      return NextResponse.json({ error: "Forbidden: Cannot update another user's profile" }, { status: 403 });
    }

    const walletRejection = await verifyLinkedWallet(verifiedUserId, safeUpdates.wallet_address);
    if (walletRejection) return walletRejection;

    const { data, error } = await supabase
      .from('profiles')
      .update(safeUpdates)
      .eq('id', id)
      .select();

    if (error) {
      console.error("Supabase update error:", error);
      return NextResponse.json({ error: "Failed to update profile" }, { status: 400 });
    }

    return NextResponse.json({ success: true, profile: data[0] });
  } catch (err) {
    console.error("Profile PATCH error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function GET(req: Request) {
  const verifiedUserId = await verifyUser(req);
  if (!verifiedUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = createServiceClient();

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) return NextResponse.json({ error: "Missing ID" }, { status: 400 });

    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', id)
      .single();

    if (error || !data) {
      return NextResponse.json({ error: "Profile not found", notFound: true }, { status: 404 });
    }

    let canViewFullProfile = id === verifiedUserId;
    if (!canViewFullProfile) {
      const { data: callerProfile } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', verifiedUserId)
        .maybeSingle();

      canViewFullProfile = callerProfile?.role === 'admin' || callerProfile?.role === 'ict_head';
    }

    const profileResponse = canViewFullProfile
      ? data
      : {
        id: data.id,
        nickname: data.nickname ?? null,
        entity_type: data.entity_type ?? null,
        location: data.location ?? null,
        verification_status: data.verification_status ?? null,
        reputation_score: data.reputation_score ?? null,
        avatar_url: data.avatar_url ?? null,
      };

    return NextResponse.json(
      { profile: profileResponse },
      { headers: CACHE_HEADERS }
    );
  } catch (err) {
    console.error("Profile GET error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
