"use client";

import React, { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { XMarkIcon } from "@heroicons/react/24/outline";
import {
  INVALID_ACCESS_EVENT,
  INVALID_PORTAL_ACCESS_MESSAGE,
  consumePendingInvalidAccessMessage,
} from "@/lib/portal-access";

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
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 transition-opacity"
      role="dialog"
      aria-modal="true"
      aria-labelledby="invalid-access-title"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[400px] p-8 bg-[#111113] border border-zinc-800/60 shadow-2xl text-white flex flex-col rounded-[24px]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
          className="absolute top-4 right-4 w-8 h-8 flex items-center justify-center text-zinc-400 hover:text-zinc-200 bg-[#222224] hover:bg-[#2c2c2f] rounded-full transition-colors"
        >
          <XMarkIcon className="w-4 h-4 stroke-[2.5]" />
        </button>

        <div className="flex flex-col flex-1 items-center justify-center mt-4">
          <h2
            id="invalid-access-title"
            className="text-[22px] font-semibold text-red-500 mb-3 font-body text-center"
          >
            Permission Denied
          </h2>
          <p className="text-[15px] text-zinc-400 font-body text-center leading-relaxed px-4 max-w-[300px]">
            {message || INVALID_PORTAL_ACCESS_MESSAGE}
          </p>
        </div>

        <div className="mt-auto pt-8 pb-2 flex justify-center opacity-70">
          <p className="text-[14px] text-zinc-500 font-body flex items-center gap-1.5">
            Protected by{" "}
            <span className="font-bold text-zinc-400 flex items-center gap-1">
              <span className="w-3.5 h-3.5 bg-zinc-400 rounded-full inline-block" />{" "}
              privy
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * Global host mounted once in Providers so role-mismatch rejections
 * triggered during login or /dashboard redirects always display reliably.
 */
export function InvalidAccessModalHost() {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);
  const [message, setMessage] = useState(INVALID_PORTAL_ACCESS_MESSAGE);

  useEffect(() => {
    const pending = consumePendingInvalidAccessMessage();
    if (pending) {
      setMessage(pending);
      setIsOpen(true);
    }
  }, [pathname]);

  useEffect(() => {
    const handleOpen = (event: Event) => {
      const custom = event as CustomEvent<{ message?: string }>;
      const nextMsg =
        consumePendingInvalidAccessMessage() ||
        custom.detail?.message ||
        INVALID_PORTAL_ACCESS_MESSAGE;
      setMessage(nextMsg);
      setIsOpen(true);
    };

    window.addEventListener(INVALID_ACCESS_EVENT, handleOpen);
    return () => window.removeEventListener(INVALID_ACCESS_EVENT, handleOpen);
  }, []);

  return (
    <InvalidAccessModal
      isOpen={isOpen}
      onClose={() => setIsOpen(false)}
      message={message}
    />
  );
}
