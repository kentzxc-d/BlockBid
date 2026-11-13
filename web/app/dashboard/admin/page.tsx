"use client";

import { usePrivy } from "@privy-io/react-auth";
import { useState, useEffect } from "react";
import RoleGuard from "@/components/RoleGuard";
import { useProfile } from "@/contexts/ProfileContext";
import { AreaChart, Area, ComposedChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import {
  UsersIcon,
  DocumentTextIcon,
  ClipboardDocumentCheckIcon,
  TrophyIcon,
  CheckCircleIcon,
  XCircleIcon,
  ExclamationTriangleIcon
} from "@heroicons/react/24/outline";
import AcquisitionCard from "@/components/AcquisitionCard";

const BrutalistTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-surface border-2 border-border p-4 font-mono shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] dark:shadow-[4px_4px_0px_0px_rgba(255,255,255,0.1)]">
        <p className="text-text-main font-bold uppercase tracking-widest text-[10px] mb-3 pb-2 border-b border-border">
          [ {label} ]
        </p>
        {payload.map((entry: any, index: number) => (
          <div key={index} className="flex justify-between items-center gap-8 mb-1 last:mb-0 text-xs">
            <span style={{ color: entry.color }} className="uppercase font-bold tracking-wider">{entry.name}:</span>
            <span className="text-text-main font-bold">{entry.value}</span>
          </div>
        ))}
      </div>
    );
  }
  return null;
};

export default function AdminOverview() {
  const { user, getAccessToken } = usePrivy();
  const { adminData, loadingProfile } = useProfile();
  
  const [pendingProjects, setPendingProjects] = useState<any[]>([]);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [rejectingProject, setRejectingProject] = useState<any | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (adminData?.pendingProjects) {
      setPendingProjects(adminData.pendingProjects);
    }
  }, [adminData]);

  const stats = adminData?.stats || { totalUsers: 0, totalAcquisitions: 0, totalBids: 0, totalWonContracts: 0 };
  const analytics = adminData?.analytics || [];

  const handleAction = async (projectId: string, action: 'approve' | 'reject', reason?: string) => {
    if (!user) return;
    setProcessingId(projectId);
    setActionError(null);
    try {
      const token = await getAccessToken();
      const res = await fetch("/api/admin/approve-project", {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({
          project_id: projectId,
          status: action,
          reviewer_id: user?.id,
          ...(action === 'reject' && reason?.trim() ? { reason: reason.trim() } : {})
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setPendingProjects(prev => prev.filter(p => p.id !== projectId));
        setRejectingProject(null);
        setRejectReason("");
      } else {
        setActionError(data.error || "Failed to process project");
      }
    } catch (err: any) {
      console.error(err);
      setActionError(err?.message || "Network error");
    } finally {
      setProcessingId(null);
    }
  };

  if (loadingProfile) {
    return (
      <RoleGuard allowedRoles={["admin", "ict_head"]}>
        <div className="flex-1 flex flex-col items-center justify-center min-h-[70vh]">
          <div className="flex flex-col items-center gap-4 animate-pulse">
            <h2 className="text-xl font-bold text-text-main font-heading tracking-widest uppercase">
              [ ASSEMBLING_ADMIN_DASHBOARD ]
            </h2>
            <div className="flex items-center gap-3">
              <span className="w-2 h-2 bg-primary rounded-full animate-bounce" />
              <span className="w-2 h-2 bg-primary rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
              <span className="w-2 h-2 bg-primary rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
            </div>
            <p className="text-text-muted font-mono text-[10px] uppercase tracking-widest mt-4">
              Gathering global statistics and analytics...
            </p>
          </div>
        </div>
      </RoleGuard>
    );
  }

  return (
    <RoleGuard allowedRoles={["admin", "ict_head"]}>
      <div className="py-6 px-4 md:py-10 md:px-8 max-w-6xl mx-auto w-full space-y-8">
        {/* Header */}
        <div className="mb-10 flex flex-col md:flex-row md:items-end justify-between gap-6 border-b border-border pb-6">
          <div>
            <h1 className="text-3xl font-bold text-text-main font-heading tracking-tight uppercase mb-2">
              <span className="text-primary">[</span> PLATFORM_OVERVIEW <span className="text-primary">]</span>
            </h1>
            <p className="text-text-muted font-mono text-xs uppercase tracking-widest">
              Global system statistics and health metrics.
            </p>
          </div>
        </div>

        {/* Quick Stats Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-12">

          {/* Total Users */}
          <div className="bg-surface rounded-md p-6 border border-border flex items-center gap-5 hover:bg-gray-50 transition-colors">
            <div className="p-3 border border-border bg-gray-50 rounded-md">
              <UsersIcon className="w-8 h-8 text-text-main" />
            </div>
            <div>
              <h3 className="text-text-muted font-mono text-[10px] font-bold tracking-widest uppercase mb-1">Total Entities</h3>
              <p className="text-3xl font-heading font-bold text-text-main">
                {stats?.totalUsers || 0}
              </p>
            </div>
          </div>

          {/* Total Acquisitions */}
          <div className="bg-surface rounded-md p-6 border border-border flex items-center gap-5 hover:bg-gray-50 transition-colors">
            <div className="p-3 border border-border bg-gray-50 rounded-md">
              <DocumentTextIcon className="w-8 h-8 text-primary" />
            </div>
            <div>
              <h3 className="text-text-muted font-mono text-[10px] font-bold tracking-widest uppercase mb-1">Open RFPs</h3>
              <p className="text-3xl font-heading font-bold text-text-main">
                {stats?.totalAcquisitions || 0}
              </p>
            </div>
          </div>

          {/* Total Bids */}
          <div className="bg-surface rounded-md p-6 border border-border flex items-center gap-5 hover:bg-gray-50 transition-colors">
            <div className="p-3 border border-border bg-gray-50 rounded-md">
              <ClipboardDocumentCheckIcon className="w-8 h-8 text-text-main" />
            </div>
            <div>
              <h3 className="text-text-muted font-mono text-[10px] font-bold tracking-widest uppercase mb-1">Total Bids</h3>
              <p className="text-3xl font-heading font-bold text-text-main">
                {stats?.totalBids || 0}
              </p>
            </div>
          </div>

          {/* Awarded Contracts */}
          <div className="bg-surface rounded-md p-6 border border-border flex items-center gap-5 hover:bg-gray-50 transition-colors">
            <div className="p-3 border border-border bg-gray-50 rounded-md">
              <TrophyIcon className="w-8 h-8 text-primary" />
            </div>
            <div>
              <h3 className="text-text-muted font-mono text-[10px] font-bold tracking-widest uppercase mb-1">Awarded</h3>
              <p className="text-3xl font-heading font-bold text-text-main">
                {stats?.totalWonContracts || 0}
              </p>
            </div>
          </div>

        </div>

        {/* Pending Approvals Queue */}
        <div className="mb-12">
          <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
            <h2 className="text-xl font-bold text-text-main font-heading tracking-tight uppercase">
              <span className="text-primary">[</span> PENDING_APPROVALS <span className="text-primary">]</span>
            </h2>
            <span className="w-fit px-3 py-1 bg-amber-500/10 text-amber-600 border border-amber-500/20 rounded-md font-mono text-xs font-bold tracking-widest uppercase">
              {pendingProjects.length} Awaiting Review
            </span>
          </div>

          {actionError && (
            <div className="mb-4 p-4 bg-danger/10 border border-danger text-danger font-mono text-xs font-bold uppercase tracking-widest rounded-md">
              [ ERROR: {actionError} ]
            </div>
          )}

          {pendingProjects.length === 0 ? (
            <div className="bg-surface rounded-md p-8 border border-border text-center">
              <p className="text-text-muted font-mono text-xs uppercase tracking-widest">
                No acquisitions awaiting approval.
              </p>
            </div>
          ) : (
            <div className="grid gap-4">
              {pendingProjects.map((project) => (
                <div
                  key={project.id}
                  className="bg-surface rounded-md p-6 border border-border flex flex-col md:flex-row md:items-center justify-between gap-6 hover:border-text-main transition-colors"
                >
                  <div className="space-y-2 flex-1">
                    <div className="flex flex-wrap items-center gap-3">
                      <h3 className="font-heading font-bold text-lg text-text-main uppercase tracking-tight">
                        {project.title}
                      </h3>
                      <span className="px-2.5 py-0.5 bg-amber-500/10 text-amber-600 border border-amber-500/20 font-mono text-[10px] font-bold uppercase tracking-widest rounded-md">
                        PENDING_APPROVAL
                      </span>
                    </div>
                    {project.description && (
                      <p className="font-mono text-xs text-text-muted leading-relaxed">
                        {project.description}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-6 font-mono text-[11px] text-text-muted uppercase tracking-widest pt-1">
                      <span>Location: <strong className="text-text-main">{project.location || "Various"}</strong></span>
                      <span>Budget: <strong className="text-text-main">{project.budget ? `₱${Number(project.budget).toLocaleString()}` : "TBD"}</strong></span>
                      <span>Deadline: <strong className="text-text-main">{project.deadline ? new Date(project.deadline).toLocaleDateString() : "N/A"}</strong></span>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleAction(project.id, 'approve')}
                      disabled={processingId === project.id}
                      className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-600 text-white rounded-md font-mono text-xs font-bold tracking-widest uppercase hover:bg-emerald-700 transition-colors disabled:opacity-50"
                    >
                      <CheckCircleIcon className="w-4 h-4 stroke-2" />
                      {processingId === project.id ? "PROCESSING..." : "APPROVE"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRejectingProject(project);
                        setRejectReason("");
                      }}
                      disabled={processingId === project.id}
                      className="inline-flex items-center gap-2 px-5 py-2.5 bg-surface border border-danger/40 text-danger rounded-md font-mono text-xs font-bold tracking-widest uppercase hover:bg-danger hover:text-white transition-colors disabled:opacity-50"
                    >
                      <XCircleIcon className="w-4 h-4 stroke-2" />
                      REJECT
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Reject Reason Modal */}
        {rejectingProject && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-secondary/80 backdrop-blur-sm">
            <div role="dialog" aria-modal="true" className="bg-surface w-full max-w-md border border-danger rounded-md shadow-2xl p-6 space-y-4">
              <div className="flex items-center gap-2 text-danger">
                <ExclamationTriangleIcon className="w-5 h-5 stroke-2" />
                <h3 className="font-heading font-bold text-lg uppercase tracking-tight">
                  Reject Acquisition
                </h3>
              </div>
              <p className="font-mono text-xs text-text-muted uppercase tracking-widest leading-relaxed">
                Rejecting <strong className="text-text-main">{rejectingProject.title}</strong>. Provide the compliance reason recorded on audit trail:
              </p>
              <textarea
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                rows={4}
                placeholder="Enter rejection reason..."
                className="w-full bg-background border border-border rounded-md p-3 font-mono text-xs text-text-main focus:outline-none focus:border-danger resize-none"
              />
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setRejectingProject(null);
                    setRejectReason("");
                  }}
                  disabled={processingId === rejectingProject.id}
                  className="px-5 py-2.5 bg-background border border-border rounded-md font-mono text-xs font-bold tracking-widest uppercase text-text-main hover:bg-gray-50 disabled:opacity-50"
                >
                  CANCEL
                </button>
                <button
                  type="button"
                  onClick={() => handleAction(rejectingProject.id, 'reject', rejectReason)}
                  disabled={processingId === rejectingProject.id || !rejectReason.trim()}
                  className="px-5 py-2.5 bg-danger text-white rounded-md font-mono text-xs font-bold tracking-widest uppercase hover:bg-danger/90 disabled:opacity-50"
                >
                  {processingId === rejectingProject.id ? "REJECTING..." : "CONFIRM_REJECTION"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Temporary Funding Section */}
        <div className="mb-12 bg-surface rounded-md p-6 border-2 border-primary/30 shadow-[4px_4px_0px_0px_rgba(59,130,246,0.1)]">
          <div className="flex items-center gap-2 mb-4">
            <TrophyIcon className="w-6 h-6 text-primary" />
            <h3 className="font-bold text-text-main font-heading text-base sm:text-lg uppercase tracking-tight break-all sm:break-normal">
              <span className="text-primary">[</span> QUICK_FUND_TEST_WALLET <span className="text-primary">]</span>
            </h3>
          </div>
          <p className="text-text-muted font-mono text-xs mb-6 uppercase tracking-widest leading-relaxed">
            Send POL directly from the main Admin wallet to any test wallet. Useful for giving testnet gas to suppliers.
          </p>
          
          <form 
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.target as HTMLFormElement;
              const addr = form.walletAddress.value;
              const amt = form.amount.value;
              const btn = form.submitBtn as HTMLButtonElement;
              
              btn.disabled = true;
              btn.innerText = "SENDING...";
              
              try {
                const res = await fetch('/api/admin/fund-wallet', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ recipientAddress: addr, amount: amt })
                });
                const data = await res.json();
                if (data.success) {
                  console.log(`Success! TX Hash: ${data.hash}`);
                  form.reset();
                } else {
                  console.log(`Error: ${data.error}`);
                }
              } catch (err) {
                console.log("Network error");
              } finally {
                btn.disabled = false;
                btn.innerText = "SEND POL";
              }
            }}
            className="flex flex-col md:flex-row gap-4"
          >
            <input 
              type="text" 
              name="walletAddress" 
              placeholder="Test Wallet Address (0x...)" 
              required 
              className="flex-1 bg-background border border-border rounded-md p-3 text-sm font-mono text-text-main focus:outline-none focus:border-primary"
            />
            <input 
              type="number" 
              name="amount" 
              placeholder="Amount (e.g. 3)" 
              step="0.1"
              required 
              className="w-full md:w-32 bg-background border border-border rounded-md p-3 text-sm font-mono text-text-main focus:outline-none focus:border-primary"
            />
            <button 
              name="submitBtn"
              type="submit" 
              className="px-6 py-3 bg-primary text-white rounded-md font-mono text-xs font-bold tracking-widest uppercase hover:bg-primary-hover transition-colors shadow-sm"
            >
              SEND POL
            </button>
          </form>
        </div>

        {/* Analytics Section */}
        <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
          <h2 className="text-xl font-bold text-text-main font-heading tracking-tight uppercase">
            <span className="text-primary">[</span> ACTIVITY_ANALYTICS <span className="text-primary">]</span>
          </h2>
          <span className="w-fit px-3 py-1 bg-primary/10 text-primary border border-primary/20 rounded-md font-mono text-xs font-bold tracking-widest uppercase">
            Last 30 Days
          </span>
        </div>

        {analytics.length > 0 ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-12">
            {/* Line Chart: Users */}
            <div className="bg-surface rounded-md p-6 border-2 border-border shadow-[4px_4px_0px_0px_rgba(0,0,0,0.05)] dark:shadow-[4px_4px_0px_0px_rgba(255,255,255,0.02)] transition-all hover:-translate-y-1 hover:shadow-[6px_6px_0px_0px_rgba(0,0,0,0.1)] dark:hover:shadow-[6px_6px_0px_0px_rgba(255,255,255,0.05)]">
              <h3 className="font-bold text-text-main font-heading text-lg mb-6 uppercase tracking-tight">
                <span className="text-primary">[</span> Entity_Registrations <span className="text-primary">]</span>
              </h3>
              <div className="h-[300px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={analytics} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id="colorUsers" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.5} />
                        <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="#333" strokeDasharray="3 3" vertical={false} opacity={0.3} />
                    <XAxis
                      dataKey="date"
                      stroke="#888"
                      tick={{ fontFamily: 'monospace', fontSize: 10, fill: '#888' }}
                      tickLine={false}
                      axisLine={false}
                      tickMargin={10}
                      minTickGap={20}
                    />
                    <YAxis
                      stroke="#888"
                      tick={{ fontFamily: 'monospace', fontSize: 10, fill: '#888' }}
                      tickLine={false}
                      axisLine={false}
                      allowDecimals={false}
                    />
                    <Tooltip content={<BrutalistTooltip />} cursor={{ stroke: '#555', strokeWidth: 1, strokeDasharray: '4 4' }} />
                    <Area
                      type="monotone"
                      dataKey="users"
                      name="New Entities"
                      stroke="#3b82f6"
                      strokeWidth={3}
                      fillOpacity={1}
                      fill="url(#colorUsers)"
                      activeDot={{ r: 6, strokeWidth: 0, fill: '#3b82f6', style: { filter: 'drop-shadow(0px 0px 4px #3b82f6)' } }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Area Chart: Acquisitions vs Bids */}
            <div className="bg-surface rounded-md p-6 border-2 border-border shadow-[4px_4px_0px_0px_rgba(0,0,0,0.05)] dark:shadow-[4px_4px_0px_0px_rgba(255,255,255,0.02)] transition-all hover:-translate-y-1 hover:shadow-[6px_6px_0px_0px_rgba(0,0,0,0.1)] dark:hover:shadow-[6px_6px_0px_0px_rgba(255,255,255,0.05)]">
              <h3 className="font-bold text-text-main font-heading text-lg mb-6 uppercase tracking-tight">
                <span className="text-primary">[</span> Platform_Activity <span className="text-primary">]</span>
              </h3>
              <div className="h-[300px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={analytics} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id="colorAcquisitions" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.5} />
                        <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="colorBids" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.5} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="#333" strokeDasharray="3 3" vertical={false} opacity={0.3} />
                    <XAxis
                      dataKey="date"
                      stroke="#888"
                      tick={{ fontFamily: 'monospace', fontSize: 10, fill: '#888' }}
                      tickLine={false}
                      axisLine={false}
                      tickMargin={10}
                      minTickGap={20}
                    />
                    <YAxis
                      stroke="#888"
                      tick={{ fontFamily: 'monospace', fontSize: 10, fill: '#888' }}
                      tickLine={false}
                      axisLine={false}
                      allowDecimals={false}
                    />
                    <Tooltip content={<BrutalistTooltip />} cursor={{ stroke: '#555', strokeWidth: 1, strokeDasharray: '4 4' }} />
                    <Legend wrapperStyle={{ paddingTop: '20px', fontFamily: 'monospace', fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.1em' }} />
                    <Area
                      type="monotone"
                      dataKey="acquisitions"
                      name="RFPs Created"
                      fill="url(#colorAcquisitions)"
                      stroke="#8b5cf6"
                      strokeWidth={3}
                      fillOpacity={1}
                      activeDot={{ r: 6, strokeWidth: 0, fill: '#8b5cf6', style: { filter: 'drop-shadow(0px 0px 4px #8b5cf6)' } }}
                    />
                    <Area
                      type="monotone"
                      dataKey="bids"
                      name="Bids Submitted"
                      fill="url(#colorBids)"
                      stroke="#10b981"
                      strokeWidth={3}
                      fillOpacity={1}
                      activeDot={{ r: 6, strokeWidth: 0, fill: '#10b981', style: { filter: 'drop-shadow(0px 0px 4px #10b981)' } }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        ) : (
          <div className="mb-12 h-[300px] bg-surface rounded-md border border-border flex items-center justify-center">
            <span className="text-text-muted font-mono text-xs uppercase tracking-widest">No analytics data available</span>
          </div>
        )}



      </div>
    </RoleGuard>
  );
}

