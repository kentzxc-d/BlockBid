"use client";

import React, { useState } from "react";
import { useSearchParams } from "next/navigation";
import EscrowTopUpCheckout from "@/components/payments/EscrowTopUpCheckout";
import InsufficientFundsModal from "@/components/InsufficientFundsModal";
import { parseInitialAmount } from "@/lib/topup-params";

export default function DevTopUpPreviewClient() {
  const searchParams = useSearchParams();
  const initialAmount = parseInitialAmount(searchParams.get("amount")) ?? 1000;

  const [showInsufficientDemo, setShowInsufficientDemo] = useState(false);
  const [cardPreset, setCardPreset] = useState<{
    number: string;
    expiry: string;
    cvc: string;
  } | null>(null);

  const handleToggleCard = () => {
    if (cardPreset?.number) {
      setCardPreset({ number: "", expiry: "", cvc: "" });
    } else {
      setCardPreset({
        number: "4343 4343 4343 4343",
        expiry: "08/29",
        cvc: "123",
      });
    }
  };

  return (
    <div>
      {/* Localhost Preview Controls Bar */}
      <div className="bg-secondary text-white px-4 py-2.5 border-b border-slate-800">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 font-mono">
            <span className="inline-block w-2 h-2 rounded-full bg-primary animate-pulse" />
            <span className="font-bold tracking-wider uppercase">
              LOCAL_PREVIEW_MODE
            </span>
            <span className="text-slate-400 hidden sm:inline">
              (Disabled in production · No real charges)
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleToggleCard}
              className="px-3 py-1 rounded-md border border-slate-600 text-slate-100 hover:bg-slate-800 transition-colors font-medium"
            >
              {cardPreset?.number ? "Clear test card" : "Auto-fill test card"}
            </button>
            <button
              type="button"
              onClick={() => setShowInsufficientDemo(true)}
              className="px-3 py-1 rounded-md bg-primary text-secondary font-bold hover:bg-primary-hover transition-colors"
            >
              Simulate ₱1M Bid (Insufficient Funds)
            </button>
          </div>
        </div>
      </div>

      <EscrowTopUpCheckout
        initialAmount={initialAmount}
        returnTo="/dashboard"
        walletAddress="0x71C7656EC7ab88b098defB751B7401B5f6d89A2"
        previewMode
        externalCardPreset={cardPreset}
      />

      <InsufficientFundsModal
        isOpen={showInsufficientDemo}
        projectTitle="Procurement of 500 Enterprise Workstations (₱1,000,000)"
        requiredBond={10_000}
        currentBalance={0}
        topUpHref="/dev-topup-preview?amount=10000"
        onClose={() => setShowInsufficientDemo(false)}
      />
    </div>
  );
}
