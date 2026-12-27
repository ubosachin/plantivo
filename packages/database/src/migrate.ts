import path from "node:path";
import { fileURLToPath } from "node:url";

import { loadServerConfig } from "@plantivo/config/server";
import { createLogger } from "@plantivo/logger";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool, type PoolClient } from "pg";

import { recordAuditEvent } from "./audit.js";
import * as schema from "./schema/index.js";

const PRE_MIGRATION_SCHEMAS = [
  "drizzle",
  "pgboss",
  "workspace",
  "billing",
  "sales",
  "engineering",
  "procurement",
  "inventory",
  "manufacturing",
  "quality",
  "logistics",
  "finance",
  "hrms",
  "documents",
  "analytics",
];

async function ensureSchemas(client: PoolClient, hasOwnerRole: boolean): Promise<void> {
  for (const name of PRE_MIGRATION_SCHEMAS) {
    if (hasOwnerRole) {
      await client.query(`CREATE SCHEMA IF NOT EXISTS "${name}" AUTHORIZATION plantivo_owner`);
    } else {
      await client.query(`CREATE SCHEMA IF NOT EXISTS "${name}"`);
    }
  }
}

export async function runDatabaseMigrations(
  connectionString?: string,
  migrationsFolder?: string,
): Promise<{ appliedNow: number; totalMigrations: number }> {
  const config = loadServerConfig();
  const logger = createLogger({ service: "plantivo-migrator", level: config.LOG_LEVEL });
  const dbUrl = connectionString ?? config.MIGRATION_DATABASE_URL;
  const resolvedFolder =
    migrationsFolder ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../drizzle");

  const pool = new Pool({
    connectionString: dbUrl,
    max: 2,
    connectionTimeoutMillis: config.DATABASE_CONNECTION_TIMEOUT_MS,
  });

  const client = await pool.connect();
  try {
    const ownerCheck = await client.query<{ exists: boolean }>(
      `SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_owner') AS exists`,
    );
    const hasOwnerRole = ownerCheck.rows[0]?.exists === true;

    if (hasOwnerRole) {
      try {
        await client.query("SET ROLE plantivo_owner");
      } catch {
        // Fallback if current user is superuser or cannot SET ROLE directly
      }
    }

    await ensureSchemas(client, hasOwnerRole);

    const beforeResult = await client
      .query<{ count: string }>(`SELECT count(*)::text AS count FROM drizzle.__drizzle_migrations`)
      .catch(() => ({ rows: [{ count: "0" }] }));
    const beforeCount = Number(beforeResult.rows[0]?.count ?? "0");

    const db = drizzle(client, { schema });
    await migrate(db, {
      migrationsFolder: resolvedFolder,
      migrationsSchema: "drizzle",
      migrationsTable: "__drizzle_migrations",
    });

    const afterResult = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM drizzle.__drizzle_migrations`,
    );
    const afterCount = Number(afterResult.rows[0]?.count ?? "0");
    const appliedNow = Math.max(0, afterCount - beforeCount);

    await recordAuditEvent(client, {
      scope: "PLATFORM",
      actorType: "SYSTEM",
      eventType: "DATABASE_MIGRATION_COMPLETED",
      entityType: "database",
      entityId: "plantivo",
      requestId: `migrate-${Date.now()}`,
      outcome: "success",
      safeMetadata: {
        appliedNow,
        totalMigrations: afterCount,
      },
    });

    logger.info({ appliedNow, totalMigrations: afterCount }, "Database migrations completed.");
    return { appliedNow, totalMigrations: afterCount };
  } finally {
    await client.query("RESET ROLE").catch(() => undefined);
    client.release();
    await pool.end();
  }
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  runDatabaseMigrations()
    .then((result) => {
      console.log(JSON.stringify({ ok: true, ...result }));
      process.exit(0);
    })
    .catch((err: unknown) => {
      console.error("Migration failed:", err);
      process.exit(1);
    });
}
