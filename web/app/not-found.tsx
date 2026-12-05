"use client";

import { useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { ArrowLeftIcon } from "@heroicons/react/24/outline";
import Button from "@/components/ui/Button";

gsap.registerPlugin(useGSAP);

export default function NotFound() {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const monolithRef = useRef<HTMLButtonElement>(null);

  const quickXRef = useRef<gsap.QuickToFunc | null>(null);
  const quickYRef = useRef<gsap.QuickToFunc | null>(null);
  const quickRotXRef = useRef<gsap.QuickToFunc | null>(null);
  const quickRotYRef = useRef<gsap.QuickToFunc | null>(null);

  const router = useRouter();

  const { contextSafe } = useGSAP(
    () => {
      const mm = gsap.matchMedia();

      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.set(".nf-monolith", { opacity: 0, x: -24, scale: 0.96 });
        gsap.set(".nf-crosshair", { opacity: 0, scale: 0.5 });
        gsap.set(".nf-digit", { opacity: 0, y: 24 });
        gsap.set(".nf-copy", { opacity: 0, y: 18 });

        const tl = gsap.timeline({
          defaults: { duration: 0.6, ease: "power3.out" },
        });

        tl.addLabel("monolith", 0)
          .to(".nf-monolith", { opacity: 1, x: 0, scale: 1, duration: 0.65 }, "monolith")
          .to(
            ".nf-crosshair",
            { opacity: 1, scale: 1, stagger: 0.05, duration: 0.35 },
            "monolith+=0.2"
          )
          .to(
            ".nf-digit",
            {
              opacity: 1,
              y: 0,
              stagger: 0.09,
              duration: 0.55,
              ease: "back.out(1.4)",
            },
            "monolith+=0.22"
          )
          .addLabel("copy", "monolith+=0.25")
          .to(
            ".nf-copy",
            { opacity: 1, y: 0, stagger: 0.09, duration: 0.55 },
            "copy"
          );

        // Continuous laser scanline across monolith
        gsap.fromTo(
          ".nf-scanline",
          { yPercent: -120 },
          {
            yPercent: 460,
            duration: 3.2,
            repeat: -1,
            ease: "sine.inOut",
          }
        );

        // Gentle zero-gravity float on center gold 0
        gsap.to(".nf-zero", {
          y: -8,
          rotation: -3,
          duration: 2.6,
          repeat: -1,
          yoyo: true,
          ease: "sine.inOut",
          delay: 0.75,
        });

        // 60fps pointer 3D tilt on monolith
        if (monolithRef.current) {
          gsap.set(monolithRef.current, { transformPerspective: 900 });
          quickXRef.current = gsap.quickTo(monolithRef.current, "x", {
            duration: 0.45,
            ease: "power3.out",
          });
          quickYRef.current = gsap.quickTo(monolithRef.current, "y", {
            duration: 0.45,
            ease: "power3.out",
          });
          quickRotXRef.current = gsap.quickTo(monolithRef.current, "rotationX", {
            duration: 0.45,
            ease: "power3.out",
          });
          quickRotYRef.current = gsap.quickTo(monolithRef.current, "rotationY", {
            duration: 0.45,
            ease: "power3.out",
          });
        }
      });

      mm.add("(prefers-reduced-motion: reduce)", () => {
        gsap.set([".nf-monolith", ".nf-crosshair", ".nf-digit", ".nf-copy"], {
          opacity: 1,
          x: 0,
          y: 0,
          scale: 1,
        });
      });
    },
    { scope: containerRef }
  );

  const handlePointerMove = contextSafe((e: React.PointerEvent<HTMLDivElement>) => {
    if (!stageRef.current || !quickXRef.current || !quickYRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width - 0.5;
    const relY = (e.clientY - rect.top) / rect.height - 0.5;
    quickXRef.current(relX * 14);
    quickYRef.current(relY * 10);
    quickRotYRef.current?.(relX * 10);
    quickRotXRef.current?.(-relY * 10);
  });

  const handlePointerLeave = contextSafe(() => {
    quickXRef.current?.(0);
    quickYRef.current?.(0);
    quickRotXRef.current?.(0);
    quickRotYRef.current?.(0);
  });

  const handleMonolithSnap = contextSafe(() => {
    if (!monolithRef.current) return;
    const tl = gsap.timeline();
    tl.to(monolithRef.current, { x: -5, rotation: -1.5, duration: 0.06, ease: "power2.inOut" })
      .to(monolithRef.current, { x: 5, rotation: 1.5, duration: 0.06, ease: "power2.inOut" })
      .to(monolithRef.current, { x: 0, rotation: 0, scale: 1.03, duration: 0.14, ease: "back.out(3)" })
      .to(monolithRef.current, { scale: 1, duration: 0.2, ease: "power2.out" });
  });

  const handleGoBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push("/");
    }
  };

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="min-h-screen bg-[#070D1F] text-text-inverse relative overflow-hidden flex flex-col"
      style={{
        backgroundImage:
          "radial-gradient(rgba(250, 204, 21, 0.14) 1px, transparent 0)",
        backgroundSize: "26px 26px",
      }}
    >
      {/* Subtle ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-1/3 -translate-x-1/2 -translate-y-1/2 w-[520px] h-[520px] rounded-full bg-primary/[0.06] blur-[130px]"
      />

      {/* Header matching Landing Page Logo Lockup */}
      <header className="w-full max-w-7xl mx-auto px-6 py-8 flex justify-between items-center z-10 relative">
        <Link href="/" className="flex items-center gap-2.5 cursor-pointer group">
          <span className="text-[1.75rem] font-normal tracking-tight text-white font-ichiji leading-none mt-1">
            block<span className="text-bb-gold">bid</span>
          </span>
        </Link>

        <span className="font-mono text-[11px] font-bold tracking-[0.16em] uppercase text-slate-400">
          [ 404 ]
        </span>
      </header>

      {/* Main Split Stage */}
      <main
        ref={stageRef}
        className="relative z-10 flex-1 flex items-center justify-center px-6 pb-16 pt-4"
      >
        <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-12 gap-10 md:gap-12 items-center">
          {/* Left: Interactive Ichiji 404 Monolith */}
          <div className="md:col-span-6 flex justify-center">
            <button
              ref={monolithRef}
              type="button"
              onClick={handleMonolithSnap}
              aria-label="404 monolith — click to pulse animation"
              className="nf-monolith relative w-full max-w-[330px] aspect-square bg-secondary border-[1.5px] border-primary/80 rounded-md shadow-[6px_6px_0_0_rgba(250,204,21,0.22),0_24px_48px_-12px_rgba(2,6,23,0.85)] overflow-hidden flex flex-col items-center justify-center cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {/* Continuous GSAP Laser Scanline */}
              <div
                aria-hidden="true"
                className="nf-scanline pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-transparent via-primary/20 to-transparent border-b border-primary/60"
              />

              {/* Corner Crosshairs */}
              <span aria-hidden="true" className="nf-crosshair absolute top-3.5 left-3.5 font-mono text-[11px] text-slate-500">+</span>
              <span aria-hidden="true" className="nf-crosshair absolute top-3.5 right-3.5 font-mono text-[11px] text-slate-500">+</span>
              <span aria-hidden="true" className="nf-crosshair absolute bottom-3.5 left-3.5 font-mono text-[11px] text-slate-500">+</span>
              <span aria-hidden="true" className="nf-crosshair absolute bottom-3.5 right-3.5 font-mono text-[11px] text-slate-500">+</span>

              <div className="font-mono text-[10px] font-bold tracking-[0.22em] uppercase text-red-400 mb-3">
                [ UNRESOLVED ]
              </div>

              <div className="font-ichiji font-normal text-[5.5rem] sm:text-[6.25rem] leading-none text-white tracking-tight inline-flex items-center">
                <span className="nf-digit inline-block">4</span>
                <span className="nf-digit nf-zero inline-block text-primary mx-0.5">0</span>
                <span className="nf-digit inline-block">4</span>
              </div>

              <div className="mt-5 flex items-center gap-2 font-mono text-[10px] font-bold tracking-[0.18em] text-slate-400 uppercase">
                <span className="w-1.5 h-1.5 rounded-full bg-danger animate-pulse" />
                No Record Found
              </div>
            </button>
          </div>

          {/* Right: Clean Copy + Single Safe Go Back CTA */}
          <div className="md:col-span-6 space-y-5 text-center md:text-left flex flex-col items-center md:items-start">
            <div className="nf-copy font-mono text-[11px] font-bold tracking-[0.18em] uppercase text-primary">
              [ PAGE NOT FOUND ]
            </div>

            <h1 className="nf-copy font-ichiji text-3xl sm:text-4xl font-normal text-white leading-tight tracking-tight">
              This page isn&apos;t available.
            </h1>

            <p className="nf-copy text-sm text-slate-300 leading-relaxed max-w-sm">
              The link you followed may be broken or the page may have moved.
              Head back to continue where you left off.
            </p>

            <div className="nf-copy pt-2 w-full sm:w-auto">
              <Button
                variant="gold-dark"
                size="lg"
                onClick={handleGoBack}
                className="w-full sm:w-auto px-8"
              >
                <ArrowLeftIcon className="w-4 h-4 stroke-2" />
                Go Back
              </Button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
