"use client";

import { Alert } from "@plantivo/ui";
import Link from "next/link";

import { CustomerAuthFrame } from "../../../components/auth/customer-auth-frame";
import { usePublicTenantBranding } from "../../../hooks/use-tenant-auth";

export default function CustomerSessionExpiredPage() {
  const { data: brandingData } = usePublicTenantBranding();

  return (
    <CustomerAuthFrame
      brandingData={brandingData}
      cardTitle="Your session has ended"
      cardDescription="For workspace security, your session expired or was signed out from another device."
    >
      <div className="flex flex-col gap-4">
        <Alert
          variant="warning"
          title="Re-authentication Required"
          data-testid="session-expired-alert"
        >
          Sign in again to resume work inside your authorized company workspace.
        </Alert>
        <Link
          href="/login"
          data-testid="session-expired-signin-link"
          className="inline-flex h-10 w-full items-center justify-center rounded-md bg-[var(--plantivo-primary)] px-4 text-sm font-medium text-white shadow-xs transition-colors hover:bg-[var(--plantivo-primary-hover)]"
        >
          Sign In Again
        </Link>
      </div>
    </CustomerAuthFrame>
  );
}
