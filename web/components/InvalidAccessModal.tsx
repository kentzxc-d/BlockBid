"use client";

import React from "react";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";

interface InvalidAccessModalProps {
  isOpen: boolean;
  onClose: () => void;
  message: string;
}

export default function InvalidAccessModal({
  isOpen,
  onClose,
  message,
}: InvalidAccessModalProps) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      tone="danger"
      size="sm"
      eyebrow="ACCESS DENIED"
      title="Permission Denied"
      bodyClassName="space-y-4"
      footer={
        <Button variant="danger-dark" onClick={onClose}>
          Close
        </Button>
      }
    >
      <p className="text-xs text-slate-300 leading-relaxed">{message}</p>
      <div className="bg-surface-deep border border-slate-800 rounded-md px-3.5 py-2.5 font-mono text-[11px] uppercase tracking-wider text-slate-400">
        Session Guard: Privy Wallet Verification
      </div>
    </Modal>
  );
}
