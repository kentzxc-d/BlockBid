"use client";

import React, { useEffect, useId } from "react";
import { XMarkIcon } from "@heroicons/react/24/outline";

export type ModalTone = "gold" | "danger" | "success" | "neutral";
export type ModalSize = "sm" | "md" | "lg" | "xl";

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  eyebrow: string;
  title: string;
  subtitle?: string;
  tone?: ModalTone;
  size?: ModalSize;
  dismissible?: boolean;
  showCloseButton?: boolean;
  footer?: React.ReactNode;
  children: React.ReactNode;
  bodyClassName?: string;
}

const TONE_STYLES: Record<
  ModalTone,
  {
    frame: string;
    eyebrow: string;
    divider: string;
    closeHover: string;
  }
> = {
  gold: {
    frame:
      "border-primary/85 shadow-[4px_4px_0_0_rgba(250,204,21,0.28),0_20px_40px_-12px_rgba(2,6,23,0.75)]",
    eyebrow: "text-primary",
    divider: "border-primary/20",
    closeHover: "hover:border-primary hover:text-primary",
  },
  danger: {
    frame:
      "border-danger/80 shadow-[4px_4px_0_0_rgba(239,68,68,0.28),0_20px_40px_-12px_rgba(2,6,23,0.75)]",
    eyebrow: "text-red-400",
    divider: "border-danger/20",
    closeHover: "hover:border-red-400 hover:text-red-400",
  },
  success: {
    frame:
      "border-success/80 shadow-[4px_4px_0_0_rgba(16,185,129,0.28),0_20px_40px_-12px_rgba(2,6,23,0.75)]",
    eyebrow: "text-emerald-400",
    divider: "border-success/20",
    closeHover: "hover:border-emerald-400 hover:text-emerald-400",
  },
  neutral: {
    frame:
      "border-slate-600 shadow-[4px_4px_0_0_rgba(100,116,139,0.28),0_20px_40px_-12px_rgba(2,6,23,0.75)]",
    eyebrow: "text-slate-300",
    divider: "border-slate-700",
    closeHover: "hover:border-white hover:text-white",
  },
};

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: "max-w-sm",
  md: "max-w-md",
  lg: "max-w-lg",
  xl: "max-w-2xl",
};

export default function Modal({
  isOpen,
  onClose,
  eyebrow,
  title,
  subtitle,
  tone = "gold",
  size = "md",
  dismissible = true,
  showCloseButton = true,
  footer,
  children,
  bodyClassName = "",
}: ModalProps) {
  const titleId = useId();

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && dismissible) {
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, dismissible, onClose]);

  if (!isOpen) return null;

  const styles = TONE_STYLES[tone];

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-secondary/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (dismissible && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className={`bg-secondary text-text-inverse border-[1.5px] rounded-md w-full ${SIZE_CLASSES[size]} ${styles.frame} overflow-hidden flex flex-col max-h-[90vh] animate-in fade-in zoom-in-95 duration-200`}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={`px-6 pt-5 pb-4 border-b ${styles.divider} flex items-start justify-between gap-4 shrink-0`}
        >
          <div className="space-y-1 min-w-0">
            <div
              className={`font-mono text-[11px] font-bold tracking-[0.16em] uppercase ${styles.eyebrow}`}
            >
              [ {eyebrow} ]
            </div>
            <h2
              id={titleId}
              className="font-heading text-lg font-bold text-white leading-snug"
            >
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-text-inverse-muted leading-relaxed">
                {subtitle}
              </p>
            )}
          </div>

          {showCloseButton && (
            <button
              type="button"
              onClick={onClose}
              disabled={!dismissible}
              aria-label="Close modal"
              className={`w-8 h-8 shrink-0 flex items-center justify-center border border-slate-700 text-slate-400 rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${styles.closeHover}`}
            >
              <XMarkIcon className="w-4 h-4 stroke-[2.4]" />
            </button>
          )}
        </div>

        <div
          className={`p-6 overflow-y-auto flex-1 text-sm text-slate-200 ${bodyClassName}`}
        >
          {children}
        </div>

        {footer && (
          <div
            className={`px-6 py-4 bg-surface-deep border-t ${styles.divider} flex flex-wrap items-center justify-end gap-3 shrink-0`}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
