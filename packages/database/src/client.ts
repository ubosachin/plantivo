import { loadServerConfig, type ServerConfig } from "@plantivo/config/server";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, type PoolClient } from "pg";

import * as schema from "./schema/index.js";

export type PlantivoDatabase = NodePgDatabase<typeof schema>;

export interface DatabasePoolHandle {
  pool: Pool;
  db: PlantivoDatabase;
  close: () => Promise<void>;
}

export function createDatabasePool(
  connectionString?: string,
  overrides?: Partial<ServerConfig>,
): DatabasePoolHandle {
  const config = loadServerConfig();
  const url = connectionString ?? config.DATABASE_URL;

  const pool = new Pool({
    connectionString: url,
    max: overrides?.DATABASE_POOL_MAX ?? config.DATABASE_POOL_MAX,
    connectionTimeoutMillis:
      overrides?.DATABASE_CONNECTION_TIMEOUT_MS ?? config.DATABASE_CONNECTION_TIMEOUT_MS,
    idleTimeoutMillis: overrides?.DATABASE_IDLE_TIMEOUT_MS ?? config.DATABASE_IDLE_TIMEOUT_MS,
    statement_timeout:
      overrides?.DATABASE_STATEMENT_TIMEOUT_MS ?? config.DATABASE_STATEMENT_TIMEOUT_MS,
  });

  const db = drizzle(pool, { schema });

  return {
    pool,
    db,
    close: async () => {
      await pool.end();
    },
  };
}

export type TransactionExecutor = {
  db: NodePgDatabase<typeof schema>;
  client: PoolClient;
};
