import React from "react";

interface IconProps {
  className?: string;
}

export function PesoSign({ className = "inline-block w-[0.76em] h-[0.86em] align-[-0.07em] mr-[0.08em]" }: IconProps) {
  return (
    <svg
      className={className}
      viewBox="0 0 18 20"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M5 17.5V2.5h5.2a4.4 4.4 0 0 1 0 8.8H5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <line
        x1="2.5"
        y1="5.7"
        x2="15.5"
        y2="5.7"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
      <line
        x1="2.5"
        y1="8.7"
        x2="15.5"
        y2="8.7"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function GcashLogo({ className = "w-6 h-5" }: IconProps) {
  return (
    <svg
      className={className}
      viewBox="0 0 64 52"
      fill="none"
      aria-label="GCash"
    >
      <path
        d="M39.5 11.2A18.5 18.5 0 1 0 39.5 40.8"
        stroke="#007DFE"
        strokeWidth="5.2"
        strokeLinecap="round"
      />
      <path
        d="M34.2 18.6A10.8 10.8 0 1 0 36.8 26.5H27.8"
        stroke="#002B9E"
        strokeWidth="5.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M46.5 18.5A16 16 0 0 1 46.5 33.5"
        stroke="#5BB5FF"
        strokeWidth="4.8"
        strokeLinecap="round"
      />
      <path
        d="M54.8 13.5A24 24 0 0 1 54.8 38.5"
        stroke="#5BB5FF"
        strokeWidth="4.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function MastercardBadge({ className = "h-5 w-8" }: IconProps) {
  return (
    <svg
      className={className}
      viewBox="0 0 36 22"
      fill="none"
      aria-label="Mastercard"
    >
      <rect width="36" height="22" rx="3" fill="#0B132B" />
      <circle cx="14.5" cy="11" r="6" fill="#EB001B" />
      <circle cx="21.5" cy="11" r="6" fill="#F79E1B" />
      <path d="M18 6.27a6 6 0 0 1 0 9.46 6 6 0 0 1 0-9.46Z" fill="#FF5F00" />
    </svg>
  );
}

export function VisaBadge({ className = "h-5 w-9" }: IconProps) {
  return (
    <svg
      className={className}
      viewBox="0 0 40 22"
      fill="none"
      aria-label="Visa"
    >
      <rect width="40" height="22" rx="3" fill="#1A1F71" />
      <text
        x="20"
        y="14.5"
        textAnchor="middle"
        fill="#FFFFFF"
        fontFamily="Arial, Helvetica, sans-serif"
        fontWeight="900"
        fontStyle="italic"
        fontSize="10.5"
        letterSpacing="0.5"
      >
        VISA
      </text>
    </svg>
  );
}

export function CvcCardIcon({ className = "w-5 h-5" }: IconProps) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      aria-hidden="true"
    >
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <line x1="2" y1="10" x2="22" y2="10" />
      <text
        x="15.5"
        y="16.5"
        textAnchor="middle"
        fill="currentColor"
        stroke="none"
        fontFamily="monospace"
        fontSize="6.5"
        fontWeight="700"
      >
        123
      </text>
    </svg>
  );
}
