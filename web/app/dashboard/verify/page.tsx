"use client";

import { useState, useRef } from "react";
import { useProfile } from "@/contexts/ProfileContext";
import { createClient } from "@/utils/supabase/client";
import { validateUploadFile } from "@/lib/file-validation";
import { usePrivy } from "@privy-io/react-auth";
import {
  CheckBadgeIcon,
  CloudArrowUpIcon,
  DocumentTextIcon,
  ExclamationCircleIcon,
  ArrowLeftIcon
} from "@heroicons/react/24/outline";
import Image from "next/image";
import { useRouter } from "next/navigation";

export default function VerifyPage() {
  const router = useRouter();
  const { profile } = useProfile();
  const { user } = usePrivy();
  const supabase = createClient();
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<{ text: string; type: "error" | "success" } | null>(null);

  // Document states
  const [primaryId, setPrimaryId] = useState<File | null>(null);
  const [selfie, setSelfie] = useState<File | null>(null);
  const [dtiSec, setDtiSec] = useState<File | null>(null);
  const [bir2303, setBir2303] = useState<File | null>(null);
  const [mayorsPermit, setMayorsPermit] = useState<File | null>(null);

  const isCompany = profile?.entity_type === "company" || profile?.entity_type === "institution";

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !user?.id) return;
    
    setUploading(true);
    setMessage(null);

    try {
      const validateDoc = async (file: File | null, docType: string) => {
        if (!file) return;
        const validation = await validateUploadFile(file, "kyc");
        if (!validation.ok) {
          throw new Error(`${docType}: ${validation.error || "Invalid KYC file"}`);
        }
      };

      const uploadDoc = async (file: File | null, docType: string) => {
        if (!file) return;
        const fileExt = file.name.split('.').pop();
        const filePath = `${user.id}/${docType}-${Date.now()}.${fileExt}`;
        
        // Upload to storage
        const { error: uploadError } = await supabase.storage
          .from("kyc_documents")
          .upload(filePath, file);
          
        if (uploadError) throw uploadError;

        // Save reference to DB
        const { error: dbError } = await supabase
          .from("verification_documents")
          .insert({
            profile_id: user.id,
            document_type: docType,
            file_path: filePath
          });
          
        if (dbError) throw dbError;
      };

      if (isCompany) {
        if (!dtiSec || !bir2303 || !mayorsPermit) throw new Error("Please upload all company documents");
        await validateDoc(dtiSec, "dti_sec");
        await validateDoc(bir2303, "bir_2303");
        await validateDoc(mayorsPermit, "mayors_permit");
        await uploadDoc(dtiSec, "dti_sec");
        await uploadDoc(bir2303, "bir_2303");
        await uploadDoc(mayorsPermit, "mayors_permit");
      } else {
        if (!primaryId || !selfie) throw new Error("Please upload all required individual documents");
        await validateDoc(primaryId, "primary_id");
        await validateDoc(selfie, "selfie");
        await uploadDoc(primaryId, "primary_id");
        await uploadDoc(selfie, "selfie");
      }

      // Update profile status
      const { error: profileError } = await supabase
        .from("profiles")
        .update({ verification_status: "pending" })
        .eq("id", user.id);

      if (profileError) throw profileError;

      setMessage({ text: "Documents submitted successfully! Pending admin approval.", type: "success" });
    } catch (error: any) {
      console.error(error);
      setMessage({ text: error.message || "Failed to submit documents", type: "error" });
    } finally {
      setUploading(false);
    }
  };

  const status = profile?.verification_status || "unverified";

  return (
    <div className="py-6 px-4 md:py-10 md:px-8 max-w-6xl mx-auto w-full space-y-8">
      <div className="mb-8">
        <button 
          onClick={() => router.back()}
          className="inline-flex items-center gap-2 text-xs font-mono font-bold tracking-widest uppercase text-text-muted hover:text-text-main transition-colors mb-6"
        >
          <ArrowLeftIcon className="w-4 h-4 stroke-2" /> BACK_TO_OVERVIEW
        </button>
        <h1 className="text-3xl font-heading font-bold tracking-tight text-text-main mb-2 flex items-start sm:items-center gap-3 uppercase break-all sm:break-normal">
          <CheckBadgeIcon className="w-8 h-8 text-primary shrink-0 mt-1 sm:mt-0" />
          <span><span className="text-primary">[</span> IDENTITY_VERIFICATION <span className="text-primary">]</span></span>
        </h1>
        <p className="text-text-muted font-mono text-sm tracking-wide">
          Upload your documents to get the Verified Badge and build reputation on BlockBid.
        </p>
      </div>

      {status === "verified" && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-md p-6 flex flex-col items-center justify-center text-center space-y-4 shadow-sm">
          <div className="w-28 h-28 flex items-center justify-center">
            <Image src="/verified-badge.png" alt="Verified Badge" width={112} height={112} className="object-contain drop-shadow-md" />
          </div>
          <div>
            <h2 className="text-xl font-heading font-bold text-emerald-800 mb-1 uppercase tracking-tight">You are Verified</h2>
            <p className="text-emerald-700/80 font-mono text-xs tracking-widest uppercase">Your Identity Soulbound Token (SBT) is active.</p>
          </div>
        </div>
      )}

      {status === "pending" && (
        <div className="bg-amber-50 border border-amber-200 rounded-md p-6 flex flex-col items-center justify-center text-center space-y-4 shadow-sm">
          <div className="w-16 h-16 bg-amber-100 rounded-full flex items-center justify-center border border-amber-200">
            <DocumentTextIcon className="w-8 h-8 text-amber-600" />
          </div>
          <div>
            <h2 className="text-xl font-heading font-bold text-amber-800 mb-1 uppercase tracking-tight">Verification Pending</h2>
            <p className="text-amber-700/80 font-mono text-xs tracking-widest uppercase">Our admins are reviewing your documents. Please check back later.</p>
          </div>
        </div>
      )}

      {status === "unverified" || status === "rejected" ? (
        <div className="bg-surface border border-border rounded-md shadow-sm overflow-hidden">
          {status === "rejected" && (
            <div className="bg-red-50 border-b border-red-200 p-4 flex items-start gap-3">
              <ExclamationCircleIcon className="w-6 h-6 text-red-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-red-800">Previous Request Rejected</h3>
                <p className="text-sm text-red-700/80 mt-1">Please ensure your documents are clear and valid, then try again.</p>
              </div>
            </div>
          )}
          
          <form onSubmit={handleUpload} className="p-6 md:p-8 space-y-8">
            <div className="space-y-6">
              <h3 className="text-lg font-heading font-bold text-text-main border-b border-border pb-2 uppercase tracking-tight">
                {isCompany ? "Company Verification (KYB)" : "Individual Verification (KYC)"}
              </h3>
              
              {isCompany ? (
                <>
                  <FileUpload label="DTI / SEC Registration" onChange={setDtiSec} file={dtiSec} />
                  <FileUpload label="BIR Form 2303" onChange={setBir2303} file={bir2303} />
                  <FileUpload label="Mayor's Permit" onChange={setMayorsPermit} file={mayorsPermit} />
                </>
              ) : (
                <>
                  <FileUpload label="Primary Government ID (Philsys / Passport)" onChange={setPrimaryId} file={primaryId} />
                  <FileUpload label="Selfie with ID (Liveness Verification)" onChange={setSelfie} file={selfie} />
                </>
              )}
            </div>

            {message && (
              <div className={`p-4 rounded-md text-sm font-mono tracking-wide ${message.type === 'error' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'}`}>
                {message.text}
              </div>
            )}

            <button
              type="submit"
              disabled={uploading}
              className="w-full relative overflow-hidden group bg-primary hover:bg-primary-hover text-white font-mono text-sm font-bold tracking-widest uppercase py-3.5 px-6 rounded-md transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed flex justify-center items-center gap-2"
            >
              <div className="absolute inset-0 w-full h-full bg-gradient-to-r from-transparent via-white/20 to-transparent -translate-x-full group-hover:animate-[shimmer_1.5s_infinite]" />
              {uploading ? (
                <>
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  UPLOADING...
                </>
              ) : (
                <>
                  <CloudArrowUpIcon className="w-5 h-5" />
                  SUBMIT_DOCUMENTS
                </>
              )}
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}

function FileUpload({ label, file, onChange }: { label: string, file: File | null, onChange: (f: File | null) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  
  return (
    <div className="space-y-2">
      <label className="block text-sm font-heading font-bold text-text-main">{label}</label>
      <div 
        onClick={() => inputRef.current?.click()}
        className={`border border-dashed rounded-md p-6 flex flex-col items-center justify-center cursor-pointer transition-all duration-200 group ${
          file ? 'border-primary bg-primary/5' : 'border-border bg-gray-50 hover:border-primary/50 hover:bg-gray-100'
        }`}
      >
        {file ? (
          <div className="text-center space-y-2">
            <div className="w-12 h-12 bg-primary/10 text-primary rounded-full flex items-center justify-center mx-auto">
              <DocumentTextIcon className="w-6 h-6" />
            </div>
            <p className="text-sm font-mono font-bold text-primary truncate max-w-xs">{file.name}</p>
          </div>
        ) : (
          <div className="text-center space-y-2">
            <div className="w-12 h-12 bg-white border border-border text-text-muted rounded-full flex items-center justify-center mx-auto group-hover:scale-110 transition-transform">
              <CloudArrowUpIcon className="w-6 h-6" />
            </div>
            <p className="text-sm font-heading text-text-main">Click to upload or drag and drop</p>
            <p className="text-xs font-mono text-text-muted uppercase tracking-widest">PDF, JPG, PNG up to 10MB</p>
          </div>
        )}
      </div>
      <input 
        type="file" 
        className="hidden" 
        ref={inputRef} 
        onChange={(e) => onChange(e.target.files?.[0] || null)}
        accept=".pdf,.jpg,.jpeg,.png"
      />
    </div>
  );
}
