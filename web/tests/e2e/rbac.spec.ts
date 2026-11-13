import { expect, test } from "@playwright/test";
import {
  E2E_PERSONAS,
  PRJ_IDS,
  installTestSession,
  resetHarnessState,
} from "./helpers/e2e-helpers";

test.beforeEach(async () => {
  await resetHarnessState();
});

test("[TC-RBAC-01] Unauthenticated guest can browse public /portal and is blocked from protected /dashboard routes", async ({
  page,
}) => {
  await installTestSession(page, null);

  await page.goto("/portal");
  await expect(page.getByText("Enterprise Cloud Backup Hardware")).toBeVisible();

  await page.goto("/dashboard/admin");
  await expect(page).not.toHaveURL(/\/dashboard\/admin/);
  await expect(page.getByText("PLATFORM_OVERVIEW")).not.toBeVisible();

  await page.goto("/dashboard/agency/new");
  await expect(page).not.toHaveURL(/\/dashboard\/agency\/new/);
  await expect(
    page.getByRole("button", { name: /PUBLISH_ACQUISITION_REQUEST/i })
  ).not.toBeVisible();

  await page.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_002}/bid`);
  await expect(page).not.toHaveURL(/\/dashboard\/acquisitions\/.*\/bid/);
  await expect(
    page.getByRole("button", { name: /EXECUTE_PROPOSAL/i })
  ).not.toBeVisible();
});

test("[TC-RBAC-02] Requestor REQ-001 can open agency creation page but is blocked from admin and supplier bid pages", async ({
  page,
}) => {
  await installTestSession(page, E2E_PERSONAS.REQ_001);

  await page.goto("/dashboard/agency/new");
  await expect(
    page.getByRole("button", { name: /PUBLISH_ACQUISITION_REQUEST/i })
  ).toBeVisible();

  await page.goto("/dashboard/admin");
  await expect(page).not.toHaveURL(/\/dashboard\/admin/);
  await expect(page.getByText("PLATFORM_OVERVIEW")).not.toBeVisible();

  await page.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_002}/bid`);
  await expect(page).not.toHaveURL(/\/dashboard\/acquisitions\/.*\/bid/);
  await expect(
    page.getByRole("button", { name: /EXECUTE_PROPOSAL/i })
  ).not.toBeVisible();
});

test("[TC-RBAC-03] Unverified supplier SUP-UNVERIFIED-01 is blocked from accessing bid submission", async ({
  page,
}) => {
  await installTestSession(page, E2E_PERSONAS.SUP_UNVERIFIED_01);

  await page.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_002}/bid`);
  await expect(
    page.getByRole("button", { name: /EXECUTE_PROPOSAL/i })
  ).not.toBeVisible();
  await expect(page).not.toHaveURL(/\/dashboard\/acquisitions\/.*\/bid/);
});

test("[TC-RBAC-04] Supplier SUP-001 is blocked from Admin Command Center and Requestor Evaluate/Award pages", async ({
  page,
}) => {
  await installTestSession(page, E2E_PERSONAS.SUP_001);

  await page.goto("/dashboard/admin");
  await expect(page).not.toHaveURL(/\/dashboard\/admin/);
  await expect(page.getByText("PLATFORM_OVERVIEW")).not.toBeVisible();

  await page.goto(`/dashboard/acquisitions/${PRJ_IDS.PRJ_002}/evaluate`);
  await expect(page.getByText(/EVALUATE_BIDS/i)).not.toBeVisible();
  await expect(page).not.toHaveURL(/\/dashboard\/acquisitions\/.*\/evaluate/);
});
