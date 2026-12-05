import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        primary: "#FACC15", /* Bright Gold */
        "primary-hover": "#EAB308",
        "primary-light": "#FDE047",
        secondary: "#0B132B", /* Midnight Navy */
        "secondary-hover": "#16264A",
        background: "#F9F9F6", /* Parchment White */
        surface: "#FFFFFF",
        "surface-inverse": "#111C38",
        "surface-deep": "#070D1F",
        "text-main": "#0B132B",
        "text-muted": "#4A5568",
        "text-inverse": "#F9F9F6",
        "text-inverse-muted": "#A0AEC0",
        border: "#CBD5E1",
        "border-inverse": "#1E293B",
        danger: "#EF4444",
        "danger-hover": "#DC2626",
        warning: "#F59E0B",
        success: "#10B981",
        "success-hover": "#059669",
        // Landing Page Specific Colors
        'bb-dark': '#0f172a',
        'bb-darker': '#020617',
        'bb-gold-light': '#fef08a',
        'bb-gold': '#facc15',
        'bb-gold-dark': '#eab308',
        'bb-card-bg': 'rgba(15, 23, 42, 0.6)',
        'bb-card-inner': 'rgba(30, 41, 59, 0.8)',
      },
      backgroundImage: {
        'gold-gradient': 'linear-gradient(to right, #fde047, #d97706)',
        'btn-gradient': 'linear-gradient(90deg, #fce7f3 0%, #fef3c7 50%, #fde047 100%)',
        'grid-pattern': 'linear-gradient(rgba(255, 255, 255, 0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(255, 255, 255, 0.04) 1px, transparent 1px)',
      },
      fontFamily: {
        heading: ["Outfit", "sans-serif"],
        body: ["Inter", "sans-serif"],
        mono: ["Fira Code", "monospace"],
        hexco: ["var(--font-hexco)", "sans-serif"],
        ichiji: ["var(--font-ichiji)", "sans-serif"],
      },
    },
  },
  plugins: [],
};
export default config;
