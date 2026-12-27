"use client";

import type { EligibleTenantOption } from "@plantivo/contracts";
import { Alert, Badge, LoadingIndicator, mapSafeAuthErrorMessage } from "@plantivo/ui";
import { ArrowRight, Building2, Lock } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";

import { CustomerAuthFrame } from "../../../components/auth/customer-auth-frame";
import {
  clearTenantChallengeState,
  getTenantApiClient,
  loadTenantChallengeState,
  navigateWithTenantAuthStep,
  usePublicTenantBranding,
} from "../../../hooks/use-tenant-auth";

export default function SelectOrganizationPage() {
  const router = useRouter();
  const { data: brandingData } = usePublicTenantBranding();
  const [challengeToken, setChallengeToken] = React.useState<string | undefined>(undefined);
  const [orgs, setOrgs] = React.useState<EligibleTenantOption[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [submittingId, setSubmittingId] = React.useState<string | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    async function load() {
      await Promise.resolve();
      const stored = loadTenantChallengeState();
      const token = stored?.step.challengeToken;
      if (cancelled) return;
      setChallengeToken(token);

      if (stored?.step.organizations?.length) {
        setOrgs(stored.step.organizations);
        setLoading(false);
        return;
      }

      try {
        const res = await getTenantApiClient().tenantAuth.organizations(token);
        if (!cancelled) setOrgs(res.data.organizations);
      } catch (err) {
        if (!cancelled) setErrorMessage(mapSafeAuthErrorMessage(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSelect = async (org: EligibleTenantOption) => {
    if (!org.accessible) return;
    setErrorMessage(null);
    setSubmittingId(org.tenantId);
    try {
      const api = getTenantApiClient();
      const step = challengeToken
        ? (await api.tenantAuth.selectOrganization({ challengeToken, tenantId: org.tenantId })).data
        : (await api.tenantAuth.switchOrganization({ tenantId: org.tenantId })).data;
      navigateWithTenantAuthStep(step, router);
    } catch (err) {
      setErrorMessage(mapSafeAuthErrorMessage(err));
      setSubmittingId(null);
    }
  };

  return (
    <CustomerAuthFrame
      brandingData={brandingData}
      cardTitle="Select organization"
      cardDescription="Choose which authorized customer organization workspace you want to enter."
      footer={
        <div className="flex items-center justify-between text-xs">
          <button
            type="button"
            onClick={() => {
              clearTenantChallengeState();
              router.replace("/login");
            }}
            className="font-medium text-[var(--plantivo-primary)] hover:underline"
          >
            Sign in with another account
          </button>
          <Link href="/" className="text-[var(--plantivo-text-secondary)] hover:underline">
            Status
          </Link>
        </div>
      }
    >
      {errorMessage ? (
        <Alert variant="danger" className="mb-4">
          {errorMessage}
        </Alert>
      ) : null}

      {loading ? (
        <LoadingIndicator label="Loading eligible organizations..." />
      ) : orgs.length === 0 ? (
        <Alert variant="warning">
          No eligible organizations were found for this session. Return to Sign In.
        </Alert>
      ) : (
        <div className="flex flex-col gap-3">
          {orgs.map((org) => (
            <button
              key={org.tenantId}
              type="button"
              disabled={!org.accessible || submittingId !== null}
              onClick={() => void handleSelect(org)}
              data-testid={`org-card-${org.tenantCode}`}
              className="flex w-full items-center justify-between gap-3 rounded-lg border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] p-3.5 text-left transition-colors hover:border-[var(--plantivo-primary)] hover:bg-slate-50/80 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <div className="flex items-start gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-slate-100 text-[var(--plantivo-primary)]">
                  <Building2 className="size-4" />
                </div>
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-semibold text-[var(--plantivo-text-primary)]">
                      {org.displayName}
                    </span>
                    <Badge variant="neutral">{org.tenantCode}</Badge>
                  </div>
                  <p className="text-[11px] text-[var(--plantivo-text-secondary)]">
                    {org.roleSummary} · {org.companyCount}{" "}
                    {org.companyCount === 1 ? "company" : "companies"}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {org.mfaRequired ? <Badge variant="accent">MFA Required</Badge> : null}
                    {!org.accessible ? (
                      <Badge variant="danger">
                        <Lock className="size-3" />
                        {org.restrictionReason ?? org.status}
                      </Badge>
                    ) : (
                      <Badge variant="success">Available</Badge>
                    )}
                  </div>
                </div>
              </div>

              {submittingId === org.tenantId ? (
                <span className="text-xs font-medium text-[var(--plantivo-primary)]">
                  Opening...
                </span>
              ) : (
                <ArrowRight className="size-4 shrink-0 text-[var(--plantivo-text-secondary)]" />
              )}
            </button>
          ))}
        </div>
      )}
    </CustomerAuthFrame>
  );
}
