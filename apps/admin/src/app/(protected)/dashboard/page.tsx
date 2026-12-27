"use client";

import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
} from "@plantivo/ui";
import { History, MonitorSmartphone, ShieldCheck } from "lucide-react";
import Link from "next/link";

import { usePlatformAuth } from "../../../hooks/use-platform-auth";

export default function ConsoleDashboardPage() {
  const { data: me } = usePlatformAuth();
  if (!me) return null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1
            className="text-lg font-semibold tracking-tight text-slate-900"
            data-testid="console-dashboard-heading"
          >
            Plantivo Console — Control Plane
          </h1>
          <p className="text-xs text-slate-600">
            Signed in as <strong>{me.displayName}</strong> ({me.normalizedEmail})
          </p>
        </div>
        <Badge className="bg-[#0B1725] text-[#20C69A]">{me.platformRole}</Badge>
      </div>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="border-b-0 pb-2">
            <CardTitle className="text-xs text-slate-500">Platform Role</CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <p className="text-sm font-semibold text-slate-900">{me.platformRole}</p>
            <p className="mt-1 text-[11px] text-slate-500">Strict customer isolation enforced</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b-0 pb-2">
            <CardTitle className="text-xs text-slate-500">MFA Policy</CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <Badge variant="success">Mandatory Verified</Badge>
            <p className="mt-1 font-mono text-[11px] text-slate-500">
              {me.recoveryCodesRemaining} / 10 recovery codes
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b-0 pb-2">
            <CardTitle className="text-xs text-slate-500">Current Session</CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <p className="text-sm font-semibold text-slate-900">
              {me.session.browserFamily} · {me.session.operatingSystem}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">{me.session.networkReference}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b-0 pb-2">
            <CardTitle className="text-xs text-slate-500">Last Sign-In</CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <p className="text-sm font-semibold text-slate-900">
              {me.lastLoginAt
                ? new Intl.DateTimeFormat("en-US", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(new Date(me.lastLoginAt))
                : "Current session"}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">{me.session.deviceLabel}</p>
          </CardContent>
        </Card>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Control Plane Administration Scope</CardTitle>
            <CardDescription>Phase 2 Authentication &amp; Realm Separation Active</CardDescription>
          </CardHeader>
          <CardContent>
            <EmptyState
              title="Platform management tools activate in Phase 3"
              description="Phase 2 enables isolated Plantivo Console operator login, mandatory TOTP MFA, recovery codes, device revocation, and audit logging. Tenant provisioning, subscription plans, and customer licensing tools activate in Phase 3."
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Operator Security</CardTitle>
            <CardDescription>Manage console credentials and sessions</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2.5 text-xs">
            <Link
              href="/settings/security"
              className="flex items-center justify-between rounded-md border border-slate-200 px-3 py-2.5 font-medium hover:bg-slate-50"
            >
              <span className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-[#0B1725]" />
                Security &amp; Mandatory MFA
              </span>
              <span className="text-slate-400">→</span>
            </Link>
            <Link
              href="/settings/sessions"
              className="flex items-center justify-between rounded-md border border-slate-200 px-3 py-2.5 font-medium hover:bg-slate-50"
            >
              <span className="flex items-center gap-2">
                <MonitorSmartphone className="size-4 text-[#0B1725]" />
                Active Console Devices
              </span>
              <span className="text-slate-400">→</span>
            </Link>
            <Link
              href="/settings/login-history"
              className="flex items-center justify-between rounded-md border border-slate-200 px-3 py-2.5 font-medium hover:bg-slate-50"
            >
              <span className="flex items-center gap-2">
                <History className="size-4 text-[#0B1725]" />
                Operator Login History
              </span>
              <span className="text-slate-400">→</span>
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
