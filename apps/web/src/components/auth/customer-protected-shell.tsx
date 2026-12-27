"use client";

import { ApiClientError } from "@plantivo/api-client";
import {
  Alert,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
  ErrorState,
  LoadingIndicator,
  PlantivoBrandMark,
  mapSafeAuthErrorMessage,
} from "@plantivo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  ChevronDown,
  History,
  LayoutDashboard,
  LogOut,
  MonitorSmartphone,
  Shield,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as React from "react";

import {
  broadcastTenantAuthSync,
  getTenantApiClient,
  navigateWithTenantAuthStep,
  useLogout,
  useTenantAuth,
  useTenantAuthSyncListener,
} from "../../hooks/use-tenant-auth";

export function CustomerProtectedShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { data: me, isLoading, isError, error, refetch } = useTenantAuth();
  const logoutMutation = useLogout();
  const [switchError, setSwitchError] = React.useState<string | null>(null);

  const onSessionLost = React.useCallback(() => {
    router.replace("/session-expired");
  }, [router]);
  useTenantAuthSyncListener(onSessionLost);

  const orgsQuery = useQuery({
    queryKey: ["tenant-auth", "organizations", me?.userId],
    enabled: Boolean(me),
    queryFn: async () => (await getTenantApiClient().tenantAuth.organizations()).data.organizations,
    staleTime: 60_000,
  });

  const switchCompanyMutation = useMutation({
    mutationFn: async (companyId: string) =>
      (await getTenantApiClient().tenantAuth.switchCompany({ companyId })).data,
    onSuccess: async () => {
      setSwitchError(null);
      queryClient.clear();
      broadcastTenantAuthSync("COMPANY_SWITCH");
      await refetch();
      router.refresh();
    },
    onError: (err) => {
      setSwitchError(mapSafeAuthErrorMessage(err));
    },
  });

  const switchOrgMutation = useMutation({
    mutationFn: async (tenantId: string) =>
      (await getTenantApiClient().tenantAuth.switchOrganization({ tenantId })).data,
    onSuccess: (step) => {
      setSwitchError(null);
      navigateWithTenantAuthStep(step, router);
    },
    onError: (err) => {
      setSwitchError(mapSafeAuthErrorMessage(err));
    },
  });

  React.useEffect(() => {
    const activeError =
      error ??
      (orgsQuery.error instanceof ApiClientError &&
      (orgsQuery.error.code === "SESSION_EXPIRED" || orgsQuery.error.code === "SESSION_REVOKED")
        ? orgsQuery.error
        : null);
    if (isLoading || (!isError && !activeError) || !activeError) return;
    if (activeError instanceof ApiClientError) {
      if (activeError.code === "SESSION_EXPIRED" || activeError.code === "SESSION_REVOKED") {
        router.replace("/session-expired");
      } else if (
        activeError.code === "SUBSCRIPTION_EXPIRED" ||
        activeError.code === "SUBSCRIPTION_REQUIRED"
      ) {
        router.replace("/subscription-expired");
      } else if (
        activeError.code === "ACCOUNT_SUSPENDED" ||
        activeError.code === "TENANT_SUSPENDED" ||
        activeError.code === "ACCOUNT_INACTIVE"
      ) {
        router.replace("/account-restricted");
      } else if (activeError.status === 401) {
        router.replace("/login");
      } else if (activeError.status === 403) {
        router.replace("/403");
      }
    } else {
      router.replace("/login");
    }
  }, [error, isError, isLoading, orgsQuery.error, router]);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--plantivo-background)]">
        <LoadingIndicator label="Verifying authenticated workspace session..." />
      </div>
    );
  }

  if (isError || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--plantivo-background)] p-4">
        <ErrorState
          title="Authentication Required"
          message={mapSafeAuthErrorMessage(error)}
          onRetry={() => router.replace("/login")}
        />
      </div>
    );
  }

  if (me.tenant.accessMode === "EXPIRED_RESTRICTED" && pathname !== "/subscription-expired") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[var(--plantivo-background)] p-6">
        <Alert variant="warning" title="Subscription Restricted">
          Your organization&apos;s subscription is expired. Business ERP modules are unavailable,
          while account security remains accessible.
        </Alert>
        <div className="flex gap-2">
          <Link
            href="/subscription-expired"
            className="inline-flex h-9 items-center rounded-md bg-[var(--plantivo-primary)] px-4 text-xs font-medium text-white"
          >
            View Subscription Notice
          </Link>
          <Button variant="secondary" size="sm" onClick={() => logoutMutation.mutate({})}>
            Sign Out
          </Button>
        </div>
      </div>
    );
  }

  const cssVariables = {
    "--plantivo-primary": me.branding.primaryColor,
    "--plantivo-primary-hover": me.branding.secondaryColor,
    "--plantivo-accent": me.branding.accentColor,
  } as React.CSSProperties;

  const navItems = [
    { href: "/dashboard", label: "Workspace", icon: LayoutDashboard },
    { href: "/settings/security", label: "Security", icon: Shield },
    { href: "/settings/sessions", label: "Active Devices", icon: MonitorSmartphone },
    { href: "/settings/login-history", label: "Login History", icon: History },
  ];

  const multipleOrgs = (orgsQuery.data ?? []).length > 1;

  return (
    <div style={cssVariables} className="min-h-screen bg-[var(--plantivo-background)]">
      <header className="border-b border-[var(--plantivo-border)] bg-[var(--plantivo-surface)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-4">
            <PlantivoBrandMark
              title={me.branding.displayName.toUpperCase()}
              subtitle={`${me.tenant.displayName} (${me.tenant.tenantCode})`}
              primaryColor={me.branding.primaryColor}
              accentColor={me.branding.accentColor}
            />
            {me.tenant.accessMode === "GRACE_READ_ONLY" ? (
              <Badge variant="warning">Grace Period (Read Only)</Badge>
            ) : me.tenant.accessMode === "TRIAL" ? (
              <Badge variant="accent">Trial Workspace</Badge>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Company Switcher */}
            {me.availableCompanies.length > 0 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="secondary"
                    size="sm"
                    data-testid="company-switcher-trigger"
                    disabled={switchCompanyMutation.isPending}
                  >
                    <Building2 className="size-3.5 text-[var(--plantivo-primary)]" />
                    <span data-testid="active-company-label">
                      {me.activeCompany
                        ? `${me.activeCompany.displayName} (${me.activeCompany.companyCode})`
                        : "Select Company"}
                    </span>
                    <ChevronDown className="size-3.5 opacity-60" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  <DropdownMenuGroup>
                    {me.availableCompanies.map((comp) => (
                      <DropdownMenuItem
                        key={comp.companyId}
                        data-testid={`switch-company-${comp.companyCode}`}
                        onClick={() => {
                          if (comp.companyId !== me.activeCompany?.companyId) {
                            switchCompanyMutation.mutate(comp.companyId);
                          }
                        }}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <div className="flex flex-col">
                            <span className="font-medium">{comp.displayName}</span>
                            <span className="text-[10px] text-[var(--plantivo-text-secondary)]">
                              {comp.companyCode} · {comp.roleSummary}
                            </span>
                          </div>
                          {comp.companyId === me.activeCompany?.companyId ? (
                            <Badge variant="success">Active</Badge>
                          ) : null}
                        </div>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}

            {/* Multi-Tenant Organization Switcher */}
            {multipleOrgs ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="secondary" size="sm" data-testid="org-switcher-trigger">
                    Switch Org
                    <ChevronDown className="size-3.5 opacity-60" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  <DropdownMenuGroup>
                    {(orgsQuery.data ?? []).map((org) => (
                      <DropdownMenuItem
                        key={org.tenantId}
                        onClick={() => {
                          if (org.tenantId !== me.tenant.tenantId) {
                            switchOrgMutation.mutate(org.tenantId);
                          }
                        }}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="truncate font-medium">{org.displayName}</span>
                          {org.tenantId === me.tenant.tenantId ? (
                            <Badge variant="success">Current</Badge>
                          ) : null}
                        </div>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}

            {/* MFA Badge */}
            <Badge variant={me.mfaEnabled ? "success" : "neutral"}>
              <ShieldCheck className="size-3" />
              {me.mfaEnabled ? "MFA Active" : "Password Session"}
            </Badge>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => logoutMutation.mutate({})}
              disabled={logoutMutation.isPending}
              data-testid="logout-btn"
            >
              <LogOut className="size-3.5" />
              Sign Out
            </Button>
          </div>
        </div>

        <nav className="mx-auto flex max-w-6xl items-center gap-1 overflow-x-auto border-t border-[var(--plantivo-border)] px-4 py-1.5 sm:px-6">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? "bg-[var(--plantivo-primary)] text-white"
                    : "text-[var(--plantivo-text-secondary)] hover:bg-slate-100 hover:text-[var(--plantivo-text-primary)]"
                }`}
              >
                <Icon className="size-3.5" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-6 sm:px-6">
        {switchError ? <Alert variant="danger">{switchError}</Alert> : null}
        {children}
      </main>
    </div>
  );
}
