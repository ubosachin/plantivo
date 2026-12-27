"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ApiClientError, PlantivoApiClient } from "@plantivo/api-client";
import { loadClientConfig } from "@plantivo/config";
import {
  DEFAULT_PLANTIVO_BRANDING,
  type HealthLiveResponse,
  type HealthReadyResponse,
  type PublicBrandingResponse,
  type SystemStatusResponse,
} from "@plantivo/contracts";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  ErrorState,
  Input,
  Label,
  LoadingIndicator,
  PlantivoBrandMark,
  Skeleton,
  StatusIndicator,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  type HealthTone,
} from "@plantivo/ui";
import { verificationJobRequestSchema } from "@plantivo/validation";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import {
  Activity,
  Building2,
  Cog,
  Database,
  Globe,
  LogIn,
  RefreshCw,
  Server,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";

type VerificationFormValues = z.infer<typeof verificationJobRequestSchema>;

interface FoundationRow {
  layer: string;
  capability: string;
  status: string;
  tone: HealthTone;
  detail: string;
}

const columnHelper = createColumnHelper<FoundationRow>();

const columns = [
  columnHelper.accessor("layer", {
    header: "Layer",
    cell: (info) => <span className="font-semibold">{info.getValue()}</span>,
  }),
  columnHelper.accessor("capability", {
    header: "Foundation Component",
  }),
  columnHelper.accessor("status", {
    header: "Live State",
    cell: (info) => <StatusIndicator label={info.getValue()} tone={info.row.original.tone} />,
  }),
  columnHelper.accessor("detail", {
    header: "Observed Telemetry",
    cell: (info) => (
      <span className="font-mono text-[11px] text-[var(--plantivo-text-secondary)]">
        {info.getValue()}
      </span>
    ),
  }),
];

export interface InitialWebTelemetry {
  branding: PublicBrandingResponse | null;
  systemStatus: SystemStatusResponse | null;
  healthLive: HealthLiveResponse | null;
  healthReady: HealthReadyResponse | null;
  initialError: string | null;
}

function getTenantAlert(tenancy: SystemStatusResponse["tenancy"] | undefined) {
  if (!tenancy) return null;
  if (tenancy.resolutionReason === "UNKNOWN_HOST") {
    return {
      variant: "warning" as const,
      title: "Unknown Tenant Hostname",
      message: `Hostname '${tenancy.resolvedHost}' is not mapped to any active tenant. Showing default Plantivo workspace shell.`,
    };
  }
  if (tenancy.resolutionReason === "UNVERIFIED_DOMAIN") {
    return {
      variant: "warning" as const,
      title: "Unverified Domain Blocked",
      message: `Domain '${tenancy.resolvedHost}' is pending verification and cannot resolve a production tenant.`,
    };
  }
  if (tenancy.resolutionReason === "INACTIVE_TENANT") {
    return {
      variant: "danger" as const,
      title: "Tenant Access Restricted",
      message: `Resolved tenant '${tenancy.tenantSlug ?? "unknown"}' is currently '${tenancy.tenantStatus ?? "INACTIVE"}'.`,
    };
  }
  if (tenancy.resolutionReason === "INVALID_HOSTNAME") {
    return {
      variant: "danger" as const,
      title: "Invalid Request Hostname",
      message: "The incoming request hostname failed normalization and validation rules.",
    };
  }
  return null;
}

export function PlatformStatusDashboard({
  initialTelemetry,
}: {
  initialTelemetry: InitialWebTelemetry;
}) {
  const clientConfig = React.useMemo(() => loadClientConfig(), []);
  const apiClient = React.useMemo(
    () => new PlantivoApiClient({ baseUrl: clientConfig.NEXT_PUBLIC_API_BASE_URL }),
    [clientConfig.NEXT_PUBLIC_API_BASE_URL],
  );

  const [lastSuccessfulCheck, setLastSuccessfulCheck] = React.useState<string | null>(
    initialTelemetry.systemStatus?.checkedAt ?? null,
  );

  const telemetryQuery = useQuery({
    queryKey: ["plantivo-phase1-status"],
    initialData:
      initialTelemetry.branding || initialTelemetry.healthReady ? initialTelemetry : undefined,
    queryFn: async (): Promise<InitialWebTelemetry> => {
      const [brandingRes, liveRes, readyRes] = await Promise.all([
        apiClient.getPublicBranding(),
        apiClient.getHealthLive(),
        apiClient.getHealthReady().catch((err: unknown) => {
          if (err instanceof ApiClientError && err.status === 503) {
            return null;
          }
          throw err;
        }),
      ]);

      let systemStatus: SystemStatusResponse | null = null;
      try {
        const sysRes = await apiClient.getSystemStatus();
        systemStatus = sysRes.data;
      } catch (err: unknown) {
        if (!(err instanceof ApiClientError && err.status === 403)) {
          throw err;
        }
      }

      setLastSuccessfulCheck(systemStatus?.checkedAt ?? new Date().toISOString());

      return {
        branding: brandingRes.data,
        systemStatus,
        healthLive: liveRes.data,
        healthReady: readyRes?.data ?? null,
        initialError: null,
      };
    },
  });

  const jobForm = useForm<VerificationFormValues>({
    resolver: zodResolver(verificationJobRequestSchema),
    defaultValues: {
      note: "Phase 1 foundation connectivity check",
    },
  });

  const verificationMutation = useMutation({
    mutationFn: async (values: VerificationFormValues) => {
      const res = await apiClient.triggerVerificationJob({
        ...(values.note ? { note: values.note } : {}),
        ...(telemetryQuery.data?.systemStatus?.tenancy.tenantSlug
          ? { tenantSlug: telemetryQuery.data.systemStatus.tenancy.tenantSlug }
          : {}),
      });
      return res.data;
    },
    onSuccess: () => {
      void telemetryQuery.refetch();
    },
  });

  const branding = telemetryQuery.data?.branding?.branding ?? DEFAULT_PLANTIVO_BRANDING;
  const brandingResolved = telemetryQuery.data?.branding?.resolved ?? false;
  const systemStatus = telemetryQuery.data?.systemStatus;
  const ready = telemetryQuery.data?.healthReady;
  const live = telemetryQuery.data?.healthLive;

  const dbState = systemStatus?.database ?? ready?.database;
  const migState = systemStatus?.migrations ?? ready?.migrations;
  const workerState = systemStatus?.worker ?? ready?.worker;

  const dbTone: HealthTone = dbState?.status === "connected" ? "healthy" : "error";
  const workerTone: HealthTone =
    workerState?.status === "operational"
      ? "healthy"
      : workerState?.status === "stale"
        ? "warning"
        : "error";
  const migrationTone: HealthTone =
    migState?.status === "ready" ? "healthy" : migState?.status === "pending" ? "warning" : "error";

  const backendUnavailable = telemetryQuery.isError || (!live && !telemetryQuery.isFetching);
  const environmentName = systemStatus?.environment ?? clientConfig.NEXT_PUBLIC_APP_ENV;
  const appVersion = systemStatus?.version ?? live?.version ?? clientConfig.NEXT_PUBLIC_APP_VERSION;
  const tenantAlert = getTenantAlert(systemStatus?.tenancy);

  const foundationRows = React.useMemo<FoundationRow[]>(
    () => [
      {
        layer: "Express API",
        capability: "REST v1 Gateway & Security Headers",
        status: backendUnavailable ? "Unavailable" : "Operational",
        tone: backendUnavailable ? "error" : "healthy",
        detail: live ? `uptime=${live.uptimeSeconds}s` : "No active API response",
      },
      {
        layer: "PostgreSQL",
        capability: "Multi-Tenant RLS & Connection Pool",
        status: dbState?.status === "connected" ? "Connected" : "Unavailable",
        tone: dbTone,
        detail:
          dbState?.status === "connected"
            ? `latency=${dbState.latencyMs ?? 0}ms`
            : "Database connection unreachable",
      },
      {
        layer: "Migrations",
        capability: "Drizzle Schema & Least-Privilege Grants",
        status:
          migState?.status === "ready"
            ? "Ready"
            : migState?.status === "pending"
              ? "Pending"
              : "Unavailable",
        tone: migrationTone,
        detail: `applied=${migState?.appliedCount ?? 0}`,
      },
      {
        layer: "Worker",
        capability: "pg-boss Background Processor",
        status:
          workerState?.status === "operational"
            ? "Operational"
            : workerState?.status === "stale"
              ? "Stale"
              : "Unavailable",
        tone: workerTone,
        detail: `activeWorkers=${workerState?.activeWorkers ?? 0}`,
      },
      {
        layer: "Tenancy",
        capability: "Host Resolution & Branding Isolation",
        status: brandingResolved ? "Tenant Resolved" : "Platform Default",
        tone: brandingResolved ? "healthy" : "neutral",
        detail: systemStatus?.tenancy
          ? `${systemStatus.tenancy.resolvedHost} (${systemStatus.tenancy.resolutionReason})`
          : "Public branding fallback active",
      },
    ],
    [
      backendUnavailable,
      brandingResolved,
      dbState,
      dbTone,
      live,
      migState,
      migrationTone,
      systemStatus?.tenancy,
      workerState,
      workerTone,
    ],
  );

  const table = useReactTable({
    data: foundationRows,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  const cssVariables = {
    "--plantivo-primary": branding.primaryColor,
    "--plantivo-primary-hover": branding.secondaryColor,
    "--plantivo-accent": branding.accentColor,
  } as React.CSSProperties;

  return (
    <div style={cssVariables} className="min-h-screen bg-[var(--plantivo-background)]">
      <header className="border-b border-[var(--plantivo-border)] bg-[var(--plantivo-surface)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <PlantivoBrandMark
            title={branding.displayName.toUpperCase()}
            subtitle={branding.tagline}
            primaryColor={branding.primaryColor}
            accentColor={branding.accentColor}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="neutral">Phase 1 Foundation</Badge>
            <Badge variant={environmentName === "production" ? "primary" : "accent"}>
              {environmentName}
            </Badge>
            <Badge variant="neutral">v{appVersion}</Badge>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void telemetryQuery.refetch()}
                  disabled={telemetryQuery.isFetching}
                  data-testid="refresh-telemetry-btn"
                >
                  <RefreshCw
                    className={`size-3.5 ${telemetryQuery.isFetching ? "animate-spin" : ""}`}
                  />
                  Refresh Status
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                Re-query live backend, database, worker, and tenant telemetry
              </TooltipContent>
            </Tooltip>
            <Link
              href="/login"
              data-testid="status-signin-link"
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md bg-[var(--plantivo-primary)] px-3 text-xs font-medium text-white shadow-xs transition-colors hover:bg-[var(--plantivo-primary-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--plantivo-accent)] focus-visible:ring-offset-2"
            >
              <LogIn className="size-3.5" />
              Sign In
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-6 sm:px-6">
        <section className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-[var(--plantivo-text-primary)]">
              Plantivo Platform Architecture &amp; System Readiness
            </h1>
            <p className="text-xs text-[var(--plantivo-text-secondary)]">
              Live infrastructure telemetry and multi-tenant isolation diagnostics. Business ERP
              modules will be activated in subsequent phases.
            </p>
          </div>
          <div className="text-xs text-[var(--plantivo-text-secondary)]">
            Last check:{" "}
            <span
              className="font-mono text-[var(--plantivo-text-primary)]"
              data-testid="last-check-time"
            >
              {lastSuccessfulCheck ?? "Pending"}
            </span>
          </div>
        </section>

        {telemetryQuery.isLoading ? (
          <div className="flex flex-col gap-4">
            <LoadingIndicator label="Verifying backend API, PostgreSQL, and worker connectivity..." />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
            </div>
          </div>
        ) : null}

        {backendUnavailable ? (
          <ErrorState
            title="Backend API Unavailable"
            message={
              telemetryQuery.error instanceof Error
                ? telemetryQuery.error.message
                : "Unable to communicate with the Plantivo Express API."
            }
            onRetry={() => void telemetryQuery.refetch()}
          />
        ) : null}

        {!backendUnavailable && dbState?.status !== "connected" ? (
          <Alert variant="danger" title="PostgreSQL Database Unavailable">
            The API process is running, but PostgreSQL connectivity could not be verified.
          </Alert>
        ) : null}

        {!backendUnavailable &&
        dbState?.status === "connected" &&
        workerState?.status !== "operational" ? (
          <Alert variant="warning" title="Background Worker Unavailable or Stale">
            No active pg-boss worker heartbeat was detected within the configured threshold. Queued
            background jobs will remain persisted in PostgreSQL until a worker starts.
          </Alert>
        ) : null}

        {tenantAlert ? (
          <Alert variant={tenantAlert.variant} title={tenantAlert.title}>
            {tenantAlert.message}
          </Alert>
        ) : null}

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="flex-row items-center justify-between border-b-0 pb-2">
              <CardTitle className="text-xs font-medium text-[var(--plantivo-text-secondary)]">
                Backend API
              </CardTitle>
              <Server className="size-4 text-[var(--plantivo-primary)]" />
            </CardHeader>
            <CardContent className="pt-0">
              <StatusIndicator
                label={backendUnavailable ? "Unavailable" : "Operational"}
                tone={backendUnavailable ? "error" : "healthy"}
              />
              <p className="mt-2 text-xs text-[var(--plantivo-text-secondary)]">
                REST v1 · {live ? `Uptime ${live.uptimeSeconds}s` : "Disconnected"}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between border-b-0 pb-2">
              <CardTitle className="text-xs font-medium text-[var(--plantivo-text-secondary)]">
                PostgreSQL &amp; RLS
              </CardTitle>
              <Database className="size-4 text-[var(--plantivo-primary)]" />
            </CardHeader>
            <CardContent className="pt-0">
              <StatusIndicator
                label={dbState?.status === "connected" ? "Connected" : "Unavailable"}
                tone={dbTone}
              />
              <p className="mt-2 text-xs text-[var(--plantivo-text-secondary)]">
                {dbState?.status === "connected"
                  ? `Latency ${dbState.latencyMs ?? 0}ms · ${migState?.appliedCount ?? 0} migrations`
                  : "Database connection failed"}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between border-b-0 pb-2">
              <CardTitle className="text-xs font-medium text-[var(--plantivo-text-secondary)]">
                Background Worker
              </CardTitle>
              <Cog className="size-4 text-[var(--plantivo-primary)]" />
            </CardHeader>
            <CardContent className="pt-0">
              <StatusIndicator
                label={
                  workerState?.status === "operational"
                    ? "Operational"
                    : workerState?.status === "stale"
                      ? "Stale"
                      : "Unavailable"
                }
                tone={workerTone}
              />
              <p className="mt-2 text-xs text-[var(--plantivo-text-secondary)]">
                pg-boss · {workerState?.activeWorkers ?? 0} active worker(s)
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between border-b-0 pb-2">
              <CardTitle className="text-xs font-medium text-[var(--plantivo-text-secondary)]">
                Tenant Resolution
              </CardTitle>
              <Globe className="size-4 text-[var(--plantivo-primary)]" />
            </CardHeader>
            <CardContent className="pt-0">
              <StatusIndicator
                label={brandingResolved ? branding.displayName : "Platform Shell"}
                tone={brandingResolved ? "healthy" : "neutral"}
              />
              <p
                className="mt-2 truncate text-xs text-[var(--plantivo-text-secondary)]"
                data-testid="tenant-resolution-reason"
              >
                {systemStatus?.tenancy
                  ? `${systemStatus.tenancy.resolvedHost} · ${systemStatus.tenancy.resolutionReason}`
                  : (telemetryQuery.data?.branding?.hostKind ?? "PLATFORM_ROOT")}
              </p>
            </CardContent>
          </Card>
        </section>

        <section className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>Infrastructure Telemetry Matrix</CardTitle>
                  <CardDescription>
                    Real-time service status retrieved from the Express API backend.
                  </CardDescription>
                </div>
                <Activity className="size-4 text-[var(--plantivo-text-secondary)]" />
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  {table.getHeaderGroups().map((headerGroup) => (
                    <TableRow key={headerGroup.id}>
                      {headerGroup.headers.map((header) => (
                        <TableHead key={header.id}>
                          {header.isPlaceholder
                            ? null
                            : flexRender(header.column.columnDef.header, header.getContext())}
                        </TableHead>
                      ))}
                    </TableRow>
                  ))}
                </TableHeader>
                <TableBody>
                  {table.getRowModel().rows.map((row) => (
                    <TableRow key={row.id}>
                      {row.getVisibleCells().map((cell) => (
                        <TableCell key={cell.id}>
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>Branding &amp; Isolation Context</CardTitle>
                  <CardDescription>
                    Validated white-label configuration for the current hostname.
                  </CardDescription>
                </div>
                <Building2 className="size-4 text-[var(--plantivo-text-secondary)]" />
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-xs">
              <div className="flex items-center justify-between border-b border-[var(--plantivo-border)] pb-2">
                <span className="text-[var(--plantivo-text-secondary)]">Display Name</span>
                <span className="font-semibold" data-testid="branding-display-name">
                  {branding.displayName}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-[var(--plantivo-border)] pb-2">
                <span className="text-[var(--plantivo-text-secondary)]">Tenant Slug</span>
                <span className="font-mono" data-testid="branding-tenant-slug">
                  {telemetryQuery.data?.branding?.tenantSlug ?? "none (platform default)"}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-[var(--plantivo-border)] pb-2">
                <span className="text-[var(--plantivo-text-secondary)]">Primary Token</span>
                <span className="flex items-center gap-1.5 font-mono">
                  <span
                    className="inline-block size-3 rounded-xs border border-slate-300"
                    style={{ backgroundColor: branding.primaryColor }}
                  />
                  {branding.primaryColor}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--plantivo-text-secondary)]">Accent Token</span>
                <span className="flex items-center gap-1.5 font-mono">
                  <span
                    className="inline-block size-3 rounded-xs border border-slate-300"
                    style={{ backgroundColor: branding.accentColor }}
                  />
                  {branding.accentColor}
                </span>
              </div>
            </CardContent>
            <CardFooter className="text-[11px] text-[var(--plantivo-text-secondary)]">
              <span className="flex items-center gap-1">
                <ShieldCheck className="size-3.5 text-[var(--plantivo-success)]" />
                Protected routes enforce fail-closed authentication
              </span>
            </CardFooter>
          </Card>
        </section>

        {environmentName !== "production" ? (
          <Card>
            <CardHeader>
              <CardTitle>Development Worker Verification Dispatch</CardTitle>
              <CardDescription>
                Queues an idempotent verification job via Express API to PostgreSQL pg-boss
                (automatically disabled in production).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={jobForm.handleSubmit((values) => verificationMutation.mutate(values))}
                className="flex flex-col gap-3 sm:flex-row sm:items-end"
              >
                <div className="flex flex-1 flex-col gap-1.5">
                  <Label htmlFor="verification-note">Verification Job Note</Label>
                  <Input
                    id="verification-note"
                    placeholder="Enter verification note"
                    {...jobForm.register("note")}
                  />
                </div>
                <Button
                  type="submit"
                  disabled={verificationMutation.isPending || backendUnavailable}
                >
                  {verificationMutation.isPending ? "Queueing..." : "Dispatch Verification Job"}
                </Button>
              </form>
              {verificationMutation.isSuccess ? (
                <Alert variant="success" title="Verification Job Queued" className="mt-3">
                  Job <span className="font-mono">{verificationMutation.data.jobId}</span> queued
                  with idempotency key{" "}
                  <span className="font-mono">{verificationMutation.data.idempotencyKey}</span>.
                </Alert>
              ) : null}
              {verificationMutation.isError ? (
                <Alert variant="danger" title="Job Dispatch Failed" className="mt-3">
                  {verificationMutation.error instanceof Error
                    ? verificationMutation.error.message
                    : "Unable to queue verification job."}
                </Alert>
              ) : null}
            </CardContent>
          </Card>
        ) : null}
      </main>
    </div>
  );
}
