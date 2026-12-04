"use client";

import React, { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { usePrivy } from "@privy-io/react-auth";
import OnboardingGuard from "@/components/OnboardingGuard";
import EscrowTopUpCheckout from "@/components/payments/EscrowTopUpCheckout";
import { parseInitialAmount, sanitizeReturnTo } from "@/lib/topup-params";

function TopUpPageInner() {
  const searchParams = useSearchParams();
  const { user, getAccessToken } = usePrivy();

  const initialAmount = parseInitialAmount(searchParams.get("amount"));
  const returnTo = sanitizeReturnTo(searchParams.get("returnTo"));
  const status = searchParams.get("status");
  const intentId =
    searchParams.get("intent") || searchParams.get("payment_intent_id");

  return (
    <EscrowTopUpCheckout
      initialAmount={initialAmount}
      returnTo={returnTo}
      walletAddress={user?.wallet?.address}
      initialStatus={status}
      intentId={intentId}
      getAccessToken={getAccessToken}
    />
  );
}

export default function TopUpPage() {
  return (
    <OnboardingGuard>
      <Suspense fallback={<div className="min-h-screen bg-background" />}>
        <TopUpPageInner />
      </Suspense>
    </OnboardingGuard>
  );
}
