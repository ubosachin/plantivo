import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { loadServerConfig } from "@plantivo/config/server";
import { Pool } from "pg";

export interface MigrationStatusReport {
  databaseConnected: boolean;
  appliedCount: number;
  expectedCount: number;
  pendingCount: number;
  migrations: Array<{
    hash: string;
    createdAt: string;
  }>;
}

export async function getDatabaseMigrationStatus(
  connectionString?: string,
): Promise<MigrationStatusReport> {
  const config = loadServerConfig();
  const journalPath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../drizzle/meta/_journal.json",
  );

  let expectedCount = 0;
  if (fs.existsSync(journalPath)) {
    const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as {
      entries?: unknown[];
    };
    expectedCount = Array.isArray(journal.entries) ? journal.entries.length : 0;
  }

  const pool = new Pool({
    connectionString: connectionString ?? config.DATABASE_URL,
    max: 1,
    connectionTimeoutMillis: config.DATABASE_CONNECTION_TIMEOUT_MS,
  });

  try {
    const result = await pool.query<{ hash: string; created_at: string }>(
      `SELECT hash, created_at::text FROM drizzle.__drizzle_migrations ORDER BY id ASC`,
    );
    const appliedCount = result.rows.length;
    return {
      databaseConnected: true,
      appliedCount,
      expectedCount,
      pendingCount: Math.max(0, expectedCount - appliedCount),
      migrations: result.rows.map((r) => ({ hash: r.hash, createdAt: r.created_at })),
    };
  } catch {
    return {
      databaseConnected: false,
      appliedCount: 0,
      expectedCount,
      pendingCount: expectedCount,
      migrations: [],
    };
  } finally {
    await pool.end();
  }
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  getDatabaseMigrationStatus()
    .then((report) => {
      console.log(JSON.stringify(report, null, 2));
      process.exit(report.databaseConnected && report.pendingCount === 0 ? 0 : 1);
    })
    .catch((err: unknown) => {
      console.error("Status check failed:", err);
      process.exit(1);
    });
}
