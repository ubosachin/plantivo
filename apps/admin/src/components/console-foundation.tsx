"use client";

import { ApiClientError, PlantivoApiClient } from "@plantivo/api-client";
import { loadClientConfig } from "@plantivo/config";
import type { HealthLiveResponse, HealthReadyResponse } from "@plantivo/contracts";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  LoadingIndicator,
  PlantivoBrandMark,
  StatusIndicator,
} from "@plantivo/ui";
import { useQuery } from "@tanstack/react-query";
import { Lock, LogIn, RefreshCw, ShieldAlert } from "lucide-react";
import Link from "next/link";
import * as React from "react";

export interface InitialAdminTelemetry {
  live: HealthLiveResponse | null;
  ready: HealthReadyResponse | null;
  version: { name: string; version: string; environment: string; timezone: string } | null;
}

export function ConsoleFoundation({
  initialTelemetry,
}: {
  initialTelemetry: InitialAdminTelemetry;
}) {
  const clientConfig = React.useMemo(() => loadClientConfig(), []);
  const apiClient = React.useMemo(
    () => new PlantivoApiClient({ baseUrl: clientConfig.NEXT_PUBLIC_API_BASE_URL }),
    [clientConfig.NEXT_PUBLIC_API_BASE_URL],
  );

  const statusQuery = useQuery({
    queryKey: ["plantivo-console-health"],
    initialData: initialTelemetry.live || initialTelemetry.ready ? initialTelemetry : undefined,
    queryFn: async (): Promise<InitialAdminTelemetry> => {
      const [liveRes, versionRes, readyRes] = await Promise.all([
        apiClient.getHealthLive(),
        apiClient.getVersion(),
        apiClient.getHealthReady().catch((err: unknown) => {
          if (err instanceof ApiClientError && err.status === 503) {
            return null;
          }
          throw err;
        }),
      ]);

      return {
        live: liveRes.data,
        ready: readyRes?.data ?? null,
        version: versionRes.data,
      };
    },
  });

  const live = statusQuery.data?.live;
  const ready = statusQuery.data?.ready;
  const version = statusQuery.data?.version;
  const envLabel = version?.environment ?? clientConfig.NEXT_PUBLIC_APP_ENV;
  const versionLabel = version?.version ?? live?.version ?? clientConfig.NEXT_PUBLIC_APP_VERSION;

  return (
    <div className="min-h-screen bg-[var(--plantivo-background)]">
      <header className="border-b border-[var(--plantivo-border)] bg-[var(--plantivo-surface)]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <PlantivoBrandMark title="PLANTIVO CONSOLE" subtitle="Platform Administration" />
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="primary">Control Plane</Badge>
            <Badge variant={envLabel === "production" ? "danger" : "accent"}>{envLabel}</Badge>
            <Badge variant="neutral">v{versionLabel}</Badge>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void statusQuery.refetch()}
              disabled={statusQuery.isFetching}
            >
              <RefreshCw className={`size-3.5 ${statusQuery.isFetching ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Link
              href="/login"
              data-testid="console-signin-link"
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md bg-[#0B1725] px-3 text-xs font-medium text-white shadow-xs transition-colors hover:bg-[#122437]"
            >
              <LogIn className="size-3.5" />
              Operator Sign In
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6 sm:px-6">
        <div className="flex flex-col gap-1">
          <h1 className="text-lg font-semibold tracking-tight text-[var(--plantivo-text-primary)]">
            Plantivo Console — Platform Administration
          </h1>
          <p className="text-xs text-[var(--plantivo-text-secondary)]">
            Centralized SaaS control plane shell. Strictly separated from customer tenant roles and
            operational ERP data.
          </p>
        </div>

        {statusQuery.isLoading ? (
          <LoadingIndicator label="Verifying control plane API connectivity..." />
        ) : null}

        {statusQuery.isError ? (
          <ErrorState
            title="Control Plane API Unavailable"
            message={
              statusQuery.error instanceof Error
                ? statusQuery.error.message
                : "Failed to reach Plantivo API."
            }
            onRetry={() => void statusQuery.refetch()}
          />
        ) : null}

        <Alert variant="warning" title="Restricted Phase 1 Development Entry">
          <span className="flex items-center gap-1.5">
            <Lock className="size-3.5 shrink-0" />
            Platform operator authentication (Phase 2) and full tenant/subscription management
            workflows (Phase 3) are intentionally gated until their designated phases.
          </span>
        </Alert>

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Card>
            <CardHeader className="border-b-0 pb-2">
              <CardTitle className="text-xs text-[var(--plantivo-text-secondary)]">
                Platform API Connectivity
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <StatusIndicator
                label={live ? "Connected" : "Unavailable"}
                tone={live ? "healthy" : "error"}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b-0 pb-2">
              <CardTitle className="text-xs text-[var(--plantivo-text-secondary)]">
                Database &amp; Migrations
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <StatusIndicator
                label={
                  ready?.database.status === "connected"
                    ? `Ready (${ready.migrations.appliedCount} applied)`
                    : "Unavailable"
                }
                tone={ready?.database.status === "connected" ? "healthy" : "error"}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b-0 pb-2">
              <CardTitle className="text-xs text-[var(--plantivo-text-secondary)]">
                Security Boundary
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <StatusIndicator label="Isolated (Fail-Closed)" tone="healthy" />
            </CardContent>
          </Card>
        </section>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>Platform Administration Workspace</CardTitle>
                <CardDescription>
                  No customer records, subscriptions, or billing figures are exposed in Phase 1.
                </CardDescription>
              </div>
              <ShieldAlert className="size-4 text-[var(--plantivo-warning)]" />
            </div>
          </CardHeader>
          <CardContent>
            <EmptyState
              title="Platform Administration Console Reserved for Phase 3"
              description="Platform operator roles (PLATFORM_OWNER, PLATFORM_ADMIN, PLATFORM_SUPPORT, PLATFORM_BILLING, PLATFORM_AUDITOR) and platform audit separation are enforced at the database and API layers. Complete administration screens will be enabled after Phase 2 authentication."
            />
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
