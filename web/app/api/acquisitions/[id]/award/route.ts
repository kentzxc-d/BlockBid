import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createWalletClient, http, parseEventLogs, publicActions } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { BlockBidABI } from "@/lib/abi";
import { recordAuditLog } from "@/lib/audit-log";
import { verifyUser } from "@/lib/auth";
import { activeChain } from "@/utils/network";

export const dynamic = 'force-dynamic';

const AWARD_LOCKS_KEY = "__blockbidAwardInFlightLocks";
function getAwardLocks(): Set<string> {
  const g = globalThis as Record<string, unknown>;
  if (!(g[AWARD_LOCKS_KEY] instanceof Set)) {
    g[AWARD_LOCKS_KEY] = new Set<string>();
  }
  return g[AWARD_LOCKS_KEY] as Set<string>;
}

export async function POST(
  req: Request,
  props: { params: Promise<{ id: string }> }
) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  const supabase = createClient(supabaseUrl, supabaseKey);

  let acquiredLockForProject: string | null = null;
  try {
    const verifiedUserId = await verifyUser(req);
    if (!verifiedUserId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const params = await props.params;
    const { bid_id, supplier_id, project_title } = await req.json();
    const projectId = params.id;

    if ((!bid_id && !supplier_id) || !projectId) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    // Verify if the user is authorized to award this project (must be the requestor or an admin)
    const { data: project, error: projectFetchError } = await supabase
      .from('projects')
      .select('requestor_id, status, title')
      .eq('id', projectId)
      .single();

    if (projectFetchError || !project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', verifiedUserId)
      .maybeSingle();

    if (profileError) {
      throw profileError;
    }

    if (profile?.role === 'banned') {
      return NextResponse.json({ error: "Forbidden: Account is banned" }, { status: 403 });
    }

    if (project.requestor_id !== verifiedUserId && profile?.role !== 'admin' && profile?.role !== 'ict_head') {
      return NextResponse.json({ error: "Forbidden: Not authorized to award this project" }, { status: 403 });
    }

    if (project.status !== 'open') {
      return NextResponse.json({ error: "Conflict: Project has already been awarded or is not open" }, { status: 409 });
    }

    let resolvedSupplierId = supplier_id as string | undefined;
    let winningBid: { id: string; supplier_id: string; on_chain_hash: string | null } | null = null;

    if (bid_id) {
      const { data: bidById, error: bidByIdErr } = await supabase
        .from('bids')
        .select('id, supplier_id, on_chain_hash')
        .eq('id', bid_id)
        .eq('project_id', projectId)
        .single();

      if (bidByIdErr || !bidById) {
        return NextResponse.json({ error: "Winning bid not found for this project" }, { status: 404 });
      }
      if (resolvedSupplierId && bidById.supplier_id !== resolvedSupplierId) {
        return NextResponse.json({ error: "bid_id does not match supplier_id" }, { status: 400 });
      }
      resolvedSupplierId = bidById.supplier_id;
      winningBid = bidById;
    } else {
      const { data: bidBySupplier, error: bidBySupplierErr } = await supabase
        .from('bids')
        .select('id, supplier_id, on_chain_hash')
        .eq('project_id', projectId)
        .eq('supplier_id', resolvedSupplierId!)
        .single();

      if (bidBySupplierErr || !bidBySupplier) {
        return NextResponse.json({ error: "Winning supplier has no bid for this project" }, { status: 404 });
      }
      winningBid = bidBySupplier;
    }

    if (!resolvedSupplierId) {
      return NextResponse.json({ error: "Winning bid has no associated supplier" }, { status: 400 });
    }

    const awardLocks = getAwardLocks();
    if (awardLocks.has(projectId)) {
      return NextResponse.json({ error: "Conflict: Concurrent award already in progress for this project" }, { status: 409 });
    }
    awardLocks.add(projectId);
    acquiredLockForProject = projectId;

    // --- BLOCKCHAIN TRANSACTION (Admin Relayer) ---
    const rawAdminKey = process.env.ADMIN_PRIVATE_KEY;
    const contractAddress = process.env.NEXT_PUBLIC_CONTRACT_ADDRESS as `0x${string}` | undefined;
    const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL;
    const hasValidAdminKey = Boolean(rawAdminKey && /^(0x)?[a-fA-F0-9]{64}$/.test(rawAdminKey));
    let awardTxHash: string | null = null;

    if (hasValidAdminKey) {
      if (!contractAddress) {
        console.error("Award Error: NEXT_PUBLIC_CONTRACT_ADDRESS is not configured");
        return NextResponse.json({ error: "Blockchain transaction failed" }, { status: 502 });
      }
      try {
        const account = privateKeyToAccount(`0x${rawAdminKey!.replace(/^0x/, '')}`);
        const client = createWalletClient({
          account,
          chain: activeChain,
          transport: http(rpcUrl || "https://polygon-amoy-bor-rpc.publicnode.com")
        }).extend(publicActions);

        // Get supplier wallet address
        const { data: profileData } = await supabase.from('profiles').select('wallet_address').eq('id', resolvedSupplierId).single();
        const realSupplierAddress = profileData?.wallet_address;

        if (realSupplierAddress) {
          console.log(`Executing finalizeAward for project ${projectId} on-chain...`);
          let bidHash = winningBid?.on_chain_hash || ("0x" + "0".repeat(64));

          if (winningBid?.on_chain_hash && /^0x[a-fA-F0-9]{64}$/.test(winningBid.on_chain_hash)) {
            let resolvedFromReceipt: string | null = null;
            try {
              const commitReceipt = await client.getTransactionReceipt({
                hash: winningBid.on_chain_hash as `0x${string}`,
              });
              if (commitReceipt?.logs) {
                const parsedLogs = parseEventLogs({
                  abi: BlockBidABI,
                  eventName: "BidCommitted",
                  logs: commitReceipt.logs,
                });
                const matchedLog = parsedLogs.find(
                  (log) =>
                    log.address?.toLowerCase() === contractAddress.toLowerCase() &&
                    log.args?.acquisitionId === projectId &&
                    log.args?.supplier?.toLowerCase() === realSupplierAddress.toLowerCase(),
                );
                if (matchedLog?.args?.bidHash) {
                  resolvedFromReceipt = matchedLog.args.bidHash;
                }
              }
            } catch {
              // Receipt lookup returns no tx when on_chain_hash is already the raw bidHash (e.g., seeded fixtures)
            }

            if (resolvedFromReceipt) {
              bidHash = resolvedFromReceipt;
            } else {
              try {
                const onChainBidHash = await client.readContract({
                  address: contractAddress,
                  abi: BlockBidABI,
                  functionName: "acquisitionBids",
                  args: [projectId, realSupplierAddress as `0x${string}`],
                });
                if (typeof onChainBidHash === "string" && onChainBidHash.length > 0) {
                  bidHash = onChainBidHash;
                }
              } catch {
                // Fall back to winningBid.on_chain_hash
              }
            }
          }

          const hash = await client.writeContract({
            address: contractAddress,
            abi: BlockBidABI,
            functionName: 'finalizeAward',
            args: [projectId, realSupplierAddress as `0x${string}`, bidHash]
          });

          const receipt = await client.waitForTransactionReceipt({ hash });
          if (receipt.status !== "success") {
            throw new Error("On-chain finalizeAward transaction reverted");
          }
          awardTxHash = hash;
          console.log(`Blockchain award finalized. Tx Hash: ${hash}`);
        } else {
          console.error("Missing supplier wallet_address for blockchain tx.");
          return NextResponse.json({ error: "Blockchain transaction failed" }, { status: 502 });
        }
      } catch (blockchainErr: any) {
        console.error("Blockchain Award Failed:", blockchainErr);
        return NextResponse.json({ error: "Blockchain transaction failed" }, { status: 502 });
      }
    }

    // 1. Atomic conditional update so only an open project transitions to awarded
    const awardedAt = new Date().toISOString();
    const { data: updatedProjects, error: updateError } = await supabase
      .from('projects')
      .update({
        status: 'awarded',
        awarded_supplier_id: resolvedSupplierId,
        awarded_at: awardedAt,
        ...(awardTxHash ? { tx_hash: awardTxHash } : {})
      })
      .eq('id', projectId)
      .eq('status', 'open')
      .select('id');

    if (updateError) {
      console.error("Failed to update project status:", updateError);
      return NextResponse.json({ error: "Failed to update project status" }, { status: 500 });
    }

    if (!updatedProjects || updatedProjects.length === 0) {
      return NextResponse.json({ error: "Conflict: Project was already awarded" }, { status: 409 });
    }

    // 1.5 Update the winning bid's status to 'won'
    const { error: bidUpdateError } = await supabase
      .from('bids')
      .update({ status: 'won' })
      .eq('id', winningBid.id);

    if (bidUpdateError) console.error("Failed to update winning bid status:", bidUpdateError);

    // 1.6 Update losing bids to 'rejected'
    const { error: loserUpdateError } = await supabase
      .from('bids')
      .update({ status: 'rejected' })
      .eq('project_id', projectId)
      .neq('id', winningBid.id);

    if (loserUpdateError) console.error("Failed to update losing bids:", loserUpdateError);

    // 1.7 Increase reputation score for winning supplier (Max 100)
    const { data: supplierProfile } = await supabase
      .from('profiles')
      .select('reputation_score, nickname')
      .eq('id', resolvedSupplierId)
      .single();

    if (supplierProfile) {
      const newScore = Math.min(100, Number(supplierProfile.reputation_score ?? 0) + 5);
      const { error: repUpdateError } = await supabase
        .from('profiles')
        .update({ reputation_score: newScore })
        .eq('id', resolvedSupplierId);
      if (repUpdateError) {
        console.error("Failed to update winning supplier reputation:", repUpdateError);
      }
    }

    // 2. Create a notification for the winning supplier
    const { error: notifError } = await supabase
      .from('notifications')
      .insert({
        profile_id: resolvedSupplierId,
        type: 'award',
        title: '[ BID_AWARDED ]',
        message: `Congratulations! Your bid for "${project_title || 'a project'}" was selected as the winner.`,
        link: `/dashboard/acquisitions/${projectId}/workspace`
      });

    if (notifError) console.error("Failed to insert notification:", notifError);

    await recordAuditLog(supabase, {
      actor_id: verifiedUserId,
      action: "project_awarded",
      target_type: "project",
      target_id: projectId,
      metadata: {
        supplier_id: resolvedSupplierId,
        tx_hash: awardTxHash,
      },
    });

    return NextResponse.json({
      success: true,
      winnerName: supplierProfile?.nickname || null,
      ...(awardTxHash ? { tx_hash: awardTxHash } : {})
    });
  } catch (err: any) {
    console.error("Award API error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  } finally {
    if (acquiredLockForProject) {
      getAwardLocks().delete(acquiredLockForProject);
    }
  }
}
