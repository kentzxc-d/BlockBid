# BlockBid Capstone Test Suite & Excel Verification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and run an isolated, deterministic four-layer automated test suite covering all 20 BlockBid capstone test cases (`TC-RBAC-01` through `TC-ERR-03`), archive all raw and summarized outputs into `test-results/`, and update `BlockBid_Capstone_Test_Cases.xlsx` with verified baseline results before any app defect fixes.

**Architecture:** Hardhat + Mocha/Chai verifies on-chain PHPB bond locking, balance exhaustion, and delivery confirmation; a shared Node fake PostgREST server powers both Vitest Next.js API route tests and Jest Express backend tests; Playwright runs Chromium E2E tests against a local Hardhat node, the fake PostgREST server, an Express/AI stub, and Next.js launched with `NEXT_PUBLIC_TEST_AUTH=true` module aliases; a Node reporter rolls all four `reports/*.json` outputs by `[TC-...]` tag into `BlockBid_Capstone_Test_Cases.xlsx` and `test-results/`.

**Tech Stack:** Hardhat (`ethers` + `chai`), Vitest, Jest + Supertest, Playwright, Node.js (`http`, `node:test`), `jszip`.

**Spec:** `docs/superpowers/specs/2026-11-13-capstone-test-suite-design.md`

## Global Constraints
- Zero calls to production Supabase, Privy, Gemini AI, Resend, or Polygon Amoy during tests.
- **Test-First Defect Policy:** Do not modify application or contract behavior to make failing tests pass during initial suite execution, and never relax assertions or bypass real auth/RBAC enforcement; run against the current codebase first and report all `Passed`/`Failed` findings with root causes for user review.
- Client/server test-auth module aliasing in `web/next.config.ts` must activate ONLY when `process.env.NEXT_PUBLIC_TEST_AUTH === "true"`.
- Normalized per-layer reports write to `<repoRoot>/reports/{contracts,web-api,backend,playwright}-results.json` using record shape `{ tcIds: string[], title: string, status: "passed" | "failed", error: string | null, durationMs: number }`.
- `scripts/update-test-results.mjs` must update Column H (`Actual Result / Status`, rows 2–21) in `BlockBid_Capstone_Test_Cases.xlsx` while preserving all styles, widths, borders, and the `User Stories` sheet, and write `summary.md`, `results.json`, `raw/*`, and a copy of the updated `.xlsx` into `<repoRoot>/test-results/`.

## Review Focus
- **PostgREST query/error parity:** Fake Supabase server ignoring `.neq()`, `.in()`, `.ilike()`, `.gte()`, `HEAD` `count=exact`, `PGRST116` on `.single()`, or `23505` duplicate bid constraints would yield false test results → pinned in Task 2 Step 1 & Step 3 tests.
- **Next.js API route env leakage:** Vitest importing `web/app/api/**` falling back to `web/.env.local` or public Amoy RPC would hit live services → pinned in Task 3 Step 2 setup assertion.
- **Test auth shim leakage:** `web/next.config.ts` applying `@privy-io/*` aliases when `NEXT_PUBLIC_TEST_AUTH` is unset would break production auth → pinned in Task 5 Step 1 config test.
- **Hardhat nonce/balance bleed across tests:** Shared Hardhat signers/contracts across `TC-TXN-01..03` and `TC-PW-05` would cause stale balances or nonce failures → pinned via `loadFixture` in Task 1 and `/__control/reset` + fresh deploy in Task 5.
- **Excel XML escaping & sharedStrings count desync:** Unescaped `&`/`<`/`>` or unupdated `count`/`uniqueCount` in `xl/sharedStrings.xml` corrupts `.xlsx` → pinned in Task 6 Step 1 round-trip XML test.

---

### Task 1: Smart Contract Capstone Tests & Normalized JSON Reporter

**Files:**
- Create: `contracts/test/BlockBid.capstone.test.ts`
- Create: `contracts/scripts/run-contracts-report.mjs`
- Modify: `contracts/package.json`

**Interfaces:**
- Consumes: `contracts/contracts/BlockBid.sol`, `contracts/contracts/BlockBidToken.sol`
- Produces: `reports/contracts-results.json` (`Array<{ tcIds: string[], title: string, status: "passed"|"failed", error: string|null, durationMs: number }>`)

- [ ] **Step 1: Write `contracts/test/BlockBid.capstone.test.ts` covering on-chain TCs**

Include `loadFixture` deploying `BlockBidToken` + `BlockBid`, minting `100,000 PHPB` to `sup001`, `sup003`, `sup004` and approving `BlockBid`, with tests tagged:
- `it("[TC-PW-05] locks exact 1% PHPB bid bond (25,000 PHPB) and emits BidCommitted", ...)`
- `it("[TC-PW-07] finalizeAward refunds loser and confirmDelivery emits PaymentGuaranteeIssued", ...)`
- `it("[TC-TXN-01] rejects second parallel/sequential bid bond lock exceeding 100,000 PHPB balance", async () => { /* sup003: Promise.all([commitBid(prj6, 80k), commitBid(prj7, 50k)]) -> exactly 1 fulfilled, 1 rejected, final balance 20,000 PHPB */ })`
- `it("[TC-TXN-02] allows simultaneous bid bond locks when total bond <= 100,000 PHPB balance", async () => { /* sup004: 40k + 30k -> both succeed, lockedBonds sum 70k, remaining balance 30,000 PHPB */ })`
- `it("[TC-TXN-03] prevents duplicate commitBid by same supplier and duplicate finalizeAward on same project", ...)`

- [ ] **Step 2: Run Hardhat compile and initial contract tests**

Run: `cd contracts && npx hardhat test`
Expected: Compiles `BlockBid.sol` & `BlockBidToken.sol`, executes all 5 tagged tests, and passes cleanly against local Hardhat EVM.

- [ ] **Step 3: Add `contracts/scripts/run-contracts-report.mjs` and `"test:report"` script**

Write a thin runner in `contracts/scripts/run-contracts-report.mjs` that spawns `npx hardhat test --grep "\\[TC-"` with Mocha `--reporter json` (or `MOCHA_REPORTER=json`), extracts `[TC-...]` tags from test titles, and writes normalized entries to `<repoRoot>/reports/contracts-results.json`. Add `"test:report": "node scripts/run-contracts-report.mjs"` to `contracts/package.json`.

- [ ] **Step 4: Run contract report script and verify JSON output**

Run: `cd contracts && npm run test:report`
Expected: Writes `<repoRoot>/reports/contracts-results.json` with 5 test records tagged `TC-PW-05`, `TC-PW-07`, `TC-TXN-01`, `TC-TXN-02`, `TC-TXN-03`.

- [ ] **Step 5: Commit Task 1**

```bash
git add contracts/test/BlockBid.capstone.test.ts contracts/scripts/run-contracts-report.mjs contracts/package.json
git commit -m "test(contracts): add Hardhat capstone tests and JSON reporter"
```

---

### Task 2: Local Fake PostgREST Server & Canonical Seed Fixtures

**Files:**
- Create: `tests/helpers/seed-fixtures.mjs`
- Create: `tests/helpers/fake-supabase-server.mjs`
- Test: `tests/helpers/fake-supabase-server.test.mjs`

**Interfaces:**
- Produces from `tests/helpers/seed-fixtures.mjs`:
  - `createSeedData(): Record<string, any[]>` returning initial rows for `profiles`, `projects`, `project_criteria`, `bids`, `bid_values`, `categories`, `price_references`, `workspace_messages`, `notifications` (`ADMIN-001`, `REQ-001`, `SUP-001`, `SUP-UNVERIFIED-01`, `SUP-003`, `SUP-004`, `"Office Laptop"`, `PRJ-001`, `PRJ-002`, `PRJ-004`, `PRJ-005`, `PRJ-006..PRJ-09`, `PRJ-010`, `BID-002`, `BID-005`).
  - `TEST_PERSONAS` constant mapping tokens (`token-admin-001`, `token-req-001`, etc.) to user IDs, roles, and Hardhat wallet addresses.
- Produces from `tests/helpers/fake-supabase-server.mjs`:
  - `startFakeSupabaseServer({ port?: number, initialData?: Record<string, any[]> }): Promise<{ url: string, port: number, reset: (override?: any) => void, setFault: (fault: { table?: string, method?: string, status?: number, message?: string } | null) => void, getTable: (name: string) => any[], close: () => Promise<void> }>`
  - HTTP control endpoints: `POST /__control/reset`, `POST /__control/fault`, `GET /__control/state`.

- [ ] **Step 1: Write failing unit tests in `tests/helpers/fake-supabase-server.test.mjs`**

Test using `node:test` + `node:assert/strict` + `@supabase/supabase-js` (resolved via `createRequire(new URL('../../web/package.json', import.meta.url))('@supabase/supabase-js')`):
- `eq`, `neq`, `in`, `ilike`, `gte`, `order`, `limit`
- `.select('*', { count: 'exact', head: true })` returning exact count
- `.single()` returning `PGRST116` (`406`) when 0 rows match
- Embedded relation select (`projects` with `bids(count)` and `bids` with `bid_values(criteria_id, value), profiles:supplier_id(reputation_score)`)
- Unique constraint violation `23505` (`409`) when inserting duplicate `(project_id, supplier_id)` into `bids`
- Fault injection (`setFault({ table: 'project_criteria', method: 'POST', status: 500 })`) failing criteria insert while leaving state inspectable via `getTable('projects')`, plus `reset()` restoring clean seed state.

- [ ] **Step 2: Run test to verify it fails before implementation**

Run: `node --test tests/helpers/fake-supabase-server.test.mjs`
Expected: FAIL (`ERR_MODULE_NOT_FOUND` for `fake-supabase-server.mjs` / `seed-fixtures.mjs`).

- [ ] **Step 3: Implement `tests/helpers/seed-fixtures.mjs` and `tests/helpers/fake-supabase-server.mjs`**

Implement pure-Node `http.createServer` handling PostgREST URL paths (`/rest/v1/<table>`), query string filters, `Prefer` headers (`return=representation`, `count=exact`, `resolution=merge-duplicates` for `upsert`), relation embedding via foreign-key map (`project_criteria.project_id`, `bids.project_id`, `bid_values.bid_id`, `profiles.id` via `supplier_id`), `uuid` generation when `id` omitted on `projects`/`project_criteria`/`bids`/`bid_values`/`workspace_messages`/`notifications`, `23505` uniqueness on `bids(project_id, supplier_id)`, and `/__control/*` endpoints.

- [ ] **Step 4: Run tests to verify Fake Supabase server passes**

Run: `node --test tests/helpers/fake-supabase-server.test.mjs`
Expected: PASS (all assertions green).

- [ ] **Step 5: Commit Task 2**

```bash
git add tests/helpers/seed-fixtures.mjs tests/helpers/fake-supabase-server.mjs tests/helpers/fake-supabase-server.test.mjs
git commit -m "test(harness): add local PostgREST fake server and canonical fixtures"
```

---

### Task 3: Next.js API Integration Test Suite (`web/tests/integration/`)

**Files:**
- Modify: `web/package.json`
- Create: `web/vitest.config.ts`
- Create: `web/tests/setup.ts`
- Create: `web/tests/helpers/tc-vitest-reporter.ts`
- Create: `web/tests/integration/rbac.test.ts`
- Create: `web/tests/integration/workflow.test.ts`
- Create: `web/tests/integration/audit.test.ts`
- Create: `web/tests/integration/concurrency-errors.test.ts`

**Interfaces:**
- Consumes: `tests/helpers/fake-supabase-server.mjs`, `tests/helpers/seed-fixtures.mjs`, `web/app/api/**/route.ts`
- Produces: `reports/web-api-results.json`

- [ ] **Step 1: Install Vitest in `web/` and configure `web/vitest.config.ts` + reporter**

Run: `cd web && npm install -D vitest`
Create `web/vitest.config.ts` resolving `@/*` to `web/`, environment `"node"`, `setupFiles: ["./tests/setup.ts"]`, single-worker pool (`fileParallelism: false`) so suites share the controlled local fake server cleanly, and register `web/tests/helpers/tc-vitest-reporter.ts` to write `<repoRoot>/reports/web-api-results.json`. Add `"test:api": "vitest run"` to `web/package.json`.

- [ ] **Step 2: Write `web/tests/setup.ts` with strict env isolation & Privy/AI mocks**

Start `startFakeSupabaseServer()` on `beforeAll`, set `process.env.NEXT_PUBLIC_SUPABASE_URL` to the fake server URL, set `process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role"`, `process.env.NEXT_PUBLIC_RPC_URL = "http://127.0.0.1:18545"` (unreachable/stub unless explicit), `process.env.ADMIN_PRIVATE_KEY = ""`, mock `@privy-io/server-auth` (`verifyAuthToken` resolving `TEST_PERSONAS` or throwing on invalid token), mock `@ai-sdk/google` & `ai` (`generateObject`), and reset fixtures in `beforeEach`. Include an explicit test assertion verifying `NEXT_PUBLIC_SUPABASE_URL` starts with `http://127.0.0.1:` (no `.env.local` leak).

- [ ] **Step 3: Write API test suites covering RBAC, Workflow, Audit, Concurrency, and Error Handling**

Every `it(...)` includes its exact `[TC-...]` tag and tests real Next.js route handlers directly against the Excel expected results (NO relaxed assertions):
- `rbac.test.ts`:
  - `[TC-RBAC-01]`: `POST /api/admin/approve-project` with `token-req-001` and `token-sup-001` returns `403`, `PRJ-001` remains `pending_approval`.
  - `[TC-RBAC-02]`: Unauthenticated `POST /api/acquisitions`, `POST /api/bids`, `POST /api/admin/approve-project`, `POST /api/acquisitions/:id/award`, `POST /api/acquisitions/:id/sign-off` all return `401`.
  - `[TC-RBAC-03]`: `POST /api/bids` as `SUP-UNVERIFIED-01` (`token-sup-unverified`) returns `403` and inserts zero rows.
  - `[TC-RBAC-04]`: `POST /api/acquisitions/PRJ-002/award` and `GET`/`POST /api/acquisitions/PRJ-002/workspace` as `SUP-001` (`token-sup-001`) return `403` and leave `PRJ-002` unmodified.
- `workflow.test.ts`:
  - `[TC-PW-01]`: `POST /api/acquisitions` as `REQ-001` with 40/30/20/10 criteria creates project (`status === "pending_approval"`) and 4 criteria rows.
  - `[TC-PW-03]`: `POST /api/admin/approve-project` (`approve`) as `ADMIN-001` sets `status === "open"` and records blockchain `tx_hash`.
  - `[TC-PW-04]`: Rejecting pending project (`PRJ-004`) via `POST /api/admin/approve-project` (`reject`) with `reason` persists `status === "rejected"` and rejection metadata.
  - `[TC-PW-05]`: `POST /api/bids` as verified `SUP-001` saves bid under anonymous alias with `bid_values` stored cleanly.
  - `[TC-PW-06]`: `POST /api/evaluate-bids` as `REQ-001` scores two bids + `POST /api/acquisitions/:id/award` marks project `awarded` and `awarded_supplier_id`.
  - `[TC-PW-07]`: `POST /api/acquisitions/:id/workspace` + dual-party `POST /api/acquisitions/:id/sign-off` (`supplier` then `requestor`) marks project completed (`closed`) and increases supplier reputation.
- `audit.test.ts`:
  - `[TC-AUD-01]`: Creation, approval, and bid routes persist creator, timestamps, anonymous alias, and `on_chain_hash`.
  - `[TC-AUD-02]`: Evaluation, award, and dual sign-off persist score breakdown, status transitions, sign-off records, and settlement hash.
  - `[TC-AUD-03]`: `PUT`/`PATCH`/`DELETE` requests to `/api/bids` and `/api/evaluate-bids` return `405`/`403` and leave `BID-005` & AI evaluation fields unchanged.
- `concurrency-errors.test.ts`:
  - `[TC-TXN-03]`: Parallel identical `POST /api/bids` (`Promise.all`) creates only 1 bid row (`201` + `409`); parallel identical `POST /api/acquisitions/:id/award` prevents double-awarding.
  - `[TC-ERR-01]`: Fault-injecting `500` on `project_criteria` `POST` during `POST /api/acquisitions` returns `500` and rolls back/leaves zero partial project rows in `projects`.

- [ ] **Step 4: Run Vitest suite and inspect real baseline Pass/Fail results**

Run: `cd web && npm run test:api`
Expected: Executes all tests, writes `<repoRoot>/reports/web-api-results.json`, and accurately surfaces current codebase passes and failures (do NOT fix app code yet).

- [ ] **Step 5: Commit Task 3**

```bash
git add web/package.json web/package-lock.json web/vitest.config.ts web/tests/
git commit -m "test(web-api): add Vitest integration tests for all capstone API assertions"
```

---

### Task 4: Express Backend Integration Tests (`backend/tests/capstone.test.js`)

**Files:**
- Create: `backend/tests/capstone.test.js`
- Create: `backend/scripts/run-backend-report.js`
- Modify: `backend/package.json`

**Interfaces:**
- Consumes: `backend/server.js`, `tests/helpers/fake-supabase-server.mjs`
- Produces: `reports/backend-results.json`

- [ ] **Step 1: Write `backend/tests/capstone.test.js` using Jest + Supertest**

Mock `@privy-io/server-auth` (`verifyAuthToken` resolving `token-req-001`/`token-sup-001` and rejecting bad tokens), mock `@ai-sdk/google` and `ai` (`generateText`, `generateObject`), and wire `NEXT_PUBLIC_SUPABASE_URL` to `fake-supabase-server.mjs`:
- `[TC-RBAC-02]`: Unauthenticated `POST /api/ai/enhance` and `POST /api/evaluate-bids` return `401`.
- `[TC-PW-06]`: Authenticated `POST /api/evaluate-bids` evaluates bids and updates `ai_score`, `ai_reasoning`, and `status: "evaluated"` in Supabase.
- `[TC-AUD-03]`: `PUT`/`PATCH`/`DELETE` to `/api/evaluate-bids` and `/api/ai/enhance` fail (`404`/`405`) without mutating bids.
- `[TC-ERR-03]`: `POST /api/ai/enhance` when `generateText` rejects returns `500` with clean JSON error; also tests `{ text, type: "procurement" }` (`200`) vs `{ text, type: "acquisition" }` sent by `web/app/dashboard/agency/new/page.tsx` (`400` defect check).

- [ ] **Step 2: Add `backend/scripts/run-backend-report.js` and `"test:report"` script**

Run Jest with `--json --outputFile` and transform Jest test assertions tagged with `[TC-...]` into `<repoRoot>/reports/backend-results.json`. Add `"test:report": "node scripts/run-backend-report.js"` to `backend/package.json`.

- [ ] **Step 3: Run backend Jest tests and reporter**

Run: `cd backend && npm test && npm run test:report`
Expected: Existing `auth.test.js` and new `capstone.test.js` execute; `<repoRoot>/reports/backend-results.json` is written.

- [ ] **Step 4: Commit Task 4**

```bash
git add backend/tests/capstone.test.js backend/scripts/run-backend-report.js backend/package.json
git commit -m "test(backend): add capstone Jest integration tests and JSON reporter"
```

---

### Task 5: Playwright E2E Harness, Strictly-Gated Test Auth Shims, & UI Specs

**Files:**
- Modify: `web/package.json`
- Modify: `web/next.config.ts`
- Create: `web/lib/test-privy-react-auth.tsx`
- Create: `web/lib/test-privy-server-auth.ts`
- Create: `web/tests/lib/next-config-alias.test.mjs`
- Create: `web/playwright.config.ts`
- Create: `scripts/run-e2e-harness.mjs`
- Create: `web/tests/e2e/rbac.spec.ts`
- Create: `web/tests/e2e/procurement-workflow.spec.ts`
- Create: `web/tests/e2e/audit-txn-errors.spec.ts`

**Interfaces:**
- Consumes: `tests/helpers/fake-supabase-server.mjs`, `tests/helpers/seed-fixtures.mjs`, `contracts/` compiled artifacts (`BlockBid.json`, `BlockBidToken.json`), `web/next.config.ts`
- Produces: `reports/playwright-results.json`

- [ ] **Step 1: Write config test `web/tests/lib/next-config-alias.test.mjs` and test-auth shims**

Write a failing `node:test` test importing `web/next.config.ts` (or compiled helper) verifying:
- When `NEXT_PUBLIC_TEST_AUTH` is unset: `turbopack?.resolveAlias` is undefined (no `@privy-io/*` alias active).
- When `NEXT_PUBLIC_TEST_AUTH === "true"`: `turbopack.resolveAlias` maps `@privy-io/react-auth` -> `./lib/test-privy-react-auth.tsx` and `@privy-io/server-auth` -> `./lib/test-privy-server-auth.ts`.

Run `node --test web/tests/lib/next-config-alias.test.mjs` (expect FAIL), then implement:
- `web/lib/test-privy-react-auth.tsx`: exports `PrivyProvider`, `usePrivy`, `useWallets` backed by `window.__BLOCKBID_TEST_SESSION__` / `localStorage.getItem("blockbid_test_session")` and `window.ethereum` (Hardhat EIP-1193 provider injected by Playwright).
- `web/lib/test-privy-server-auth.ts`: exports `PrivyClient` whose `verifyAuthToken(token)` resolves `TEST_PERSONAS` tokens (`token-req-001`, etc.) and throws on invalid/missing tokens.
- `web/next.config.ts`: cleanly merges `turbopack.resolveAlias` + `webpack` alias ONLY when `process.env.NEXT_PUBLIC_TEST_AUTH === "true"`.

Re-run `node --test web/tests/lib/next-config-alias.test.mjs` (expect PASS).

- [ ] **Step 2: Install Playwright and Chromium in `web/`**

Run: `cd web && npm install -D @playwright/test && npx playwright install chromium`
Add `"test:e2e": "node ../scripts/run-e2e-harness.mjs"` to `web/package.json`.

- [ ] **Step 3: Implement `scripts/run-e2e-harness.mjs` & `web/playwright.config.ts`**

`scripts/run-e2e-harness.mjs` orchestrates:
1. Local Hardhat node (`npx hardhat node --port 8545`) + deploys `BlockBidToken` & `BlockBid` using `ethers`, mints `100,000 PHPB` to `SUP-001`, `SUP-003`, `SUP-004` Hardhat addresses, funds gas ETH.
2. Fake Supabase server (`127.0.0.1:54321`) seeded with canonical fixtures matching the deployed Hardhat addresses.
3. Stub Backend Express/AI server (`127.0.0.1:5001`) serving `/api/ai/enhance` with a `/__control/ai-fault` toggle for `TC-ERR-03`.
4. Next.js server (`npm run dev -- --port 3000` inside `web/` with `NEXT_PUBLIC_TEST_AUTH=true`, `NEXT_PUBLIC_CHAIN=localhost`, `NEXT_PUBLIC_RPC_URL=http://127.0.0.1:8545`, `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321`, `NEXT_PUBLIC_BACKEND_URL=http://127.0.0.1:5001`, deployed contract env vars).
5. Runs `npx playwright test`, converts Playwright JSON report to normalized `<repoRoot>/reports/playwright-results.json`, and cleanly kills all child processes in `finally`.

- [ ] **Step 4: Write Playwright E2E specs for all UI-required TCs**

Each spec calls `POST /__control/reset` before each test and uses a shared EIP-1193 Hardhat wallet `addInitScript` helper:
- `rbac.spec.ts`: `[TC-RBAC-01]` (admin page redirect & hidden controls for `REQ-001`/`SUP-001`), `[TC-RBAC-02]` (`/portal` read-only for `AUD-001`), `[TC-RBAC-03]` (unverified supplier KYC prompt on `/bid`), `[TC-RBAC-04]` (supplier blocked on `/evaluate` and `/workspace`).
- `procurement-workflow.spec.ts`: `[TC-PW-01]` (`/dashboard/agency/new` `"Office Laptop"` autocomplete + valid submit), `[TC-PW-02]` (blank title/deadline + 120% weight error + `Distribute Evenly` -> 25%×4), `[TC-PW-03]` (`/dashboard/admin` approve project -> `open` on `/dashboard/acquisitions`), `[TC-PW-04]` (reject project/bid with reason), `[TC-PW-05]` (hidden Reputation field + 1% bond modal + Hardhat `commitBid` + `/dashboard/my-bids`), `[TC-PW-06]` (`/evaluate` AI scores + Award Contract reveals identity), `[TC-PW-07]` (`/workspace` chat + dual sign-off).
- `audit-txn-errors.spec.ts`: `[TC-AUD-01]`, `[TC-AUD-02]` (`/portal` history & tx links), `[TC-AUD-03]` (no edit/delete UI on `/my-bids` & `/portal`), `[TC-TXN-01]` & `[TC-TXN-02]` (two simultaneous Playwright pages for `SUP-003` 80k+50k over-allocation rejection & `SUP-004` 40k+30k valid concurrent bids), `[TC-TXN-03]` (rapid double-click disables Submit `Submitting...` & prevents duplicate bid), `[TC-ERR-01]` (DB fault during create shows error without partial row, retry succeeds), `[TC-ERR-02]` (wallet signature rejection `4001` keeps 100k PHPB & saves zero ghost bid), `[TC-ERR-03]` (`/api/ai/enhance` `500` preserves typed draft description and recovers Enhance button).

- [ ] **Step 5: Run E2E harness and verify `reports/playwright-results.json` is written**

Run: `node scripts/run-e2e-harness.mjs`
Expected: All 3 Playwright spec files execute against local Hardhat/Next.js/FakeSupabase/AI-stub, clean shutdown occurs, and `<repoRoot>/reports/playwright-results.json` contains normalized records.

- [ ] **Step 6: Commit Task 5**

```bash
git add web/package.json web/package-lock.json web/next.config.ts web/lib/test-privy-react-auth.tsx web/lib/test-privy-server-auth.ts web/tests/lib/ web/playwright.config.ts web/tests/e2e/ scripts/run-e2e-harness.mjs
git commit -m "test(e2e): add isolated Playwright harness, gated test-auth shims, and UI specs"
```

---

### Task 6: Excel Reporter, `test-results/` Archive, & Full Baseline Verification Run

**Files:**
- Create: `scripts/update-test-results.mjs`
- Create: `scripts/run-capstone-tests.mjs`
- Test: `tests/helpers/update-test-results.test.mjs`

**Interfaces:**
- Consumes: `reports/{contracts,web-api,backend,playwright}-results.json`, `BlockBid_Capstone_Test_Cases.xlsx`
- Produces:
  - Updated `BlockBid_Capstone_Test_Cases.xlsx` (Column H, rows 2–21)
  - `test-results/summary.md`, `test-results/results.json`, `test-results/raw/*.json`, `test-results/BlockBid_Capstone_Test_Cases.xlsx`

- [ ] **Step 1: Write failing test `tests/helpers/update-test-results.test.mjs`**

Test with `node:test` + temporary `.xlsx` copy:
- Aggregates multiple layers per `TC-*` ID (`Passed` only if >=1 test and all passed; `Failed` if any failed, including layer + error message; `Not Executed` if 0 tests).
- Properly XML-escapes special characters (`<`, `>`, `&`, `"`) inside `sharedStrings.xml` and increments `sst` `count` and `uniqueCount`.
- Round-trip reads the output `.xlsx` via `jszip`, verifies both `Test Cases` and `User Stories` sheets remain valid XML, Column A–G cells and styles `s="2"` are untouched, Column H rows 2–21 contain expected statuses, and `test-results/` files exist.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/helpers/update-test-results.test.mjs`
Expected: FAIL (`ERR_MODULE_NOT_FOUND` for `scripts/update-test-results.mjs`).

- [ ] **Step 3: Implement `scripts/update-test-results.mjs` and `scripts/run-capstone-tests.mjs`**

- `scripts/update-test-results.mjs`: reads `reports/*.json`, rolls up statuses for all 20 `TC-*` IDs found in `BlockBid_Capstone_Test_Cases.xlsx`, updates `xl/sharedStrings.xml` and `xl/worksheets/sheet1.xml` Column H cleanly via `jszip`, writes `<repoRoot>/test-results/{summary.md,results.json,BlockBid_Capstone_Test_Cases.xlsx}` and copies raw reports to `<repoRoot>/test-results/raw/`.
- `scripts/run-capstone-tests.mjs`: runs all 4 test layers (`contracts`, `web` Vitest, `backend` Jest, `Playwright` E2E) capturing failures without aborting early so every layer executes, then invokes `scripts/update-test-results.mjs`.

- [ ] **Step 4: Run unit test for Excel reporter**

Run: `node --test tests/helpers/update-test-results.test.mjs`
Expected: PASS.

- [ ] **Step 5: Execute the complete baseline capstone test run**

Run: `node scripts/run-capstone-tests.mjs`
Expected: Executes all 4 layers, populates `reports/*.json`, updates `BlockBid_Capstone_Test_Cases.xlsx`, and writes the full archive under `test-results/`. Inspect `test-results/summary.md` and `BlockBid_Capstone_Test_Cases.xlsx` Column H to verify all 20 rows show observed `Passed` / `Failed` statuses (not `Not Executed`).

- [ ] **Step 6: Commit test scripts and review baseline results with user**

```bash
git add scripts/update-test-results.mjs scripts/run-capstone-tests.mjs tests/helpers/update-test-results.test.mjs
git commit -m "test(reporting): add Excel updater, unified runner, and test-results archiver"
```

Present the complete `test-results/summary.md` Pass/Fail breakdown and root causes of any failed test cases to the user for approval before modifying any application/contract code.
