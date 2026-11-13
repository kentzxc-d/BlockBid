import { describe, expect, it } from "vitest";
import { POST as createAcquisition } from "@/app/api/acquisitions/route";
import { POST as awardProject } from "@/app/api/acquisitions/[id]/award/route";
import { POST as signOffProject } from "@/app/api/acquisitions/[id]/sign-off/route";
import { POST as postWorkspace } from "@/app/api/acquisitions/[id]/workspace/route";
import { POST as approveProject } from "@/app/api/admin/approve-project/route";
import { POST as submitBid } from "@/app/api/bids/route";
import { POST as evaluateBids } from "@/app/api/evaluate-bids/route";
import {
  buildJsonRequest,
  CANONICAL_IDS,
  createRouteContext,
  createTestSupabaseClient,
  getTable,
  PERSONA_BY_CODE,
} from "../helpers/api-test-client";

describe("Procurement Workflow Integration Tests", () => {
  it("[TC-PW-01] Agency acquisition creation saves pending_approval project and 4 weighted criteria (40/30/20/10)", async () => {
    const payload = {
      requestor_id: PERSONA_BY_CODE["REQ-001"].id,
      title: "Municipal Cloud Infrastructure Upgrade",
      description: "Sovereign cloud compute and backup infrastructure procurement.",
      budget: 750000,
      location: "Manila, PH",
      contact_name: "Agency Officer One",
      contact_number: "+639170000001",
      deadline: "2026-12-31T23:59:59.999Z",
      criteria: [
        { name: "Price Competitiveness", weight: 40 },
        { name: "Technical Architecture", weight: 30 },
        { name: "Delivery Timeline", weight: 20 },
        { name: "Warranty & Support", weight: 10 },
      ],
    };

    const res = await createAcquisition(
      buildJsonRequest("/api/acquisitions", {
        method: "POST",
        token: "token-req-001",
        body: payload,
      }),
    );
    expect(res.status).toBe(201);

    const data = await res.json();
    expect(data.project?.id).toBeTruthy();
    expect(data.project?.status).toBe("pending_approval");

    const savedProject = getTable("projects").find((p) => p.id === data.project.id);
    expect(savedProject?.status).toBe("pending_approval");

    const savedCriteria = getTable("project_criteria").filter(
      (c) => c.project_id === data.project.id,
    );
    expect(savedCriteria).toHaveLength(4);
    expect(savedCriteria.map((c) => Number(c.weight_percentage))).toEqual([40, 30, 20, 10]);
  });

  it("[TC-PW-03] Admin approval transitions PRJ-001 to open and records blockchain tx_hash", async () => {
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
    expect(res.status).toBe(200);

    const data = await res.json();
    const prj1 = getTable("projects").find((p) => p.id === CANONICAL_IDS["PRJ-001"]);
    expect(prj1?.status).toBe("open");

    const txHash = (prj1?.tx_hash ?? prj1?.approval_tx_hash ?? data?.tx_hash) as string | undefined;
    expect(txHash).toMatch(/^0x[a-fA-F0-9]{64}$/);
  });

  it("[TC-PW-04] Admin rejection transitions PRJ-004 to rejected and persists rejection metadata", async () => {
    const reason = "Incomplete technical criteria breakdown";
    const res = await approveProject(
      buildJsonRequest("/api/admin/approve-project", {
        method: "POST",
        token: "token-admin-001",
        body: {
          project_id: CANONICAL_IDS["PRJ-004"],
          status: "reject",
          reason,
        },
      }),
    );
    expect(res.status).toBe(200);

    const prj4 = getTable("projects").find((p) => p.id === CANONICAL_IDS["PRJ-004"]);
    expect(prj4?.status).toBe("rejected");
    expect(prj4?.rejection_reason).toBe(reason);
  });

  it("[TC-PW-05] Verified supplier submits bid under anonymous alias with bid_values stored cleanly", async () => {
    const prj2Criteria = getTable("project_criteria").filter(
      (c) => c.project_id === CANONICAL_IDS["PRJ-002"],
    );
    expect(prj2Criteria.length).toBeGreaterThan(0);

    const onChainHash = `0x${"a".repeat(64)}`;
    const res = await submitBid(
      buildJsonRequest("/api/bids", {
        method: "POST",
        token: "token-sup-001",
        body: {
          project_id: CANONICAL_IDS["PRJ-002"],
          supplier_id: PERSONA_BY_CODE["SUP-001"].id,
          anonymous_alias: "Shadow-Vendor-01",
          on_chain_hash: onChainHash,
          bid_values: prj2Criteria.map((criterion, idx) => ({
            criteria_id: String(criterion.id),
            value: `Verified proposal response ${idx + 1}`,
          })),
        },
      }),
    );
    expect(res.status).toBe(201);

    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.bid?.anonymous_alias).toBe("Shadow-Vendor-01");

    const savedBid = getTable("bids").find(
      (b) =>
        b.project_id === CANONICAL_IDS["PRJ-002"] &&
        b.supplier_id === PERSONA_BY_CODE["SUP-001"].id,
    );
    expect(savedBid?.anonymous_alias).toBe("Shadow-Vendor-01");
    expect(savedBid?.on_chain_hash).toBe(onChainHash);

    const savedValues = getTable("bid_values").filter((v) => v.bid_id === savedBid?.id);
    expect(savedValues).toHaveLength(prj2Criteria.length);
  });

  it("[TC-PW-06] Requestor evaluates two bids with AI and awards winning supplier on PRJ-002", async () => {
    const supabase = createTestSupabaseClient();
    const { data: secondBid, error: seedError } = await supabase
      .from("bids")
      .insert({
        project_id: CANONICAL_IDS["PRJ-002"],
        supplier_id: PERSONA_BY_CODE["SUP-001"].id,
        anonymous_alias: "Delta-Tech-Bidder",
        on_chain_hash: `0x${"b".repeat(64)}`,
        status: "submitted",
      })
      .select()
      .single();
    expect(seedError).toBeNull();
    expect(secondBid?.id).toBeTruthy();

    const prj2 = getTable("projects").find((p) => p.id === CANONICAL_IDS["PRJ-002"]);
    const prj2Criteria = getTable("project_criteria").filter(
      (c) => c.project_id === CANONICAL_IDS["PRJ-002"],
    );
    const bid2 = getTable("bids").find((b) => b.id === CANONICAL_IDS["BID-002"]);
    expect(prj2).toBeTruthy();
    expect(bid2).toBeTruthy();

    const evalRes = await evaluateBids(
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
              proposalAnswers: [{ criteria: "Price", value: "180000" }],
            },
            {
              bidId: String(secondBid?.id),
              supplierAlias: String(secondBid?.anonymous_alias),
              proposalAnswers: [{ criteria: "Price", value: "165000" }],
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

    const evalData = await evalRes.json();
    expect(evalData.evaluations).toHaveLength(2);

    const evaluatedSecondBid = getTable("bids").find((b) => b.id === secondBid?.id);
    expect(typeof evaluatedSecondBid?.ai_score).toBe("number");
    expect(evaluatedSecondBid?.ai_reasoning).toBeTruthy();

    const awardRes = await awardProject(
      buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-002"]}/award`, {
        method: "POST",
        token: "token-req-001",
        body: {
          supplier_id: PERSONA_BY_CODE["SUP-001"].id,
          project_title: String(prj2?.title),
        },
      }),
      createRouteContext(CANONICAL_IDS["PRJ-002"]),
    );
    expect(awardRes.status).toBe(200);

    const updatedPrj2 = getTable("projects").find((p) => p.id === CANONICAL_IDS["PRJ-002"]);
    expect(updatedPrj2?.status).toBe("awarded");
    expect(updatedPrj2?.awarded_supplier_id).toBe(PERSONA_BY_CODE["SUP-001"].id);
  });

  it("[TC-PW-07] Workspace collaboration and dual-party sign-off close PRJ-005 and increase supplier reputation", async () => {
    const initialSupplier = getTable("profiles").find(
      (p) => p.id === PERSONA_BY_CODE["SUP-001"].id,
    );
    const initialReputation = Number(initialSupplier?.reputation_score ?? 0);

    const wsRes = await postWorkspace(
      buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-005"]}/workspace`, {
        method: "POST",
        token: "token-sup-001",
        body: {
          sender_id: PERSONA_BY_CODE["SUP-001"].id,
          content: "Hardware units delivered and staged for final inspection.",
        },
      }),
      createRouteContext(CANONICAL_IDS["PRJ-005"]),
    );
    expect(wsRes.status).toBe(200);

    const supplierSignOffRes = await signOffProject(
      buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-005"]}/sign-off`, {
        method: "POST",
        token: "token-sup-001",
        body: {
          sender_id: PERSONA_BY_CODE["SUP-001"].id,
          role: "supplier",
        },
      }),
      createRouteContext(CANONICAL_IDS["PRJ-005"]),
    );
    expect(supplierSignOffRes.status).toBe(200);
    const supplierSignOffData = await supplierSignOffRes.json();
    expect(supplierSignOffData.isCompleted).toBe(false);

    const requestorSignOffRes = await signOffProject(
      buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-005"]}/sign-off`, {
        method: "POST",
        token: "token-req-001",
        body: {
          sender_id: PERSONA_BY_CODE["REQ-001"].id,
          role: "requestor",
        },
      }),
      createRouteContext(CANONICAL_IDS["PRJ-005"]),
    );
    expect(requestorSignOffRes.status).toBe(200);
    const requestorSignOffData = await requestorSignOffRes.json();
    expect(requestorSignOffData.isCompleted).toBe(true);

    const prj5 = getTable("projects").find((p) => p.id === CANONICAL_IDS["PRJ-005"]);
    expect(prj5?.status).toBe("closed");

    const updatedSupplier = getTable("profiles").find(
      (p) => p.id === PERSONA_BY_CODE["SUP-001"].id,
    );
    expect(Number(updatedSupplier?.reputation_score ?? 0)).toBeGreaterThan(initialReputation);
  });
});
