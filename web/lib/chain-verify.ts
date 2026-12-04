import { createPublicClient, http, parseEventLogs } from "viem";
import { BlockBidABI } from "@/lib/abi";
import { activeChain } from "@/utils/network";

export interface VerifyCommitBidTxParams {
  txHash: string;
  expectedContract: string;
  expectedProjectId: string;
  expectedSupplierWallet?: string | null;
  rpcUrl?: string;
}

export interface VerifyCommitBidTxResult {
  ok: boolean;
  error?: string;
}

const TX_HASH_REGEX = /^0x[a-f0-9]{64}$/;

/**
 * Verifies an on-chain `commitBid` transaction receipt and its `BidCommitted` event log.
 */
export async function verifyCommitBidTx({
  txHash,
  expectedContract,
  expectedProjectId,
  expectedSupplierWallet,
  rpcUrl,
}: VerifyCommitBidTxParams): Promise<VerifyCommitBidTxResult> {
  const normalizedTxHash = typeof txHash === "string" ? txHash.trim().toLowerCase() : "";
  if (!normalizedTxHash || !TX_HASH_REGEX.test(normalizedTxHash)) {
    return { ok: false, error: "Invalid transaction hash format" };
  }

  if (!expectedContract) {
    return { ok: false, error: "Expected contract address is not configured" };
  }

  try {
    const client = createPublicClient({
      chain: activeChain,
      transport: http(rpcUrl || process.env.NEXT_PUBLIC_RPC_URL || "https://polygon-amoy-bor-rpc.publicnode.com"),
    });

    const receipt = await client.getTransactionReceipt({ hash: normalizedTxHash as `0x${string}` });

    if (receipt.status !== "success") {
      return { ok: false, error: "On-chain bid transaction did not succeed" };
    }

    if (!receipt.to || receipt.to.toLowerCase() !== expectedContract.toLowerCase()) {
      return { ok: false, error: "Transaction target does not match BlockBid contract" };
    }

    const parsedLogs = parseEventLogs({
      abi: BlockBidABI,
      eventName: "BidCommitted",
      logs: receipt.logs,
    });

    const hasMatchingEvent = parsedLogs.some((log) => {
      if (!log.address || log.address.toLowerCase() !== expectedContract.toLowerCase()) {
        return false;
      }
      if (log.args?.acquisitionId !== expectedProjectId) {
        return false;
      }
      if (expectedSupplierWallet) {
        return log.args?.supplier?.toLowerCase() === expectedSupplierWallet.toLowerCase();
      }
      return true;
    });

    if (!hasMatchingEvent) {
      return { ok: false, error: "No matching BidCommitted event found for this project and supplier" };
    }

    return { ok: true };
  } catch (err) {
    console.error("Failed to verify commitBid transaction:", err);
    return { ok: false, error: "Failed to verify on-chain bid transaction" };
  }
}
