"use client";

import { Alert } from "@plantivo/ui";
import Link from "next/link";

import { CustomerAuthFrame } from "../../../components/auth/customer-auth-frame";
import { usePublicTenantBranding } from "../../../hooks/use-tenant-auth";

export default function SubscriptionExpiredPage() {
  const { data: brandingData } = usePublicTenantBranding();

  return (
    <CustomerAuthFrame
      brandingData={brandingData}
      cardTitle="Subscription attention required"
      cardDescription="Your organization's Plantivo subscription is currently expired or awaiting renewal."
    >
      <div className="flex flex-col gap-4">
        <Alert
          variant="warning"
          title="Business Modules Temporarily Restricted"
          data-testid="subscription-expired-alert"
        >
          Existing company and operational records remain safely preserved. Please contact your
          organization administrator to restore active subscription access.
        </Alert>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/settings/security"
            className="inline-flex h-9 items-center justify-center rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-4 text-xs font-medium text-[var(--plantivo-text-primary)] hover:bg-slate-50"
          >
            Account Security Settings
          </Link>
          <Link
            href="/login"
            className="inline-flex h-9 items-center justify-center rounded-md bg-[var(--plantivo-primary)] px-4 text-xs font-medium text-white hover:bg-[var(--plantivo-primary-hover)]"
          >
            Return to Sign In
          </Link>
        </div>
      </div>
    </CustomerAuthFrame>
  );
}
