"use client";

import { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import { usePrivy } from "@privy-io/react-auth";
import { useProfile } from "@/contexts/ProfileContext";
import {
  DocumentTextIcon,
  CheckCircleIcon,
  ClockIcon,
  XCircleIcon,
  MagnifyingGlassIcon,
  FunnelIcon,
  EyeIcon,
  XMarkIcon
} from "@heroicons/react/24/outline";
import AcquisitionCard from "@/components/AcquisitionCard";
import Modal from "@/components/ui/Modal";
import Button, { buttonClasses } from "@/components/ui/Button";

export default function MyBidsPage() {
  const { user } = usePrivy();
  const { supplierData } = useProfile();
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState("ALL_BIDS");
  const [viewingBid, setViewingBid] = useState<any | null>(null);
  const [bids, setBids] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [awardResults, setAwardResults] = useState<any | null>(null);
  const [isLoadingAwardResults, setIsLoadingAwardResults] = useState(false);

  useEffect(() => {
    if (viewingBid && (viewingBid.status === "LOST" || viewingBid.status === "COMPLETED")) {
      setIsLoadingAwardResults(true);
      fetch(`/api/acquisitions/${viewingBid.acquisitionId}/award-results`)
        .then(res => res.json())
        .then(data => {
          if (data.success) {
            setAwardResults(data.data);
          } else {
            setAwardResults(null);
          }
        })
        .catch(err => {
          console.error(err);
          setAwardResults(null);
        })
        .finally(() => {
          setIsLoadingAwardResults(false);
        });
    } else {
      setAwardResults(null);
    }
  }, [viewingBid]);

  useEffect(() => {
    if (supplierData?.bids) {
      const mappedBids = supplierData.bids.map((b: any) => {
        let baseStatus = b.status;
        if (b.projects?.status === 'awarded' && baseStatus === 'submitted') {
          baseStatus = 'lost';
        } else if (b.projects?.status === 'closed') {
          // If project is closed, the winning bid is completed, losing bids are still lost
          baseStatus = baseStatus === 'won' ? 'completed' : 'lost';
        }

        const isSubmitted = baseStatus === "submitted" || baseStatus === "evaluated";
        const isWon = baseStatus === "won";
        const isCompleted = baseStatus === "completed";

        return {
          id: b.id,
          acquisitionTitle: b.projects?.title || "Unknown Project",
          acquisitionId: b.project_id,
          submittedAt: new Date(b.created_at).toLocaleDateString(),
          proposalSummary: b.bid_values && b.bid_values.length > 0 ? b.bid_values.map((v: any) => v.value).join("\n\n") : "N/A",
          status: baseStatus.toUpperCase(),
          statusIcon: isCompleted ? CheckCircleIcon : (isSubmitted ? ClockIcon : (isWon ? CheckCircleIcon : XCircleIcon)),
          statusColor: isCompleted ? "text-blue-500" : (isSubmitted ? "text-amber-500" : (isWon ? "text-emerald-500" : "text-red-500")),
          statusBg: isCompleted ? "bg-blue-500/10" : (isSubmitted ? "bg-amber-500/10" : (isWon ? "bg-emerald-500/10" : "bg-red-500/10")),
          statusBorder: isCompleted ? "border-blue-500/20" : (isSubmitted ? "border-amber-500/20" : (isWon ? "border-emerald-500/20" : "border-red-500/20")),
          projectBudget: b.projects?.budget || "TBD",
          projectLocation: b.projects?.location || "Various",
          projectDescription: b.projects?.description || "This project requires qualified suppliers to submit their best proposals for the specified items. Ensure all compliance requirements are met.",
          projectDeadline: b.projects?.deadline || null,
          anonymous_alias: b.anonymous_alias || null,
          on_chain_hash: b.on_chain_hash || null
        };
      });
      setBids(mappedBids);
      setIsLoading(false);
    } else if (supplierData) {
      setBids([]);
      setIsLoading(false);
    }
  }, [supplierData]);


  const filteredBids = useMemo(() => {
    return bids.filter(bid => {
      const matchesSearch = bid.acquisitionTitle.toLowerCase().includes(searchQuery.toLowerCase()) ||
        bid.id.toLowerCase().includes(searchQuery.toLowerCase());

      let matchesTab = true;
      if (activeTab === "PENDING") matchesTab = bid.status === "SUBMITTED" || bid.status === "EVALUATED";
      if (activeTab === "AWARDED") matchesTab = bid.status === "WON";
      if (activeTab === "REJECTED") matchesTab = bid.status === "LOST" || bid.status === "REJECTED";
      if (activeTab === "COMPLETED") matchesTab = bid.status === "COMPLETED";

      return matchesSearch && matchesTab;
    });
  }, [bids, searchQuery, activeTab]);

  const counts = {
    all: bids.length,
    pending: bids.filter(b => b.status === "SUBMITTED" || b.status === "EVALUATED").length,
    awarded: bids.filter(b => b.status === "WON").length,
    rejected: bids.filter(b => b.status === "LOST" || b.status === "REJECTED").length,
    completed: bids.filter(b => b.status === "COMPLETED").length,
  };

  return (
    <div className="py-6 px-4 md:py-10 md:px-8 max-w-6xl mx-auto w-full">

      {/* Header */}
      <div className="mb-10 flex flex-col md:flex-row md:items-end justify-between gap-6 border-b border-border pb-6">
        <div>
          <h1 className="text-2xl font-bold text-text-main font-heading tracking-tight uppercase mb-2">
            [ MY_BIDS ]
          </h1>
          <p className="text-text-muted font-mono text-xs uppercase tracking-widest">
            Track execution status of all submitted proposals.
          </p>
        </div>

        {/* Search & Filter */}
        <div className="flex items-center gap-3">
          <div className="relative">
            <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted stroke-2" />
            <input
              type="text"
              placeholder="SEARCH_BIDS..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10 pr-4 py-2.5 rounded-md border border-border focus:border-text-main outline-none transition-colors text-xs font-mono font-bold tracking-widest w-full md:w-64 placeholder:text-text-muted uppercase"
            />
          </div>

        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-6 mb-8 border-b border-border overflow-x-auto">
        <button
          onClick={() => setActiveTab("ALL_BIDS")}
          className={`pb-3 text-xs font-mono font-bold tracking-widest uppercase whitespace-nowrap transition-colors ${activeTab === "ALL_BIDS" ? "text-primary border-b-2 border-primary" : "text-text-muted hover:text-text-main border-b-2 border-transparent"}`}
        >
          ALL_BIDS [{counts.all.toString().padStart(2, '0')}]
        </button>
        <button
          onClick={() => setActiveTab("PENDING")}
          className={`pb-3 text-xs font-mono font-bold tracking-widest uppercase whitespace-nowrap transition-colors ${activeTab === "PENDING" ? "text-primary border-b-2 border-primary" : "text-text-muted hover:text-text-main border-b-2 border-transparent"}`}
        >
          PENDING [{counts.pending.toString().padStart(2, '0')}]
        </button>
        <button
          onClick={() => setActiveTab("AWARDED")}
          className={`pb-3 text-xs font-mono font-bold tracking-widest uppercase whitespace-nowrap transition-colors ${activeTab === "AWARDED" ? "text-primary border-b-2 border-primary" : "text-text-muted hover:text-text-main border-b-2 border-transparent"}`}
        >
          AWARDED [{counts.awarded.toString().padStart(2, '0')}]
        </button>
        <button
          onClick={() => setActiveTab("REJECTED")}
          className={`pb-3 text-xs font-mono font-bold tracking-widest uppercase whitespace-nowrap transition-colors ${activeTab === "REJECTED" ? "text-primary border-b-2 border-primary" : "text-text-muted hover:text-text-main border-b-2 border-transparent"}`}
        >
          REJECTED [{counts.rejected.toString().padStart(2, '0')}]
        </button>
        <button
          onClick={() => setActiveTab("COMPLETED")}
          className={`pb-3 text-xs font-mono font-bold tracking-widest uppercase whitespace-nowrap transition-colors ${activeTab === "COMPLETED" ? "text-primary border-b-2 border-primary" : "text-text-muted hover:text-text-main border-b-2 border-transparent"}`}
        >
          COMPLETED [{counts.completed.toString().padStart(2, '0')}]
        </button>
      </div>

      {/* Bids List */}
      <div className="grid gap-4">
        {filteredBids.length === 0 ? (
          <div className="bg-surface rounded-none p-10 border border-border text-center">
            <div className="w-12 h-12 bg-gray-50 rounded-none flex items-center justify-center mx-auto mb-4 border border-border">
              <MagnifyingGlassIcon className="w-6 h-6 text-text-muted stroke-1" />
            </div>
            <h3 className="font-bold text-text-main font-heading text-lg mb-1 uppercase">No records found</h3>
            <p className="text-text-muted font-mono text-xs uppercase tracking-widest">Query returned zero matching bids.</p>
          </div>
        ) : (
          filteredBids.map((bid) => {
            const actionButton = (
              <div className="flex flex-row items-center justify-end gap-3 w-full">
                {bid.status === "WON" && (
                  <Link
                    href={`/dashboard/acquisitions/${bid.acquisitionId}/workspace`}
                    className={buttonClasses({ variant: "gold", size: "md" })}
                  >
                    Workspace
                  </Link>
                )}
                <button
                  onClick={() => setViewingBid(bid)}
                  className={buttonClasses({ variant: "outline", size: "md" })}
                >
                  <EyeIcon className="w-4 h-4 stroke-2" /> {(bid.status === "LOST" || bid.status === "COMPLETED") ? "View Award Results" : "View Details"}
                </button>
              </div>
            );

            const deadline = bid.projectDeadline ? new Date(bid.projectDeadline) : new Date();
            const daysLeft = Math.max(0, Math.ceil((deadline.getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24)));

            return (
              <AcquisitionCard
                key={bid.id}
                title={bid.acquisitionTitle}
                description={bid.projectDescription}
                status={bid.status}
                location={bid.projectLocation}
                estBudget={bid.projectBudget}
                closingDate={`T-${daysLeft} Days`}
                contractHash={viewingBid?.id === bid.id ? undefined : (bid.on_chain_hash || undefined)}
                customMetaLabel={viewingBid?.id === bid.id ? undefined : "Sealed Alias"}
                customMetaValue={viewingBid?.id === bid.id ? undefined : (bid.anonymous_alias || undefined)}
                actionButton={actionButton}
              />
            );
          })
        )}
      </div>

      {/* View Details Modal */}
      <Modal
        isOpen={Boolean(viewingBid)}
        onClose={() => setViewingBid(null)}
        tone="neutral"
        size="lg"
        eyebrow="BID DETAILS"
        title={viewingBid?.acquisitionTitle || "Bid Details"}
        subtitle={viewingBid?.id}
        footer={
          <Button variant="ghost-dark" onClick={() => setViewingBid(null)}>
            Close
          </Button>
        }
      >
        {viewingBid && (
          <>
            <div className="bg-surface-deep p-4 rounded-md border border-slate-800 mb-5">
              <p className="text-[10px] font-mono font-bold text-slate-400 mb-1.5 uppercase tracking-widest">
                Target Acquisition
              </p>
              <p className="font-heading font-bold text-white text-base leading-tight uppercase">
                {viewingBid.acquisitionTitle}
              </p>
              <p className="text-[10px] font-mono font-bold text-primary mt-1.5 tracking-widest uppercase">
                {viewingBid.acquisitionId}
              </p>
            </div>

            <div className="space-y-4 font-mono text-xs tracking-wider uppercase">
              <div className="flex justify-between items-center pb-3 border-b border-slate-800">
                <span className="text-slate-400 font-bold">Submitted On</span>
                <span className="font-bold text-white">{viewingBid.submittedAt}</span>
              </div>
              <div className="flex justify-between items-center pb-3 border-b border-slate-800">
                <span className="text-slate-400 font-bold">Anonymous Alias</span>
                <span className="font-bold text-white normal-case">
                  {viewingBid.anonymous_alias || "N/A"}
                </span>
              </div>
              <div className="flex flex-col pb-3 border-b border-slate-800">
                <span className="text-slate-400 font-bold mb-1">On-Chain Hash</span>
                <span className="font-bold text-primary break-all normal-case">
                  {viewingBid.on_chain_hash || "Pending on-chain commit"}
                </span>
              </div>
              <div className="flex flex-col pb-3 border-b border-slate-800">
                <span className="text-slate-400 font-bold mb-2">Proposal Summary</span>
                <div className="font-mono font-bold text-primary bg-primary/10 px-4 py-3 border border-primary/25 rounded-md max-h-40 overflow-y-auto whitespace-pre-wrap text-[11px] leading-relaxed normal-case">
                  {viewingBid.proposalSummary}
                </div>
              </div>
              <div className="flex justify-between items-center pb-1">
                <span className="text-slate-400 font-bold">Current Status</span>
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-[10px] font-bold ${viewingBid.statusBg} ${viewingBid.statusColor} ${viewingBid.statusBorder}`}
                >
                  <viewingBid.statusIcon className="w-3.5 h-3.5 stroke-2" />
                  {viewingBid.status}
                </span>
              </div>
            </div>

            {(viewingBid.status === "LOST" || viewingBid.status === "COMPLETED") && (
              <div className="mt-6 border-t border-slate-800 pt-5">
                <div className="font-mono text-[11px] font-bold text-primary uppercase tracking-[0.16em] mb-3">
                  [ AWARD RESULTS ]
                </div>

                {isLoadingAwardResults ? (
                  <div className="flex items-center gap-2 text-slate-400 font-mono text-xs tracking-widest uppercase bg-surface-deep border border-slate-800 p-4 rounded-md">
                    <div className="w-3 h-3 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                    Fetching public records...
                  </div>
                ) : awardResults ? (
                  <div className="bg-surface-deep border border-slate-800 p-4 rounded-md space-y-3">
                    <div className="flex flex-col">
                      <span className="text-[10px] font-mono font-bold text-slate-400 mb-1 uppercase tracking-wider">
                        Awarded To
                      </span>
                      <span className="font-bold text-white text-sm">
                        {awardResults.winnerName}
                      </span>
                    </div>
                    <div className="flex flex-col">
                      <span className="text-[10px] font-mono font-bold text-slate-400 mb-1 uppercase tracking-wider">
                        Winning Proposal
                      </span>
                      <span className="font-bold text-emerald-400 bg-emerald-500/10 px-2.5 py-1.5 rounded-md inline-block w-fit text-[11px] border border-emerald-500/30">
                        {awardResults.bidSummary}
                      </span>
                    </div>
                    <div className="flex flex-col">
                      <span className="text-[10px] font-mono font-bold text-slate-400 mb-1 uppercase tracking-wider">
                        {viewingBid.status === "COMPLETED"
                          ? "Final Contract Hash"
                          : "On-Chain Proof"}
                      </span>
                      <span className="font-mono font-bold text-primary truncate max-w-full">
                        {awardResults.finalTxHash || awardResults.onChainHash}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="text-slate-400 font-mono text-[11px] tracking-widest bg-surface-deep p-3 rounded-md border border-slate-800">
                    Public records not yet available
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </Modal>

    </div>
  );
}

