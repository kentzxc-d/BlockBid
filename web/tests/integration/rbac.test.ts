import { describe, expect, it } from "vitest";
import { POST as createAcquisition } from "@/app/api/acquisitions/route";
import { POST as awardProject } from "@/app/api/acquisitions/[id]/award/route";
import { POST as signOffProject } from "@/app/api/acquisitions/[id]/sign-off/route";
import { GET as getWorkspace, POST as postWorkspace } from "@/app/api/acquisitions/[id]/workspace/route";
import { POST as approveProject } from "@/app/api/admin/approve-project/route";
import { POST as submitBid } from "@/app/api/bids/route";
import {
  buildJsonRequest,
  CANONICAL_IDS,
  createRouteContext,
  getTable,
  PERSONA_BY_CODE,
} from "../helpers/api-test-client";

describe("RBAC & Auth Integration Tests", () => {
  it("[TC-RBAC-01] Non-admin users cannot approve projects and PRJ-001 stays pending_approval", async () => {
    expect(process.env.NEXT_PUBLIC_SUPABASE_URL).toMatch(/^http:\/\/127\.0\.0\.1:\d+/);

    const payload = { project_id: CANONICAL_IDS["PRJ-001"], status: "approve" };

    const reqRes = await approveProject(
      buildJsonRequest("/api/admin/approve-project", {
        method: "POST",
        token: "token-req-001",
        body: payload,
      }),
    );
    expect(reqRes.status).toBe(403);

    const supRes = await approveProject(
      buildJsonRequest("/api/admin/approve-project", {
        method: "POST",
        token: "token-sup-001",
        body: payload,
      }),
    );
    expect(supRes.status).toBe(403);

    const prj1 = getTable("projects").find((p) => p.id === CANONICAL_IDS["PRJ-001"]);
    expect(prj1?.status).toBe("pending_approval");
  });

  it("[TC-RBAC-02] Unauthenticated requests to protected endpoints all return 401", async () => {
    const req1 = await createAcquisition(
      buildJsonRequest("/api/acquisitions", {
        method: "POST",
        body: { title: "Unauth Project" },
      }),
    );
    expect(req1.status).toBe(401);

    const req2 = await submitBid(
      buildJsonRequest("/api/bids", {
        method: "POST",
        body: { project_id: CANONICAL_IDS["PRJ-002"] },
      }),
    );
    expect(req2.status).toBe(401);

    const req3 = await approveProject(
      buildJsonRequest("/api/admin/approve-project", {
        method: "POST",
        body: { project_id: CANONICAL_IDS["PRJ-001"], status: "approve" },
      }),
    );
    expect(req3.status).toBe(401);

    const req4 = await awardProject(
      buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-002"]}/award`, {
        method: "POST",
        body: { supplier_id: PERSONA_BY_CODE["SUP-002"].id },
      }),
      createRouteContext(CANONICAL_IDS["PRJ-002"]),
    );
    expect(req4.status).toBe(401);

    const req5 = await signOffProject(
      buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-005"]}/sign-off`, {
        method: "POST",
        body: { sender_id: PERSONA_BY_CODE["REQ-001"].id, role: "requestor" },
      }),
      createRouteContext(CANONICAL_IDS["PRJ-005"]),
    );
    expect(req5.status).toBe(401);
  });

  it("[TC-RBAC-03] Unverified supplier bid is rejected with 403 and inserts zero rows", async () => {
    const initialBidsCount = getTable("bids").length;
    const initialBidValuesCount = getTable("bid_values").length;
    const prj2Criterion = getTable("project_criteria").find(
      (c) => c.project_id === CANONICAL_IDS["PRJ-002"],
    );
    expect(prj2Criterion?.id).toBeTruthy();

    const res = await submitBid(
      buildJsonRequest("/api/bids", {
        method: "POST",
        token: "token-sup-unverified",
        body: {
          project_id: CANONICAL_IDS["PRJ-002"],
          supplier_id: PERSONA_BY_CODE["SUP-UNVERIFIED-01"].id,
          anonymous_alias: "Unverified-Alpha",
          on_chain_hash: `0x${"1".repeat(64)}`,
          bid_values: [
            {
              criteria_id: String(prj2Criterion?.id),
              value: "Proposal from unverified supplier",
            },
          ],
        },
      }),
    );

    expect(res.status).toBe(403);
    expect(getTable("bids")).toHaveLength(initialBidsCount);
    expect(getTable("bid_values")).toHaveLength(initialBidValuesCount);
  });

  it("[TC-RBAC-04] Non-owner and non-awarded user receives 403 on award and private workspace", async () => {
    const initialMessagesCount = getTable("workspace_messages").filter(
      (m) => m.project_id === CANONICAL_IDS["PRJ-002"],
    ).length;

    const awardRes = await awardProject(
      buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-002"]}/award`, {
        method: "POST",
        token: "token-sup-001",
        body: {
          supplier_id: PERSONA_BY_CODE["SUP-002"].id,
          project_title: "PRJ-002",
        },
      }),
      createRouteContext(CANONICAL_IDS["PRJ-002"]),
    );
    expect(awardRes.status).toBe(403);

    const wsGetRes = await getWorkspace(
      buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-002"]}/workspace`, {
        method: "GET",
        token: "token-sup-001",
      }),
      createRouteContext(CANONICAL_IDS["PRJ-002"]),
    );
    expect(wsGetRes.status).toBe(403);

    const wsPostRes = await postWorkspace(
      buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-002"]}/workspace`, {
        method: "POST",
        token: "token-sup-001",
        body: {
          sender_id: PERSONA_BY_CODE["SUP-001"].id,
          content: "Unauthorized workspace access attempt",
        },
      }),
      createRouteContext(CANONICAL_IDS["PRJ-002"]),
    );
    expect(wsPostRes.status).toBe(403);

    const prj2 = getTable("projects").find((p) => p.id === CANONICAL_IDS["PRJ-002"]);
    expect(prj2?.status).toBe("open");
    expect(prj2?.awarded_supplier_id ?? null).toBeNull();
    const afterMessagesCount = getTable("workspace_messages").filter(
      (m) => m.project_id === CANONICAL_IDS["PRJ-002"],
    ).length;
    expect(afterMessagesCount).toBe(initialMessagesCount);
  });
});
