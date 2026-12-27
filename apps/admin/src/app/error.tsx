"use client";

import { ErrorState } from "@plantivo/ui";

export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <ErrorState
        title="Plantivo Console Error"
        message={error.message || "Unexpected platform console error."}
        onRetry={reset}
      />
    </div>
  );
}
