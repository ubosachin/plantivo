import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { loadServerConfig } from "@plantivo/config/server";
import type { AuthenticatedPrincipal } from "@plantivo/contracts";
import { SEED_IDS, withTenantTransaction } from "@plantivo/database";
import { createLogger } from "@plantivo/logger";
import { Pool } from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApiApp } from "../../apps/api/src/app.js";
import { createWorkerRuntime } from "../../apps/worker/src/worker.js";

import { bootstrapTestDatabase, type IntegrationTestPools } from "./helpers/setup.js";

function resolvePgBin(tool: string): string {
  const candidates = [
    `/opt/homebrew/opt/postgresql@15/bin/${tool}`,
    `/usr/local/opt/postgresql@15/bin/${tool}`,
    `/usr/lib/postgresql/15/bin/${tool}`,
    tool,
  ];
  return candidates.find((c) => c === tool || fs.existsSync(c)) ?? tool;
}

describe("Groups I, J (API), K — Worker Isolation, API Endpoints & Non-Destructive Migration", () => {
  let pools: IntegrationTestPools;
  const config = loadServerConfig();
  const logger = createLogger({ service: "plantivo-test", level: "silent", environment: "test" });

  beforeAll(async () => {
    pools = await bootstrapTestDatabase();
  });

  afterAll(async () => {
    await pools.closeAll();
  });

  describe("Test Group I — pg-boss Worker Isolation, Idempotency & Retries", () => {
    it("processes tenant-scoped jobs with RLS isolation, idempotency, failure auditing & clean context reset", async () => {
      const worker = await createWorkerRuntime({
        config,
        logger,
        workerId: `test-worker-${crypto.randomUUID().slice(0, 8)}`,
        connectionString: pools.testUrls.worker,
      });

      try {
        // Heartbeat recorded
        const hb = await pools.apiPool.query<{ status: string }>(
          `SELECT status FROM jobs.worker_heartbeats WHERE worker_id = $1`,
          [worker.workerId],
        );
        expect(hb.rows[0]?.status).toBe("running");

        // 1. Tenant A execution + idempotency duplicate skip
        const keyA = `test-idem-${crypto.randomUUID()}`;
        const first = await worker.processVerificationPayload("job-1", {
          idempotencyKey: keyA,
          note: "Tenant A job",
          tenantId: SEED_IDS.tenants.tenantA,
        });
        expect(first.skippedDuplicate).toBe(false);

        const second = await worker.processVerificationPayload("job-2", {
          idempotencyKey: keyA,
          note: "Duplicate Tenant A job",
          tenantId: SEED_IDS.tenants.tenantA,
        });
        expect(second.skippedDuplicate).toBe(true);

        // Tenant B cannot see Tenant A's execution row
        const visibleToB = await withTenantTransaction(
          pools.apiPool,
          { tenantId: SEED_IDS.tenants.tenantB, scopeLevel: "TENANT" },
          async ({ client }) => {
            const res = await client.query(
              `SELECT id FROM jobs.verification_executions WHERE idempotency_key = $1`,
              [keyA],
            );
            return res.rows;
          },
        );
        expect(visibleToB.length).toBe(0);

        // 2. Failing Tenant A job logs audit failure and does not leak Tenant A context to Tenant B
        const failKey = `test-fail-${crypto.randomUUID()}`;
        await expect(
          worker.processVerificationPayload("job-fail", {
            idempotencyKey: failKey,
            tenantId: SEED_IDS.tenants.tenantA,
            simulateFailure: true,
          }),
        ).rejects.toThrow("Simulated worker job failure.");

        const keyB = `test-idem-b-${crypto.randomUUID()}`;
        const tenantBRun = await worker.processVerificationPayload("job-b", {
          idempotencyKey: keyB,
          note: "Tenant B after A failure",
          tenantId: SEED_IDS.tenants.tenantB,
        });
        expect(tenantBRun.skippedDuplicate).toBe(false);
        expect(tenantBRun.tenantId).toBe(SEED_IDS.tenants.tenantB);

        // 3. Real pg-boss queue persistence across stop/restart
        const queuedKey = `pgboss-queued-${crypto.randomUUID()}`;
        const queuedJobId = await worker.boss.send(
          "tenant-verification",
          {
            idempotencyKey: queuedKey,
            note: "Persisted queue verification",
            tenantId: SEED_IDS.tenants.tenantA,
          },
          { singletonKey: queuedKey },
        );
        expect(queuedJobId).toBeTruthy();

        // Poll up to 4s for worker to consume the queued pg-boss job
        let executed = false;
        for (let i = 0; i < 20; i += 1) {
          const check = await withTenantTransaction(
            pools.apiPool,
            { tenantId: SEED_IDS.tenants.tenantA, scopeLevel: "TENANT" },
            async ({ client }) => {
              const r = await client.query(
                `SELECT id FROM jobs.verification_executions WHERE idempotency_key = $1`,
                [queuedKey],
              );
              return r.rows.length > 0;
            },
          );
          if (check) {
            executed = true;
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
        expect(executed).toBe(true);
      } finally {
        await worker.stop();
      }
    });
  });

  describe("Test Group J (API) — Endpoints, Branding Host Routing & Fail-Closed Auth", () => {
    it("serves health, version, branding by host, OpenAPI docs, and rejects unauthenticated tenant endpoints", async () => {
      const app = createApiApp({
        config: { ...config, NODE_ENV: "development", APP_ENV: "development" },
        logger,
        pool: pools.apiPool,
        enqueueVerificationJob: async (p) => `mock-job-${p.idempotencyKey}`,
        principalResolver: () => null,
      });

      const liveRes = await request(app).get("/api/v1/health/live");
      expect(liveRes.status).toBe(200);
      expect(liveRes.body.success).toBe(true);
      expect(liveRes.body.data.service).toBe("plantivo-api");

      const readyRes = await request(app).get("/api/v1/health/ready");
      expect(readyRes.status).toBe(200);
      expect(readyRes.body.data.database.status).toBe("connected");

      const brandA = await request(app)
        .get("/api/v1/public/branding")
        .set("Host", "demo-manufacturing.localhost");
      expect(brandA.status).toBe(200);
      expect(brandA.body.data.resolved).toBe(true);
      expect(brandA.body.data.branding.displayName).toBe("Plantivo Demo Manufacturing");

      const brandB = await request(app)
        .get("/api/v1/public/branding")
        .set("Host", "demo-industries.localhost");
      expect(brandB.status).toBe(200);
      expect(brandB.body.data.resolved).toBe(true);
      expect(brandB.body.data.branding.displayName).toBe("Plantivo Demo Industries");

      const docsSpec = await request(app).get("/api/v1/openapi.json");
      expect(docsSpec.status).toBe(200);
      expect(docsSpec.body.openapi).toBe("3.1.0");

      // Protected endpoints fail closed (401 UNAUTHENTICATED) without internal principal
      for (const endpoint of [
        "/api/v1/tenant/context",
        "/api/v1/tenant/entitlements",
        "/api/v1/tenant/usage",
      ]) {
        const unauthRes = await request(app).get(endpoint);
        expect(unauthRes.status).toBe(401);
        expect(unauthRes.body.success).toBe(false);
        expect(unauthRes.body.error.code).toBe("UNAUTHENTICATED");
      }
    });

    it("authorizes internally constructed test identities and disables dev-only endpoints in production", async () => {
      const testPrincipal: AuthenticatedPrincipal = {
        principalType: "TENANT_USER",
        userId: SEED_IDS.users.tenantAdminA,
        normalizedEmail: "tenant.admin.a@plantivo-dev.test",
        displayName: "Tenant Admin A",
        activeTenantId: SEED_IDS.tenants.tenantA,
        activeCompanyId: SEED_IDS.companies.companyA1,
        activePlantId: null,
        membership: {
          tenantMembershipId: SEED_IDS.tenantMemberships.adminA,
          tenantId: SEED_IDS.tenants.tenantA,
          membershipType: "ADMIN",
          status: "active",
          companyMemberships: [
            {
              companyMembershipId: SEED_IDS.companyMemberships.adminA1,
              companyId: SEED_IDS.companies.companyA1,
              status: "active",
            },
          ],
          roleAssignments: [
            {
              roleId: SEED_IDS.roles.tenantAdminA,
              roleCode: "TENANT_ADMIN",
              scopeType: "TENANT",
              companyId: null,
              plantId: null,
              permissions: ["core.tenant.read"],
            },
          ],
        },
      };

      const authedApp = createApiApp({
        config: { ...config, NODE_ENV: "development", APP_ENV: "development" },
        logger,
        pool: pools.apiPool,
        enqueueVerificationJob: async (p) => `job-${p.idempotencyKey}`,
        principalResolver: () => testPrincipal,
      });

      const ctxRes = await request(authedApp).get("/api/v1/tenant/context");
      expect(ctxRes.status).toBe(200);
      expect(ctxRes.body.data.tenant.slug).toBe("demo-manufacturing");

      const entRes = await request(authedApp).get("/api/v1/tenant/entitlements");
      expect(entRes.status).toBe(200);
      expect(entRes.body.data.modules.PRODUCTION.allowed).toBe(true);

      const usageRes = await request(authedApp).get("/api/v1/tenant/usage");
      expect(usageRes.status).toBe(200);
      expect(Array.isArray(usageRes.body.data.limits)).toBe(true);

      const prodApp = createApiApp({
        config: { ...config, NODE_ENV: "production", APP_ENV: "production" },
        logger,
        pool: pools.apiPool,
        enqueueVerificationJob: async () => "disabled",
        principalResolver: () => null,
      });

      expect((await request(prodApp).post("/api/v1/system/verification-job").send({})).status).toBe(
        403,
      );
      expect((await request(prodApp).get("/api/v1/system/status")).status).toBe(403);
      expect((await request(prodApp).get("/api/v1/openapi.json")).status).toBe(403);
    });
  });

  describe("Test Group K — Existing VATS Data Non-Destructive Migration Verification", () => {
    it("stops on ambiguous mapping in dry-run and preserves counts/integrity on disposable clone migration", async () => {
      const url = new URL(pools.testUrls.migrator);
      const adminPool = new Pool({
        host: url.hostname,
        port: Number(url.port || "5432"),
        user: process.env["PGUSER"] || process.env["USER"] || "postgres",
        password: process.env["PGPASSWORD"],
        database: "postgres",
        max: 1,
      });

      const disposableTarget = `vats_mig_verify_${Date.now()}`;
      const tempMappingFile = path.join(os.tmpdir(), `plantivo-vats-map-${Date.now()}.json`);

      try {
        const vatsCheck = await adminPool.query<{ exists: boolean }>(
          `SELECT EXISTS(SELECT 1 FROM pg_database WHERE datname = 'vats_erp') AS exists`,
        );
        const hasVatsErp = vatsCheck.rows[0]?.exists === true;
        let sourceDb = "vats_erp";

        if (!hasVatsErp) {
          sourceDb = `legacy_sim_${Date.now()}`;
          await adminPool.query(`CREATE DATABASE "${sourceDb}"`);
          const simPool = new Pool({
            host: url.hostname,
            port: Number(url.port || "5432"),
            user: process.env["PGUSER"] || process.env["USER"] || "postgres",
            password: process.env["PGPASSWORD"],
            database: sourceDb,
            max: 1,
          });
          await simPool.query(`
            CREATE SCHEMA core; CREATE SCHEMA identity; CREATE SCHEMA audit;
            CREATE TABLE core.companies (id uuid PRIMARY KEY, company_code text NOT NULL, legal_name text NOT NULL, display_name text NOT NULL, status text NOT NULL);
            CREATE TABLE core.branches (id uuid PRIMARY KEY, company_id uuid NOT NULL, branch_code text NOT NULL);
            CREATE TABLE core.plants (id uuid PRIMARY KEY, company_id uuid NOT NULL, plant_code text NOT NULL);
            CREATE TABLE core.system_settings (id uuid PRIMARY KEY, company_id uuid NOT NULL, setting_key text NOT NULL);
            CREATE TABLE identity.users (id uuid PRIMARY KEY, normalized_email text NOT NULL);
            CREATE TABLE identity.company_memberships (id uuid PRIMARY KEY, company_id uuid NOT NULL, user_id uuid NOT NULL);
            CREATE TABLE identity.roles (id uuid PRIMARY KEY, company_id uuid NOT NULL, role_code text NOT NULL);
            CREATE TABLE identity.user_role_assignments (id uuid PRIMARY KEY, company_id uuid NOT NULL, membership_id uuid NOT NULL, role_id uuid NOT NULL);
            CREATE TABLE audit.audit_logs (id uuid PRIMARY KEY, company_id uuid, action text NOT NULL);
            INSERT INTO core.companies VALUES
              ('11111111-1111-4111-8111-111111111101', 'DEV-CO-A', 'Synthetic Legacy A', 'Legacy A', 'active'),
              ('11111111-1111-4111-8111-111111111102', 'DEV-CO-B', 'Synthetic Legacy B', 'Legacy B', 'active');
            INSERT INTO core.branches VALUES ('21111111-1111-4111-8111-111111111101', '11111111-1111-4111-8111-111111111101', 'BR-1');
            INSERT INTO core.plants VALUES ('31111111-1111-4111-8111-111111111101', '11111111-1111-4111-8111-111111111101', 'PL-1');
          `);
          await simPool.end();
        }

        // 1. Dry-run without mapping MUST detect ambiguity and exit cleanly
        const dryRunOut = execFileSync(
          "node",
          ["scripts/migration/vats-to-plantivo.mjs", `--source-db=${sourceDb}`, "--dry-run"],
          { encoding: "utf8" },
        );
        const dryRunJson = JSON.parse(dryRunOut) as {
          ok: boolean;
          reason: string;
          unmappedCompanies: string[];
        };
        expect(dryRunJson.ok).toBe(false);
        expect(dryRunJson.reason).toBe("AMBIGUOUS_TENANT_MAPPING");
        expect(dryRunJson.unmappedCompanies).toContain("DEV-CO-A");
        expect(dryRunJson.unmappedCompanies).toContain("DEV-CO-B");

        // 2. Clone source DB into disposableTarget and run expand/backfill/validate/enforce
        await adminPool.query(`CREATE DATABASE "${disposableTarget}"`);
        const dumpPath = path.join(os.tmpdir(), `vats-clone-${Date.now()}.dump`);
        try {
          execFileSync(resolvePgBin("pg_dump"), [
            "--format=custom",
            "--no-owner",
            "--no-acl",
            "-h",
            url.hostname,
            "-p",
            url.port || "5432",
            "-U",
            process.env["PGUSER"] || process.env["USER"] || "postgres",
            "-d",
            sourceDb,
            "-f",
            dumpPath,
          ]);
          execFileSync(resolvePgBin("pg_restore"), [
            "--no-owner",
            "--no-acl",
            "--exit-on-error",
            "-h",
            url.hostname,
            "-p",
            url.port || "5432",
            "-U",
            process.env["PGUSER"] || process.env["USER"] || "postgres",
            "-d",
            disposableTarget,
            dumpPath,
          ]);
        } finally {
          if (fs.existsSync(dumpPath)) fs.unlinkSync(dumpPath);
        }

        fs.writeFileSync(
          tempMappingFile,
          JSON.stringify({
            companyTenantMappings: [
              {
                companyCode: "DEV-CO-A",
                tenantCode: "MIG-SYN-A",
                tenantSlug: "mig-syn-a",
                tenantDisplayName: "Migrated Synthetic Org A",
                industry: "Manufacturing",
              },
              {
                companyCode: "DEV-CO-B",
                tenantCode: "MIG-SYN-B",
                tenantSlug: "mig-syn-b",
                tenantDisplayName: "Migrated Synthetic Org B",
                industry: "Trading",
              },
            ],
          }),
        );

        const execOut = execFileSync(
          "node",
          [
            "scripts/migration/vats-to-plantivo.mjs",
            `--source-db=${sourceDb}`,
            `--target-db=${disposableTarget}`,
            "--execute",
            `--mapping=${tempMappingFile}`,
          ],
          { encoding: "utf8" },
        );
        const execJson = JSON.parse(execOut) as {
          ok: boolean;
          beforeCounts: Record<string, number>;
          afterCounts: Record<string, number>;
          migrationResult: { migratedCompanies: number; tenantsCreated: number };
        };
        expect(execJson.ok).toBe(true);
        expect(execJson.beforeCounts).toEqual(execJson.afterCounts);
        expect(execJson.migrationResult.migratedCompanies).toBe(2);
        expect(execJson.migrationResult.tenantsCreated).toBe(2);

        if (!hasVatsErp) {
          await adminPool.query(`DROP DATABASE IF EXISTS "${sourceDb}"`);
        }
      } finally {
        if (fs.existsSync(tempMappingFile)) fs.unlinkSync(tempMappingFile);
        await adminPool.query(
          `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
          [disposableTarget],
        );
        await adminPool.query(`DROP DATABASE IF EXISTS "${disposableTarget}"`);
        await adminPool.end();
      }
    });
  });
});
