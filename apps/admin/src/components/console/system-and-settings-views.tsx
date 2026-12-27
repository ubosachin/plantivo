"use client";

import type {
  PlatformBackgroundJobItem,
  PlatformSettingsState,
  PlanCode,
} from "@plantivo/contracts";
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorState,
  FilterBar,
  Input,
  Label,
  LoadingSkeleton,
  PageHeader,
  StatCard,
  StatusBadge,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  formatDisplayDateTime,
} from "@plantivo/ui";
import type { ColumnDef } from "@tanstack/react-table";
import { Activity, Database, HardDrive, Mail, RefreshCw, Server, ShieldCheck } from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { usePlatformAuth } from "../../hooks/use-platform-auth";
import {
  formatApiErrorMessage,
  hasPermission,
  useBackgroundJobs,
  usePlatformSettings,
  usePlatformSettingsHistory,
  useRetryBackgroundJob,
  useSystemHealth,
  useUpdatePlatformSettings,
} from "../../hooks/use-platform-console";
import { PermissionGuard } from "../layout/permission-guard";
import { useReauthDialog } from "../layout/reauth-context";

export function SystemHealthView() {
  const healthQuery = useSystemHealth();

  if (healthQuery.isLoading) return <LoadingSkeleton rows={6} variant="cards" />;
  if (healthQuery.error || !healthQuery.data) {
    return (
      <ErrorState
        title="Unable to Probe System Health"
        message={formatApiErrorMessage(healthQuery.error, "System telemetry probe failed.")}
      />
    );
  }

  const h = healthQuery.data;

  return (
    <PermissionGuard permission="platform.system.read">
      <div className="space-y-6">
        <PageHeader
          eyebrow={`System Diagnostics · ${h.environment} · v${h.version}`}
          title="System Health"
          description={`Live health check at ${formatDisplayDateTime(h.checkedAt)}. Infrastructure host CPU/RAM/network counters explicitly report unavailable when external APM agents are not attached.`}
          testId="system-health-heading"
          actions={
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void healthQuery.refetch()}
              disabled={healthQuery.isFetching}
            >
              <RefreshCw className={`size-3.5 ${healthQuery.isFetching ? "animate-spin" : ""}`} />
              Re-Probe Health
            </Button>
          }
        />

        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="PostgreSQL Database"
            value={h.database.status.toUpperCase()}
            description={`Latency ${h.database.latencyMs ?? 0}ms · Pool ${h.database.poolIdleCount ?? 0}/${h.database.poolTotalCount ?? 0} idle`}
            tone={h.database.status === "connected" ? "success" : "danger"}
            icon={<Database className="size-4" />}
          />
          <StatCard
            label="Applied Migrations"
            value={h.migrations.appliedCount}
            description={`Migration state: ${h.migrations.status}`}
            tone={h.migrations.status === "ready" ? "success" : "warning"}
            icon={<Activity className="size-4" />}
          />
          <StatCard
            label="Worker Process"
            value={h.worker.status.toUpperCase()}
            description={`${h.worker.activeWorkers} active · Last heartbeat ${formatDisplayDateTime(h.worker.lastHeartbeatAt)}`}
            tone={h.worker.status === "operational" ? "success" : "warning"}
            icon={<Server className="size-4" />}
          />
          <StatCard
            label="Email & Storage Adapters"
            value={`${h.emailService.driver.toUpperCase()} / ${h.storageAdapter.driver.toUpperCase()}`}
            description={`24h mail: ${h.emailService.sentLast24h} sent · ${h.emailService.failedLast24h} failed`}
            icon={<Mail className="size-4" />}
          />
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>PostgreSQL pg-boss Queues</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {h.queues.length === 0 ? (
                <p className="text-[var(--plantivo-text-secondary)]">No queue records found yet.</p>
              ) : (
                h.queues.map((q) => (
                  <div
                    key={q.queueName}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--plantivo-border)] px-3 py-2"
                  >
                    <span className="font-mono font-medium">{q.queueName}</span>
                    <div className="flex gap-2">
                      <StatusBadge status="ACTIVE" label={`${q.activeCount} active`} />
                      <StatusBadge
                        status={q.failedCount > 0 ? "FAILED" : "NORMAL"}
                        label={`${q.failedCount} failed`}
                      />
                      <StatusBadge status="COMPLETED" label={`${q.completedCount} done`} />
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Infrastructure Telemetry Honesty</CardTitle>
              <CardDescription>
                Uninstrumented container/OS metrics are never fabricated.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              <p className="flex justify-between">
                <span className="text-[var(--plantivo-text-secondary)]">Storage Driver Status</span>
                <StatusBadge status={h.storageAdapter.status} />
              </p>
              <p className="flex justify-between">
                <span className="text-[var(--plantivo-text-secondary)]">Host CPU Telemetry</span>
                <span>{h.metricsAvailability.cpuUsage}</span>
              </p>
              <p className="flex justify-between">
                <span className="text-[var(--plantivo-text-secondary)]">Host Memory Telemetry</span>
                <span>{h.metricsAvailability.memoryUsage}</span>
              </p>
              <p className="flex justify-between">
                <span className="text-[var(--plantivo-text-secondary)]">Network Throughput</span>
                <span>{h.metricsAvailability.networkThroughput}</span>
              </p>
              <p className="flex justify-between">
                <span className="text-[var(--plantivo-text-secondary)]">Last Backup Telemetry</span>
                <span>
                  {h.metricsAvailability.lastBackupTimestamp ?? "Managed by external script"}
                </span>
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </PermissionGuard>
  );
}

export function BackgroundJobsView() {
  const { data: me } = usePlatformAuth();
  const canRetry = hasPermission(me, "platform.jobs.retry");

  const [queueFilter, setQueueFilter] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("");
  const [retryTarget, setRetryTarget] = React.useState<PlatformBackgroundJobItem | null>(null);
  const [retryErr, setRetryErr] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const jobsQuery = useBackgroundJobs({
    ...(queueFilter ? { queueName: queueFilter } : {}),
    ...(statusFilter ? { status: statusFilter } : {}),
    limit: 60,
  });
  const retryMutation = useRetryBackgroundJob();

  const columns = React.useMemo<ColumnDef<PlatformBackgroundJobItem>[]>(
    () => [
      { accessorKey: "queueName", header: "Queue" },
      { accessorKey: "jobCategory", header: "Category" },
      {
        accessorKey: "tenantName",
        header: "Organization",
        cell: ({ row }) => row.original.tenantName ?? "Platform Global",
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      {
        accessorKey: "attemptCount",
        header: "Attempts",
        cell: ({ row }) => `${row.original.attemptCount} / ${row.original.retryLimit}`,
      },
      {
        accessorKey: "safeFailureCategory",
        header: "Failure Summary",
        cell: ({ row }) => row.original.safeFailureCategory ?? "—",
      },
      {
        accessorKey: "createdAt",
        header: "Created",
        cell: ({ row }) => formatDisplayDateTime(row.original.createdAt),
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) =>
          canRetry && row.original.canRetry ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => {
                setRetryErr(null);
                setRetryTarget(row.original);
              }}
            >
              Retry Job
            </Button>
          ) : (
            "—"
          ),
      },
    ],
    [canRetry],
  );

  return (
    <PermissionGuard permission="platform.system.read">
      <div className="space-y-5">
        <PageHeader
          eyebrow="System · PostgreSQL Worker Queues"
          title="Background Jobs Monitor"
          description="Inspect recent pg-boss jobs without revealing sensitive email/credential payloads. Manual retries are strictly allowlisted."
          testId="background-jobs-heading"
        />

        {notice ? <Alert variant="success">{notice}</Alert> : null}

        <FilterBar
          hasActiveFilters={Boolean(queueFilter || statusFilter)}
          onReset={() => {
            setQueueFilter("");
            setStatusFilter("");
          }}
          onRefresh={() => void jobsQuery.refetch()}
          isRefreshing={jobsQuery.isFetching}
        >
          <select
            aria-label="Filter by queue"
            value={queueFilter}
            onChange={(e) => setQueueFilter(e.target.value)}
            className="h-9 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 text-xs"
          >
            <option value="">All Queues</option>
            <option value="send-auth-email">send-auth-email</option>
            <option value="tenant-verification">tenant-verification</option>
            <option value="platform-notifications">platform-notifications</option>
            <option value="system-heartbeat">system-heartbeat</option>
          </select>
          <select
            aria-label="Filter by job state"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 text-xs"
          >
            <option value="">All States</option>
            <option value="created">Created</option>
            <option value="active">Active</option>
            <option value="retry">Retry</option>
            <option value="failed">Failed</option>
            <option value="completed">Completed</option>
          </select>
        </FilterBar>

        {jobsQuery.error ? (
          <ErrorState
            title="Unable to Load Jobs"
            message={formatApiErrorMessage(jobsQuery.error, "Job list query failed.")}
          />
        ) : jobsQuery.isLoading ? (
          <LoadingSkeleton rows={6} />
        ) : (
          <Card>
            <CardContent className="p-0">
              <DataTable
                data={jobsQuery.data ?? []}
                columns={columns}
                stickyHeader
                emptyContent={
                  <div className="p-6">
                    <EmptyState
                      title="No jobs matched"
                      description="Adjust queue or status filters."
                    />
                  </div>
                }
              />
            </CardContent>
          </Card>
        )}

        <ConfirmDialog
          open={retryTarget !== null}
          onOpenChange={(o) => !o && setRetryTarget(null)}
          title="Retry Allowlisted Background Job"
          description={`Queue: ${retryTarget?.queueName ?? ""} · Job ID: ${retryTarget?.jobId ?? ""}`}
          confirmLabel="Queue Retry"
          requireReason
          reasonMinLength={5}
          isPending={retryMutation.isPending}
          errorMessage={retryErr}
          onConfirm={async ({ reason }) => {
            if (!retryTarget) return;
            setRetryErr(null);
            try {
              await retryMutation.mutateAsync({
                jobId: retryTarget.jobId,
                queueName: retryTarget.queueName as
                  "tenant-verification" | "platform-notifications",
                reason,
              });
              setRetryTarget(null);
              setNotice(`Job ${retryTarget.jobId} requeued successfully.`);
            } catch (err) {
              setRetryErr(formatApiErrorMessage(err, "Job retry denied."));
            }
          }}
        />
      </div>
    </PermissionGuard>
  );
}

function PlatformSettingsForm({ settings }: { settings: PlatformSettingsState }) {
  const reauth = useReauthDialog();
  const { data: me } = usePlatformAuth();
  const canUpdate = hasPermission(me, "platform.settings.update");

  const historyQuery = usePlatformSettingsHistory();
  const updateMutation = useUpdatePlatformSettings();

  const [productName, setProductName] = React.useState(settings.general.productDisplayName);
  const [supportEmail, setSupportEmail] = React.useState(settings.general.supportEmail);
  const [supportPhone, setSupportPhone] = React.useState(settings.general.supportPhone);
  const [defaultTimezone, setDefaultTimezone] = React.useState(settings.general.defaultTimezone);
  const [defaultLanguage, setDefaultLanguage] = React.useState(settings.general.defaultLanguage);
  const [defaultCurrency, setDefaultCurrency] = React.useState(settings.general.defaultCurrency);
  const [dateFormat, setDateFormat] = React.useState<
    "YYYY-MM-DD" | "DD/MM/YYYY" | "MM/DD/YYYY" | "MEDIUM_TEXT"
  >(settings.general.dateDisplayFormat);

  const [trialPlan, setTrialPlan] = React.useState<PlanCode>(
    settings.organizationDefaults.defaultTrialPlanCode,
  );
  const [trialDays, setTrialDays] = React.useState(
    String(settings.organizationDefaults.defaultTrialDays),
  );
  const [usageThreshold, setUsageThreshold] = React.useState(
    String(settings.organizationDefaults.usageWarningThresholdPercent),
  );

  const [trialReminderDays, setTrialReminderDays] = React.useState(
    String(settings.notifications.trialReminderDaysBefore),
  );
  const [expiryReminderDays, setExpiryReminderDays] = React.useState(
    String(settings.notifications.subscriptionExpiryReminderDaysBefore),
  );
  const [notifyJobFailures, setNotifyJobFailures] = React.useState(
    settings.notifications.notifyOnJobFailures,
  );
  const [notifySecurity, setNotifySecurity] = React.useState(
    settings.notifications.notifyOnSecurityEvents,
  );

  const [reason, setReason] = React.useState("");
  const [notice, setNotice] = React.useState<string | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  async function saveAllSettings() {
    setErrorMsg(null);
    setNotice(null);
    try {
      await updateMutation.mutateAsync({
        general: {
          productDisplayName: productName,
          supportEmail,
          supportPhone,
          defaultTimezone,
          defaultLanguage,
          defaultCurrency: defaultCurrency.toUpperCase(),
          dateDisplayFormat: dateFormat,
        },
        organizationDefaults: {
          defaultTrialPlanCode: trialPlan,
          defaultTrialDays: Number(trialDays),
          usageWarningThresholdPercent: Number(usageThreshold),
          defaultLanguage,
          defaultTimezone,
        },
        notifications: {
          trialReminderDaysBefore: Number(trialReminderDays),
          subscriptionExpiryReminderDaysBefore: Number(expiryReminderDays),
          usageWarningThresholdPercent: Number(usageThreshold),
          notifyOnJobFailures: notifyJobFailures,
          notifyOnSecurityEvents: notifySecurity,
        },
        reason,
      });
      setReason("");
      setNotice("Global Platform Settings saved cleanly with audit trail entry.");
    } catch (err) {
      setErrorMsg(reauth.handleMutationError(err, () => void saveAllSettings()));
    }
  }

  const sec = settings.securitySummary;

  return (
    <PermissionGuard permission="platform.settings.read">
      <div className="space-y-6">
        <PageHeader
          eyebrow="System · Global Configuration"
          title="Platform Settings"
          description="Global platform product defaults, onboarding templates, alert thresholds, and immutable security controls."
          testId="platform-settings-heading"
        />

        {notice ? <Alert variant="success">{notice}</Alert> : null}
        {errorMsg ? <Alert variant="danger">{errorMsg}</Alert> : null}

        <Tabs defaultValue="general">
          <TabsList className="flex h-auto flex-wrap justify-start">
            <TabsTrigger value="general">General & Org Defaults</TabsTrigger>
            <TabsTrigger value="notifications">Notification Rules</TabsTrigger>
            <TabsTrigger value="security">Security Controls Summary</TabsTrigger>
            <TabsTrigger value="history">Change History</TabsTrigger>
          </TabsList>

          <TabsContent value="general" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>General & Default Organization Policy</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="set-prod-name">Product Display Name</Label>
                  <Input
                    id="set-prod-name"
                    disabled={!canUpdate}
                    value={productName}
                    onChange={(e) => setProductName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="set-support-email">Support Email</Label>
                  <Input
                    id="set-support-email"
                    disabled={!canUpdate}
                    value={supportEmail}
                    onChange={(e) => setSupportEmail(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="set-support-phone">Support Phone</Label>
                  <Input
                    id="set-support-phone"
                    disabled={!canUpdate}
                    value={supportPhone}
                    onChange={(e) => setSupportPhone(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="set-tz">Default Timezone</Label>
                  <Input
                    id="set-tz"
                    disabled={!canUpdate}
                    value={defaultTimezone}
                    onChange={(e) => setDefaultTimezone(e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="set-curr">Currency</Label>
                    <Input
                      id="set-curr"
                      maxLength={3}
                      disabled={!canUpdate}
                      value={defaultCurrency}
                      onChange={(e) => setDefaultCurrency(e.target.value.toUpperCase())}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="set-lang">Language</Label>
                    <Input
                      id="set-lang"
                      disabled={!canUpdate}
                      value={defaultLanguage}
                      onChange={(e) => setDefaultLanguage(e.target.value)}
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="set-date-fmt">Date Display Format</Label>
                  <select
                    id="set-date-fmt"
                    disabled={!canUpdate}
                    value={dateFormat}
                    onChange={(e) =>
                      setDateFormat(
                        e.target.value as
                          "YYYY-MM-DD" | "DD/MM/YYYY" | "MM/DD/YYYY" | "MEDIUM_TEXT",
                      )
                    }
                    className="flex h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-sm"
                  >
                    <option value="MEDIUM_TEXT">Medium Text (Dec 27, 2026)</option>
                    <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                    <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                    <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="set-trial-plan">Default Trial Plan</Label>
                  <select
                    id="set-trial-plan"
                    disabled={!canUpdate}
                    value={trialPlan}
                    onChange={(e) => setTrialPlan(e.target.value as PlanCode)}
                    className="flex h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-sm"
                  >
                    <option value="STARTER">STARTER</option>
                    <option value="PROFESSIONAL">PROFESSIONAL</option>
                    <option value="ENTERPRISE">ENTERPRISE</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="set-trial-days">Default Trial Days</Label>
                    <Input
                      id="set-trial-days"
                      type="number"
                      min={1}
                      max={90}
                      disabled={!canUpdate}
                      value={trialDays}
                      onChange={(e) => setTrialDays(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="set-usage-thresh">Quota Warning %</Label>
                    <Input
                      id="set-usage-thresh"
                      type="number"
                      min={50}
                      max={99}
                      disabled={!canUpdate}
                      value={usageThreshold}
                      onChange={(e) => setUsageThreshold(e.target.value)}
                      data-testid="settings-usage-threshold-input"
                    />
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="notifications">
            <Card>
              <CardHeader>
                <CardTitle>Alerting Thresholds & Worker Sweep Policy</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="set-trial-rem">Trial Reminder Days Before Expiry</Label>
                  <Input
                    id="set-trial-rem"
                    type="number"
                    min={1}
                    max={30}
                    disabled={!canUpdate}
                    value={trialReminderDays}
                    onChange={(e) => setTrialReminderDays(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="set-sub-rem">Subscription Reminder Days Before Expiry</Label>
                  <Input
                    id="set-sub-rem"
                    type="number"
                    min={1}
                    max={60}
                    disabled={!canUpdate}
                    value={expiryReminderDays}
                    onChange={(e) => setExpiryReminderDays(e.target.value)}
                  />
                </div>
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    disabled={!canUpdate}
                    checked={notifyJobFailures}
                    onChange={(e) => setNotifyJobFailures(e.target.checked)}
                  />
                  <span>Emit operational alerts for failed pg-boss background jobs</span>
                </label>
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    disabled={!canUpdate}
                    checked={notifySecurity}
                    onChange={(e) => setNotifySecurity(e.target.checked)}
                  />
                  <span>Emit security alerts on platform privilege modifications</span>
                </label>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="security">
            <Card>
              <CardHeader>
                <CardTitle>Protected Global Security Posture</CardTitle>
                <CardDescription>
                  Enforced by server policies; cannot be weakened from the browser.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 text-xs sm:grid-cols-2">
                <p>
                  Platform Mandatory MFA: <StatusBadge status="ACTIVE" label="Mandatory" />
                </p>
                <p>Minimum Password Length: {sec.minPasswordLength} characters (Argon2id)</p>
                <p>Console Idle Timeout: {sec.platformSessionIdleMinutes} minutes</p>
                <p>Console Absolute Timeout: {sec.platformSessionAbsoluteHours} hours</p>
                <p>Sensitive Action Reauthentication Window: {sec.platformReauthMinutes} minutes</p>
                <p>
                  Lockout Policy: {sec.loginFailureThreshold} failures →{" "}
                  {sec.loginRestrictionMinutes}m cool-down
                </p>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="history">
            <Card>
              <CardHeader>
                <CardTitle>Settings Change History</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {(historyQuery.data?.items ?? []).map((h) => (
                  <div key={h.id} className="rounded border border-[var(--plantivo-border)] p-3">
                    <div className="flex flex-wrap justify-between gap-2 font-medium">
                      <span>{h.settingKey}</span>
                      <span>{formatDisplayDateTime(h.createdAt)}</span>
                    </div>
                    <p className="text-[var(--plantivo-text-secondary)]">
                      By {h.actorEmail ?? "System"} · Reason: {h.reason ?? "—"}
                    </p>
                  </div>
                ))}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {canUpdate ? (
          <Card>
            <CardContent className="flex flex-col gap-3 pt-4 sm:flex-row sm:items-end">
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="set-save-reason">Change Reason (Required for Audit Log)</Label>
                <Input
                  id="set-save-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Document change rationale..."
                  data-testid="settings-reason-input"
                />
              </div>
              <Button
                type="button"
                disabled={updateMutation.isPending || reason.trim().length < 5}
                onClick={() => void saveAllSettings()}
                data-testid="settings-save-btn"
              >
                {updateMutation.isPending ? "Saving..." : "Save Settings"}
              </Button>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </PermissionGuard>
  );
}

export function PlatformSettingsView() {
  const settingsQuery = usePlatformSettings();

  if (settingsQuery.isLoading) return <LoadingSkeleton rows={5} />;
  if (settingsQuery.error || !settingsQuery.data) {
    return (
      <ErrorState
        title="Unable to Load Platform Settings"
        message={formatApiErrorMessage(settingsQuery.error, "Settings fetch failed.")}
      />
    );
  }

  const verKey = `${settingsQuery.data.versions.general}-${settingsQuery.data.versions.organizationDefaults}-${settingsQuery.data.versions.notifications}`;
  return <PlatformSettingsForm key={verKey} settings={settingsQuery.data} />;
}

export function ProfileView() {
  const { data: me } = usePlatformAuth();
  if (!me) return <LoadingSkeleton rows={4} />;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Account · Operator Identity"
        title="My Console Profile"
        description="Authenticated Plantivo Console session details, assigned platform role, and granted capabilities."
        testId="profile-heading"
        badge={<StatusBadge status={me.platformRole} />}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Operator & Session Metadata</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <p>
              <strong>Name:</strong> {me.displayName}
            </p>
            <p>
              <strong>Email:</strong> {me.normalizedEmail}
            </p>
            <p>
              <strong>Role:</strong> {me.platformRole}
            </p>
            <p>
              <strong>Session Authentication Level:</strong> {me.session.authenticationLevel}
            </p>
            <p>
              <strong>Recovery Codes Remaining:</strong> {me.recoveryCodesRemaining}
            </p>
            <p>
              <strong>Last Login:</strong> {formatDisplayDateTime(me.lastLoginAt)}
            </p>
            <div className="flex flex-wrap gap-2 pt-3">
              <Link href="/settings/security">
                <Button type="button" variant="secondary" size="sm">
                  <ShieldCheck className="size-3.5" />
                  Account Security & MFA
                </Button>
              </Link>
              <Link href="/settings/sessions">
                <Button type="button" variant="secondary" size="sm">
                  <HardDrive className="size-3.5" />
                  My Device Sessions
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Granted Platform Permissions ({me.permissions.length})</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-1.5">
            {me.permissions.map((perm) => (
              <code
                key={perm}
                className="rounded bg-[var(--plantivo-surface-elevated)] px-2 py-1 text-[11px]"
              >
                {perm}
              </code>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
