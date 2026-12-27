"use client";

import {
  Alert,
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
} from "@plantivo/ui";
import { Building2, History, MonitorSmartphone, ShieldCheck } from "lucide-react";
import Link from "next/link";

import { useTenantAuth } from "../../../hooks/use-tenant-auth";

export default function CustomerDashboardPage() {
  const { data: me } = useTenantAuth();
  if (!me) return null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1
            className="text-lg font-semibold tracking-tight text-[var(--plantivo-text-primary)]"
            data-testid="dashboard-heading"
          >
            {me.tenant.displayName} — Workspace
          </h1>
          <p className="text-xs text-[var(--plantivo-text-secondary)]">
            Authenticated as <strong>{me.displayName}</strong> ({me.normalizedEmail})
          </p>
        </div>

        <Badge variant="primary" data-testid="dashboard-active-company-badge">
          <Building2 className="size-3" />
          {me.activeCompany
            ? `${me.activeCompany.displayName} (${me.activeCompany.companyCode})`
            : "Organization Scope"}
        </Badge>
      </div>

      {me.tenant.accessMode === "GRACE_READ_ONLY" ? (
        <Alert variant="warning" title="Grace Period Access Notice">
          Your organization subscription is in a temporary grace window. Read access remains active
          while billing attention is completed.
        </Alert>
      ) : null}

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="border-b-0 pb-2">
            <CardTitle className="text-xs text-[var(--plantivo-text-secondary)]">
              Active Organization
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <p className="text-sm font-semibold text-[var(--plantivo-text-primary)]">
              {me.tenant.displayName}
            </p>
            <p className="mt-1 font-mono text-[11px] text-[var(--plantivo-text-secondary)]">
              {me.tenant.tenantCode} · {me.tenant.accessMode}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b-0 pb-2">
            <CardTitle className="text-xs text-[var(--plantivo-text-secondary)]">
              Active Legal Company
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <p
              className="text-sm font-semibold text-[var(--plantivo-text-primary)]"
              data-testid="dashboard-company-name"
            >
              {me.activeCompany ? me.activeCompany.displayName : "No Company Scoped"}
            </p>
            <p
              className="mt-1 font-mono text-[11px] text-[var(--plantivo-text-secondary)]"
              data-testid="dashboard-company-code"
            >
              {me.activeCompany ? me.activeCompany.companyCode : "—"}
              {me.employeeCode ? ` · Emp ${me.employeeCode}` : ""}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b-0 pb-2">
            <CardTitle className="text-xs text-[var(--plantivo-text-secondary)]">
              Assigned Roles
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-1.5 pt-0">
            {me.roleCodes.length > 0 ? (
              me.roleCodes.map((rc) => (
                <Badge key={rc} variant="neutral">
                  {rc}
                </Badge>
              ))
            ) : (
              <span className="text-xs text-[var(--plantivo-text-secondary)]">Member</span>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b-0 pb-2">
            <CardTitle className="text-xs text-[var(--plantivo-text-secondary)]">
              Authentication Assurance
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <Badge variant={me.mfaEnabled ? "success" : "neutral"}>
              {me.session.authenticationLevel}
            </Badge>
            <p className="mt-1 text-[11px] text-[var(--plantivo-text-secondary)]">
              {me.session.browserFamily} · {me.session.operatingSystem}
            </p>
          </CardContent>
        </Card>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Licensed Module Entitlements</CardTitle>
            <CardDescription>
              Real-time modules resolved from your active Plantivo subscription and tenant
              overrides.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="mb-4 flex flex-wrap gap-2">
              {me.enabledModules.map((mod) => (
                <Badge key={mod} variant="accent">
                  {mod}
                </Badge>
              ))}
            </div>
            <EmptyState
              title="Phase 2 Identity &amp; Access Foundation Active"
              description="Customer authentication, multi-tenant organization isolation, PostgreSQL Row-Level Security, and company switching are active. Operational ERP modules will activate in upcoming phases."
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Security &amp; Device Controls</CardTitle>
            <CardDescription>
              Manage credentials, MFA, and active workspace sessions
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2.5 text-xs">
            <Link
              href="/settings/security"
              className="flex items-center justify-between rounded-md border border-[var(--plantivo-border)] px-3 py-2.5 font-medium hover:bg-slate-50"
            >
              <span className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-[var(--plantivo-primary)]" />
                Account Security &amp; MFA
              </span>
              <span className="text-[var(--plantivo-text-secondary)]">→</span>
            </Link>
            <Link
              href="/settings/sessions"
              className="flex items-center justify-between rounded-md border border-[var(--plantivo-border)] px-3 py-2.5 font-medium hover:bg-slate-50"
            >
              <span className="flex items-center gap-2">
                <MonitorSmartphone className="size-4 text-[var(--plantivo-primary)]" />
                Active Devices &amp; Sign Out
              </span>
              <span className="text-[var(--plantivo-text-secondary)]">→</span>
            </Link>
            <Link
              href="/settings/login-history"
              className="flex items-center justify-between rounded-md border border-[var(--plantivo-border)] px-3 py-2.5 font-medium hover:bg-slate-50"
            >
              <span className="flex items-center gap-2">
                <History className="size-4 text-[var(--plantivo-primary)]" />
                Audit Login History
              </span>
              <span className="text-[var(--plantivo-text-secondary)]">→</span>
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
