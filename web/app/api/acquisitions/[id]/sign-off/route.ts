import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createWalletClient, http, keccak256, publicActions, toHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { BlockBidABI } from "@/lib/abi";
import { isUserBanned, privy, verifyUser } from "@/lib/auth";
import { escapeHtml } from "@/lib/schemas";
import { activeChain } from "@/utils/network";
import { Resend } from "resend";

export const dynamic = 'force-dynamic';


export async function POST(
  req: Request,
  props: { params: Promise<{ id: string }> }
) {
  const verifiedUserId = await verifyUser(req);
  if (!verifiedUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  const supabase = createClient(supabaseUrl, supabaseKey);

  try {
    if (await isUserBanned(supabase, verifiedUserId)) {
      return NextResponse.json({ error: "Forbidden: Account is banned" }, { status: 403 });
    }

    const params = await props.params;
    const { sender_id, role } = await req.json();
    const projectId = params.id;

    if (!sender_id || !role || (role !== 'requestor' && role !== 'supplier')) {
      return NextResponse.json({ error: "Missing or invalid fields" }, { status: 400 });
    }

    if (sender_id !== verifiedUserId) {
      return NextResponse.json({ error: "Forbidden: Cannot sign off for another user" }, { status: 403 });
    }

    // Verify the project is currently awarded and the caller owns the declared party role
    const { data: project, error: projError } = await supabase
      .from('projects')
      .select('status, awarded_supplier_id, requestor_id, title, tx_hash, settlement_tx_hash')
      .eq('id', projectId)
      .single();

    if (projError || !project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    if (
      (role === 'requestor' && project.requestor_id !== verifiedUserId) ||
      (role === 'supplier' && project.awarded_supplier_id !== verifiedUserId)
    ) {
      return NextResponse.json({ error: "Forbidden: You are not the authorized party for this sign-off role" }, { status: 403 });
    }

    if (project.status === 'closed') {
      return NextResponse.json({
        success: true,
        isCompleted: true,
        message: "Transaction already completed",
        settlement_tx_hash: project.settlement_tx_hash || project.tx_hash || null
      });
    }

    if (project.status !== 'awarded') {
      return NextResponse.json({ error: "Project is not in awarded state" }, { status: 400 });
    }

    const signOffCode = role === 'requestor' ? '[SYSTEM_SIGNOFF_REQUESTOR]' : '[SYSTEM_SIGNOFF_SUPPLIER]';
    const expectedSenderId = role === 'requestor' ? project.requestor_id : project.awarded_supplier_id;

    // Check if this authorized party already signed off
    const { data: existingSignOffs, error: checkError } = await supabase
      .from('workspace_messages')
      .select('id')
      .eq('project_id', projectId)
      .eq('sender_id', expectedSenderId)
      .eq('content', signOffCode)
      .limit(1);

    if (checkError) throw checkError;
    const existingSignOff = existingSignOffs && existingSignOffs.length > 0 ? existingSignOffs[0] : null;

    if (!existingSignOff) {
      // Insert the sign-off system message
      const { error: insertError } = await supabase
        .from('workspace_messages')
        .insert({
          project_id: projectId,
          sender_id: verifiedUserId,
          content: signOffCode
        });

      if (insertError) throw insertError;
    }

    // Check if both authorized parties have signed off
    const { data: allMessages, error: messagesError } = await supabase
      .from('workspace_messages')
      .select('content, sender_id')
      .eq('project_id', projectId)
      .in('content', ['[SYSTEM_SIGNOFF_REQUESTOR]', '[SYSTEM_SIGNOFF_SUPPLIER]']);

    if (messagesError) throw messagesError;

    const hasRequestorSigned = allMessages.some(
      (m: any) => m.content === '[SYSTEM_SIGNOFF_REQUESTOR]' && m.sender_id === project.requestor_id
    );
    const hasSupplierSigned = allMessages.some(
      (m: any) => m.content === '[SYSTEM_SIGNOFF_SUPPLIER]' && m.sender_id === project.awarded_supplier_id
    );

    let isCompleted = false;
    let settlementTxHash: string | null = null;

    if (hasRequestorSigned && hasSupplierSigned) {
      const completedAt = new Date().toISOString();
      const settlementDigest = keccak256(
        toHex(JSON.stringify({
          project_id: projectId,
          status: 'closed',
          awarded_supplier_id: project.awarded_supplier_id,
          completed_at: completedAt
        }))
      );

      // --- BLOCKCHAIN TRANSACTION (Admin Relayer) ---
      const rawAdminKey = process.env.ADMIN_PRIVATE_KEY;
      const contractAddress = process.env.NEXT_PUBLIC_CONTRACT_ADDRESS as `0x${string}` | undefined;
      const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL;
      const hasValidAdminKey = Boolean(rawAdminKey && /^(0x)?[a-fA-F0-9]{64}$/.test(rawAdminKey));

      if (hasValidAdminKey) {
        if (!contractAddress) {
          console.error("Sign-off Error: NEXT_PUBLIC_CONTRACT_ADDRESS is not configured");
          return NextResponse.json({ error: "Blockchain transaction failed" }, { status: 502 });
        }
        try {
          console.log(`Executing confirmDelivery for project ${projectId} on-chain...`);

          const account = privateKeyToAccount(`0x${rawAdminKey!.replace(/^0x/, '')}`);
          const client = createWalletClient({
            account,
            chain: activeChain,
            transport: http(rpcUrl || "https://polygon-amoy-bor-rpc.publicnode.com")
          }).extend(publicActions);

          const hash = await client.writeContract({
            address: contractAddress,
            abi: BlockBidABI,
            functionName: 'confirmDelivery',
            args: [projectId]
          });

          // Wait for receipt and verify success
          const receipt = await client.waitForTransactionReceipt({ hash });
          if (receipt.status !== "success") {
            throw new Error("On-chain confirmDelivery transaction reverted");
          }
          settlementTxHash = hash;
          console.log(`Blockchain confirmDelivery finalized. Tx Hash: ${hash}`);

          // Add system message for completion
          await supabase.from('workspace_messages').insert({
            project_id: projectId,
            sender_id, // System
            content: `[SYSTEM_MILESTONE_COMPLETED]\nBoth parties have signed off.`
          });
        } catch (err: any) {
          console.error("Sign-off Blockchain Error:", err);
          return NextResponse.json({ error: "Blockchain transaction failed" }, { status: 502 });
        }
      } else {
        settlementTxHash = settlementDigest;
      }

      // Transition project from awarded -> closed cleanly and avoid double completion/reputation side effects
      const { data: closedProjects, error: updateError } = await supabase
        .from('projects')
        .update({
          status: 'closed',
          settlement_tx_hash: settlementTxHash,
          tx_hash: project.tx_hash || settlementTxHash,
          closed_at: completedAt,
        })
        .eq('id', projectId)
        .eq('status', 'awarded')
        .select('id');

      if (updateError) throw updateError;

      if (closedProjects && closedProjects.length > 0) {
        // Add final completion marker message once upon state transition
        const { error: completeMsgErr } = await supabase
          .from('workspace_messages')
          .insert({
            project_id: projectId,
            sender_id: verifiedUserId,
            content: '[SYSTEM_TRANSACTION_COMPLETED]'
          });
        if (completeMsgErr) {
          console.error("Failed to insert completion marker:", completeMsgErr);
        }

        // Increment winning supplier's reputation score upon project completion (Max 100)
        if (project.awarded_supplier_id) {
          const { data: supplierProfile } = await supabase
            .from('profiles')
            .select('reputation_score')
            .eq('id', project.awarded_supplier_id)
            .single();

          if (supplierProfile) {
            const nextScore = Math.min(100, Number(supplierProfile.reputation_score ?? 0) + 5);
            const { error: repError } = await supabase
              .from('profiles')
              .update({ reputation_score: nextScore })
              .eq('id', project.awarded_supplier_id);
            if (repError) {
              console.error("Failed to increment supplier reputation:", repError);
            }
          }

          // Notify supplier that delivery was accepted and their escrow bid bond is released
          const { error: notifErr } = await supabase.from('notifications').insert({
            profile_id: project.awarded_supplier_id,
            type: 'delivery_accepted',
            title: '[ DELIVERY_ACCEPTED ]',
            message: `Delivery confirmed for "${project.title || 'the project'}". Your escrow bid bond has been automatically released on-chain.`,
            link: `/dashboard/acquisitions/${projectId}/workspace`
          });
          if (notifErr) {
            console.error("Failed to insert delivery_accepted notification:", notifErr);
          }
        }
      }

      isCompleted = true;
    } else if (!existingSignOff) {
      // The other party hasn't signed yet, and this is a new sign-off. Notify them!
      const recipientId = role === 'requestor' ? project.awarded_supplier_id : project.requestor_id;

      if (recipientId) {
        try {
          const user = await privy.getUser(recipientId);
          const emailAccount = user.linkedAccounts.find((acc) => acc.type === 'email') as any;
          const googleAccount = user.linkedAccounts.find((acc) => acc.type === 'google_oauth') as any;

          let recipientEmail = '';
          if (emailAccount && emailAccount.address) recipientEmail = emailAccount.address;
          else if (googleAccount && googleAccount.email) recipientEmail = googleAccount.email;

          if (recipientEmail) {
            const resend = new Resend(process.env.RESEND_API_KEY || '');
            const otherParty = role === 'requestor' ? 'Requestor (ICT)' : 'Supplier';
            const safeProjectTitle = escapeHtml(String(project.title || 'Project'));

            await resend.emails.send({
              from: 'BlockBid <onboarding@blockbid.site>',
              to: [recipientEmail],
              subject: `⚠️ Action Required: Multi-Sig for ${project.title}`,
              html: `
                <div style="font-family: monospace; padding: 24px; max-width: 600px; margin: 0 auto; background: #fafafa; border: 1px solid #eaeaea;">
                  <div style="text-align: center; margin-bottom: 24px;">
                    <h1 style="color: #111; font-family: sans-serif; text-transform: uppercase;">[ MULTI-SIG_AUTH_PENDING ]</h1>
                  </div>
                  
                  <p style="color: #333; font-size: 16px;">
                    The <strong>${otherParty}</strong> has just signed off on the project <strong>"${safeProjectTitle}"</strong>.
                  </p>
                  
                  <div style="background: #eef2ff; border-left: 4px solid #4f46e5; padding: 16px; margin: 24px 0;">
                    <p style="margin: 0; color: #4f46e5; font-weight: bold;">YOUR SIGNATURE REQUIRED</p>
                    <p style="margin: 8px 0 0 0; color: #333;">
                      Please log in to your BlockBid Workspace and authorize the completion of this project so the smart contract can release the funds.
                    </p>
                  </div>
                  
                  <a href="https://ck-bid.vercel.app/dashboard/acquisitions/${projectId}/workspace" style="display: inline-block; background: #111; color: #fff; padding: 12px 24px; text-decoration: none; font-weight: bold; border-radius: 4px; text-transform: uppercase; letter-spacing: 2px;">
                    OPEN WORKSPACE
                  </a>
                  
                  <hr style="border: none; border-top: 1px dashed #ccc; margin: 32px 0;" />
                  <p style="color: #888; font-size: 12px; text-align: center;">
                    This is an automated security message from BlockBid.
                  </p>
                </div>
              `
            });
            console.log(`Sent multi-sig email to ${recipientEmail}`);
          }
        } catch (emailErr) {
          console.error("Failed to send multi-sig email:", emailErr);
          // We don't throw here because we don't want to break the sign-off process if email fails
        }
      }
    }

    return NextResponse.json({
      success: true,
      isCompleted,
      hasRequestorSigned,
      hasSupplierSigned,
      ...(settlementTxHash ? { settlement_tx_hash: settlementTxHash } : {})
    });
  } catch (err: any) {
    console.error("Sign-Off API error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
