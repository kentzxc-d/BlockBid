"use client";

import { usePrivy, useLogin } from "@privy-io/react-auth";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Button from "@/components/ui/Button";

export default function HeroAuthButtons() {
  const router = useRouter();
  const { authenticated, ready } = usePrivy();
  const [targetRoute, setTargetRoute] = useState<string>("/dashboard");

  const { login } = useLogin({
    onComplete: () => {
      const target = sessionStorage.getItem('targetRoute') || '/dashboard';
      router.push(target);
    }
  });

  const handleBrowse = () => {
    if (!ready) return;
    if (authenticated) {
      router.push("/dashboard/acquisitions");
    } else {
      setTargetRoute("/dashboard/acquisitions");
      sessionStorage.setItem('targetRoute', '/dashboard/acquisitions');
      sessionStorage.setItem('loginIntent', 'supplier');
      login();
    }
  };

  const handleSupplier = () => {
    if (!ready) return;
    if (authenticated) {
      router.push("/dashboard");
    } else {
      setTargetRoute("/dashboard");
      sessionStorage.setItem('targetRoute', '/dashboard');
      sessionStorage.setItem('loginIntent', 'supplier');
      login();
    }
  };

  return (
    <div className="flex flex-col md:flex-row gap-4 justify-start">
      <Button
        onClick={handleBrowse}
        variant="gold-dark"
        size="lg"
        className="w-full md:w-auto"
      >
        Browse Solicitations
      </Button>
      <Button
        onClick={handleSupplier}
        variant="outline-gold-dark"
        size="lg"
        className="w-full md:w-auto"
      >
        Enter Supplier Portal
      </Button>
    </div>
  );
}

