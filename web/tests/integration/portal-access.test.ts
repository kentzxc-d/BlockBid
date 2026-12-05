import { describe, it, expect } from "vitest";
import {
  INVALID_PORTAL_ACCESS_MESSAGE,
  isPortalAccessAllowed,
  resolveDashboardRouteForRole,
} from "@/lib/portal-access";

describe("Portal Access Guard & Non-Leaking Copy", () => {
  it("blocks suppliers from entering via officer intent", () => {
    expect(isPortalAccessAllowed("officer", "supplier")).toBe(false);
    expect(isPortalAccessAllowed("officer", "both")).toBe(false);
  });

  it("allows officer roles via officer intent", () => {
    expect(isPortalAccessAllowed("officer", "admin")).toBe(true);
    expect(isPortalAccessAllowed("officer", "ict_head")).toBe(true);
    expect(isPortalAccessAllowed("officer", "requestor")).toBe(true);
    expect(isPortalAccessAllowed("officer", "agency")).toBe(true);
  });

  it("blocks officer/admin/ict_head roles from entering via supplier intent", () => {
    expect(isPortalAccessAllowed("supplier", "admin")).toBe(false);
    expect(isPortalAccessAllowed("supplier", "ict_head")).toBe(false);
    expect(isPortalAccessAllowed("supplier", "requestor")).toBe(false);
    expect(isPortalAccessAllowed("supplier", "agency")).toBe(false);
  });

  it("allows suppliers via supplier intent and blocks banned accounts everywhere", () => {
    expect(isPortalAccessAllowed("supplier", "supplier")).toBe(true);
    expect(isPortalAccessAllowed("supplier", "both")).toBe(true);
    expect(isPortalAccessAllowed("supplier", "banned")).toBe(false);
    expect(isPortalAccessAllowed("officer", "banned")).toBe(false);
    expect(isPortalAccessAllowed(null, "banned")).toBe(false);
  });

  it("allows new users without a profile to proceed to onboarding", () => {
    expect(isPortalAccessAllowed("officer", null)).toBe(true);
    expect(isPortalAccessAllowed("supplier", undefined)).toBe(true);
  });

  it("routes each role to its proper dashboard workspace", () => {
    expect(resolveDashboardRouteForRole("admin")).toBe("/dashboard/admin");
    expect(resolveDashboardRouteForRole("ict_head")).toBe("/dashboard/admin");
    expect(resolveDashboardRouteForRole("requestor")).toBe("/dashboard/agency");
    expect(resolveDashboardRouteForRole("agency")).toBe("/dashboard/agency");
    expect(resolveDashboardRouteForRole("supplier")).toBe("/dashboard/supplier");
    expect(resolveDashboardRouteForRole("both")).toBe("/dashboard/supplier");
  });

  it("never leaks wallet registration or specific role names in the error copy", () => {
    const lower = INVALID_PORTAL_ACCESS_MESSAGE.toLowerCase();
    for (const forbidden of [
      "wallet",
      "registered as",
      "agency",
      "officer",
      "supplier",
      "admin",
      "requestor",
      "ict_head",
      "banned",
    ]) {
      expect(lower).not.toContain(forbidden);
    }
    expect(INVALID_PORTAL_ACCESS_MESSAGE.length).toBeGreaterThan(20);
  });
});
