export type LoginIntent = "officer" | "supplier";

export const INVALID_ACCESS_EVENT = "open-invalid-access-modal";
export const INVALID_ACCESS_STORAGE_KEY = "invalidAccessMessage";
export const LOGIN_INTENT_STORAGE_KEY = "loginIntent";

/**
 * Neutral, non-enumerating access error copy.
 * Never reveals which role or wallet classification an account holds.
 */
export const INVALID_PORTAL_ACCESS_MESSAGE =
  "This account is not authorized to access this portal. Please sign in through your assigned portal or use a different account.";

const OFFICER_ROLES = new Set(["admin", "ict_head", "requestor", "agency"]);
const SUPPLIER_ROLES = new Set(["supplier", "both"]);

export function isPortalAccessAllowed(
  intent: string | null | undefined,
  role: string | null | undefined
): boolean {
  if (!role) return true;
  if (role === "banned") return false;

  if (intent === "officer" && SUPPLIER_ROLES.has(role)) {
    return false;
  }

  if (intent === "supplier" && OFFICER_ROLES.has(role)) {
    return false;
  }

  return true;
}

export function resolveDashboardRouteForRole(role: string | null | undefined): string {
  if (role === "admin" || role === "ict_head") {
    return "/dashboard/admin";
  }
  if (role === "requestor" || role === "agency") {
    return "/dashboard/agency";
  }
  if (role === "supplier" || role === "both") {
    return "/dashboard/supplier";
  }
  return "/dashboard/settings";
}

export function triggerInvalidAccessModal(
  message: string = INVALID_PORTAL_ACCESS_MESSAGE
): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(INVALID_ACCESS_STORAGE_KEY, message);
    sessionStorage.removeItem(LOGIN_INTENT_STORAGE_KEY);
  } catch {
    // Ignore storage errors in restricted contexts
  }
  window.dispatchEvent(
    new CustomEvent(INVALID_ACCESS_EVENT, { detail: { message } })
  );
}

export function consumePendingInvalidAccessMessage(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const msg = sessionStorage.getItem(INVALID_ACCESS_STORAGE_KEY);
    if (msg) {
      sessionStorage.removeItem(INVALID_ACCESS_STORAGE_KEY);
      return msg;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}
