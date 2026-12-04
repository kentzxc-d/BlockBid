import { describe, expect, it } from "vitest";
import { isDevPreviewAllowed } from "@/lib/topup-params";

describe("dev-topup-preview production guard", () => {
  it("disables dev preview route in production and allows in development/test", () => {
    expect(isDevPreviewAllowed("production")).toBe(false);
    expect(isDevPreviewAllowed("development")).toBe(true);
    expect(isDevPreviewAllowed("test")).toBe(true);
  });
});
