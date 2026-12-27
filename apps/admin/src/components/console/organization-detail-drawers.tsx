"use client";

import type {
  BillingCycle,
  OrganizationDetailResponse,
  TenantEffectiveModuleItem,
  UsageOverviewItem,
} from "@plantivo/contracts";
import { Alert, Button, FormDrawer, Input, Label } from "@plantivo/ui";
import * as React from "react";

import {
  useAssignSubscription,
  useClientAdminMutations,
  useDomainMutations,
  useEntitlementMutations,
  usePlansCatalog,
  useUpdateUsageLimit,
} from "../../hooks/use-platform-console";
import { useReauthDialog } from "../layout/reauth-context";

function InviteAdminDrawerBody({
  onOpenChange,
  detail,
}: {
  onOpenChange: (o: boolean) => void;
  detail: OrganizationDetailResponse;
}) {
  const reauth = useReauthDialog();
  const { inviteMutation } = useClientAdminMutations();
  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [companyId, setCompanyId] = React.useState(detail.companies[0]?.companyId ?? "");
  const [employeeCode, setEmployeeCode] = React.useState("EMP-ADM-1");
  const [role, setRole] = React.useState<"OWNER" | "ADMIN">("ADMIN");
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  async function submit() {
    setErrorMsg(null);
    try {
      await inviteMutation.mutateAsync({
        tenantId: detail.organization.tenantId,
        fullName,
        email,
        companyId,
        employeeCode,
        role,
      });
      onOpenChange(false);
    } catch (err) {
      setErrorMsg(reauth.handleMutationError(err, () => void submit()));
    }
  }

  return (
    <FormDrawer
      open
      onOpenChange={onOpenChange}
      title="Invite Client Administrator"
      description={`Provisions a client account inside ${detail.organization.displayName} via activation email.`}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={inviteMutation.isPending || !fullName || !email || !companyId}
            onClick={() => void submit()}
            data-testid="drawer-invite-admin-submit"
          >
            {inviteMutation.isPending ? "Sending..." : "Send Invitation"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {errorMsg ? <Alert variant="danger">{errorMsg}</Alert> : null}
        <div className="space-y-1.5">
          <Label htmlFor="inv-admin-name">Full Name</Label>
          <Input
            id="inv-admin-name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="inv-admin-email">Official Email</Label>
          <Input
            id="inv-admin-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="inv-admin-company">Initial Company</Label>
          <select
            id="inv-admin-company"
            value={companyId}
            onChange={(e) => setCompanyId(e.target.value)}
            className="flex h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-sm"
          >
            {detail.companies.map((c) => (
              <option key={c.companyId} value={c.companyId}>
                {c.displayName} ({c.companyCode})
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="inv-admin-emp">Employee ID</Label>
            <Input
              id="inv-admin-emp"
              value={employeeCode}
              onChange={(e) => setEmployeeCode(e.target.value.toUpperCase())}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="inv-admin-role">Role</Label>
            <select
              id="inv-admin-role"
              value={role}
              onChange={(e) => setRole(e.target.value as "OWNER" | "ADMIN")}
              className="flex h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-sm"
            >
              <option value="ADMIN">Tenant Administrator</option>
              <option value="OWNER">Tenant Owner</option>
            </select>
          </div>
        </div>
      </div>
    </FormDrawer>
  );
}

export function InviteAdminDrawer({
  open,
  onOpenChange,
  detail,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  detail: OrganizationDetailResponse;
}) {
  if (!open) return null;
  return <InviteAdminDrawerBody onOpenChange={onOpenChange} detail={detail} />;
}

function AssignSubscriptionDrawerBody({
  onOpenChange,
  tenantId,
  currentPlanVersionId,
}: {
  onOpenChange: (o: boolean) => void;
  tenantId: string;
  currentPlanVersionId?: string | undefined;
}) {
  const reauth = useReauthDialog();
  const plansQuery = usePlansCatalog();
  const assignMutation = useAssignSubscription();
  const [planVersionId, setPlanVersionId] = React.useState(currentPlanVersionId ?? "");
  const [status, setStatus] = React.useState<"ACTIVE" | "TRIALING" | "GRACE_PERIOD">("ACTIVE");
  const [billingCycle, setBillingCycle] = React.useState<BillingCycle>("ANNUAL");
  const [periodEnd, setPeriodEnd] = React.useState(() =>
    new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
  );
  const [reason, setReason] = React.useState("");
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const plans = plansQuery.data ?? [];
  const defaultPv = plans[0]?.versions[0]?.planVersionId ?? "";
  const effectivePlanVersionId = planVersionId || defaultPv;

  async function submit() {
    setErrorMsg(null);
    try {
      await assignMutation.mutateAsync({
        tenantId,
        body: {
          planVersionId: effectivePlanVersionId,
          subscriptionStatus: status,
          billingCycle,
          periodEnd: new Date(`${periodEnd}T23:59:59.000Z`).toISOString(),
          reason,
        },
      });
      onOpenChange(false);
    } catch (err) {
      setErrorMsg(reauth.handleMutationError(err, () => void submit()));
    }
  }

  return (
    <FormDrawer
      open
      onOpenChange={onOpenChange}
      title="Assign Contractual Subscription Plan"
      description="Transition workspace to another existing plan version with audit logging."
      footer={
        <>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={
              assignMutation.isPending || !effectivePlanVersionId || reason.trim().length < 5
            }
            onClick={() => void submit()}
            data-testid="drawer-assign-plan-submit"
          >
            {assignMutation.isPending ? "Saving..." : "Assign Plan"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {errorMsg ? <Alert variant="danger">{errorMsg}</Alert> : null}
        <div className="space-y-1.5">
          <Label htmlFor="sub-plan-ver">Target Plan Version</Label>
          <select
            id="sub-plan-ver"
            value={effectivePlanVersionId}
            onChange={(e) => setPlanVersionId(e.target.value)}
            className="flex h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-sm"
          >
            {plans.map((p) =>
              p.versions.map((v) => (
                <option key={v.planVersionId} value={v.planVersionId}>
                  {p.name} (v{v.version})
                </option>
              )),
            )}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="sub-status-sel">Status</Label>
            <select
              id="sub-status-sel"
              value={status}
              onChange={(e) => setStatus(e.target.value as "ACTIVE" | "TRIALING" | "GRACE_PERIOD")}
              className="flex h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-sm"
            >
              <option value="ACTIVE">ACTIVE</option>
              <option value="TRIALING">TRIALING</option>
              <option value="GRACE_PERIOD">GRACE PERIOD</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sub-cycle-sel">Cycle</Label>
            <select
              id="sub-cycle-sel"
              value={billingCycle}
              onChange={(e) => setBillingCycle(e.target.value as BillingCycle)}
              className="flex h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-sm"
            >
              <option value="ANNUAL">Annual</option>
              <option value="MONTHLY">Monthly</option>
              <option value="CUSTOM">Custom</option>
            </select>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sub-period-end">Current Period End</Label>
          <Input
            id="sub-period-end"
            type="date"
            value={periodEnd}
            onChange={(e) => setPeriodEnd(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sub-reason">Audit Reason</Label>
          <Input
            id="sub-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Enterprise annual agreement signed"
          />
        </div>
      </div>
    </FormDrawer>
  );
}

export function AssignSubscriptionDrawer({
  open,
  onOpenChange,
  tenantId,
  currentPlanVersionId,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  tenantId: string;
  currentPlanVersionId?: string | undefined;
}) {
  if (!open) return null;
  return (
    <AssignSubscriptionDrawerBody
      onOpenChange={onOpenChange}
      tenantId={tenantId}
      currentPlanVersionId={currentPlanVersionId}
    />
  );
}

function ModuleOverrideDrawerBody({
  onOpenChange,
  tenantId,
  moduleItem,
}: {
  onOpenChange: (o: boolean) => void;
  tenantId: string;
  moduleItem: TenantEffectiveModuleItem;
}) {
  const reauth = useReauthDialog();
  const { upsertMutation } = useEntitlementMutations();
  const [entitlementType, setEntitlementType] = React.useState<"ENABLE" | "DISABLE">(
    moduleItem.overrideType ?? (moduleItem.effectiveAllowed ? "DISABLE" : "ENABLE"),
  );
  const [effectiveUntil, setEffectiveUntil] = React.useState(
    moduleItem.effectiveUntil ? moduleItem.effectiveUntil.slice(0, 10) : "",
  );
  const [enableDeps, setEnableDeps] = React.useState(true);
  const [reason, setReason] = React.useState("");
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  async function submit() {
    setErrorMsg(null);
    try {
      await upsertMutation.mutateAsync({
        tenantId,
        body: {
          moduleId: moduleItem.moduleId,
          entitlementType,
          ...(effectiveUntil
            ? { effectiveUntil: new Date(`${effectiveUntil}T23:59:59.000Z`).toISOString() }
            : { effectiveUntil: null }),
          reason,
          enableMissingDependencies: enableDeps,
        },
      });
      onOpenChange(false);
    } catch (err) {
      setErrorMsg(reauth.handleMutationError(err, () => void submit()));
    }
  }

  return (
    <FormDrawer
      open
      onOpenChange={onOpenChange}
      title={`Override Module: ${moduleItem.moduleName}`}
      description={`Code: ${moduleItem.moduleCode} · State: ${moduleItem.implementationState}`}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={upsertMutation.isPending || reason.trim().length < 5}
            onClick={() => void submit()}
            data-testid="drawer-entitlement-submit"
          >
            {upsertMutation.isPending ? "Saving..." : "Apply Override"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {errorMsg ? <Alert variant="danger">{errorMsg}</Alert> : null}
        <div className="space-y-1.5">
          <Label htmlFor="ent-type-sel">Entitlement Action</Label>
          <select
            id="ent-type-sel"
            value={entitlementType}
            onChange={(e) => setEntitlementType(e.target.value as "ENABLE" | "DISABLE")}
            className="flex h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-sm"
          >
            <option value="ENABLE">ENABLE (Grant Add-on)</option>
            <option value="DISABLE">DISABLE (Restrict Module)</option>
          </select>
        </div>
        {moduleItem.dependencies.length > 0 && entitlementType === "ENABLE" ? (
          <div className="rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface-elevated)] p-3 text-xs">
            <p className="font-medium">
              Required Dependencies: {moduleItem.dependencies.join(", ")}
            </p>
            <label className="mt-2 flex items-center gap-2">
              <input
                type="checkbox"
                checked={enableDeps}
                onChange={(e) => setEnableDeps(e.target.checked)}
              />
              <span>Automatically enable any missing prerequisite modules</span>
            </label>
          </div>
        ) : null}
        <div className="space-y-1.5">
          <Label htmlFor="ent-until">Effective Until (optional)</Label>
          <Input
            id="ent-until"
            type="date"
            value={effectiveUntil}
            onChange={(e) => setEffectiveUntil(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ent-reason">Audit Reason</Label>
          <Input
            id="ent-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Purchased enterprise module add-on"
          />
        </div>
      </div>
    </FormDrawer>
  );
}

export function ModuleOverrideDrawer({
  open,
  onOpenChange,
  tenantId,
  moduleItem,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  tenantId: string;
  moduleItem: TenantEffectiveModuleItem | null;
}) {
  if (!open || !moduleItem) return null;
  return (
    <ModuleOverrideDrawerBody
      key={moduleItem.moduleId}
      onOpenChange={onOpenChange}
      tenantId={tenantId}
      moduleItem={moduleItem}
    />
  );
}

function EditUsageLimitDrawerBody({
  onOpenChange,
  usageItem,
}: {
  onOpenChange: (o: boolean) => void;
  usageItem: UsageOverviewItem;
}) {
  const reauth = useReauthDialog();
  const updateMutation = useUpdateUsageLimit();
  const [isUnlimited, setIsUnlimited] = React.useState(usageItem.isUnlimited);
  const [limitValue, setLimitValue] = React.useState(String(usageItem.limitValue ?? 10));
  const [reason, setReason] = React.useState("");
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  async function submit() {
    setErrorMsg(null);
    try {
      await updateMutation.mutateAsync({
        tenantId: usageItem.tenantId,
        resourceType: usageItem.resourceType,
        isUnlimited,
        limitValue: isUnlimited ? null : Number(limitValue),
        reason,
      });
      onOpenChange(false);
    } catch (err) {
      setErrorMsg(reauth.handleMutationError(err, () => void submit()));
    }
  }

  return (
    <FormDrawer
      open
      onOpenChange={onOpenChange}
      title={`Modify Limit: ${usageItem.resourceType}`}
      description={`${usageItem.tenantName} · Existing tenant records are always preserved.`}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={updateMutation.isPending || reason.trim().length < 5}
            onClick={() => void submit()}
            data-testid="drawer-usage-submit"
          >
            {updateMutation.isPending ? "Saving..." : "Save Limit"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {errorMsg ? <Alert variant="danger">{errorMsg}</Alert> : null}
        <label className="flex items-center gap-2 text-xs font-medium">
          <input
            type="checkbox"
            checked={isUnlimited}
            onChange={(e) => setIsUnlimited(e.target.checked)}
          />
          <span>Grant Unlimited Allowance for {usageItem.resourceType}</span>
        </label>
        {!isUnlimited ? (
          <div className="space-y-1.5">
            <Label htmlFor="usage-limit-val">Limit Value ({usageItem.unit})</Label>
            <Input
              id="usage-limit-val"
              type="number"
              min={0}
              value={limitValue}
              onChange={(e) => setLimitValue(e.target.value)}
            />
          </div>
        ) : null}
        <div className="space-y-1.5">
          <Label htmlFor="usage-limit-reason">Audit Reason</Label>
          <Input
            id="usage-limit-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Approved quota capacity adjustment"
          />
        </div>
      </div>
    </FormDrawer>
  );
}

export function EditUsageLimitDrawer({
  open,
  onOpenChange,
  usageItem,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  usageItem: UsageOverviewItem | null;
}) {
  if (!open || !usageItem) return null;
  return (
    <EditUsageLimitDrawerBody
      key={`${usageItem.tenantId}-${usageItem.resourceType}`}
      onOpenChange={onOpenChange}
      usageItem={usageItem}
    />
  );
}

function RegisterDomainDrawerBody({
  onOpenChange,
  tenantId,
}: {
  onOpenChange: (o: boolean) => void;
  tenantId: string;
}) {
  const reauth = useReauthDialog();
  const { registerMutation } = useDomainMutations();
  const [domainType, setDomainType] = React.useState<"SUBDOMAIN" | "CUSTOM_DOMAIN">("SUBDOMAIN");
  const [subdomainSlug, setSubdomainSlug] = React.useState("");
  const [hostname, setHostname] = React.useState("");
  const [isPrimary, setIsPrimary] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  async function submit() {
    setErrorMsg(null);
    try {
      await registerMutation.mutateAsync({
        tenantId,
        body: {
          domainType,
          ...(domainType === "SUBDOMAIN" ? { subdomainSlug } : { hostname }),
          isPrimary: domainType === "SUBDOMAIN" ? isPrimary : false,
        },
      });
      onOpenChange(false);
    } catch (err) {
      setErrorMsg(reauth.handleMutationError(err, () => void submit()));
    }
  }

  return (
    <FormDrawer
      open
      onOpenChange={onOpenChange}
      title="Register Workspace Domain"
      description="Platform subdomains are verified under the configured base domain; custom domains register as PENDING until verified."
      footer={
        <>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={registerMutation.isPending}
            onClick={() => void submit()}
            data-testid="drawer-domain-submit"
          >
            {registerMutation.isPending ? "Saving..." : "Register Domain"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {errorMsg ? <Alert variant="danger">{errorMsg}</Alert> : null}
        <div className="space-y-1.5">
          <Label htmlFor="dom-type-sel">Domain Type</Label>
          <select
            id="dom-type-sel"
            value={domainType}
            onChange={(e) => setDomainType(e.target.value as "SUBDOMAIN" | "CUSTOM_DOMAIN")}
            className="flex h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-sm"
          >
            <option value="SUBDOMAIN">Plantivo Subdomain</option>
            <option value="CUSTOM_DOMAIN">Custom Domain (Pending Verification)</option>
          </select>
        </div>
        {domainType === "SUBDOMAIN" ? (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="dom-sub-slug">Subdomain Slug</Label>
              <Input
                id="dom-sub-slug"
                value={subdomainSlug}
                onChange={(e) => setSubdomainSlug(e.target.value.toLowerCase())}
                placeholder="acme-erp"
              />
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={isPrimary}
                onChange={(e) => setIsPrimary(e.target.checked)}
              />
              <span>Promote immediately as primary verified workspace domain</span>
            </label>
          </>
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor="dom-custom-host">Custom Hostname</Label>
            <Input
              id="dom-custom-host"
              value={hostname}
              onChange={(e) => setHostname(e.target.value.toLowerCase())}
              placeholder="erp.customer-example.test"
            />
          </div>
        )}
      </div>
    </FormDrawer>
  );
}

export function RegisterDomainDrawer({
  open,
  onOpenChange,
  tenantId,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  tenantId: string;
}) {
  if (!open || !tenantId) return null;
  return <RegisterDomainDrawerBody onOpenChange={onOpenChange} tenantId={tenantId} />;
}
