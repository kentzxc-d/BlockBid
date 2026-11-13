import { describe, expect, it } from "vitest";
import { POST as createAcquisition } from "@/app/api/acquisitions/route";
import { POST as awardProject } from "@/app/api/acquisitions/[id]/award/route";
import { POST as signOffProject } from "@/app/api/acquisitions/[id]/sign-off/route";
import { POST as approveProject } from "@/app/api/admin/approve-project/route";
import * as bidsRoute from "@/app/api/bids/route";
import * as evaluateBidsRoute from "@/app/api/evaluate-bids/route";
import {
  buildJsonRequest,
  CANONICAL_IDS,
  createRouteContext,
  createTestSupabaseClient,
  dispatchRouteMethod,
  getTable,
  PERSONA_BY_CODE,
} from "../helpers/api-test-client";

describe("Auditability & Immutability Integration Tests", () => {
  it("[TC-AUD-01] Creation, approval, and bid routes persist creator, timestamps, anonymous alias, and on_chain_hash", async () => {
    const createRes = await createAcquisition(
      buildJsonRequest("/api/acquisitions", {
        method: "POST",
        token: "token-req-001",
        body: {
          requestor_id: PERSONA_BY_CODE["REQ-001"].id,
          title: "Audit Trail Procurement",
          description: "Testing persistence of creator and audit timestamps.",
          budget: 300000,
          location: "Cebu, PH",
          contact_name: "Audit Officer",
          contact_number: "+639170000002",
          deadline: "2026-12-31T23:59:59.999Z",
          criteria: [
            { name: "Cost", weight: 50 },
            { name: "Compliance", weight: 50 },
          ],
        },
      }),
    );
    expect(createRes.status).toBe(201);
    const createdData = await createRes.json();
    const createdProject = getTable("projects").find((p) => p.id === createdData.project?.id);
    expect(createdProject?.requestor_id).toBe(PERSONA_BY_CODE["REQ-001"].id);
    expect(createdProject?.created_at).toBeTruthy();

    const approveRes = await approveProject(
      buildJsonRequest("/api/admin/approve-project", {
        method: "POST",
        token: "token-admin-001",
        body: {
          project_id: CANONICAL_IDS["PRJ-001"],
          status: "approve",
        },
      }),
    );
    expect(approveRes.status).toBe(200);
    const approveData = await approveRes.json();
    const approvedPrj1 = getTable("projects").find((p) => p.id === CANONICAL_IDS["PRJ-001"]);
    expect(approvedPrj1?.status).toBe("open");
    expect(approvedPrj1?.tx_hash ?? approveData?.tx_hash).toBeTruthy();

    const prj2Criterion = getTable("project_criteria").find(
      (c) => c.project_id === CANONICAL_IDS["PRJ-002"],
    );
    const onChainHash = `0x${"c".repeat(64)}`;
    const bidRes = await bidsRoute.POST(
      buildJsonRequest("/api/bids", {
        method: "POST",
        token: "token-sup-001",
        body: {
          project_id: CANONICAL_IDS["PRJ-002"],
          supplier_id: PERSONA_BY_CODE["SUP-001"].id,
          anonymous_alias: "Audit-Supplier-Alias",
          on_chain_hash: onChainHash,
          bid_values: [
            {
              criteria_id: String(prj2Criterion?.id),
              value: "Audit bid criteria entry",
            },
          ],
        },
      }),
    );
    expect(bidRes.status).toBe(201);

    const persistedBid = getTable("bids").find(
      (b) =>
        b.project_id === CANONICAL_IDS["PRJ-002"] &&
        b.supplier_id === PERSONA_BY_CODE["SUP-001"].id,
    );
    expect(persistedBid?.anonymous_alias).toBe("Audit-Supplier-Alias");
    expect(persistedBid?.on_chain_hash).toBe(onChainHash);
    expect(persistedBid?.created_at).toBeTruthy();
  });

  it("[TC-AUD-02] Evaluation, award, and dual sign-off persist score breakdown, transitions, sign-offs, and settlement hash", async () => {
    const supabase = createTestSupabaseClient();
    const { data: secondBid, error: seedError } = await supabase
      .from("bids")
      .insert({
        project_id: CANONICAL_IDS["PRJ-002"],
        supplier_id: PERSONA_BY_CODE["SUP-001"].id,
        anonymous_alias: "Audit-Bidder-Two",
        on_chain_hash: `0x${"d".repeat(64)}`,
        status: "submitted",
      })
      .select()
      .single();
    expect(seedError).toBeNull();

    const prj2 = getTable("projects").find((p) => p.id === CANONICAL_IDS["PRJ-002"]);
    const prj2Criteria = getTable("project_criteria").filter(
      (c) => c.project_id === CANONICAL_IDS["PRJ-002"],
    );
    const bid2 = getTable("bids").find((b) => b.id === CANONICAL_IDS["BID-002"]);

    const evalRes = await evaluateBidsRoute.POST(
      buildJsonRequest("/api/evaluate-bids", {
        method: "POST",
        token: "token-req-001",
        body: {
          criteria: prj2Criteria.map((c) => ({
            name: String(c.name),
            weight: Number(c.weight_percentage),
          })),
          bids: [
            {
              bidId: String(bid2?.id),
              supplierAlias: String(bid2?.anonymous_alias),
              proposalAnswers: [{ criteria: "Price", value: "200000" }],
            },
            {
              bidId: String(secondBid?.id),
              supplierAlias: String(secondBid?.anonymous_alias),
              proposalAnswers: [{ criteria: "Price", value: "190000" }],
            },
          ],
          procurementDetails: {
            title: String(prj2?.title),
            description: String(prj2?.description ?? ""),
            budget: Number(prj2?.budget ?? 0),
          },
        },
      }),
    );
    expect(evalRes.status).toBe(200);

    const updatedBid2 = getTable("bids").find((b) => b.id === CANONICAL_IDS["BID-002"]);
    expect(typeof updatedBid2?.ai_score).toBe("number");
    const parsedReasoning = JSON.parse(String(updatedBid2?.ai_reasoning ?? "{}"));
    expect(Array.isArray(parsedReasoning.scores)).toBe(true);
    expect(parsedReasoning.scores.length).toBeGreaterThan(0);

    const awardRes = await awardProject(
      buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-002"]}/award`, {
        method: "POST",
        token: "token-req-001",
        body: {
          supplier_id: PERSONA_BY_CODE["SUP-002"].id,
          project_title: String(prj2?.title),
        },
      }),
      createRouteContext(CANONICAL_IDS["PRJ-002"]),
    );
    expect(awardRes.status).toBe(200);

    const awardedPrj2 = getTable("projects").find((p) => p.id === CANONICAL_IDS["PRJ-002"]);
    expect(awardedPrj2?.status).toBe("awarded");
    expect(awardedPrj2?.awarded_supplier_id).toBe(PERSONA_BY_CODE["SUP-002"].id);

    const supSignRes = await signOffProject(
      buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-002"]}/sign-off`, {
        method: "POST",
        token: "token-sup-002",
        body: { sender_id: PERSONA_BY_CODE["SUP-002"].id, role: "supplier" },
      }),
      createRouteContext(CANONICAL_IDS["PRJ-002"]),
    );
    expect(supSignRes.status).toBe(200);

    const reqSignRes = await signOffProject(
      buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-002"]}/sign-off`, {
        method: "POST",
        token: "token-req-001",
        body: { sender_id: PERSONA_BY_CODE["REQ-001"].id, role: "requestor" },
      }),
      createRouteContext(CANONICAL_IDS["PRJ-002"]),
    );
    expect(reqSignRes.status).toBe(200);

    const closedPrj2 = getTable("projects").find((p) => p.id === CANONICAL_IDS["PRJ-002"]);
    expect(closedPrj2?.status).toBe("closed");

    const prj2Messages = getTable("workspace_messages").filter(
      (m) => m.project_id === CANONICAL_IDS["PRJ-002"],
    );
    const contents = prj2Messages.map((m) => String(m.content));
    expect(contents).toContain("[SYSTEM_SIGNOFF_SUPPLIER]");
    expect(contents).toContain("[SYSTEM_SIGNOFF_REQUESTOR]");
    expect(contents).toContain("[SYSTEM_TRANSACTION_COMPLETED]");

    const settlementHash =
      closedPrj2?.settlement_tx_hash ??
      closedPrj2?.tx_hash ??
      prj2Messages.find((m) => String(m.content).includes("0x"))?.content;
    expect(settlementHash).toBeTruthy();
  });

  it("[TC-AUD-03] PUT/PATCH/DELETE on /api/bids and /api/evaluate-bids return 405 or 403 and keep BID-005 immutable", async () => {
    const beforeBid5 = structuredClone(
      getTable("bids").find((b) => b.id === CANONICAL_IDS["BID-005"]),
    );
    expect(beforeBid5).toBeTruthy();
    expect(beforeBid5?.ai_score).toBe(92);

    for (const method of ["PUT", "PATCH", "DELETE"] as const) {
      const bidRes = await dispatchRouteMethod(
        bidsRoute,
        method,
        buildJsonRequest("/api/bids", {
          method,
          token: "token-admin-001",
          body: {
            id: CANONICAL_IDS["BID-005"],
            status: "rejected",
            ai_score: 0,
          },
        }),
      );
      expect([403, 405]).toContain(bidRes.status);

      const evalRes = await dispatchRouteMethod(
        evaluateBidsRoute,
        method,
        buildJsonRequest("/api/evaluate-bids", {
          method,
          token: "token-admin-001",
          body: {
            bidId: CANONICAL_IDS["BID-005"],
            ai_score: 0,
          },
        }),
      );
      expect([403, 405]).toContain(evalRes.status);
    }

    const afterBid5 = getTable("bids").find((b) => b.id === CANONICAL_IDS["BID-005"]);
    expect(afterBid5).toEqual(beforeBid5);
  });
});
