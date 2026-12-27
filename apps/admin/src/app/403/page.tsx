import { Alert } from "@plantivo/ui";
import Link from "next/link";

export default function ConsoleForbiddenPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F1F5F9] p-4">
      <div className="flex w-full max-w-md flex-col gap-4 rounded-xl border border-slate-300 bg-white p-6 shadow-xs">
        <h1 className="text-lg font-semibold text-slate-900">Control Plane Access Denied (403)</h1>
        <Alert variant="danger">
          Your platform account does not possess the required control plane permission for this
          action.
        </Alert>
        <div className="flex gap-2">
          <Link
            href="/dashboard"
            className="inline-flex h-9 items-center justify-center rounded-md bg-[#0B1725] px-4 text-xs font-medium text-white"
          >
            Control Plane Home
          </Link>
          <Link
            href="/login"
            className="inline-flex h-9 items-center justify-center rounded-md border border-slate-300 px-4 text-xs font-medium text-slate-900"
          >
            Sign In
          </Link>
        </div>
      </div>
    </div>
  );
}
