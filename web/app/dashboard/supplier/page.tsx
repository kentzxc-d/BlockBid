"use client";

import { usePrivy } from "@privy-io/react-auth";
import Link from "next/link";
import Image from "next/image";
import { useState, useEffect } from "react";
import { 
  BuildingOfficeIcon, 
  AcademicCapIcon, 
  UserGroupIcon, 
  ArrowRightIcon, 
  CheckCircleIcon, 
  ClockIcon,
  DocumentChartBarIcon,
  TrophyIcon,
  CheckBadgeIcon,
  XCircleIcon
} from "@heroicons/react/24/outline";
import TopBidsCarousel from "@/components/TopBidsCarousel";
import LocationModal from "@/components/LocationModal";
import RoleGuard from "@/components/RoleGuard";
import { useProfile } from "@/contexts/ProfileContext";
import WalletBanner from "@/components/WalletBanner";

export default function UserDashboard() {
  const { user, ready, getAccessToken } = usePrivy();
  const { profile, loadingProfile, refreshProfile } = useProfile();
  const [location, setLocation] = useState<string | null>(null);
  const [isLocationModalOpen, setIsLocationModalOpen] = useState(false);
  const [activeSolicitations, setActiveSolicitations] = useState<any[]>([]);
  const [myBids, setMyBids] = useState<any[]>([]);
  const [allMyBidProjectIds, setAllMyBidProjectIds] = useState<string[]>([]);
  const [wonBidsCount, setWonBidsCount] = useState(0);
  const [greeting, setGreeting] = useState("WELCOME BACK");
  const [currentTime, setCurrentTime] = useState("");
  const [blockHeight, setBlockHeight] = useState(18239012);

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      const hour = now.getHours();
      setGreeting(hour < 12 ? "GOOD MORNING" : hour < 18 ? "GOOD AFTERNOON" : "GOOD EVENING");
      setCurrentTime(now.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    };
    
    updateTime();
    const interval = setInterval(updateTime, 1000);
    
    const blockInterval = setInterval(() => {
      setBlockHeight(prev => prev + 1);
    }, 12000);
    
    return () => {
      clearInterval(interval);
      clearInterval(blockInterval);
    };
  }, []);

  useEffect(() => {
    if (ready && user && !loadingProfile && profile) {
      if (profile.location) {
        setLocation(profile.location);
      }

      // Fetch open solicitations
      fetch('/api/acquisitions?filter=open')
        .then(res => res.json())
        .then(data => {
          if (data.projects) setActiveSolicitations(data.projects.slice(0, 3));
        });

      // Fetch user's bids (authenticated)
      getAccessToken()
        .then((token) =>
          fetch(`/api/bids?supplier_id=${user.id}`, {
            headers: token ? { Authorization: `Bearer ${token}` } : {}
          })
        )
        .then(res => res.json())
        .then(data => {
          if (data.bids) {
            const mappedBids = data.bids.map((b: any) => {
              if (b.projects?.status === 'awarded' && b.status === 'submitted') {
                return { ...b, status: 'lost' };
              }
              return b;
            });
            setMyBids(mappedBids.slice(0, 3));
            setAllMyBidProjectIds(mappedBids.map((b: any) => b.project_id));
            const wonBids = mappedBids.filter((b: any) => b.status === 'won').length;
            setWonBidsCount(wonBids);
          }
        });
    }
  }, [user, ready, loadingProfile, profile]);

  const handleSaveLocation = async (newLocation: string) => {
    setLocation(newLocation);
    if (user) {
      const token = await getAccessToken();
      await fetch('/api/user/profile', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ id: user.id, location: newLocation })
      });
      await refreshProfile();
    }
  };

  return (
    <RoleGuard allowedRoles={["supplier"]}>
      <div className="py-6 px-4 md:py-10 md:px-8 max-w-6xl mx-auto w-full space-y-8">
      
      {/* Top Bids Carousel */}
      <TopBidsCarousel 
        location={location} 
        onOpenLocationModal={() => setIsLocationModalOpen(true)} 
      />

      <LocationModal 
        isOpen={isLocationModalOpen} 
        onClose={() => setIsLocationModalOpen(false)} 
        onSave={handleSaveLocation} 
      />

      {/* Page Header */}
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-text-main font-heading tracking-tight uppercase mb-2">
          <span className="text-primary">[</span> SUPPLIER_WORKSPACE <span className="text-primary">]</span>
        </h1>
        <p className="text-sm font-mono font-bold text-text-muted tracking-widest uppercase">Opportunities_&_Bids</p>
      </div>

      {/* Greeting Card */}
      <WalletBanner />

      {profile?.verification_status !== 'verified' && profile?.verification_status !== 'pending' && (
        <div className="bg-surface relative overflow-hidden border border-primary/30 rounded-none p-6 flex flex-col md:flex-row items-center justify-between gap-6 mb-8 shadow-sm">
          {/* Subtle Background Accent */}
          <div className="absolute top-0 right-0 w-64 h-64 bg-primary/5 rounded-none blur-3xl -translate-y-1/2 translate-x-1/3 pointer-events-none" />
          
          <div className="flex items-center gap-4 relative z-10">
            <div className="p-3 bg-primary/10 text-primary rounded-none shrink-0 border border-primary/20">
              <CheckBadgeIcon className="w-8 h-8" />
            </div>
            <div>
              <h3 className="font-heading font-bold text-text-main text-lg mb-0.5">Account Verification Required</h3>
              <p className="text-text-muted font-body text-sm">Submit your Class A documents to unlock bidding capabilities.</p>
            </div>
          </div>
          <Link href="/dashboard/settings?tab=verification" className="relative z-10 shrink-0 px-6 py-3 bg-secondary hover:bg-secondary-hover text-white hover:text-primary font-heading text-sm font-semibold rounded-md transition-all shadow-md hover:shadow-lg hover:-translate-y-0.5">
            Verify Account
          </Link>
        </div>
      )}

      {/* Quick Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12">
        <div className="bg-surface rounded-none p-6 border border-border flex items-center gap-5 hover:bg-gray-50 transition-colors">
          <div className="p-3 border border-border bg-gray-50 rounded-none">
            <DocumentChartBarIcon className="w-8 h-8 text-text-main" />
          </div>
          <div>
            <h3 className="text-text-muted font-mono text-xs font-bold tracking-widest uppercase mb-1">Total Bids</h3>
            <p className="text-3xl font-heading font-bold text-text-main">{myBids.length > 0 ? myBids.length : '0'}</p>
          </div>
        </div>
        <div className="bg-surface rounded-none p-6 border border-border flex items-center gap-5 hover:bg-gray-50 transition-colors">
          <div className="p-3 border border-border bg-gray-50 rounded-none">
            <TrophyIcon className="w-8 h-8 text-primary" />
          </div>
          <div>
            <h3 className="text-text-muted font-mono text-xs font-bold tracking-widest uppercase mb-1">Won Contracts</h3>
            <p className="text-3xl font-heading font-bold text-text-main">{myBids.filter(b => b.status === 'won').length}</p>
          </div>
        </div>
        <div className="bg-surface rounded-none p-6 border border-border flex items-center gap-5 hover:bg-gray-50 transition-colors">
          <div className="p-3 border border-border bg-gray-50 rounded-none">
            <ClockIcon className="w-8 h-8 text-text-main" />
          </div>
          <div>
            <h3 className="text-text-muted font-mono text-xs font-bold tracking-widest uppercase mb-1">Pending Eval</h3>
            <p className="text-3xl font-heading font-bold text-text-main">{myBids.filter(b => b.status === 'submitted').length}</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Main Content Area (Active Solicitations) */}
        <div className="lg:col-span-2 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-border pb-4 gap-4">
            <h2 className="text-xl md:text-2xl font-bold text-text-main font-heading tracking-tight uppercase break-all sm:break-normal">
              <span className="text-primary">[</span> ACTIVE_ACQUISITIONS <span className="text-primary">]</span>
            </h2>
            <Link href="/dashboard/acquisitions" className="text-xs font-mono font-bold tracking-widest text-text-muted hover:text-text-main flex items-center gap-2 transition-colors uppercase shrink-0">
              View All <ArrowRightIcon className="w-4 h-4 stroke-2" />
            </Link>
          </div>
          
          <div className="grid gap-4">
            {activeSolicitations.map((solicitation) => {
              const daysLeft = Math.max(0, Math.ceil((new Date(solicitation.deadline).getTime() - new Date().getTime()) / (1000 * 3600 * 24)));
              return (
              <div key={solicitation.id} className="bg-surface rounded-none p-5 border border-border flex items-center justify-between group hover:border-text-main transition-colors">
                <div className="flex items-center gap-4">
                  <div className="p-2 border border-border bg-gray-50 rounded-none group-hover:bg-primary/10 transition-colors">
                    <DocumentChartBarIcon className="w-5 h-5 text-text-main group-hover:text-primary transition-colors" />
                  </div>
                  <div>
                    <h3 className="font-bold text-text-main font-heading group-hover:text-primary transition-colors tracking-tight text-sm">
                      {solicitation.title}
                    </h3>
                    <div className="flex items-center gap-3 mt-1 text-[10px] font-mono text-text-muted uppercase tracking-wider">
                      <span className="flex items-center gap-1">
                        <AcademicCapIcon className="w-3 h-3" />
                        General
                      </span>
                    </div>
                  </div>
                </div>
                <div className="text-right">
                  <p className="font-mono text-xs font-bold text-text-main mb-1 uppercase tracking-widest">
                    T-{daysLeft} Days
                  </p>
                  {solicitation.requestor_id === user?.id ? (
                    <span className="inline-flex items-center justify-center gap-1 px-4 py-1.5 bg-background border border-border text-text-muted font-mono text-[10px] font-bold tracking-widest rounded-md uppercase cursor-not-allowed">
                      YOUR_ACQUISITION
                    </span>
                  ) : allMyBidProjectIds.includes(solicitation.id) ? (
                    <span className="inline-flex items-center justify-center gap-1 px-4 py-1.5 bg-background border border-border text-text-muted font-mono text-[10px] font-bold tracking-widest rounded-md uppercase cursor-not-allowed">
                      ALREADY_BID
                    </span>
                  ) : (
                    <Link 
                      href={`/dashboard/acquisitions/${solicitation.id}/bid`}
                      className="inline-flex items-center justify-center gap-1 px-4 py-1.5 bg-secondary text-white font-mono text-[10px] font-bold tracking-widest rounded-md transition-all shadow-sm hover:bg-secondary-hover hover:text-primary hover:shadow-md hover:-translate-y-0.5 uppercase"
                    >
                      SUBMIT_BID <ArrowRightIcon className="w-3 h-3 stroke-2" />
                    </Link>
                  )}
                </div>
              </div>
            )})}
          </div>
        </div>

        {/* Sidebar (My Bids) */}
        <div className="space-y-6">
          <div className="border-b border-border pb-4">
            <h2 className="text-xl font-bold text-text-main font-heading tracking-tight uppercase">
              <span className="text-primary">[</span> RECENT_BIDS <span className="text-primary">]</span>
            </h2>
          </div>
          
          <div className="bg-surface rounded-none border border-border flex flex-col overflow-hidden">
            <div className="space-y-4">
            {myBids.map((bid) => (
              <div key={bid.id} className="bg-surface rounded-none p-5 border border-border">
                <div className="flex items-start justify-between mb-3 border-b border-border pb-3">
                  <div>
                    <span className="text-[10px] font-mono font-bold text-text-muted tracking-widest uppercase block mb-1">
                      {bid.id.substring(0, 8)}
                    </span>
                    <h3 className="font-bold text-text-main text-sm font-heading tracking-tight leading-tight">
                      {bid.projects?.title || "Unknown Project"}
                    </h3>
                  </div>
                  <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-none text-[10px] font-mono font-bold tracking-widest uppercase border ${
                    bid.status === "submitted" ? "bg-amber-500/10 text-amber-500 border-amber-500/20" : 
                    (bid.status === "won" ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/20" : "bg-red-500/10 text-red-500 border-red-500/20")
                  }`}>
                    {bid.status === "submitted" && <ClockIcon className="w-3 h-3 stroke-2" />}
                    {bid.status === "won" && <CheckCircleIcon className="w-3 h-3 stroke-2" />}
                    {bid.status !== "submitted" && bid.status !== "won" && <XCircleIcon className="w-3 h-3 stroke-2" />}
                    {bid.status}
                  </span>
                </div>
                <div className="flex items-center justify-between mt-2">
                  <p className="font-mono text-[10px] text-text-muted uppercase tracking-widest flex items-center gap-1.5">
                    <ClockIcon className="w-3 h-3" />
                    {new Date(bid.created_at).toLocaleDateString()}
                  </p>
                  <Link 
                    href="/dashboard/my-bids"
                    className="text-[10px] font-mono font-bold text-primary hover:text-text-main tracking-widest uppercase transition-colors"
                  >
                    VIEW_LEDGER →
                  </Link>
                </div>
              </div>
            ))}
            </div>
            <div className="p-4 border-t border-border bg-gray-50 text-center mt-auto">
              <Link href="/dashboard/my-bids" className="text-xs font-mono font-bold tracking-widest text-text-main hover:text-primary transition-colors flex items-center justify-center gap-2 uppercase">
                View_Ledger <ArrowRightIcon className="w-4 h-4 stroke-2" />
              </Link>
            </div>
          </div>
        </div>
      </div>
      </div>
    </RoleGuard>
  );
}

