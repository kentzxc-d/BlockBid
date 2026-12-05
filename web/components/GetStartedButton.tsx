"use client";

import { usePrivy, useLogin } from "@privy-io/react-auth";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";

export default function GetStartedButton({
  variant = "gold",
}: {
  variant?: "gold" | "navy";
}) {
  const { authenticated } = usePrivy();
  const router = useRouter();

  const { login } = useLogin({
    onComplete: () => {
      const target = sessionStorage.getItem("targetRoute") || "/dashboard";
      router.push(target);
    },
  });

  const handleAuth = () => {
    if (authenticated) {
      router.push("/dashboard");
    } else {
      sessionStorage.setItem("targetRoute", "/dashboard");
      sessionStorage.setItem("loginIntent", "supplier");
      login();
    }
  };

  return (
    <Button
      onClick={handleAuth}
      id="nav-cta-btn"
      variant={variant === "gold" ? "gold-dark" : "navy"}
      size="sm"
      className="sm:px-5 sm:py-2.5 sm:text-xs"
    >
      Get Started
    </Button>
  );
}
