# BlockBid Capstone Test Suite & Excel Verification Design

## Purpose
Verify all 20 capstone test cases (`TC-RBAC-01` through `TC-ERR-03`, mapped to User Stories `US-01` through `US-13`) against the BlockBid codebase using an isolated, deterministic local automated test suite, and record observed `Actual Result / Status` outcomes into `BlockBid_Capstone_Test_Cases.xlsx`.

## Policy & Ground Rules
1. **Isolated Local Environment:** Zero calls to production Supabase, Privy, Gemini AI, Resend, or Polygon Amoy. All external boundaries run against local test servers or in-process test doubles.
2. **Test-First Defect Policy:** Do not modify application or smart contract behavior to make failing tests pass during initial suite construction, and never relax assertions or weaken real authentication/authorization checks. Run the suite against the current codebase first, report every `Passed` and `Failed` test case with root causes, and wait for explicit approval before fixing application defects.
3. **Strict Test-Only Client Hook:** Any client-side test auth/wallet shim required for Playwright must be strictly gated behind `NEXT_PUBLIC_TEST_AUTH=true` so production behavior remains completely unchanged when unset.

---

## Architecture: Four Coordinated Layers

### Layer 1: Smart Contract Tests (`contracts/test/`)
- **Runner:** Hardhat + Mocha + Chai against Hardhat's local EVM.
- **Contracts Under Test:** `contracts/contracts/BlockBid.sol` and `contracts/contracts/BlockBidToken.sol`.
- **Responsibilities:**
  - Verify `commitBid` locks exact 1% `PHPB` bid bond via `transferFrom`, enforces unique bid per `(acquisitionId, supplier)`, and emits `BidCommitted`.
  - Verify insufficient-balance and concurrent-style sequential bond exhaustion (`TC-TXN-01`, `TC-TXN-02`).
  - Verify `finalizeAward` selects winner, blocks duplicate finalization (`TC-TXN-03`), and auto-refunds losing bidders.
  - Verify `confirmDelivery` issues `PaymentGuaranteeIssued`.
  - Emit structured TC-tagged JSON results (`reports/contracts-results.json` at repository root).

### Layer 2: API & Backend Integration Tests (`web/tests/integration/` & `backend/tests/`)
- **Runners:**
  - **Next.js API Routes (`web/tests/integration/`):** Vitest importing route handlers under `web/app/api/**` directly.
  - **Express Backend (`backend/tests/`):** Jest + Supertest against `backend/server.js` (covering `/api/ai/enhance`, `/api/evaluate-bids`, and `requireAuth` behavior).
- **Local PostgREST Fake Server (`tests/helpers/fake-supabase-server.ts`):**
  - Lightweight HTTP server emulating Supabase PostgREST endpoints (`/rest/v1/<table>`) used by `@supabase/supabase-js`.
  - Supports `GET`, `POST`, `PATCH`, `DELETE`, filters (`eq`, `neq`, `in`, `ilike`), `order`, `limit`, `Prefer: count=exact` (`HEAD`/`GET`), `Accept: application/vnd.pgrst.object+json` (`.single()` / `.maybeSingle()` returning `PGRST116` on missing row), nested relation projections (`project_criteria(*)`, `bids(*)`, `bid_values(*)`, `profiles:supplier_id(*)`), unique-constraint simulation (`23505` on duplicate `(project_id, supplier_id)` bids), plus `/reset` and `/fault` control endpoints.
- **Auth, AI, and RPC Test Doubles:**
  - `verifyUser` / `@privy-io/server-auth` mocked inside Vitest/Jest only: missing or malformed `Authorization` returns `401`; known test tokens (`token-req-001`, `token-sup-001`, `token-sup-unverified`, `token-sup-003`, `token-sup-004`, `token-admin-001`) resolve to their matching profile IDs (`REQ-001`, `SUP-001`, etc.).
  - `@ai-sdk/google` / `ai` (`generateObject`, `generateText`) mocked to return deterministic weighted evaluation JSON or simulated `500` failures.
  - `viem` transport in Next.js award/sign-off routes pointed at either a running local Hardhat JSON-RPC (`http://127.0.0.1:8545`) or a fault-injectable local JSON-RPC server.
- **Structured Output:** `reports/web-api-results.json` and `reports/backend-results.json` at repository root.

### Layer 3: Browser E2E Tests (`web/tests/e2e/`)
- **Runner:** Playwright (Chromium).
- **Test Harness Runtime (`scripts/run-e2e-harness.mjs`):**
  - Starts four isolated local processes:
    1. Local Hardhat JSON-RPC node (`127.0.0.1:8545`) with `BlockBidToken` and `BlockBid` deployed and `PHPB` balances minted to test supplier accounts.
    2. Local Fake Supabase HTTP server (`127.0.0.1:54321`) seeded with canonical fixtures and exposing `/__control/reset` and `/__control/fault`.
    3. Local Express/AI stub server (`127.0.0.1:5001`) simulating `/api/ai/enhance` (healthy and `500` offline modes).
    4. Next.js server (`127.0.0.1:3000`) launched with `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321`, `NEXT_PUBLIC_BACKEND_URL=http://127.0.0.1:5001`, `NEXT_PUBLIC_RPC_URL=http://127.0.0.1:8545`, deployed test contract addresses, and `NEXT_PUBLIC_TEST_AUTH=true`.
- **Test Auth & Wallet Injection:**
  - When `NEXT_PUBLIC_TEST_AUTH=true`, a minimal client provider wrapper reads active test persona state from Playwright `window.__BLOCKBID_TEST_SESSION__` / `localStorage` so `usePrivy()`, `useWallets()`, and `RoleGuard` behave authentically for `REQ-001`, `SUP-001`, `SUP-UNVERIFIED-01`, `ADMIN-001`, `SUP-003`, `SUP-004`, or unauthenticated `AUD-001`.
  - A Playwright `addInitScript` injects an EIP-1193 `window.ethereum` provider backed by local Hardhat account keys (supporting normal signing and simulated `4001` user-rejection / RPC failure for `TC-ERR-02`).
- **Structured Output:** `reports/playwright-results.json` at repository root.

### Layer 4: Excel Result Reporter & `test-results/` Archive (`scripts/update-test-results.mjs`)
- Parses all four JSON result files under `<repoRoot>/reports/`, groups assertions by `[TC-...]` tag in test titles.
- Status rollup rule per test case:
  - `Passed` only if at least one automated check ran for that `TC-*` ID and **all** associated assertions passed.
  - `Failed` if any associated assertion failed (includes concise observed failure/defect cause).
  - `Not Executed` only if zero assertions ran for that ID.
- Updates Column H (`Actual Result / Status`, rows 2–21) in `BlockBid_Capstone_Test_Cases.xlsx` via `jszip` by appending strings to `xl/sharedStrings.xml` and updating `<c r="H{row}">` references in `xl/worksheets/sheet1.xml`, preserving all original cell styles, borders, widths, and the `User Stories` worksheet untouched.
- Creates `<repoRoot>/test-results/` and writes a complete archive of the test run there:
  - `test-results/summary.md` (Pass/Fail table for all 20 test cases, observed outcomes, and root-cause defect notes)
  - `test-results/results.json` (normalized per-TC rollup)
  - `test-results/raw/` (copied JSON outputs from Hardhat, Vitest, Jest, and Playwright)
  - `test-results/BlockBid_Capstone_Test_Cases.xlsx` (copy of the updated workbook)

---

## Canonical Seeded Fixtures

| Persona / Record | Key Properties |
|---|---|
| `ADMIN-001` | `role: 'admin'`, `verification_status: 'verified'` |
| `REQ-001` | `role: 'requestor'` (matching `RoleGuard` on `/dashboard/agency`), `verification_status: 'verified'` |
| `SUP-001` | `role: 'supplier'`, `verification_status: 'verified'`, `reputation_score: 80`, Hardhat wallet with `100,000 PHPB` |
| `SUP-UNVERIFIED-01` | `role: 'supplier'`, `verification_status: 'unverified'` |
| `SUP-003` | `role: 'supplier'`, `verification_status: 'verified'`, Hardhat wallet with exact `100,000 PHPB` |
| `SUP-004` | `role: 'supplier'`, `verification_status: 'verified'`, Hardhat wallet with exact `100,000 PHPB` |
| `AUD-001` | Unauthenticated / public visitor on `/portal` |
| `price_references` | `"Office Laptop"` (`suggested_price: 50000`) |
| `PRJ-001`..`PRJ-010` | Pre-seeded or test-created projects covering `pending_approval`, `open`, `awarded`, and `closed` states with criteria weights summing to 100% |

---

## Complete 20-Test-Case Verification Matrix

| Test Case ID | Owning Layer(s) | Key Assertions & Fault/Concurrency Mechanics |
|---|---|---|
| `TC-RBAC-01` | Vitest + Playwright | Non-admin (`REQ-001`, `SUP-001`) redirected away from `/dashboard/admin`; admin controls hidden; `POST /api/admin/approve-project` returns `403` and `PRJ-001` status remains unchanged. |
| `TC-RBAC-02` | Vitest + Playwright | Unauthenticated visitor (`AUD-001`) views `/portal` awarded/completed records and tx hash links in read-only mode with zero edit/approve/award/delete/bid controls; unauthenticated mutating API calls return `401`. |
| `TC-RBAC-03` | Vitest + Playwright | `SUP-UNVERIFIED-01` browses `/dashboard/acquisitions`, is blocked from submitting on `/bid` with KYC prompt to `/dashboard/verify`; `POST /api/bids` returns `403`. |
| `TC-RBAC-04` | Vitest + Playwright | `SUP-001` attempting `/evaluate`, `/workspace`, `POST /api/acquisitions/PRJ-002/award`, or `GET`/`POST /api/acquisitions/PRJ-002/workspace` on `REQ-001`'s project is denied (`403` / redirect) with no state change. |
| `TC-PW-01` | Vitest + Playwright | Create `"Office Laptop (50 Units)"` via `/dashboard/agency/new` (Price Reference autocomplete, `Cebu City Hall`, future deadline, 40/30/20/10 criteria = 100%); assert project + 4 criteria saved, creator `REQ-001`, timestamp, and `pending_approval` status. |
| `TC-PW-02` | Playwright | Blank Title/Deadline or weights totaling 120% highlight invalid weight counter and keep Submit disabled; clicking `Distribute Evenly` sets 4 criteria to 25% each (100%). |
| `TC-PW-03` | Vitest + Playwright | `ADMIN-001` approves pending project on `/dashboard/admin` via `POST /api/admin/approve-project`; verify contract deployment / `tx_hash` recording, status transition to `open`, and visibility on `/dashboard/acquisitions`. |
| `TC-PW-04` | Vitest + Playwright | Reject pending project (`PRJ-004`) or non-compliant bid (`BID-002`) with explicit rejection reason; verify status `rejected`, saved reason, reviewer identity, and timestamp. |
| `TC-PW-05` | Hardhat + Vitest + Playwright | `Supplier Reputation` field hidden on `/bid`; confirmation modal computes 1% PHPB bond; Hardhat `BlockBid.commitBid` locks 25,000 PHPB; bid saved with anonymous alias and visible on `/dashboard/my-bids`. |
| `TC-PW-06` | Vitest + Playwright | Opening `/evaluate` as `REQ-001` runs `POST /api/evaluate-bids` across >=2 bids (including auto-injected reputation), displays per-criterion reasoning, awards winner, transitions status, and reveals winner identity. |
| `TC-PW-07` | Hardhat + Vitest + Playwright | Winning supplier and `REQ-001` exchange messages in `/workspace`, both execute `POST /api/acquisitions/[id]/sign-off`, Hardhat `confirmDelivery` completes, reputation increases, and project marks `closed`/completed. |
| `TC-AUD-01` | Vitest + Playwright | End-to-end project creation, approval, and sealed bid emit creator, approver, anonymous alias, timestamps, and tx hashes visible on `/portal`. |
| `TC-AUD-02` | Vitest + Playwright | Evaluation scores, award status transition, dual sign-off timestamps, and settlement hash appear accurately in `/portal` & project history. |
| `TC-AUD-03` | Vitest + Playwright | `/dashboard/my-bids`, `/portal`, and `/evaluate` render no edit/delete controls for submitted bids, AI logs, or hashes; direct `PUT`/`PATCH`/`DELETE` requests to `/api/bids` and `/api/evaluate-bids` are rejected (`405`/`403`) with records intact. |
| `TC-TXN-01` | Hardhat + Vitest | `SUP-003` (100,000 PHPB) submits parallel 80,000 PHPB (`PRJ-006`) and 50,000 PHPB (`PRJ-007`) bond locks; first succeeds leaving 20,000 PHPB, second rejects for insufficient balance; balance never negative. |
| `TC-TXN-02` | Hardhat + Vitest | `SUP-004` (100,000 PHPB) submits parallel 40,000 PHPB (`PRJ-008`) and 30,000 PHPB (`PRJ-009`) bond locks; both succeed with 70,000 PHPB locked and exactly 30,000 PHPB remaining. |
| `TC-TXN-03` | Hardhat + Vitest + Playwright | Rapid double-click disables Submit (`Submitting...`); concurrent duplicate `POST /api/bids` (`23505` -> `409`), duplicate `POST /api/acquisitions/[id]/award`, and duplicate Hardhat `commitBid`/`finalizeAward` prevent double-lock/double-award. |
| `TC-ERR-01` | Vitest + Playwright | Fault switch fails `POST /api/acquisitions` mid-request (DB/network failure); UI shows error alert without crashing, zero partial `projects`/`project_criteria` rows remain, and retry after recovery succeeds cleanly. |
| `TC-ERR-02` | Playwright | Test wallet rejects signature (`4001`) or RPC reverts during `commitBid`; modal displays error message, supplier PHPB balance stays 100,000, and zero ghost bid is inserted into DB. |
| `TC-ERR-03` | Playwright | Express `/api/ai/enhance` returns `500`; `Enhance with AI` button recovers from loading state without crashing, typed draft description remains intact, and form remains submittable. |

---

## Baseline Discrepancies Observed During Exploration (To Verify Empirically)
Exploration revealed potential codebase gaps that the baseline run is expected to surface as failures for user review before fixing:
- `web/app/api/acquisitions/route.ts` sets `status: "open"` instead of `"pending_approval"` (`TC-PW-01`, `TC-RBAC-01`).
- `web/lib/schemas.ts` validates `requestor_id` and `supplier_id` as `z.string().uuid()`, whereas Privy IDs use `did:privy:...` strings; `BidSchema` uses `criterion_id`/`proposed_value` while `web/app/api/bids/route.ts` reads `criteria_id`/`value`.
- `web/app/api/acquisitions/[id]/workspace/route.ts` lacks `verifyUser()` and project-participant authorization (`TC-RBAC-04`).
- `web/app/api/acquisitions/[id]/award/route.ts` lacks a pre-update check blocking re-awarding an already-awarded project when on-chain config is absent (`TC-TXN-03`), and `web/app/api/admin/approve-project/route.ts` lacks rejection reason persistence (`TC-PW-04`) and on-chain deployment tx hash storage (`TC-PW-03`).
- `web/app/dashboard/agency/new/page.tsx` posts `type: "acquisition"` to `/api/ai/enhance` while `backend/routes/ai-enhance.js` only accepts `"procurement"` or `"bid"`.

## Success Criteria
1. All 20 test cases (`TC-RBAC-01`..`TC-ERR-03`) are implemented across the four layers with deterministic `[TC-...]` tags.
2. The full suite executes offline in isolation via documented scripts with zero external API/RPC calls.
3. `BlockBid_Capstone_Test_Cases.xlsx` is updated accurately with observed `Passed` / `Failed` results and concise evidence for all 20 rows, and a full results archive (`summary.md`, `results.json`, raw layer reports, and updated `.xlsx` copy) is saved inside `<repoRoot>/test-results/`, followed by a clear defect report for user approval prior to any app fixes.
