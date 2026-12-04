import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verifyUser } from "@/lib/auth";

export const dynamic = 'force-dynamic';


export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const verifiedUserId = await verifyUser(request);
  if (!verifiedUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  const supabase = createClient(supabaseUrl, supabaseKey);

  try {
    const resolvedParams = await params;
    const { id } = resolvedParams;

    const { data: project, error: projError } = await supabase
      .from("projects")
      .select("id, requestor_id, status")
      .eq("id", id)
      .single();

    if (projError || !project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const { data: callerProfile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", verifiedUserId)
      .single();

    const isAuthorized =
      project.requestor_id === verifiedUserId ||
      callerProfile?.role === "admin" ||
      callerProfile?.role === "ict_head";

    if (!isAuthorized) {
      return NextResponse.json({ error: "Forbidden: Not authorized to inspect bids for this project" }, { status: 403 });
    }

    // Fetch bids and their corresponding values using Supabase join syntax
    const { data: bids, error } = await supabase
      .from("bids")
      .select(`
        id,
        supplier_id,
        anonymous_alias,
        status,
        ai_score,
        ai_reasoning,
        created_at,
        bid_values (
          criteria_id,
          value
        ),
        profiles:supplier_id (
          reputation_score,
          nickname
        )
      `)
      .eq("project_id", id);

    if (error) {
      throw error;
    }

    // Keep bidder identities sealed until the bid is officially awarded
    const sanitizedBids = (bids || []).map((bid: any) => {
      if (bid.status === "won") return bid;
      const { supplier_id: _sealedSupplierId, ...restBid } = bid;
      if (!restBid.profiles) return restBid;
      const { nickname: _sealedNickname, ...restProfile } = restBid.profiles;
      return {
        ...restBid,
        profiles: restProfile,
      };
    });

    return NextResponse.json(
      { bids: sanitizedBids },
      { headers: { "Cache-Control": "no-store, private" } }
    );

  } catch (err: any) {
    console.error("GET Bids API Error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
