import { describe, expect, it } from "vitest";
import {
  computeBidBondShortfall,
  computeTopUpBreakdown,
  isCardDetailsComplete,
  parseInitialAmount,
  sanitizeReturnTo,
} from "@/lib/topup-params";

describe("topup-params helpers", () => {
  it("computes 2.5% processing fee and centavos accurately", () => {
    expect(computeTopUpBreakdown(1000)).toEqual({
      subtotal: 1000,
      processingFee: 25,
      totalDue: 1025,
      amountCentavos: 102500,
    });
    expect(computeTopUpBreakdown(10000)).toEqual({
      subtotal: 10000,
      processingFee: 250,
      totalDue: 10250,
      amountCentavos: 1025000,
    });
  });

  it("computes bid bond shortfall for 1M budget, partial balance, and clamps sub-100 shortfall to 100", () => {
    expect(computeBidBondShortfall(1_000_000, 0)).toBe(10_000);
    expect(computeBidBondShortfall(1_000_000, 3_500)).toBe(6_500);
    expect(computeBidBondShortfall(500_000, 4_960)).toBe(100);
    expect(computeBidBondShortfall(1_000_000, 10_000)).toBe(0);
  });

  it("sanitizes returnTo against open redirects and path traversal", () => {
    expect(sanitizeReturnTo("/dashboard/acquisitions/abc-123/bid")).toBe(
      "/dashboard/acquisitions/abc-123/bid",
    );
    expect(sanitizeReturnTo("https://evil.com")).toBe("/dashboard");
    expect(sanitizeReturnTo("//evil.com/dashboard")).toBe("/dashboard");
    expect(sanitizeReturnTo("/dashboard/../admin")).toBe("/dashboard");
    expect(sanitizeReturnTo(null)).toBe("/dashboard");
  });

  it("parses and bounds initialAmount query parameter", () => {
    expect(parseInitialAmount("10000")).toBe(10000);
    expect(parseInitialAmount("50")).toBe(100);
    expect(parseInitialAmount("99999999")).toBe(5_000_000);
    expect(parseInitialAmount("abc")).toBeNull();
    expect(parseInitialAmount("")).toBeNull();
  });

  it("validates card completion before revealing billing address", () => {
    expect(isCardDetailsComplete("4343 4343 4343 4343", "08/29", "123")).toBe(true);
    expect(isCardDetailsComplete("4343 4343", "08/29", "123")).toBe(false);
    expect(isCardDetailsComplete("4343 4343 4343 4343", "13/29", "123")).toBe(false);
    expect(isCardDetailsComplete("4343 4343 4343 4343", "08/29", "12")).toBe(false);
  });
});
