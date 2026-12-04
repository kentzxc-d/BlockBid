"use client";

import Link from "next/link";
import { ExclamationTriangleIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { PesoSign } from "@/components/payments/PaymentBrandIcons";
import { computeBidBondShortfall } from "@/lib/topup-params";

interface InsufficientFundsModalProps {
  isOpen: boolean;
  projectTitle: string;
  requiredBond: number;
  currentBalance: number;
  topUpHref: string;
  onClose: () => void;
}

function formatAmount(value: number): string {
  return value.toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export default function InsufficientFundsModal({
  isOpen,
  projectTitle,
  requiredBond,
  currentBalance,
  topUpHref,
  onClose,
}: InsufficientFundsModalProps) {
  if (!isOpen) return null;

  const shortfall = computeBidBondShortfall(requiredBond * 100, currentBalance);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-secondary/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="insufficient-funds-title"
    >
      <div className="bg-surface rounded-xl w-full max-w-md border border-border shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        <div className="flex items-center justify-between px-6 py-5 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <ExclamationTriangleIcon className="w-5 h-5 text-amber-600 stroke-2 shrink-0" />
            <h3
              id="insufficient-funds-title"
              className="font-heading font-bold text-lg text-text-main tracking-tight"
            >
              Insufficient Bid Bond Funds
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="text-text-muted hover:text-text-main transition-colors p-1"
          >
            <XMarkIcon className="w-5 h-5 stroke-2" />
          </button>
        </div>

        <div className="p-6 space-y-5 bg-background/60">
          <p className="text-sm text-text-muted leading-relaxed">
            Submitting a proposal for{" "}
            <span className="font-semibold text-text-main">
              &ldquo;{projectTitle}&rdquo;
            </span>{" "}
            requires a 1% refundable PHPB bid bond. Your wallet balance is currently
            below the required amount.
          </p>

          <div className="bg-surface border border-slate-200 rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs text-text-muted">
              <span>Required bid bond (1%)</span>
              <span className="tabular-nums font-medium text-text-main">
                <PesoSign />
                {formatAmount(requiredBond)}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs text-text-muted">
              <span>Current wallet balance</span>
              <span className="tabular-nums font-medium text-red-600">
                <PesoSign />
                {formatAmount(currentBalance)}
              </span>
            </div>
            <div className="flex items-baseline justify-between pt-2.5 border-t border-slate-200">
              <span className="font-heading text-sm font-bold text-text-main">
                Amount needed
              </span>
              <span className="font-heading text-xl font-bold tabular-nums text-text-main">
                <PesoSign />
                {formatAmount(shortfall)}
              </span>
            </div>
          </div>
        </div>

        <div className="px-6 py-4 bg-surface border-t border-slate-200 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-full border border-border bg-surface text-text-main text-xs font-semibold tracking-wide hover:bg-background transition-colors"
          >
            Exit
          </button>
          <Link
            href={topUpHref}
            onClick={onClose}
            className="px-5 py-2.5 rounded-full bg-secondary text-white text-xs font-semibold tracking-wide hover:bg-secondary-hover transition-colors shadow-sm"
          >
            Proceed to Top Up
          </Link>
        </div>
      </div>
    </div>
  );
}
