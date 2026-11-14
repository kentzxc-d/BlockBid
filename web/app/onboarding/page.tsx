"use client";

import Image from "next/image";
import { usePrivy } from "@privy-io/react-auth";
import { useRouter } from "next/navigation";
import { useState, useEffect, useRef } from "react";
import {
  BuildingOfficeIcon,
  UserIcon,
  UsersIcon,
  CheckIcon,
  ComputerDesktopIcon,
  HeartIcon,
  WrenchScrewdriverIcon,
  PaperClipIcon,
  TruckIcon,
  XMarkIcon
} from "@heroicons/react/24/outline";
import { useProfile } from "@/contexts/ProfileContext";

export default function OnboardingPage() {
  const { user, ready, getAccessToken, logout } = usePrivy();
  const { refreshProfile } = useProfile();
  const router = useRouter();

  const [step, setStep] = useState(1);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      const activeEl = scrollRef.current.children[step - 1] as HTMLElement;
      if (activeEl) {
        activeEl.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "start" });
      }
    }
  }, [step]);
  const [supplyCategory, setSupplyCategory] = useState<string>("");
  const [entityType, setEntityType] = useState<string>("");
  const [nickname, setNickname] = useState<string>("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowTerms(false);
        setShowCancelConfirm(false);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, []);

  useEffect(() => {
    if (ready && !user) {
      router.push("/");
    }
  }, [user, ready, router]);

  const getPrivyId = () => user?.id || "";
  const getWalletOrEmail = () =>
    user?.wallet?.address ||
    user?.email?.address ||
    (user as any)?.google?.email ||
    (user as any)?.github?.username ||
    user?.id ||
    "";

  const handleSubmit = async () => {
    if (!supplyCategory || !entityType || !nickname || !user || !acceptedTerms) return;

    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const token = await getAccessToken();
      const response = await fetch("/api/user/profile", {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({
          id: getPrivyId(),
          role: "supplier",
          entity_type: entityType,
          nickname: nickname.trim(),
          wallet_address: getWalletOrEmail(),
        }),
      });

      if (response.ok) {
        await refreshProfile();
        router.push("/dashboard");
      } else {
        const error = await response.json().catch(() => ({}));
        console.error("Failed to save profile:", error);
        setErrorMessage(error?.error || "Failed to save profile. Please try again.");
        setIsSubmitting(false);
      }
    } catch (error: any) {
      console.error("Network error saving profile:", error);
      setErrorMessage(error?.message || "Network error occurred. Please check your connection.");
      setIsSubmitting(false);
    }
  };

  if (!ready || !user) {
    return (
      <div className="min-h-screen bg-secondary flex items-center justify-center">
        <div className="text-white font-mono text-sm tracking-widest animate-pulse">
          INITIALIZING_SECURE_SESSION...
        </div>
      </div>
    );
  }

  const STEPS = [
    { id: 1, label: "SUPPLY_CATEGORY" },
    { id: 2, label: "CLASSIFY_ENTITY" },
    { id: 3, label: "REGISTER_NAME" }
  ];

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-background">

      {/* Left Panel: The Ledger (Signature Element) */}
      <div className="w-full md:w-1/3 bg-secondary text-white p-8 md:p-12 flex flex-col justify-between border-b md:border-b-0 md:border-r border-border-inverse relative overflow-hidden shrink-0">
        <div className="absolute top-0 right-0 -mt-20 -mr-20 w-80 h-80 bg-primary/5 rounded-full blur-3xl mix-blend-screen pointer-events-none"></div>
        <div className="absolute bottom-0 left-0 w-full h-1/2 bg-gradient-to-t from-primary/10 to-transparent mix-blend-overlay pointer-events-none"></div>

        <div className="relative z-10">
          <h1 className="flex items-center gap-2.5 mb-2 group">
            <div 
              className="w-12 h-12 bg-primary transition-transform duration-500 group-hover:scale-105 drop-shadow-[0_0_15px_rgba(251,191,36,0.3)]"
              style={{
                maskImage: 'url(/logo-gold-transparent.png)',
                maskSize: 'contain',
                maskRepeat: 'no-repeat',
                maskPosition: 'center',
                WebkitMaskImage: 'url(/logo-gold-transparent.png)',
                WebkitMaskSize: 'contain',
                WebkitMaskRepeat: 'no-repeat',
                WebkitMaskPosition: 'center'
              }}
              aria-label="BlockBid Logo"
              role="img"
            ></div>
            <span className="text-[2.25rem] font-black text-white tracking-tight font-outfit leading-none mt-1">BLOCK<span className="text-primary">BID</span></span>
          </h1>
          <p className="text-text-inverse-muted font-medium text-sm max-w-xs hidden md:block">
            Acquisition, cryptographically sealed. Authenticate your identity to proceed.
          </p>
        </div>

        <div 
          ref={scrollRef}
          className="flex flex-row md:flex-col gap-6 md:gap-0 md:space-y-8 relative z-10 my-8 md:my-0 overflow-x-auto hide-scrollbar scroll-smooth snap-x snap-mandatory"
        >
          {STEPS.map((s) => (
            <div key={s.id} className={`flex flex-col shrink-0 snap-start transition-all duration-300 ${step === s.id ? "opacity-100" : "opacity-30"}`}>
              <span className="font-mono text-xs tracking-widest mb-1 text-primary">
                [ 0x0{s.id} ]
              </span>
              <span className={`font-heading text-xl md:text-2xl font-semibold tracking-tight ${step === s.id ? "text-white" : "text-text-inverse-muted"}`}>
                {s.label}
              </span>
            </div>
          ))}
        </div>

        <div className="relative z-10 flex flex-col gap-4">
          <div className="font-mono text-xs text-text-inverse-muted tracking-wider break-all">
            CONNECTION_ESTABLISHED<br />
            DID: {getPrivyId()}
          </div>
          <button 
            onClick={() => setShowCancelConfirm(true)}
            className="text-left font-mono text-xs text-red-400 hover:text-red-300 transition-colors uppercase tracking-widest mt-4 flex items-center gap-2 w-max"
          >
            [ Cancel & Sign Out ]
          </button>
        </div>
      </div>

      {/* Right Panel: The Form */}
      <div className="md:w-2/3 p-6 py-12 md:p-20 flex flex-col justify-center max-w-4xl mx-auto w-full relative">
        
        {/* STEP 1: SUPPLY CATEGORY */}
        {step === 1 && (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
            <h2 className="text-3xl md:text-4xl font-heading font-bold text-text-main mb-3 tracking-tight">Declare Supply Category</h2>
            <p className="text-text-muted mb-10 font-medium max-w-lg">Identify the primary category of goods or services your entity supplies to the network.</p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[
                { id: 'it_equipment', label: 'IT Equipment', icon: ComputerDesktopIcon },
                { id: 'medical', label: 'Medical Supplies', icon: HeartIcon },
                { id: 'construction', label: 'Construction', icon: WrenchScrewdriverIcon },
                { id: 'office', label: 'Office Supplies', icon: PaperClipIcon },
                { id: 'machinery', label: 'Heavy Machinery', icon: TruckIcon },
              ].map((type) => (
                <button
                  key={type.id}
                  onClick={() => setSupplyCategory(type.id)}
                  className={`p-5 border flex items-center gap-4 transition-all group rounded-none ${supplyCategory === type.id ? "border-primary bg-primary/5" : "border-border hover:border-text-main bg-surface"
                    }`}
                >
                  <type.icon className={`w-5 h-5 ${supplyCategory === type.id ? 'text-primary' : 'text-text-muted group-hover:text-text-main'}`} />
                  <span className="font-heading font-bold text-text-main">{type.label}</span>
                </button>
              ))}
            </div>

            <div className="mt-12 flex flex-col items-end gap-3 border-t border-border pt-8">
              {!supplyCategory && (
                <p className="font-mono text-[11px] text-text-muted tracking-wider uppercase animate-pulse">← Select a category to proceed</p>
              )}
              <button
                disabled={!supplyCategory}
                onClick={() => setStep(2)}
                className={`btn w-full md:w-auto rounded-none px-8 py-4 font-heading font-bold tracking-wide uppercase border ${
                  supplyCategory
                    ? "btn-primary border-primary shadow-none hover:-translate-y-0.5"
                    : "bg-border text-text-muted border-border cursor-not-allowed opacity-60"
                }`}
              >
                Acknowledge & Proceed
              </button>
            </div>
          </div>
        )}

        {/* STEP 2: ENTITY TYPE */}
        {step === 2 && (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
            <h2 className="text-3xl md:text-4xl font-heading font-bold text-text-main mb-3 tracking-tight">Specify Entity Classification</h2>
            <p className="text-text-muted mb-10 font-medium max-w-lg">Identify your legal structure for compliance and auditing purposes.</p>

            <div className="grid grid-cols-1 gap-4 max-w-lg">
              {[
                { id: 'company', label: 'Private Company / Corporation', icon: BuildingOfficeIcon },
                { id: 'individual', label: 'Individual / Freelancer', icon: UserIcon },
                { id: 'ngo', label: 'NGO / Cooperative', icon: UsersIcon },
              ].map((type) => (
                <button
                  key={type.id}
                  onClick={() => setEntityType(type.id)}
                  className={`p-5 border flex items-center gap-4 transition-all group rounded-none ${entityType === type.id ? "border-primary bg-primary/5" : "border-border hover:border-text-main bg-surface"
                    }`}
                >
                  <type.icon className={`w-5 h-5 ${entityType === type.id ? 'text-primary' : 'text-text-muted group-hover:text-text-main'}`} />
                  <span className="font-heading font-bold text-text-main">{type.label}</span>
                </button>
              ))}
            </div>

            <div className="mt-12 flex flex-col gap-3 border-t border-border pt-8">
              {!entityType && (
                <p className="font-mono text-[11px] text-text-muted tracking-wider uppercase animate-pulse text-right">← Select an entity type to proceed</p>
              )}
              <div className="flex flex-col-reverse md:flex-row gap-6 md:gap-0 justify-between items-center">
                <button
                  onClick={() => setStep(1)}
                  className="font-mono text-sm tracking-wider text-text-muted hover:text-text-main transition-colors uppercase border-b border-transparent hover:border-text-main pb-0.5 w-full md:w-auto text-center"
                >
                  ← Return to Previous
                </button>
                <button
                  disabled={!entityType}
                  onClick={() => setStep(3)}
                  className={`btn w-full md:w-auto rounded-none px-8 py-4 font-heading font-bold tracking-wide uppercase border ${
                    entityType
                      ? "btn-primary border-primary shadow-none hover:-translate-y-0.5"
                      : "bg-border text-text-muted border-border cursor-not-allowed opacity-60"
                  }`}
                >
                  Acknowledge & Proceed
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 3: NICKNAME & TERMS */}
        {step === 3 && (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
            <h2 className="text-3xl md:text-4xl font-heading font-bold text-text-main mb-3 tracking-tight">Register Display Name</h2>
            <p className="text-text-muted mb-10 font-medium max-w-lg">This identifier will be visible on the public registry alongside your cryptographic signature.</p>

            <div className="max-w-md">
              <label className="block font-mono text-xs text-text-muted mb-2 tracking-widest uppercase">
                [ Public Identifier ]
              </label>
              <input
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="e.g. Acme Corp or Juan Dela Cruz"
                className="w-full px-5 py-4 bg-surface border border-border focus:outline-none focus:border-primary transition-colors font-heading text-lg font-medium text-text-main rounded-none mb-8"
                autoFocus
              />

              {/* TERMS CHECKBOX */}
              <label className="flex items-start gap-4 cursor-pointer group">
                <div className="relative flex items-center justify-center mt-1">
                  <input
                    type="checkbox"
                    className="appearance-none w-5 h-5 border-2 border-border group-hover:border-primary checked:bg-primary checked:border-primary transition-all cursor-pointer rounded-none"
                    checked={acceptedTerms}
                    onChange={(e) => setAcceptedTerms(e.target.checked)}
                  />
                  {acceptedTerms && <CheckIcon className="absolute w-3.5 h-3.5 text-white pointer-events-none stroke-[3]" />}
                </div>
                <div className="flex-1">
                  <p className="font-mono text-[11px] text-text-muted uppercase tracking-widest leading-relaxed">
                    I HAVE READ AND ACCEPT THE{" "}
                    <button 
                      type="button" 
                      onClick={(e) => { e.preventDefault(); setShowTerms(true); }}
                      className="text-primary hover:text-primary-light underline underline-offset-4 decoration-primary/50"
                    >
                      CRYPTOGRAPHIC TERMS OF AGREEMENT
                    </button>
                    .
                  </p>
                </div>
              </label>
            </div>

            <div className="mt-12 flex flex-col gap-3 border-t border-border pt-8">
              {errorMessage && (
                <div className="p-4 bg-red-500/10 border border-red-500/40 text-red-400 font-mono text-xs flex items-center justify-between animate-in fade-in duration-200">
                  <span className="break-all">{errorMessage}</span>
                  <button 
                    type="button" 
                    onClick={() => setErrorMessage(null)} 
                    className="text-red-400 hover:text-white font-bold ml-3 text-sm"
                    aria-label="Dismiss error"
                  >
                    ✕
                  </button>
                </div>
              )}
              {(!nickname || !acceptedTerms) && (
                <p className="font-mono text-[11px] text-text-muted tracking-wider uppercase animate-pulse text-right">
                  {!nickname ? "← Enter a display name" : "← Accept the terms to proceed"}
                </p>
              )}
              <div className="flex flex-col-reverse md:flex-row gap-6 md:gap-0 justify-between items-center">
                <button
                  onClick={() => setStep(2)}
                  className="font-mono text-sm tracking-wider text-text-muted hover:text-text-main transition-colors uppercase border-b border-transparent hover:border-text-main pb-0.5 w-full md:w-auto text-center"
                >
                  ← Return to Previous
                </button>
                <button
                  disabled={!nickname || !acceptedTerms || isSubmitting}
                  onClick={handleSubmit}
                  className={`btn w-full md:w-auto rounded-none px-8 py-4 font-heading font-bold tracking-wide uppercase flex items-center justify-center gap-3 border ${
                    nickname && acceptedTerms && !isSubmitting
                      ? "btn-primary border-primary shadow-none hover:-translate-y-0.5"
                      : "bg-border text-text-muted border-border cursor-not-allowed opacity-60"
                  }`}
                >
                  {isSubmitting ? "Committing..." : "Finalize Registration"}
                </button>
              </div>
            </div>
          </div>
        )}

      </div>

      {/* CANCEL CONFIRMATION MODAL */}
      {showCancelConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-secondary rounded-none w-full max-w-sm border border-red-500/30 shadow-[6px_6px_0_0_rgba(239,68,68,0.15)] overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="p-6 border-b border-red-500/20 bg-secondary">
              <h3 className="font-heading font-bold text-lg text-red-400 uppercase tracking-tight">ABORT_REGISTRATION</h3>
            </div>
            
            <div className="p-6 bg-secondary">
              <p className="font-mono text-xs text-white leading-relaxed">
                This will terminate your current session and sign you out. You will need to authenticate again to restart the onboarding process.
              </p>
              <p className="font-mono text-[10px] text-text-inverse-muted mt-3 tracking-wider">
                NO DATA WILL BE SAVED.
              </p>
            </div>

            <div className="p-4 bg-secondary border-t border-red-500/20 flex justify-end gap-3">
              <button 
                onClick={() => setShowCancelConfirm(false)} 
                className="px-5 py-2.5 border border-border text-text-inverse-muted rounded-none font-mono text-xs font-bold tracking-widest uppercase hover:text-white hover:border-white transition-all"
              >
                RESUME
              </button>
              <button 
                onClick={() => logout()} 
                className="px-5 py-2.5 bg-red-500 text-white rounded-none font-mono text-xs font-bold tracking-widest uppercase hover:bg-red-400 transition-all hover:-translate-y-0.5 shadow-[4px_4px_0_0_rgba(239,68,68,0.2)]"
              >
                SIGN OUT
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TERMS MODAL */}
      {showTerms && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-secondary rounded-none w-full max-w-xl border border-primary/30 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="p-6 border-b border-primary/20 bg-secondary flex justify-between items-center">
              <h3 className="font-heading font-bold text-lg text-primary uppercase tracking-tight">BLOCKBID TERMS OF PARTICIPATION</h3>
              <button 
                onClick={() => setShowTerms(false)} 
                className="text-text-inverse-muted hover:text-white transition-colors"
              >
                <XMarkIcon className="w-6 h-6" />
              </button>
            </div>
            
            <div className="p-8 bg-secondary space-y-6 max-h-[60vh] overflow-y-auto font-mono text-xs text-white leading-relaxed [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
              <p className="text-text-inverse-muted italic">By interacting with this cryptographic ledger, you agree to the following conditions:</p>
              
              <div>
                <h4 className="font-bold text-primary mb-2 uppercase tracking-widest">1. ON-CHAIN LIABILITY</h4>
                <p>All submitted bids are immutable and cryptographically bound to your wallet address. Falsification of documents or market prices will result in permanent blacklisting from the network.</p>
              </div>

              <div>
                <h4 className="font-bold text-primary mb-2 uppercase tracking-widest">2. BID BOND FORFEITURE</h4>
                <p>Submitting a formal proposal requires a 1% Bid Bond locked in escrow via smart contract. If you are awarded the contract but fail to deliver or withdraw your bid, this bond is <span className="text-red-400 font-bold">permanently forfeited</span> as a penalty.</p>
              </div>

              <div>
                <h4 className="font-bold text-primary mb-2 uppercase tracking-widest">3. DISPUTE RESOLUTION</h4>
                <p>The Procuring Agency retains the final authority to evaluate and award contracts based on the AI-assisted Evaluation Matrix. BlockBid is not liable for awarding outcomes.</p>
              </div>
              
              <p className="text-text-inverse-muted italic pt-4 border-t border-primary/20">I acknowledge that blockchain transactions are final and cannot be reversed.</p>
            </div>

            <div className="p-4 bg-secondary border-t border-primary/20 flex justify-end">
              <button 
                onClick={() => { setAcceptedTerms(true); setShowTerms(false); }} 
                className="px-6 py-2.5 bg-primary text-secondary rounded-none font-mono text-xs font-bold tracking-widest uppercase hover:bg-primary-light transition-all hover:-translate-y-0.5 shadow-[4px_4px_0_0_rgba(234,179,8,0.2)]"
              >
                ACKNOWLEDGE
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

