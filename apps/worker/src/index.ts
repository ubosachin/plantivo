import { loadServerConfig } from "@plantivo/config/server";
import { createLogger } from "@plantivo/logger";

import { createWorkerRuntime } from "./worker.js";

async function main(): Promise<void> {
  const config = loadServerConfig();
  const logger = createLogger({
    service: "plantivo-worker",
    level: config.LOG_LEVEL,
    environment: config.APP_ENV,
  });

  const runtime = await createWorkerRuntime({ config, logger });
  logger.info({ workerId: runtime.workerId }, "Plantivo background worker started");

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal, workerId: runtime.workerId }, "Shutting down Plantivo worker...");
    await runtime.stop();
    logger.info({ workerId: runtime.workerId }, "Plantivo worker stopped cleanly");
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err: unknown) => {
  console.error("Failed to start Plantivo worker:", err);
  process.exit(1);
});
