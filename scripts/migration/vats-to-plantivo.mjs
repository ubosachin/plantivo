import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Pool } from "pg";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function parseArgs(argv) {
  const opts = {
    sourceDb: "vats_erp",
    targetDb: null,
    dryRun: true,
    mappingPath: null,
  };
  for (const arg of argv) {
    if (arg === "--execute") opts.dryRun = false;
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg.startsWith("--source-db=")) opts.sourceDb = arg.split("=")[1];
    else if (arg.startsWith("--target-db=")) opts.targetDb = arg.split("=")[1];
    else if (arg.startsWith("--mapping=")) opts.mappingPath = arg.split("=")[1];
  }
  return opts;
}

async function inspectLegacyDatabase(pool) {
  const companies = (
    await pool.query(
      `SELECT id, company_code, legal_name, display_name, status FROM core.companies ORDER BY company_code`,
    )
  ).rows;
  const counts = (
    await pool.query(`
      SELECT
        (SELECT count(*)::int FROM core.companies) AS companies,
        (SELECT count(*)::int FROM core.branches) AS branches,
        (SELECT count(*)::int FROM core.plants) AS plants,
        (SELECT count(*)::int FROM core.system_settings) AS system_settings,
        (SELECT count(*)::int FROM identity.users) AS users,
        (SELECT count(*)::int FROM identity.company_memberships) AS company_memberships,
        (SELECT count(*)::int FROM identity.roles) AS roles,
        (SELECT count(*)::int FROM identity.user_role_assignments) AS role_assignments,
        (SELECT count(*)::int FROM audit.audit_logs) AS audit_logs
    `)
  ).rows[0];
  return { companies, counts };
}

function validateMapping(companies, mappingConfig) {
  if (!mappingConfig || !Array.isArray(mappingConfig.companyTenantMappings)) {
    return {
      ok: false,
      reason: "AMBIGUOUS_TENANT_MAPPING",
      message:
        "Explicit company-to-tenant mapping file is required. Plantivo will never automatically merge existing companies into a single tenant or assume synthetic records belong to VATS Group.",
      unmappedCompanies: companies.map((c) => c.company_code),
    };
  }

  const byCompanyCode = new Map(mappingConfig.companyTenantMappings.map((m) => [m.companyCode, m]));
  const unmapped = companies.filter((c) => !byCompanyCode.has(c.company_code));
  if (unmapped.length > 0) {
    return {
      ok: false,
      reason: "AMBIGUOUS_TENANT_MAPPING",
      message: "One or more existing companies lack an explicit verified tenant mapping.",
      unmappedCompanies: unmapped.map((c) => c.company_code),
    };
  }

  return { ok: true, mappings: byCompanyCode };
}

async function applyExpandBackfillValidateEnforce(pool, companies, mappingMap) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Step 2: Create tenant foundation schema & registry if missing
    await client.query(`CREATE SCHEMA IF NOT EXISTS platform`);
    await client.query(`
      CREATE TABLE IF NOT EXISTS platform.tenants (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_code text UNIQUE NOT NULL,
        slug text UNIQUE NOT NULL,
        display_name text NOT NULL,
        industry text NOT NULL,
        status text NOT NULL DEFAULT 'ACTIVE',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const tenantIdByCode = new Map();
    for (const company of companies) {
      const m = mappingMap.get(company.company_code);
      const res = await client.query(
        `INSERT INTO platform.tenants (tenant_code, slug, display_name, industry, status)
         VALUES ($1, $2, $3, $4, 'ACTIVE')
         ON CONFLICT (tenant_code) DO UPDATE SET display_name = EXCLUDED.display_name
         RETURNING id`,
        [m.tenantCode, m.tenantSlug, m.tenantDisplayName, m.industry || "General"],
      );
      tenantIdByCode.set(company.company_code, res.rows[0].id);
    }

    // Step 3: Expand company-scoped tables with nullable tenant_id
    const tablesToExpand = [
      ["core", "companies", "id"],
      ["core", "branches", "company_id"],
      ["core", "plants", "company_id"],
      ["core", "system_settings", "company_id"],
      ["identity", "company_memberships", "company_id"],
      ["identity", "roles", "company_id"],
      ["identity", "user_role_assignments", "company_id"],
      ["audit", "audit_logs", "company_id"],
    ];

    for (const [schema, table] of tablesToExpand) {
      await client.query(
        `ALTER TABLE "${schema}"."${table}" ADD COLUMN IF NOT EXISTS tenant_id uuid`,
      );
    }

    // Step 5: Backfill using explicit mapping (never merging unrelated companies)
    for (const company of companies) {
      const tenantId = tenantIdByCode.get(company.company_code);
      await client.query(`UPDATE core.companies SET tenant_id = $1 WHERE id = $2`, [
        tenantId,
        company.id,
      ]);
      for (const [schema, table, fkCol] of tablesToExpand.slice(1)) {
        await client.query(
          `UPDATE "${schema}"."${table}" SET tenant_id = $1 WHERE "${fkCol}" = $2`,
          [tenantId, company.id],
        );
      }
    }

    // Step 6: Validate zero orphans in company-owned tables
    for (const [schema, table] of tablesToExpand.filter(([, t]) => t !== "audit_logs")) {
      const orphanRes = await client.query(
        `SELECT count(*)::int AS cnt FROM "${schema}"."${table}" WHERE tenant_id IS NULL`,
      );
      if (orphanRes.rows[0].cnt > 0) {
        throw new Error(`Orphan records detected in ${schema}.${table}: ${orphanRes.rows[0].cnt}`);
      }
    }

    // Step 7: Enforce NOT NULL + Foreign Keys + Tenant-Aware RLS
    await client.query(`
      CREATE OR REPLACE FUNCTION core.current_tenant_id() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::uuid;
      $$
    `);

    for (const [schema, table] of tablesToExpand.filter(([, t]) => t !== "audit_logs")) {
      await client.query(`ALTER TABLE "${schema}"."${table}" ALTER COLUMN tenant_id SET NOT NULL`);
      await client.query(
        `ALTER TABLE "${schema}"."${table}" DROP CONSTRAINT IF EXISTS "fk_${schema}_${table}_tenant"`,
      );
      await client.query(
        `ALTER TABLE "${schema}"."${table}" ADD CONSTRAINT "fk_${schema}_${table}_tenant" FOREIGN KEY (tenant_id) REFERENCES platform.tenants(id) ON DELETE RESTRICT`,
      );
      await client.query(`ALTER TABLE "${schema}"."${table}" ENABLE ROW LEVEL SECURITY`);
      await client.query(
        `DROP POLICY IF EXISTS "p_tenant_migration_${table}" ON "${schema}"."${table}"`,
      );
      await client.query(
        `CREATE POLICY "p_tenant_migration_${table}" ON "${schema}"."${table}"
         USING (tenant_id = core.current_tenant_id())
         WITH CHECK (tenant_id = core.current_tenant_id())`,
      );
    }

    await client.query("COMMIT");
    return {
      migratedCompanies: companies.length,
      tenantsCreated: new Set(tenantIdByCode.values()).size,
    };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.dryRun && opts.targetDb === opts.sourceDb) {
    throw new Error(
      "Refusing in-place execution on source database without explicit clone target.",
    );
  }

  const host = process.env.PGHOST || "127.0.0.1";
  const port = process.env.PGPORT || "5432";
  const user = process.env.PGUSER || process.env.USER || "sachin";
  const sourcePool = new Pool({
    host,
    port: Number(port),
    user,
    database: opts.sourceDb,
    max: 1,
  });

  try {
    const inspection = await inspectLegacyDatabase(sourcePool);
    const mappingJson = opts.mappingPath
      ? JSON.parse(fs.readFileSync(path.resolve(rootDir, opts.mappingPath), "utf8"))
      : null;

    const validation = validateMapping(inspection.companies, mappingJson);
    if (!validation.ok) {
      console.log(
        JSON.stringify(
          {
            ok: false,
            mode: opts.dryRun ? "dry-run" : "execute",
            sourceDatabase: opts.sourceDb,
            inspection,
            ...validation,
          },
          null,
          2,
        ),
      );
      process.exit(opts.dryRun ? 0 : 2);
    }

    if (opts.dryRun) {
      console.log(
        JSON.stringify(
          {
            ok: true,
            mode: "dry-run",
            sourceDatabase: opts.sourceDb,
            inspection,
            mappedTenants: Array.from(validation.mappings.values()),
          },
          null,
          2,
        ),
      );
      return;
    }

    const targetDb = opts.targetDb || opts.sourceDb;
    const targetPool = new Pool({
      host,
      port: Number(port),
      user,
      database: targetDb,
      max: 1,
    });
    try {
      const migrationResult = await applyExpandBackfillValidateEnforce(
        targetPool,
        inspection.companies,
        validation.mappings,
      );
      const afterInspection = await inspectLegacyDatabase(targetPool);
      console.log(
        JSON.stringify(
          {
            ok: true,
            mode: "executed",
            sourceDatabase: opts.sourceDb,
            targetDatabase: targetDb,
            beforeCounts: inspection.counts,
            afterCounts: afterInspection.counts,
            migrationResult,
          },
          null,
          2,
        ),
      );
    } finally {
      await targetPool.end();
    }
  } finally {
    await sourcePool.end();
  }
}

main().catch((err) => {
  console.error("Migration script failed:", err);
  process.exit(1);
});
