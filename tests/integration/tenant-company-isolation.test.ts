import crypto from "node:crypto";

import { evaluateTenantAuthorization } from "@plantivo/authorization";
import type { AuthenticatedPrincipal } from "@plantivo/contracts";
import {
  InvalidDbContextError,
  SEED_IDS,
  createDatabasePool,
  withCleanTransaction,
  withTenantTransaction,
} from "@plantivo/database";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { bootstrapTestDatabase, type IntegrationTestPools } from "./helpers/setup.js";

describe("Groups A, B, C — Tenant/Company Isolation & Pool Context Safety (Real PostgreSQL)", () => {
  let pools: IntegrationTestPools;

  beforeAll(async () => {
    pools = await bootstrapTestDatabase();
  });

  afterAll(async () => {
    await pools.closeAll();
  });

  describe("Test Group A — Tenant Isolation (RLS via plantivo_api)", () => {
    it("allows Tenant A to read Tenant A records and hides Tenant B records", async () => {
      const rows = await withTenantTransaction(
        pools.apiPool,
        { tenantId: SEED_IDS.tenants.tenantA, scopeLevel: "TENANT" },
        async ({ client }) => {
          const res = await client.query<{ id: string; tenant_id: string }>(
            `SELECT id, tenant_id FROM core.companies ORDER BY company_code`,
          );
          return res.rows;
        },
      );

      expect(rows.length).toBe(2);
      expect(rows.every((r) => r.tenant_id === SEED_IDS.tenants.tenantA)).toBe(true);
    });

    it("restricts Tenant B to Tenant B records only", async () => {
      const rows = await withTenantTransaction(
        pools.apiPool,
        { tenantId: SEED_IDS.tenants.tenantB, scopeLevel: "TENANT" },
        async ({ client }) => {
          const res = await client.query<{ id: string; tenant_id: string }>(
            `SELECT id, tenant_id FROM core.companies`,
          );
          return res.rows;
        },
      );

      expect(rows.length).toBe(1);
      expect(rows[0]?.id).toBe(SEED_IDS.companies.companyB1);
    });

    it("fails closed when tenant context is missing or invalid", async () => {
      const rows = await withCleanTransaction(pools.apiPool, async ({ client }) => {
        const res = await client.query(`SELECT id FROM core.companies`);
        return res.rows;
      });
      expect(rows.length).toBe(0);

      await expect(
        withTenantTransaction(pools.apiPool, { tenantId: "not-a-uuid" }, async () => "ok"),
      ).rejects.toThrow(InvalidDbContextError);

      // Even malformed raw GUC inside SQL fails closed to 0 rows
      const client = await pools.apiPool.connect();
      try {
        await client.query("BEGIN");
        await client.query(`SELECT set_config('app.current_tenant_id', 'malformed-value', true)`);
        const res = await client.query(`SELECT id FROM core.companies`);
        expect(res.rows.length).toBe(0);
        await client.query("ROLLBACK");
      } finally {
        client.release();
      }
    });

    it("rejects cross-tenant INSERT, UPDATE, and DELETE", async () => {
      // Cross-tenant INSERT
      await expect(
        withTenantTransaction(
          pools.apiPool,
          { tenantId: SEED_IDS.tenants.tenantA, scopeLevel: "TENANT" },
          async ({ client }) => {
            await client.query(
              `INSERT INTO core.companies (tenant_id, company_code, legal_name, display_name)
               VALUES ($1, 'CROSS-CO', 'Cross Tenant Co', 'Cross Co')`,
              [SEED_IDS.tenants.tenantB],
            );
          },
        ),
      ).rejects.toThrow(/row-level security policy/);

      // Cross-tenant ownership reassignment UPDATE
      await expect(
        withTenantTransaction(
          pools.apiPool,
          { tenantId: SEED_IDS.tenants.tenantA, scopeLevel: "TENANT" },
          async ({ client }) => {
            await client.query(`UPDATE core.companies SET tenant_id = $1 WHERE id = $2`, [
              SEED_IDS.tenants.tenantB,
              SEED_IDS.companies.companyA1,
            ]);
          },
        ),
      ).rejects.toThrow(/row-level security policy/);

      // Cross-tenant DELETE affects 0 rows
      const deletedCount = await withTenantTransaction(
        pools.apiPool,
        { tenantId: SEED_IDS.tenants.tenantA, scopeLevel: "TENANT" },
        async ({ client }) => {
          const res = await client.query(`DELETE FROM core.companies WHERE id = $1`, [
            SEED_IDS.companies.companyB1,
          ]);
          return res.rowCount ?? 0;
        },
      );
      expect(deletedCount).toBe(0);
    });
  });

  describe("Test Group B — Company & Plant Isolation", () => {
    it("isolates Company A1 from Company A2 when scoped to Company A1", async () => {
      const branches = await withTenantTransaction(
        pools.apiPool,
        {
          tenantId: SEED_IDS.tenants.tenantA,
          companyId: SEED_IDS.companies.companyA1,
          scopeLevel: "COMPANY",
        },
        async ({ client }) => {
          const res = await client.query<{ id: string; company_id: string }>(
            `SELECT id, company_id FROM core.branches`,
          );
          return res.rows;
        },
      );
      expect(branches.length).toBe(1);
      expect(branches[0]?.company_id).toBe(SEED_IDS.companies.companyA1);

      // Tenant-wide authorized scope sees both Company A1 and Company A2 branches
      const tenantBranches = await withTenantTransaction(
        pools.apiPool,
        { tenantId: SEED_IDS.tenants.tenantA, scopeLevel: "TENANT" },
        async ({ client }) => {
          const res = await client.query<{ id: string }>(`SELECT id FROM core.branches`);
          return res.rows;
        },
      );
      expect(tenantBranches.length).toBe(2);
    });

    it("enforces company membership restrictions in authorization", () => {
      const companyA1Principal: AuthenticatedPrincipal = {
        principalType: "TENANT_USER",
        userId: SEED_IDS.users.companyOperatorA1,
        normalizedEmail: "operator.a1@plantivo-dev.test",
        displayName: "Operator A1",
        activeTenantId: SEED_IDS.tenants.tenantA,
        activeCompanyId: SEED_IDS.companies.companyA1,
        activePlantId: SEED_IDS.plants.plantA1,
        membership: {
          tenantMembershipId: SEED_IDS.tenantMemberships.operatorA1,
          tenantId: SEED_IDS.tenants.tenantA,
          membershipType: "MEMBER",
          status: "active",
          companyMemberships: [
            {
              companyMembershipId: SEED_IDS.companyMemberships.operatorA1,
              companyId: SEED_IDS.companies.companyA1,
              status: "active",
            },
          ],
          roleAssignments: [
            {
              roleId: SEED_IDS.roles.plantOperatorA1,
              roleCode: "PLANT_OPERATOR",
              scopeType: "COMPANY",
              companyId: SEED_IDS.companies.companyA1,
              plantId: null,
              permissions: ["core.company.read"],
            },
          ],
        },
      };

      expect(
        evaluateTenantAuthorization(companyA1Principal, "core.company.read", {
          scopeType: "COMPANY",
          tenantId: SEED_IDS.tenants.tenantA,
          companyId: SEED_IDS.companies.companyA2,
        }).allowed,
      ).toBe(false);
    });

    it("rejects cross-company plant branch assignments and cross-tenant warehouse plant assignments", async () => {
      // Branch A2 belongs to Company A2; assigning it to a Plant under Company A1 must fail FK
      await expect(
        withTenantTransaction(
          pools.apiPool,
          {
            tenantId: SEED_IDS.tenants.tenantA,
            companyId: SEED_IDS.companies.companyA1,
            scopeLevel: "COMPANY",
          },
          async ({ client }) => {
            await client.query(
              `INSERT INTO core.plants (tenant_id, company_id, branch_id, plant_code, name)
               VALUES ($1, $2, $3, 'BAD-PL', 'Cross Company Plant')`,
              [SEED_IDS.tenants.tenantA, SEED_IDS.companies.companyA1, SEED_IDS.branches.branchA2],
            );
          },
        ),
      ).rejects.toThrow(/fk_core_plants_tenant_company_branch/);

      // Plant B1 belongs to Tenant B; assigning it to Warehouse under Tenant A must fail FK
      await expect(
        withTenantTransaction(
          pools.apiPool,
          {
            tenantId: SEED_IDS.tenants.tenantA,
            companyId: SEED_IDS.companies.companyA1,
            scopeLevel: "COMPANY",
          },
          async ({ client }) => {
            await client.query(
              `INSERT INTO core.warehouses (tenant_id, company_id, plant_id, warehouse_code, name)
               VALUES ($1, $2, $3, 'BAD-WH', 'Cross Tenant Warehouse')`,
              [SEED_IDS.tenants.tenantA, SEED_IDS.companies.companyA1, SEED_IDS.plants.plantB1],
            );
          },
        ),
      ).rejects.toThrow(/fk_core_warehouses_tenant_company_plant/);
    });
  });

  describe("Test Group C — Connection Pool & Transaction Context Safety", () => {
    it("clears tenant context after commit and rollback on single-connection pool", async () => {
      const singleConnHandle = createDatabasePool(pools.testUrls.api, { DATABASE_POOL_MAX: 1 });
      try {
        // 1. Committed Tenant A transaction
        await withTenantTransaction(
          singleConnHandle.pool,
          { tenantId: SEED_IDS.tenants.tenantA, scopeLevel: "TENANT" },
          async ({ client }) => {
            const res = await client.query(`SELECT id FROM core.companies`);
            expect(res.rows.length).toBe(2);
          },
        );

        // 2. Reused physical connection without context must return 0 rows
        const leakedRows = await withCleanTransaction(singleConnHandle.pool, async ({ client }) => {
          const res = await client.query<{ tenant: string | null }>(
            `SELECT core.current_tenant_id()::text AS tenant`,
          );
          expect(res.rows[0]?.tenant).toBeNull();
          const companies = await client.query(`SELECT id FROM core.companies`);
          return companies.rows;
        });
        expect(leakedRows.length).toBe(0);

        // 3. Failed / rolled-back Tenant B transaction must not persist data or leak context
        const rollbackCode = `RB-${crypto.randomUUID().slice(0, 8)}`;
        await expect(
          withTenantTransaction(
            singleConnHandle.pool,
            { tenantId: SEED_IDS.tenants.tenantB, scopeLevel: "TENANT" },
            async ({ client }) => {
              await client.query(
                `INSERT INTO core.companies (tenant_id, company_code, legal_name, display_name)
                 VALUES ($1, $2, 'Rollback Test', 'Rollback Test')`,
                [SEED_IDS.tenants.tenantB, rollbackCode],
              );
              throw new Error("Simulated mid-transaction failure");
            },
          ),
        ).rejects.toThrow("Simulated mid-transaction failure");

        const postRollback = await withCleanTransaction(
          singleConnHandle.pool,
          async ({ client }) => {
            const guc = await client.query<{ tenant: string | null }>(
              `SELECT core.current_tenant_id()::text AS tenant`,
            );
            return guc.rows[0]?.tenant;
          },
        );
        expect(postRollback).toBeNull();

        const tenantBCompanies = await withTenantTransaction(
          singleConnHandle.pool,
          { tenantId: SEED_IDS.tenants.tenantB, scopeLevel: "TENANT" },
          async ({ client }) => {
            const res = await client.query<{ company_code: string }>(
              `SELECT company_code FROM core.companies WHERE company_code = $1`,
              [rollbackCode],
            );
            return res.rows;
          },
        );
        expect(tenantBCompanies.length).toBe(0);
      } finally {
        await singleConnHandle.close();
      }
    });

    it("keeps concurrent Tenant A and Tenant B transactions isolated", async () => {
      const results = await Promise.all([
        withTenantTransaction(
          pools.apiPool,
          { tenantId: SEED_IDS.tenants.tenantA, scopeLevel: "TENANT" },
          async ({ client }) => {
            const r = await client.query<{ tenant_id: string }>(
              `SELECT tenant_id FROM core.companies`,
            );
            return r.rows.map((x) => x.tenant_id);
          },
        ),
        withTenantTransaction(
          pools.apiPool,
          { tenantId: SEED_IDS.tenants.tenantB, scopeLevel: "TENANT" },
          async ({ client }) => {
            const r = await client.query<{ tenant_id: string }>(
              `SELECT tenant_id FROM core.companies`,
            );
            return r.rows.map((x) => x.tenant_id);
          },
        ),
      ]);

      expect(results[0].every((id) => id === SEED_IDS.tenants.tenantA)).toBe(true);
      expect(results[1].every((id) => id === SEED_IDS.tenants.tenantB)).toBe(true);
    });
  });
});
