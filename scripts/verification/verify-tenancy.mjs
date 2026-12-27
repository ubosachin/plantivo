import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import dotenv from "dotenv";
import { Pool } from "pg";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const envFile = path.join(rootDir, ".env");
if (fs.existsSync(envFile)) {
  dotenv.config({ path: envFile, quiet: true });
}

async function verifyTenancyFoundation() {
  const migrationUrl =
    process.env.MIGRATION_DATABASE_URL ||
    "postgresql://plantivo_migrator:plantivo_dev_migrator_pass@127.0.0.1:5432/plantivo";
  const pool = new Pool({ connectionString: migrationUrl, max: 1 });
  try {
    const rlsRes = await pool.query(`
      SELECT n.nspname AS schema_name, c.relname AS table_name, c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind = 'r'
        AND n.nspname IN ('platform', 'core', 'identity', 'audit', 'jobs')
      ORDER BY 1, 2
    `);

    const roleRes = await pool.query(`
      SELECT rolname, rolsuper, rolbypassrls, rolcanlogin
      FROM pg_roles
      WHERE rolname IN ('plantivo_owner', 'plantivo_migrator', 'plantivo_api', 'plantivo_worker', 'plantivo_platform_api')
      ORDER BY rolname
    `);

    for (const role of roleRes.rows) {
      if (role.rolsuper || role.rolbypassrls) {
        throw new Error(`Security violation: role ${role.rolname} has elevated privileges.`);
      }
      if (role.rolname === "plantivo_owner" && role.rolcanlogin) {
        throw new Error("Security violation: plantivo_owner must remain NOLOGIN.");
      }
    }

    const rlsDisabledRequired = rlsRes.rows.filter(
      (r) =>
        !r.rls_enabled &&
        ![
          "modules",
          "plans",
          "plan_versions",
          "plan_modules",
          "platform_memberships",
          "users",
          "permissions",
          "platform_audit_logs",
          "worker_heartbeats",
        ].includes(r.table_name),
    );

    if (rlsDisabledRequired.length > 0) {
      throw new Error(
        `Missing RLS on tenant tables: ${rlsDisabledRequired.map((r) => `${r.schema_name}.${r.table_name}`).join(", ")}`,
      );
    }

    const envExample = path.join(rootDir, ".env.example");
    if (!fs.existsSync(envExample)) {
      throw new Error(".env.example is missing.");
    }

    console.log(
      JSON.stringify({
        ok: true,
        rlsProtectedTables: rlsRes.rows.filter((r) => r.rls_enabled).length,
        verifiedRoles: roleRes.rows.map((r) => r.rolname),
      }),
    );
  } finally {
    await pool.end();
  }
}

verifyTenancyFoundation().catch((err) => {
  console.error("Tenancy verification failed:", err);
  process.exit(1);
});
