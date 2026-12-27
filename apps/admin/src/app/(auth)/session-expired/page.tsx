import { Alert } from "@plantivo/ui";
import Link from "next/link";

import { ConsoleAuthFrame } from "../../../components/auth/console-auth-frame";

export default function ConsoleSessionExpiredPage() {
  return (
    <ConsoleAuthFrame
      title="Control Plane Session Ended"
      description="Your Plantivo Console session expired due to inactivity or remote device revocation."
    >
      <div className="flex flex-col gap-4">
        <Alert variant="warning" title="Re-authentication Required">
          Sign in with your platform credentials and MFA authenticator to resume control plane
          access.
        </Alert>
        <Link
          href="/login"
          className="inline-flex h-10 w-full items-center justify-center rounded-md bg-[#0B1725] px-4 text-sm font-medium text-white hover:bg-[#122437]"
        >
          Return to Operator Sign In
        </Link>
      </div>
    </ConsoleAuthFrame>
  );
}
