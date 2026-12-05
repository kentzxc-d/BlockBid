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
  setAiFault,
  setSupabaseFault,
} from "./helpers/e2e-helpers";

test.beforeEach(async () => {
  await resetHarnessState();
});

test("[TC-AUD-01] Public Portal and My Bids display authentic on-chain hashes, aliases, and timestamps", async ({
  browser,
}) => {
  const pubCtx = await browser.newContext();
  const supCtx = await browser.newContext();
  const pubPage = await pubCtx.newPage();
  const supPage = await supCtx.newPage();

  try {
    await installTestSession(pubPage, null);
    await pubPage.goto("/portal");

    await expect(
      pubPage.getByText("Enterprise Cloud Backup Hardware")
    ).toBeVisible();

    // Public audit record must expose authentic on-chain transaction hash, alias, and timestamps
    const txLink = pubPage
      .getByRole("link", { name: /View on Polygon|0x[a-fA-F0-9]{6,}/i })
      .first();
    await expect(txLink).toBeVisible();
    const portalHref = await txLink.getAttribute("href");
    expect(portalHref).toMatch(/\/tx\/0x[a-fA-F0-9]{64}/);

    await expect(pubPage.getByText("Supplier-9C4E")).toBeVisible();
    await expect(
      pubPage.getByText(
        "0x5555555555555555555555555555555555555555555555555555555555555555"
      )
    ).toBeVisible();

    // Authenticated supplier view in My Bids must also show real bid hash & alias (no hardcoded fallback)
    await installTestSession(supPage, E2E_PERSONAS.SUP_001);
    await supPage.goto("/dashboard/my-bids");
    await expect(
      supPage.getByText("Enterprise Cloud Backup Hardware")
    ).toBeVisible();
    await supPage.getByRole("button", { name: /VIEW[_ ]DETAILS/i }).first().click();

    await expect(
      supPage.getByText(
        "0x5555555555555555555555555555555555555555555555555555555555555555"
      )
    ).toBeVisible();
    await expect(supPage.getByText("Supplier-9C4E")).toBeVisible();
    await expect(
      supPage.getByText("b53d0128-37d5-457b-9c4a-08b7c093fb7d")
    ).toHaveCount(0);
  } finally {
    await pubCtx.close();
    await supCtx.close();
  }
});

test("[TC-AUD-02] Public Portal Completed audit record exposes AI scores, status transitions, revealed winner, sign-offs, and settlement hash", async ({
  browser,
}) => {
  const supCtx = await browser.newContext();
  const reqCtx = await browser.newContext();
  const pubCtx = await browser.newContext();
  const supPage = await supCtx.newPage();
  const reqPage = await reqCtx.newPage();
  const pubPage = await pubCtx.newPage();

  try {
    // Complete PRJ-005 via dual sign-off first so it moves to Completed on /portal
    await installTestSession(supPage, E2E_PERSONAS.SUP_001);
    await installTestSession(reqPage, E2E_PERSONAS.REQ_001);

    await Promise.all([
      supPage.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_005}/workspace`),
      reqPage.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_005}/workspace`),
    ]);

    await supPage.getByRole("button", { name: /MARK AS COMPLETED/i }).click();
    await Promise.all([
      supPage.waitForResponse((r) => r.url().includes("/sign-off")),
      supPage.getByRole("button", { name: /AUTHORIZE & SIGN/i }).click(),
    ]);

    await reqPage.getByRole("button", { name: /MARK AS COMPLETED/i }).click();
    await Promise.all([
      reqPage.waitForResponse((r) => r.url().includes("/sign-off")),
      reqPage.getByRole("button", { name: /AUTHORIZE & SIGN/i }).click(),
    ]);

    await installTestSession(pubPage, null);
    await pubPage.goto("/portal");
    await pubPage.getByRole("button", { name: /^Completed$/i }).click();

    const prj5Card = pubPage
      .locator(".grid > *")
      .filter({ hasText: "Enterprise Cloud Backup Hardware" })
      .first();
    await expect(prj5Card).toBeVisible();

    // Audit record inside PRJ-005 card must reveal winning supplier identity, AI evaluation breakdown, status trail, sign-offs & tx hash
    await expect(prj5Card.getByText(/Apex Tech Solutions/i)).toBeVisible();
    await expect(prj5Card.getByText(/92|Specs\/Quality/i)).toBeVisible();
    await expect(prj5Card.getByText(/Open/i)).toBeVisible();
    await expect(prj5Card.getByText(/Awarded/i)).toBeVisible();
    await expect(prj5Card.getByText(/Elena Santos|Requestor/i)).toBeVisible();
    await expect(
      prj5Card.getByRole("link", { name: /View on Polygon|0x[a-fA-F0-9]{6,}/i }).first()
    ).toBeVisible();
  } finally {
    await supCtx.close();
    await reqCtx.close();
    await pubCtx.close();
  }
});

test("[TC-AUD-03] Submitted bids, AI evaluations, and portal audit records are immutable in UI and API", async ({
  browser,
}) => {
  const supCtx = await browser.newContext();
  const pubCtx = await browser.newContext();
  const supPage = await supCtx.newPage();
  const pubPage = await pubCtx.newPage();

  try {
    // 1. SUP-001 inspecting BID-005 on /dashboard/my-bids sees zero Edit/Delete/Withdraw controls
    await installTestSession(supPage, E2E_PERSONAS.SUP_001);
    await supPage.goto("/dashboard/my-bids");
    await expect(
      supPage.getByText("Enterprise Cloud Backup Hardware")
    ).toBeVisible();
    await supPage.getByRole("button", { name: /VIEW[_ ]DETAILS/i }).first().click();

    await expect(
      supPage.getByRole("button", {
        name: /Edit|Modify|Update|Delete|Remove|Withdraw/i,
      })
    ).toHaveCount(0);
    await expect(
      supPage.getByRole("link", { name: /Edit|Delete/i })
    ).toHaveCount(0);

    // 2. Public visitor on /portal sees zero Edit/Delete/Override controls on audit records
    await installTestSession(pubPage, null);
    await pubPage.goto("/portal");
    await expect(
      pubPage.getByText("Enterprise Cloud Backup Hardware")
    ).toBeVisible();
    await expect(
      pubPage.getByRole("button", {
        name: /Edit|Modify|Delete|Remove|Override/i,
      })
    ).toHaveCount(0);

    // 3. Direct PUT/PATCH/DELETE API calls to /api/bids, /api/bids/[id], and /api/evaluate-bids are denied
    const statuses = await supPage.evaluate(
      async ({ bidId, projectId, token }) => {
        const headers = {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        };
        const requests = [
          fetch("/api/bids", {
            method: "PUT",
            headers,
            body: JSON.stringify({ id: bidId, status: "withdrawn" }),
          }),
          fetch(`/api/bids/${bidId}`, {
            method: "PATCH",
            headers,
            body: JSON.stringify({ ai_score: 100 }),
          }),
          fetch(`/api/bids/${bidId}`, {
            method: "DELETE",
            headers,
          }),
          fetch("/api/evaluate-bids", {
            method: "PUT",
            headers,
            body: JSON.stringify({ project_id: projectId }),
          }),
          fetch("/api/evaluate-bids", {
            method: "DELETE",
            headers,
            body: JSON.stringify({ project_id: projectId }),
          }),
        ];
        const responses = await Promise.all(requests);
        return responses.map((r) => r.status);
      },
      {
        bidId: BID_IDS.BID_005,
        projectId: PRJ_IDS.PRJ_005,
        token: E2E_PERSONAS.SUP_001.token,
      }
    );

    for (const status of statuses) {
      expect([401, 403, 404, 405]).toContain(status);
    }

    // 4. Verify BID-005 remains completely untouched in DB
    const state = await getSupabaseState();
    const bid5 = state.tables.bids.find((b) => b.id === BID_IDS.BID_005);
    expect(bid5?.status).toBe("won");
    expect(bid5?.ai_score).toBe(92);
    expect(bid5?.on_chain_hash).toBe("0x" + "5".repeat(64));
  } finally {
    await supCtx.close();
    await pubCtx.close();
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

    const confirmA = pageA.getByRole("button", { name: /CONFIRM[_ ]SUBMISSION/i });
    const confirmB = pageB.getByRole("button", { name: /CONFIRM[_ ]SUBMISSION/i });
    await expect(confirmA).toBeVisible();
    await expect(confirmB).toBeVisible();

    await Promise.all([confirmA.click(), confirmB.click()]);

    await expect
      .poll(
        async () => {
          const l6 = await getLockedBondWei(
            PRJ_IDS.PRJ_006,
            E2E_PERSONAS.SUP_003.walletAddress
          );
          const l7 = await getLockedBondWei(
            PRJ_IDS.PRJ_007,
            E2E_PERSONAS.SUP_003.walletAddress
          );
          return l6 + l7;
        },
        { timeout: 10_000 }
      )
      .toBeGreaterThan(phpb(0));

    // Allow both concurrent on-chain + API flows to finish settling
    await pageA.waitForTimeout(1500);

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

    const confirmA = pageA.getByRole("button", { name: /CONFIRM[_ ]SUBMISSION/i });
    const confirmB = pageB.getByRole("button", { name: /CONFIRM[_ ]SUBMISSION/i });
    await expect(confirmA).toBeVisible();
    await expect(confirmB).toBeVisible();

    await Promise.all([confirmA.click(), confirmB.click()]);

    await expect
      .poll(
        async () => {
          const l8 = await getLockedBondWei(
            PRJ_IDS.PRJ_008,
            E2E_PERSONAS.SUP_004.walletAddress
          );
          const l9 = await getLockedBondWei(
            PRJ_IDS.PRJ_009,
            E2E_PERSONAS.SUP_004.walletAddress
          );
          return l8 + l9;
        },
        { timeout: 12_000 }
      )
      .toBe(phpb(70_000));

    // Allow both trailing POST /api/bids requests to finish
    await pageA.waitForTimeout(1500);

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

test("[TC-TXN-03] Rapid double-click disables submission button immediately and creates at most 1 bond lock and 1 bid record", async ({
  page,
}) => {
  await installTestSession(page, E2E_PERSONAS.SUP_001);
  await page.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_010}/bid`);

  await expect(
    page.getByRole("button", { name: /EXECUTE_PROPOSAL/i })
  ).toBeVisible();

  await page.getByPlaceholder("INPUT_SPECS/QUALITY...").fill("Traffic Controller Bid");
  await page.getByPlaceholder("INPUT_PRICE...").fill("1900000");
  await page.getByPlaceholder("INPUT_DELIVERY_TIME...").fill("18 days");

  await page.getByRole("button", { name: /EXECUTE_PROPOSAL/i }).click();

  const modal = page
    .locator("div.fixed")
    .filter({ hasText: "Confirm Bid Submission" });
  const submitBtn = modal.getByRole("button", { name: /CONFIRM[_ ]SUBMISSION/i });
  await expect(submitBtn).toBeVisible();
  await expect(submitBtn).toHaveText(/CONFIRM[_ ]SUBMISSION/i);
  await expect(submitBtn).toBeEnabled();

  await submitBtn.click({ noWaitAfter: true });

  // Button must immediately switch to disabled loading state to block duplicate submission
  await expect(submitBtn).toBeDisabled();
  await expect(submitBtn).toHaveText(
    /SECURING GAS FEE|PROCESSING ON-CHAIN|Submitting/i
  );

  // Forced second rapid click while disabled must not submit a duplicate bond or bid
  await submitBtn.click({ force: true, timeout: 1000 }).catch(() => { });

  await expect
    .poll(
      () =>
        getLockedBondWei(PRJ_IDS.PRJ_010, E2E_PERSONAS.SUP_001.walletAddress),
      { timeout: 10_000 }
    )
    .toBe(phpb(20_000));

  await page.waitForTimeout(1000);

  const locked = await getLockedBondWei(
    PRJ_IDS.PRJ_010,
    E2E_PERSONAS.SUP_001.walletAddress
  );
  expect(locked).toBe(phpb(20_000));

  const balance = await getPhpbBalanceWei(E2E_PERSONAS.SUP_001.walletAddress);
  expect(balance).toBe(phpb(80_000));

  const state = await getSupabaseState();
  const sup1Prj10Bids = state.tables.bids.filter(
    (b) =>
      b.project_id === PRJ_IDS.PRJ_010 &&
      b.supplier_id === E2E_PERSONAS.SUP_001.userId
  );
  expect(sup1Prj10Bids.length).toBe(1);
});

test("[TC-ERR-01] DB failure shows clean error with zero orphan project, and retry after recovery succeeds", async ({
  page,
}) => {
  await installTestSession(page, E2E_PERSONAS.REQ_001);
  await setSupabaseFault({
    table: "project_criteria",
    method: "POST",
    status: 500,
    message: "Simulated database write failure",
  });

  await page.goto("/dashboard/agency/new");
  const titleInput = page.getByPlaceholder("e.g. LAPTOP COMPUTER");
  await expect(titleInput).toBeVisible();

  await titleInput.fill("Network Routers");
  await page
    .getByPlaceholder("Describe the items needed, minimum specs, and delivery location...")
    .fill("Enterprise Gigabit Routers for city branches");
  await page.getByPlaceholder("5000000").fill("400000");
  await page.getByPlaceholder("e.g. CEBU CITY HALL").fill("Cebu City Hall");
  await page.getByPlaceholder("e.g. JUAN DELA CRUZ").fill("Juan Dela Cruz");
  await page.getByPlaceholder("e.g. 0917-123-4567").fill("0917-123-4567");
  await page.locator('input[type="date"]').fill("2027-06-30");

  const [failRes] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.url().includes("/api/acquisitions") && r.request().method() === "POST"
    ),
    page.getByRole("button", { name: /PUBLISH[_ ]ACQUISITION[_ ]REQUEST/i }).click(),
  ]);
  expect(failRes.status()).toBeGreaterThanOrEqual(400);

  // Visible error feedback must be shown inside <main> without leaving orphan rows
  await expect(
    page
      .locator("main")
      .locator(".text-danger, .text-red-500, .text-red-400, .text-destructive")
      .or(
        page
          .locator("main")
          .getByText(/error|failed|unable to create|database/i)
      )
      .first()
  ).toBeVisible();

  const faultState = await getSupabaseState();
  const orphanProjects = faultState.tables.projects.filter(
    (p) => p.title === "Network Routers"
  );
  expect(orphanProjects.length).toBe(0);

  // Step 4: Clear DB fault and retry submitting Network Routers cleanly
  await setSupabaseFault(null);
  const [retryRes] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.url().includes("/api/acquisitions") && r.request().method() === "POST"
    ),
    page.getByRole("button", { name: /PUBLISH[_ ]ACQUISITION[_ ]REQUEST/i }).click(),
  ]);
  expect(retryRes.status()).toBe(201);

  const recoveredState = await getSupabaseState();
  const createdProjects = recoveredState.tables.projects.filter(
    (p) => p.title === "Network Routers"
  );
  expect(createdProjects.length).toBe(1);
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
  const modal = page
    .locator("div.fixed")
    .filter({ hasText: "Confirm Bid Submission" });
  const confirmBtn = modal.locator("button").nth(1);
  await confirmBtn.click();

  await expect(confirmBtn).toBeEnabled();
  await expect(
    page
      .locator("main")
      .getByText(
        /user rejected|rejected the request|transaction rejected|signature denied|request rejected|error submitting/i
      )
      .first()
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

test("[TC-ERR-03] AI Enhance failure on /dashboard/agency/new preserves draft description, recovers button state, and still permits submission", async ({
  page,
}) => {
  await installTestSession(page, E2E_PERSONAS.REQ_001);
  await setAiFault({
    mode: "error",
    status: 500,
    error: "Gemini upstream timeout",
  });

  await page.goto("/dashboard/agency/new");
  const draft = "Need 30 ergonomic office chairs with lumbar support";
  const descriptionBox = page.getByPlaceholder(
    "Describe the items needed, minimum specs, and delivery location..."
  );
  await expect(descriptionBox).toBeVisible();
  await descriptionBox.fill(draft);

  const enhanceBtn = page.getByRole("button", { name: /ENHANCE_WITH_AI/i });
  const [aiRes] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/ai/enhance")),
    enhanceBtn.click(),
  ]);
  expect(aiRes.status()).toBe(500);

  // Loading state must resolve cleanly and preserve requestor's original draft description
  await expect(enhanceBtn).toBeVisible();
  await expect(enhanceBtn).toBeEnabled();
  await expect(enhanceBtn).toHaveText(/ENHANCE_WITH_AI/i);
  await expect(descriptionBox).toHaveValue(draft);

  // Clear AI fault and verify user can still submit the acquisition normally
  await setAiFault({ mode: "none" });
  await page.getByPlaceholder("e.g. LAPTOP COMPUTER").fill("Ergonomic Office Chairs");
  await page.getByPlaceholder("5000000").fill("300000");
  await page.getByPlaceholder("e.g. CEBU CITY HALL").fill("Cebu City Hall");
  await page.getByPlaceholder("e.g. JUAN DELA CRUZ").fill("Juan Dela Cruz");
  await page.getByPlaceholder("e.g. 0917-123-4567").fill("0917-123-4567");
  await page.locator('input[type="date"]').fill("2027-06-30");

  const [submitRes] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.url().includes("/api/acquisitions") && r.request().method() === "POST"
    ),
    page.getByRole("button", { name: /PUBLISH[_ ]ACQUISITION[_ ]REQUEST/i }).click(),
  ]);
  expect(submitRes.status()).toBe(201);
});
