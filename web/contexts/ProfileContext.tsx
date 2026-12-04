"use client";

import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { usePrivy } from "@privy-io/react-auth";

export interface UserProfile {
  id: string;
  privy_id: string;
  nickname: string;
  role: string;
  entity_type: string;
  wallet_address: string | null;
  avatar_url?: string | null;
  location?: string | null;
  contact_name?: string | null;
  contact_number?: string | null;
  verification_status?: "unverified" | "pending" | "verified" | "rejected";
  reputation_score?: number;
}

interface ProfileContextType {
  profile: UserProfile | null;
  adminData: any;
  supplierData: any;
  loadingProfile: boolean;
  refreshProfile: () => Promise<void>;
}

const ProfileContext = createContext<ProfileContextType>({
  profile: null,
  adminData: null,
  supplierData: null,
  loadingProfile: true,
  refreshProfile: async () => {},
});

export function ProfileProvider({ children }: { children: React.ReactNode }) {
  const { user, ready, authenticated, getAccessToken } = usePrivy();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);

  const [adminData, setAdminData] = useState<any>(null);
  const [supplierData, setSupplierData] = useState<any>(null);

  const fetchProfile = useCallback(async () => {
    if (!ready) return;
    
    if (ready && (!authenticated || !user)) {
      setProfile(null);
      setAdminData(null);
      setSupplierData(null);
      setLoadingProfile(false);
      return;
    }

    try {
      setLoadingProfile(true);
      const token = await getAccessToken();
      const res = await fetch(`/api/user/profile?id=${user!.id}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        const data = await res.json();
        if (data.profile) {
          setProfile(data.profile);
          
          // Pre-fetch admin data if user is an admin or ICT head
          if (data.profile.role === 'admin' || data.profile.role === 'ict_head') {
            try {
              const token = await getAccessToken();
              const authHeaders: HeadersInit = token ? { Authorization: `Bearer ${token}` } : {};
              const [statsRes, projectsRes, analyticsRes] = await Promise.all([
                fetch(`/api/admin/stats`, { headers: authHeaders }),
                fetch(`/api/admin/pending-projects`, { headers: authHeaders }),
                fetch(`/api/admin/analytics`, { headers: authHeaders })
              ]);
              
              const statsData = await statsRes.json();
              const pendingData = await projectsRes.json();
              const analyticsData = await analyticsRes.json();
              
              setAdminData({
                stats: statsData.success ? statsData.stats : null,
                pendingProjects: pendingData.success ? pendingData.projects : [],
                analytics: analyticsData.success ? analyticsData.data : []
              });
            } catch (adminErr) {
              console.error("Failed to pre-fetch admin data", adminErr);
              setAdminData({ stats: null, pendingProjects: [], analytics: [] });
            }
          }

          // Pre-fetch supplier data if user is a supplier
          if (data.profile.role === 'supplier') {
            try {
              const token = await getAccessToken();
              const bidsRes = await fetch(`/api/bids?supplier_id=${user!.id}`, {
                headers: token ? { Authorization: `Bearer ${token}` } : {}
              });
              const bidsData = await bidsRes.json();
              setSupplierData({
                bids: bidsData.bids || []
              });
            } catch (err) {
              console.error("Failed to pre-fetch supplier data", err);
              setSupplierData({ bids: [] });
            }
          }
        } else {
          setProfile(null);
        }
      } else {
        setProfile(null);
      }
    } catch (err) {
      console.error("Failed to fetch profile in context", err);
      setProfile(null);
    } finally {
      setLoadingProfile(false);
    }
  }, [ready, authenticated, user]);

  // Initial load
  useEffect(() => {
    fetchProfile();
  }, [fetchProfile]);

  return (
    <ProfileContext.Provider value={{ profile, adminData, supplierData, loadingProfile, refreshProfile: fetchProfile }}>
      {children}
    </ProfileContext.Provider>
  );
}

export function useProfile() {
  return useContext(ProfileContext);
}
