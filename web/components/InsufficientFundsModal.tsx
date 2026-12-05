"use client";

import Link from "next/link";
import { PesoSign } from "@/components/payments/PaymentBrandIcons";
import { computeBidBondShortfall } from "@/lib/topup-params";
import Modal from "@/components/ui/Modal";
import Button, { buttonClasses } from "@/components/ui/Button";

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
  const shortfall = computeBidBondShortfall(requiredBond * 100, currentBalance);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      tone="danger"
      eyebrow="INSUFFICIENT FUNDS"
      title="Insufficient Bid Bond Funds"
      bodyClassName="space-y-4"
      footer={
        <>
          <Button variant="ghost-dark" onClick={onClose}>
            Exit
          </Button>
          <Link
            href={topUpHref}
            onClick={onClose}
            className={buttonClasses({ variant: "gold-dark", size: "md" })}
          >
            Proceed to Top Up
          </Link>
        </>
      }
    >
      <p className="text-xs text-slate-300 leading-relaxed">
        Submitting a proposal for{" "}
        <span className="font-semibold text-white">
          &ldquo;{projectTitle}&rdquo;
        </span>{" "}
        requires a 1% refundable PHPB bid bond. Your wallet balance is currently
        below the required amount.
      </p>

      <div className="bg-surface-deep border border-danger/30 rounded-md p-4 space-y-2.5 font-mono text-xs">
        <div className="flex items-center justify-between text-slate-400">
          <span className="uppercase tracking-wider">Required Bid Bond (1%)</span>
          <span className="tabular-nums font-bold text-white">
            <PesoSign />
            {formatAmount(requiredBond)}
          </span>
        </div>
        <div className="flex items-center justify-between text-slate-400">
          <span className="uppercase tracking-wider">Current Balance</span>
          <span className="tabular-nums font-bold text-red-400">
            <PesoSign />
            {formatAmount(currentBalance)}
          </span>
        </div>
        <div className="flex items-baseline justify-between pt-2.5 border-t border-slate-800">
          <span className="text-red-400 font-bold uppercase tracking-wider">
            Amount Needed
          </span>
          <span className="font-heading text-xl font-bold tabular-nums text-white">
            <PesoSign />
            {formatAmount(shortfall)}
          </span>
        </div>
      </div>
    </Modal>
  );
}
