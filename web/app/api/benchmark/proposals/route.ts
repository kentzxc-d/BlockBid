import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { recordAuditLog } from "@/lib/audit-log";
import { verifyUser } from "@/lib/auth";
import { actionRateLimiter } from "@/lib/rate-limit";
import { BenchmarkProposalSchema } from "@/lib/schemas";

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, private",
};

const VALID_PROPOSAL_STATUSES = ["pending", "approved", "rejected"] as const;
const VALID_REVIEW_STATUSES = ["approved", "rejected"] as const;

export async function GET(request: Request) {
  const verifiedUserId = await verifyUser(request);
  if (!verifiedUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE_HEADERS });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  const supabase = createClient(supabaseUrl, supabaseKey);

  try {
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", verifiedUserId)
      .maybeSingle();

    if (profileError) {
      throw profileError;
    }

    if (profile?.role !== "admin" && profile?.role !== "ict_head") {
      return NextResponse.json({ error: "Forbidden: Admin only" }, { status: 403, headers: NO_STORE_HEADERS });
    }

    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status") || "pending";
    if (!VALID_PROPOSAL_STATUSES.includes(status as (typeof VALID_PROPOSAL_STATUSES)[number])) {
      return NextResponse.json({ error: "Invalid status filter" }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const { data: proposals, error } = await supabase
      .from("price_proposals")
      .select(`
        *,
        profiles:supplier_id(nickname, entity_type)
      `)
      .eq("status", status)
      .order("created_at", { ascending: false });

    if (error) {
      throw error;
    }

    return NextResponse.json({ success: true, proposals }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err: any) {
    console.error("Proposals GET Error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500, headers: NO_STORE_HEADERS });
  }
}

export async function POST(request: Request) {
  const verifiedUserId = await verifyUser(request);
  if (!verifiedUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (actionRateLimiter) {
    const { success, limit, remaining, reset } = await actionRateLimiter.limit(
      `benchmark_proposal_${verifiedUserId}`
    );
    if (!success) {
      return NextResponse.json(
        { error: "Too many proposal submissions. Please try again later." },
        {
          status: 429,
          headers: {
            "X-RateLimit-Limit": limit.toString(),
            "X-RateLimit-Remaining": remaining.toString(),
            "X-RateLimit-Reset": reset.toString(),
          },
        }
      );
    }
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  const supabase = createClient(supabaseUrl, supabaseKey);

  try {
    const { data: callerProfile, error: profileError } = await supabase
      .from("profiles")
      .select("role, verification_status")
      .eq("id", verifiedUserId)
      .maybeSingle();

    if (profileError) {
      throw profileError;
    }

    if (callerProfile?.role === "banned") {
      return NextResponse.json({ error: "Forbidden: Account is banned" }, { status: 403 });
    }

    const isPrivileged = callerProfile?.role === "admin" || callerProfile?.role === "ict_head";
    if (!isPrivileged && callerProfile?.verification_status !== "verified") {
      return NextResponse.json({ error: "Forbidden: Verified account required" }, { status: 403 });
    }

    const rawBody = await request.json();
    const parseResult = BenchmarkProposalSchema.safeParse(rawBody);

    if (!parseResult.success) {
      return NextResponse.json({ error: "Invalid data", details: parseResult.error.issues }, { status: 400 });
    }

    const { supplier_id, item_name, category, subcategory, specs_description, proposed_price, proof_link } = parseResult.data;

    if (supplier_id !== verifiedUserId) {
      return NextResponse.json({ error: "Forbidden: Cannot submit proposal for another user" }, { status: 403 });
    }

    const { data: proposal, error } = await supabase
      .from("price_proposals")
      .insert([{
        supplier_id,
        item_name,
        category,
        subcategory,
        specs_description,
        proposed_price,
        proof_link,
        status: "pending"
      }])
      .select()
      .single();

    if (error) {
      throw error;
    }

    return NextResponse.json({ success: true, proposal }, { status: 201 });
  } catch (err: any) {
    console.error("Proposals POST Error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const verifiedUserId = await verifyUser(request);
  if (!verifiedUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  const supabase = createClient(supabaseUrl, supabaseKey);

  try {
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", verifiedUserId)
      .maybeSingle();

    if (profileError) {
      throw profileError;
    }

    if (profile?.role !== "admin" && profile?.role !== "ict_head") {
      return NextResponse.json({ error: "Forbidden: Admin only" }, { status: 403 });
    }

    const body = await request.json();
    const { id, status, override_outlier } = body;

    if (!id || !status) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    if (!VALID_REVIEW_STATUSES.includes(status)) {
      return NextResponse.json({ error: "Invalid status. Must be 'approved' or 'rejected'." }, { status: 400 });
    }

    // Fetch existing proposal first so outlier validation rejects before mutating status
    const { data: existingProposal, error: fetchError } = await supabase
      .from("price_proposals")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (fetchError) {
      throw fetchError;
    }

    if (!existingProposal) {
      return NextResponse.json({ error: "Proposal not found" }, { status: 404 });
    }

    if (existingProposal.status !== "pending") {
      return NextResponse.json({ error: "Proposal has already been reviewed" }, { status: 409 });
    }

    let existingItem: { id: string; platform_average: number | null; base_srp: number | null } | null = null;
    let nextPlatformAverage = Number(existingProposal.proposed_price);

    if (status === "approved") {
      const { data: matchedItem, error: itemFetchError } = await supabase
        .from("benchmark_items")
        .select("id, platform_average, base_srp")
        .eq("name", existingProposal.item_name)
        .eq("category", existingProposal.category)
        .maybeSingle();

      if (itemFetchError) {
        throw itemFetchError;
      }

      if (matchedItem) {
        existingItem = matchedItem;
        const existingPlatformAvg = Number(matchedItem.platform_average);
        const existingBaseSrp = Number(matchedItem.base_srp);
        const hasPlatformAvg = Number.isFinite(existingPlatformAvg) && existingPlatformAvg > 0;
        const baseline = hasPlatformAvg
          ? existingPlatformAvg
          : Number.isFinite(existingBaseSrp) && existingBaseSrp > 0
          ? existingBaseSrp
          : 0;

        if (baseline > 0) {
          const proposedPrice = Number(existingProposal.proposed_price);
          if ((proposedPrice > baseline * 5 || proposedPrice < baseline / 5) && override_outlier !== true) {
            return NextResponse.json(
              { error: "Proposed price deviates more than 5x from baseline; pass override_outlier to confirm." },
              { status: 400 }
            );
          }
          nextPlatformAverage = hasPlatformAvg
            ? Math.round(((baseline + proposedPrice) / 2) * 100) / 100
            : proposedPrice;
        }
      }
    }

    // Update proposal status atomically only while still pending
    const { data: updatedProposals, error: updateError } = await supabase
      .from("price_proposals")
      .update({ status })
      .eq("id", id)
      .eq("status", "pending")
      .select();

    if (updateError) {
      throw updateError;
    }

    if (!updatedProposals || updatedProposals.length === 0) {
      return NextResponse.json({ error: "Proposal has already been reviewed" }, { status: 409 });
    }

    const proposal = updatedProposals[0];

    // If approved, update existing benchmark item or insert new one
    if (status === "approved") {
      if (existingItem) {
        const { error: itemUpdateError } = await supabase
          .from("benchmark_items")
          .update({
            platform_average: nextPlatformAverage,
            specs_description: proposal.specs_description,
            subcategory: proposal.subcategory,
          })
          .eq("id", existingItem.id);
        if (itemUpdateError) throw itemUpdateError;
      } else {
        const { error: itemInsertError } = await supabase
          .from("benchmark_items")
          .insert([{
            name: proposal.item_name,
            category: proposal.category,
            subcategory: proposal.subcategory,
            specs_description: proposal.specs_description,
            platform_average: proposal.proposed_price,
          }]);
        if (itemInsertError) throw itemInsertError;
      }
    }

    await recordAuditLog(supabase, {
      actor_id: verifiedUserId,
      action: "benchmark_proposal_review",
      target_type: "price_proposal",
      target_id: id,
      metadata: { status },
    });

    return NextResponse.json({ success: true, proposal }, { status: 200 });
  } catch (err: any) {
    console.error("Proposals PUT Error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
