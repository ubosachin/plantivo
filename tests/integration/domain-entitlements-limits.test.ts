import crypto from "node:crypto";

import { loadServerConfig } from "@plantivo/config/server";
import type { AuthenticatedPrincipal, PlatformPrincipal } from "@plantivo/contracts";
import { SEED_IDS, withTenantTransaction } from "@plantivo/database";
import {
  AuthorizationDeniedError,
  ModuleNotLicensedError,
  UsageLimitExceededError,
  consumeUsageQuotaAtomic,
  isModuleEnabled,
  requireModule,
} from "@plantivo/entitlements";
import { resolvePublicBranding, resolveTenantFromHost } from "@plantivo/tenancy";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { bootstrapTestDatabase, type IntegrationTestPools } from "./helpers/setup.js";

describe("Groups D, E, F, G — Domain, Branding, Licensing, Quotas & Platform Separation", () => {
  let pools: IntegrationTestPools;
  const config = loadServerConfig();

  beforeAll(async () => {
    pools = await bootstrapTestDatabase();
  });

  afterAll(async () => {
    await pools.closeAll();
  });

  describe("Test Group D — Domain Resolution & White-Label Branding Isolation", () => {
    it("resolves Tenant A and Tenant B subdomains with isolated branding", async () => {
      const resA = await resolveTenantFromHost(
        pools.apiPool,
        "demo-manufacturing.localhost",
        config,
      );
      expect(resA.reason).toBe("RESOLVED_TENANT_SUBDOMAIN");
      expect(resA.tenant?.tenantId).toBe(SEED_IDS.tenants.tenantA);

      const brandA = await resolvePublicBranding(
        pools.apiPool,
        "demo-manufacturing.localhost",
        config,
      );
      const brandB = await resolvePublicBranding(
        pools.apiPool,
        "demo-industries.localhost",
        config,
      );

      expect(brandA.resolved).toBe(true);
      expect(brandA.branding.displayName).toBe("Plantivo Demo Manufacturing");
      expect(brandA.branding.primaryColor).toBe("#123B36");

      expect(brandB.resolved).toBe(true);
      expect(brandB.branding.displayName).toBe("Plantivo Demo Industries");
      expect(brandB.branding.primaryColor).toBe("#1E3A5F");
      expect(brandB.branding.displayName).not.toBe(brandA.branding.displayName);
    });

    it("rejects unknown hosts, reserved subdomains, unverified custom domains, and duplicate domains", async () => {
      const unknown = await resolveTenantFromHost(pools.apiPool, "unknown-org.localhost", config);
      expect(unknown.tenant).toBeNull();
      expect(unknown.reason).toBe("UNKNOWN_HOST");

      const reserved = await resolveTenantFromHost(pools.apiPool, "billing.localhost", config);
      expect(reserved.tenant).toBeNull();
      expect(reserved.reason).toBe("RESERVED_SUBDOMAIN");

      const unverified = await resolveTenantFromHost(
        pools.apiPool,
        "unverified-custom.plantivo-dev.test",
        { ...config, CUSTOM_DOMAINS_ENABLED: true },
      );
      expect(unverified.tenant).toBeNull();
      expect(unverified.reason).toBe("UNVERIFIED_DOMAIN");

      // Duplicate hostname registration is rejected by DB unique constraint
      await expect(
        pools.migratorPool.query(
          `INSERT INTO platform.tenant_domains (tenant_id, hostname, domain_type, verification_status)
           VALUES ($1, 'demo-manufacturing.localhost', 'SUBDOMAIN', 'VERIFIED')`,
          [SEED_IDS.tenants.tenantB],
        ),
      ).rejects.toThrow(/uq_platform_tenant_domains_hostname/);
    });
  });

  describe("Test Group E — Subscription & Module Licensing Independence", () => {
    it("enforces licensed modules, tenant overrides, and independent user permissions", async () => {
      const prodA = await isModuleEnabled(pools.apiPool, SEED_IDS.tenants.tenantA, "PRODUCTION");
      expect(prodA.allowed).toBe(true);

      // Tenant B has Professional plan (which includes PRODUCTION) + explicit DISABLE override
      const prodB = await isModuleEnabled(pools.apiPool, SEED_IDS.tenants.tenantB, "PRODUCTION");
      expect(prodB.allowed).toBe(false);
      expect(prodB.source).toBe("TENANT_OVERRIDE_DISABLE");

      // Tenant C has Starter plan (CRM enabled, PRODUCTION not in plan)
      const crmC = await isModuleEnabled(pools.apiPool, SEED_IDS.tenants.tenantC, "CRM");
      const prodC = await isModuleEnabled(pools.apiPool, SEED_IDS.tenants.tenantC, "PRODUCTION");
      expect(crmC.allowed).toBe(true);
      expect(prodC.allowed).toBe(false);

      // Licensed module + missing user permission -> AuthorizationDeniedError
      const userWithoutPerm: AuthenticatedPrincipal = {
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
              scopeType: "PLANT",
              companyId: SEED_IDS.companies.companyA1,
              plantId: SEED_IDS.plants.plantA1,
              permissions: ["core.plant.read"],
            },
          ],
        },
      };

      await expect(
        requireModule(pools.apiPool, {
          tenantId: SEED_IDS.tenants.tenantA,
          moduleCode: "PRODUCTION",
          principal: userWithoutPerm,
          requiredPermission: "production.work_order.write",
          targetScope: {
            scopeType: "PLANT",
            tenantId: SEED_IDS.tenants.tenantA,
            companyId: SEED_IDS.companies.companyA1,
            plantId: SEED_IDS.plants.plantA1,
          },
        }),
      ).rejects.toThrow(AuthorizationDeniedError);

      // Unlicensed module + user WITH permission -> ModuleNotLicensedError
      const userBWithPerm: AuthenticatedPrincipal = {
        ...userWithoutPerm,
        activeTenantId: SEED_IDS.tenants.tenantB,
        activeCompanyId: SEED_IDS.companies.companyB1,
        activePlantId: SEED_IDS.plants.plantB1,
        membership: {
          ...userWithoutPerm.membership,
          tenantId: SEED_IDS.tenants.tenantB,
          companyMemberships: [
            {
              companyMembershipId: SEED_IDS.companyMemberships.operatorB1,
              companyId: SEED_IDS.companies.companyB1,
              status: "active",
            },
          ],
          roleAssignments: [
            {
              roleId: SEED_IDS.roles.plantOperatorB1,
              roleCode: "PLANT_OPERATOR",
              scopeType: "PLANT",
              companyId: SEED_IDS.companies.companyB1,
              plantId: SEED_IDS.plants.plantB1,
              permissions: ["production.work_order.read"],
            },
          ],
        },
      };

      await expect(
        requireModule(pools.apiPool, {
          tenantId: SEED_IDS.tenants.tenantB,
          moduleCode: "PRODUCTION",
          principal: userBWithPerm,
          requiredPermission: "production.work_order.read",
          targetScope: {
            scopeType: "PLANT",
            tenantId: SEED_IDS.tenants.tenantB,
            companyId: SEED_IDS.companies.companyB1,
            plantId: SEED_IDS.plants.plantB1,
          },
        }),
      ).rejects.toThrow(ModuleNotLicensedError);
    });
  });

  describe("Test Group F — Atomic Resource Limits Under Concurrency", () => {
    it("prevents concurrent requests from exceeding a configured quota and preserves records on downgrade", async () => {
      const period = `TEST-${crypto.randomUUID().slice(0, 8)}`;

      // Set synthetic limit of 3 MONTHLY_EXPORTS for Tenant B
      await pools.migratorPool.query(
        `INSERT INTO platform.usage_limits (tenant_id, resource_type, unit, limit_value, is_unlimited, reason)
         VALUES ($1, 'MONTHLY_EXPORTS', 'EXPORTS', 3, false, 'Integration quota concurrency test')
         ON CONFLICT (tenant_id, resource_type) WHERE tenant_id IS NOT NULL
         DO UPDATE SET limit_value = 3, is_unlimited = false`,
        [SEED_IDS.tenants.tenantB],
      );

      try {
        const attempts = await Promise.allSettled(
          Array.from({ length: 6 }, () =>
            consumeUsageQuotaAtomic(pools.apiPool, {
              tenantId: SEED_IDS.tenants.tenantB,
              resourceType: "MONTHLY_EXPORTS",
              requestedDelta: 1,
              measurementPeriod: period,
            }),
          ),
        );

        const fulfilled = attempts.filter((a) => a.status === "fulfilled");
        const rejected = attempts.filter((a) => a.status === "rejected");

        expect(fulfilled.length).toBe(3);
        expect(rejected.length).toBe(3);
        for (const r of rejected) {
          expect(r.reason).toBeInstanceOf(UsageLimitExceededError);
        }

        // Upgrade limit to 5 -> allows 1 more
        await pools.migratorPool.query(
          `UPDATE platform.usage_limits SET limit_value = 5 WHERE tenant_id = $1 AND resource_type = 'MONTHLY_EXPORTS'`,
          [SEED_IDS.tenants.tenantB],
        );
        const upgraded = await consumeUsageQuotaAtomic(pools.apiPool, {
          tenantId: SEED_IDS.tenants.tenantB,
          resourceType: "MONTHLY_EXPORTS",
          requestedDelta: 1,
          measurementPeriod: period,
        });
        expect(upgraded.currentUsage).toBe(3);
        expect(upgraded.projectedUsage).toBe(4);

        // Downgrade limit to 2 -> existing usage (4) is preserved, new consumption fails
        await pools.migratorPool.query(
          `UPDATE platform.usage_limits SET limit_value = 2 WHERE tenant_id = $1 AND resource_type = 'MONTHLY_EXPORTS'`,
          [SEED_IDS.tenants.tenantB],
        );
        await expect(
          consumeUsageQuotaAtomic(pools.apiPool, {
            tenantId: SEED_IDS.tenants.tenantB,
            resourceType: "MONTHLY_EXPORTS",
            requestedDelta: 1,
            measurementPeriod: period,
          }),
        ).rejects.toThrow(UsageLimitExceededError);

        const storedUsage = await withTenantTransaction(
          pools.apiPool,
          { tenantId: SEED_IDS.tenants.tenantB, scopeLevel: "TENANT" },
          async ({ client }) => {
            const r = await client.query<{ quantity: string }>(
              `SELECT quantity::text FROM platform.usage_records WHERE tenant_id = $1 AND measurement_period = $2`,
              [SEED_IDS.tenants.tenantB, period],
            );
            return Number(r.rows[0]?.quantity ?? "0");
          },
        );
        expect(storedUsage).toBe(4);
      } finally {
        await pools.migratorPool.query(
          `DELETE FROM platform.usage_records WHERE tenant_id = $1 AND measurement_period = $2`,
          [SEED_IDS.tenants.tenantB, period],
        );
        await pools.migratorPool.query(
          `DELETE FROM platform.usage_limits WHERE tenant_id = $1 AND resource_type = 'MONTHLY_EXPORTS'`,
          [SEED_IDS.tenants.tenantB],
        );
      }
    });
  });

  describe("Test Group G — Platform vs Tenant Separation", () => {
    it("blocks plantivo_api from platform audit/membership tables and blocks plantivo_platform_api from customer business tables", async () => {
      await expect(
        pools.apiPool.query(`SELECT id FROM audit.platform_audit_logs LIMIT 1`),
      ).rejects.toThrow(/permission denied/);

      await expect(
        pools.apiPool.query(`SELECT id FROM platform.platform_memberships LIMIT 1`),
      ).rejects.toThrow(/permission denied/);

      await expect(
        pools.platformPool.query(`SELECT id FROM core.branches LIMIT 1`),
      ).rejects.toThrow(/permission denied/);

      await expect(
        pools.platformPool.query(`SELECT id FROM audit.tenant_audit_logs LIMIT 1`),
      ).rejects.toThrow(/permission denied/);

      await expect(
        pools.platformPool.query(`SELECT id FROM identity.company_memberships LIMIT 1`),
      ).rejects.toThrow(/permission denied/);

      // Runtime API cannot update or delete tenant audit logs
      await expect(
        withTenantTransaction(
          pools.apiPool,
          { tenantId: SEED_IDS.tenants.tenantA, scopeLevel: "TENANT" },
          async ({ client }) => {
            await client.query(`DELETE FROM audit.tenant_audit_logs`);
          },
        ),
      ).rejects.toThrow(/permission denied/);

      // Platform principal cannot assume customer identity in requireModule
      const platformPrincipal: PlatformPrincipal = {
        principalType: "PLATFORM_ADMIN",
        userId: SEED_IDS.users.platformOwner,
        normalizedEmail: "platform.owner@plantivo-dev.test",
        displayName: "Platform Owner",
        platformRole: "PLATFORM_OWNER",
        status: "active",
      };
      await expect(
        requireModule(pools.apiPool, {
          tenantId: SEED_IDS.tenants.tenantA,
          moduleCode: "CORE",
          principal: platformPrincipal,
          requiredPermission: "core.tenant.read",
          targetScope: { scopeType: "TENANT", tenantId: SEED_IDS.tenants.tenantA },
        }),
      ).rejects.toThrow(AuthorizationDeniedError);
    });
  });
});
