export const TOPUP_MIN_AMOUNT = 100;
export const TOPUP_MAX_AMOUNT = 5_000_000;
export const TOPUP_PROCESSING_FEE_RATE = 0.025;

export interface TopUpBreakdown {
  subtotal: number;
  processingFee: number;
  totalDue: number;
  amountCentavos: number;
}

export function computeTopUpBreakdown(amountPhp: number): TopUpBreakdown {
  const safeAmount = Number.isFinite(amountPhp) && amountPhp > 0 ? amountPhp : 0;
  const processingFee = Number((safeAmount * TOPUP_PROCESSING_FEE_RATE).toFixed(2));
  const totalDue = Number((safeAmount + processingFee).toFixed(2));
  const amountCentavos = Math.round(totalDue * 100);
  return {
    subtotal: safeAmount,
    processingFee,
    totalDue,
    amountCentavos,
  };
}

export function computeBidBondShortfall(
  budgetPhp: number,
  currentBalancePhp: number,
): number {
  if (!Number.isFinite(budgetPhp) || budgetPhp <= 0) return 0;
  const safeBalance =
    Number.isFinite(currentBalancePhp) && currentBalancePhp > 0
      ? currentBalancePhp
      : 0;
  const requiredBond = budgetPhp * 0.01;
  if (safeBalance >= requiredBond) return 0;
  return Math.max(TOPUP_MIN_AMOUNT, Math.ceil(requiredBond - safeBalance));
}

const SAFE_DASHBOARD_PATH_RE = /^\/dashboard(\/[a-zA-Z0-9_-]+)*$/;

export function sanitizeReturnTo(raw: string | null | undefined): string {
  if (!raw || typeof raw !== "string") return "/dashboard";
  const trimmed = raw.trim();
  if (!SAFE_DASHBOARD_PATH_RE.test(trimmed)) return "/dashboard";
  return trimmed;
}

export function parseInitialAmount(
  raw: string | null | undefined,
): number | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.min(TOPUP_MAX_AMOUNT, Math.max(TOPUP_MIN_AMOUNT, Math.round(parsed)));
}

export function isCardDetailsComplete(
  cardNumber: string,
  expiry: string,
  cvc: string,
): boolean {
  const numDigits = cardNumber.replace(/\D/g, "");
  if (numDigits.length < 13 || numDigits.length > 19) return false;

  const expMatch = expiry.trim().match(/^(\d{2})\/(\d{2})$/);
  if (!expMatch) return false;
  const month = Number(expMatch[1]);
  if (month < 1 || month > 12) return false;

  const cvcDigits = cvc.replace(/\D/g, "");
  if (cvcDigits.length < 3 || cvcDigits.length > 4) return false;

  return true;
}

export function isDevPreviewAllowed(
  nodeEnv: string | undefined = process.env.NODE_ENV,
): boolean {
  return nodeEnv !== "production";
}
