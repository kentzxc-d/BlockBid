# Dedicated Escrow Top-Up Page & Insufficient Bid Bond Flow Design

**Date:** 2026-12-05  
**Status:** Draft for User Review  
**Mode:** Impeccable Operate (BlockBid Dashboard Light)

---

## 1. Purpose & Outcomes

Replace the cramped `[ ESCROW_TOP_UP ]` popup modal (`TopUpModal`) with a dedicated, 2-column institutional checkout page at `/dashboard/top-up`, add a temporary non-production `localhost` preview route (`/dev-topup-preview`) for live visual verification, upgrade PayMongo integration from basic Links (`/v1/links`) to **PayMongo Payment Intents** supporting **Card (Visa & Mastercard)** and **GCash**, and connect the bid submission workflow so suppliers with insufficient 1% bid bond funds are guided cleanly from an **Insufficient Funds** modal directly to `/dashboard/top-up` with the exact required `PHPB` shortfall pre-filled.

### Success Criteria
- Suppliers and agencies can inspect the full checkout page locally at `http://localhost:3000/dev-topup-preview` before/alongside production dashboard usage.
- On `/dashboard/top-up`, users enter a PHP amount (or arrive with `?amount=` pre-filled), select **Card** (default) or **GCash**, and complete payment via PayMongo while raw card data **never** touches Next.js API routes.
- Choosing **Card** displays Card Number (Mastercard + Visa vector SVGs), Expiration Date (`MM/YY`), and Security Code (`CVC`); **Billing address** stays hidden until all three card fields pass client validation, then smoothly reveals stacked vertically (`Full name → Country or region → Address line 1 → City / Postal code`).
- Choosing **GCash** displays the redirect guidance panel (*"After submission, you'll be guided through completing next steps with GCash."*) without card or billing fields.
- Right-hand summary card (`BlockBid Escrow`) uses restrained neutral styling (no colored highlight box): muted `Subtotal` and `Processing fee (2.5%)`, with **only `Total due`** emphasized in larger bold typography, using a crisp geometric inline SVG Philippine Peso symbol (`₱`).
- Attempting to submit a bid on `/dashboard/acquisitions/[id]/bid` when `onChainBalance < project.budget * 0.01` opens an **Insufficient Funds** modal with **`Proceed to Top Up`** (navigating to `/dashboard/top-up?amount=<shortfall>&returnTo=/dashboard/acquisitions/<id>/bid`) and **`Exit`**.

---

## 2. Visual System & Component Boundaries

### 2.1 Visual Language (Impeccable Operate Mode)
- **Canvas & Surfaces:** Dashboard Parchment (`#F9F9F6` / `bg-background`), crisp White surfaces (`#FFFFFF` / `bg-surface`), subtle Slate borders (`#CBD5E1` / `#E2E8F0`), Midnight Navy (`#0B132B` / `bg-secondary`) for active borders and primary CTA.
- **Typography:** BlockBid native dashboard pairing (`Outfit` headings, `Inter` body/labels, `Fira Code` tabular numeric inputs and back-link).
- **Philippine Peso Symbol (`PesoSign` SVG):** Dedicated geometric inline SVG (`viewBox="0 0 18 20"`) inheriting `currentColor` so `₱` renders razor-sharp across all sizes and weights without monospace glyph fallback.
- **Back Navigation:** Native BlockBid inline link pattern (`<ArrowLeftIcon className="w-4 h-4 stroke-2" /> BACK_TO_OVERVIEW` or `BACK_TO_SOLICITATION` in `text-xs font-mono font-bold tracking-widest uppercase text-text-muted hover:text-text-main`), never wrapped in a circular bubble.

### 2.2 Modular Frontend Components
1. **`web/components/payments/PaymentBrandIcons.tsx`**
   - Pure, self-contained vector SVG components (zero external CDN requests, CSP-safe):
     - `PesoSign`: crisp double-bar Philippine Peso SVG (`className` scalable).
     - `GcashLogo`: authentic 3-tone blue GCash icon (outer `#007DFE` C-arc, inner `#002B9E` G, two `#5BB5FF` right signal waves).
     - `MastercardBadge`: vector overlapping red/amber circles badge.
     - `VisaBadge`: vector navy/white Visa wordmark badge.
     - `CvcCardIcon`: card-123 outline icon for security code field.
2. **`web/components/payments/EscrowTopUpCheckout.tsx`**
   - Shared 2-column checkout client component (`grid-cols-1 lg:grid-cols-12`, left `lg:col-span-7`, right `lg:col-span-5 lg:sticky lg:top-8`).
   - Props:
     - `initialAmount?: number` (from `?amount=`, validated `100`–`5_000_000`)
     - `returnTo?: string` (validated internal `/dashboard/...` path, default `/dashboard`)
     - `walletAddress?: string` (from Privy `user.wallet.address`; preview mode supplies a mock address)
     - `previewMode?: boolean` (when `true`, disables live network charges and displays a clear local preview banner + sample card auto-fill helper)
   - **Left Column:**
     - Native back link (`returnTo`) + `Escrow Top-Up` heading (`Outfit`).
     - `Amount (PHP)` input with `PesoSign`, quick presets (`₱1k`, `₱5k`, `₱10k`), `₱100` minimum, `₱5,000,000` maximum.
     - `Pay with` selector: 2 tiles only (`Card` default, `GCash`).
     - `Card` panel: formatted Card Number (with `MastercardBadge` + `VisaBadge`), `MM/YY` Expiration, `CVC` (3–4 digits). Once all 3 pass basic format validation (`cardDigits >= 13`, valid `MM/YY`, `cvc >= 3`), progressively reveals vertically stacked `Billing address` (`Full name`, `Country or region` defaulting to `Philippines`, `Address line 1`, `City`, `Postal code`).
     - `GCash` panel: clean redirect notice card (*"After submission, you'll be guided through completing next steps with GCash."*).
   - **Right Column (`BlockBid Escrow` Summary Card):**
     - Neutral `#FFFFFF` card (`border-slate-200`), concise feature bullets (`1:1 pegged to PHPB tokens`, `Smart contract bid-bond escrow`, `Auto-minted on PayMongo confirm`).
     - Clean neutral divider (`border-slate-200`) with muted `Subtotal` and `Processing fee (2.5%)` (no colored background box).
     - Emphasized **`Total due`** row (`font-heading text-xl font-bold tabular-nums text-secondary`).
     - Full-width rounded-full `#0B132B` CTA button (`Confirm & Pay ₱...` or `Continue with GCash · ₱...`) and quiet security footnote.
3. **`web/components/InsufficientFundsModal.tsx`**
   - Dedicated, reusable modal shown on `/dashboard/acquisitions/[id]/bid` when `onChainBalance < requiredBidBond`.
   - Displays `Required Bid Bond (1%)`, `Your Wallet Balance`, and `Amount Needed` (`shortfall = Math.max(100, Math.ceil(requiredBidBond - onChainBalance))`) using `PesoSign`.
   - Exactly two action buttons:
     - **`Exit`** (closes modal)
     - **`Proceed to Top Up`** (navigates to `/dashboard/top-up?amount=${shortfall}&returnTo=${encodeURIComponent(currentBidPath)}`)

### 2.3 Routes & Navigation Updates
- **`web/app/dev-topup-preview/page.tsx`** *(Temporary local preview)*:
  - Guards on `process.env.NODE_ENV === "production"` → calls `notFound()` so it is never exposed in deployed production builds.
  - Renders `EscrowTopUpCheckout` in `previewMode={true}` alongside a toggle button to preview `InsufficientFundsModal` (simulating a ₱1,000,000 procurement requiring a ₱10,000 bid bond) and verify the `?amount=10000` handoff end-to-end on `localhost`.
- **`web/app/dashboard/top-up/page.tsx`** *(Production route)*:
  - Parses & sanitizes `amount` and `returnTo` query parameters via a pure helper (`web/lib/topup-params.ts`) wrapped in `<Suspense>`.
  - Handles `?status=success` / `?status=failed` return states from GCash or 3DS authentication with a button to return to `returnTo` (e.g., the bid submission page).
- **`web/components/WalletBanner.tsx`** & **`web/app/dashboard/layout.tsx`**:
  - Replace `window.dispatchEvent(new Event('open-topup-modal'))` in `WalletBanner` with `<Link href="/dashboard/top-up">`.
  - Remove `<TopUpModal />` mount from `DashboardLayout` (keep `WithdrawModal` intact).
- **`web/app/dashboard/acquisitions/[id]/bid/page.tsx`**:
  - In `handlePreSubmit`, if `onChainBalance < project.budget * 0.01`, open `InsufficientFundsModal` instead of opening the disabled `Confirm Bid Submission` modal.

---

## 3. Payment & Security Architecture (PayMongo Payment Intents)

### 3.1 Pure Helper Module (`web/lib/topup-params.ts`)
- `computeTopUpBreakdown(amountPhp: number)`: returns `{ subtotal, processingFee, totalDue, amountCentavos }` using `Math.round((amountPhp + amountPhp * 0.025) * 100)` (consistent with existing server logic).
- `computeBidBondShortfall(budgetPhp: number, currentBalancePhp: number)`: returns `0` if balance is sufficient, otherwise `Math.max(100, Math.ceil(budgetPhp * 0.01 - currentBalancePhp))`.
- `sanitizeReturnTo(raw: string | null)`: allows only relative `/dashboard` or `/dashboard/...` paths matching `/^\/dashboard(\/[a-zA-Z0-9/_-]+)?$/` (rejecting protocol-relative `//`, external URLs, or traversal `..`).
- `parseInitialAmount(raw: string | null)`: parses positive finite number clamped/validated to `[100, 5_000_000]`.

### 3.2 Card Flow (PCI-Safe Client-Side Tokenization)
1. User enters Card Number, `MM/YY`, `CVC`, and vertically stacked Billing Address in `EscrowTopUpCheckout`.
2. On submit, the browser calls `POST https://api.paymongo.com/v1/payment_methods` directly using `NEXT_PUBLIC_PAYMONGO_PUBLIC_KEY` (`Basic base64(pk_...)`), receiving `{ data: { id: "pm_..." } }`. **Raw card numbers and CVC are never sent to BlockBid's Next.js API.**
3. Browser sends `{ method: "card", paymentMethodId: "pm_...", amount, userAddress, returnTo }` with Privy `Bearer` token to `POST /api/checkout/paymongo`.
4. Server verifies Privy auth, checks `!isUserBanned`, verifies `userAddress` matches `profiles.wallet_address`, validates `amount` (`100`–`5_000_000`), validates `paymentMethodId` (`/^pm_[A-Za-z0-9]+$/`), creates a PayMongo Payment Intent (`POST /v1/payment_intents`) with `payment_method_allowed: ["card", "gcash"]` and `metadata: { user_address: userAddress, phpb_amount: String(amount) }`, and attaches `paymentMethodId` (`POST /v1/payment_intents/:id/attach`) with `return_url` pointing back to `/dashboard/top-up?status=return&intent=...&returnTo=...`.
5. Server returns `{ status: "succeeded" }` (instant approval) or `{ status: "awaiting_next_action", url: nextActionRedirectUrl }` (3DS bank OTP redirect).

### 3.3 GCash Flow (Redirect Authorization)
1. User selects `GCash` and clicks submit.
2. Browser sends `{ method: "gcash", amount, userAddress, returnTo }` with Privy `Bearer` token to `POST /api/checkout/paymongo`.
3. Server performs the exact same auth, ban, wallet-ownership, and amount checks, creates a PayMongo Payment Intent (`payment_method_allowed: ["gcash"]`, `metadata: { user_address, phpb_amount }`), creates a server-side `gcash` Payment Method (`POST /v1/payment_methods` with `type: "gcash"` and user's profile nickname/email), attaches it with `return_url`, and returns `{ status: "awaiting_next_action", url: redirectUrl }`.
4. Browser redirects the user to GCash's approval screen; upon completion GCash redirects back to `/dashboard/top-up`.

### 3.4 Webhook Minting (`web/app/api/webhooks/paymongo/route.ts`)
- Preserve existing HMAC-SHA256 signature verification (`PAYMONGO_WEBHOOK_SECRET_KEY`, fail-closed `503` if unset) and `processed_payment_webhooks` replay deduplication.
- Support **both** `link.payment.paid` (legacy backward compatibility) and **`payment.paid`** (Payment Intents):
  - For `payment.paid`, read `user_address` and `phpb_amount` from `data.attributes.data.attributes.metadata` (or fallback to parsing `description`/`remarks` if needed), validate Ethereum address + positive amount, deduplicate by payment event/resource ID in `processed_payment_webhooks`, and mint exact `phpb_amount` via `BlockBidToken.mint`.

### 3.5 CSP & Environment Variables
- Update `web/next.config.ts` `connect-src` in `cspReportOnly` to include `https://api.paymongo.com` so client-side card tokenization works cleanly under CSP.
- Add `NEXT_PUBLIC_PAYMONGO_PUBLIC_KEY` (`pk_test_...` / `pk_live_...`) to local `web/.env.local` and Vercel environment variables.
- If `PAYMONGO_SECRET_KEY` is absent in local dev/offline test mode, `POST /api/checkout/paymongo` continues to return a safe mock redirect URL (preserving compatibility with existing Vitest tests in `web/tests/integration/security-paymongo.test.ts`).

---

## 4. Error Handling & Edge Cases
- **Missing `NEXT_PUBLIC_PAYMONGO_PUBLIC_KEY` on Card submit:** Show a clear inline error (`"Card payments are not configured yet. Please use GCash or try again later."`) rather than an unhandled crash.
- **Invalid/declined card from PayMongo:** Surface PayMongo's user-safe error message (e.g., `"Your card was declined"`, `"Invalid expiration date"`) without exposing raw tokens or stack traces.
- **3DS / GCash cancellation (`?status=return` where intent is not `succeeded`):** Show a clear retry message and keep the user's pre-filled amount and `returnTo` link intact.
- **Open-redirect protection:** Any non-`/dashboard/...` `returnTo` parameter is silently discarded and falls back to `/dashboard`.
- **Shortfall rounding:** If `bidBondAmount - onChainBalance` is `< 100` (e.g., user is short by ₱40), round shortfall up to PayMongo's `₱100` minimum so the pre-filled top-up is immediately valid.

---

## 5. Verification Strategy
- **Unit tests (`web/tests/integration/topup-params.test.ts`):** Verify `computeTopUpBreakdown`, `computeBidBondShortfall` (including ₱1M budget → ₱10k shortfall, partial balance, and `< ₱100` minimum clamp), `sanitizeReturnTo` (blocking `https://evil.com`, `//evil.com`, `/../admin`), and `parseInitialAmount`.
- **API & Webhook integration tests (`web/tests/integration/security-paymongo.test.ts`):** Extend existing suite to verify:
  - Card Payment Intent attach path (rejects invalid `paymentMethodId`, enforces auth + wallet match + min amount, never accepts raw card fields on backend).
  - GCash Payment Intent redirect path.
  - `payment.paid` webhook minting + replay deduplication alongside existing `link.payment.paid` tests.
- **Live visual check:** Inspect `http://localhost:3000/dev-topup-preview` in the browser to confirm desktop & mobile layout, Peso SVG, GCash SVG, progressive vertical Billing Address reveal, and the Insufficient Funds modal → pre-filled `?amount=10000` flow.
