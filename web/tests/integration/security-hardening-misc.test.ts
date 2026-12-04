import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { sentEmails } = vi.hoisted(() => ({
  sentEmails: [] as Array<{ from?: string; to?: string[]; subject?: string; html?: string }>,
}));

vi.mock("resend", () => ({
  Resend: class MockResend {
    emails = {
      send: vi.fn(async (payload: { from?: string; to?: string[]; subject?: string; html?: string }) => {
        sentEmails.push(payload);
        return { data: { id: "mock-resend-email-id" }, error: null };
      }),
    };
  },
}));

import { GET as getBenchmarkProposals, POST as postBenchmarkProposal, PUT as putBenchmarkProposal } from "@/app/api/benchmark/proposals/route";
import { GET as getAcquisitionById } from "@/app/api/acquisitions/[id]/route";
import { PATCH as patchAdminUsers } from "@/app/api/admin/users/route";
import { POST as awardProject } from "@/app/api/acquisitions/[id]/award/route";
import { POST as signOffProject } from "@/app/api/acquisitions/[id]/sign-off/route";
import { POST as createWithdrawal } from "@/app/api/payouts/withdraw/route";
import { POST as awardWebhook } from "@/app/api/webhooks/supabase/award/route";
import { middleware } from "@/middleware";
import { privy } from "@/lib/auth";
import { validateUploadFile } from "@/lib/file-validation";
import { escapeHtml } from "@/lib/schemas";
import nextConfig from "../../next.config";
import {
  buildJsonRequest,
  CANONICAL_IDS,
  createRouteContext,
  createTestSupabaseClient,
  getTable,
  PERSONA_BY_CODE,
  setFault,
} from "../helpers/api-test-client";

const PNG_MAGIC = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const JPEG_MAGIC = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const WEBP_MAGIC = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);
const PDF_MAGIC = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3]);

describe("Security Hardening: Benchmark Guardrails, Draft PII, Audit Logs, File Validation, Headers & Escaping", () => {
  it("enforces admin auth on GET /api/benchmark/proposals, validates status, and prevents outlier poisoning on PUT", async () => {
    // 1. Unauthenticated GET -> 401
    const unauthGet = await getBenchmarkProposals(
      buildJsonRequest("/api/benchmark/proposals?status=pending", { method: "GET" }),
    );
    expect(unauthGet.status).toBe(401);

    // 2. Non-admin supplier GET -> 403
    const supGet = await getBenchmarkProposals(
      buildJsonRequest("/api/benchmark/proposals?status=pending", {
        method: "GET",
        token: "token-sup-001",
      }),
    );
    expect(supGet.status).toBe(403);

    // 3. Admin GET with invalid status -> 400
    const badStatusGet = await getBenchmarkProposals(
      buildJsonRequest("/api/benchmark/proposals?status=hacked", {
        method: "GET",
        token: "token-admin-001",
      }),
    );
    expect(badStatusGet.status).toBe(400);

    // 4. Admin GET valid -> 200 with Cache-Control: no-store, private
    const okGet = await getBenchmarkProposals(
      buildJsonRequest("/api/benchmark/proposals?status=pending", {
        method: "GET",
        token: "token-admin-001",
      }),
    );
    expect(okGet.status).toBe(200);
    expect(okGet.headers.get("cache-control")).toBe("no-store, private");

    // 5. Seed a benchmark_items row and two pending proposals (one outlier >5x, one normal)
    const supabase = createTestSupabaseClient();
    const { data: benchItem, error: benchErr } = await supabase
      .from("benchmark_items")
      .insert({
        name: "Enterprise Rack Switch",
        category: "IT Equipment",
        subcategory: "Networking",
        specs_description: "48-port managed switch",
        base_srp: 20000,
        platform_average: 20000,
      })
      .select("*")
      .single();
    expect(benchErr).toBeNull();

    const { data: outlierProp, error: propErr1 } = await supabase
      .from("price_proposals")
      .insert({
        supplier_id: PERSONA_BY_CODE["SUP-001"].id,
        item_name: "Enterprise Rack Switch",
        category: "IT Equipment",
        subcategory: "Networking",
        specs_description: "Outlier inflated switch",
        proposed_price: 250000, // 12.5x baseline (20,000 * 5 = 100,000)
        status: "pending",
      })
      .select("*")
      .single();
    expect(propErr1).toBeNull();

    const { data: normalProp, error: propErr2 } = await supabase
      .from("price_proposals")
      .insert({
        supplier_id: PERSONA_BY_CODE["SUP-001"].id,
        item_name: "Enterprise Rack Switch",
        category: "IT Equipment",
        subcategory: "Networking",
        specs_description: "Updated 48-port switch",
        proposed_price: 24000,
        status: "pending",
      })
      .select("*")
      .single();
    expect(propErr2).toBeNull();

    // 6. PUT with invalid status -> 400
    const badPut = await putBenchmarkProposal(
      buildJsonRequest("/api/benchmark/proposals", {
        method: "PUT",
        token: "token-admin-001",
        body: { id: outlierProp.id, status: "hacked" },
      }),
    );
    expect(badPut.status).toBe(400);

    // 7. PUT approving extreme outlier (>5x) without override_outlier -> 400 and does NOT poison benchmark_items or approve proposal
    const outlierPut = await putBenchmarkProposal(
      buildJsonRequest("/api/benchmark/proposals", {
        method: "PUT",
        token: "token-admin-001",
        body: { id: outlierProp.id, status: "approved" },
      }),
    );
    expect(outlierPut.status).toBe(400);
    const outlierJson = await outlierPut.json();
    expect(outlierJson.error).toMatch(/5x|override_outlier/i);

    const benchAfterOutlier = getTable("benchmark_items").find((b) => b.id === benchItem.id);
    expect(benchAfterOutlier?.platform_average).toBe(20000);
    const propAfterOutlier = getTable("price_proposals").find((p) => p.id === outlierProp.id);
    expect(propAfterOutlier?.status).toBe("pending");

    // 8. PUT approving normal proposal computes running average ((20000 + 24000) / 2 = 22000) and writes audit log
    const normalPut = await putBenchmarkProposal(
      buildJsonRequest("/api/benchmark/proposals", {
        method: "PUT",
        token: "token-admin-001",
        body: { id: normalProp.id, status: "approved" },
      }),
    );
    expect(normalPut.status).toBe(200);

    const benchAfterNormal = getTable("benchmark_items").find((b) => b.id === benchItem.id);
    expect(benchAfterNormal?.platform_average).toBe(22000);

    // 8b. Re-approving an already-reviewed proposal -> 409 without altering platform_average
    const duplicatePut = await putBenchmarkProposal(
      buildJsonRequest("/api/benchmark/proposals", {
        method: "PUT",
        token: "token-admin-001",
        body: { id: normalProp.id, status: "approved" },
      }),
    );
    expect(duplicatePut.status).toBe(409);
    expect(await duplicatePut.json()).toEqual({ error: "Proposal has already been reviewed" });
    const benchAfterDuplicate = getTable("benchmark_items").find((b) => b.id === benchItem.id);
    expect(benchAfterDuplicate?.platform_average).toBe(22000);

    // 9. PUT approving outlier WITH override_outlier: true succeeds and computes running average ((22000 + 250000) / 2 = 136000)
    const overridePut = await putBenchmarkProposal(
      buildJsonRequest("/api/benchmark/proposals", {
        method: "PUT",
        token: "token-admin-001",
        body: { id: outlierProp.id, status: "approved", override_outlier: true },
      }),
    );
    expect(overridePut.status).toBe(200);
    const benchAfterOverride = getTable("benchmark_items").find((b) => b.id === benchItem.id);
    expect(benchAfterOverride?.platform_average).toBe(136000);

    const auditLogs = getTable("audit_logs").filter((a) => a.action === "benchmark_proposal_review");
    expect(auditLogs).toHaveLength(2);
    expect(auditLogs[0]).toMatchObject({
      actor_id: PERSONA_BY_CODE["ADMIN-001"].id,
      action: "benchmark_proposal_review",
      target_type: "price_proposal",
      target_id: normalProp.id,
      metadata: { status: "approved" },
    });
  });

  it("blocks unverified and banned users from POST /api/benchmark/proposals", async () => {
    // Unverified supplier -> 403
    const unverifiedRes = await postBenchmarkProposal(
      buildJsonRequest("/api/benchmark/proposals", {
        method: "POST",
        token: "token-sup-unverified",
        body: {
          supplier_id: PERSONA_BY_CODE["SUP-UNVERIFIED-01"].id,
          item_name: "Office Printer",
          category: "IT Equipment",
          proposed_price: 15000,
        },
      }),
    );
    expect(unverifiedRes.status).toBe(403);

    // Banned verified supplier -> 403
    const supabase = createTestSupabaseClient();
    await supabase
      .from("profiles")
      .update({ role: "banned" })
      .eq("id", PERSONA_BY_CODE["SUP-001"].id);

    const bannedRes = await postBenchmarkProposal(
      buildJsonRequest("/api/benchmark/proposals", {
        method: "POST",
        token: "token-sup-001",
        body: {
          supplier_id: PERSONA_BY_CODE["SUP-001"].id,
          item_name: "Office Printer",
          category: "IT Equipment",
          proposed_price: 15000,
        },
      }),
    );
    expect(bannedRes.status).toBe(403);
  });

  it("protects draft/rejected acquisitions and strips contact PII from unauthenticated GET /api/acquisitions/[id]", async () => {
    const supabase = createTestSupabaseClient();
    // Set PRJ-004 to rejected for testing rejected access
    await supabase
      .from("projects")
      .update({ status: "rejected" })
      .eq("id", CANONICAL_IDS["PRJ-004"]);

    // 1. Unauthenticated -> 404 for pending_approval (PRJ-001) and rejected (PRJ-004)
    const unauthDraft = await getAcquisitionById(
      buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-001"]}`, { method: "GET" }),
      createRouteContext(CANONICAL_IDS["PRJ-001"]),
    );
    expect(unauthDraft.status).toBe(404);

    const unauthRejected = await getAcquisitionById(
      buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-004"]}`, { method: "GET" }),
      createRouteContext(CANONICAL_IDS["PRJ-004"]),
    );
    expect(unauthRejected.status).toBe(404);

    // 2. Unrelated supplier -> 404 for pending_approval (PRJ-001)
    const supDraft = await getAcquisitionById(
      buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-001"]}`, {
        method: "GET",
        token: "token-sup-001",
      }),
      createRouteContext(CANONICAL_IDS["PRJ-001"]),
    );
    expect(supDraft.status).toBe(404);

    // 3. Owner (REQ-001) -> 200 for PRJ-001
    const ownerDraft = await getAcquisitionById(
      buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-001"]}`, {
        method: "GET",
        token: "token-req-001",
      }),
      createRouteContext(CANONICAL_IDS["PRJ-001"]),
    );
    expect(ownerDraft.status).toBe(200);

    // 4. Admin -> 200 for PRJ-001
    const adminDraft = await getAcquisitionById(
      buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-001"]}`, {
        method: "GET",
        token: "token-admin-001",
      }),
      createRouteContext(CANONICAL_IDS["PRJ-001"]),
    );
    expect(adminDraft.status).toBe(200);

    // 5. Public open project (PRJ-002) when unauthenticated -> 200 with contact_name & contact_number stripped
    const unauthOpen = await getAcquisitionById(
      buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-002"]}`, { method: "GET" }),
      createRouteContext(CANONICAL_IDS["PRJ-002"]),
    );
    expect(unauthOpen.status).toBe(200);
    const unauthOpenJson = await unauthOpen.json();
    expect(unauthOpenJson.project.contact_name).toBeUndefined();
    expect(unauthOpenJson.project.contact_number).toBeUndefined();
    expect(unauthOpenJson.project.title).toBe("Municipal Server Procurement");

    // 6. Sanitized 5xx error on DB failure
    setFault({
      table: "projects",
      method: "GET",
      status: 500,
      message: "raw-postgres-secret-leak",
      once: true,
    });
    const errRes = await getAcquisitionById(
      buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-002"]}`, { method: "GET" }),
      createRouteContext(CANONICAL_IDS["PRJ-002"]),
    );
    expect(errRes.status).toBe(500);
    const errJson = await errRes.json();
    expect(errJson.error).toBe("Internal server error");
    expect(JSON.stringify(errJson)).not.toContain("raw-postgres-secret-leak");
  });

  it("writes audit_logs rows on admin role change, withdrawal request, and project award", async () => {
    // 1. Admin role change -> audit_logs
    const roleRes = await patchAdminUsers(
      buildJsonRequest("/api/admin/users", {
        method: "PATCH",
        token: "token-admin-001",
        body: {
          admin_id: PERSONA_BY_CODE["ADMIN-001"].id,
          target_user_id: PERSONA_BY_CODE["SUP-003"].id,
          new_role: "requestor",
        },
      }),
    );
    expect(roleRes.status).toBe(200);

    // 2. Withdrawal request -> audit_logs
    const withdrawRes = await createWithdrawal(
      buildJsonRequest("/api/payouts/withdraw", {
        method: "POST",
        token: "token-sup-001",
        body: {
          amount: 1500,
          channelCode: "PH_GCASH",
          accountNumber: "09171234567",
        },
      }),
    );
    expect(withdrawRes.status).toBe(201);
    const withdrawJson = await withdrawRes.json();

    // 3. Project award -> audit_logs
    const awardRes = await awardProject(
      buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-002"]}/award`, {
        method: "POST",
        token: "token-req-001",
        body: {
          supplier_id: PERSONA_BY_CODE["SUP-002"].id,
          project_title: "Municipal Server Procurement",
        },
      }),
      createRouteContext(CANONICAL_IDS["PRJ-002"]),
    );
    expect(awardRes.status).toBe(200);

    const logs = getTable("audit_logs");
    const roleLog = logs.find((l) => l.action === "admin_role_change");
    expect(roleLog).toMatchObject({
      actor_id: PERSONA_BY_CODE["ADMIN-001"].id,
      action: "admin_role_change",
      target_type: "profile",
      target_id: PERSONA_BY_CODE["SUP-003"].id,
      metadata: { new_role: "requestor" },
    });

    const withdrawLog = logs.find((l) => l.action === "withdrawal_requested");
    expect(withdrawLog).toMatchObject({
      actor_id: PERSONA_BY_CODE["SUP-001"].id,
      action: "withdrawal_requested",
      target_type: "withdrawal_request",
      target_id: withdrawJson.request.id,
      metadata: { amount: 1500, channel_code: "PH_GCASH" },
    });

    const awardLog = logs.find((l) => l.action === "project_awarded");
    expect(awardLog).toMatchObject({
      actor_id: PERSONA_BY_CODE["REQ-001"].id,
      action: "project_awarded",
      target_type: "project",
      target_id: CANONICAL_IDS["PRJ-002"],
      metadata: { supplier_id: PERSONA_BY_CODE["SUP-002"].id, tx_hash: null },
    });
  });

  it("allows an admin to set a user's role to 'banned' via PATCH /api/admin/users and records an audit log", async () => {
    const banRes = await patchAdminUsers(
      buildJsonRequest("/api/admin/users", {
        method: "PATCH",
        token: "token-admin-001",
        body: {
          admin_id: PERSONA_BY_CODE["ADMIN-001"].id,
          target_user_id: PERSONA_BY_CODE["SUP-003"].id,
          new_role: "banned",
        },
      }),
    );
    expect(banRes.status).toBe(200);
    const banJson = await banRes.json();
    expect(banJson.success).toBe(true);
    expect(banJson.user.role).toBe("banned");

    const sup3 = getTable("profiles").find((p) => p.id === PERSONA_BY_CODE["SUP-003"].id);
    expect(sup3?.role).toBe("banned");

    const banLog = getTable("audit_logs").find(
      (l) => l.action === "admin_role_change" && l.target_id === PERSONA_BY_CODE["SUP-003"].id,
    );
    expect(banLog).toMatchObject({
      actor_id: PERSONA_BY_CODE["ADMIN-001"].id,
      action: "admin_role_change",
      target_type: "profile",
      target_id: PERSONA_BY_CODE["SUP-003"].id,
      metadata: { new_role: "banned" },
    });
  });

  it("validates upload files by size, extension/MIME, and magic bytes", async () => {
    // Disguised HTML payload as evil.png
    const evilPng = new File(["<script>alert(1)</script>"], "evil.png", { type: "image/png" });
    expect((await validateUploadFile(evilPng, "avatar")).ok).toBe(false);

    // Oversized avatar (> 5MB)
    const bigBytes = new Uint8Array(5 * 1024 * 1024 + 1);
    bigBytes.set(PNG_MAGIC, 0);
    const oversizedAvatar = new File([bigBytes], "big.png", { type: "image/png" });
    expect((await validateUploadFile(oversizedAvatar, "avatar")).ok).toBe(false);

    // Empty file
    const emptyPng = new File([], "empty.png", { type: "image/png" });
    expect((await validateUploadFile(emptyPng, "avatar")).ok).toBe(false);

    // Real PNG
    const realPng = new File([PNG_MAGIC], "avatar.png", { type: "image/png" });
    expect((await validateUploadFile(realPng, "avatar")).ok).toBe(true);

    // Real JPEG
    const realJpg = new File([JPEG_MAGIC], "photo.jpg", { type: "image/jpeg" });
    expect((await validateUploadFile(realJpg, "avatar")).ok).toBe(true);

    // Real WEBP
    const realWebp = new File([WEBP_MAGIC], "pic.webp", { type: "image/webp" });
    expect((await validateUploadFile(realWebp, "avatar")).ok).toBe(true);

    // Real PDF for kyc
    const realPdf = new File([PDF_MAGIC], "permit.pdf", { type: "application/pdf" });
    expect((await validateUploadFile(realPdf, "kyc")).ok).toBe(true);

    // Fake .pdf
    const fakePdf = new File(["<html>not a pdf</html>"], "fake.pdf", { type: "application/pdf" });
    expect((await validateUploadFile(fakePdf, "kyc")).ok).toBe(false);
  });

  it("escapes HTML in escapeHtml and outbound award/sign-off emails", async () => {
    expect(escapeHtml('<img src=x onerror="alert(1)">')).toBe(
      "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;",
    );

    sentEmails.length = 0;
    const prevSecret = process.env.WEBHOOK_SECRET;
    process.env.WEBHOOK_SECRET = "test-webhook-secret";
    const getUserSpy = vi.spyOn(privy, "getUser").mockResolvedValue({
      id: PERSONA_BY_CODE["SUP-001"].id,
      linkedAccounts: [{ type: "email", address: "sup1@example.test" }],
      customMetadata: { nickname: '<script>alert("xss")</script>' },
    } as any);

    try {
      const webhookReq = new Request("http://127.0.0.1:3000/api/webhooks/supabase/award", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-webhook-secret": "test-webhook-secret",
        },
        body: JSON.stringify({
          type: "UPDATE",
          table: "projects",
          old_record: { status: "open" },
          record: {
            id: CANONICAL_IDS["PRJ-005"],
            status: "awarded",
            awarded_supplier_id: PERSONA_BY_CODE["SUP-001"].id,
            title: '<img src=x onerror="alert(1)">',
          },
        }),
      });
      const webhookRes = await awardWebhook(webhookReq);
      expect(webhookRes.status).toBe(200);
      expect(sentEmails).toHaveLength(1);
      expect(sentEmails[0].html).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");
      expect(sentEmails[0].html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
      expect(sentEmails[0].html).not.toContain('<script>alert("xss")</script>');

      // Also test sign-off notification email escaping
      const supabase = createTestSupabaseClient();
      await supabase
        .from("projects")
        .update({ title: '<svg onload="evil()">' })
        .eq("id", CANONICAL_IDS["PRJ-005"]);

      const signOffRes = await signOffProject(
        buildJsonRequest(`/api/acquisitions/${CANONICAL_IDS["PRJ-005"]}/sign-off`, {
          method: "POST",
          token: "token-req-001",
          body: { sender_id: PERSONA_BY_CODE["REQ-001"].id, role: "requestor" },
        }),
        createRouteContext(CANONICAL_IDS["PRJ-005"]),
      );
      expect(signOffRes.status).toBe(200);
      expect(sentEmails).toHaveLength(2);
      expect(sentEmails[1].html).toContain("&lt;svg onload=&quot;evil()&quot;&gt;");
      expect(sentEmails[1].html).not.toContain('<svg onload="evil()">');
    } finally {
      getUserSpy.mockRestore();
      if (prevSecret === undefined) delete process.env.WEBHOOK_SECRET;
      else process.env.WEBHOOK_SECRET = prevSecret;
    }
  });

  it("configures security headers, poweredByHeader: false, middleware no-store, security.txt, and .gitignore", async () => {
    expect(nextConfig.poweredByHeader).toBe(false);
    expect(typeof nextConfig.headers).toBe("function");

    const headerRules = await nextConfig.headers();
    expect(Array.isArray(headerRules)).toBe(true);
    const rootRule = headerRules.find((r: { source: string }) => r.source === "/(.*)");
    expect(rootRule).toBeTruthy();
    if (!rootRule) throw new Error("Expected root header rule");

    const headerMap = Object.fromEntries(
      rootRule.headers.map((h: { key: string; value: string }) => [h.key, h.value]),
    );
    expect(headerMap["X-Content-Type-Options"]).toBe("nosniff");
    expect(headerMap["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(headerMap["Permissions-Policy"]).toContain("camera=()");
    expect(headerMap["X-Frame-Options"]).toBe("DENY");
    expect(headerMap["Content-Security-Policy-Report-Only"]).toContain("'self'");
    expect(headerMap["Content-Security-Policy-Report-Only"]).toContain("https://auth.privy.io");
    expect(headerMap["Content-Security-Policy-Report-Only"]).toContain("https://*.supabase.co");

    // Middleware sets Cache-Control: no-store, private when authorization header is present
    const mwRes = await middleware(
      new NextRequest("http://127.0.0.1:3000/api/user/profile", {
        headers: { authorization: "Bearer token-sup-001" },
      }),
    );
    expect(mwRes.headers.get("cache-control")).toBe("no-store, private");

    // security.txt exists
    const securityTxtPath = path.resolve(process.cwd(), "public/.well-known/security.txt");
    expect(fs.existsSync(securityTxtPath)).toBe(true);
    const securityTxt = fs.readFileSync(securityTxtPath, "utf8");
    expect(securityTxt).toContain("Contact: mailto:security@blockbid.site");

    // Root .gitignore includes required patterns
    const gitignorePath = path.resolve(process.cwd(), "../.gitignore");
    const gitignore = fs.readFileSync(gitignorePath, "utf8");
    expect(gitignore).toMatch(/\.env(\.\*)?/);
    expect(gitignore).toContain(".env");
    expect(gitignore).toContain(".env.*");
    expect(gitignore).toContain("*.pem");
    expect(gitignore).toContain("*.log");
    expect(gitignore).toContain(".superpowers/");
  });
});
