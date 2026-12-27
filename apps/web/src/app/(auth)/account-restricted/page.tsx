"use client";

import { Alert } from "@plantivo/ui";
import Link from "next/link";

import { CustomerAuthFrame } from "../../../components/auth/customer-auth-frame";
import { usePublicTenantBranding } from "../../../hooks/use-tenant-auth";

export default function CustomerAccountRestrictedPage() {
  const { data: brandingData } = usePublicTenantBranding();

  return (
    <CustomerAuthFrame
      brandingData={brandingData}
      cardTitle="Access currently restricted"
      cardDescription="This account or organization workspace cannot currently start a new session."
    >
      <div className="flex flex-col gap-4">
        <Alert
          variant="danger"
          title="Workspace Access Blocked"
          data-testid="account-restricted-alert"
        >
          Your account, organizational membership, or tenant workspace has been suspended or
          temporarily restricted. Contact your administrator for assistance.
        </Alert>
        <Link
          href="/login"
          className="inline-flex h-10 w-full items-center justify-center rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-4 text-sm font-medium text-[var(--plantivo-text-primary)] hover:bg-slate-50"
        >
          Return to Sign In
        </Link>
      </div>
    </CustomerAuthFrame>
  );
}
