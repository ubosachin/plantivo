"use client";

import { Alert, LoadingIndicator, mapSafeAuthErrorMessage } from "@plantivo/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";

import { CustomerAuthFrame } from "../../../../components/auth/customer-auth-frame";
import {
  getTenantApiClient,
  navigateWithTenantAuthStep,
  usePublicTenantBranding,
} from "../../../../hooks/use-tenant-auth";

export default function CustomerHandoffPage() {
  const router = useRouter();
  const { data: brandingData } = usePublicTenantBranding();
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const startedRef = React.useRef(false);

  React.useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    async function exchange() {
      const hash = window.location.hash;
      window.history.replaceState(null, "", window.location.pathname + window.location.search);

      const params = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
      const handoffToken = params.get("handoff");
      if (!handoffToken) {
        await Promise.resolve();
        setErrorMessage("Cross-domain workspace handoff token is missing or expired.");
        return;
      }

      try {
        const res = await getTenantApiClient().tenantAuth.exchangeHandoff({ handoffToken });
        navigateWithTenantAuthStep(res.data, router);
      } catch (err) {
        setErrorMessage(mapSafeAuthErrorMessage(err));
      }
    }

    void exchange();
  }, [router]);

  return (
    <CustomerAuthFrame
      brandingData={brandingData}
      cardTitle="Completing workspace transfer"
      cardDescription="Establishing an isolated session for your selected organization host."
      footer={
        <div className="text-xs">
          <Link
            href="/login"
            className="font-medium text-[var(--plantivo-primary)] hover:underline"
          >
            Sign In Directly
          </Link>
        </div>
      }
    >
      {errorMessage ? (
        <Alert variant="danger" title="Handoff Unsuccessful">
          {errorMessage}
        </Alert>
      ) : (
        <LoadingIndicator label="Verifying destination workspace authorization..." />
      )}
    </CustomerAuthFrame>
  );
}
