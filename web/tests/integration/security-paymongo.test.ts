import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as paymongoWebhook } from "@/app/api/webhooks/paymongo/route";
import { GET as paymongoCheckoutStatus, POST as paymongoCheckout } from "@/app/api/checkout/paymongo/route";
import { verifyPaymongoSignature } from "@/lib/paymongo-webhook";
import {
  buildJsonRequest,
  createTestSupabaseClient,
  getTable,
  PERSONA_BY_CODE,
} from "../helpers/api-test-client";

const { mockWriteContract, mockWaitForTransactionReceipt } = vi.hoisted(() => ({
  mockWriteContract: vi.fn(),
  mockWaitForTransactionReceipt: vi.fn(),
}));

vi.mock("viem", async (importOriginal) => {
  const actual = await importOriginal<typeof import("viem")>();
  return {
    ...actual,
    createWalletClient: vi.fn(() => ({
      extend: vi.fn(() => ({
        writeContract: mockWriteContract,
        waitForTransactionReceipt: mockWaitForTransactionReceipt,
      })),
    })),
  };
});

vi.mock("viem/accounts", () => ({
  privateKeyToAccount: vi.fn(() => ({
    address: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
  })),
}));

const TEST_WEBHOOK_SECRET = "whsec_test_paymongo_secret_123456";

function signPaymongoPayload(
  rawBody: string,
  secret: string,
  timestamp = Math.floor(Date.now() / 1000),
  mode: "te" | "li" = "te",
): string {
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
  return mode === "li"
    ? `t=${timestamp},te=,li=${sig}`
    : `t=${timestamp},te=${sig},li=`;
}

function buildWebhookRequest(rawBody: string, signatureHeader?: string | null): Request {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (signatureHeader !== undefined && signatureHeader !== null) {
    headers.set("paymongo-signature", signatureHeader);
  }
  return new Request("http://127.0.0.1:3000/api/webhooks/paymongo", {
    method: "POST",
    headers,
    body: rawBody,
  });
}

function makeLinkPaidPayload(options: {
  eventId?: string;
  amountCentavos?: number;
  remarks?: string;
} = {}) {
  const eventId = options.eventId ?? "evt_paymongo_001";
  const amountCentavos = options.amountCentavos ?? 102500; // 1025 PHP (1000 + 2.5% fee)
  const wallet = PERSONA_BY_CODE["SUP-001"].wallet_address;
  const remarks = options.remarks ?? `${wallet}|1000`;

  return JSON.stringify({
    data: {
      id: eventId,
      type: "event",
      attributes: {
        type: "link.payment.paid",
        data: {
          id: "link_001",
          type: "link",
          attributes: {
            amount: amountCentavos,
            remarks,
          },
        },
      },
    },
  });
}

describe("Security: PayMongo Webhook & Checkout Hardening", () => {
  const originalEnv = {
    PAYMONGO_WEBHOOK_SECRET_KEY: process.env.PAYMONGO_WEBHOOK_SECRET_KEY,
    PAYMONGO_SECRET_KEY: process.env.PAYMONGO_SECRET_KEY,
    ADMIN_PRIVATE_KEY: process.env.ADMIN_PRIVATE_KEY,
    NEXT_PUBLIC_PHPB_ADDRESS: process.env.NEXT_PUBLIC_PHPB_ADDRESS,
  };

  beforeEach(() => {
    process.env.PAYMONGO_WEBHOOK_SECRET_KEY = TEST_WEBHOOK_SECRET;
    process.env.PAYMONGO_SECRET_KEY = "";
    process.env.ADMIN_PRIVATE_KEY = "";
    process.env.NEXT_PUBLIC_PHPB_ADDRESS = "";
    mockWriteContract.mockReset();
    mockWaitForTransactionReceipt.mockReset();
  });

  afterEach(() => {
    process.env.PAYMONGO_WEBHOOK_SECRET_KEY = originalEnv.PAYMONGO_WEBHOOK_SECRET_KEY;
    process.env.PAYMONGO_SECRET_KEY = originalEnv.PAYMONGO_SECRET_KEY;
    process.env.ADMIN_PRIVATE_KEY = originalEnv.ADMIN_PRIVATE_KEY;
    process.env.NEXT_PUBLIC_PHPB_ADDRESS = originalEnv.NEXT_PUBLIC_PHPB_ADDRESS;
    vi.restoreAllMocks();
  });

  describe("verifyPaymongoSignature unit checks", () => {
    it("accepts valid te or li signatures within 300s and rejects invalid/expired ones", () => {
      const now = 1_700_000_000;
      const body = '{"ok":true}';

      const validTe = signPaymongoPayload(body, TEST_WEBHOOK_SECRET, now - 299, "te");
      expect(verifyPaymongoSignature(body, validTe, TEST_WEBHOOK_SECRET, now)).toEqual({ valid: true });

      const validLi = signPaymongoPayload(body, TEST_WEBHOOK_SECRET, now + 100, "li");
      expect(verifyPaymongoSignature(body, validLi, TEST_WEBHOOK_SECRET, now)).toEqual({ valid: true });

      const expired = signPaymongoPayload(body, TEST_WEBHOOK_SECRET, now - 301, "te");
      expect(verifyPaymongoSignature(body, expired, TEST_WEBHOOK_SECRET, now).valid).toBe(false);

      expect(verifyPaymongoSignature(body, null, TEST_WEBHOOK_SECRET, now).valid).toBe(false);
      expect(verifyPaymongoSignature(body, "t=abc,te=1234", TEST_WEBHOOK_SECRET, now).valid).toBe(false);
    });
  });

  describe("POST /api/webhooks/paymongo", () => {
    it("fails closed with 503 when PAYMONGO_WEBHOOK_SECRET_KEY is unset", async () => {
      process.env.PAYMONGO_WEBHOOK_SECRET_KEY = "";
      const rawBody = makeLinkPaidPayload();
      const sig = signPaymongoPayload(rawBody, TEST_WEBHOOK_SECRET);

      const res = await paymongoWebhook(buildWebhookRequest(rawBody, sig));
      expect(res.status).toBe(503);
      expect(getTable("processed_payment_webhooks")).toHaveLength(0);
    });

    it("rejects missing, malformed, tampered, or expired (>300s old) signatures with 401", async () => {
      const rawBody = makeLinkPaidPayload();

      const missingRes = await paymongoWebhook(buildWebhookRequest(rawBody, null));
      expect(missingRes.status).toBe(401);

      const malformedRes = await paymongoWebhook(buildWebhookRequest(rawBody, "not-a-valid-header"));
      expect(malformedRes.status).toBe(401);

      const tamperedSig = signPaymongoPayload(rawBody, "wrong-secret");
      const tamperedRes = await paymongoWebhook(buildWebhookRequest(rawBody, tamperedSig));
      expect(tamperedRes.status).toBe(401);

      const tamperedBodySig = signPaymongoPayload(rawBody, TEST_WEBHOOK_SECRET);
      const tamperedBody = rawBody.replace("1000", "9999");
      const tamperedBodyRes = await paymongoWebhook(buildWebhookRequest(tamperedBody, tamperedBodySig));
      expect(tamperedBodyRes.status).toBe(401);

      const expiredTimestamp = Math.floor(Date.now() / 1000) - 301;
      const expiredSig = signPaymongoPayload(rawBody, TEST_WEBHOOK_SECRET, expiredTimestamp);
      const expiredRes = await paymongoWebhook(buildWebhookRequest(rawBody, expiredSig));
      expect(expiredRes.status).toBe(401);

      expect(getTable("processed_payment_webhooks")).toHaveLength(0);
    });

    it("processes a validly signed link.payment.paid webhook once and deduplicates replays", async () => {
      const rawBody = makeLinkPaidPayload({ eventId: "evt_unique_001" });
      const sig = signPaymongoPayload(rawBody, TEST_WEBHOOK_SECRET);

      const firstRes = await paymongoWebhook(buildWebhookRequest(rawBody, sig));
      expect(firstRes.status).toBe(200);
      const firstJson = await firstRes.json();
      expect(firstJson.success).toBe(true);

      const rowsAfterFirst = getTable("processed_payment_webhooks");
      expect(rowsAfterFirst).toHaveLength(1);
      expect(rowsAfterFirst[0].event_id).toBe("evt_unique_001");
      expect(rowsAfterFirst[0].provider).toBe("paymongo");
      expect(rowsAfterFirst[0].wallet_address).toBe(PERSONA_BY_CODE["SUP-001"].wallet_address);
      expect(rowsAfterFirst[0].amount).toBe(1000);

      // Replay the exact same event_id with a fresh valid signature
      const replaySig = signPaymongoPayload(rawBody, TEST_WEBHOOK_SECRET);
      const replayRes = await paymongoWebhook(buildWebhookRequest(rawBody, replaySig));
      expect(replayRes.status).toBe(200);
      const replayJson = await replayRes.json();
      expect(replayJson).toMatchObject({ success: true, duplicate: true });

      expect(getTable("processed_payment_webhooks")).toHaveLength(1);
      expect(mockWriteContract).not.toHaveBeenCalled();
    });

    it("mints tokens on-chain, stores tx_hash, skips re-mint on replay, and deletes row on revert", async () => {
      process.env.ADMIN_PRIVATE_KEY = "0000000000000000000000000000000000000000000000000000000000000001";
      process.env.NEXT_PUBLIC_PHPB_ADDRESS = "0x1111111111111111111111111111111111111111";

      const txHash = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
      mockWriteContract.mockResolvedValueOnce(txHash);
      mockWaitForTransactionReceipt.mockResolvedValueOnce({ status: "success" });

      const rawBody = makeLinkPaidPayload({ eventId: "evt_mint_001" });
      const sig = signPaymongoPayload(rawBody, TEST_WEBHOOK_SECRET);

      const res = await paymongoWebhook(buildWebhookRequest(rawBody, sig));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.txHash).toBe(txHash);
      expect(mockWriteContract).toHaveBeenCalledTimes(1);
      expect(mockWaitForTransactionReceipt).toHaveBeenCalledWith({ hash: txHash });

      const rows = getTable("processed_payment_webhooks");
      expect(rows).toHaveLength(1);
      expect(rows[0].tx_hash).toBe(txHash);

      // Replay must not call writeContract again
      const replayRes = await paymongoWebhook(buildWebhookRequest(rawBody, signPaymongoPayload(rawBody, TEST_WEBHOOK_SECRET)));
      expect(replayRes.status).toBe(200);
      expect(await replayRes.json()).toMatchObject({ success: true, duplicate: true });
      expect(mockWriteContract).toHaveBeenCalledTimes(1);

      // Reverted receipt must delete processed_payment_webhooks row and return 502
      const revertedTxHash = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
      mockWriteContract.mockResolvedValueOnce(revertedTxHash);
      mockWaitForTransactionReceipt.mockResolvedValueOnce({ status: "reverted" });

      const revertBody = makeLinkPaidPayload({ eventId: "evt_revert_001" });
      const revertRes = await paymongoWebhook(
        buildWebhookRequest(revertBody, signPaymongoPayload(revertBody, TEST_WEBHOOK_SECRET)),
      );
      expect(revertRes.status).toBe(502);
      expect(getTable("processed_payment_webhooks").find((r) => r.event_id === "evt_revert_001")).toBeUndefined();
    });

    it("rejects crafted remarks inflating mint amount above amountPaid or invalid wallet address with 400", async () => {
      const wallet = PERSONA_BY_CODE["SUP-001"].wallet_address;

      const inflatedBody = makeLinkPaidPayload({
        eventId: "evt_inflated_001",
        amountCentavos: 102500, // amountPaid = 1025
        remarks: `${wallet}|999999`,
      });
      const inflatedRes = await paymongoWebhook(
        buildWebhookRequest(inflatedBody, signPaymongoPayload(inflatedBody, TEST_WEBHOOK_SECRET)),
      );
      expect(inflatedRes.status).toBe(400);

      const badWalletBody = makeLinkPaidPayload({
        eventId: "evt_bad_wallet_001",
        amountCentavos: 102500,
        remarks: "not-an-eth-address|1000",
      });
      const badWalletRes = await paymongoWebhook(
        buildWebhookRequest(badWalletBody, signPaymongoPayload(badWalletBody, TEST_WEBHOOK_SECRET)),
      );
      expect(badWalletRes.status).toBe(400);

      expect(getTable("processed_payment_webhooks")).toHaveLength(0);
    });
  });

  describe("POST /api/checkout/paymongo", () => {
    it("returns 401 when unauthenticated", async () => {
      const res = await paymongoCheckout(
        buildJsonRequest("/api/checkout/paymongo", {
          method: "POST",
          body: {
            amount: 500,
            userAddress: PERSONA_BY_CODE["SUP-001"].wallet_address,
          },
        }),
      );
      expect(res.status).toBe(401);
    });

    it("returns 403 when user is banned", async () => {
      const supabase = createTestSupabaseClient();
      const { error } = await supabase
        .from("profiles")
        .update({ role: "banned" })
        .eq("id", PERSONA_BY_CODE["SUP-001"].id);
      expect(error).toBeNull();

      const res = await paymongoCheckout(
        buildJsonRequest("/api/checkout/paymongo", {
          method: "POST",
          token: "token-sup-001",
          body: {
            amount: 500,
            userAddress: PERSONA_BY_CODE["SUP-001"].wallet_address,
          },
        }),
      );
      expect(res.status).toBe(403);
    });

    it("returns 403 when userAddress does not match caller profile wallet_address", async () => {
      const res = await paymongoCheckout(
        buildJsonRequest("/api/checkout/paymongo", {
          method: "POST",
          token: "token-sup-001",
          body: {
            amount: 500,
            userAddress: PERSONA_BY_CODE["SUP-002"].wallet_address,
          },
        }),
      );
      expect(res.status).toBe(403);
    });

    it("returns 400 when amount < 100 or userAddress is invalid", async () => {
      const lowAmountRes = await paymongoCheckout(
        buildJsonRequest("/api/checkout/paymongo", {
          method: "POST",
          token: "token-sup-001",
          body: {
            amount: 99,
            userAddress: PERSONA_BY_CODE["SUP-001"].wallet_address,
          },
        }),
      );
      expect(lowAmountRes.status).toBe(400);

      const badAddrRes = await paymongoCheckout(
        buildJsonRequest("/api/checkout/paymongo", {
          method: "POST",
          token: "token-sup-001",
          body: {
            amount: 500,
            userAddress: "invalid-address",
          },
        }),
      );
      expect(badAddrRes.status).toBe(400);
    });

    it("succeeds (200) for authenticated user passing their own wallet_address (case-insensitive) and amount >= 100", async () => {
      const res = await paymongoCheckout(
        buildJsonRequest("/api/checkout/paymongo", {
          method: "POST",
          token: "token-sup-001",
          body: {
            amount: 1000,
            userAddress: PERSONA_BY_CODE["SUP-001"].wallet_address.toLowerCase(),
          },
        }),
      );
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.url).toBe("https://links.paymongo.com/mock-payment-link-for-testing");
    });

    it("returns sanitized 502 error when upstream PayMongo API fails without leaking raw details", async () => {
      process.env.PAYMONGO_SECRET_KEY = "sk_test_dummy_key";
      const realFetch = globalThis.fetch;
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.startsWith("https://api.paymongo.com/")) {
          return new Response(
            JSON.stringify({ errors: [{ detail: "Secret upstream gateway diagnostic" }] }),
            { status: 400, headers: { "Content-Type": "application/json" } },
          );
        }
        return realFetch(input, init);
      });

      const res = await paymongoCheckout(
        buildJsonRequest("/api/checkout/paymongo", {
          method: "POST",
          token: "token-sup-001",
          body: {
            amount: 500,
            userAddress: PERSONA_BY_CODE["SUP-001"].wallet_address,
          },
        }),
      );
      expect(res.status).toBe(502);
      const json = await res.json();
      expect(json).toEqual({ error: "Payment gateway error" });
      expect(json.details).toBeUndefined();
      expect(fetchSpy).toHaveBeenCalledWith(
        "https://api.paymongo.com/v1/links",
        expect.objectContaining({ method: "POST" }),
      );
    });

    it("rejects method='card' without valid pm_ paymentMethodId or with raw card fields (400)", async () => {
      const missingPm = await paymongoCheckout(
        buildJsonRequest("/api/checkout/paymongo", {
          method: "POST",
          token: "token-sup-001",
          body: {
            amount: 1000,
            userAddress: PERSONA_BY_CODE["SUP-001"].wallet_address,
            method: "card",
          },
        }),
      );
      expect(missingPm.status).toBe(400);

      const rawCardRes = await paymongoCheckout(
        buildJsonRequest("/api/checkout/paymongo", {
          method: "POST",
          token: "token-sup-001",
          body: {
            amount: 1000,
            userAddress: PERSONA_BY_CODE["SUP-001"].wallet_address,
            method: "card",
            paymentMethodId: "pm_valid123",
            cardNumber: "4343434343434343",
          },
        }),
      );
      expect(rawCardRes.status).toBe(400);
    });

    it("creates and attaches a PayMongo Payment Intent for method='card' with pm_ token", async () => {
      process.env.PAYMONGO_SECRET_KEY = "sk_test_dummy_key";
      const realFetch = globalThis.fetch;
      const calls: string[] = [];
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url === "https://api.paymongo.com/v1/payment_intents") {
          calls.push(url);
          return new Response(
            JSON.stringify({ data: { id: "pi_card_001", attributes: { status: "awaiting_payment_method" } } }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "https://api.paymongo.com/v1/payment_intents/pi_card_001/attach") {
          calls.push(url);
          return new Response(
            JSON.stringify({
              data: {
                id: "pi_card_001",
                attributes: {
                  status: "awaiting_next_action",
                  next_action: { redirect: { url: "https://3ds.paymongo.com/auth/pi_card_001" } },
                },
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return realFetch(input, init);
      });

      const res = await paymongoCheckout(
        buildJsonRequest("/api/checkout/paymongo", {
          method: "POST",
          token: "token-sup-001",
          body: {
            amount: 10000,
            userAddress: PERSONA_BY_CODE["SUP-001"].wallet_address,
            method: "card",
            paymentMethodId: "pm_testCardToken99",
            returnTo: "/dashboard/acquisitions/proj-1/bid",
          },
        }),
      );
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.status).toBe("awaiting_next_action");
      expect(json.url).toBe("https://3ds.paymongo.com/auth/pi_card_001");
      expect(calls).toEqual([
        "https://api.paymongo.com/v1/payment_intents",
        "https://api.paymongo.com/v1/payment_intents/pi_card_001/attach",
      ]);
    });

    it("creates GCash payment method and attaches Payment Intent for method='gcash'", async () => {
      process.env.PAYMONGO_SECRET_KEY = "sk_test_dummy_key";
      const realFetch = globalThis.fetch;
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url === "https://api.paymongo.com/v1/payment_intents") {
          return new Response(
            JSON.stringify({ data: { id: "pi_gcash_001", attributes: { status: "awaiting_payment_method" } } }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "https://api.paymongo.com/v1/payment_methods") {
          return new Response(
            JSON.stringify({ data: { id: "pm_gcash_001" } }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "https://api.paymongo.com/v1/payment_intents/pi_gcash_001/attach") {
          return new Response(
            JSON.stringify({
              data: {
                id: "pi_gcash_001",
                attributes: {
                  status: "awaiting_next_action",
                  next_action: { redirect: { url: "https://gcash.paymongo.com/approve/001" } },
                },
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return realFetch(input, init);
      });

      const res = await paymongoCheckout(
        buildJsonRequest("/api/checkout/paymongo", {
          method: "POST",
          token: "token-sup-001",
          body: {
            amount: 5000,
            userAddress: PERSONA_BY_CODE["SUP-001"].wallet_address,
            method: "gcash",
            returnTo: "/dashboard",
          },
        }),
      );
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.status).toBe("awaiting_next_action");
      expect(json.url).toBe("https://gcash.paymongo.com/approve/001");
    });

    it("mints PHPB on signed payment.paid webhook using metadata and deduplicates replay", async () => {
      process.env.ADMIN_PRIVATE_KEY = "0x1111111111111111111111111111111111111111111111111111111111111111";
      process.env.NEXT_PUBLIC_PHPB_ADDRESS = "0x2222222222222222222222222222222222222222";
      mockWriteContract.mockResolvedValue("0xminttxhash_pi_001");
      mockWaitForTransactionReceipt.mockResolvedValue({ status: "success" });

      const wallet = PERSONA_BY_CODE["SUP-001"].wallet_address;
      const rawBody = JSON.stringify({
        data: {
          id: "evt_payment_paid_001",
          type: "event",
          attributes: {
            type: "payment.paid",
            data: {
              id: "pay_001",
              type: "payment",
              attributes: {
                amount: 1025000,
                metadata: {
                  user_address: wallet,
                  phpb_amount: "10000",
                },
              },
            },
          },
        },
      });
      const sig = signPaymongoPayload(rawBody, TEST_WEBHOOK_SECRET);

      const first = await paymongoWebhook(buildWebhookRequest(rawBody, sig));
      expect(first.status).toBe(200);
      expect(mockWriteContract).toHaveBeenCalledTimes(1);

      const replay = await paymongoWebhook(buildWebhookRequest(rawBody, sig));
      expect(replay.status).toBe(200);
      const replayJson = await replay.json();
      expect(replayJson.duplicate).toBe(true);
      expect(mockWriteContract).toHaveBeenCalledTimes(1);

      const badMetaBody = JSON.stringify({
        data: {
          id: "evt_payment_paid_bad",
          type: "event",
          attributes: {
            type: "payment.paid",
            data: {
              id: "pay_bad",
              type: "payment",
              attributes: {
                amount: 102500,
                metadata: {
                  user_address: "not-an-address",
                  phpb_amount: "1000",
                },
              },
            },
          },
        },
      });
      const badSig = signPaymongoPayload(badMetaBody, TEST_WEBHOOK_SECRET);
      const badRes = await paymongoWebhook(buildWebhookRequest(badMetaBody, badSig));
      expect(badRes.status).toBe(400);
    });

    it("uses status=return with preserved amount in return_url and verifies intent status via authenticated GET", async () => {
      process.env.PAYMONGO_SECRET_KEY = "sk_test_dummy_key";
      const realFetch = globalThis.fetch;
      let capturedReturnUrl = "";

      vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url === "https://api.paymongo.com/v1/payment_intents") {
          return new Response(
            JSON.stringify({ data: { id: "pi_verify_001", attributes: { status: "awaiting_payment_method" } } }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "https://api.paymongo.com/v1/payment_methods") {
          return new Response(
            JSON.stringify({ data: { id: "pm_gcash_verify" } }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "https://api.paymongo.com/v1/payment_intents/pi_verify_001/attach") {
          const body = JSON.parse(String(init?.body || "{}"));
          capturedReturnUrl = body?.data?.attributes?.return_url || "";
          return new Response(
            JSON.stringify({
              data: {
                id: "pi_verify_001",
                attributes: {
                  status: "awaiting_next_action",
                  next_action: { redirect: { url: "https://gcash.paymongo.com/approve/verify" } },
                },
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "https://api.paymongo.com/v1/payment_intents/pi_verify_001") {
          return new Response(
            JSON.stringify({
              data: {
                id: "pi_verify_001",
                attributes: {
                  status: "awaiting_payment_method",
                  metadata: {
                    user_address: PERSONA_BY_CODE["SUP-001"].wallet_address,
                    phpb_amount: "5000",
                  },
                },
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return realFetch(input, init);
      });

      const postRes = await paymongoCheckout(
        buildJsonRequest("/api/checkout/paymongo", {
          method: "POST",
          token: "token-sup-001",
          body: {
            amount: 5000,
            userAddress: PERSONA_BY_CODE["SUP-001"].wallet_address,
            method: "gcash",
            returnTo: "/dashboard/acquisitions/proj-9/bid",
          },
        }),
      );
      expect(postRes.status).toBe(200);
      expect(capturedReturnUrl).toContain("status=return");
      expect(capturedReturnUrl).not.toContain("status=success");
      expect(capturedReturnUrl).toContain("amount=5000");

      const unauthGet = await paymongoCheckoutStatus(
        new Request("http://127.0.0.1:3000/api/checkout/paymongo?intent=pi_verify_001"),
      );
      expect(unauthGet.status).toBe(401);

      const otherUserGet = await paymongoCheckoutStatus(
        new Request("http://127.0.0.1:3000/api/checkout/paymongo?intent=pi_verify_001", {
          headers: { Authorization: "Bearer token-sup-002" },
        }),
      );
      expect(otherUserGet.status).toBe(403);

      const ownerGet = await paymongoCheckoutStatus(
        new Request("http://127.0.0.1:3000/api/checkout/paymongo?intent=pi_verify_001", {
          headers: { Authorization: "Bearer token-sup-001" },
        }),
      );
      expect(ownerGet.status).toBe(200);
      const ownerJson = await ownerGet.json();
      expect(ownerJson.status).toBe("awaiting_payment_method");
    });
  });
});
