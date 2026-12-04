"use client";

import { useState, useEffect, use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePrivy, useWallets } from "@privy-io/react-auth";
import { createWalletClient, custom, keccak256, toHex, parseEther, publicActions, createPublicClient, http, formatEther } from "viem";
import { activeChain } from "@/utils/network";
import BlockBidArtifact from "@/lib/BlockBid.json";
import BlockBidTokenArtifact from "@/lib/BlockBidToken.json";
import {
  ArrowLeftIcon,
  CheckBadgeIcon,
  DocumentTextIcon,
  ExclamationTriangleIcon
} from "@heroicons/react/24/outline";
import { useProfile } from "@/contexts/ProfileContext";
import InsufficientFundsModal from "@/components/InsufficientFundsModal";
import { computeBidBondShortfall } from "@/lib/topup-params";

type FieldData = {
  id: string; // matches project_criteria.id
  label: string;
  value: string;
};

export default function SubmitBidPage(props: { params: Promise<{ id: string }> }) {
  const params = use(props.params);
  const router = useRouter();
  const { user, getAccessToken } = usePrivy();
  const { wallets } = useWallets();
  const { refreshProfile, profile, loadingProfile } = useProfile();

  const [project, setProject] = useState<any>(null);
  const [fields, setFields] = useState<FieldData[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [error, setError] = useState("");
  const [txHash, setTxHash] = useState<string | null>(null);
  const [enhancingFieldId, setEnhancingFieldId] = useState<string | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [showInsufficientModal, setShowInsufficientModal] = useState(false);
  const [onChainBalance, setOnChainBalance] = useState<number>(0);
  const [isRequestingGas, setIsRequestingGas] = useState(false);

  useEffect(() => {
    fetch(`/api/acquisitions/${params.id}`)
      .then(res => res.json())
      .then(data => {
        if (data.project) {
          setProject(data.project);
          
          // Filter out reputation so the supplier can't spoof it. It will be auto-injected during evaluation.
          const visibleCriteria = data.project.criteria.filter(
            (c: any) => !c.name.toLowerCase().includes("reputation")
          );

          setFields(visibleCriteria.map((c: any) => ({
            id: c.id,
            label: c.name,
            value: ""
          })));
        } else {
          setError(data.error || "Project not found");
        }
      })
      .catch(err => {
        console.error(err);
        setError("Failed to load project details.");
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, [params.id]);

  useEffect(() => {
    const fetchBalance = async () => {
      if (!wallets.length) return;
      try {
        const wallet = wallets[0];
        const client = createPublicClient({
          chain: activeChain,
          transport: http(process.env.NEXT_PUBLIC_RPC_URL || "https://polygon-amoy-bor-rpc.publicnode.com")
        });

        const tokenAddress = process.env.NEXT_PUBLIC_PHPB_ADDRESS as `0x${string}`;
        if (!tokenAddress) return;

        const rawBalance = await client.readContract({
          address: tokenAddress,
          abi: BlockBidTokenArtifact.abi,
          functionName: 'balanceOf',
          args: [wallet.address]
        }) as bigint;

        setOnChainBalance(Number(formatEther(rawBalance)));
      } catch (err) {
        console.error("Failed to fetch balance:", err);
      }
    };

    fetchBalance();
  }, [wallets, showConfirmModal, showInsufficientModal]);

  const handleFieldChange = (id: string, value: string) => {
    setFields(fields.map(f => f.id === id ? { ...f, value } : f));
  };

  const handleEnhanceField = async (id: string, currentValue: string) => {
    if (!currentValue.trim()) return;
    setEnhancingFieldId(id);
    try {
      const token = await getAccessToken();
      const res = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/ai/enhance`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({ text: currentValue, type: "bid" })
      });
      const data = await res.json();
      if (data.enhancedText) {
        handleFieldChange(id, data.enhancedText);
      }
    } catch (err) {
      console.error(err);
      console.log("Failed to enhance text.");
    } finally {
      setEnhancingFieldId(null);
    }
  };

  const handlePreSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !project) return;
    const shortfall = computeBidBondShortfall(project.budget, onChainBalance);
    if (shortfall > 0) {
      setShowInsufficientModal(true);
      return;
    }
    setShowConfirmModal(true);
  };

  const executeSubmit = async () => {
    if (!user || !wallets.length) return;
    setIsSubmitting(true);
    setIsRequestingGas(true);
    setError("");

    try {
      const wallet = wallets[0];
      
      // 0. JIT Faucet Call
      try {
        const token = await getAccessToken();
        await fetch('/api/gas-sponsor', {
          method: 'POST',
          headers: { 
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({ 
            wallet_address: wallet.address,
            user_id: user.id 
          })
        });
      } catch (gasErr) {
        console.error("Gas sponsor failed, continuing anyway", gasErr);
      } finally {
        setIsRequestingGas(false);
      }

      // Setup Viem Client
      await wallet.switchChain(activeChain.id);
      const provider = await wallet.getEthereumProvider();
      const walletClient = createWalletClient({
        account: wallet.address as `0x${string}`,
        chain: activeChain,
        transport: custom(provider)
      }).extend(publicActions);

      const bidBondAmount = project.budget * 0.01;
      const bondWei = parseEther(bidBondAmount.toString());
      const escrowAddress = process.env.NEXT_PUBLIC_CONTRACT_ADDRESS as `0x${string}`;
      const tokenAddress = process.env.NEXT_PUBLIC_PHPB_ADDRESS as `0x${string}`;

      // 1. APPROVE PHPB (Infinite Approve)
      const allowance = await walletClient.readContract({
        address: tokenAddress,
        abi: BlockBidTokenArtifact.abi,
        functionName: 'allowance',
        args: [wallet.address, escrowAddress]
      }) as bigint;

      if (allowance < bondWei) {
        console.log("Approving Escrow Contract...");
        const approveHash = await walletClient.writeContract({
          address: tokenAddress,
          abi: BlockBidTokenArtifact.abi,
          functionName: 'approve',
          args: [escrowAddress, parseEther("1000000")] // Approve 1 Million PHPB
        });
        await walletClient.waitForTransactionReceipt({ hash: approveHash });
      }

      // 2. COMMIT BID ON-CHAIN
      console.log("Committing Bid...");
      const payloadHash = keccak256(toHex(JSON.stringify(fields)));
      
      const commitHash = await walletClient.writeContract({
        address: escrowAddress,
        abi: BlockBidArtifact.abi,
        functionName: 'commitBid',
        args: [params.id, payloadHash, bondWei]
      });
      await walletClient.waitForTransactionReceipt({ hash: commitHash });

      // 3. SAVE METADATA TO SUPABASE
      const anonymous_alias = `Supplier-${Math.random().toString(36).substr(2, 4).toUpperCase()}`;

      const payload = {
        project_id: params.id,
        supplier_id: user.id,
        anonymous_alias,
        on_chain_hash: commitHash,
        bid_values: fields.map(f => ({
          criteria_id: f.id,
          value: f.value
        }))
      };

      const token = await getAccessToken();
      const res = await fetch("/api/bids", {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to save bid metadata off-chain");
      }

      // Force profile context to refresh so My Bids page gets the new bid
      await refreshProfile();

      setShowConfirmModal(false);
      setShowSuccess(true);
      
      // Auto redirect after 3 seconds
      setTimeout(() => {
        router.push("/dashboard/my-bids");
      }, 3000);

    } catch (err: any) {
      console.error("Submission Error:", err);
      const message = err?.shortMessage || err?.message || "Failed to submit bid";
      setError(`Error submitting bid: ${message}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading || loadingProfile) {
    return (
      <div className="flex-1 flex items-center justify-center py-20 px-8 w-full">
        <div className="animate-pulse font-mono text-sm font-bold tracking-widest text-primary uppercase">
          [ LOADING_ACQUISITION_DATA ]
        </div>
      </div>
    );
  }

  if (error && !project) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center py-20 px-8 w-full">
        <div className="font-mono text-sm font-bold tracking-widest text-danger uppercase mb-4">
          [ ERROR: {error} ]
        </div>
        <Link href="/dashboard/acquisitions" className="text-primary hover:underline font-mono text-xs uppercase tracking-widest">
          Return to Solicitations
        </Link>
      </div>
    );
  }

  if (profile?.verification_status !== 'verified') {
    return (
      <div className="flex-1 flex flex-col items-center justify-center py-20 px-8 w-full">
        <div className="w-16 h-16 bg-orange-100 rounded-full flex items-center justify-center mb-6 border border-orange-200 shadow-sm">
          <ExclamationTriangleIcon className="w-8 h-8 text-orange-600 stroke-2" />
        </div>
        <h2 className="font-heading font-bold text-2xl text-text-main mb-2 uppercase tracking-tight text-center">Verification Required</h2>
        <p className="text-text-muted font-mono text-xs uppercase tracking-widest text-center max-w-md mb-8 leading-relaxed">
          You must be a verified supplier to view bidding details and submit proposals. Please upload your documents for review.
        </p>
        <Link href="/dashboard/verify" className="inline-flex items-center gap-2 px-8 py-3 bg-orange-600 text-white rounded-md font-mono text-xs font-bold tracking-widest uppercase hover:bg-orange-700 transition-colors shadow-sm">
          Get Verified
        </Link>
      </div>
    );
  }

  return (
    <div className="py-6 px-4 md:py-10 md:px-8 max-w-5xl mx-auto w-full">
      {/* Header */}
      <div className="mb-8 border-b border-border pb-6">
        <Link
          href="/dashboard/acquisitions"
          className="inline-flex items-center gap-2 text-xs font-mono font-bold tracking-widest uppercase text-text-muted hover:text-text-main transition-colors mb-4"
        >
          <ArrowLeftIcon className="w-4 h-4 stroke-2" /> BACK_TO_SOLICITATIONS
        </Link>
        <h1 className="text-2xl font-bold text-text-main font-heading tracking-tight uppercase mb-2">
          [ SUBMIT_PROPOSAL: <span className="text-primary">{project.title}</span> ]
        </h1>
        <p className="text-text-muted font-mono text-xs uppercase tracking-widest">
          Enter structured bid data. System will auto-format payload for ledger execution.
        </p>
      </div>



      <div className="bg-surface rounded-md p-6 md:p-8 border border-border shadow-sm mb-8">
        {error && (
          <div role="alert" className="mb-6 p-4 bg-danger/10 border border-danger text-danger rounded-md font-mono text-xs font-bold">
            {error}
          </div>
        )}

        <div className="mb-8 p-5 bg-gray-50 rounded-md border border-border">
          <h3 className="font-heading font-bold text-text-main text-lg mb-2 uppercase">{project.title}</h3>
          <p className="font-mono text-xs text-text-muted leading-relaxed mb-4">{project.description}</p>
          <div className="flex flex-wrap gap-2">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-primary text-white font-mono text-xs font-bold tracking-widest uppercase rounded-md shadow-sm">
              DEADLINE: {new Date(project.deadline).toLocaleDateString()}
            </div>
            <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-secondary text-white font-mono text-xs font-bold tracking-widest uppercase rounded-md shadow-sm">
              STATUS: {project.status}
            </div>
          </div>
        </div>

        {/* Bid Bond Banner */}
        {project && (
          <div className="mb-6 p-5 bg-orange-500/10 border border-orange-500/20 rounded-md">
            <div className="flex items-center gap-2 mb-2">
              <ExclamationTriangleIcon className="w-5 h-5 text-orange-600 flex-shrink-0" />
              <h4 className="font-mono text-sm font-bold tracking-widest text-orange-600 uppercase">Bid Security Required</h4>
            </div>
            <p className="font-mono text-xs text-text-muted leading-relaxed pl-7">
              A Bid Bond equivalent to 1% of the Estimated Budget is required to participate. Upon submission,
              <span className="font-bold text-text-main"> ₱{(project.budget * 0.01).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span> will be locked from your Wallet Balance. This will be automatically returned if you do not win the bid.
            </p>
          </div>
        )}

        <form onSubmit={handlePreSubmit} className="space-y-6">
          <h2 className="text-lg font-bold text-text-main font-heading uppercase tracking-tight border-b border-border pb-3">
            Evaluation Matrix Payload
          </h2>

          {fields.map((field) => (
            <div key={field.id} className="relative bg-surface p-5 rounded-md border border-border group transition-colors focus-within:border-text-main hover:border-text-muted">
              <div className="flex justify-between items-center mb-2">
                <label className="block text-xs font-mono font-bold tracking-widest text-text-main uppercase">
                  {field.label} <span className="text-primary">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => handleEnhanceField(field.id, field.value)}
                  disabled={enhancingFieldId === field.id || !field.value.trim()}
                  className="flex items-center gap-1.5 px-3 py-1 bg-primary/10 text-primary hover:bg-primary hover:text-white border border-primary/20 rounded-md font-mono text-[10px] font-bold uppercase tracking-widest transition-colors disabled:opacity-50"
                >
                  ✨ {enhancingFieldId === field.id ? "ENHANCING..." : "ENHANCE"}
                </button>
              </div>

              <textarea
                value={field.value}
                onChange={(e) => handleFieldChange(field.id, e.target.value)}
                placeholder={`INPUT_${field.label ? field.label.toUpperCase().replace(/\s+/g, '_') : 'DATA'}...`}
                className="w-full bg-surface border border-border rounded-md p-4 text-sm font-mono text-text-main focus:outline-none focus:border-text-main transition-all resize-y min-h-[120px] placeholder:text-slate-300"
                required
              />
            </div>
          ))}

          {/* Execute Button */}
          <div className="pt-6 border-t border-border flex justify-end">
            <button
              type="submit"
              disabled={isSubmitting || fields.some(f => !f.value.trim())}
              className="px-8 py-3.5 bg-text-main text-white rounded-md font-mono text-xs font-bold tracking-widest uppercase hover:bg-primary transition-colors flex items-center gap-2 disabled:opacity-70 disabled:hover:bg-text-main shadow-sm"
            >
              <DocumentTextIcon className="w-4 h-4 stroke-2" /> EXECUTE_PROPOSAL
            </button>
          </div>
        </form>
      </div>

      {/* Confirmation Modal */}
      {project && (
        <InsufficientFundsModal
          isOpen={showInsufficientModal}
          projectTitle={project.title}
          requiredBond={project.budget * 0.01}
          currentBalance={onChainBalance}
          topUpHref={`/dashboard/top-up?amount=${computeBidBondShortfall(project.budget, onChainBalance)}&returnTo=${encodeURIComponent(`/dashboard/acquisitions/${params.id}/bid`)}`}
          onClose={() => setShowInsufficientModal(false)}
        />
      )}

      {showConfirmModal && project && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-secondary/80 backdrop-blur-sm">
          <div className="bg-surface rounded-md w-full max-w-md border border-border shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="p-6 border-b border-border">
              <h3 className="font-heading font-bold text-lg text-text-main uppercase tracking-tight flex items-center gap-2">
                <ExclamationTriangleIcon className="w-5 h-5 text-warning stroke-2" />
                Confirm Bid Submission
              </h3>
            </div>

            <div className="p-6 bg-background space-y-4">
              <p className="font-mono text-xs text-text-muted leading-relaxed">
                You are about to submit a formal proposal for <span className="font-bold text-text-main">"{project.title}"</span>.
              </p>

              <div className="bg-surface border border-border rounded-md p-4 space-y-3">
                <div className="flex justify-between items-center">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-text-muted">Required Bid Bond (1%)</span>
                  <span className="font-mono text-xs font-bold text-text-main">₱{(project.budget * 0.01).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                </div>
                <div className="flex justify-between items-center pt-3 border-t border-border border-dashed">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-text-muted">Your Wallet Balance</span>
                  <span className={`font-mono text-xs font-bold ${onChainBalance < (project.budget * 0.01) ? 'text-danger' : 'text-primary'}`}>
                    ₱{onChainBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>

              <p className="font-mono text-[10px] text-text-muted leading-relaxed italic">
                By confirming, the Bid Bond will be held in escrow. If you win and subsequently withdraw, these funds will be permanently forfeited as a penalty.
              </p>

              {error && (
                <div role="alert" className="p-3 bg-danger/10 border border-danger text-danger rounded-md font-mono text-xs font-bold">
                  {error}
                </div>
              )}
            </div>

            <div className="p-4 bg-surface border-t border-border flex justify-end gap-3">
              <button
                onClick={() => setShowConfirmModal(false)}
                className="px-6 py-2.5 bg-background border border-border text-text-main rounded-md font-mono text-xs font-bold tracking-widest uppercase hover:bg-gray-50 transition-colors"
                disabled={isSubmitting}
              >
                CANCEL
              </button>
              <button
                onClick={executeSubmit}
                disabled={isSubmitting || onChainBalance < (project.budget * 0.01)}
                className="px-6 py-2.5 bg-text-main text-white rounded-md font-mono text-xs font-bold tracking-widest uppercase hover:bg-primary transition-colors flex items-center gap-2 disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <div className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin flex-shrink-0" />
                    {isRequestingGas ? "SECURING GAS FEE..." : "PROCESSING ON-CHAIN..."}
                  </>
                ) : "CONFIRM_SUBMISSION"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Success Modal */}
      {showSuccess && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-secondary/80 backdrop-blur-sm">
          <div className="bg-surface rounded-md w-full max-w-md border border-border shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="p-8 text-center border-t-4 border-t-primary">
              <div className="w-16 h-16 bg-primary/10 rounded-md flex items-center justify-center mx-auto mb-6 border border-primary/20">
                <CheckBadgeIcon className="w-8 h-8 text-primary stroke-2" />
              </div>
              <h3 className="font-heading font-bold text-2xl text-text-main mb-2 uppercase tracking-tight">TRANSACTION_SUCCESS</h3>
              <p className="font-mono text-xs text-text-muted mb-8 leading-relaxed uppercase tracking-widest">
                Payload formatted and transmitted to acquisition ledger.
              </p>

              <Link
                href="/dashboard/my-bids"
                className="inline-flex w-full justify-center py-3.5 bg-text-main text-white rounded-md font-mono text-xs font-bold tracking-widest uppercase hover:bg-primary transition-colors shadow-sm"
              >
                VIEW_MY_BIDS
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
