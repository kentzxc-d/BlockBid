import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verifyUser } from "@/lib/auth";
import { verifyCommitBidTx } from "@/lib/chain-verify";
import { actionRateLimiter, globalRateLimiter } from "@/lib/rate-limit";
import { BidSchema } from "@/lib/schemas";

// Initialize Supabase client with the Service Role Key to bypass RLS
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const verifiedUserId = await verifyUser(request);
  if (!verifiedUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (actionRateLimiter) {
    const { success, limit, remaining, reset } = await actionRateLimiter.limit(`submit_bid_${verifiedUserId}`);
    if (!success) {
      return NextResponse.json(
        { error: "Too many bid submissions. Please try again later." },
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
    const rawBody = await request.json();

    if (rawBody?.supplier_id && rawBody.supplier_id !== verifiedUserId) {
      return NextResponse.json({ error: "Forbidden: Cannot submit bid for another user" }, { status: 403 });
    }

    // --- VERIFICATION CHECK ---
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('verification_status, role, wallet_address')
      .eq('id', verifiedUserId)
      .single();

    if (profileError || !profile) {
      return NextResponse.json({ error: "Failed to verify supplier status." }, { status: 500 });
    }

    if (profile.role === 'banned') {
      return NextResponse.json({ error: "Forbidden: Account is banned" }, { status: 403 });
    }

    if (profile.verification_status !== 'verified') {
      return NextResponse.json({ error: "Unauthorized. Only verified suppliers can submit bids." }, { status: 403 });
    }
    // --- END VERIFICATION CHECK ---

    const parseResult = BidSchema.safeParse(rawBody);

    if (!parseResult.success) {
      return NextResponse.json({ error: "Invalid data", details: parseResult.error.issues }, { status: 400 });
    }

    const { project_id, supplier_id, anonymous_alias, bid_values, on_chain_hash } = parseResult.data;
    const normalizedOnChainHash = on_chain_hash ? on_chain_hash.toLowerCase() : on_chain_hash;

    if (supplier_id !== verifiedUserId) {
      return NextResponse.json({ error: "Forbidden: Cannot submit bid for another user" }, { status: 403 });
    }

    const { data: projectData, error: projectFetchError } = await supabase
      .from('projects')
      .select('id, status, requestor_id, title, deadline')
      .eq('id', project_id)
      .single();

    if (projectFetchError || !projectData) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    if (projectData.requestor_id === verifiedUserId) {
      return NextResponse.json({ error: "Forbidden: Requestors cannot bid on their own project" }, { status: 403 });
    }

    if (projectData.status !== 'open') {
      return NextResponse.json({ error: "Conflict: Project is not open for bidding" }, { status: 409 });
    }

    if (projectData.deadline) {
      const deadlineMs = Date.parse(projectData.deadline);
      if (Number.isFinite(deadlineMs) && Date.now() > deadlineMs) {
        return NextResponse.json({ error: "Bidding deadline has passed" }, { status: 409 });
      }
    }

    const contractAddress = process.env.NEXT_PUBLIC_CONTRACT_ADDRESS?.trim();
    if (contractAddress) {
      if (!normalizedOnChainHash || !/^0x[a-f0-9]{64}$/.test(normalizedOnChainHash)) {
        return NextResponse.json({ error: "Valid on-chain transaction hash is required" }, { status: 400 });
      }

      if (!profile.wallet_address || !/^0x[a-fA-F0-9]{40}$/.test(profile.wallet_address)) {
        return NextResponse.json(
          { error: "Verified wallet address is required to submit an on-chain bid" },
          { status: 400 }
        );
      }

      const { data: existingHashBids, error: hashCheckError } = await supabase
        .from("bids")
        .select("id")
        .eq("on_chain_hash", normalizedOnChainHash)
        .limit(1);

      if (hashCheckError) {
        throw hashCheckError;
      }

      if (existingHashBids && existingHashBids.length > 0) {
        return NextResponse.json({ error: "Conflict: Transaction hash has already been used" }, { status: 409 });
      }

      const verification = await verifyCommitBidTx({
        txHash: normalizedOnChainHash,
        expectedContract: contractAddress,
        expectedProjectId: project_id,
        expectedSupplierWallet: profile.wallet_address,
      });

      if (!verification.ok) {
        return NextResponse.json(
          { error: verification.error || "On-chain bid verification failed" },
          { status: 400 }
        );
      }
    }

    // --- BID BOND LOGIC ---
    // Removed! Bid Bond deduction is now handled on-chain by the BlockBid Escrow Smart Contract.
    // The Frontend Web3 logic handles the transaction before calling this API route.
    // --- END BID BOND LOGIC ---

    // 6. Insert Bid into the database
    const { data: bidData, error: bidError } = await supabase
      .from("bids")
      .insert([
        {
          project_id,
          supplier_id,
          anonymous_alias,
          on_chain_hash: normalizedOnChainHash,
          status: "submitted"
        }
      ])
      .select()
      .single();

    if (bidError) {
      // Handle unique constraint violation (supplier already bid on this project)
      if (bidError.code === '23505') {
        return NextResponse.json({ error: "You have already submitted a bid for this project." }, { status: 409 });
      }
      throw bidError;
    }

    const bidId = bidData.id;

    // 2. Format and insert Bid Values
    const valuesToInsert = bid_values.map((v: any) => ({
      bid_id: bidId,
      criteria_id: v.criteria_id,
      value: v.value
    }));

    const { error: valuesError } = await supabase
      .from("bid_values")
      .insert(valuesToInsert);

    if (valuesError) {
      const { error: rollbackError } = await supabase.from("bids").delete().eq("id", bidId);
      if (rollbackError) {
        console.error("Failed to rollback bid after bid_values failure:", rollbackError);
      }
      throw valuesError;
    }

    // 3. Notify the Requestor (Agency)
    if (projectData.requestor_id) {
      await supabase.from('notifications').insert({
        profile_id: projectData.requestor_id,
        type: 'bid_received',
        title: '[ NEW_BID_SUBMITTED ]',
        message: `A new bid was submitted for "${projectData.title}".`,
        link: `/dashboard/acquisitions/${project_id}/evaluate`
      });
    }

    return NextResponse.json({ success: true, bid: bidData }, { status: 201 });
    
  } catch (err: any) {
    console.error("Bidding API Error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function GET(request: Request) {
  const verifiedUserId = await verifyUser(request);
  if (!verifiedUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (globalRateLimiter) {
    const { success, limit, remaining, reset } = await globalRateLimiter.limit(`read_bids_${verifiedUserId}`);
    if (!success) {
      return NextResponse.json(
        { error: "Too many requests. Please try again later." },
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
    const { searchParams } = new URL(request.url);
    const supplier_id = searchParams.get("supplier_id") || verifiedUserId;

    if (supplier_id !== verifiedUserId) {
      const { data: callerProfile, error: callerProfileError } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", verifiedUserId)
        .single();

      if (callerProfileError) {
        throw callerProfileError;
      }

      if (callerProfile?.role !== "admin") {
        return NextResponse.json({ error: "Forbidden: Cannot view another supplier's bids" }, { status: 403 });
      }
    }
    
    const { data: bids, error } = await supabase
      .from("bids")
      .select(`
        id,
        project_id,
        anonymous_alias,
        on_chain_hash,
        status,
        created_at,
        projects (
          title,
          location,
          budget,
          description,
          deadline,
          status
        ),
        bid_values (
          value
        )
      `)
      .eq("supplier_id", supplier_id)
      .order('created_at', { ascending: false });

    if (error) {
      throw error;
    }

    return NextResponse.json(
      { success: true, bids },
      { status: 200, headers: { "Cache-Control": "no-store, private" } }
    );
  } catch (err: any) {
    console.error("Bids API Error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
