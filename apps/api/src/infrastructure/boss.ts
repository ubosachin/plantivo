import type { ServerConfig } from "@plantivo/config/server";
import type { Logger } from "@plantivo/logger";
import { PgBoss } from "pg-boss";

export interface BossClientHandle {
  enqueueVerificationJob: (payload: {
    idempotencyKey: string;
    note?: string | undefined;
    tenantId: string | null;
    requestId: string;
  }) => Promise<string>;
  close: () => Promise<void>;
}

export async function createApiBossClient(
  config: ServerConfig,
  logger: Logger,
): Promise<BossClientHandle> {
  const boss = new PgBoss({
    connectionString: config.DATABASE_URL,
    schema: "pgboss",
    supervise: false,
    migrate: false,
    createSchema: false,
    schedule: false,
  });

  boss.on("error", (err) => {
    logger.warn({ errorMessage: err.message }, "pg-boss API client warning");
  });

  let started = false;

  async function ensureStarted(): Promise<void> {
    if (started) return;
    await boss.start();
    started = true;
  }

  return {
    enqueueVerificationJob: async (payload) => {
      await ensureStarted();
      const jobId = await boss.send("tenant-verification", payload, {
        singletonKey: payload.idempotencyKey,
        retryLimit: 3,
        retryDelay: 5,
      });
      if (!jobId) {
        return `singleton:${payload.idempotencyKey}`;
      }
      return jobId;
    },
    close: async () => {
      if (started) {
        await boss.stop({ graceful: true, timeout: 3000 });
        started = false;
      }
    },
  };
}
