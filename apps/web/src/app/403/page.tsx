import { Alert } from "@plantivo/ui";
import Link from "next/link";

export default function ForbiddenPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--plantivo-background)] p-4">
      <div className="flex w-full max-w-md flex-col gap-4 rounded-xl border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] p-6 shadow-xs">
        <h1 className="text-lg font-semibold text-[var(--plantivo-text-primary)]">
          Access Denied (403)
        </h1>
        <Alert variant="danger">
          You do not have the required permissions or active license entitlement for this workspace
          resource.
        </Alert>
        <div className="flex gap-2">
          <Link
            href="/dashboard"
            className="inline-flex h-9 items-center justify-center rounded-md bg-[var(--plantivo-primary)] px-4 text-xs font-medium text-white"
          >
            Back to Workspace
          </Link>
          <Link
            href="/login"
            className="inline-flex h-9 items-center justify-center rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-4 text-xs font-medium text-[var(--plantivo-text-primary)]"
          >
            Sign In
          </Link>
        </div>
      </div>
    </div>
  );
}
