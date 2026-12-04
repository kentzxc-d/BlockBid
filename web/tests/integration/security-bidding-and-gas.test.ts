import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encodeAbiParameters, encodeEventTopics } from "viem";
import { BlockBidABI } from "@/lib/abi";
import { POST as submitBid, GET as getSupplierBids } from "@/app/api/bids/route";
import { GET as getProjectBids } from "@/app/api/acquisitions/[id]/bids/route";
import { POST as awardProject } from "@/app/api/acquisitions/[id]/award/route";
import { POST as signOffProject } from "@/app/api/acquisitions/[id]/sign-off/route";
import { POST as approveProject } from "@/app/api/admin/approve-project/route";
import { POST as sponsorGas } from "@/app/api/gas-sponsor/route";
import {
  buildJsonRequest,
  CANONICAL_IDS,
  createRouteContext,
  createTestSupabaseClient,
  getTable,
  PERSONA_BY_CODE,
  setFault,
} from "../helpers/api-test-client";

const {
  mockSendTransaction,
  mockWriteContract,
  mockWaitForTransactionReceipt,
  mockGetGasPrice,
  mockGetBalance,
  mockGetTransactionReceipt,
  mockReadContract,
} = vi.hoisted(() => ({
  mockSendTransaction: vi.fn(),
  mockWriteContract: vi.fn(),
  mockWaitForTransactionReceipt: vi.fn(),
  mockGetGasPrice: vi.fn(),
  mockGetBalance: vi.fn(),
  mockGetTransactionReceipt: vi.fn(),
  mockReadContract: vi.fn(),
}));

vi.mock("viem", async (importOriginal) => {
  const actual = await importOriginal<typeof import("viem")>();
  return {
    ...actual,
    createWalletClient: vi.fn(() => ({
      extend: vi.fn(() => ({
        sendTransaction: mockSendTransaction,
        writeContract: mockWriteContract,
        waitForTransactionReceipt: mockWaitForTransactionReceipt,
        getGasPrice: mockGetGasPrice,
        getBalance: mockGetBalance,
        getTransactionReceipt: mockGetTransactionReceipt,
        readContract: mockReadContract,
      })),
    })),
    createPublicClient: vi.fn(() => ({
      getTransactionReceipt: mockGetTransactionReceipt,
    })),
  };
});

vi.mock("viem/accounts", () => ({
  privateKeyToAccount: vi.fn(() => ({
    address: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
  })),
}));

const TEST_CONTRACT_ADDRESS = "0x2222222222222222222222222222222222222222";
const TEST_ADMIN_KEY = "0000000000000000000000000000000000000000000000000000000000000001";

function buildBidCommittedLog(params: {
  contractAddress: string;
  acquisitionId: string;
  supplierWallet: string;
  bidHash?: string;
  bondAmount?: bigint;
  timestamp?: bigint;
}) {
  const topics = encodeEventTopics({
    abi: BlockBidABI,
    eventName: "BidCommitted",
    args: {
      supplier: params.supplierWallet as `0x${string}`,
    },
  });
  const data = encodeAbiParameters(
    [
      { name: "acquisitionId", type: "string" },
      { name: "bidHash", type: "string" },
      { name: "bondAmount", type: "uint256" },
      { name: "timestamp", type: "uint256" },
    ],
    [
      params.acquisitionId,
      params.bidHash ?? "0x" + "9".repeat(64),
      params.bondAmount ?? BigInt(1000),
      params.timestamp ?? BigInt(1_700_000_000),
    ],
  );
  return {
    address: params.contractAddress as `0x${string}`,
    topics,
    data,
    blockHash: ("0x" + "1".repeat(64)) as `0x${string}`,
    blockNumber: BigInt(1),
    logIndex: 0,
    removed: false,
    transactionHash: ("0x" + "2".repeat(64)) as `0x${string}`,
    transactionIndex: 0,
  };
}

describe("Security: Bidding Integrity, Blind Confidentiality, Deadlines & Gas-Sponsor", () => {
  const originalEnv = {
    ADMIN_PRIVATE_KEY: process.env.ADMIN_PRIVATE_KEY,
    NEXT_PUBLIC_CONTRACT_ADDRESS: process.env.NEXT_PUBLIC_CONTRACT_ADDRESS,
    NEXT_PUBLIC_RPC_URL: process.env.NEXT_PUBLIC_RPC_URL,
  };

  beforeEach(() => {
    process.env.ADMIN_PRIVATE_KEY = "";
    process.env.NEXT_PUBLIC_CONTRACT_ADDRESS = "";
    process.env.NEXT_PUBLIC_RPC_URL = "http://127.0.0.1:18545";
    mockSendTransaction.mockReset();
    mockWriteContract.mockReset();
    mockWaitForTransactionReceipt.mockReset();
    mockGetGasPrice.mockReset();
    mockGetBalance.mockReset();
    mockGetTransactionReceipt.mockReset();
    mockReadContract.mockReset();
  });

  afterEach(() => {
    process.env.ADMIN_PRIVATE_KEY = originalEnv.ADMIN_PRIVATE_KEY;
    process.env.NEXT_PUBLIC_CONTRACT_ADDRESS = originalEnv.NEXT_PUBLIC_CONTRACT_ADDRESS;
    process.env.NEXT_PUBLIC_RPC_URL = originalEnv.NEXT_PUBLIC_RPC_URL;
    setFault(null);
    vi.restoreAllMocks();
  });

  describe("POST & GET /api/bids integrity", () => {
    it("rejects self-bidding (requestor_id === verifiedUserId) with 403 even if profile is verified", async () => {
      const prj2Criterion = getTable("project_criteria").find(
        (c) => c.project_id === CANONICAL_IDS["PRJ-002"],
      );
      expect(prj2Criterion?.id).toBeTruthy();

      const initialBidCount = getTable("bids").length;
      const res = await submitBid(
        buildJsonRequest("/api/bids", {
          method: "POST",
          token: "token-req-001",
          body: {
            project_id: CANONICAL_IDS["PRJ-002"],
            supplier_id: PERSONA_BY_CODE["REQ-001"].id,
            anonymous_alias: "Self-Bid-Attempt",
            on_chain_hash: `0x${"a".repeat(64)}`,
            bid_values: [
              {
                criteria_id: String(prj2Criterion!.id),
                value: "Self-bid proposal",
              },
            ],
          },
        }),
      );

      expect(res.status).toBe(403);
      expect(getTable("bids")).toHaveLength(initialBidCount);
    });

    it("rejects bids submitted after project.deadline (server clock) with 409", async () => {
      const supabase = createTestSupabaseClient();
      const pastDeadline = new Date(Date.now() - 60_000).toISOString();
      const { error } = await supabase
        .from("projects")
        .update({ deadline: pastDeadline })
        .eq("id", CANONICAL_IDS["PRJ-002"]);
      expect(error).toBeNull();

      const prj2Criterion = getTable("project_criteria").find(
        (c) => c.project_id === CANONICAL_IDS["PRJ-002"],
      );

      const initialBidCount = getTable("bids").length;
      const res = await submitBid(
        buildJsonRequest("/api/bids", {
          method: "POST",
          token: "token-sup-001",
          body: {
            project_id: CANONICAL_IDS["PRJ-002"],
            supplier_id: PERSONA_BY_CODE["SUP-001"].id,
            anonymous_alias: "Late-Bidder-01",
            on_chain_hash: `0x${"b".repeat(64)}`,
            bid_values: [
              {
                criteria_id: String(prj2Criterion!.id),
                value: "Late proposal",
              },
            ],
          },
        }),
      );

      expect(res.status).toBe(409);
      const json = await res.json();
      expect(json.error).toMatch(/deadline/i);
      expect(getTable("bids")).toHaveLength(initialBidCount);
    });

    it("rejects banned users from POST /api/bids with 403", async () => {
      const supabase = createTestSupabaseClient();
      const { error } = await supabase
        .from("profiles")
        .update({ role: "banned" })
        .eq("id", PERSONA_BY_CODE["SUP-001"].id);
      expect(error).toBeNull();

      const prj2Criterion = getTable("project_criteria").find(
        (c) => c.project_id === CANONICAL_IDS["PRJ-002"],
      );

      const res = await submitBid(
        buildJsonRequest("/api/bids", {
          method: "POST",
          token: "token-sup-001",
          body: {
            project_id: CANONICAL_IDS["PRJ-002"],
            supplier_id: PERSONA_BY_CODE["SUP-001"].id,
            anonymous_alias: "Banned-Bidder-01",
            on_chain_hash: `0x${"c".repeat(64)}`,
            bid_values: [
              {
                criteria_id: String(prj2Criterion!.id),
                value: "Banned proposal",
              },
            ],
          },
        }),
      );

      expect(res.status).toBe(403);
    });

    it("verifies on-chain BidCommitted receipt when contract is configured and blocks tx-hash replay across projects", async () => {
      process.env.NEXT_PUBLIC_CONTRACT_ADDRESS = TEST_CONTRACT_ADDRESS;

      const prj2Criterion = getTable("project_criteria").find(
        (c) => c.project_id === CANONICAL_IDS["PRJ-002"],
      );
      const prj6Criterion = getTable("project_criteria").find(
        (c) => c.project_id === CANONICAL_IDS["PRJ-006"],
      );
      const txHash = `0x${"d".repeat(64)}`;

      // 1. Reverted tx receipt -> 400
      mockGetTransactionReceipt.mockResolvedValueOnce({
        status: "reverted",
        to: TEST_CONTRACT_ADDRESS,
        logs: [],
      });

      const revertedRes = await submitBid(
        buildJsonRequest("/api/bids", {
          method: "POST",
          token: "token-sup-001",
          body: {
            project_id: CANONICAL_IDS["PRJ-002"],
            supplier_id: PERSONA_BY_CODE["SUP-001"].id,
            anonymous_alias: "OnChain-Bidder-01",
            on_chain_hash: txHash,
            bid_values: [{ criteria_id: String(prj2Criterion!.id), value: "Proposal" }],
          },
        }),
      );
      expect(revertedRes.status).toBe(400);

      // 2. Valid BidCommitted receipt -> 201
      mockGetTransactionReceipt.mockResolvedValueOnce({
        status: "success",
        to: TEST_CONTRACT_ADDRESS,
        logs: [
          buildBidCommittedLog({
            contractAddress: TEST_CONTRACT_ADDRESS,
            acquisitionId: CANONICAL_IDS["PRJ-002"],
            supplierWallet: PERSONA_BY_CODE["SUP-001"].wallet_address,
          }),
        ],
      });

      const validRes = await submitBid(
        buildJsonRequest("/api/bids", {
          method: "POST",
          token: "token-sup-001",
          body: {
            project_id: CANONICAL_IDS["PRJ-002"],
            supplier_id: PERSONA_BY_CODE["SUP-001"].id,
            anonymous_alias: "OnChain-Bidder-01",
            on_chain_hash: txHash,
            bid_values: [{ criteria_id: String(prj2Criterion!.id), value: "Proposal" }],
          },
        }),
      );
      expect(validRes.status).toBe(201);

      // 3. Replaying the same txHash (including mixed-case) on PRJ-006 -> 409
      const mixedCaseTxHash = `0x${"D".repeat(32)}${"d".repeat(32)}`;
      const replayRes = await submitBid(
        buildJsonRequest("/api/bids", {
          method: "POST",
          token: "token-sup-001",
          body: {
            project_id: CANONICAL_IDS["PRJ-006"],
            supplier_id: PERSONA_BY_CODE["SUP-001"].id,
            anonymous_alias: "Replay-Bidder-01",
            on_chain_hash: mixedCaseTxHash,
            bid_values: [{ criteria_id: String(prj6Criterion!.id), value: "Replay proposal" }],
          },
        }),
      );
      expect(replayRes.status).toBe(409);
    });

    it("rejects POST /api/bids with 400 when contract is configured and caller profile.wallet_address is null or invalid", async () => {
      process.env.NEXT_PUBLIC_CONTRACT_ADDRESS = TEST_CONTRACT_ADDRESS;

      const supabase = createTestSupabaseClient();
      const prj2Criterion = getTable("project_criteria").find(
        (c) => c.project_id === CANONICAL_IDS["PRJ-002"],
      );

      // 1. null wallet_address -> 400
      const { error: nullErr } = await supabase
        .from("profiles")
        .update({ wallet_address: null })
        .eq("id", PERSONA_BY_CODE["SUP-001"].id);
      expect(nullErr).toBeNull();

      const nullWalletRes = await submitBid(
        buildJsonRequest("/api/bids", {
          method: "POST",
          token: "token-sup-001",
          body: {
            project_id: CANONICAL_IDS["PRJ-002"],
            supplier_id: PERSONA_BY_CODE["SUP-001"].id,
            anonymous_alias: "NoWallet-Bidder",
            on_chain_hash: `0x${"e".repeat(64)}`,
            bid_values: [{ criteria_id: String(prj2Criterion!.id), value: "Proposal" }],
          },
        }),
      );
      expect(nullWalletRes.status).toBe(400);
      expect(await nullWalletRes.json()).toEqual({
        error: "Verified wallet address is required to submit an on-chain bid",
      });

      // 2. invalid wallet_address -> 400
      const { error: badErr } = await supabase
        .from("profiles")
        .update({ wallet_address: "not-a-valid-wallet" })
        .eq("id", PERSONA_BY_CODE["SUP-001"].id);
      expect(badErr).toBeNull();

      const badWalletRes = await submitBid(
        buildJsonRequest("/api/bids", {
          method: "POST",
          token: "token-sup-001",
          body: {
            project_id: CANONICAL_IDS["PRJ-002"],
            supplier_id: PERSONA_BY_CODE["SUP-001"].id,
            anonymous_alias: "InvalidWallet-Bidder",
            on_chain_hash: `0x${"f".repeat(64)}`,
            bid_values: [{ criteria_id: String(prj2Criterion!.id), value: "Proposal" }],
          },
        }),
      );
      expect(badWalletRes.status).toBe(400);
      expect(await badWalletRes.json()).toEqual({
        error: "Verified wallet address is required to submit an on-chain bid",
      });
    });

    it("sets Cache-Control: no-store, private on GET /api/bids", async () => {
      const res = await getSupplierBids(
        buildJsonRequest(`/api/bids?supplier_id=${PERSONA_BY_CODE["SUP-001"].id}`, {
          method: "GET",
          token: "token-sup-001",
        }),
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe("no-store, private");
    });
  });

  describe("Blind bidding confidentiality & bid_id awarding", () => {
    it("strips supplier_id and profiles.nickname on GET /api/acquisitions/[id]/bids for non-winning bids while keeping them for won bids", async () => {
      const unsealedRes = await getProjectBids(
        buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-002"]}/bids`, {
          method: "GET",
          token: "token-req-001",
        }),
        createRouteContext(CANONICAL_IDS["PRJ-002"]),
      );
      expect(unsealedRes.status).toBe(200);
      expect(unsealedRes.headers.get("Cache-Control")).toBe("no-store, private");
      const unsealedBody = await unsealedRes.json();
      expect(unsealedBody.bids.length).toBeGreaterThan(0);
      for (const bid of unsealedBody.bids) {
        expect(bid.status).not.toBe("won");
        expect(bid.supplier_id).toBeUndefined();
        expect(bid.profiles?.nickname).toBeUndefined();
        expect(bid.anonymous_alias).toBeTruthy();
      }

      const wonRes = await getProjectBids(
        buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-005"]}/bids`, {
          method: "GET",
          token: "token-req-001",
        }),
        createRouteContext(CANONICAL_IDS["PRJ-005"]),
      );
      expect(wonRes.status).toBe(200);
      expect(wonRes.headers.get("Cache-Control")).toBe("no-store, private");
      const wonBody = await wonRes.json();
      const wonBid = wonBody.bids.find((b: any) => b.status === "won");
      expect(wonBid).toBeTruthy();
      expect(wonBid.supplier_id).toBe(PERSONA_BY_CODE["SUP-001"].id);
      expect(wonBid.profiles?.nickname).toBe(PERSONA_BY_CODE["SUP-001"].nickname);
    });

    it("awards project via { bid_id } (resolving supplier_id server-side) and rejects mismatched bid_id/supplier_id", async () => {
      const mismatchRes = await awardProject(
        buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-002"]}/award`, {
          method: "POST",
          token: "token-req-001",
          body: {
            bid_id: CANONICAL_IDS["BID-002"],
            supplier_id: PERSONA_BY_CODE["SUP-001"].id,
            project_title: "Municipal Server Procurement",
          },
        }),
        createRouteContext(CANONICAL_IDS["PRJ-002"]),
      );
      expect(mismatchRes.status).toBe(400);

      const awardRes = await awardProject(
        buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-002"]}/award`, {
          method: "POST",
          token: "token-req-001",
          body: {
            bid_id: CANONICAL_IDS["BID-002"],
            project_title: "Municipal Server Procurement",
          },
        }),
        createRouteContext(CANONICAL_IDS["PRJ-002"]),
      );
      expect(awardRes.status).toBe(200);
      const awardJson = await awardRes.json();
      expect(awardJson.success).toBe(true);
      expect(awardJson.winnerName).toBe(PERSONA_BY_CODE["SUP-002"].nickname);

      const prj2 = getTable("projects").find((p) => p.id === CANONICAL_IDS["PRJ-002"]);
      expect(prj2?.status).toBe("awarded");
      expect(prj2?.awarded_supplier_id).toBe(PERSONA_BY_CODE["SUP-002"].id);
    });

    it("rejects banned callers on POST /api/acquisitions/[id]/award with 403 and fails with 502 on reverted award receipt", async () => {
      process.env.ADMIN_PRIVATE_KEY = TEST_ADMIN_KEY;
      process.env.NEXT_PUBLIC_CONTRACT_ADDRESS = TEST_CONTRACT_ADDRESS;

      const txHash = `0x${"f".repeat(64)}`;
      mockWriteContract.mockResolvedValueOnce(txHash);
      mockWaitForTransactionReceipt.mockResolvedValueOnce({ status: "reverted" });

      const revertRes = await awardProject(
        buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-002"]}/award`, {
          method: "POST",
          token: "token-req-001",
          body: {
            bid_id: CANONICAL_IDS["BID-002"],
            project_title: "Municipal Server Procurement",
          },
        }),
        createRouteContext(CANONICAL_IDS["PRJ-002"]),
      );
      expect(revertRes.status).toBe(502);
      const revertJson = await revertRes.json();
      expect(revertJson).toEqual({ error: "Blockchain transaction failed" });

      const prj2 = getTable("projects").find((p) => p.id === CANONICAL_IDS["PRJ-002"]);
      expect(prj2?.status).toBe("open");

      const supabase = createTestSupabaseClient();
      await supabase
        .from("profiles")
        .update({ role: "banned" })
        .eq("id", PERSONA_BY_CODE["REQ-001"].id);

      const bannedRes = await awardProject(
        buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-002"]}/award`, {
          method: "POST",
          token: "token-req-001",
          body: {
            bid_id: CANONICAL_IDS["BID-002"],
            project_title: "Municipal Server Procurement",
          },
        }),
        createRouteContext(CANONICAL_IDS["PRJ-002"]),
      );
      expect(bannedRes.status).toBe(403);
    });

    it("fails closed with 502 on POST /api/acquisitions/[id]/award when ADMIN_PRIVATE_KEY is set and NEXT_PUBLIC_CONTRACT_ADDRESS is missing", async () => {
      process.env.ADMIN_PRIVATE_KEY = TEST_ADMIN_KEY;
      process.env.NEXT_PUBLIC_CONTRACT_ADDRESS = "";

      const res = await awardProject(
        buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-002"]}/award`, {
          method: "POST",
          token: "token-req-001",
          body: {
            bid_id: CANONICAL_IDS["BID-002"],
            project_title: "Municipal Server Procurement",
          },
        }),
        createRouteContext(CANONICAL_IDS["PRJ-002"]),
      );

      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ error: "Blockchain transaction failed" });
      expect(mockWriteContract).not.toHaveBeenCalled();

      const prj2 = getTable("projects").find((p) => p.id === CANONICAL_IDS["PRJ-002"]);
      expect(prj2?.status).toBe("open");
    });

    it("resolves committed bidHash from BidCommitted receipt log (or acquisitionBids fallback) when calling finalizeAward", async () => {
      process.env.ADMIN_PRIVATE_KEY = TEST_ADMIN_KEY;
      process.env.NEXT_PUBLIC_CONTRACT_ADDRESS = TEST_CONTRACT_ADDRESS;

      const committedBidHash = `0x${"8".repeat(64)}`;
      const awardTxHash = `0x${"a".repeat(64)}`;

      mockGetTransactionReceipt.mockResolvedValueOnce({
        status: "success",
        to: TEST_CONTRACT_ADDRESS,
        logs: [
          buildBidCommittedLog({
            contractAddress: TEST_CONTRACT_ADDRESS,
            acquisitionId: CANONICAL_IDS["PRJ-002"],
            supplierWallet: PERSONA_BY_CODE["SUP-002"].wallet_address,
            bidHash: committedBidHash,
          }),
        ],
      });
      mockWriteContract.mockResolvedValueOnce(awardTxHash);
      mockWaitForTransactionReceipt.mockResolvedValueOnce({ status: "success" });

      const res = await awardProject(
        buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-002"]}/award`, {
          method: "POST",
          token: "token-req-001",
          body: {
            bid_id: CANONICAL_IDS["BID-002"],
            project_title: "Municipal Server Procurement",
          },
        }),
        createRouteContext(CANONICAL_IDS["PRJ-002"]),
      );

      expect(res.status).toBe(200);
      expect(mockWriteContract).toHaveBeenCalledWith(
        expect.objectContaining({
          functionName: "finalizeAward",
          args: [
            CANONICAL_IDS["PRJ-002"],
            PERSONA_BY_CODE["SUP-002"].wallet_address,
            committedBidHash,
          ],
        }),
      );

      // Reset PRJ-002 back to open and test readContract("acquisitionBids") fallback when receipt lookup throws
      const supabase = createTestSupabaseClient();
      await supabase
        .from("projects")
        .update({ status: "open", awarded_supplier_id: null, awarded_at: null })
        .eq("id", CANONICAL_IDS["PRJ-002"]);

      const fallbackBidHash = `0x${"7".repeat(64)}`;
      mockGetTransactionReceipt.mockRejectedValueOnce(new Error("TransactionReceiptNotFoundError"));
      mockReadContract.mockResolvedValueOnce(fallbackBidHash);
      mockWriteContract.mockResolvedValueOnce(`0x${"b".repeat(64)}`);
      mockWaitForTransactionReceipt.mockResolvedValueOnce({ status: "success" });

      const fallbackRes = await awardProject(
        buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-002"]}/award`, {
          method: "POST",
          token: "token-req-001",
          body: {
            bid_id: CANONICAL_IDS["BID-002"],
            project_title: "Municipal Server Procurement",
          },
        }),
        createRouteContext(CANONICAL_IDS["PRJ-002"]),
      );

      expect(fallbackRes.status).toBe(200);
      expect(mockReadContract).toHaveBeenCalledWith(
        expect.objectContaining({
          address: TEST_CONTRACT_ADDRESS,
          functionName: "acquisitionBids",
          args: [CANONICAL_IDS["PRJ-002"], PERSONA_BY_CODE["SUP-002"].wallet_address],
        }),
      );
      expect(mockWriteContract).toHaveBeenLastCalledWith(
        expect.objectContaining({
          functionName: "finalizeAward",
          args: [
            CANONICAL_IDS["PRJ-002"],
            PERSONA_BY_CODE["SUP-002"].wallet_address,
            fallbackBidHash,
          ],
        }),
      );
    });
  });

  describe("POST /api/gas-sponsor hardening", () => {
    it("rejects mismatched wallet_address with 403 and banned users with 403", async () => {
      const mismatchRes = await sponsorGas(
        buildJsonRequest("/api/gas-sponsor", {
          method: "POST",
          token: "token-sup-001",
          body: {
            user_id: PERSONA_BY_CODE["SUP-001"].id,
            wallet_address: PERSONA_BY_CODE["SUP-002"].wallet_address,
          },
        }),
      );
      expect(mismatchRes.status).toBe(403);

      const supabase = createTestSupabaseClient();
      const { error } = await supabase
        .from("profiles")
        .update({ role: "banned" })
        .eq("id", PERSONA_BY_CODE["SUP-001"].id);
      expect(error).toBeNull();

      const bannedRes = await sponsorGas(
        buildJsonRequest("/api/gas-sponsor", {
          method: "POST",
          token: "token-sup-001",
          body: {
            user_id: PERSONA_BY_CODE["SUP-001"].id,
            wallet_address: PERSONA_BY_CODE["SUP-001"].wallet_address,
          },
        }),
      );
      expect(bannedRes.status).toBe(403);
    });

    it("fails closed with 503 if querying gas_sponsorships returns a DB error", async () => {
      setFault({
        table: "gas_sponsorships",
        method: "GET",
        status: 500,
        message: "gas_sponsorships table unavailable",
        once: true,
      });

      const res = await sponsorGas(
        buildJsonRequest("/api/gas-sponsor", {
          method: "POST",
          token: "token-sup-001",
          body: {
            user_id: PERSONA_BY_CODE["SUP-001"].id,
            wallet_address: PERSONA_BY_CODE["SUP-001"].wallet_address,
          },
        }),
      );
      expect(res.status).toBe(503);
      const json = await res.json();
      expect(json).toEqual({ error: "Gas sponsorship service temporarily unavailable" });
    });

    it("reserves gas_sponsorships row before sending POL, updates on success, and cleans up reservation on failure/revert", async () => {
      process.env.ADMIN_PRIVATE_KEY = TEST_ADMIN_KEY;
      mockGetGasPrice.mockResolvedValue(BigInt(30_000_000_000)); // 30 gwei
      mockGetBalance.mockResolvedValue(BigInt(0));

      // 1. Reverted tx cleans up pending reservation and returns 502
      const revertedHash = `0x${"1".repeat(64)}`;
      mockSendTransaction.mockResolvedValueOnce(revertedHash);
      mockWaitForTransactionReceipt.mockResolvedValueOnce({ status: "reverted" });

      const revertRes = await sponsorGas(
        buildJsonRequest("/api/gas-sponsor", {
          method: "POST",
          token: "token-sup-001",
          body: {
            user_id: PERSONA_BY_CODE["SUP-001"].id,
            wallet_address: PERSONA_BY_CODE["SUP-001"].wallet_address,
          },
        }),
      );
      expect(revertRes.status).toBe(502);
      expect(getTable("gas_sponsorships")).toHaveLength(0);

      // 2. Successful tx updates reservation with final tx_hash and amount_sent
      const okHash = `0x${"2".repeat(64)}`;
      mockSendTransaction.mockResolvedValueOnce(okHash);
      mockWaitForTransactionReceipt.mockResolvedValueOnce({ status: "success" });

      const okRes = await sponsorGas(
        buildJsonRequest("/api/gas-sponsor", {
          method: "POST",
          token: "token-sup-001",
          body: {
            user_id: PERSONA_BY_CODE["SUP-001"].id,
            wallet_address: PERSONA_BY_CODE["SUP-001"].wallet_address,
          },
        }),
      );
      expect(okRes.status).toBe(200);
      const okJson = await okRes.json();
      expect(okJson.txHash).toBe(okHash);

      const rows = getTable("gas_sponsorships");
      expect(rows).toHaveLength(1);
      expect(rows[0].tx_hash).toBe(okHash);
      expect(Number(rows[0].amount_sent)).toBeGreaterThan(0);
    });
  });

  describe("Fail-closed on-chain execution for approve-project and sign-off", () => {
    it("POST /api/admin/approve-project returns 502 instead of fabricating a keccak256 hash when ADMIN_PRIVATE_KEY + RPC are configured and RPC fails", async () => {
      process.env.ADMIN_PRIVATE_KEY = TEST_ADMIN_KEY;
      process.env.NEXT_PUBLIC_RPC_URL = "http://127.0.0.1:18545";

      mockSendTransaction.mockRejectedValueOnce(new Error("RPC connection refused"));

      const res = await approveProject(
        buildJsonRequest("/api/admin/approve-project", {
          method: "POST",
          token: "token-admin-001",
          body: {
            project_id: CANONICAL_IDS["PRJ-001"],
            status: "approve",
          },
        }),
      );

      expect(res.status).toBe(502);
      const json = await res.json();
      expect(json).toEqual({ error: "Blockchain transaction failed" });

      const prj1 = getTable("projects").find((p) => p.id === CANONICAL_IDS["PRJ-001"]);
      expect(prj1?.status).toBe("pending_approval");
      expect(prj1?.tx_hash ?? null).toBeNull();
    });

    it("POST /api/acquisitions/[id]/sign-off returns 502 instead of closing with a fabricated digest when ADMIN_PRIVATE_KEY + contract are configured and RPC fails/reverts", async () => {
      process.env.ADMIN_PRIVATE_KEY = TEST_ADMIN_KEY;
      process.env.NEXT_PUBLIC_CONTRACT_ADDRESS = TEST_CONTRACT_ADDRESS;

      // Supplier signs off first
      const supRes = await signOffProject(
        buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-005"]}/sign-off`, {
          method: "POST",
          token: "token-sup-001",
          body: { sender_id: PERSONA_BY_CODE["SUP-001"].id, role: "supplier" },
        }),
        createRouteContext(CANONICAL_IDS["PRJ-005"]),
      );
      expect(supRes.status).toBe(200);

      // Requestor signs off -> triggers confirmDelivery, which reverts on-chain
      mockWriteContract.mockResolvedValueOnce(`0x${"7".repeat(64)}`);
      mockWaitForTransactionReceipt.mockResolvedValueOnce({ status: "reverted" });

      const reqRes = await signOffProject(
        buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-005"]}/sign-off`, {
          method: "POST",
          token: "token-req-001",
          body: { sender_id: PERSONA_BY_CODE["REQ-001"].id, role: "requestor" },
        }),
        createRouteContext(CANONICAL_IDS["PRJ-005"]),
      );
      expect(reqRes.status).toBe(502);
      expect(await reqRes.json()).toEqual({ error: "Blockchain transaction failed" });

      const prj5 = getTable("projects").find((p) => p.id === CANONICAL_IDS["PRJ-005"]);
      expect(prj5?.status).toBe("awarded");
      expect(prj5?.settlement_tx_hash ?? null).toBeNull();
    });
  });
});
