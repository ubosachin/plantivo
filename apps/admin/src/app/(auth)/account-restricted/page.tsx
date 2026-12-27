import { Alert } from "@plantivo/ui";
import Link from "next/link";

import { ConsoleAuthFrame } from "../../../components/auth/console-auth-frame";

export default function ConsoleAccountRestrictedPage() {
  return (
    <ConsoleAuthFrame
      title="Operator Access Restricted"
      description="This platform administration identity is suspended, inactive, or temporarily restricted."
    >
      <div className="flex flex-col gap-4">
        <Alert variant="danger" title="Control Plane Access Blocked">
          Contact a Plantivo Platform Owner or security administrator if you require assistance.
        </Alert>
        <Link
          href="/login"
          className="inline-flex h-10 w-full items-center justify-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-900 hover:bg-slate-50"
        >
          Return to Sign In
        </Link>
      </div>
    </ConsoleAuthFrame>
  );
}
