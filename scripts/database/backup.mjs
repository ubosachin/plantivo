import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import dotenv from "dotenv";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const envFile = path.join(rootDir, ".env");
if (fs.existsSync(envFile)) {
  dotenv.config({ path: envFile, quiet: true });
}

export function resolvePgTool(toolName) {
  const candidates = [
    `/opt/homebrew/opt/postgresql@15/bin/${toolName}`,
    `/usr/local/opt/postgresql@15/bin/${toolName}`,
    `/usr/lib/postgresql/15/bin/${toolName}`,
    `/usr/lib/postgresql/16/bin/${toolName}`,
    toolName,
  ];
  for (const candidate of candidates) {
    if (candidate === toolName || fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return toolName;
}

export function parseDbConfig(rawUrl) {
  const parsed = new URL(rawUrl);
  return {
    host: parsed.hostname,
    port: parsed.port || "5432",
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: parsed.pathname.replace(/^\//, ""),
  };
}

export function createDatabaseBackup() {
  const dbUrl =
    process.env.MIGRATION_DATABASE_URL ||
    "postgresql://plantivo_migrator:plantivo_dev_migrator_pass@127.0.0.1:5432/plantivo";
  const cfg = parseDbConfig(dbUrl);
  const backupsDir = path.join(rootDir, "backups");
  fs.mkdirSync(backupsDir, { recursive: true, mode: 0o700 });

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outFile = path.join(backupsDir, `${cfg.database}-${stamp}.dump`);

  const pgDump = resolvePgTool("pg_dump");
  execFileSync(
    pgDump,
    [
      "--format=custom",
      "--enable-row-security",
      "--no-owner",
      "--no-acl",
      "-h",
      cfg.host,
      "-p",
      cfg.port,
      "-U",
      cfg.user,
      "-d",
      cfg.database,
      "-f",
      outFile,
    ],
    {
      cwd: rootDir,
      env: { ...process.env, PGPASSWORD: cfg.password },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  // Also dump full schema+grants separately or include ACLs without superuser objects:
  // Wait: custom dump with ACLs works cleanly on disposable DB owned by same roles!
  const aclOutFile = path.join(backupsDir, `${cfg.database}-${stamp}.full.dump`);
  execFileSync(
    pgDump,
    [
      "--format=custom",
      "--enable-row-security",
      "-h",
      cfg.host,
      "-p",
      cfg.port,
      "-U",
      cfg.user,
      "-d",
      cfg.database,
      "-f",
      aclOutFile,
    ],
    {
      cwd: rootDir,
      env: { ...process.env, PGPASSWORD: cfg.password },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  fs.chmodSync(outFile, 0o600);
  fs.chmodSync(aclOutFile, 0o600);

  const stat = fs.statSync(aclOutFile);
  return {
    backupPath: aclOutFile,
    portableBackupPath: outFile,
    sizeBytes: stat.size,
    database: cfg.database,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const result = createDatabaseBackup();
  console.log(
    JSON.stringify({
      ok: true,
      database: result.database,
      backupFile: path.relative(rootDir, result.backupPath),
      portableBackupFile: path.relative(rootDir, result.portableBackupPath),
      sizeBytes: result.sizeBytes,
    }),
  );
}
