import React, { Suspense } from "react";
import { notFound } from "next/navigation";
import { isDevPreviewAllowed } from "@/lib/topup-params";
import DevTopUpPreviewClient from "./PreviewClient";

export const dynamic = "force-dynamic";

export default function DevTopUpPreviewPage() {
  if (!isDevPreviewAllowed()) {
    notFound();
  }

  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <DevTopUpPreviewClient />
    </Suspense>
  );
}
