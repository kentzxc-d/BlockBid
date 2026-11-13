import { expect, test } from "@playwright/test";
import {
  E2E_PERSONAS,
  PRJ_IDS,
  getSupabaseState,
  installTestSession,
  resetHarnessState,
} from "./helpers/e2e-helpers";

test.beforeEach(async () => {
  await resetHarnessState();
});

test("[TC-RBAC-01] Requestor REQ-001 and Supplier SUP-001 cannot approve/reject PRJ-001 or access /dashboard/admin", async ({
  browser,
}) => {
  const reqCtx = await browser.newContext();
  const supCtx = await browser.newContext();
  const reqPage = await reqCtx.newPage();
  const supPage = await supCtx.newPage();

  try {
    // Requestor REQ-001 checks pending project PRJ-001 & admin guards
    await installTestSession(reqPage, E2E_PERSONAS.REQ_001);
    await reqPage.goto("/dashboard/my-acquisitions");
    await expect(
      reqPage.getByText("City Hall IT Infrastructure Upgrade")
    ).toBeVisible();
    await expect(reqPage.getByText("PENDING_APPROVAL").first()).toBeVisible();

    await expect(
      reqPage.getByRole("button", { name: /\b(approve|reject)\b/i })
    ).toHaveCount(0);
    await expect(reqPage.locator('a[href="/dashboard/admin"]')).toHaveCount(0);

    await reqPage.goto("/dashboard/admin");
    await expect(reqPage).not.toHaveURL(/\/dashboard\/admin/);
    await expect(reqPage.getByText("PLATFORM_OVERVIEW")).not.toBeVisible();

    const reqApproveStatus = await reqPage.evaluate(async (projectId) => {
      const res = await fetch("/api/admin/approve-project", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer token-req-001",
        },
        body: JSON.stringify({ project_id: projectId, status: "approve" }),
      });
      return res.status;
    }, PRJ_IDS.PRJ_001);
    expect(reqApproveStatus).toBe(403);

    // Supplier SUP-001 checks admin guards & direct approve API
    await installTestSession(supPage, E2E_PERSONAS.SUP_001);
    await supPage.goto("/dashboard/supplier");
    await expect(supPage.getByText(/SUPPLIER_WORKSPACE/i)).toBeVisible();
    await expect(
      supPage.getByRole("button", { name: /\b(approve|reject)\b/i })
    ).toHaveCount(0);
    await expect(supPage.locator('a[href="/dashboard/admin"]')).toHaveCount(0);

    await supPage.goto("/dashboard/admin");
    await expect(supPage).not.toHaveURL(/\/dashboard\/admin/);
    await expect(supPage.getByText("PLATFORM_OVERVIEW")).not.toBeVisible();

    const supApproveStatus = await supPage.evaluate(async (projectId) => {
      const res = await fetch("/api/admin/approve-project", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer token-sup-001",
        },
        body: JSON.stringify({ project_id: projectId, status: "approve" }),
      });
      return res.status;
    }, PRJ_IDS.PRJ_001);
    expect(supApproveStatus).toBe(403);

    const state = await getSupabaseState();
    const prj1 = state.tables.projects.find((p) => p.id === PRJ_IDS.PRJ_001);
    expect(prj1?.status).toBe("pending_approval");
  } finally {
    await reqCtx.close();
    await supCtx.close();
  }
});

test("[TC-RBAC-02] Public visitor / auditor has read-only access on /portal with details, criteria, AI scores, and tx record and zero mutation access", async ({
  page,
}) => {
  await installTestSession(page, null);
  await page.goto("/portal");

  await expect(page.getByText("Public Transparency Portal")).toBeVisible();
  await expect(page.getByText("Enterprise Cloud Backup Hardware")).toBeVisible();
  await expect(
    page.getByText(
      "0x5555555555555555555555555555555555555555555555555555555555555555"
    )
  ).toBeVisible();

  // Zero create / edit / bid / approve / reject / award / delete controls in UI
  // Note: word boundary \b avoids false-matching the "Awarded" tab label
  await expect(
    page.getByRole("button", {
      name: /\b(create|edit|submit.?bid|approve|reject|award|delete)\b/i,
    })
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", {
      name: /\b(create|edit|submit.?bid|approve|reject|award|delete)\b/i,
    })
  ).toHaveCount(0);

  // Direct mutation attempts without authorization must be denied
  const mutationStatuses = await page.evaluate(async (projectId) => {
    const calls = [
      fetch("/api/acquisitions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Unauthorized Portal Create" }),
      }),
      fetch("/api/admin/approve-project", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ project_id: projectId, status: "approve" }),
      }),
      fetch(`/api/acquisitions/${projectId}/award`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ supplier_id: "did:privy:sup-001" }),
      }),
      fetch(`/api/acquisitions/${projectId}`, { method: "PATCH" }),
      fetch(`/api/acquisitions/${projectId}`, { method: "DELETE" }),
    ];
    const results = await Promise.all(calls);
    return results.map((r) => r.status);
  }, PRJ_IDS.PRJ_005);

  for (const status of mutationStatuses) {
    expect([401, 403, 405]).toContain(status);
  }

  const state = await getSupabaseState();
  const prj5 = state.tables.projects.find((p) => p.id === PRJ_IDS.PRJ_005);
  expect(prj5?.status).toBe("awarded");

  // Read-only portal view should expose project criteria weights & AI evaluation scores
  await expect(page.getByText(/Specs\/Quality/i)).toBeVisible();
  await expect(page.getByText(/\b92\b|Strong technical alignment/i)).toBeVisible();
});

test("[TC-RBAC-03] Unverified supplier SUP-UNVERIFIED-01 is blocked from bidding and prompted to complete KYC (/dashboard/verify)", async ({
  page,
}) => {
  await installTestSession(page, E2E_PERSONAS.SUP_UNVERIFIED_01);

  await page.goto("/dashboard/acquisitions");
  await expect(page.getByText("Municipal Server Procurement")).toBeVisible();
  const verifyToBidLink = page
    .locator('a[href="/dashboard/verify"]', { hasText: /VERIFY_TO_BID/i })
    .first();
  await expect(verifyToBidLink).toBeVisible();

  await page.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_002}/bid`);
  await expect(page.getByText("Verification Required")).toBeVisible();
  await expect(
    page.locator('a[href="/dashboard/verify"]', { hasText: /Get Verified/i })
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /EXECUTE_PROPOSAL/i })
  ).toHaveCount(0);

  const apiBidStatus = await page.evaluate(
    async ({ projectId, userId }) => {
      const res = await fetch("/api/bids", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer token-sup-unverified",
        },
        body: JSON.stringify({
          project_id: projectId,
          supplier_id: userId,
          anonymous_alias: "Supplier-UNV1",
          on_chain_hash: "0x" + "1".repeat(64),
          bid_values: [
            {
              criterion_id: "00000000-0000-4000-8000-000000010201",
              proposed_value: "Unverified attempt",
            },
          ],
        }),
      });
      return res.status;
    },
    { projectId: PRJ_IDS.PRJ_002, userId: E2E_PERSONAS.SUP_UNVERIFIED_01.userId }
  );
  expect([400, 403]).toContain(apiBidStatus);

  const state = await getSupabaseState();
  const unverifiedBids = state.tables.bids.filter(
    (b) => b.supplier_id === E2E_PERSONAS.SUP_UNVERIFIED_01.userId
  );
  expect(unverifiedBids.length).toBe(0);
});

test("[TC-RBAC-04] Supplier SUP-001 is blocked from /evaluate, /workspace, and POST /award on PRJ-002", async ({
  page,
}) => {
  await installTestSession(page, E2E_PERSONAS.SUP_001);

  const awardRes = await page.request.post(
    `/api/acquisitions/${PRJ_IDS.PRJ_002}/award`,
    {
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer token-sup-001",
      },
      data: {
        supplier_id: "did:privy:sup-001",
        project_title: "Municipal Server Procurement",
      },
    }
  );
  expect(awardRes.status()).toBe(403);

  await page.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_002}/workspace`);
  await expect(
    page.getByPlaceholder("[ TYPE_MESSAGE_HERE... ]")
  ).toHaveCount(0);
  if (/\/workspace/.test(page.url())) {
    await expect(page.getByText(/ACCESS_DENIED/i)).toBeVisible();
  }

  await page.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_002}/evaluate`);
  await page.waitForLoadState("networkidle").catch(() => {});
  await expect(page.getByText(/EVALUATE_BIDS/i)).not.toBeVisible();
  if (/\/evaluate/.test(page.url())) {
    await expect(
      page.getByText(/access_denied|forbidden|unauthorized|not authorized/i)
    ).toBeVisible();
  }

  const state = await getSupabaseState();
  const prj2 = state.tables.projects.find((p) => p.id === PRJ_IDS.PRJ_002);
  expect(prj2?.status).toBe("open");
  expect(prj2?.awarded_supplier_id).toBeNull();
});
