"use client";

import { useState, useEffect } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { ArrowRightIcon } from "@heroicons/react/24/outline";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";

export default function WithdrawModal() {
  const { getAccessToken } = usePrivy();
  const [isOpen, setIsOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [channelCode, setChannelCode] = useState("PH_GCASH");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    const handleOpen = () => {
      setErrorMsg(null);
      setSuccessMsg(null);
      setIsOpen(true);
    };
    window.addEventListener("open-withdraw-modal", handleOpen);
    return () => window.removeEventListener("open-withdraw-modal", handleOpen);
  }, []);

  const handleClose = () => {
    if (isLoading) return;
    setIsOpen(false);
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const parsedAmount = Number(amount);
    if (!amount || !Number.isFinite(parsedAmount) || parsedAmount < 100) {
      setErrorMsg("Minimum withdrawal amount is ₱100");
      return;
    }
    if (parsedAmount > 5_000_000) {
      setErrorMsg("Maximum withdrawal amount is ₱5,000,000");
      return;
    }

    const trimmedAccount = accountNumber.trim();
    if (!trimmedAccount) {
      setErrorMsg("Please enter your account or mobile number");
      return;
    }
    if (!/^[0-9+\-\s]{7,25}$/.test(trimmedAccount)) {
      setErrorMsg("Invalid account or mobile number format");
      return;
    }

    setIsLoading(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        setErrorMsg("Authentication required. Please sign in again.");
        return;
      }

      const response = await fetch("/api/payouts/withdraw", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          amount: parsedAmount,
          channelCode,
          accountNumber: trimmedAccount,
        }),
      });

      const data = await response.json();
      if (response.ok && data.success) {
        setSuccessMsg(
          "Withdrawal request queued for PayMongo/bank disbursement verification. You will be notified once processed."
        );
        setAmount("");
        setAccountNumber("");
      } else {
        setErrorMsg(data.error || "Withdrawal request failed. Please try again.");
      }
    } catch (error) {
      console.error(error);
      setErrorMsg("Something went wrong. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      dismissible={!isLoading}
      tone="neutral"
      eyebrow="WITHDRAW FUNDS"
      title="Off-Ramp to Bank or E-Wallet"
      footer={
        <>
          <Button variant="ghost-dark" onClick={handleClose} disabled={isLoading}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="withdraw-modal-form"
            variant="gold-dark"
            disabled={isLoading || !amount || !accountNumber}
          >
            {isLoading ? "Submitting Request..." : "Confirm Withdrawal"}
            {!isLoading && <ArrowRightIcon className="w-4 h-4 stroke-2" />}
          </Button>
        </>
      }
    >
      <form id="withdraw-modal-form" onSubmit={handleWithdraw} className="space-y-4">
        <div className="space-y-2">
          <label className="text-[11px] font-mono font-bold tracking-widest text-slate-400 uppercase block">
            Withdrawal Amount (PHP)
          </label>
          <div className="relative">
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-primary font-bold font-heading text-lg">
              ₱
            </span>
            <input
              type="number"
              min="100"
              max="5000000"
              step="1"
              required
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                if (errorMsg) setErrorMsg(null);
                if (successMsg) setSuccessMsg(null);
              }}
              placeholder="1000"
              className="w-full bg-surface-deep border border-slate-700 text-white text-lg font-bold font-mono pl-10 pr-4 py-3 rounded-md focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all placeholder:text-slate-600"
            />
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-[11px] font-mono font-bold tracking-widest text-slate-400 uppercase block">
            Off-Ramp Channel
          </label>
          <select
            value={channelCode}
            onChange={(e) => {
              setChannelCode(e.target.value);
              if (errorMsg) setErrorMsg(null);
              if (successMsg) setSuccessMsg(null);
            }}
            className="w-full bg-surface-deep border border-slate-700 text-white text-sm font-bold font-mono px-4 py-3 rounded-md focus:outline-none focus:border-primary transition-all uppercase"
          >
            <option value="PH_GCASH">GCash</option>
            <option value="PH_MAYA">Maya</option>
            <option value="PH_BDO">BDO Unibank</option>
            <option value="PH_BPI">BPI</option>
            <option value="PH_UNIONBANK">UnionBank</option>
          </select>
        </div>

        <div className="space-y-2">
          <label className="text-[11px] font-mono font-bold tracking-widest text-slate-400 uppercase block">
            Account Number / Mobile Number
          </label>
          <input
            type="text"
            required
            value={accountNumber}
            onChange={(e) => {
              setAccountNumber(e.target.value);
              if (errorMsg) setErrorMsg(null);
              if (successMsg) setSuccessMsg(null);
            }}
            placeholder="09123456789"
            className="w-full bg-surface-deep border border-slate-700 text-white text-sm font-bold font-mono px-4 py-3 rounded-md focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all placeholder:text-slate-600"
          />
        </div>

        <p className="text-[11px] font-mono text-slate-400 leading-relaxed">
          Withdrawal requests are queued for PayMongo/bank disbursement verification before off-ramp settlement.
        </p>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-md border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-xs font-mono text-red-400"
          >
            {errorMsg}
          </div>
        )}

        {successMsg && (
          <div
            role="status"
            className="rounded-md border border-success/40 bg-success/10 px-3.5 py-2.5 text-xs font-mono text-emerald-400"
          >
            {successMsg}
          </div>
        )}
      </form>
    </Modal>
  );
}
