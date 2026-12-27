import { loadServerConfig } from "@plantivo/config/server";
import { createLogger } from "@plantivo/logger";

import { createApiApp } from "./app.js";
import { createApiBossClient } from "./infrastructure/boss.js";
import { createApiDatabasePool } from "./infrastructure/db.js";

async function startServer(): Promise<void> {
  const config = loadServerConfig();
  const logger = createLogger({
    service: "plantivo-api",
    level: config.LOG_LEVEL,
    environment: config.APP_ENV,
  });

  const dbHandle = createApiDatabasePool(config.DATABASE_URL);
  const bossHandle = await createApiBossClient(config, logger);

  const app = createApiApp({
    config,
    logger,
    pool: dbHandle.pool,
    enqueueVerificationJob: bossHandle.enqueueVerificationJob,
    // Phase 1 default: fail closed until Phase 2 authentication is implemented
    principalResolver: () => null,
  });

  const server = app.listen(config.API_PORT, "0.0.0.0", () => {
    logger.info({ port: config.API_PORT, env: config.APP_ENV }, "Plantivo API server listening");
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "Shutting down Plantivo API server...");
    server.close(async () => {
      await bossHandle.close().catch(() => undefined);
      await dbHandle.close().catch(() => undefined);
      logger.info("Plantivo API server shutdown complete");
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

startServer().catch((err: unknown) => {
  console.error("Failed to start Plantivo API server:", err);
  process.exit(1);
});
