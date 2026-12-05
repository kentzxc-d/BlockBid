"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { usePrivy } from "@privy-io/react-auth";
import { useProfile } from "@/contexts/ProfileContext";
import {
  INVALID_PORTAL_ACCESS_MESSAGE,
  LOGIN_INTENT_STORAGE_KEY,
  isPortalAccessAllowed,
  resolveDashboardRouteForRole,
  triggerInvalidAccessModal,
} from "@/lib/portal-access";

export default function DashboardRedirector() {
  const { user, ready, logout } = usePrivy();
  const { profile, loadingProfile } = useProfile();
  const router = useRouter();
  const rejectingRef = useRef(false);

  useEffect(() => {
    if (!ready) return;

    if (!user) {
      router.replace("/");
      return;
    }

    if (loadingProfile) return;

    if (!profile) {
      router.replace("/onboarding");
      return;
    }

    const intent = sessionStorage.getItem(LOGIN_INTENT_STORAGE_KEY);

    if (!isPortalAccessAllowed(intent, profile.role)) {
      if (rejectingRef.current) return;
      rejectingRef.current = true;
      triggerInvalidAccessModal(INVALID_PORTAL_ACCESS_MESSAGE);
      Promise.resolve(logout()).finally(() => {
        router.replace("/");
      });
      return;
    }

    sessionStorage.removeItem(LOGIN_INTENT_STORAGE_KEY);
    router.replace(resolveDashboardRouteForRole(profile.role));
  }, [ready, user, loadingProfile, profile, logout, router]);

  return (
    <div className="flex-1 flex items-center justify-center py-6 px-4 md:py-10 md:px-8 h-screen w-full bg-background">
      <div className="animate-pulse font-mono text-sm font-bold tracking-widest text-primary uppercase">
        [ AUTHORIZING WORKSPACE ACCESS ]
      </div>
    </div>
  );
}
