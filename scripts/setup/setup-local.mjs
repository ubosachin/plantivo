import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const envPath = path.join(rootDir, ".env");
const envExamplePath = path.join(rootDir, ".env.example");
const initRolesPath = path.join(rootDir, "infrastructure/postgres/init-roles.sql");

function resolvePgBin(toolName) {
  const candidates = [
    `/opt/homebrew/opt/postgresql@15/bin/${toolName}`,
    `/usr/local/opt/postgresql@15/bin/${toolName}`,
    `/usr/lib/postgresql/15/bin/${toolName}`,
    toolName,
  ];
  for (const candidate of candidates) {
    if (candidate === toolName || fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return toolName;
}

function runPsql(args) {
  const psqlBin = resolvePgBin("psql");
  return execFileSync(psqlBin, ["-v", "ON_ERROR_STOP=1", ...args], {
    cwd: rootDir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function ensureEnvFile() {
  if (!fs.existsSync(envPath)) {
    fs.copyFileSync(envExamplePath, envPath);
    console.log("Created .env from .env.example");
  } else {
    console.log(".env already exists; preserving local configuration");
  }
}

function ensurePostgresDatabases() {
  const superDb = process.env.PGDATABASE ?? "postgres";
  const rolesSql = fs.readFileSync(initRolesPath, "utf8");
  execFileSync(resolvePgBin("psql"), ["-v", "ON_ERROR_STOP=1", "-d", superDb, "-c", rolesSql], {
    cwd: rootDir,
    encoding: "utf8",
  });
  console.log("Verified Plantivo PostgreSQL roles");

  for (const dbName of ["plantivo", "plantivo_test"]) {
    const exists = runPsql([
      "-d",
      superDb,
      "-tAc",
      `SELECT 1 FROM pg_database WHERE datname = '${dbName}'`,
    ]).trim();

    if (exists !== "1") {
      runPsql([
        "-d",
        superDb,
        "-c",
        `CREATE DATABASE "${dbName}" OWNER plantivo_migrator ENCODING 'UTF8'`,
      ]);
      console.log(`Created database ${dbName}`);
    } else {
      console.log(`Database ${dbName} already exists`);
    }

    runPsql([
      "-d",
      dbName,
      "-c",
      `
        REVOKE ALL ON SCHEMA public FROM PUBLIC;
        GRANT CONNECT ON DATABASE "${dbName}" TO plantivo_api, plantivo_worker, plantivo_platform_api, plantivo_migrator;
        GRANT CREATE ON DATABASE "${dbName}" TO plantivo_owner, plantivo_migrator;
      `,
    ]);
  }
}

ensureEnvFile();
ensurePostgresDatabases();
console.log("Local Plantivo setup complete.");
