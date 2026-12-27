import type { ServerConfig } from "@plantivo/config/server";
import type { PlatformBackgroundJobItem, PlatformSystemHealthResponse } from "@plantivo/contracts";
import { recordAuditEvent, withUserTransaction } from "@plantivo/database";
import type { Pool } from "pg";

import { AppError } from "../../../common/errors.js";
import { probeSystemReadiness } from "../../health/health.routes.js";
import { rethrowBoundaryAppError } from "../console/console-auth.middleware.js";

const ALLOWLISTED_RETRY_QUEUES = new Set(["tenant-verification", "platform-notifications"]);

function mapQueueCategory(queueName: string): string {
  switch (queueName) {
    case "send-auth-email":
      return "Authentication & Security Mail";
    case "tenant-verification":
      return "Tenant Diagnostics";
    case "platform-notifications":
      return "Platform Notification Sweep";
    default:
      return "Background Task";
  }
}

export async function getPlatformSystemHealth(params: {
  platformPool: Pool;
  config: ServerConfig;
  actorUserId: string;
}): Promise<PlatformSystemHealthResponse> {
  const readiness = await probeSystemReadiness(params.platformPool, params.config);

  const extra = await withUserTransaction(
    params.platformPool,
    params.actorUserId,
    async ({ client }) => {
      const [emailRes, queuesRes] = await Promise.all([
        client.query<{ sent_24h: string; failed_24h: string }>(
          `SELECT
             count(*) FILTER (WHERE status = 'sent' AND created_at >= now() - interval '24 hours')::text AS sent_24h,
             count(*) FILTER (WHERE status = 'failed' AND created_at >= now() - interval '24 hours')::text AS failed_24h
           FROM jobs.email_deliveries`,
        ),
        client.query<{
          queue_name: string;
          active_count: number;
          retry_count: number;
          failed_count: number;
          completed_count: number;
        }>(`SELECT * FROM platform.list_pgboss_queue_summary()`),
      ]);

      return {
        emailStats: emailRes.rows[0],
        queues: queuesRes.rows,
      };
    },
  );

  const emailDriver = params.config.EMAIL_DRIVER === "smtp" ? "smtp" : "local";
  const emailConfigured = emailDriver === "local" ? true : Boolean(params.config.SMTP_HOST);
  const storageDriver = params.config.STORAGE_DRIVER === "s3" ? "s3" : "local";
  const storageReady = storageDriver === "local" ? true : Boolean(params.config.AWS_S3_BUCKET);

  return {
    apiStatus: "operational",
    version: params.config.APP_VERSION,
    environment: params.config.APP_ENV,
    checkedAt: new Date().toISOString(),
    database: {
      status: readiness.database.status,
      latencyMs: readiness.database.latencyMs,
      poolTotalCount: params.platformPool.totalCount,
      poolIdleCount: params.platformPool.idleCount,
      poolWaitingCount: params.platformPool.waitingCount,
    },
    migrations: readiness.migrations,
    worker: readiness.worker,
    emailService: {
      driver: emailDriver,
      status: emailConfigured ? "configured" : "not_configured",
      sentLast24h: Number(extra.emailStats?.sent_24h ?? "0"),
      failedLast24h: Number(extra.emailStats?.failed_24h ?? "0"),
    },
    storageAdapter: {
      driver: storageDriver,
      status: storageReady ? "ready" : "not_configured",
    },
    queues: extra.queues.map((q) => ({
      queueName: q.queue_name,
      activeCount: q.active_count,
      retryCount: q.retry_count,
      failedCount: q.failed_count,
      completedCount: q.completed_count,
    })),
    metricsAvailability: {
      cpuUsage: "Monitoring not configured",
      memoryUsage: "Monitoring not configured",
      networkThroughput: "Monitoring not configured",
      lastBackupTimestamp: null,
    },
  };
}

export async function listBackgroundJobs(params: {
  platformPool: Pool;
  actorUserId: string;
  queueName?: string | undefined;
  status?: string | undefined;
  tenantId?: string | undefined;
  limit?: number | undefined;
}): Promise<PlatformBackgroundJobItem[]> {
  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const [jobsRes, tenantsRes] = await Promise.all([
      client.query<{
        job_id: string;
        queue_name: string;
        tenant_id: string | null;
        status: string;
        attempt_count: number;
        retry_limit: number;
        safe_failure_category: string | null;
        created_at: Date;
        started_at: Date | null;
        completed_at: Date | null;
      }>(`SELECT * FROM platform.list_pgboss_jobs($1, $2, $3, $4)`, [
        params.queueName ?? null,
        params.status ?? null,
        params.tenantId ?? null,
        params.limit ?? 50,
      ]),
      client.query<{ id: string; display_name: string }>(
        `SELECT id, display_name FROM platform.tenants`,
      ),
    ]);

    const tMap = new Map<string, string>();
    for (const t of tenantsRes.rows) tMap.set(t.id, t.display_name);

    return jobsRes.rows.map((r) => ({
      jobId: r.job_id,
      queueName: r.queue_name,
      jobCategory: mapQueueCategory(r.queue_name),
      tenantId: r.tenant_id,
      tenantName: r.tenant_id ? (tMap.get(r.tenant_id) ?? null) : null,
      status: r.status,
      attemptCount: r.attempt_count,
      retryLimit: r.retry_limit,
      canRetry:
        ALLOWLISTED_RETRY_QUEUES.has(r.queue_name) &&
        (r.status === "failed" || r.status === "cancelled"),
      safeFailureCategory: r.safe_failure_category,
      createdAt: new Date(r.created_at).toISOString(),
      startedAt: r.started_at ? new Date(r.started_at).toISOString() : null,
      completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null,
    }));
  });
}

export async function getBackgroundJobDetail(params: {
  platformPool: Pool;
  actorUserId: string;
  jobId: string;
}): Promise<PlatformBackgroundJobItem> {
  const jobs = await listBackgroundJobs({
    platformPool: params.platformPool,
    actorUserId: params.actorUserId,
    limit: 100,
  });
  const found = jobs.find((j) => j.jobId === params.jobId);
  if (!found) {
    throw new AppError({
      statusCode: 404,
      code: "NOT_FOUND",
      message: "Background job was not found in recent queue records.",
    });
  }
  return found;
}

export async function retryBackgroundJob(params: {
  platformPool: Pool;
  actorUserId: string;
  jobId: string;
  queueName: string;
  reason: string;
  requestId: string;
}) {
  if (!ALLOWLISTED_RETRY_QUEUES.has(params.queueName)) {
    throw new AppError({
      statusCode: 403,
      code: "FORBIDDEN",
      message: `Queue '${params.queueName}' is not allowlisted for manual retry.`,
    });
  }

  try {
    return await withUserTransaction(
      params.platformPool,
      params.actorUserId,
      async ({ client }) => {
        const res = await client.query<{ job_id: string; queue_name: string; new_state: string }>(
          `SELECT * FROM platform.retry_allowlisted_pgboss_job($1, $2)`,
          [params.queueName, params.jobId],
        );
        const row = res.rows[0]!;
        await recordAuditEvent(client, {
          scope: "PLATFORM",
          actorUserId: params.actorUserId,
          actorType: "PLATFORM_ADMIN",
          eventType: "WORKER_JOB_RETRIED",
          entityType: "pgboss_job",
          entityId: row.job_id,
          requestId: params.requestId,
          outcome: "success",
          safeMetadata: {
            queueName: row.queue_name,
            newState: row.new_state,
            reason: params.reason,
          },
        });
        return {
          jobId: row.job_id,
          queueName: row.queue_name,
          newState: row.new_state,
        };
      },
    );
  } catch (err) {
    rethrowBoundaryAppError(err);
  }
}
