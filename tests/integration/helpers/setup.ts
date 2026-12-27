import { loadDotEnvIfPresent, loadServerConfig } from "@plantivo/config/server";
import {
  createDatabasePool,
  runDatabaseMigrations,
  seedDevelopmentDatabase,
} from "@plantivo/database";
import type { Pool } from "pg";

loadDotEnvIfPresent();

export interface IntegrationTestPools {
  apiPool: Pool;
  workerPool: Pool;
  platformPool: Pool;
  migratorPool: Pool;
  testUrls: {
    migrator: string;
    api: string;
    worker: string;
    platform: string;
  };
  closeAll: () => Promise<void>;
}

let initialized = false;

export async function bootstrapTestDatabase(): Promise<IntegrationTestPools> {
  const config = loadServerConfig();
  const migratorUrl =
    process.env["TEST_DATABASE_URL"] ??
    "postgresql://plantivo_migrator:plantivo_dev_migrator_pass@127.0.0.1:5432/plantivo_test";
  const apiUrl =
    process.env["TEST_API_DATABASE_URL"] ??
    "postgresql://plantivo_api:plantivo_dev_api_pass@127.0.0.1:5432/plantivo_test";
  const workerUrl =
    process.env["TEST_WORKER_DATABASE_URL"] ??
    "postgresql://plantivo_worker:plantivo_dev_worker_pass@127.0.0.1:5432/plantivo_test";
  const platformUrl =
    process.env["TEST_PLATFORM_DATABASE_URL"] ??
    "postgresql://plantivo_platform_api:plantivo_dev_platform_pass@127.0.0.1:5432/plantivo_test";

  if (!initialized) {
    await runDatabaseMigrations(migratorUrl);
    await seedDevelopmentDatabase(migratorUrl);
    initialized = true;
  }

  const apiHandle = createDatabasePool(apiUrl, { ...config, DATABASE_POOL_MAX: 4 });
  const workerHandle = createDatabasePool(workerUrl, { ...config, DATABASE_POOL_MAX: 4 });
  const platformHandle = createDatabasePool(platformUrl, { ...config, DATABASE_POOL_MAX: 2 });
  const migratorHandle = createDatabasePool(migratorUrl, { ...config, DATABASE_POOL_MAX: 2 });

  return {
    apiPool: apiHandle.pool,
    workerPool: workerHandle.pool,
    platformPool: platformHandle.pool,
    migratorPool: migratorHandle.pool,
    testUrls: {
      migrator: migratorUrl,
      api: apiUrl,
      worker: workerUrl,
      platform: platformUrl,
    },
    closeAll: async () => {
      await Promise.all([
        apiHandle.close(),
        workerHandle.close(),
        platformHandle.close(),
        migratorHandle.close(),
      ]);
    },
  };
}
