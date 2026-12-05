"use client";

import { useState, useEffect } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { ArrowRightIcon } from "@heroicons/react/24/outline";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";

export default function TopUpModal() {
  const { user, getAccessToken } = usePrivy();
  const [isOpen, setIsOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const handleOpen = () => {
      setErrorMsg(null);
      setIsOpen(true);
    };
    window.addEventListener("open-topup-modal", handleOpen);
    return () => window.removeEventListener("open-topup-modal", handleOpen);
  }, []);

  const handleClose = () => {
    if (isLoading) return;
    setIsOpen(false);
    setErrorMsg(null);
  };

  const handleTopUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!amount || Number(amount) < 100) {
      setErrorMsg("Minimum top-up amount is ₱100");
      return;
    }

    const userAddress = user?.wallet?.address;
    if (!userAddress) {
      setErrorMsg("No wallet address found for your account.");
      return;
    }

    setIsLoading(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        setErrorMsg("Authentication required. Please sign in again.");
        setIsLoading(false);
        return;
      }

      const response = await fetch("/api/checkout/paymongo", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          amount: Number(amount),
          userAddress,
        }),
      });

      const data = await response.json();
      if (response.ok && data.url) {
        window.location.href = data.url;
      } else {
        setErrorMsg(data.error || "Failed to create payment link.");
        setIsLoading(false);
      }
    } catch (error) {
      console.error(error);
      setErrorMsg("Something went wrong. Please try again.");
      setIsLoading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      dismissible={!isLoading}
      tone="gold"
      eyebrow="ESCROW TOP UP"
      title="Fund Embedded Wallet"
      footer={
        <>
          <Button variant="ghost-dark" onClick={handleClose} disabled={isLoading}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="topup-modal-form"
            variant="gold-dark"
            disabled={isLoading || !amount}
          >
            {isLoading ? "Processing Link..." : "Pay via PayMongo"}
            {!isLoading && <ArrowRightIcon className="w-4 h-4 stroke-2" />}
          </Button>
        </>
      }
    >
      <form id="topup-modal-form" onSubmit={handleTopUp} className="space-y-5">
        <div className="space-y-2.5">
          <label className="text-[11px] font-mono font-bold tracking-widest text-slate-400 uppercase block">
            Amount (PHP)
          </label>
          <div className="relative">
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-primary font-bold font-heading text-lg">
              ₱
            </span>
            <input
              type="number"
              min="100"
              step="1"
              required
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder="1000"
              className="w-full bg-surface-deep border border-slate-700 text-white text-lg font-bold font-mono pl-10 pr-4 py-3 rounded-md focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all placeholder:text-slate-600"
            />
          </div>
          <p className="text-[11px] font-mono text-slate-400 leading-relaxed">
            Funds convert 1:1 to PHPB tokens in your embedded wallet.
          </p>
        </div>

        <div className="bg-primary/10 border border-primary/30 rounded-md p-4 flex flex-col gap-2 font-mono text-xs">
          <div className="flex items-center justify-between uppercase tracking-wider text-slate-200">
            <span>Subtotal</span>
            <span className="font-bold tabular-nums">
              ₱ {amount ? Number(amount).toFixed(2) : "0.00"}
            </span>
          </div>
          <div className="flex items-center justify-between uppercase tracking-wider text-slate-400">
            <span>Platform Fee (2.5%)</span>
            <span className="font-bold tabular-nums">
              ₱ {amount ? (Number(amount) * 0.025).toFixed(2) : "0.00"}
            </span>
          </div>
          <div className="w-full h-px bg-primary/25 my-1" />
          <div className="flex items-center justify-between text-sm font-bold uppercase tracking-wider text-primary">
            <span>Total to Pay</span>
            <span className="tabular-nums">
              ₱ {amount ? (Number(amount) * 1.025).toFixed(2) : "0.00"}
            </span>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-md border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-xs font-mono text-red-400"
          >
            {errorMsg}
          </div>
        )}
      </form>
    </Modal>
  );
}
