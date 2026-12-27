import os from "node:os";

import type { ServerConfig } from "@plantivo/config/server";
import type { AuthEmailTemplateKey, AuthenticationRealm } from "@plantivo/contracts";
import {
  createDatabasePool,
  recordAuditEvent,
  withCleanTransaction,
  withTenantTransaction,
} from "@plantivo/database";
import { createLogger, type Logger } from "@plantivo/logger";
import { uuidSchema } from "@plantivo/validation";
import type { Pool } from "pg";
import { PgBoss, type Job } from "pg-boss";

import { processEmailDelivery, type EmailDeliveryResult } from "./mailer.js";

export interface TenantVerificationJobPayload {
  idempotencyKey: string;
  note?: string | null;
  tenantId: string | null;
  requestId?: string;
  simulateFailure?: boolean;
}

export interface AuthEmailJobPayload {
  deliveryId: string;
  authenticationRealm: AuthenticationRealm;
  tenantId: string | null;
  templateKey: AuthEmailTemplateKey;
  requestId: string;
}

export interface WorkerRuntimeHandle {
  workerId: string;
  boss: PgBoss;
  pool: Pool;
  recordHeartbeat: (status?: "running" | "stopping" | "stopped" | "error") => Promise<void>;
  processVerificationPayload: (
    jobId: string,
    payload: TenantVerificationJobPayload,
  ) => Promise<{ skippedDuplicate: boolean; tenantId: string | null }>;
  processAuthEmailJob: (deliveryId: string, requestId?: string) => Promise<EmailDeliveryResult>;
  runPlatformNotificationSweep: () => Promise<number>;
  runWorkspaceReminderSweep: () => Promise<number>;
  runWorkspaceCleanup: (retentionDays?: number) => Promise<number>;
  runAuthCleanup: () => Promise<void>;
  stop: () => Promise<void>;
}

export async function createWorkerRuntime(options: {
  config: ServerConfig;
  logger?: Logger;
  workerId?: string;
  connectionString?: string;
}): Promise<WorkerRuntimeHandle> {
  const config = options.config;
  const logger =
    options.logger ??
    createLogger({
      service: "plantivo-worker",
      level: config.LOG_LEVEL,
      environment: config.APP_ENV,
    });

  const workerId = options.workerId ?? `worker-${os.hostname()}-${process.pid}`;
  const dbUrl = options.connectionString ?? config.WORKER_DATABASE_URL;
  const dbHandle = createDatabasePool(dbUrl);
  const { pool } = dbHandle;

  const boss = new PgBoss({
    connectionString: dbUrl,
    schema: "pgboss",
    migrate: false,
    createSchema: false,
    supervise: true,
    persistQueueStats: false,
    persistWarnings: false,
    monitorVacuum: false,
  });

  boss.on("error", (err) => {
    logger.error({ errorMessage: err.message, workerId }, "pg-boss worker error");
  });

  async function recordHeartbeat(
    status: "running" | "stopping" | "stopped" | "error" = "running",
  ): Promise<void> {
    await pool.query(
      `INSERT INTO jobs.worker_heartbeats (worker_id, worker_type, last_seen_at, status)
       VALUES ($1, 'plantivo-worker', now(), $2)
       ON CONFLICT (worker_id)
       DO UPDATE SET last_seen_at = now(), status = EXCLUDED.status`,
      [workerId, status],
    );
  }

  async function processVerificationPayload(
    jobId: string,
    payload: TenantVerificationJobPayload,
  ): Promise<{ skippedDuplicate: boolean; tenantId: string | null }> {
    const requestId = payload.requestId ?? `job-${jobId}`;

    if (payload.tenantId !== null && payload.tenantId !== undefined) {
      const parsedTenant = uuidSchema.safeParse(payload.tenantId);
      if (!parsedTenant.success) {
        throw new Error("Invalid tenantId in worker job payload.");
      }
      const tenantId = parsedTenant.data;

      try {
        return await withTenantTransaction(
          pool,
          { tenantId, scopeLevel: "TENANT" },
          async ({ client }) => {
            if (payload.simulateFailure) {
              throw new Error("Simulated worker job failure.");
            }

            const tenantRes = await client.query<{ status: string }>(
              `SELECT status FROM platform.tenants WHERE id = $1 LIMIT 1`,
              [tenantId],
            );
            const tenantRow = tenantRes.rows[0];
            if (!tenantRow || tenantRow.status === "ARCHIVED" || tenantRow.status === "SUSPENDED") {
              throw new Error(`Tenant '${tenantId}' is missing or ineligible for job execution.`);
            }

            const insertRes = await client.query<{ id: string }>(
              `INSERT INTO jobs.verification_executions (tenant_id, idempotency_key, job_id, note, status)
               VALUES ($1, $2, $3, $4, 'completed')
               ON CONFLICT (idempotency_key) DO NOTHING
               RETURNING id`,
              [tenantId, payload.idempotencyKey, jobId, payload.note ?? null],
            );

            return {
              skippedDuplicate: insertRes.rows.length === 0,
              tenantId,
            };
          },
        );
      } catch (err) {
        let recordedInTenantAudit = false;
        await withTenantTransaction(
          pool,
          { tenantId, scopeLevel: "TENANT" },
          async ({ client }) => {
            await recordAuditEvent(client, {
              scope: "TENANT",
              tenantId,
              actorType: "WORKER",
              eventType: "WORKER_JOB_FAILED",
              entityType: "verification_job",
              entityId: jobId,
              requestId,
              outcome: "failure",
              safeMetadata: {
                idempotencyKey: payload.idempotencyKey,
                errorMessage: err instanceof Error ? err.message : "Unknown worker failure",
              },
            });
            recordedInTenantAudit = true;
          },
        ).catch(() => undefined);

        if (!recordedInTenantAudit) {
          await withCleanTransaction(pool, async ({ client }) => {
            await recordAuditEvent(client, {
              scope: "PLATFORM",
              actorType: "WORKER",
              eventType: "WORKER_JOB_FAILED",
              entityType: "verification_job",
              entityId: jobId,
              requestId,
              outcome: "failure",
              safeMetadata: {
                attemptedTenantId: tenantId,
                idempotencyKey: payload.idempotencyKey,
                errorMessage: err instanceof Error ? err.message : "Unknown worker failure",
              },
            });
          }).catch(() => undefined);
        }
        throw err;
      }
    }

    try {
      return await withCleanTransaction(pool, async ({ client }) => {
        if (payload.simulateFailure) {
          throw new Error("Simulated system worker job failure.");
        }
        const insertRes = await client.query<{ id: string }>(
          `INSERT INTO jobs.verification_executions (tenant_id, idempotency_key, job_id, note, status)
           VALUES (NULL, $1, $2, $3, 'completed')
           ON CONFLICT (idempotency_key) DO NOTHING
           RETURNING id`,
          [payload.idempotencyKey, jobId, payload.note ?? null],
        );
        return {
          skippedDuplicate: insertRes.rows.length === 0,
          tenantId: null,
        };
      });
    } catch (err) {
      await withCleanTransaction(pool, async ({ client }) => {
        await recordAuditEvent(client, {
          scope: "PLATFORM",
          actorType: "WORKER",
          eventType: "WORKER_JOB_FAILED",
          entityType: "verification_job",
          entityId: jobId,
          requestId,
          outcome: "failure",
          safeMetadata: {
            idempotencyKey: payload.idempotencyKey,
            errorMessage: err instanceof Error ? err.message : "Unknown worker failure",
          },
        });
      }).catch(() => undefined);
      throw err;
    }
  }

  await boss.start();
  await recordHeartbeat("running");
  await boss.createQueue("platform-notifications").catch(() => undefined);
  await boss.createQueue("workspace-reminders").catch(() => undefined);

  async function runPlatformNotificationSweep(): Promise<number> {
    const res = await pool.query<{ inserted_count: number }>(
      `SELECT platform.generate_platform_notifications_sweep() AS inserted_count`,
    );
    return Number(res.rows[0]?.inserted_count ?? 0);
  }

  async function runWorkspaceReminderSweep(): Promise<number> {
    const res = await pool.query<{ inserted_count: number }>(
      `SELECT workspace.process_due_workspace_reminders_sweep() AS inserted_count`,
    );
    return Number(res.rows[0]?.inserted_count ?? 0);
  }

  async function runWorkspaceCleanup(retentionDays = 90): Promise<number> {
    const res = await pool.query<{ deleted_count: number }>(
      `SELECT workspace.cleanup_old_workspace_artifacts($1) AS deleted_count`,
      [retentionDays],
    );
    return Number(res.rows[0]?.deleted_count ?? 0);
  }

  await boss.work<TenantVerificationJobPayload>(
    "tenant-verification",
    async (jobs: Job<TenantVerificationJobPayload>[]) => {
      for (const job of jobs) {
        const result = await processVerificationPayload(job.id, job.data);
        logger.info(
          {
            jobId: job.id,
            tenantId: result.tenantId,
            skippedDuplicate: result.skippedDuplicate,
          },
          "Processed tenant-verification job",
        );
      }
    },
  );

  await boss.work<AuthEmailJobPayload>(
    "send-auth-email",
    async (jobs: Job<AuthEmailJobPayload>[]) => {
      for (const job of jobs) {
        await processEmailDelivery({
          pool,
          config,
          logger,
          deliveryId: job.data.deliveryId,
          requestId: job.data.requestId,
        });
      }
    },
  );

  await boss.work<Record<string, unknown>>(
    "platform-notifications",
    async (jobs: Job<Record<string, unknown>>[]) => {
      for (const job of jobs) {
        const insertedCount = await runPlatformNotificationSweep();
        logger.info({ jobId: job.id, insertedCount }, "Processed platform-notifications sweep");
      }
    },
  );

  await boss.work<Record<string, unknown>>(
    "workspace-reminders",
    async (jobs: Job<Record<string, unknown>>[]) => {
      for (const job of jobs) {
        const insertedCount = await runWorkspaceReminderSweep();
        logger.info({ jobId: job.id, insertedCount }, "Processed workspace-reminders sweep");
      }
    },
  );

  await boss.schedule("workspace-reminders", "* * * * *", {}).catch((err: unknown) => {
    logger.warn(
      { errorMessage: err instanceof Error ? err.message : String(err) },
      "Failed to schedule recurring workspace-reminders sweep",
    );
  });

  await boss.work<Record<string, unknown>>("system-heartbeat", async (jobs) => {
    for (const job of jobs) {
      await recordHeartbeat("running");
      logger.debug({ jobId: job.id, workerId }, "Processed system heartbeat job");
    }
  });

  async function runAuthCleanup(): Promise<void> {
    await pool.query(`SELECT jobs.cleanup_expired_auth_artifacts(30)`).catch((err: unknown) => {
      logger.warn(
        { errorMessage: err instanceof Error ? err.message : String(err) },
        "Auth artifact cleanup check warning",
      );
    });
  }

  const interval = setInterval(() => {
    recordHeartbeat("running").catch((err: unknown) => {
      logger.warn(
        { workerId, errorMessage: err instanceof Error ? err.message : String(err) },
        "Failed to update worker heartbeat",
      );
    });
  }, config.WORKER_HEARTBEAT_INTERVAL_MS);
  interval.unref();

  const reminderInterval = setInterval(
    () => {
      runWorkspaceReminderSweep().catch((err: unknown) => {
        logger.warn(
          { workerId, errorMessage: err instanceof Error ? err.message : String(err) },
          "Workspace reminder sweep tick failed",
        );
      });
    },
    Math.max(config.WORKER_HEARTBEAT_INTERVAL_MS * 3, 15_000),
  );
  reminderInterval.unref();

  return {
    workerId,
    boss,
    pool,
    recordHeartbeat,
    processVerificationPayload,
    runPlatformNotificationSweep,
    runWorkspaceReminderSweep,
    runWorkspaceCleanup,
    processAuthEmailJob: (deliveryId: string, requestId?: string) =>
      processEmailDelivery({
        pool,
        config,
        logger,
        deliveryId,
        ...(requestId !== undefined ? { requestId } : {}),
      }),
    runAuthCleanup,
    stop: async () => {
      clearInterval(interval);
      clearInterval(reminderInterval);
      await recordHeartbeat("stopped").catch(() => undefined);
      await boss.stop({ graceful: true, timeout: 5000 }).catch(() => undefined);
      await dbHandle.close().catch(() => undefined);
    },
  };
}
