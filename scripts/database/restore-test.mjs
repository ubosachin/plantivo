import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createDatabaseBackup, parseDbConfig, resolvePgTool } from "./backup.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function runPsql(pgBin, cfg, database, sql, extraEnv = {}) {
  return execFileSync(
    pgBin,
    ["-v", "ON_ERROR_STOP=1", "-h", cfg.host, "-p", cfg.port, "-d", database, "-tAc", sql],
    {
      cwd: rootDir,
      encoding: "utf8",
      env: { ...process.env, ...extraEnv },
      stdio: ["ignore", "pipe", "pipe"],
    },
  ).trim();
}

function runRestoreVerification() {
  const backup = createDatabaseBackup();
  const migUrl =
    process.env.MIGRATION_DATABASE_URL ||
    "postgresql://plantivo_migrator:plantivo_dev_migrator_pass@127.0.0.1:5432/plantivo";
  const cfg = parseDbConfig(migUrl);

  const disposableDb = `plantivo_restore_test_${Date.now()}`;
  const psqlBin = resolvePgTool("psql");
  const pgRestoreBin = resolvePgTool("pg_restore");
  const adminDb = process.env.PGDATABASE || "postgres";

  try {
    // Create disposable restore DB (never touches development or production DBs)
    runPsql(
      psqlBin,
      cfg,
      adminDb,
      `CREATE DATABASE "${disposableDb}" OWNER plantivo_migrator ENCODING 'UTF8'`,
    );
    runPsql(
      psqlBin,
      cfg,
      disposableDb,
      `GRANT CREATE ON DATABASE "${disposableDb}" TO plantivo_owner, plantivo_migrator;
       GRANT CONNECT ON DATABASE "${disposableDb}" TO plantivo_api, plantivo_worker, plantivo_platform_api;`,
    );

    execFileSync(
      pgRestoreBin,
      [
        "--no-owner",
        "--role=plantivo_owner",
        "--exit-on-error",
        "-h",
        cfg.host,
        "-p",
        cfg.port,
        "-U",
        cfg.user,
        "-d",
        disposableDb,
        backup.backupPath,
      ],
      {
        cwd: rootDir,
        env: { ...process.env, PGPASSWORD: cfg.password },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );

    const countsRaw = runPsql(
      psqlBin,
      cfg,
      disposableDb,
      `SELECT json_build_object(
        'tenants', (SELECT count(*) FROM platform.tenants),
        'companies', (SELECT count(*) FROM core.companies),
        'plants', (SELECT count(*) FROM core.plants),
        'memberships', (SELECT count(*) FROM identity.tenant_memberships),
        'subscriptions', (SELECT count(*) FROM platform.subscriptions),
        'entitlements', (SELECT count(*) FROM platform.tenant_entitlements),
        'modules', (SELECT count(*) FROM platform.modules),
        'foreignKeys', (SELECT count(*) FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE c.contype = 'f' AND n.nspname IN ('platform','core','identity','workspace','audit','jobs')),
        'rlsTables', (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relrowsecurity = true AND n.nspname IN ('platform','core','identity','workspace','audit','jobs')),
        'rlsPolicies', (SELECT count(*) FROM pg_policies WHERE schemaname IN ('platform','core','identity','workspace','audit','jobs')),
        'workspaceTables', (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind = 'r' AND n.nspname = 'workspace'),
        'workspaceQueue', (SELECT count(*) FROM pgboss.queue WHERE name = 'workspace-reminders'),
        'apiGrants', (SELECT count(*) FROM information_schema.role_table_grants WHERE grantee = 'plantivo_api')
      )::text`,
    );

    const summary = JSON.parse(countsRaw);
    if (
      summary.tenants < 1 ||
      summary.companies < 1 ||
      summary.modules < 1 ||
      summary.foreignKeys < 10 ||
      summary.rlsTables < 15 ||
      summary.rlsPolicies < 15 ||
      summary.workspaceTables < 10 ||
      summary.workspaceQueue < 1 ||
      summary.apiGrants < 10
    ) {
      throw new Error(`Restored database validation failed: ${countsRaw}`);
    }

    console.log(
      JSON.stringify({
        ok: true,
        disposableDatabase: disposableDb,
        backupFile: path.relative(rootDir, backup.backupPath),
        verified: summary,
      }),
    );
  } finally {
    try {
      runPsql(
        psqlBin,
        cfg,
        adminDb,
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${disposableDb}' AND pid <> pg_backend_pid()`,
      );
      runPsql(psqlBin, cfg, adminDb, `DROP DATABASE IF EXISTS "${disposableDb}"`);
    } catch (cleanupErr) {
      console.error("Failed to drop disposable database:", cleanupErr);
    }
    if (fs.existsSync(backup.backupPath)) fs.unlinkSync(backup.backupPath);
    if (fs.existsSync(backup.portableBackupPath)) fs.unlinkSync(backup.portableBackupPath);
  }
}

runRestoreVerification();
