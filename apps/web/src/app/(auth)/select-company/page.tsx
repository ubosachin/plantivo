"use client";

import type { EligibleCompanyOption } from "@plantivo/contracts";
import { Alert, Badge, LoadingIndicator, mapSafeAuthErrorMessage } from "@plantivo/ui";
import { ArrowRight, Factory } from "lucide-react";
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

export default function SelectCompanyPage() {
  const router = useRouter();
  const { data: brandingData } = usePublicTenantBranding();
  const [challengeToken, setChallengeToken] = React.useState<string | undefined>(undefined);
  const [companies, setCompanies] = React.useState<EligibleCompanyOption[]>([]);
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

      if (stored?.step.companies?.length) {
        setCompanies(stored.step.companies);
        setLoading(false);
        return;
      }

      try {
        const res = await getTenantApiClient().tenantAuth.companies(token);
        if (!cancelled) setCompanies(res.data.companies);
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

  const handleSelect = async (company: EligibleCompanyOption) => {
    if (company.status !== "active") return;
    setErrorMessage(null);
    setSubmittingId(company.companyId);
    try {
      const api = getTenantApiClient();
      if (challengeToken) {
        const step = (
          await api.tenantAuth.selectCompany({ challengeToken, companyId: company.companyId })
        ).data;
        navigateWithTenantAuthStep(step, router);
        return;
      }
      await api.tenantAuth.switchCompany({ companyId: company.companyId });
      router.replace("/dashboard");
    } catch (err) {
      setErrorMessage(mapSafeAuthErrorMessage(err));
      setSubmittingId(null);
    }
  };

  return (
    <CustomerAuthFrame
      brandingData={brandingData}
      cardTitle="Select operating company"
      cardDescription="Choose the legal company context for your active workspace session."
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
            Cancel &amp; return to Sign In
          </button>
        </div>
      }
    >
      {errorMessage ? (
        <Alert variant="danger" className="mb-4">
          {errorMessage}
        </Alert>
      ) : null}

      {loading ? (
        <LoadingIndicator label="Loading authorized companies..." />
      ) : companies.length === 0 ? (
        <Alert variant="warning">
          No eligible active companies are assigned to your membership.
        </Alert>
      ) : (
        <div className="flex flex-col gap-3">
          {companies.map((company) => (
            <button
              key={company.companyId}
              type="button"
              disabled={company.status !== "active" || submittingId !== null}
              onClick={() => void handleSelect(company)}
              data-testid={`company-card-${company.companyCode}`}
              className="flex w-full items-center justify-between gap-3 rounded-lg border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] p-3.5 text-left transition-colors hover:border-[var(--plantivo-primary)] hover:bg-slate-50/80 disabled:opacity-60"
            >
              <div className="flex items-start gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-slate-100 text-[var(--plantivo-primary)]">
                  <Factory className="size-4" />
                </div>
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-semibold text-[var(--plantivo-text-primary)]">
                      {company.displayName}
                    </span>
                    <Badge variant="neutral">{company.companyCode}</Badge>
                  </div>
                  <p className="text-[11px] text-[var(--plantivo-text-secondary)]">
                    {company.legalName} · {company.roleSummary}
                  </p>
                  {company.plantSummary ? (
                    <p className="text-[11px] text-[var(--plantivo-text-secondary)]">
                      {company.plantSummary}
                    </p>
                  ) : null}
                </div>
              </div>
              <ArrowRight className="size-4 shrink-0 text-[var(--plantivo-text-secondary)]" />
            </button>
          ))}
        </div>
      )}
    </CustomerAuthFrame>
  );
}
