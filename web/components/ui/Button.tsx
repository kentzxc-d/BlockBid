"use client";

import React from "react";

export type ButtonVariant =
  | "gold"
  | "navy"
  | "navy-flat"
  | "outline"
  | "subtle"
  | "danger"
  | "danger-outline"
  | "success"
  | "dashed"
  | "gold-dark"
  | "outline-gold-dark"
  | "ghost-dark"
  | "danger-dark"
  | "success-dark";

export type ButtonSize = "sm" | "md" | "lg" | "icon";

const BASE =
  "inline-flex items-center justify-center gap-2 font-mono font-bold uppercase tracking-widest rounded-md border-[1.5px] transition-[transform,box-shadow,background-color,border-color,color] duration-150 whitespace-nowrap select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none active:translate-x-[2px] active:translate-y-[2px]";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  // Light-mode (parchment #F9F9F6 / white #FFFFFF) buttons
  gold:
    "bg-primary text-secondary border-secondary shadow-[3px_3px_0_0_#0B132B] hover:bg-primary-hover hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0_0_#0B132B] active:shadow-[1px_1px_0_0_#0B132B]",
  navy:
    "bg-secondary text-text-inverse border-secondary shadow-[3px_3px_0_0_#FACC15] hover:bg-secondary-hover hover:text-primary hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0_0_#FACC15] active:shadow-[1px_1px_0_0_#FACC15]",
  "navy-flat":
    "bg-secondary text-text-inverse border-secondary hover:bg-secondary-hover hover:text-primary active:translate-x-0 active:translate-y-0",
  outline:
    "bg-surface text-secondary border-secondary shadow-[2px_2px_0_0_rgba(11,19,43,0.14)] hover:bg-secondary hover:text-text-inverse hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[3px_3px_0_0_#FACC15] active:shadow-[1px_1px_0_0_#FACC15]",
  subtle:
    "bg-surface text-text-muted border-border hover:text-secondary hover:border-secondary hover:bg-background active:translate-x-0 active:translate-y-0",
  danger:
    "bg-danger-hover text-white border-secondary shadow-[3px_3px_0_0_#0B132B] hover:bg-red-700 hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0_0_#0B132B] active:shadow-[1px_1px_0_0_#0B132B]",
  "danger-outline":
    "bg-surface text-danger-hover border-danger-hover hover:bg-danger-hover hover:text-white active:translate-x-0 active:translate-y-0",
  success:
    "bg-success-hover text-white border-secondary shadow-[3px_3px_0_0_#0B132B] hover:bg-emerald-700 hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0_0_#0B132B] active:shadow-[1px_1px_0_0_#0B132B]",
  dashed:
    "bg-transparent text-text-muted border-dashed border-slate-400 hover:border-secondary hover:text-secondary hover:bg-primary/15 active:translate-x-0 active:translate-y-0",

  // Dark-mode (landing #0B1120 & dark modals #0B132B) buttons
  "gold-dark":
    "bg-primary text-secondary border-primary shadow-[4px_4px_0_0_rgba(250,204,21,0.32)] hover:bg-primary-light hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[5px_5px_0_0_rgba(250,204,21,0.45)] active:shadow-[1px_1px_0_0_rgba(250,204,21,0.35)] focus-visible:ring-offset-secondary",
  "outline-gold-dark":
    "bg-transparent text-primary border-primary/70 shadow-[4px_4px_0_0_rgba(250,204,21,0.14)] hover:bg-primary/10 hover:border-primary hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[5px_5px_0_0_rgba(250,204,21,0.28)] active:shadow-[1px_1px_0_0_rgba(250,204,21,0.18)] focus-visible:ring-offset-secondary",
  "ghost-dark":
    "bg-transparent text-slate-300 border-slate-700 hover:text-white hover:border-slate-400 hover:bg-white/5 active:translate-x-0 active:translate-y-0 focus-visible:ring-offset-secondary",
  "danger-dark":
    "bg-danger text-white border-danger shadow-[4px_4px_0_0_rgba(239,68,68,0.32)] hover:bg-danger-hover hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[5px_5px_0_0_rgba(239,68,68,0.45)] active:shadow-[1px_1px_0_0_rgba(239,68,68,0.35)] focus-visible:ring-offset-secondary",
  "success-dark":
    "bg-success text-emerald-950 border-success shadow-[4px_4px_0_0_rgba(16,185,129,0.32)] hover:bg-emerald-400 hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[5px_5px_0_0_rgba(16,185,129,0.45)] active:shadow-[1px_1px_0_0_rgba(16,185,129,0.35)] focus-visible:ring-offset-secondary",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "px-3.5 py-2 text-[11px]",
  md: "px-5 py-2.5 text-xs",
  lg: "px-6 py-3.5 text-xs",
  icon: "p-2 text-xs",
};

export function buttonClasses({
  variant = "navy",
  size = "md",
  fullWidth = false,
  className = "",
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
} = {}): string {
  return [
    BASE,
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    fullWidth ? "w-full" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      variant = "navy",
      size = "md",
      fullWidth = false,
      className = "",
      type = "button",
      ...props
    },
    ref
  ) {
    return (
      <button
        ref={ref}
        type={type}
        className={buttonClasses({ variant, size, fullWidth, className })}
        {...props}
      />
    );
  }
);

export default Button;
