import { describe, expect, it } from "vitest";
import { GET as getWithdrawals, POST as createWithdrawal } from "@/app/api/payouts/withdraw/route";
import {
  buildJsonRequest,
  createTestSupabaseClient,
  getTable,
  PERSONA_BY_CODE,
  setFault,
} from "../helpers/api-test-client";

const VALID_PAYLOAD = {
  amount: 2500,
  channelCode: "PH_GCASH",
  accountNumber: "09171234567",
};

describe("Security & Flow: Authenticated Withdrawal Requests", () => {
  it("returns 401 for unauthenticated POST and GET /api/payouts/withdraw", async () => {
    const postRes = await createWithdrawal(
      buildJsonRequest("/api/payouts/withdraw", {
        method: "POST",
        body: VALID_PAYLOAD,
      }),
    );
    expect(postRes.status).toBe(401);

    const getRes = await getWithdrawals(
      buildJsonRequest("/api/payouts/withdraw", {
        method: "GET",
      }),
    );
    expect(getRes.status).toBe(401);

    const badTokenRes = await createWithdrawal(
      buildJsonRequest("/api/payouts/withdraw", {
        method: "POST",
        token: "invalid-token",
        body: VALID_PAYLOAD,
      }),
    );
    expect(badTokenRes.status).toBe(401);
  });

  it("returns 400 for invalid amount bounds, invalid channelCode, invalid accountNumber, or malformed JSON", async () => {
    const underMinRes = await createWithdrawal(
      buildJsonRequest("/api/payouts/withdraw", {
        method: "POST",
        token: "token-sup-001",
        body: { ...VALID_PAYLOAD, amount: 99 },
      }),
    );
    expect(underMinRes.status).toBe(400);

    const overMaxRes = await createWithdrawal(
      buildJsonRequest("/api/payouts/withdraw", {
        method: "POST",
        token: "token-sup-001",
        body: { ...VALID_PAYLOAD, amount: 5_000_001 },
      }),
    );
    expect(overMaxRes.status).toBe(400);

    const badChannelRes = await createWithdrawal(
      buildJsonRequest("/api/payouts/withdraw", {
        method: "POST",
        token: "token-sup-001",
        body: { ...VALID_PAYLOAD, channelCode: "INVALID" },
      }),
    );
    expect(badChannelRes.status).toBe(400);

    const badAccountRes = await createWithdrawal(
      buildJsonRequest("/api/payouts/withdraw", {
        method: "POST",
        token: "token-sup-001",
        body: { ...VALID_PAYLOAD, accountNumber: "abc" },
      }),
    );
    expect(badAccountRes.status).toBe(400);

    const malformedRes = await createWithdrawal(
      new Request("http://127.0.0.1:3000/api/payouts/withdraw", {
        method: "POST",
        headers: {
          Authorization: "Bearer token-sup-001",
          "Content-Type": "application/json",
        },
        body: "{not-json",
      }),
    );
    expect(malformedRes.status).toBe(400);

    expect(getTable("withdrawal_requests")).toHaveLength(0);
  });

  it("returns 403 when the authenticated user has role === 'banned'", async () => {
    const supabase = createTestSupabaseClient();
    const { error: banErr } = await supabase
      .from("profiles")
      .update({ role: "banned" })
      .eq("id", PERSONA_BY_CODE["SUP-001"].id);
    expect(banErr).toBeNull();

    const res = await createWithdrawal(
      buildJsonRequest("/api/payouts/withdraw", {
        method: "POST",
        token: "token-sup-001",
        body: VALID_PAYLOAD,
      }),
    );
    expect(res.status).toBe(403);
    expect(getTable("withdrawal_requests")).toHaveLength(0);
  });

  it("returns 400 when the caller's profile has no linked wallet_address", async () => {
    const supabase = createTestSupabaseClient();

    const { error: nullErr } = await supabase
      .from("profiles")
      .update({ wallet_address: null })
      .eq("id", PERSONA_BY_CODE["SUP-001"].id);
    expect(nullErr).toBeNull();

    const nullRes = await createWithdrawal(
      buildJsonRequest("/api/payouts/withdraw", {
        method: "POST",
        token: "token-sup-001",
        body: VALID_PAYLOAD,
      }),
    );
    expect(nullRes.status).toBe(400);
    const nullJson = await nullRes.json();
    expect(nullJson.error).toMatch(/wallet address/i);

    const { error: emptyErr } = await supabase
      .from("profiles")
      .update({ wallet_address: "" })
      .eq("id", PERSONA_BY_CODE["SUP-001"].id);
    expect(emptyErr).toBeNull();

    const emptyRes = await createWithdrawal(
      buildJsonRequest("/api/payouts/withdraw", {
        method: "POST",
        token: "token-sup-001",
        body: VALID_PAYLOAD,
      }),
    );
    expect(emptyRes.status).toBe(400);

    expect(getTable("withdrawal_requests")).toHaveLength(0);
  });

  it("creates a pending_review withdrawal request bound to caller & returns only caller's requests on GET", async () => {
    const sup1 = PERSONA_BY_CODE["SUP-001"];

    const postRes = await createWithdrawal(
      buildJsonRequest("/api/payouts/withdraw", {
        method: "POST",
        token: "token-sup-001",
        body: {
          amount: 1500,
          channelCode: "PH_GCASH",
          accountNumber: " 0917-123-4567 ",
        },
      }),
    );

    expect(postRes.status).toBe(201);
    expect(postRes.headers.get("cache-control")).toBe("no-store, private");

    const postJson = await postRes.json();
    expect(postJson.success).toBe(true);
    expect(postJson.request).toMatchObject({
      user_id: sup1.id,
      wallet_address: sup1.wallet_address,
      amount: 1500,
      channel_code: "PH_GCASH",
      account_number: "0917-123-4567",
      status: "pending_review",
    });

    const rows = getTable("withdrawal_requests");
    expect(rows).toHaveLength(1);
    expect(rows[0].user_id).toBe(sup1.id);
    expect(rows[0].wallet_address).toBe(sup1.wallet_address);
    expect(rows[0].status).toBe("pending_review");

    // Another user sees an empty array
    const sup2GetRes = await getWithdrawals(
      buildJsonRequest("/api/payouts/withdraw", {
        method: "GET",
        token: "token-sup-002",
      }),
    );
    expect(sup2GetRes.status).toBe(200);
    expect(sup2GetRes.headers.get("cache-control")).toBe("no-store, private");
    const sup2Json = await sup2GetRes.json();
    expect(sup2Json.success).toBe(true);
    expect(sup2Json.requests).toEqual([]);

    // Caller sees their 1 request
    const sup1GetRes = await getWithdrawals(
      buildJsonRequest("/api/payouts/withdraw", {
        method: "GET",
        token: "token-sup-001",
      }),
    );
    expect(sup1GetRes.status).toBe(200);
    expect(sup1GetRes.headers.get("cache-control")).toBe("no-store, private");
    const sup1Json = await sup1GetRes.json();
    expect(sup1Json.success).toBe(true);
    expect(sup1Json.requests).toHaveLength(1);
    expect(sup1Json.requests[0]).toMatchObject({
      user_id: sup1.id,
      wallet_address: sup1.wallet_address,
      amount: 1500,
      channel_code: "PH_GCASH",
      account_number: "0917-123-4567",
      status: "pending_review",
    });
  });

  it("does not leak raw database errors on 5xx failures", async () => {
    setFault({
      table: "withdrawal_requests",
      method: "POST",
      status: 500,
      message: "sensitive postgres connection detail xyz",
      once: true,
    });

    const res = await createWithdrawal(
      buildJsonRequest("/api/payouts/withdraw", {
        method: "POST",
        token: "token-sup-001",
        body: VALID_PAYLOAD,
      }),
    );
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error).toBe("Internal server error");
    expect(JSON.stringify(json)).not.toContain("sensitive postgres");
  });
});
