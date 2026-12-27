"use client";

import { ErrorState } from "@plantivo/ui";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <ErrorState
        title="Plantivo Application Error"
        message={error.message || "An unexpected client error occurred."}
        onRetry={reset}
      />
    </div>
  );
}
