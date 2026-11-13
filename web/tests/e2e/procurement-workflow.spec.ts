import { expect, test } from "@playwright/test";
import {
  BID_IDS,
  E2E_PERSONAS,
  PRJ_IDS,
  getLockedBondWei,
  getPhpbBalanceWei,
  getSupabaseState,
  installTestSession,
  phpb,
  resetHarnessState,
  seedExtraBid,
} from "./helpers/e2e-helpers";

test.beforeEach(async () => {
  await resetHarnessState();
});

test("[TC-PW-01] Requestor REQ-001 creates acquisition with 100% matrix weights and persists as pending_approval", async ({
  page,
}) => {
  await installTestSession(page, E2E_PERSONAS.REQ_001);
  await page.goto("/dashboard/agency/new");

  await expect(
    page.getByPlaceholder("e.g. LAPTOP COMPUTER")
  ).toBeVisible();

  await page.getByPlaceholder("e.g. LAPTOP COMPUTER").fill("Smart Campus Laptops");
  await page
    .getByPlaceholder(
      "Describe the items needed, minimum specs, and delivery location..."
    )
    .fill("Procurement of 25 enterprise laptops with 3-year onsite warranty.");
  await page.getByPlaceholder("5000000").fill("500000");
  await page.getByPlaceholder("e.g. CEBU CITY HALL").fill("Cebu City Hall");
  await page.getByPlaceholder("e.g. JUAN DELA CRUZ").fill("Elena Santos");
  await page.getByPlaceholder("e.g. 0917-123-4567").fill("+63-32-555-0101");
  await page.locator('input[type="date"]').fill("2026-12-31");

  // Trigger weight validation check: modify first weight so sum != 100
  const firstCriterionWeight = page.locator('input[max="100"]');
  await firstCriterionWeight.first().fill("10");
  await expect(page.getByText("ERR: MATRIX_WEIGHT_TOTAL != 100")).toBeVisible();

  const publishBtn = page.getByRole("button", {
    name: /PUBLISH_ACQUISITION_REQUEST/i,
  });
  await expect(publishBtn).toBeDisabled();

  await page.getByRole("button", { name: /Distribute_Evenly/i }).click();
  await expect(publishBtn).toBeEnabled();

  const [createRes] = await Promise.all([
    page.waitForResponse(
      (res) =>
        res.url().includes("/api/acquisitions") &&
        res.request().method() === "POST"
    ),
    publishBtn.click(),
  ]);

  expect(createRes.status()).toBe(201);
  await expect(page).toHaveURL(/\/dashboard\/(agency|my-acquisitions)/);

  const state = await getSupabaseState();
  const created = state.tables.projects.find(
    (p) => p.title === "Smart Campus Laptops"
  );
  expect(created).toBeTruthy();
  expect(created?.status).toBe("pending_approval");
  const createdCriteria = state.tables.project_criteria.filter(
    (c) => c.project_id === created?.id
  );
  expect(createdCriteria.length).toBeGreaterThan(0);
});

test("[TC-PW-02] Admin ADMIN-001 reviews pending acquisition PRJ-001 and approves it to open", async ({
  page,
}) => {
  await installTestSession(page, E2E_PERSONAS.ADMIN_001);
  await page.goto("/dashboard/admin");

  await expect(page.getByText("PLATFORM_OVERVIEW")).toBeVisible();
  await expect(
    page.getByText("City Hall IT Infrastructure Upgrade")
  ).toBeVisible();

  const approveBtn = page.getByRole("button", { name: /APPROVE/i }).first();
  await expect(approveBtn).toBeVisible();

  const [approveRes] = await Promise.all([
    page.waitForResponse(
      (res) =>
        res.url().includes("/api/admin/approve-project") &&
        res.request().method() === "POST"
    ),
    approveBtn.click(),
  ]);

  expect(approveRes.status()).toBe(200);
  const state = await getSupabaseState();
  const prj1 = state.tables.projects.find((p) => p.id === PRJ_IDS.PRJ_001);
  expect(prj1?.status).toBe("open");
});

test("[TC-PW-03] Verified supplier SUP-001 sees blind criteria (no Supplier Reputation) and locks 1% PHPB bond on PRJ-002", async ({
  page,
}) => {
  await installTestSession(page, E2E_PERSONAS.SUP_001);
  await page.goto("/dashboard/acquisitions");
  await expect(page.getByText("Municipal Server Procurement")).toBeVisible();

  await page.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_002}/bid`);
  const executeBtn = page.getByRole("button", { name: /EXECUTE_PROPOSAL/i });
  await expect(executeBtn).toBeVisible();

  // Blind bidding: Supplier Reputation must not be exposed as a supplier input field
  await expect(page.getByPlaceholder(/SUPPLIER_REPUTATION/i)).toHaveCount(0);

  await page
    .getByPlaceholder("INPUT_SPECS/QUALITY...")
    .fill("Redundant rackmount servers with enterprise NVMe and 5yr NBD SLA.");
  await page.getByPlaceholder("INPUT_PRICE...").fill("2350000");
  await page.getByPlaceholder("INPUT_DELIVERY_TIME...").fill("14 days");

  await executeBtn.click();
  await expect(page.getByText(/25,000/).first()).toBeVisible();

  const confirmBtn = page.getByRole("button", { name: /CONFIRM_SUBMISSION/i });
  await expect(confirmBtn).toBeVisible();

  const [bidRes] = await Promise.all([
    page.waitForResponse(
      (res) =>
        res.url().includes("/api/bids") && res.request().method() === "POST"
    ),
    confirmBtn.click(),
  ]);

  expect(bidRes.status()).toBe(201);

  const lockedWei = await getLockedBondWei(
    PRJ_IDS.PRJ_002,
    E2E_PERSONAS.SUP_001.walletAddress
  );
  expect(lockedWei).toBe(phpb(25_000));

  const remainingBalance = await getPhpbBalanceWei(
    E2E_PERSONAS.SUP_001.walletAddress
  );
  expect(remainingBalance).toBe(phpb(75_000));

  const state = await getSupabaseState();
  const submitted = state.tables.bids.find(
    (b) =>
      b.project_id === PRJ_IDS.PRJ_002 &&
      b.supplier_id === E2E_PERSONAS.SUP_001.userId
  );
  expect(submitted).toBeTruthy();
  expect(submitted?.on_chain_hash).toMatch(/^0x[a-fA-F0-9]{64}$/);
});

test("[TC-PW-04] Requestor REQ-001 evaluates PRJ-002 bids, persists disqualification across reload, and awards winner", async ({
  page,
}) => {
  await seedExtraBid(
    {
      id: "00000000-0000-4000-8000-000000000299",
      project_id: PRJ_IDS.PRJ_002,
      supplier_id: E2E_PERSONAS.SUP_001.userId,
      anonymous_alias: "Supplier-1A9F",
      status: "submitted",
      on_chain_hash:
        "0x9999999999999999999999999999999999999999999999999999999999999999",
      ai_score: null,
      ai_reasoning: null,
    },
    [
      {
        bid_id: "00000000-0000-4000-8000-000000000299",
        criterion_id: "00000000-0000-4000-8000-000000010201",
        proposed_value: "Dual Xeon Gold servers with hot-swap PSU.",
      },
      {
        bid_id: "00000000-0000-4000-8000-000000000299",
        criterion_id: "00000000-0000-4000-8000-000000010202",
        proposed_value: "2200000",
      },
      {
        bid_id: "00000000-0000-4000-8000-000000000299",
        criterion_id: "00000000-0000-4000-8000-000000010204",
        proposed_value: "10 days",
      },
    ]
  );

  await installTestSession(page, E2E_PERSONAS.REQ_001);
  await page.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_002}/evaluate`);

  await expect(page.getByText(/EVALUATE_BIDS/i)).toBeVisible();
  const disqualifyButtons = page.getByRole("button", {
    name: /Disqualify Bid/i,
  });
  await expect(disqualifyButtons.first()).toBeVisible();

  await disqualifyButtons.first().click();
  await page
    .getByPlaceholder(
      "E.g. Proposal does not meet minimum technical specifications..."
    )
    .fill("Missing certified redundancy compliance.");
  await page.getByRole("button", { name: /^DISQUALIFY$/i }).click();

  // Reload to verify disqualification persisted in DB (not React state only)
  await page.reload();
  const stateAfterDisqualify = await getSupabaseState();
  const disqualifiedBids = stateAfterDisqualify.tables.bids.filter(
    (b) => b.project_id === PRJ_IDS.PRJ_002 && b.status === "disqualified"
  );
  expect(disqualifiedBids.length).toBe(1);

  const awardButton = page
    .getByRole("button", { name: /Award Contract/i })
    .first();
  await awardButton.click();

  const [awardRes] = await Promise.all([
    page.waitForResponse(
      (res) =>
        res.url().includes(`/api/acquisitions/${PRJ_IDS.PRJ_002}/award`) &&
        res.request().method() === "POST"
    ),
    page.getByRole("button", { name: /CONFIRM_AWARD/i }).click(),
  ]);

  expect(awardRes.status()).toBe(200);
  const stateAfterAward = await getSupabaseState();
  const prj2 = stateAfterAward.tables.projects.find(
    (p) => p.id === PRJ_IDS.PRJ_002
  );
  expect(prj2?.status).toBe("awarded");
});

test("[TC-PW-05] Dual sign-off by REQ-001 and SUP-001 on PRJ-005 closes project and increments supplier reputation", async ({
  browser,
}) => {
  const initialState = await getSupabaseState();
  const initialRep = initialState.tables.profiles.find(
    (p) => p.id === E2E_PERSONAS.SUP_001.userId
  )?.reputation_score;
  expect(initialRep).toBe(80);

  const reqContext = await browser.newContext();
  const supContext = await browser.newContext();
  const reqPage = await reqContext.newPage();
  const supPage = await supContext.newPage();

  try {
    await installTestSession(reqPage, E2E_PERSONAS.REQ_001);
    await installTestSession(supPage, E2E_PERSONAS.SUP_001);

    await Promise.all([
      reqPage.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_005}/workspace`),
      supPage.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_005}/workspace`),
    ]);

    await expect(
      reqPage.getByRole("button", { name: /MARK AS COMPLETED/i })
    ).toBeVisible();
    await expect(
      supPage.getByRole("button", { name: /MARK AS COMPLETED/i })
    ).toBeVisible();

    await reqPage.getByRole("button", { name: /MARK AS COMPLETED/i }).click();
    const [reqSignRes] = await Promise.all([
      reqPage.waitForResponse((res) => res.url().includes("/sign-off")),
      reqPage.getByRole("button", { name: /AUTHORIZE & SIGN/i }).click(),
    ]);
    expect(reqSignRes.status()).toBe(200);

    await supPage.getByRole("button", { name: /MARK AS COMPLETED/i }).click();
    const [supSignRes] = await Promise.all([
      supPage.waitForResponse((res) => res.url().includes("/sign-off")),
      supPage.getByRole("button", { name: /AUTHORIZE & SIGN/i }).click(),
    ]);
    expect(supSignRes.status()).toBe(200);

    await expect(
      supPage.getByPlaceholder("[ WORKSPACE LOCKED. COMPLETED. ]")
    ).toBeVisible();

    const finalState = await getSupabaseState();
    const closedPrj = finalState.tables.projects.find(
      (p) => p.id === PRJ_IDS.PRJ_005
    );
    expect(closedPrj?.status).toBe("closed");

    const updatedRep = finalState.tables.profiles.find(
      (p) => p.id === E2E_PERSONAS.SUP_001.userId
    )?.reputation_score;
    expect(updatedRep).toBeGreaterThan(initialRep);
  } finally {
    await reqContext.close();
    await supContext.close();
  }
});

test("[TC-PW-06] Supplier SUP-001 inspects /dashboard/my-bids and sees accurate status and authentic on_chain_hash", async ({
  page,
}) => {
  await installTestSession(page, E2E_PERSONAS.SUP_001);
  await page.goto("/dashboard/my-bids");

  await expect(page.getByText("Enterprise Cloud Backup Hardware")).toBeVisible();
  await page.getByRole("button", { name: /VIEW_DETAILS/i }).first().click();

  await expect(
    page.getByText(
      "0x5555555555555555555555555555555555555555555555555555555555555555"
    )
  ).toBeVisible();
  await expect(
    page.getByText("b53d0128-37d5-457b-9c4a-08b7c093fb7d")
  ).toHaveCount(0);
});

test("[TC-PW-07] Public transparency /portal lists awarded/closed contracts unauthenticated with search filtering", async ({
  page,
}) => {
  await installTestSession(page, null);
  await page.goto("/portal");

  await expect(page.getByText("Enterprise Cloud Backup Hardware")).toBeVisible();

  const searchInput = page.getByPlaceholder("Search title or contract hash...");
  await searchInput.fill("Enterprise Cloud");
  await expect(page.getByText("Enterprise Cloud Backup Hardware")).toBeVisible();

  await searchInput.fill("NoSuchTenderTitleXYZ");
  await expect(page.getByText("Enterprise Cloud Backup Hardware")).toHaveCount(
    0
  );

  await searchInput.fill("");
  await expect(page.getByText("Enterprise Cloud Backup Hardware")).toBeVisible();
});
