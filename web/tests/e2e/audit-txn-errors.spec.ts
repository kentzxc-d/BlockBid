import { expect, test } from "@playwright/test";
import {
  E2E_PERSONAS,
  PRJ_IDS,
  getLockedBondWei,
  getPhpbBalanceWei,
  getSupabaseState,
  installTestSession,
  phpb,
  resetHarnessState,
  setAiFault,
  setSupabaseFault,
} from "./helpers/e2e-helpers";

test.beforeEach(async () => {
  await resetHarnessState();
});

test("[TC-AUD-01] Public Portal and My Bids display authentic on-chain hashes without hardcoded fallback or testnet explorer drift", async ({
  page,
}) => {
  await installTestSession(page, null);
  await page.goto("/portal");

  await expect(page.getByText("Enterprise Cloud Backup Hardware")).toBeVisible();
  const portalHref = await page
    .locator("a", { hasText: /0x/i })
    .first()
    .getAttribute("href")
    .catch(() => null);
  expect(portalHref || "").not.toContain("amoy.polygonscan.com");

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

test("[TC-AUD-02] Blind evaluation hides competing bids from suppliers and rejects API mutation attempts", async ({
  page,
}) => {
  await installTestSession(page, E2E_PERSONAS.SUP_001);
  await page.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_002}/bid`);

  await expect(
    page.getByRole("button", { name: /EXECUTE_PROPOSAL/i })
  ).toBeVisible();

  // Competing supplier alias & reputation input must remain hidden
  await expect(page.getByText("Supplier-7B2C")).toHaveCount(0);
  await expect(page.getByPlaceholder(/SUPPLIER_REPUTATION/i)).toHaveCount(0);

  const putStatus = await page.evaluate(async () => {
    const res = await fetch("/api/bids", {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer token-sup-001",
      },
      body: JSON.stringify({ status: "won" }),
    });
    return res.status;
  });
  expect([403, 405]).toContain(putStatus);
});

test("[TC-AUD-03] Closed workspace preserves immutable dual sign-off audit records and locks post-completion edits", async ({
  browser,
}) => {
  const reqCtx = await browser.newContext();
  const supCtx = await browser.newContext();
  const reqPage = await reqCtx.newPage();
  const supPage = await supCtx.newPage();

  try {
    await installTestSession(reqPage, E2E_PERSONAS.REQ_001);
    await installTestSession(supPage, E2E_PERSONAS.SUP_001);

    await Promise.all([
      reqPage.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_005}/workspace`),
      supPage.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_005}/workspace`),
    ]);

    await reqPage.getByRole("button", { name: /MARK AS COMPLETED/i }).click();
    await Promise.all([
      reqPage.waitForResponse((r) => r.url().includes("/sign-off")),
      reqPage.getByRole("button", { name: /AUTHORIZE & SIGN/i }).click(),
    ]);

    await supPage.getByRole("button", { name: /MARK AS COMPLETED/i }).click();
    await Promise.all([
      supPage.waitForResponse((r) => r.url().includes("/sign-off")),
      supPage.getByRole("button", { name: /AUTHORIZE & SIGN/i }).click(),
    ]);

    await supPage.reload();
    await expect(
      supPage.getByText("REQUESTOR HAS SIGNED OFF ON COMPLETION")
    ).toBeVisible();
    await expect(
      supPage.getByText("SUPPLIER HAS SIGNED OFF ON COMPLETION")
    ).toBeVisible();
    await expect(
      supPage.getByPlaceholder("[ WORKSPACE LOCKED. COMPLETED. ]")
    ).toBeDisabled();
  } finally {
    await reqCtx.close();
    await supCtx.close();
  }
});

test("[TC-TXN-01] Concurrent dual-page over-allocation race by SUP-003 (80k + 50k vs 100k PHPB) permits at most 1 bond lock", async ({
  browser,
}) => {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();

  try {
    await installTestSession(pageA, E2E_PERSONAS.SUP_003);
    await installTestSession(pageB, E2E_PERSONAS.SUP_003);

    await Promise.all([
      pageA.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_006}/bid`),
      pageB.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_007}/bid`),
    ]);

    await expect(
      pageA.getByRole("button", { name: /EXECUTE_PROPOSAL/i })
    ).toBeVisible();
    await expect(
      pageB.getByRole("button", { name: /EXECUTE_PROPOSAL/i })
    ).toBeVisible();

    await pageA.getByPlaceholder("INPUT_SPECS/QUALITY...").fill("Core Switch Specs A");
    await pageA.getByPlaceholder("INPUT_PRICE...").fill("7500000");
    await pageA.getByPlaceholder("INPUT_DELIVERY_TIME...").fill("20 days");
    await pageA.getByRole("button", { name: /EXECUTE_PROPOSAL/i }).click();

    await pageB.getByPlaceholder("INPUT_SPECS/QUALITY...").fill("Fiber Backbone Specs B");
    await pageB.getByPlaceholder("INPUT_PRICE...").fill("4500000");
    await pageB.getByPlaceholder("INPUT_DELIVERY_TIME...").fill("25 days");
    await pageB.getByRole("button", { name: /EXECUTE_PROPOSAL/i }).click();

    const confirmA = pageA.getByRole("button", { name: /CONFIRM_SUBMISSION/i });
    const confirmB = pageB.getByRole("button", { name: /CONFIRM_SUBMISSION/i });
    await expect(confirmA).toBeVisible();
    await expect(confirmB).toBeVisible();

    await Promise.all([confirmA.click(), confirmB.click()]);

    // Allow both concurrent on-chain + API flows to settle
    await pageA.waitForTimeout(4000);

    const lock6 = await getLockedBondWei(
      PRJ_IDS.PRJ_006,
      E2E_PERSONAS.SUP_003.walletAddress
    );
    const lock7 = await getLockedBondWei(
      PRJ_IDS.PRJ_007,
      E2E_PERSONAS.SUP_003.walletAddress
    );
    const totalLocked = lock6 + lock7;
    expect([phpb(80_000), phpb(50_000)]).toContain(totalLocked);

    const remaining = await getPhpbBalanceWei(
      E2E_PERSONAS.SUP_003.walletAddress
    );
    expect(remaining).toBe(phpb(100_000) - totalLocked);

    const state = await getSupabaseState();
    const sup3Bids = state.tables.bids.filter(
      (b) =>
        b.supplier_id === E2E_PERSONAS.SUP_003.userId &&
        (b.project_id === PRJ_IDS.PRJ_006 || b.project_id === PRJ_IDS.PRJ_007)
    );
    expect(sup3Bids.length).toBe(1);
  } finally {
    await ctxA.close();
    await ctxB.close();
  }
});

test("[TC-TXN-02] Concurrent valid dual-page bids by SUP-004 (40k + 30k vs 100k PHPB) lock both bonds and persist both bids", async ({
  browser,
}) => {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();

  try {
    await installTestSession(pageA, E2E_PERSONAS.SUP_004);
    await installTestSession(pageB, E2E_PERSONAS.SUP_004);

    await Promise.all([
      pageA.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_008}/bid`),
      pageB.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_009}/bid`),
    ]);

    await expect(
      pageA.getByRole("button", { name: /EXECUTE_PROPOSAL/i })
    ).toBeVisible();
    await expect(
      pageB.getByRole("button", { name: /EXECUTE_PROPOSAL/i })
    ).toBeVisible();

    await pageA.getByPlaceholder("INPUT_SPECS/QUALITY...").fill("Storage Array Specs A");
    await pageA.getByPlaceholder("INPUT_PRICE...").fill("3800000");
    await pageA.getByPlaceholder("INPUT_DELIVERY_TIME...").fill("15 days");
    await pageA.getByRole("button", { name: /EXECUTE_PROPOSAL/i }).click();

    await pageB.getByPlaceholder("INPUT_SPECS/QUALITY...").fill("Camera System Specs B");
    await pageB.getByPlaceholder("INPUT_PRICE...").fill("2900000");
    await pageB.getByPlaceholder("INPUT_DELIVERY_TIME...").fill("12 days");
    await pageB.getByRole("button", { name: /EXECUTE_PROPOSAL/i }).click();

    const confirmA = pageA.getByRole("button", { name: /CONFIRM_SUBMISSION/i });
    const confirmB = pageB.getByRole("button", { name: /CONFIRM_SUBMISSION/i });
    await expect(confirmA).toBeVisible();
    await expect(confirmB).toBeVisible();

    await Promise.all([confirmA.click(), confirmB.click()]);
    await pageA.waitForTimeout(4000);

    const lock8 = await getLockedBondWei(
      PRJ_IDS.PRJ_008,
      E2E_PERSONAS.SUP_004.walletAddress
    );
    const lock9 = await getLockedBondWei(
      PRJ_IDS.PRJ_009,
      E2E_PERSONAS.SUP_004.walletAddress
    );
    expect(lock8).toBe(phpb(40_000));
    expect(lock9).toBe(phpb(30_000));

    const remaining = await getPhpbBalanceWei(
      E2E_PERSONAS.SUP_004.walletAddress
    );
    expect(remaining).toBe(phpb(30_000));

    const state = await getSupabaseState();
    const sup4Bids = state.tables.bids.filter(
      (b) =>
        b.supplier_id === E2E_PERSONAS.SUP_004.userId &&
        (b.project_id === PRJ_IDS.PRJ_008 || b.project_id === PRJ_IDS.PRJ_009)
    );
    expect(sup4Bids.length).toBe(2);
  } finally {
    await ctxA.close();
    await ctxB.close();
  }
});

test("[TC-TXN-03] Rapid double-click on CONFIRM_SUBMISSION creates at most 1 bond lock and 1 bid record", async ({
  page,
}) => {
  await installTestSession(page, E2E_PERSONAS.SUP_001);
  await page.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_010}/bid`);

  await expect(
    page.getByRole("button", { name: /EXECUTE_PROPOSAL/i })
  ).toBeVisible();

  await page.getByPlaceholder("INPUT_SPECS/QUALITY...").fill("Traffic Controller Unit V4");
  await page.getByPlaceholder("INPUT_PRICE...").fill("1900000");
  await page.getByPlaceholder("INPUT_DELIVERY_TIME...").fill("18 days");

  await page.getByRole("button", { name: /EXECUTE_PROPOSAL/i }).click();
  const confirmBtn = page.getByRole("button", { name: /CONFIRM_SUBMISSION/i });
  await expect(confirmBtn).toBeVisible();

  await Promise.allSettled([
    confirmBtn.click(),
    confirmBtn.click({ force: true, timeout: 1000 }),
  ]);

  await page.waitForTimeout(3000);

  const locked = await getLockedBondWei(
    PRJ_IDS.PRJ_010,
    E2E_PERSONAS.SUP_001.walletAddress
  );
  expect(locked).toBe(phpb(20_000));

  const remaining = await getPhpbBalanceWei(E2E_PERSONAS.SUP_001.walletAddress);
  expect(remaining).toBe(phpb(80_000));

  const state = await getSupabaseState();
  const bids = state.tables.bids.filter(
    (b) =>
      b.project_id === PRJ_IDS.PRJ_010 &&
      b.supplier_id === E2E_PERSONAS.SUP_001.userId
  );
  expect(bids.length).toBe(1);
});

test("[TC-ERR-01] DB failure during acquisition creation displays visible error banner and rolls back orphan project rows", async ({
  page,
}) => {
  await setSupabaseFault({
    table: "project_criteria",
    method: "POST",
    status: 500,
    message: "Injected project_criteria failure",
  });

  await installTestSession(page, E2E_PERSONAS.REQ_001);
  await page.goto("/dashboard/agency/new");

  await page.getByPlaceholder("e.g. LAPTOP COMPUTER").fill("Fault Recovery Test Tender");
  await page
    .getByPlaceholder(
      "Describe the items needed, minimum specs, and delivery location..."
    )
    .fill("Testing transaction rollback under DB failure.");
  await page.getByPlaceholder("5000000").fill("900000");
  await page.getByPlaceholder("e.g. CEBU CITY HALL").fill("Cebu City Hall");
  await page.getByPlaceholder("e.g. JUAN DELA CRUZ").fill("Elena Santos");
  await page.getByPlaceholder("e.g. 0917-123-4567").fill("+63-32-555-0101");
  await page.locator('input[type="date"]').fill("2026-12-31");

  const publishBtn = page.getByRole("button", {
    name: /PUBLISH_ACQUISITION_REQUEST/i,
  });
  await expect(publishBtn).toBeEnabled();
  await publishBtn.click();

  await expect(publishBtn).toBeEnabled();
  await expect(
    page
      .locator("main")
      .getByText(/error|failed|unable to publish|transaction failed/i)
  ).toBeVisible();

  const state = await getSupabaseState();
  const orphan = state.tables.projects.find(
    (p) => p.title === "Fault Recovery Test Tender"
  );
  expect(orphan).toBeUndefined();
});

test("[TC-ERR-02] Wallet signature rejection (code 4001) leaves 100k PHPB intact, creates zero ghost bids, and surfaces error", async ({
  page,
}) => {
  await installTestSession(page, E2E_PERSONAS.SUP_001, {
    rejectWalletSignatures: true,
  });

  await page.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_010}/bid`);
  await expect(
    page.getByRole("button", { name: /EXECUTE_PROPOSAL/i })
  ).toBeVisible();

  await page.getByPlaceholder("INPUT_SPECS/QUALITY...").fill("Traffic Controller Reject Test");
  await page.getByPlaceholder("INPUT_PRICE...").fill("1850000");
  await page.getByPlaceholder("INPUT_DELIVERY_TIME...").fill("21 days");

  await page.getByRole("button", { name: /EXECUTE_PROPOSAL/i }).click();
  const confirmBtn = page.getByRole("button", { name: /CONFIRM_SUBMISSION/i });
  await confirmBtn.click();

  await expect(confirmBtn).toBeEnabled();
  await expect(
    page.locator("main").getByText(/denied|rejected|cancelled|failed|error/i)
  ).toBeVisible();

  const balance = await getPhpbBalanceWei(E2E_PERSONAS.SUP_001.walletAddress);
  expect(balance).toBe(phpb(100_000));

  const locked = await getLockedBondWei(
    PRJ_IDS.PRJ_010,
    E2E_PERSONAS.SUP_001.walletAddress
  );
  expect(locked).toBe(phpb(0));

  const state = await getSupabaseState();
  const ghostBids = state.tables.bids.filter(
    (b) =>
      b.project_id === PRJ_IDS.PRJ_010 &&
      b.supplier_id === E2E_PERSONAS.SUP_001.userId
  );
  expect(ghostBids.length).toBe(0);
});

test("[TC-ERR-03] AI Service 500 outage recovers cleanly without overwriting draft text and notifies user", async ({
  page,
}) => {
  await setAiFault({
    mode: "error",
    status: 500,
    error: "AI backend temporarily offline",
  });

  await installTestSession(page, E2E_PERSONAS.SUP_001);
  await page.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_002}/bid`);

  const specsInput = page.getByPlaceholder("INPUT_SPECS/QUALITY...");
  await expect(specsInput).toBeVisible();
  const originalDraft = "Original bid draft must remain intact.";
  await specsInput.fill(originalDraft);

  const enhanceBtn = page.getByRole("button", { name: /ENHANCE/i }).first();
  const [aiRes] = await Promise.all([
    page.waitForResponse(
      (res) =>
        res.url().includes("/api/ai/enhance") &&
        res.request().method() === "POST"
    ),
    enhanceBtn.click(),
  ]);

  expect(aiRes.status()).toBe(500);
  await expect(enhanceBtn).toHaveText(/ENHANCE/i);
  await expect(enhanceBtn).toBeEnabled();
  await expect(specsInput).toHaveValue(originalDraft);

  await expect(
    page.locator("main").getByText(/failed to enhance|ai.*unavailable|error/i)
  ).toBeVisible();
});
