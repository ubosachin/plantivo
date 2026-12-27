"use client";

import type { BillingCycle, ProvisionTenantRequest } from "@plantivo/contracts";
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  PageHeader,
  StatusBadge,
  formatBytes,
} from "@plantivo/ui";
import { ArrowLeft, ArrowRight, CheckCircle2, ShieldAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";

import { getPlatformApiClient } from "../../hooks/use-platform-auth";
import { usePlansCatalog, useProvisionTenant } from "../../hooks/use-platform-console";
import { PermissionGuard } from "../layout/permission-guard";
import { useReauthDialog } from "../layout/reauth-context";

const STEPS = [
  "Organization Details",
  "Workspace Setup",
  "Subscription",
  "Initial Administrator",
  "Review & Confirm",
] as const;

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function ProvisionWizardView() {
  const router = useRouter();
  const reauth = useReauthDialog();
  const plansQuery = usePlansCatalog();
  const provisionMutation = useProvisionTenant();

  const [stepIdx, setStepIdx] = React.useState(0);
  const [idempotencyKey] = React.useState(() => `prov-${crypto.randomUUID()}`);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [availability, setAvailability] = React.useState<{
    slugAvailable: boolean;
    tenantCodeAvailable: boolean;
    subdomainAvailable: boolean;
    proposedHostname: string | null;
  } | null>(null);

  const [displayName, setDisplayName] = React.useState("");
  const [legalName, setLegalName] = React.useState("");
  const [tenantCode, setTenantCode] = React.useState("");
  const [slug, setSlug] = React.useState("");
  const [industry, setIndustry] = React.useState("Steel Fabrication");
  const [country, setCountry] = React.useState("India");
  const [defaultTimezone, setDefaultTimezone] = React.useState("Asia/Kolkata");
  const [defaultCurrency, setDefaultCurrency] = React.useState("INR");
  const [defaultLanguage, setDefaultLanguage] = React.useState("en");
  const [primaryContactEmail, setPrimaryContactEmail] = React.useState("");
  const [primaryContactPhone, setPrimaryContactPhone] = React.useState("");

  const [subdomainSlug, setSubdomainSlug] = React.useState("");
  const [initialCompanyName, setInitialCompanyName] = React.useState("");
  const [initialCompanyCode, setInitialCompanyCode] = React.useState("");
  const [organizationStatus, setOrganizationStatus] = React.useState<"TRIAL" | "ACTIVE">("TRIAL");

  const [planVersionId, setPlanVersionId] = React.useState("");
  const [subscriptionStatus, setSubscriptionStatus] = React.useState<"TRIALING" | "ACTIVE">(
    "TRIALING",
  );
  const [billingCycle, setBillingCycle] = React.useState<BillingCycle>("ANNUAL");
  const [periodEndDate, setPeriodEndDate] = React.useState(() => {
    const d = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    return d.toISOString().slice(0, 10);
  });

  const [initialAdminName, setInitialAdminName] = React.useState("");
  const [initialAdminEmail, setInitialAdminEmail] = React.useState("");
  const [initialAdminEmployeeCode, setInitialAdminEmployeeCode] = React.useState("EMP-001");
  const [initialAdminRole, setInitialAdminRole] = React.useState<"OWNER" | "ADMIN">("OWNER");
  const [sendInvitation, setSendInvitation] = React.useState(true);

  const plans = plansQuery.data ?? [];
  const defaultPlan = plans.find((p) => p.planCode === "STARTER") ?? plans[0];
  const defaultPlanVersionId =
    (defaultPlan?.versions.find((v) => v.status === "ACTIVE") ?? defaultPlan?.versions[0])
      ?.planVersionId ?? "";
  const effectivePlanVersionId = planVersionId || defaultPlanVersionId;

  async function checkAvailabilityNow(nextSlug: string, nextCode: string, nextSub: string) {
    if (!nextSlug && !nextCode && !nextSub) return;
    try {
      const api = getPlatformApiClient();
      const res = await api.platformConsole.checkTenantAvailability({
        ...(nextSlug ? { slug: nextSlug } : {}),
        ...(nextCode ? { tenantCode: nextCode } : {}),
        ...(nextSub ? { subdomainSlug: nextSub } : {}),
      });
      setAvailability(res.data);
    } catch {
      // Ignore transient availability lookup errors
    }
  }

  function handleNameChange(val: string) {
    setDisplayName(val);
    const derived = slugify(val);
    if (!slug || slug === slugify(displayName)) {
      setSlug(derived);
      if (!subdomainSlug || subdomainSlug === slugify(displayName)) {
        setSubdomainSlug(derived);
      }
    }
    if (!initialCompanyName || initialCompanyName === displayName) {
      setInitialCompanyName(val);
    }
  }

  const selectedPlanVersion = plans
    .flatMap((p) => p.versions.map((v) => ({ plan: p, version: v })))
    .find((item) => item.version.planVersionId === effectivePlanVersionId);

  function buildPayload(): ProvisionTenantRequest {
    const endIso = new Date(`${periodEndDate}T23:59:59.000Z`).toISOString();
    return {
      idempotencyKey,
      displayName: displayName.trim(),
      ...(legalName.trim() ? { legalName: legalName.trim() } : {}),
      tenantCode: tenantCode.trim().toUpperCase(),
      slug: slug.trim().toLowerCase(),
      industry: industry.trim(),
      ...(country.trim() ? { country: country.trim() } : {}),
      defaultTimezone: defaultTimezone.trim(),
      defaultCurrency: defaultCurrency.trim().toUpperCase(),
      defaultLanguage: defaultLanguage.trim(),
      primaryContactEmail: primaryContactEmail.trim(),
      ...(primaryContactPhone.trim() ? { primaryContactPhone: primaryContactPhone.trim() } : {}),
      subdomainSlug: subdomainSlug.trim().toLowerCase(),
      initialCompanyName: initialCompanyName.trim(),
      initialCompanyCode: initialCompanyCode.trim().toUpperCase(),
      organizationStatus,
      planVersionId: effectivePlanVersionId,
      subscriptionStatus,
      billingCycle,
      ...(subscriptionStatus === "TRIALING" ? { trialEndsAt: endIso } : {}),
      periodEnd: endIso,
      initialAdminName: initialAdminName.trim(),
      initialAdminEmail: initialAdminEmail.trim(),
      initialAdminEmployeeCode: initialAdminEmployeeCode.trim().toUpperCase(),
      initialAdminRole,
      sendInvitation,
    };
  }

  async function submitProvision() {
    setErrorMsg(null);
    try {
      const result = await provisionMutation.mutateAsync(buildPayload());
      router.push(`/organizations/${result.tenantId}`);
    } catch (err) {
      const msg = reauth.handleMutationError(err, () => {
        void submitProvision();
      });
      setErrorMsg(msg);
    }
  }

  return (
    <PermissionGuard permission="platform.tenants.create">
      <div className="space-y-6">
        <PageHeader
          eyebrow="Customer Management · Provisioning"
          title="Provision New Organization"
          description="Create a tenant organization, legal company, workspace subdomain, versioned subscription, and client administrator activation invite in one atomic transaction."
          testId="provision-wizard-heading"
          actions={
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => router.push("/organizations")}
            >
              <ArrowLeft className="size-3.5" />
              Back to Directory
            </Button>
          }
        />

        {/* Stepper Bar */}
        <div className="grid gap-2 sm:grid-cols-5">
          {STEPS.map((label, idx) => {
            const active = idx === stepIdx;
            const completed = idx < stepIdx;
            return (
              <button
                key={label}
                type="button"
                onClick={() => idx < stepIdx && setStepIdx(idx)}
                className={`flex items-center gap-2 rounded-md border px-3 py-2 text-left text-xs font-medium transition-colors ${
                  active
                    ? "border-[var(--plantivo-accent)] bg-[var(--plantivo-accent)]/10 text-[var(--plantivo-text-primary)]"
                    : completed
                      ? "border-[var(--plantivo-success)]/40 bg-[var(--plantivo-surface)] text-[var(--plantivo-success)]"
                      : "border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] text-[var(--plantivo-text-secondary)]"
                }`}
              >
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full border border-current text-[10px]">
                  {completed ? <CheckCircle2 className="size-3.5" /> : idx + 1}
                </span>
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </div>

        {errorMsg ? <Alert variant="danger">{errorMsg}</Alert> : null}

        <Card>
          <CardHeader>
            <CardTitle>
              Step {stepIdx + 1}: {STEPS[stepIdx]}
            </CardTitle>
            <CardDescription>
              Zero hardcoded customer data; tenant administrator activates via email invitation
              without preset console passwords.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {stepIdx === 0 ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="prov-display-name">Organization Display Name</Label>
                  <Input
                    id="prov-display-name"
                    value={displayName}
                    onChange={(e) => handleNameChange(e.target.value)}
                    placeholder="Apex Steel Fabrication"
                    data-testid="prov-display-name"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prov-legal-name">Legal Name (optional)</Label>
                  <Input
                    id="prov-legal-name"
                    value={legalName}
                    onChange={(e) => setLegalName(e.target.value)}
                    placeholder="Apex Steel Fabrication Pvt. Ltd."
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prov-tenant-code">Tenant Code</Label>
                  <Input
                    id="prov-tenant-code"
                    value={tenantCode}
                    onChange={(e) => setTenantCode(e.target.value.toUpperCase())}
                    onBlur={() => void checkAvailabilityNow(slug, tenantCode, subdomainSlug)}
                    placeholder="APEX-STEEL"
                    data-testid="prov-tenant-code"
                  />
                  {availability && !availability.tenantCodeAvailable ? (
                    <p className="text-[11px] text-[var(--plantivo-danger)]">
                      Tenant code is already registered.
                    </p>
                  ) : null}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prov-slug">Organization Slug</Label>
                  <Input
                    id="prov-slug"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value.toLowerCase())}
                    onBlur={() => void checkAvailabilityNow(slug, tenantCode, subdomainSlug)}
                    placeholder="apex-steel"
                    data-testid="prov-slug"
                  />
                  {availability && !availability.slugAvailable ? (
                    <p className="text-[11px] text-[var(--plantivo-danger)]">
                      Slug is reserved or unavailable.
                    </p>
                  ) : null}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prov-industry">Industry Vertical</Label>
                  <select
                    id="prov-industry"
                    value={industry}
                    onChange={(e) => setIndustry(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-sm"
                  >
                    <option value="Steel Fabrication">Steel Fabrication</option>
                    <option value="Pre-Engineered Buildings">Pre-Engineered Buildings</option>
                    <option value="Manufacturing">Manufacturing</option>
                    <option value="Industrial Construction">Industrial Construction</option>
                    <option value="Sandwich Panel Manufacturing">
                      Sandwich Panel Manufacturing
                    </option>
                    <option value="Modular Construction">Modular Construction</option>
                    <option value="Trading">Trading</option>
                    <option value="Warehousing">Warehousing</option>
                    <option value="Distribution">Distribution</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prov-country">Country</Label>
                  <Input
                    id="prov-country"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prov-contact-email">Primary Administrative Email</Label>
                  <Input
                    id="prov-contact-email"
                    type="email"
                    value={primaryContactEmail}
                    onChange={(e) => setPrimaryContactEmail(e.target.value)}
                    placeholder="admin@apex-demo.test"
                    data-testid="prov-contact-email"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prov-contact-phone">Administrative Phone (optional)</Label>
                  <Input
                    id="prov-contact-phone"
                    value={primaryContactPhone}
                    onChange={(e) => setPrimaryContactPhone(e.target.value)}
                    placeholder="+91-000-000-0000"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prov-timezone">Timezone</Label>
                  <Input
                    id="prov-timezone"
                    value={defaultTimezone}
                    onChange={(e) => setDefaultTimezone(e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="prov-currency">Currency</Label>
                    <Input
                      id="prov-currency"
                      value={defaultCurrency}
                      maxLength={3}
                      onChange={(e) => setDefaultCurrency(e.target.value.toUpperCase())}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="prov-language">Language</Label>
                    <Input
                      id="prov-language"
                      value={defaultLanguage}
                      onChange={(e) => setDefaultLanguage(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            ) : null}

            {stepIdx === 1 ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="prov-subdomain">Proposed Workspace Subdomain</Label>
                  <div className="flex items-center gap-2">
                    <Input
                      id="prov-subdomain"
                      value={subdomainSlug}
                      onChange={(e) => setSubdomainSlug(e.target.value.toLowerCase())}
                      onBlur={() => void checkAvailabilityNow(slug, tenantCode, subdomainSlug)}
                      placeholder="apex-steel"
                      data-testid="prov-subdomain"
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => void checkAvailabilityNow(slug, tenantCode, subdomainSlug)}
                    >
                      Check Availability
                    </Button>
                  </div>
                  {availability?.proposedHostname ? (
                    <p
                      className={`text-xs ${
                        availability.subdomainAvailable
                          ? "text-[var(--plantivo-success)]"
                          : "text-[var(--plantivo-danger)]"
                      }`}
                    >
                      {availability.proposedHostname} —{" "}
                      {availability.subdomainAvailable
                        ? "Available for immediate verification"
                        : "Hostname reserved or already claimed"}
                    </p>
                  ) : null}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prov-company-name">Initial Legal Company Name</Label>
                  <Input
                    id="prov-company-name"
                    value={initialCompanyName}
                    onChange={(e) => setInitialCompanyName(e.target.value)}
                    data-testid="prov-company-name"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prov-company-code">Initial Company Code</Label>
                  <Input
                    id="prov-company-code"
                    value={initialCompanyCode}
                    onChange={(e) => setInitialCompanyCode(e.target.value.toUpperCase())}
                    placeholder="APEX-CO-1"
                    data-testid="prov-company-code"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prov-org-status">Initial Workspace Lifecycle Status</Label>
                  <select
                    id="prov-org-status"
                    value={organizationStatus}
                    onChange={(e) => {
                      const next = e.target.value as "TRIAL" | "ACTIVE";
                      setOrganizationStatus(next);
                      setSubscriptionStatus(next === "TRIAL" ? "TRIALING" : "ACTIVE");
                    }}
                    className="flex h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-sm"
                  >
                    <option value="TRIAL">TRIAL</option>
                    <option value="ACTIVE">ACTIVE</option>
                  </select>
                </div>
              </div>
            ) : null}

            {stepIdx === 2 ? (
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="prov-plan-version">Contractual Plan & Version</Label>
                    <select
                      id="prov-plan-version"
                      value={effectivePlanVersionId}
                      onChange={(e) => setPlanVersionId(e.target.value)}
                      className="flex h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-sm"
                      data-testid="prov-plan-version"
                    >
                      {plans.map((plan) =>
                        plan.versions.map((ver) => (
                          <option key={ver.planVersionId} value={ver.planVersionId}>
                            {plan.name} (v{ver.version} · {ver.status})
                          </option>
                        )),
                      )}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="prov-sub-status">Subscription State</Label>
                    <select
                      id="prov-sub-status"
                      value={subscriptionStatus}
                      onChange={(e) =>
                        setSubscriptionStatus(e.target.value as "TRIALING" | "ACTIVE")
                      }
                      className="flex h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-sm"
                    >
                      <option value="TRIALING">TRIALING</option>
                      <option value="ACTIVE">ACTIVE</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="prov-billing-cycle">Billing Cycle</Label>
                    <select
                      id="prov-billing-cycle"
                      value={billingCycle}
                      onChange={(e) => setBillingCycle(e.target.value as BillingCycle)}
                      className="flex h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-sm"
                    >
                      <option value="ANNUAL">Annual</option>
                      <option value="MONTHLY">Monthly</option>
                      <option value="CUSTOM">Custom Agreement</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="prov-period-end">Period / Trial End Date</Label>
                    <Input
                      id="prov-period-end"
                      type="date"
                      value={periodEndDate}
                      onChange={(e) => setPeriodEndDate(e.target.value)}
                    />
                  </div>
                </div>

                {selectedPlanVersion ? (
                  <div className="grid gap-4 rounded-lg border border-[var(--plantivo-border)] bg-[var(--plantivo-surface-elevated)] p-4 sm:grid-cols-2">
                    <div>
                      <p className="mb-2 text-xs font-semibold">Included Plan Modules</p>
                      <div className="flex flex-wrap gap-1.5">
                        {selectedPlanVersion.version.moduleCodes.map((code) => (
                          <StatusBadge key={code} status="AVAILABLE" label={code} />
                        ))}
                      </div>
                    </div>
                    <div>
                      <p className="mb-2 text-xs font-semibold">Default Plan Resource Quotas</p>
                      <ul className="space-y-1 text-xs text-[var(--plantivo-text-secondary)]">
                        {selectedPlanVersion.version.limits.map((l) => (
                          <li key={l.resourceType} className="flex justify-between">
                            <span>{l.resourceType}</span>
                            <span className="font-mono font-medium text-[var(--plantivo-text-primary)]">
                              {l.isUnlimited
                                ? "Unlimited"
                                : l.resourceType === "STORAGE_BYTES"
                                  ? formatBytes(l.limitValue)
                                  : l.limitValue}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {stepIdx === 3 ? (
              <div className="space-y-4">
                <Alert variant="info">
                  For security isolation, Plantivo never asks platform staff to create client
                  passwords. The initial administrator completes password creation and mandatory MFA
                  enrollment via signed invitation link.
                </Alert>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="prov-admin-name">Administrator Full Name</Label>
                    <Input
                      id="prov-admin-name"
                      value={initialAdminName}
                      onChange={(e) => setInitialAdminName(e.target.value)}
                      data-testid="prov-admin-name"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="prov-admin-email">Official Email Address</Label>
                    <Input
                      id="prov-admin-email"
                      type="email"
                      value={initialAdminEmail}
                      onChange={(e) => setInitialAdminEmail(e.target.value)}
                      data-testid="prov-admin-email"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="prov-admin-emp">Employee Identifier</Label>
                    <Input
                      id="prov-admin-emp"
                      value={initialAdminEmployeeCode}
                      onChange={(e) => setInitialAdminEmployeeCode(e.target.value.toUpperCase())}
                      data-testid="prov-admin-emp"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="prov-admin-role">Initial Role</Label>
                    <select
                      id="prov-admin-role"
                      value={initialAdminRole}
                      onChange={(e) => setInitialAdminRole(e.target.value as "OWNER" | "ADMIN")}
                      className="flex h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-sm"
                    >
                      <option value="OWNER">Tenant Owner</option>
                      <option value="ADMIN">Tenant Administrator</option>
                    </select>
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={sendInvitation}
                    onChange={(e) => setSendInvitation(e.target.checked)}
                  />
                  <span>Dispatch activation invitation email upon transaction commit</span>
                </label>
              </div>
            ) : null}

            {stepIdx === 4 ? (
              <div className="space-y-4 text-xs">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5 rounded-md border border-[var(--plantivo-border)] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">Organization Identity</span>
                      <button
                        type="button"
                        onClick={() => setStepIdx(0)}
                        className="text-[var(--plantivo-accent)] hover:underline"
                      >
                        Edit
                      </button>
                    </div>
                    <p>
                      Name: <strong>{displayName}</strong> ({tenantCode})
                    </p>
                    <p>
                      Slug: <span className="font-mono">{slug}</span> · Industry: {industry}
                    </p>
                    <p>Contact: {primaryContactEmail}</p>
                  </div>
                  <div className="space-y-1.5 rounded-md border border-[var(--plantivo-border)] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">Workspace & Company</span>
                      <button
                        type="button"
                        onClick={() => setStepIdx(1)}
                        className="text-[var(--plantivo-accent)] hover:underline"
                      >
                        Edit
                      </button>
                    </div>
                    <p>
                      Subdomain slug: <span className="font-mono">{subdomainSlug}</span>
                    </p>
                    <p>
                      Initial Company: {initialCompanyName} ({initialCompanyCode})
                    </p>
                    <p>
                      Status: <StatusBadge status={organizationStatus} />
                    </p>
                  </div>
                  <div className="space-y-1.5 rounded-md border border-[var(--plantivo-border)] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">Subscription & Licensing</span>
                      <button
                        type="button"
                        onClick={() => setStepIdx(2)}
                        className="text-[var(--plantivo-accent)] hover:underline"
                      >
                        Edit
                      </button>
                    </div>
                    <p>
                      Plan: {selectedPlanVersion?.plan.name ?? "Selected Plan"} (v
                      {selectedPlanVersion?.version.version ?? 1})
                    </p>
                    <p>
                      Status: <StatusBadge status={subscriptionStatus} /> · {billingCycle}
                    </p>
                    <p>Period End: {periodEndDate}</p>
                  </div>
                  <div className="space-y-1.5 rounded-md border border-[var(--plantivo-border)] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">Initial Client Administrator</span>
                      <button
                        type="button"
                        onClick={() => setStepIdx(3)}
                        className="text-[var(--plantivo-accent)] hover:underline"
                      >
                        Edit
                      </button>
                    </div>
                    <p>
                      {initialAdminName} ({initialAdminEmail})
                    </p>
                    <p>
                      Employee ID: {initialAdminEmployeeCode} · Role: {initialAdminRole}
                    </p>
                    <p>Email Dispatch: {sendInvitation ? "Automatic after commit" : "Deferred"}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 rounded-md border border-[var(--plantivo-warning)]/30 bg-[var(--plantivo-warning)]/10 px-3 py-2 text-[11px]">
                  <ShieldAlert className="size-4 shrink-0 text-[var(--plantivo-warning)]" />
                  <span>
                    Idempotency key <code className="font-mono">{idempotencyKey}</code> protects
                    against duplicate workspace creation. Recent password reauthentication may be
                    requested.
                  </span>
                </div>
              </div>
            ) : null}

            <div className="flex items-center justify-between border-t border-[var(--plantivo-border)] pt-4">
              <Button
                type="button"
                variant="secondary"
                disabled={stepIdx === 0}
                onClick={() => setStepIdx((s) => Math.max(0, s - 1))}
              >
                <ArrowLeft className="size-3.5" />
                Previous
              </Button>
              {stepIdx < STEPS.length - 1 ? (
                <Button
                  type="button"
                  onClick={() => setStepIdx((s) => Math.min(STEPS.length - 1, s + 1))}
                  data-testid="provision-next-btn"
                >
                  Continue
                  <ArrowRight className="size-3.5" />
                </Button>
              ) : (
                <Button
                  type="button"
                  disabled={provisionMutation.isPending}
                  onClick={() => void submitProvision()}
                  data-testid="provision-submit-btn"
                >
                  {provisionMutation.isPending ? "Provisioning..." : "Create Organization"}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </PermissionGuard>
  );
}
