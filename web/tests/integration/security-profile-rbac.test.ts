import { describe, expect, it, vi } from "vitest";
import { GET as getProfile, PATCH as patchProfile, POST as postProfile } from "@/app/api/user/profile/route";
import { POST as createAcquisition } from "@/app/api/acquisitions/route";
import { isUserBanned, privy } from "@/lib/auth";
import {
  buildJsonRequest,
  createTestSupabaseClient,
  getTable,
  PERSONA_BY_CODE,
  setFault,
} from "../helpers/api-test-client";

describe("Security: Profile RBAC & Mass-Assignment", () => {
  it("rejects POST /api/user/profile attempting self-assignment to admin or ict_head", async () => {
    const res = await postProfile(
      buildJsonRequest("/api/user/profile", {
        method: "POST",
        token: "token-sup-001",
        body: { id: PERSONA_BY_CODE["SUP-001"].id, role: "admin" },
      }),
    );
    expect(res.status).toBe(400);
    const prof = getTable("profiles").find((p) => p.id === PERSONA_BY_CODE["SUP-001"].id);
    expect(prof?.role).toBe("supplier");

    const ictRes = await postProfile(
      buildJsonRequest("/api/user/profile", {
        method: "POST",
        token: "token-sup-001",
        body: { id: PERSONA_BY_CODE["SUP-001"].id, role: "ict_head" },
      }),
    );
    expect(ictRes.status).toBe(400);
    const profAfter = getTable("profiles").find((p) => p.id === PERSONA_BY_CODE["SUP-001"].id);
    expect(profAfter?.role).toBe("supplier");
  });

  it("prevents existing users from overwriting their existing role via POST /api/user/profile", async () => {
    const adminRes = await postProfile(
      buildJsonRequest("/api/user/profile", {
        method: "POST",
        token: "token-admin-001",
        body: {
          id: PERSONA_BY_CODE["ADMIN-001"].id,
          role: "supplier",
          nickname: "BlockBid Admin Updated",
        },
      }),
    );
    expect(adminRes.status).toBe(200);
    const adminProf = getTable("profiles").find((p) => p.id === PERSONA_BY_CODE["ADMIN-001"].id);
    expect(adminProf?.role).toBe("admin");
    expect(adminProf?.nickname).toBe("BlockBid Admin Updated");

    const supRes = await postProfile(
      buildJsonRequest("/api/user/profile", {
        method: "POST",
        token: "token-sup-001",
        body: {
          id: PERSONA_BY_CODE["SUP-001"].id,
          role: "requestor",
          nickname: "Apex Tech Updated",
        },
      }),
    );
    expect(supRes.status).toBe(200);
    const supProf = getTable("profiles").find((p) => p.id === PERSONA_BY_CODE["SUP-001"].id);
    expect(supProf?.role).toBe("supplier");
    expect(supProf?.nickname).toBe("Apex Tech Updated");
  });

  it("strips privileged fields on PATCH /api/user/profile (role, verification_status, reputation_score)", async () => {
    const res = await patchProfile(
      buildJsonRequest("/api/user/profile", {
        method: "PATCH",
        token: "token-sup-unverified",
        body: {
          id: PERSONA_BY_CODE["SUP-UNVERIFIED-01"].id,
          nickname: "Updated Vendor",
          role: "admin",
          verification_status: "verified",
          reputation_score: 100,
        },
      }),
    );
    expect(res.status).toBe(200);
    const prof = getTable("profiles").find((p) => p.id === PERSONA_BY_CODE["SUP-UNVERIFIED-01"].id);
    expect(prof?.nickname).toBe("Updated Vendor");
    expect(prof?.role).toBe("supplier");
    expect(prof?.verification_status).toBe("unverified");
    expect(prof?.reputation_score).toBe(0);
  });

  it("blocks banned users from calling POST or PATCH /api/user/profile with 403", async () => {
    const supabase = createTestSupabaseClient();
    const { error: banErr } = await supabase
      .from("profiles")
      .update({ role: "banned" })
      .eq("id", PERSONA_BY_CODE["SUP-001"].id);
    expect(banErr).toBeNull();

    const postRes = await postProfile(
      buildJsonRequest("/api/user/profile", {
        method: "POST",
        token: "token-sup-001",
        body: {
          id: PERSONA_BY_CODE["SUP-001"].id,
          role: "supplier",
          nickname: "Unban Attempt",
        },
      }),
    );
    expect(postRes.status).toBe(403);
    let supProf = getTable("profiles").find((p) => p.id === PERSONA_BY_CODE["SUP-001"].id);
    expect(supProf?.role).toBe("banned");

    const patchRes = await patchProfile(
      buildJsonRequest("/api/user/profile", {
        method: "PATCH",
        token: "token-sup-001",
        body: {
          id: PERSONA_BY_CODE["SUP-001"].id,
          nickname: "Banned Update Attempt",
        },
      }),
    );
    expect(patchRes.status).toBe(403);
    supProf = getTable("profiles").find((p) => p.id === PERSONA_BY_CODE["SUP-001"].id);
    expect(supProf?.nickname).toBe("Apex Tech Solutions");
  });

  it("requires authentication on GET /api/user/profile and hides PII from other non-admin users", async () => {
    const unauth = await getProfile(
      new Request(`http://localhost/api/user/profile?id=${PERSONA_BY_CODE["SUP-001"].id}`),
    );
    expect(unauth.status).toBe(401);

    const otherUser = await getProfile(
      buildJsonRequest(`/api/user/profile?id=${PERSONA_BY_CODE["SUP-001"].id}`, {
        method: "GET",
        token: "token-sup-002",
      }),
    );
    expect(otherUser.status).toBe(200);
    const body = await otherUser.json();
    expect(body.profile.contact_number).toBeUndefined();
    expect(body.profile.contact_name).toBeUndefined();
    expect(body.profile.wallet_address).toBeUndefined();
    expect(body.profile.nickname).toBe("Apex Tech Solutions");

    const selfUser = await getProfile(
      buildJsonRequest(`/api/user/profile?id=${PERSONA_BY_CODE["SUP-001"].id}`, {
        method: "GET",
        token: "token-sup-001",
      }),
    );
    expect(selfUser.status).toBe(200);
    const selfBody = await selfUser.json();
    expect(selfBody.profile.contact_number).toBeTruthy();
    expect(selfBody.profile.contact_name).toBeTruthy();

    const adminUser = await getProfile(
      buildJsonRequest(`/api/user/profile?id=${PERSONA_BY_CODE["SUP-001"].id}`, {
        method: "GET",
        token: "token-admin-001",
      }),
    );
    expect(adminUser.status).toBe(200);
    const adminBody = await adminUser.json();
    expect(adminBody.profile.contact_number).toBeTruthy();
    expect(adminBody.profile.contact_name).toBeTruthy();
  });

  it("blocks suppliers from creating acquisitions via POST /api/acquisitions", async () => {
    const res = await createAcquisition(
      buildJsonRequest("/api/acquisitions", {
        method: "POST",
        token: "token-sup-001",
        body: {
          requestor_id: PERSONA_BY_CODE["SUP-001"].id,
          title: "Unauthorized Supplier Project",
          deadline: "2026-12-31T23:59:59.999Z",
          criteria: [{ name: "Price", weight: 100 }],
        },
      }),
    );
    expect(res.status).toBe(403);
  });

  it("blocks banned users from mutating acquisitions", async () => {
    const supabase = createTestSupabaseClient();
    const { error: banErr } = await supabase
      .from("profiles")
      .update({ role: "banned" })
      .eq("id", PERSONA_BY_CODE["REQ-001"].id);
    expect(banErr).toBeNull();

    const res = await createAcquisition(
      buildJsonRequest("/api/acquisitions", {
        method: "POST",
        token: "token-req-001",
        body: {
          requestor_id: PERSONA_BY_CODE["REQ-001"].id,
          title: "Banned User Project",
          deadline: "2026-12-31T23:59:59.999Z",
          criteria: [{ name: "Price", weight: 100 }],
        },
      }),
    );
    expect(res.status).toBe(403);
  });

  it("enforces Privy linked-wallet ownership on both POST and PATCH /api/user/profile", async () => {
    const linkedWallet = PERSONA_BY_CODE["SUP-001"].wallet_address;
    const mismatchedWallet = "0x000000000000000000000000000000000000dEaD";
    const getUserSpy = vi.spyOn(privy, "getUser").mockResolvedValue({
      id: PERSONA_BY_CODE["SUP-001"].id,
      linkedAccounts: [{ type: "wallet", address: linkedWallet }],
    } as any);

    try {
      const postMismatch = await postProfile(
        buildJsonRequest("/api/user/profile", {
          method: "POST",
          token: "token-sup-001",
          body: {
            id: PERSONA_BY_CODE["SUP-001"].id,
            role: "supplier",
            wallet_address: mismatchedWallet,
          },
        }),
      );
      expect(postMismatch.status).toBe(403);

      const patchMismatch = await patchProfile(
        buildJsonRequest("/api/user/profile", {
          method: "PATCH",
          token: "token-sup-001",
          body: {
            id: PERSONA_BY_CODE["SUP-001"].id,
            wallet_address: mismatchedWallet,
          },
        }),
      );
      expect(patchMismatch.status).toBe(403);

      const postMatch = await postProfile(
        buildJsonRequest("/api/user/profile", {
          method: "POST",
          token: "token-sup-001",
          body: {
            id: PERSONA_BY_CODE["SUP-001"].id,
            role: "supplier",
            wallet_address: linkedWallet.toLowerCase(),
          },
        }),
      );
      expect(postMatch.status).toBe(200);

      const patchMatch = await patchProfile(
        buildJsonRequest("/api/user/profile", {
          method: "PATCH",
          token: "token-sup-001",
          body: {
            id: PERSONA_BY_CODE["SUP-001"].id,
            wallet_address: linkedWallet,
          },
        }),
      );
      expect(patchMatch.status).toBe(200);
    } finally {
      getUserSpy.mockRestore();
    }
  });

  it("fails closed with 403 when an email-only user with zero linked wallets attempts to bind a 0x wallet address", async () => {
    const arbitraryWallet = "0x000000000000000000000000000000000000dEaD";
    const getUserSpy = vi.spyOn(privy, "getUser").mockResolvedValue({
      id: PERSONA_BY_CODE["SUP-001"].id,
      linkedAccounts: [{ type: "email", address: "sup1@example.test" }],
    } as any);

    try {
      const postRes = await postProfile(
        buildJsonRequest("/api/user/profile", {
          method: "POST",
          token: "token-sup-001",
          body: {
            id: PERSONA_BY_CODE["SUP-001"].id,
            role: "supplier",
            wallet_address: arbitraryWallet,
          },
        }),
      );
      expect(postRes.status).toBe(403);

      const patchRes = await patchProfile(
        buildJsonRequest("/api/user/profile", {
          method: "PATCH",
          token: "token-sup-001",
          body: {
            id: PERSONA_BY_CODE["SUP-001"].id,
            wallet_address: `  ${arbitraryWallet}`,
          },
        }),
      );
      expect(patchRes.status).toBe(403);
    } finally {
      getUserSpy.mockRestore();
    }
  });

  it("fails closed when isUserBanned encounters a Supabase query error", async () => {
    const supabase = createTestSupabaseClient();
    setFault({
      method: "GET",
      table: "profiles",
      status: 500,
      message: "Injected profiles query failure",
      once: true,
    });

    try {
      await expect(isUserBanned(supabase, PERSONA_BY_CODE["SUP-001"].id)).rejects.toBeTruthy();
    } finally {
      setFault(null);
    }

    setFault({
      method: "GET",
      table: "profiles",
      status: 500,
      message: "Injected profiles query failure",
      once: true,
    });

    try {
      const res = await patchProfile(
        buildJsonRequest("/api/user/profile", {
          method: "PATCH",
          token: "token-sup-001",
          body: {
            id: PERSONA_BY_CODE["SUP-001"].id,
            nickname: "Should Fail Closed",
          },
        }),
      );
      expect(res.status).toBe(500);
    } finally {
      setFault(null);
    }
  });
});
