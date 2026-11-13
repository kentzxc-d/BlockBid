import { describe, expect, it } from "vitest";
import { POST as createAcquisition } from "@/app/api/acquisitions/route";
import { POST as awardProject } from "@/app/api/acquisitions/[id]/award/route";
import { POST as submitBid } from "@/app/api/bids/route";
import {
  buildJsonRequest,
  CANONICAL_IDS,
  createRouteContext,
  createTestSupabaseClient,
  getActiveFakeServer,
  getTable,
  PERSONA_BY_CODE,
  setFault,
} from "../helpers/api-test-client";

describe("Concurrency & Error Recovery Integration Tests", () => {
  it("[TC-TXN-03] Parallel duplicate bids create 1 row (201 + 409) and parallel awards prevent double-awarding", async () => {
    const prj2Criterion = getTable("project_criteria").find(
      (c) => c.project_id === CANONICAL_IDS["PRJ-002"],
    );
    expect(prj2Criterion?.id).toBeTruthy();

    const bidBody = {
      project_id: CANONICAL_IDS["PRJ-002"],
      supplier_id: PERSONA_BY_CODE["SUP-001"].id,
      anonymous_alias: "Parallel-Bidder-01",
      on_chain_hash: `0x${"e".repeat(64)}`,
      bid_values: [
        {
          criteria_id: String(prj2Criterion?.id),
          value: "Parallel bid submission test",
        },
      ],
    };

    const [bidResA, bidResB] = await Promise.all([
      submitBid(
        buildJsonRequest("/api/bids", {
          method: "POST",
          token: "token-sup-001",
          body: bidBody,
        }),
      ),
      submitBid(
        buildJsonRequest("/api/bids", {
          method: "POST",
          token: "token-sup-001",
          body: bidBody,
        }),
      ),
    ]);

    const bidStatuses = [bidResA.status, bidResB.status].sort((a, b) => a - b);
    expect(bidStatuses).toEqual([201, 409]);

    const sup1BidsForPrj2 = getTable("bids").filter(
      (b) =>
        b.project_id === CANONICAL_IDS["PRJ-002"] &&
        b.supplier_id === PERSONA_BY_CODE["SUP-001"].id,
    );
    expect(sup1BidsForPrj2).toHaveLength(1);

    const awardBody = {
      supplier_id: PERSONA_BY_CODE["SUP-002"].id,
      project_title: "PRJ-002",
    };

    const [awardResA, awardResB] = await Promise.all([
      awardProject(
        buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-002"]}/award`, {
          method: "POST",
          token: "token-req-001",
          body: awardBody,
        }),
        createRouteContext(CANONICAL_IDS["PRJ-002"]),
      ),
      awardProject(
        buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-002"]}/award`, {
          method: "POST",
          token: "token-req-001",
          body: awardBody,
        }),
        createRouteContext(CANONICAL_IDS["PRJ-002"]),
      ),
    ]);

    const awardStatuses = [awardResA.status, awardResB.status];
    expect(awardStatuses.filter((s) => s === 200)).toHaveLength(1);
    const rejectedStatus = awardStatuses.find((s) => s !== 200);
    expect([400, 409]).toContain(rejectedStatus);
  });

  it("[TC-ERR-01] Fault on project_criteria insert during acquisition creation returns 500 and rolls back orphan project rows", async () => {
    const supabase = createTestSupabaseClient();
    const serverUrl = getActiveFakeServer().url;

    // Verify setFault targets only POST /rest/v1/project_criteria and clears cleanly with setFault(null)
    const injectedFault = {
      method: "POST",
      table: "project_criteria",
      status: 500,
      message: "Injected DB failure on project_criteria insert",
    };
    setFault(injectedFault);

    try {
      const armedState = await (await fetch(`${serverUrl}/__control/state`)).json();
      expect(armedState.fault).toEqual(injectedFault);

      const { error: headProjectsErr } = await supabase
        .from("projects")
        .select("id", { count: "exact", head: true });
      expect(headProjectsErr).toBeNull();

      const { data: probeProject, error: probeProjectErr } = await supabase
        .from("projects")
        .insert({
          requestor_id: PERSONA_BY_CODE["REQ-001"].id,
          title: "Fault Scope Probe Project",
          status: "pending_approval",
        })
        .select()
        .single();
      expect(probeProjectErr).toBeNull();
      expect(probeProject?.id).toBeTruthy();

      const { error: criteriaErr } = await supabase
        .from("project_criteria")
        .insert({
          project_id: probeProject!.id,
          name: "Probe Criterion",
          weight_percentage: 100,
        });
      expect(criteriaErr).toBeTruthy();
      expect(criteriaErr?.message).toContain("Injected DB failure on project_criteria insert");
    } finally {
      setFault(null);
    }

    const clearedState = await (await fetch(`${serverUrl}/__control/state`)).json();
    expect(clearedState.fault).toBeNull();
    getActiveFakeServer().reset();

    const initialProjectsCount = getTable("projects").length;
    const orphanTitle = "Fault Rollback Acquisition Test";

    setFault(injectedFault);

    try {
      const res = await createAcquisition(
        buildJsonRequest("/api/acquisitions", {
          method: "POST",
          token: "token-req-001",
          body: {
            requestor_id: PERSONA_BY_CODE["REQ-001"].id,
            title: orphanTitle,
            description: "Should roll back project row if criteria insert fails.",
            budget: 500000,
            location: "Manila, PH",
            contact_name: "Rollback Officer",
            contact_number: "+639170000003",
            deadline: "2026-12-31T23:59:59.999Z",
            criteria: [
              { name: "Price", weight: 50 },
              { name: "Quality", weight: 50 },
            ],
          },
        }),
      );

      expect(res.status).toBe(500);
      const orphanProjects = getTable("projects").filter((p) => p.title === orphanTitle);
      expect(orphanProjects).toHaveLength(0);
      expect(getTable("projects")).toHaveLength(initialProjectsCount);
    } finally {
      setFault(null);
    }
  });
});
