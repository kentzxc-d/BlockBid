import { expect, test } from "@playwright/test";
import {
  E2E_PERSONAS,
  PRJ_IDS,
  commitBidOnChain,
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

test("[TC-PW-01] Requestor REQ-001 creates acquisition using Office Laptop autocomplete and 40/30/20/10 criteria defaults -> pending_approval", async ({
  page,
}) => {
  await installTestSession(page, E2E_PERSONAS.REQ_001);
  await page.goto("/dashboard/agency/new");

  const titleInput = page.getByPlaceholder("e.g. LAPTOP COMPUTER");
  await expect(titleInput).toBeVisible();

  await titleInput.fill("Office Laptop");
  await expect(page.getByText("Historical SRP Found:")).toBeVisible();
  await page.getByRole("button", { name: /Office Laptop/i }).click();

  const budgetInput = page.getByPlaceholder("5000000");
  await expect(budgetInput).toHaveValue("50000");
  await budgetInput.fill("2500000");

  await page
    .getByPlaceholder(
      "Describe the items needed, minimum specs, and delivery location..."
    )
    .fill("Procurement of 50 office laptops for Cebu City Hall departments.");
  await page.getByPlaceholder("e.g. CEBU CITY HALL").fill("Cebu City Hall");
  await page.getByPlaceholder("e.g. JUAN DELA CRUZ").fill("Elena Santos");
  await page.getByPlaceholder("e.g. 0917-123-4567").fill("+63-32-555-0101");
  await page.locator('input[type="date"]').fill("2026-12-15");

  // Verify default 40% / 30% / 20% / 10% = 100% evaluation criteria
  const criteriaNameInputs = page.getByPlaceholder("CRITERIA_NAME");
  await expect(criteriaNameInputs).toHaveCount(4);
  await expect(criteriaNameInputs.nth(0)).toHaveValue("Specs/Quality");
  await expect(criteriaNameInputs.nth(1)).toHaveValue("Price");
  await expect(criteriaNameInputs.nth(2)).toHaveValue("Supplier Reputation");
  await expect(criteriaNameInputs.nth(3)).toHaveValue("Delivery Time");

  const weightInputs = page.locator('input[max="100"]');
  await expect(weightInputs).toHaveCount(4);
  await expect(weightInputs.nth(0)).toHaveValue("40");
  await expect(weightInputs.nth(1)).toHaveValue("30");
  await expect(weightInputs.nth(2)).toHaveValue("20");
  await expect(weightInputs.nth(3)).toHaveValue("10");
  await expect(
    page.getByText("[ STATUS: VALID ] Weights equal 100%.")
  ).toBeVisible();

  const publishBtn = page.getByRole("button", {
    name: /PUBLISH_ACQUISITION_REQUEST/i,
  });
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
    (p) => p.title === "Office Laptop"
  );
  expect(created).toBeTruthy();
  expect(created?.requestor_id).toBe(E2E_PERSONAS.REQ_001.userId);
  expect(created?.status).toBe("pending_approval");
  expect(created?.created_at).toBeTruthy();

  const createdCriteria = state.tables.project_criteria.filter(
    (c) => c.project_id === created?.id
  );
  expect(createdCriteria.length).toBe(4);
  const weightSum = createdCriteria.reduce(
    (sum, c) => sum + Number(c.weight_percentage || 0),
    0
  );
  expect(weightSum).toBe(100);
});

test("[TC-PW-02] Blank Title/Deadline and 120% weight total disable submit, and Distribute Evenly resets 4 criteria to 25% each", async ({
  page,
}) => {
  const initialState = await getSupabaseState();
  const initialProjectCount = initialState.tables.projects.length;

  await installTestSession(page, E2E_PERSONAS.REQ_001);
  await page.goto("/dashboard/agency/new");

  const titleInput = page.getByPlaceholder("e.g. LAPTOP COMPUTER");
  const deadlineInput = page.locator('input[type="date"]');
  await expect(titleInput).toHaveValue("");
  await expect(deadlineInput).toHaveValue("");

  // Change Specs/Quality from 40% to 60% -> 120% total
  const weightInputs = page.locator('input[max="100"]');
  await weightInputs.nth(0).fill("60");

  await expect(
    page.getByText("[ STATUS: INVALID ] Currently at 120%. Must equal exactly 100%.")
  ).toBeVisible();
  await expect(page.getByText("120%").first()).toBeVisible();
  await expect(page.getByText("ERR: MATRIX_WEIGHT_TOTAL != 100")).toBeVisible();

  const publishBtn = page.getByRole("button", {
    name: /PUBLISH_ACQUISITION_REQUEST/i,
  });
  await expect(publishBtn).toBeDisabled();

  await page.getByRole("button", { name: /Distribute_Evenly/i }).click();
  for (let i = 0; i < 4; i++) {
    await expect(weightInputs.nth(i)).toHaveValue("25");
  }
  await expect(
    page.getByText("[ STATUS: VALID ] Weights equal 100%.")
  ).toBeVisible();

  // Still disabled while Title or Deadline is blank
  await expect(publishBtn).toBeDisabled();
  await expect(page.getByText("ERR: PROJECT_TITLE_EMPTY")).toBeVisible();

  const afterState = await getSupabaseState();
  expect(afterState.tables.projects.length).toBe(initialProjectCount);
});

test("[TC-PW-03] Admin ADMIN-001 approves pending project PRJ-001 -> tx_hash saved, status open, visible on /dashboard/acquisitions", async ({
  page,
}) => {
  await installTestSession(page, E2E_PERSONAS.ADMIN_001);
  await page.goto("/dashboard/admin");

  await expect(page.getByText("PLATFORM_OVERVIEW")).toBeVisible();
  await expect(
    page.getByText("City Hall IT Infrastructure Upgrade")
  ).toBeVisible();

  const prj1Card = page
    .locator("div, article, section, tr")
    .filter({ hasText: "City Hall IT Infrastructure Upgrade" })
    .filter({ has: page.getByRole("button", { name: /APPROVE/i }) })
    .last();
  const approveBtn = prj1Card.getByRole("button", { name: /APPROVE/i }).first();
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
  expect(prj1?.tx_hash || prj1?.on_chain_hash).toMatch(/^0x[a-fA-F0-9]{64}$/);

  await page.goto("/dashboard/acquisitions");
  await expect(
    page.getByText("City Hall IT Infrastructure Upgrade")
  ).toBeVisible();
});

test("[TC-PW-04] Admin ADMIN-001 rejects pending project PRJ-004 with reason -> rejected status, reason, reviewer, timestamp saved", async ({
  page,
}) => {
  const rejectionReason =
    "Budget and technical specifications do not match department procurement plan";

  await installTestSession(page, E2E_PERSONAS.ADMIN_001);
  await page.goto("/dashboard/admin");

  await expect(page.getByText("PLATFORM_OVERVIEW")).toBeVisible();
  await expect(page.getByText("Department Workstation Refresh")).toBeVisible();

  const projectCard = page
    .locator("div, article, section, tr")
    .filter({ hasText: "Department Workstation Refresh" })
    .filter({ has: page.getByRole("button", { name: /REJECT/i }) })
    .last();
  await projectCard.getByRole("button", { name: /REJECT/i }).first().click();

  const rejectDialog = page
    .locator('[role="dialog"], div.fixed')
    .filter({ has: page.locator("textarea, input[type='text']") });
  const rejectScope =
    (await rejectDialog.count()) > 0 ? rejectDialog.last() : projectCard;

  await rejectScope
    .locator("textarea, input[type='text']")
    .first()
    .fill(rejectionReason);

  const [rejectRes] = await Promise.all([
    page.waitForResponse(
      (res) =>
        res.url().includes("/api/admin/approve-project") &&
        res.request().method() === "POST"
    ),
    rejectScope
      .getByRole("button", { name: /CONFIRM.*REJECT|SUBMIT.*REJECT|REJECT/i })
      .last()
      .click(),
  ]);

  expect(rejectRes.status()).toBe(200);
  const state = await getSupabaseState();
  const prj4 = state.tables.projects.find((p) => p.id === PRJ_IDS.PRJ_004);
  expect(prj4?.status).toBe("rejected");
  expect(prj4?.rejection_reason).toBe(rejectionReason);
  expect(prj4?.reviewer_id || prj4?.reviewed_by).toBe(
    E2E_PERSONAS.ADMIN_001.userId
  );
  expect(prj4?.reviewed_at || prj4?.rejected_at).toBeTruthy();
});

test("[TC-PW-05] Verified supplier SUP-001 submits blind bid on PRJ-002 (Reputation hidden, 1% bond locked, /dashboard/my-bids shows bid)", async ({
  page,
}) => {
  await installTestSession(page, E2E_PERSONAS.SUP_001);
  await page.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_002}/bid`);

  const executeBtn = page.getByRole("button", { name: /EXECUTE_PROPOSAL/i });
  await expect(executeBtn).toBeVisible();

  // Blind bidding: Supplier Reputation must not be exposed as a manual input
  await expect(page.getByPlaceholder(/SUPPLIER_REPUTATION/i)).toHaveCount(0);
  await expect(
    page.locator("label", { hasText: /Supplier Reputation/i })
  ).toHaveCount(0);

  await page
    .getByPlaceholder("INPUT_SPECS/QUALITY...")
    .fill("Redundant rackmount servers with enterprise NVMe and 5yr NBD SLA.");
  await page.getByPlaceholder("INPUT_PRICE...").fill("2400000");
  await page.getByPlaceholder("INPUT_DELIVERY_TIME...").fill("14 Days");

  await executeBtn.click();
  await expect(page.getByText(/25,000/).first()).toBeVisible();

  const confirmBtn = page.getByRole("button", { name: /CONFIRM[_ ]SUBMISSION/i });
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
  expect(submitted?.anonymous_alias).toMatch(/^Supplier-/i);

  await page.goto("/dashboard/my-bids");
  await expect(page.getByText("Municipal Server Procurement")).toBeVisible();
});

test("[TC-PW-06] Requestor REQ-001 evaluates sealed bids on PRJ-002 with Gemini AI and awards winner revealing real company identity", async ({
  page,
}) => {
  await seedExtraBid(
    {
      id: "00000000-0000-4000-8000-000000000299",
      project_id: PRJ_IDS.PRJ_002,
      supplier_id: E2E_PERSONAS.SUP_001.userId,
      anonymous_alias: "Supplier-3F8A",
      status: "submitted",
      on_chain_hash:
        "0x9999999999999999999999999999999999999999999999999999999999999999",
      ai_score: null,
      ai_reasoning: null,
    },
    [
      {
        bid_id: "00000000-0000-4000-8000-000000000299",
        criteria_id: "00000000-0000-4000-8000-000000010201",
        value: "Dual Xeon Gold servers with hot-swap PSU and 5-year NBD SLA.",
      },
      {
        bid_id: "00000000-0000-4000-8000-000000000299",
        criteria_id: "00000000-0000-4000-8000-000000010202",
        value: "2,300,000 PHPB",
      },
      {
        bid_id: "00000000-0000-4000-8000-000000000299",
        criteria_id: "00000000-0000-4000-8000-000000010204",
        value: "10 Days",
      },
    ]
  );

  // Commit SUP-001's bid & 1% bond (25,000 PHPB on 2.5M PRJ-002) on Hardhat so BlockBid.finalizeAward succeeds
  await commitBidOnChain({
    supplierAddress: E2E_PERSONAS.SUP_001.walletAddress,
    projectId: PRJ_IDS.PRJ_002,
    bidHash: "0x" + "9".repeat(64),
    bondWei: phpb(25_000),
  });

  await installTestSession(page, E2E_PERSONAS.REQ_001);
  await page.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_002}/evaluate`);

  await expect(page.getByText(/EVALUATE_BIDS/i)).toBeVisible();
  await expect(page.getByText("Supplier-3F8A")).toBeVisible();
  await expect(page.getByText("Supplier-7B2C")).toBeVisible();
  await expect(page.getByText(/AI Matrix Breakdown/i)).toBeVisible();
  await expect(page.getByText(/Supplier Reputation/i).first()).toBeVisible();

  const winningCard = page
    .locator("div.rounded-md.overflow-hidden")
    .filter({ hasText: "Supplier-3F8A" })
    .first();
  const awardButton = winningCard.getByRole("button", {
    name: /Award Contract/i,
  });
  if (!(await awardButton.isVisible())) {
    await winningCard.getByText("Supplier-3F8A").first().click();
  }
  await expect(awardButton).toBeVisible();
  await awardButton.click();

  const [awardRes] = await Promise.all([
    page.waitForResponse(
      (res) =>
        res.url().includes(`/api/acquisitions/${PRJ_IDS.PRJ_002}/award`) &&
        res.request().method() === "POST"
    ),
    page.getByRole("button", { name: /CONFIRM[_ ]AWARD/i }).click(),
  ]);

  expect(awardRes.status()).toBe(200);
  await expect(page.getByText("Apex Tech Solutions")).toBeVisible();

  const stateAfterAward = await getSupabaseState();
  const prj2 = stateAfterAward.tables.projects.find(
    (p) => p.id === PRJ_IDS.PRJ_002
  );
  expect(prj2?.status).toBe("awarded");
  expect(prj2?.awarded_supplier_id).toBe(E2E_PERSONAS.SUP_001.userId);

  await page.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_002}/workspace`);
  await expect(page.getByText(/\[ WORKSPACE:/i)).toBeVisible();
});

test("[TC-PW-07] Post-award Workspace chat and dual-party sign-off by SUP-001 and REQ-001 complete PRJ-005 and increment SUP-001 reputation", async ({
  browser,
}) => {
  const initialState = await getSupabaseState();
  const initialRep = initialState.tables.profiles.find(
    (p) => p.id === E2E_PERSONAS.SUP_001.userId
  )?.reputation_score;
  expect(initialRep).toBe(80);

  const supContext = await browser.newContext();
  const reqContext = await browser.newContext();
  const supPage = await supContext.newPage();
  const reqPage = await reqContext.newPage();

  try {
    await installTestSession(supPage, E2E_PERSONAS.SUP_001);
    await supPage.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_005}/workspace`);

    await expect(
      supPage.getByPlaceholder("[ TYPE_MESSAGE_HERE... ]")
    ).toBeVisible();
    await supPage
      .getByPlaceholder("[ TYPE_MESSAGE_HERE... ]")
      .fill("50 laptops delivered to City Hall");
    await supPage.getByRole("button", { name: /TRANSMIT/i }).click();
    await expect(
      supPage.getByText("50 laptops delivered to City Hall")
    ).toBeVisible();

    await supPage.getByRole("button", { name: /MARK AS COMPLETED/i }).click();
    const [supSignRes] = await Promise.all([
      supPage.waitForResponse((res) => res.url().includes("/sign-off")),
      supPage.getByRole("button", { name: /AUTHORIZE & SIGN/i }).click(),
    ]);
    expect(supSignRes.status()).toBe(200);
    await expect(supPage.getByText("[ SIGNED ]")).toBeVisible();
    await expect(supPage.getByText("[ AWAITING ]")).toBeVisible();

    // Requestor REQ-001 sees message in workspace and completes second sign-off
    await installTestSession(reqPage, E2E_PERSONAS.REQ_001);
    await reqPage.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_005}/workspace`);
    await expect(
      reqPage.getByText("50 laptops delivered to City Hall")
    ).toBeVisible();

    await reqPage.getByRole("button", { name: /MARK AS COMPLETED/i }).click();
    const [reqSignRes] = await Promise.all([
      reqPage.waitForResponse((res) => res.url().includes("/sign-off")),
      reqPage.getByRole("button", { name: /AUTHORIZE & SIGN/i }).click(),
    ]);
    expect(reqSignRes.status()).toBe(200);

    await expect(reqPage.getByText("PROJECT COMPLETED")).toBeVisible();
    await expect(
      reqPage.getByPlaceholder("[ WORKSPACE LOCKED. COMPLETED. ]")
    ).toBeDisabled();

    const finalState = await getSupabaseState();
    const closedPrj = finalState.tables.projects.find(
      (p) => p.id === PRJ_IDS.PRJ_005
    );
    expect(closedPrj?.status).toBe("closed");

    const lockedBond = await getLockedBondWei(
      PRJ_IDS.PRJ_005,
      E2E_PERSONAS.SUP_001.walletAddress
    );
    expect(lockedBond).toBe(phpb(0));

    const updatedRep = finalState.tables.profiles.find(
      (p) => p.id === E2E_PERSONAS.SUP_001.userId
    )?.reputation_score;
    expect(updatedRep).toBeGreaterThan(initialRep);
  } finally {
    await supContext.close();
    await reqContext.close();
  }
});
