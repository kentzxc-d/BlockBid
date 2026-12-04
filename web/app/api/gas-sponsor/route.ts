import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createWalletClient, http, publicActions, formatEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { verifyUser } from "@/lib/auth";
import { GasSponsorSchema } from "@/lib/schemas";
import { activeChain } from "@/utils/network";

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const verifiedUserId = await verifyUser(req);
  if (!verifiedUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const rawBody = await req.json();
    const parseResult = GasSponsorSchema.safeParse(rawBody);

    if (!parseResult.success) {
      return NextResponse.json({ error: "Invalid data", details: parseResult.error.issues }, { status: 400 });
    }

    const { wallet_address, user_id } = parseResult.data;

    if (user_id !== verifiedUserId) {
      return NextResponse.json({ error: "Forbidden: Cannot sponsor gas for another user" }, { status: 403 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
    const supabase = createClient(supabaseUrl, supabaseKey);

    // 0. Caller profile, ban, and wallet ownership verification
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('role, wallet_address')
      .eq('id', verifiedUserId)
      .maybeSingle();

    if (profileError) {
      console.error("Gas sponsor profile lookup failed:", profileError);
      return NextResponse.json({ error: "Internal server error" }, { status: 500 });
    }

    if (profile?.role === 'banned') {
      return NextResponse.json({ error: "Forbidden: Account is banned" }, { status: 403 });
    }

    if (!profile?.wallet_address || profile.wallet_address.toLowerCase() !== wallet_address.toLowerCase()) {
      return NextResponse.json({ error: "Forbidden: Wallet address does not match your profile" }, { status: 403 });
    }

    // 1. Rate Limiting Check (fail closed if DB query fails)
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);

    const { data: pastRequests, error: dbError } = await supabase
      .from('gas_sponsorships')
      .select('id')
      .eq('user_id', user_id)
      .gte('created_at', yesterday.toISOString());

    if (dbError) {
      console.error("Gas sponsorship rate-limit check failed:", dbError);
      return NextResponse.json({ error: "Gas sponsorship service temporarily unavailable" }, { status: 503 });
    }

    if (pastRequests && pastRequests.length >= 5) {
      return NextResponse.json({ error: "Rate limit exceeded. Max 5 gas requests per day." }, { status: 429 });
    }

    // 2. Viem Setup
    const adminPrivateKey = process.env.ADMIN_PRIVATE_KEY;
    if (!adminPrivateKey) {
      return NextResponse.json({ error: "Gas sponsorship service is not configured" }, { status: 500 });
    }

    const account = privateKeyToAccount(`0x${adminPrivateKey.replace(/^0x/, '')}`);
    const client = createWalletClient({
      account,
      chain: activeChain,
      transport: http(process.env.NEXT_PUBLIC_RPC_URL || "https://polygon-amoy-bor-rpc.publicnode.com")
    }).extend(publicActions);

    // 3. Fetch current network gas price
    const gasPrice = await client.getGasPrice();
    
    // We assume a generous 500,000 gas units for standard interactions (approve + commitBid)
    const assumedGasLimit = BigInt(500000);
    
    // Target balance = Gas Price * Gas Limit * 1.5 buffer
    const targetBalance = (gasPrice * assumedGasLimit * BigInt(150)) / BigInt(100);
    
    // 4. Fetch user's current balance
    const currentBalance = await client.getBalance({ address: wallet_address as `0x${string}` });
    
    if (currentBalance >= targetBalance) {
      return NextResponse.json({ 
        success: true, 
        message: "Sufficient gas balance exists.",
        amountSent: "0"
      });
    }

    // 5. Calculate amount to send
    const amountToSend = targetBalance - currentBalance;

    // 6. Reserve a slot in gas_sponsorships BEFORE sending POL on-chain
    const { data: reservation, error: reserveError } = await supabase
      .from('gas_sponsorships')
      .insert({
        user_id,
        wallet_address,
        amount_sent: 0,
        tx_hash: "pending"
      })
      .select('id')
      .single();

    if (reserveError || !reservation) {
      console.error("Failed to reserve gas sponsorship slot:", reserveError);
      return NextResponse.json({ error: "Internal server error" }, { status: 500 });
    }

    // Re-check quota after inserting reservation to close concurrent TOCTOU drain races
    const { data: concurrentCheck, error: concurrentCheckErr } = await supabase
      .from('gas_sponsorships')
      .select('id')
      .eq('user_id', user_id)
      .gte('created_at', yesterday.toISOString());

    if (concurrentCheckErr) {
      await supabase.from('gas_sponsorships').delete().eq('id', reservation.id);
      return NextResponse.json({ error: "Gas sponsorship service temporarily unavailable" }, { status: 503 });
    }

    if (concurrentCheck && concurrentCheck.length > 5) {
      await supabase.from('gas_sponsorships').delete().eq('id', reservation.id);
      return NextResponse.json({ error: "Rate limit exceeded. Max 5 gas requests per day." }, { status: 429 });
    }

    console.log(`Sending ${formatEther(amountToSend)} POL to ${wallet_address} for gas...`);

    // 7. Send the gas and verify receipt; clean up reservation on failure/revert
    let hash: `0x${string}`;
    try {
      hash = await client.sendTransaction({
        to: wallet_address as `0x${string}`,
        value: amountToSend,
        chain: activeChain
      });

      const receipt = await client.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") {
        throw new Error("Gas sponsorship transaction reverted");
      }
    } catch (txErr: any) {
      console.error("Gas sponsorship transaction failed:", txErr);
      const { error: cleanupErr } = await supabase
        .from('gas_sponsorships')
        .delete()
        .eq('id', reservation.id);
      if (cleanupErr) {
        console.error("Failed to clean up pending gas sponsorship row:", cleanupErr);
      }
      return NextResponse.json({ error: "Blockchain transaction failed" }, { status: 502 });
    }

    // 8. Finalize reservation row with actual amount and tx_hash
    const { error: finalizeError } = await supabase
      .from('gas_sponsorships')
      .update({
        amount_sent: parseFloat(formatEther(amountToSend)),
        tx_hash: hash
      })
      .eq('id', reservation.id);

    if (finalizeError) {
      console.error("Failed to update gas sponsorship record:", finalizeError);
    }

    return NextResponse.json({ 
      success: true, 
      message: "Gas sent successfully",
      amountSent: formatEther(amountToSend),
      txHash: hash 
    });

  } catch (err: any) {
    console.error("JIT Faucet error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
