"use client";

import React, { useState, useMemo } from 'react';
import { ArrowTopRightOnSquareIcon, MagnifyingGlassIcon } from "@heroicons/react/24/outline";

function parseAiEvaluation(reasoning: string | null | undefined) {
  if (!reasoning) return null;
  try {
    return JSON.parse(reasoning);
  } catch {
    return { aiSummary: reasoning, scores: [] };
  }
}

function formatAuditDate(value: string | null | undefined) {
  if (!value) return "N/A";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

export default function PortalClient({ acquisitions }: { acquisitions: any[] }) {
  const [activeTab, setActiveTab] = useState<"awarded" | "closed">("awarded");
  const [searchQuery, setSearchQuery] = useState("");

  const filteredAcquisitions = useMemo(() => {
    return acquisitions.filter((item) => {
      // Tab filter
      if (activeTab === "awarded" && item.status !== "awarded") return false;
      if (activeTab === "closed" && item.status !== "closed") return false;

      // Search filter
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchesTitle = item.title?.toLowerCase().includes(query);
        const matchesHash = item.on_chain_hash?.toLowerCase().includes(query);
        if (!matchesTitle && !matchesHash) return false;
      }

      return true;
    });
  }, [acquisitions, activeTab, searchQuery]);

  return (
    <div className="max-w-4xl mx-auto py-20 px-6">
      <div className="mb-10">
        <h1 className="text-4xl font-heading font-black tracking-tighter uppercase mb-2 text-text-main">
          Public Transparency Portal
        </h1>
        <p className="text-sm font-mono font-bold tracking-widest uppercase text-text-muted">
          Blockchain-verified government acquisitions
        </p>
      </div>

      {/* Tabs and Search Bar */}
      <div className="mb-12 flex flex-col md:flex-row gap-6 justify-between items-start md:items-center">
        {/* Tabs */}
        <div className="flex border-b border-border w-full md:w-auto">
          <button
            onClick={() => setActiveTab("awarded")}
            className={`pb-3 px-4 font-mono text-xs font-bold uppercase tracking-widest transition-colors ${
              activeTab === "awarded"
                ? "border-b-2 border-primary text-primary"
                : "text-text-muted hover:text-text-main"
            }`}
          >
            Awarded
          </button>
          <button
            onClick={() => setActiveTab("closed")}
            className={`pb-3 px-4 font-mono text-xs font-bold uppercase tracking-widest transition-colors ${
              activeTab === "closed"
                ? "border-b-2 border-primary text-primary"
                : "text-text-muted hover:text-text-main"
            }`}
          >
            Completed
          </button>
        </div>

        {/* Search */}
        <div className="relative w-full md:w-80">
          <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted stroke-2" />
          <input
            type="text"
            placeholder="Search title or contract hash..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 bg-surface border border-border focus:outline-none focus:border-primary font-mono text-xs text-text-main placeholder-text-muted transition-colors rounded-none"
          />
        </div>
      </div>

      {filteredAcquisitions.length === 0 ? (
        <div className="p-12 border border-dashed border-border flex flex-col items-center justify-center text-center">
          <p className="text-sm font-mono font-bold tracking-widest text-text-muted uppercase">
            No {activeTab} acquisitions found.
          </p>
        </div>
      ) : (
        <div className="grid gap-6">
          {filteredAcquisitions.map((item) => {
            const linkHash = item.on_chain_hash || item.bid_hash || item.tx_hash;
            const bidHashes = new Set((item.bids || []).map((b: any) => b.on_chain_hash).filter(Boolean));
            const showDistinctFooterHash = Boolean(linkHash && !bidHashes.has(linkHash));
            const hasBidsWithCriteria = Array.isArray(item.bids) && item.bids.length > 0;
            const formattedBudget = typeof item.budget === 'number'
              ? new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(item.budget)
              : (item.budget || 'TBD');
            const isClosed = item.status === 'closed';

            return (
              <div
                key={item.id}
                className="bg-surface border border-border rounded-none p-8 flex flex-col gap-5 transition-all duration-200 hover:shadow-[4px_4px_0_var(--color-secondary)]"
              >
                <div className="flex flex-col sm:flex-row justify-between items-start gap-4">
                  <div>
                    <h3 className="text-xl md:text-[22px] font-semibold text-secondary font-heading tracking-tight leading-tight">
                      {item.title}
                    </h3>
                    <p className="text-text-muted text-sm mt-2 leading-relaxed">
                      {item.description || `Public audit record of ${item.status} contract.`}
                    </p>
                  </div>
                  <span
                    className={`px-3 py-1 text-xs font-mono font-bold tracking-widest text-white rounded-none shrink-0 ${
                      isClosed ? 'bg-blue-600' : 'bg-secondary'
                    }`}
                  >
                    STATUS: {isClosed ? 'COMPLETED' : 'AWARDED'}
                  </span>
                </div>

                {/* Key Public Metadata */}
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 font-mono text-xs border-y border-border py-4">
                  <div>
                    <span className="block text-[10px] uppercase tracking-widest text-text-muted">Issuing Authority</span>
                    <span className="font-bold text-text-main">{item.requestor_name || 'Agency Official'}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase tracking-widest text-text-muted">Selected Winner</span>
                    <span className="font-bold text-primary">{item.winner_name || 'Disclosed'}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase tracking-widest text-text-muted">Location</span>
                    <span className="font-bold text-text-main">{item.location || 'Various'}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase tracking-widest text-text-muted">Est. Budget</span>
                    <span className="font-bold text-text-main">{formattedBudget}</span>
                  </div>
                </div>

                {/* Lifecycle Status Transition & Dual Sign-off Audit Trail */}
                <div className="space-y-2 font-mono text-[11px]">
                  <span className="block text-[10px] font-bold uppercase tracking-widest text-text-muted">
                    Audit Status & Sign-Off Trail
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-1 bg-background border border-border text-text-main font-bold uppercase">
                      Open ({formatAuditDate(item.created_at)})
                    </span>
                    <span className="text-text-muted">-&gt;</span>
                    <span className="px-2.5 py-1 bg-background border border-border text-text-main font-bold uppercase">
                      Awarded ({formatAuditDate(item.awarded_at)})
                    </span>
                    {isClosed && (
                      <>
                        <span className="text-text-muted">-&gt;</span>
                        <span className="px-2.5 py-1 bg-blue-500/10 border border-blue-500/30 text-blue-600 font-bold uppercase">
                          Completed ({formatAuditDate(item.closed_at)})
                        </span>
                      </>
                    )}
                  </div>
                  {(item.sign_offs?.requestor_at || item.sign_offs?.supplier_at) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-text-muted">
                      {item.sign_offs.supplier_at && (
                        <div>Vendor Sign-Off: {formatAuditDate(item.sign_offs.supplier_at)}</div>
                      )}
                      {item.sign_offs.requestor_at && (
                        <div>Agency Sign-Off: {formatAuditDate(item.sign_offs.requestor_at)}</div>
                      )}
                    </div>
                  )}
                </div>

                {/* Evaluation Criteria Weights (shown standalone when no bid ledger renders them) */}
                {!hasBidsWithCriteria && item.criteria && item.criteria.length > 0 && (
                  <div className="space-y-2 font-mono text-xs">
                    <span className="block text-[10px] font-bold uppercase tracking-widest text-text-muted">
                      Evaluation Criteria Weights
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {item.criteria.map((c: any) => (
                        <span key={c.id} className="px-3 py-1 bg-background border border-border text-text-main text-[11px] font-bold">
                          {c.name}: {c.weight_percentage}%
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Sealed Bids & AI Evaluation Breakdown */}
                {item.bids && item.bids.length > 0 && (
                  <div className="space-y-3">
                    <span className="block font-mono text-[10px] font-bold uppercase tracking-widest text-text-muted">
                      Sealed Bids &amp; AI Evaluation Ledger
                    </span>
                    {item.bids.map((bid: any, bidIndex: number) => {
                      const parsed = parseAiEvaluation(bid.ai_reasoning);
                      const scoreParts = Array.isArray(parsed?.scores) && parsed.scores.length > 0
                        ? parsed.scores.map((s: any) => `${s.criterionName} (${s.maxWeight}%): ${s.scoreAchieved}/${s.maxWeight}`).join(' · ')
                        : (bidIndex === 0 && Array.isArray(item.criteria) && item.criteria.length > 0
                            ? item.criteria.map((c: any) => `${c.name}: ${c.weight_percentage}%`).join(' · ')
                            : '');
                      const evalSummaryText = [
                        bid.ai_score !== null && bid.ai_score !== undefined ? `AI Score: ${bid.ai_score} / 100` : null,
                        parsed?.aiSummary || null,
                        scoreParts ? `Criteria Breakdown: ${scoreParts}` : null,
                      ]
                        .filter(Boolean)
                        .join(' — ');

                      return (
                        <div key={bid.id} className="p-4 bg-background border border-border space-y-2 font-mono text-xs">
                          <div className="flex flex-wrap justify-between items-center gap-2">
                            <span className="font-bold text-text-main">{bid.anonymous_alias}</span>
                          </div>
                          {bid.on_chain_hash && (
                            <div className="text-[11px] text-text-muted break-all">
                              Commit Hash: <span className="text-text-main">{bid.on_chain_hash}</span>
                            </div>
                          )}
                          <div className="text-[11px] text-text-muted">
                            Submitted: {formatAuditDate(bid.created_at)}
                          </div>
                          {evalSummaryText && (
                            <div className="p-2.5 bg-surface border border-border text-[11px] text-text-main leading-relaxed">
                              {evalSummaryText}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* On-chain Verification Footer */}
                {linkHash ? (
                  <div className="flex flex-col sm:flex-row w-full sm:justify-between items-start sm:items-center gap-3 text-xs font-mono font-bold uppercase tracking-widest pt-4 border-t border-border">
                    <div className="space-y-1">
                      <span className="block text-[10px] text-text-muted">On-Chain Audit Hash</span>
                      <span className="block text-[11px] text-text-muted">
                        {showDistinctFooterHash ? 'Settlement Transaction Anchored' : 'Anchored to sealed bid commit'}
                      </span>
                    </div>
                    <a
                      href={`https://amoy.polygonscan.com/tx/${linkHash}`}
                      title={linkHash}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-center gap-2 text-primary hover:underline bg-primary/10 px-4 py-3 w-full sm:w-auto text-center shrink-0"
                    >
                      <span>View on Polygon</span>
                      <ArrowTopRightOnSquareIcon className="w-4 h-4 shrink-0" />
                    </a>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row w-full sm:justify-between items-start sm:items-center gap-3 sm:gap-0 text-xs font-mono font-bold uppercase tracking-widest pt-4 border-t border-border">
                    <span className="text-text-muted mb-1 sm:mb-0">Verification</span>
                    <span className="text-text-muted px-4 py-3 w-full sm:w-auto text-center border border-dashed border-border">Syncing to Blockchain...</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
