"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeftIcon, CheckCircleIcon, ShieldCheckIcon } from "@heroicons/react/24/outline";
import {
    CvcCardIcon,
    GcashLogo,
    MastercardBadge,
    PesoSign,
    VisaBadge,
} from "@/components/payments/PaymentBrandIcons";
import {
    computeTopUpBreakdown,
    isCardDetailsComplete,
    sanitizeReturnTo,
    TOPUP_MAX_AMOUNT,
    TOPUP_MIN_AMOUNT,
} from "@/lib/topup-params";

export type TopUpMethod = "card" | "gcash";

interface EscrowTopUpCheckoutProps {
    initialAmount?: number | null;
    returnTo?: string;
    walletAddress?: string;
    previewMode?: boolean;
    initialStatus?: string | null;
    intentId?: string | null;
    getAccessToken?: () => Promise<string | null>;
    externalCardPreset?: { number: string; expiry: string; cvc: string } | null;
}

const PRESET_AMOUNTS = [1000, 5000, 10000];

function formatNumber(n: number): string {
    return n.toLocaleString("en-PH", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
}

function shortenWallet(addr?: string): string {
    if (!addr || addr.length < 10) return "Not connected";
    return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

export default function EscrowTopUpCheckout({
    initialAmount,
    returnTo = "/dashboard",
    walletAddress,
    previewMode = false,
    initialStatus = null,
    intentId = null,
    getAccessToken,
    externalCardPreset = null,
}: EscrowTopUpCheckoutProps) {
    const safeReturnTo = sanitizeReturnTo(returnTo);
    const backLabel = safeReturnTo.includes("/bid")
        ? "BACK_TO_SOLICITATION"
        : "BACK_TO_OVERVIEW";

    const [amountInput, setAmountInput] = useState<string>(
        initialAmount ? String(initialAmount) : "1000",
    );
    const [method, setMethod] = useState<TopUpMethod>("card");

    // Card details
    const [cardNumber, setCardNumber] = useState("");
    const [expiry, setExpiry] = useState("");
    const [cvc, setCvc] = useState("");
    const [savePaymentDetails, setSavePaymentDetails] = useState(false);

    // Progressive Billing Address (shown only for Card after card details are complete)
    const [fullName, setFullName] = useState("");
    const [country, setCountry] = useState("Philippines");
    const [addressLine1, setAddressLine1] = useState("");
    const [city, setCity] = useState("");
    const [postalCode, setPostalCode] = useState("");

    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isVerifyingReturn, setIsVerifyingReturn] = useState(
        !previewMode && initialStatus === "return" && Boolean(intentId),
    );
    const [errorMsg, setErrorMsg] = useState<string | null>(
        initialStatus === "failed"
            ? "Payment was not completed or was cancelled. Please try again."
            : null,
    );
    const [successMsg, setSuccessMsg] = useState<string | null>(null);

    useEffect(() => {
        if (previewMode || initialStatus !== "return" || !intentId || !getAccessToken) {
            return;
        }

        let cancelled = false;
        setIsVerifyingReturn(true);

        (async () => {
            try {
                const token = await getAccessToken();
                if (!token || cancelled) return;
                const res = await fetch(
                    `/api/checkout/paymongo?intent=${encodeURIComponent(intentId)}`,
                    {
                        headers: { Authorization: `Bearer ${token}` },
                    },
                );
                const data = await res.json();
                if (cancelled) return;

                if (res.ok && data.status === "succeeded") {
                    setSuccessMsg(
                        "Payment confirmed! Your PHPB escrow tokens are being minted to your wallet.",
                    );
                    setErrorMsg(null);
                } else if (res.ok && data.status === "processing") {
                    setSuccessMsg(
                        "Payment is being verified by PayMongo. Your PHPB balance will update shortly.",
                    );
                    setErrorMsg(null);
                } else {
                    setErrorMsg(
                        "Payment was not completed or was cancelled. You can retry with the pre-filled amount below.",
                    );
                    setSuccessMsg(null);
                }
            } catch {
                if (!cancelled) {
                    setErrorMsg(
                        "Could not verify payment status. Please check your wallet balance before retrying.",
                    );
                }
            } finally {
                if (!cancelled) setIsVerifyingReturn(false);
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [previewMode, initialStatus, intentId, getAccessToken]);

    useEffect(() => {
        if (initialAmount && Number.isFinite(initialAmount)) {
            setAmountInput(String(initialAmount));
        }
    }, [initialAmount]);

    useEffect(() => {
        if (externalCardPreset) {
            setMethod("card");
            setCardNumber(externalCardPreset.number);
            setExpiry(externalCardPreset.expiry);
            setCvc(externalCardPreset.cvc);
            if (externalCardPreset.number) {
                setFullName((prev) => prev || "Juan Dela Cruz");
                setAddressLine1((prev) => prev || "123 Ayala Ave, Makati");
                setCity((prev) => prev || "Metro Manila");
                setPostalCode((prev) => prev || "1226");
            }
            setErrorMsg(null);
        }
    }, [externalCardPreset]);

    const numericAmount = Number(amountInput) || 0;
    const breakdown = computeTopUpBreakdown(numericAmount);
    const cardReady = isCardDetailsComplete(cardNumber, expiry, cvc);

    const billingAddressFields = (
        <div className="pt-4 mt-2 border-t border-slate-200 space-y-3 animate-in fade-in slide-in-from-top-1 duration-200">
            <div className="text-sm font-semibold text-text-main">
                Billing address
            </div>

            <input
                id="billing-name"
                type="text"
                autoComplete="cc-name"
                required={method === "card"}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Full name"
                className="w-full rounded-xl border border-border bg-surface px-3.5 py-3 text-sm text-text-main outline-none focus:border-secondary focus:ring-2 focus:ring-secondary/15 transition-all placeholder:text-slate-400"
            />

            <input
                id="billing-country"
                type="text"
                autoComplete="country-name"
                required={method === "card"}
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="Country or region"
                className="w-full rounded-xl border border-border bg-surface px-3.5 py-3 text-sm text-text-main outline-none focus:border-secondary focus:ring-2 focus:ring-secondary/15 transition-all placeholder:text-slate-400"
            />

            <input
                id="billing-address"
                type="text"
                autoComplete="street-address"
                required={method === "card"}
                value={addressLine1}
                onChange={(e) => setAddressLine1(e.target.value)}
                placeholder="Address line 1"
                className="w-full rounded-xl border border-border bg-surface px-3.5 py-3 text-sm text-text-main outline-none focus:border-secondary focus:ring-2 focus:ring-secondary/15 transition-all placeholder:text-slate-400"
            />

            <div className="grid grid-cols-2 gap-3">
                <input
                    id="billing-city"
                    type="text"
                    autoComplete="address-level2"
                    required={method === "card"}
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="City"
                    className="w-full rounded-xl border border-border bg-surface px-3.5 py-3 text-sm text-text-main outline-none focus:border-secondary focus:ring-2 focus:ring-secondary/15 transition-all placeholder:text-slate-400"
                />
                <input
                    id="billing-postal"
                    type="text"
                    autoComplete="postal-code"
                    required={method === "card"}
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    placeholder="Postal code"
                    className="w-full rounded-xl border border-border bg-surface px-3.5 py-3 text-sm font-mono text-text-main outline-none focus:border-secondary focus:ring-2 focus:ring-secondary/15 transition-all placeholder:font-sans placeholder:text-slate-400"
                />
            </div>
        </div>
    );

    const handleCardNumberChange = (raw: string) => {
        const digits = raw.replace(/\D/g, "").slice(0, 16);
        setCardNumber(digits.replace(/(.{4})/g, "$1 ").trim());
        if (errorMsg) setErrorMsg(null);
    };

    const handleExpiryChange = (raw: string) => {
        const digits = raw.replace(/\D/g, "").slice(0, 4);
        setExpiry(digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits);
        if (errorMsg) setErrorMsg(null);
    };

    const handleCvcChange = (raw: string) => {
        setCvc(raw.replace(/\D/g, "").slice(0, 4));
        if (errorMsg) setErrorMsg(null);
    };

    const tokenizeCardWithPaymongo = async (): Promise<string> => {
        const publicKey = process.env.NEXT_PUBLIC_PAYMONGO_PUBLIC_KEY;
        if (!publicKey) {
            throw new Error(
                "Card payments are not configured yet (missing PayMongo public key). Please use GCash or try again later.",
            );
        }

        const digits = cardNumber.replace(/\D/g, "");
        const [expMonthStr, expYearStr] = expiry.split("/");
        const expMonth = Number(expMonthStr);
        const expYear = Number(`20${expYearStr}`);

        const auth = btoa(`${publicKey}:`);
        const res = await fetch("https://api.paymongo.com/v1/payment_methods", {
            method: "POST",
            headers: {
                Accept: "application/json",
                "Content-Type": "application/json",
                Authorization: `Basic ${auth}`,
            },
            body: JSON.stringify({
                data: {
                    attributes: {
                        type: "card",
                        details: {
                            card_number: digits,
                            exp_month: expMonth,
                            exp_year: expYear,
                            cvc: cvc.replace(/\D/g, ""),
                        },
                        billing: {
                            name: fullName.trim(),
                            address: {
                                line1: addressLine1.trim(),
                                city: city.trim(),
                                postal_code: postalCode.trim(),
                                country: country.trim().toLowerCase() === "philippines" ? "PH" : country.trim().slice(0, 2).toUpperCase(),
                            },
                        },
                    },
                },
            }),
        });

        const data = await res.json();
        if (!res.ok || !data?.data?.id) {
            const apiErr = data?.errors?.[0]?.detail || "Unable to verify card details. Please check your card and try again.";
            throw new Error(apiErr);
        }
        return String(data.data.id);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setErrorMsg(null);
        setSuccessMsg(null);

        if (!Number.isFinite(numericAmount) || numericAmount < TOPUP_MIN_AMOUNT) {
            setErrorMsg(`Minimum top-up amount is ₱${TOPUP_MIN_AMOUNT}.`);
            return;
        }
        if (numericAmount > TOPUP_MAX_AMOUNT) {
            setErrorMsg(`Maximum top-up amount is ₱${TOPUP_MAX_AMOUNT.toLocaleString("en-PH")}.`);
            return;
        }

        if (method === "card") {
            if (!cardReady) {
                setErrorMsg("Please complete your card number, expiration date, and security code.");
                return;
            }
            if (!fullName.trim() || !addressLine1.trim() || !city.trim() || !postalCode.trim()) {
                setErrorMsg("Please complete your billing address before confirming payment.");
                return;
            }
        }

        if (previewMode) {
            setSuccessMsg(
                method === "gcash"
                    ? `Preview mode: Would redirect to GCash to authorize ₱${formatNumber(breakdown.totalDue)} (${formatNumber(breakdown.subtotal)} PHPB).`
                    : `Preview mode: Card would be tokenized client-side with PayMongo for ₱${formatNumber(breakdown.totalDue)} (${formatNumber(breakdown.subtotal)} PHPB).`,
            );
            return;
        }

        if (!walletAddress) {
            setErrorMsg("No wallet address found for your account.");
            return;
        }

        setIsSubmitting(true);
        try {
            const token = getAccessToken ? await getAccessToken() : null;
            if (!token) {
                setErrorMsg("Authentication required. Please sign in again.");
                return;
            }

            let paymentMethodId: string | undefined;
            if (method === "card") {
                paymentMethodId = await tokenizeCardWithPaymongo();
            }

            const response = await fetch("/api/checkout/paymongo", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                    amount: numericAmount,
                    userAddress: walletAddress,
                    method,
                    ...(paymentMethodId ? { paymentMethodId } : {}),
                    returnTo: safeReturnTo,
                }),
            });

            const data = await response.json();
            if (!response.ok) {
                setErrorMsg(data.error || "Payment initialization failed. Please try again.");
                return;
            }

            if (data.url) {
                window.location.href = data.url;
                return;
            }

            if (data.status === "succeeded") {
                setSuccessMsg(
                    `Payment confirmed! ${formatNumber(breakdown.subtotal)} PHPB is being minted to your wallet.`,
                );
                return;
            }

            setErrorMsg("Unexpected response from payment gateway. Please try again.");
        } catch (err) {
            setErrorMsg(
                err instanceof Error ? err.message : "Something went wrong. Please try again.",
            );
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div className="min-h-screen bg-background text-text-main">
            <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
                {/* Native BlockBid Back Link (no circular bubble) */}
                <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
                    <Link
                        href={safeReturnTo}
                        className="inline-flex items-center gap-2 text-xs font-mono font-bold tracking-widest uppercase text-text-muted hover:text-text-main transition-colors"
                    >
                        <ArrowLeftIcon className="w-4 h-4 stroke-2" />
                        {backLabel}
                    </Link>

                    <span className="text-xs font-mono text-text-muted">
                        WALLET · {shortenWallet(walletAddress)}
                    </span>
                </div>

                <h1 className="text-2xl sm:text-3xl font-heading font-bold tracking-tight text-text-main mb-8">
                    Escrow Top-Up
                </h1>

                <form
                    onSubmit={handleSubmit}
                    className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
                >
                    {/* LEFT COLUMN: Payment Details + Vertical Progressive Billing Address */}
                    <div className="lg:col-span-7 space-y-6">
                        {/* Top-Up Amount */}
                        <section className="space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <label
                                    htmlFor="topup-amount"
                                    className="text-sm font-semibold text-text-main"
                                >
                                    Amount (PHP)
                                </label>
                                <div className="flex items-center gap-1.5">
                                    {PRESET_AMOUNTS.map((preset) => {
                                        const active = numericAmount === preset;
                                        return (
                                            <button
                                                key={preset}
                                                type="button"
                                                onClick={() => {
                                                    setAmountInput(String(preset));
                                                    if (errorMsg) setErrorMsg(null);
                                                }}
                                                className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${active
                                                    ? "bg-secondary text-white border-secondary"
                                                    : "bg-surface text-text-muted border-border hover:border-secondary hover:text-text-main"
                                                    }`}
                                            >
                                                <PesoSign />
                                                {preset >= 1000 ? `${preset / 1000}k` : preset}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            <div className="flex items-center rounded-xl border border-border bg-surface px-4 py-3 focus-within:border-secondary focus-within:ring-2 focus-within:ring-secondary/15 transition-all">
                                <PesoSign className="w-4 h-5 shrink-0 mr-2 text-text-main" />
                                <input
                                    id="topup-amount"
                                    type="number"
                                    min={TOPUP_MIN_AMOUNT}
                                    max={TOPUP_MAX_AMOUNT}
                                    step="1"
                                    required
                                    value={amountInput}
                                    onChange={(e) => {
                                        setAmountInput(e.target.value);
                                        if (errorMsg) setErrorMsg(null);
                                        if (successMsg) setSuccessMsg(null);
                                    }}
                                    placeholder="1000"
                                    className="w-full bg-transparent text-lg font-heading font-bold text-text-main outline-none tabular-nums"
                                />
                                <span className="text-xs font-mono font-semibold text-text-muted pl-3">
                                    PHPB
                                </span>
                            </div>
                            <p className="text-xs text-text-muted">
                                Funds convert 1:1 to PHPB tokens in your embedded wallet (min.{" "}
                                <PesoSign />
                                100).
                            </p>
                        </section>

                        {/* Pay With Method Selector */}
                        <section className="space-y-3">
                            <div className="text-sm font-semibold text-text-main">Pay with</div>
                            <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Payment method">
                                <button
                                    type="button"
                                    role="radio"
                                    aria-checked={method === "card"}
                                    onClick={() => {
                                        setMethod("card");
                                        setErrorMsg(null);
                                    }}
                                    className={`rounded-xl px-4 py-3.5 text-left border transition-all flex flex-col gap-2 bg-surface ${method === "card"
                                        ? "border-secondary ring-1 ring-secondary text-text-main shadow-sm"
                                        : "border-border text-text-muted hover:border-slate-400 hover:text-text-main"
                                        }`}
                                >
                                    <svg
                                        className="w-5 h-5"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth="1.8"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        aria-hidden="true"
                                    >
                                        <rect x="2" y="5" width="20" height="14" rx="2.5" />
                                        <line x1="2" y1="10" x2="22" y2="10" />
                                    </svg>
                                    <span className="text-sm font-semibold">Card</span>
                                </button>

                                <button
                                    type="button"
                                    role="radio"
                                    aria-checked={method === "gcash"}
                                    onClick={() => {
                                        setMethod("gcash");
                                        setErrorMsg(null);
                                    }}
                                    className={`rounded-xl px-4 py-3.5 text-left border transition-all flex flex-col gap-2 bg-surface ${method === "gcash"
                                        ? "border-secondary ring-1 ring-secondary text-text-main shadow-sm"
                                        : "border-border text-text-muted hover:border-slate-400 hover:text-text-main"
                                        }`}
                                >
                                    <GcashLogo className="w-6 h-5" />
                                    <span className="text-sm font-semibold">GCash</span>
                                </button>
                            </div>
                        </section>

                        {/* Method-Specific Form */}
                        {method === "card" ? (
                            <section className="space-y-3">
                                <div className="relative flex items-center rounded-xl border border-border bg-surface px-3.5 py-3 focus-within:border-secondary focus-within:ring-2 focus-within:ring-secondary/15 transition-all">
                                    <input
                                        id="card-number"
                                        type="text"
                                        inputMode="numeric"
                                        autoComplete="cc-number"
                                        maxLength={19}
                                        value={cardNumber}
                                        onChange={(e) => handleCardNumberChange(e.target.value)}
                                        placeholder="Card number"
                                        className="w-full bg-transparent text-sm font-mono text-text-main outline-none pr-20 placeholder:font-sans placeholder:text-slate-400"
                                    />
                                    <div className="absolute right-3 flex items-center gap-1.5 pointer-events-none">
                                        <MastercardBadge className="h-5 w-7" />
                                        <VisaBadge className="h-5 w-8" />
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                    <input
                                        id="card-expiry"
                                        type="text"
                                        inputMode="numeric"
                                        autoComplete="cc-exp"
                                        maxLength={5}
                                        value={expiry}
                                        onChange={(e) => handleExpiryChange(e.target.value)}
                                        placeholder="Expiration date (MM/YY)"
                                        className="rounded-xl border border-border bg-surface px-3.5 py-3 text-sm font-mono text-text-main outline-none focus:border-secondary focus:ring-2 focus:ring-secondary/15 transition-all placeholder:font-sans placeholder:text-slate-400"
                                    />
                                    <div className="relative flex items-center rounded-xl border border-border bg-surface px-3.5 py-3 focus-within:border-secondary focus-within:ring-2 focus-within:ring-secondary/15 transition-all">
                                        <input
                                            id="card-cvc"
                                            type="text"
                                            inputMode="numeric"
                                            autoComplete="cc-csc"
                                            maxLength={4}
                                            value={cvc}
                                            onChange={(e) => handleCvcChange(e.target.value)}
                                            placeholder="Security code"
                                            className="w-full bg-transparent text-sm font-mono text-text-main outline-none pr-7 placeholder:font-sans placeholder:text-slate-400"
                                        />
                                        <CvcCardIcon className="w-5 h-5 text-slate-400 shrink-0" />
                                    </div>
                                </div>

                                {/* Save payment details checkbox */}
                                <label className="flex items-center gap-2.5 pt-1 cursor-pointer select-none">
                                    <input
                                        type="checkbox"
                                        checked={savePaymentDetails}
                                        onChange={(e) => setSavePaymentDetails(e.target.checked)}
                                        className="w-4 h-4 rounded border-border accent-secondary cursor-pointer"
                                    />
                                    <span className="text-xs font-medium text-text-main">
                                        Save payment details to BlockBid for future purchases.
                                    </span>
                                </label>

                                {/* Vertically Stacked Progressive Billing Address */}
                                {cardReady && billingAddressFields}
                            </section>
                        ) : (
                            <section className="space-y-4 animate-in fade-in duration-150">
                                <div className="rounded-xl border border-border bg-surface p-5 flex items-center gap-4">
                                    <svg
                                        className="w-7 h-7 text-text-muted shrink-0"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth="1.75"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        aria-hidden="true"
                                    >
                                        <rect x="3" y="4" width="14" height="14" rx="2" />
                                        <line x1="3" y1="8" x2="17" y2="8" />
                                        <path d="M13 13h8m0 0-3-3m3 3-3 3" />
                                    </svg>
                                    <p className="text-sm text-text-muted leading-relaxed">
                                        After submission, you&apos;ll be guided through completing next steps
                                        with <span className="font-semibold text-text-main">GCash</span>.
                                    </p>
                                </div>

                                {billingAddressFields}
                            </section>
                        )}
                    </div>

                    {/* RIGHT COLUMN: Sticky Restrained BlockBid Escrow Summary Card */}
                    <aside className="lg:col-span-5 lg:sticky lg:top-8 rounded-2xl border border-slate-200 bg-surface p-6 shadow-sm space-y-6">
                        <div className="space-y-3.5">
                            <h2 className="font-heading text-xl font-bold text-text-main tracking-tight">
                                BlockBid Escrow
                            </h2>
                            <ul className="space-y-2.5 text-sm text-text-muted">
                                <li className="flex items-center gap-2.5">
                                    <CheckCircleIcon className="w-4 h-4 text-text-main shrink-0 stroke-2" />
                                    <span>1:1 pegged to Philippine Peso (PHPB)</span>
                                </li>
                                <li className="flex items-center gap-2.5">
                                    <ShieldCheckIcon className="w-4 h-4 text-text-main shrink-0 stroke-2" />
                                    <span>Smart contract bid-bond escrow protection</span>
                                </li>
                                <li className="flex items-center gap-2.5">
                                    <CheckCircleIcon className="w-4 h-4 text-text-main shrink-0 stroke-2" />
                                    <span>Auto-minted upon PayMongo confirmation</span>
                                </li>
                            </ul>
                        </div>

                        {/* Clean Neutral Breakdown — NO yellow highlight box, ONLY Total due larger & bold */}
                        <div className="pt-5 border-t border-slate-200 space-y-2.5">
                            <div className="flex items-center justify-between text-sm text-text-muted">
                                <span>Subtotal</span>
                                <span className="tabular-nums font-medium">
                                    <PesoSign />
                                    {formatNumber(breakdown.subtotal)}
                                </span>
                            </div>
                            <div className="flex items-center justify-between text-sm text-text-muted">
                                <span>Processing fee (2.5%)</span>
                                <span className="tabular-nums font-medium">
                                    <PesoSign />
                                    {formatNumber(breakdown.processingFee)}
                                </span>
                            </div>

                            <div className="flex items-baseline justify-between pt-3">
                                <span className="font-heading text-base font-bold text-text-main">
                                    Total due
                                </span>
                                <span className="font-heading text-2xl font-bold tabular-nums tracking-tight text-text-main">
                                    <PesoSign />
                                    {formatNumber(breakdown.totalDue)}
                                </span>
                            </div>
                        </div>

                        {isVerifyingReturn && (
                            <div
                                role="status"
                                className="rounded-lg border border-slate-200 bg-background px-3.5 py-2.5 text-xs font-medium text-text-muted"
                            >
                                Verifying payment status with PayMongo...
                            </div>
                        )}

                        {errorMsg && (
                            <div
                                role="alert"
                                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
                            >
                                {errorMsg}
                            </div>
                        )}

                        {successMsg && (
                            <div
                                role="status"
                                className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs font-medium text-emerald-800 space-y-2"
                            >
                                <p>{successMsg}</p>
                                {safeReturnTo !== "/dashboard" && (
                                    <Link
                                        href={safeReturnTo}
                                        className="inline-flex items-center gap-1.5 font-semibold underline text-emerald-900"
                                    >
                                        Return to solicitation →
                                    </Link>
                                )}
                            </div>
                        )}

                        <div className="space-y-3">
                            <button
                                type="submit"
                                disabled={isSubmitting || numericAmount < TOPUP_MIN_AMOUNT}
                                className="w-full py-3.5 px-5 rounded-full bg-secondary text-white text-sm font-semibold tracking-wide hover:bg-secondary-hover disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm"
                            >
                                {isSubmitting ? (
                                    "Processing..."
                                ) : method === "gcash" ? (
                                    <>
                                        Continue with GCash · <PesoSign />
                                        {formatNumber(breakdown.totalDue)}
                                    </>
                                ) : (
                                    <>
                                        Confirm &amp; Pay <PesoSign />
                                        {formatNumber(breakdown.totalDue)}
                                    </>
                                )}
                            </button>

                            <p className="text-xs text-slate-500 leading-relaxed">
                                Secured by PayMongo. Card numbers are tokenized directly in your
                                browser and never stored on BlockBid servers.
                            </p>
                        </div>
                    </aside>
                </form>
            </div>
        </div>
    );
}
