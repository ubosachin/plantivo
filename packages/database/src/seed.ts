import path from "node:path";
import { fileURLToPath } from "node:url";

import { loadServerConfig } from "@plantivo/config/server";
import { ALL_MODULE_CODES } from "@plantivo/contracts";
import { createLogger } from "@plantivo/logger";
import { Pool } from "pg";

export const SEED_IDS = {
  tenants: {
    tenantA: "10000000-0000-4000-8000-000000000001",
    tenantB: "10000000-0000-4000-8000-000000000002",
    tenantC: "10000000-0000-4000-8000-000000000003",
  },
  companies: {
    companyA1: "20000000-0000-4000-8000-000000000001",
    companyA2: "20000000-0000-4000-8000-000000000002",
    companyB1: "20000000-0000-4000-8000-000000000003",
    companyC1: "20000000-0000-4000-8000-000000000004",
  },
  branches: {
    branchA1: "21000000-0000-4000-8000-000000000001",
    branchA2: "21000000-0000-4000-8000-000000000002",
    branchB1: "21000000-0000-4000-8000-000000000003",
    branchC1: "21000000-0000-4000-8000-000000000004",
  },
  plants: {
    plantA1: "22000000-0000-4000-8000-000000000001",
    plantA1North: "22000000-0000-4000-8000-000000000004",
    plantA2: "22000000-0000-4000-8000-000000000002",
    plantB1: "22000000-0000-4000-8000-000000000003",
  },
  warehouses: {
    warehouseA1: "23000000-0000-4000-8000-000000000001",
    warehouseB1: "23000000-0000-4000-8000-000000000002",
    warehouseC1: "23000000-0000-4000-8000-000000000003",
  },
  departments: {
    deptA1: "24000000-0000-4000-8000-000000000001",
    deptB1: "24000000-0000-4000-8000-000000000002",
  },
  plans: {
    starter: "30000000-0000-4000-8000-000000000001",
    professional: "30000000-0000-4000-8000-000000000002",
    enterprise: "30000000-0000-4000-8000-000000000003",
    custom: "30000000-0000-4000-8000-000000000004",
  },
  planVersions: {
    starterV1: "31000000-0000-4000-8000-000000000001",
    professionalV1: "31000000-0000-4000-8000-000000000002",
    enterpriseV1: "31000000-0000-4000-8000-000000000003",
    customV1: "31000000-0000-4000-8000-000000000004",
  },
  users: {
    tenantAdminA: "40000000-0000-4000-8000-000000000001",
    companyOperatorA1: "40000000-0000-4000-8000-000000000002",
    companyOperatorB1: "40000000-0000-4000-8000-000000000003",
    platformOwner: "40000000-0000-4000-8000-000000000004",
  },
  tenantMemberships: {
    adminA: "41000000-0000-4000-8000-000000000001",
    operatorA1: "41000000-0000-4000-8000-000000000002",
    operatorB1: "41000000-0000-4000-8000-000000000003",
  },
  companyMemberships: {
    adminA1: "42000000-0000-4000-8000-000000000001",
    adminA2: "42000000-0000-4000-8000-000000000002",
    operatorA1: "42000000-0000-4000-8000-000000000003",
    operatorB1: "42000000-0000-4000-8000-000000000004",
  },
  roles: {
    tenantAdminA: "43000000-0000-4000-8000-000000000001",
    plantOperatorA1: "43000000-0000-4000-8000-000000000002",
    plantOperatorB1: "43000000-0000-4000-8000-000000000003",
  },
} as const;

const MODULE_METADATA: Record<string, { name: string; category: string; isCore: boolean }> = {
  CORE: { name: "Core Platform", category: "PLATFORM", isCore: true },
  CRM: { name: "Customer Relationship Management", category: "COMMERCIAL", isCore: false },
  ESTIMATION: { name: "Estimation & Costing", category: "ENGINEERING", isCore: false },
  QUOTATIONS: { name: "Quotation Management", category: "COMMERCIAL", isCore: false },
  SALES: { name: "Sales & Orders", category: "COMMERCIAL", isCore: false },
  PROJECTS: { name: "Project Execution", category: "OPERATIONS", isCore: false },
  ENGINEERING: { name: "Engineering & CAD", category: "ENGINEERING", isCore: false },
  BOM: { name: "Bill of Materials", category: "ENGINEERING", isCore: false },
  BOQ: { name: "Bill of Quantities", category: "ENGINEERING", isCore: false },
  MRP: { name: "Material Requirements Planning", category: "MANUFACTURING", isCore: false },
  PROCUREMENT: { name: "Procurement & Purchasing", category: "SUPPLY_CHAIN", isCore: false },
  INVENTORY: { name: "Inventory & Warehousing", category: "SUPPLY_CHAIN", isCore: false },
  PRODUCTION: { name: "Production & Shop Floor", category: "MANUFACTURING", isCore: false },
  QUALITY: { name: "Quality Assurance", category: "QUALITY", isCore: false },
  MAINTENANCE: { name: "Plant Maintenance", category: "MANUFACTURING", isCore: false },
  DISPATCH: { name: "Logistics & Dispatch", category: "LOGISTICS", isCore: false },
  ERECTION: { name: "Site Erection & Installation", category: "OPERATIONS", isCore: false },
  CONTRACTORS: { name: "Subcontractors", category: "OPERATIONS", isCore: false },
  FINANCE: { name: "Finance & Accounting", category: "FINANCE", isCore: false },
  HRMS: { name: "Human Resources", category: "PEOPLE", isCore: false },
  PAYROLL: { name: "Payroll Management", category: "PEOPLE", isCore: false },
  DOCUMENTS: { name: "Document Control", category: "PLATFORM", isCore: false },
  REPORTS: { name: "Reports & Analytics", category: "ANALYTICS", isCore: false },
  CUSTOMER_PORTAL: { name: "Customer Portal", category: "PORTALS", isCore: false },
  VENDOR_PORTAL: { name: "Vendor Portal", category: "PORTALS", isCore: false },
  AUTOMATION: { name: "Workflow Automation", category: "PLATFORM", isCore: false },
  AI_ASSISTANT: { name: "Plantivo AI Assistant", category: "INTELLIGENCE", isCore: false },
};

export async function seedDevelopmentDatabase(connectionString?: string): Promise<void> {
  const config = loadServerConfig();
  if (config.NODE_ENV === "production" || config.APP_ENV === "production") {
    throw new Error("Development seed script refuses to execute in production.");
  }

  const logger = createLogger({ service: "plantivo-seed", level: config.LOG_LEVEL });
  const pool = new Pool({
    connectionString: connectionString ?? config.MIGRATION_DATABASE_URL,
    max: 1,
  });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET ROLE plantivo_owner").catch(() => undefined);

    // 1. Seed Module Registry
    const moduleIds = new Map<string, string>();
    for (const moduleCode of ALL_MODULE_CODES) {
      const meta = MODULE_METADATA[moduleCode] ?? {
        name: moduleCode,
        category: "GENERAL",
        isCore: false,
      };
      const res = await client.query<{ id: string }>(
        `INSERT INTO platform.modules (module_code, name, description, category, is_core, is_active)
         VALUES ($1, $2, $3, $4, $5, true)
         ON CONFLICT (module_code) DO UPDATE SET name = EXCLUDED.name, category = EXCLUDED.category, is_core = EXCLUDED.is_core
         RETURNING id`,
        [moduleCode, meta.name, `${meta.name} module registry entry`, meta.category, meta.isCore],
      );
      moduleIds.set(moduleCode, res.rows[0]!.id);
    }

    // 2. Seed Plans & Plan Versions
    const planDefs = [
      {
        id: SEED_IDS.plans.starter,
        code: "STARTER",
        name: "Starter Plan",
        versionId: SEED_IDS.planVersions.starterV1,
      },
      {
        id: SEED_IDS.plans.professional,
        code: "PROFESSIONAL",
        name: "Professional Plan",
        versionId: SEED_IDS.planVersions.professionalV1,
      },
      {
        id: SEED_IDS.plans.enterprise,
        code: "ENTERPRISE",
        name: "Enterprise Plan",
        versionId: SEED_IDS.planVersions.enterpriseV1,
      },
      {
        id: SEED_IDS.plans.custom,
        code: "CUSTOM",
        name: "Custom Enterprise Plan",
        versionId: SEED_IDS.planVersions.customV1,
      },
    ];

    for (const plan of planDefs) {
      await client.query(
        `INSERT INTO platform.plans (id, plan_code, name, description, status)
         VALUES ($1, $2, $3, $4, 'ACTIVE')
         ON CONFLICT (plan_code) DO NOTHING`,
        [plan.id, plan.code, plan.name, `Synthetic development ${plan.name}`],
      );
      await client.query(
        `INSERT INTO platform.plan_versions (id, plan_id, version, status)
         VALUES ($1, $2, 1, 'ACTIVE')
         ON CONFLICT (plan_id, version) DO NOTHING`,
        [plan.versionId, plan.id],
      );
    }

    const starterModules = ["CORE", "CRM", "QUOTATIONS", "DOCUMENTS"];
    const professionalModules = [
      "CORE",
      "CRM",
      "QUOTATIONS",
      "SALES",
      "PROCUREMENT",
      "INVENTORY",
      "PRODUCTION",
      "REPORTS",
      "DOCUMENTS",
    ];
    const enterpriseModules = [...ALL_MODULE_CODES];

    const planModuleMatrix: Array<[string, string[]]> = [
      [SEED_IDS.planVersions.starterV1, starterModules],
      [SEED_IDS.planVersions.professionalV1, professionalModules],
      [SEED_IDS.planVersions.enterpriseV1, enterpriseModules],
    ];

    for (const [planVersionId, mods] of planModuleMatrix) {
      for (const modCode of mods) {
        const modId = moduleIds.get(modCode);
        if (!modId) continue;
        await client.query(
          `INSERT INTO platform.plan_modules (plan_version_id, module_id, enabled)
           VALUES ($1, $2, true)
           ON CONFLICT (plan_version_id, module_id) DO NOTHING`,
          [planVersionId, modId],
        );
      }
    }

    // 3. Seed Plan Default Usage Limits
    const planLimits: Array<[string, string, string, number | null, boolean]> = [
      [SEED_IDS.planVersions.starterV1, "MAX_USERS", "COUNT", 15, false],
      [SEED_IDS.planVersions.starterV1, "MAX_COMPANIES", "COUNT", 1, false],
      [SEED_IDS.planVersions.starterV1, "MAX_PLANTS", "COUNT", 1, false],
      [SEED_IDS.planVersions.starterV1, "MAX_WAREHOUSES", "COUNT", 2, false],
      [SEED_IDS.planVersions.starterV1, "STORAGE_BYTES", "BYTES", 5 * 1024 * 1024 * 1024, false],
      [SEED_IDS.planVersions.starterV1, "MONTHLY_EXPORTS", "EXPORTS", 50, false],

      [SEED_IDS.planVersions.professionalV1, "MAX_USERS", "COUNT", 100, false],
      [SEED_IDS.planVersions.professionalV1, "MAX_COMPANIES", "COUNT", 3, false],
      [SEED_IDS.planVersions.professionalV1, "MAX_PLANTS", "COUNT", 5, false],
      [SEED_IDS.planVersions.professionalV1, "MAX_WAREHOUSES", "COUNT", 10, false],
      [
        SEED_IDS.planVersions.professionalV1,
        "STORAGE_BYTES",
        "BYTES",
        50 * 1024 * 1024 * 1024,
        false,
      ],
      [SEED_IDS.planVersions.professionalV1, "MONTHLY_EXPORTS", "EXPORTS", 500, false],

      [SEED_IDS.planVersions.enterpriseV1, "MAX_USERS", "COUNT", null, true],
      [SEED_IDS.planVersions.enterpriseV1, "MAX_COMPANIES", "COUNT", 10, false],
      [SEED_IDS.planVersions.enterpriseV1, "MAX_PLANTS", "COUNT", 25, false],
      [SEED_IDS.planVersions.enterpriseV1, "MAX_WAREHOUSES", "COUNT", 50, false],
      [SEED_IDS.planVersions.enterpriseV1, "STORAGE_BYTES", "BYTES", null, true],
      [SEED_IDS.planVersions.enterpriseV1, "MONTHLY_EXPORTS", "EXPORTS", null, true],
    ];

    for (const [planVersionId, resourceType, unit, limitValue, isUnlimited] of planLimits) {
      await client.query(
        `INSERT INTO platform.usage_limits (plan_version_id, resource_type, unit, limit_value, is_unlimited)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT DO NOTHING`,
        [planVersionId, resourceType, unit, limitValue, isUnlimited],
      );
    }

    // 4. Seed Synthetic Tenants (A, B, C)
    const tenantsData = [
      {
        id: SEED_IDS.tenants.tenantA,
        code: "SYN-TENANT-A",
        slug: "demo-manufacturing",
        displayName: "Plantivo Demo Manufacturing",
        legalName: "Plantivo Demo Manufacturing Synthetic Ltd",
        industry: "Manufacturing",
        status: "ACTIVE",
        domain: "demo-manufacturing.localhost",
        primaryColor: "#123B36",
        secondaryColor: "#0C302C",
        accentColor: "#14B88A",
        planVersionId: SEED_IDS.planVersions.enterpriseV1,
        subscriptionStatus: "ACTIVE",
      },
      {
        id: SEED_IDS.tenants.tenantB,
        code: "SYN-TENANT-B",
        slug: "demo-industries",
        displayName: "Plantivo Demo Industries",
        legalName: "Plantivo Demo Industries Synthetic Ltd",
        industry: "Industrial Construction",
        status: "ACTIVE",
        domain: "demo-industries.localhost",
        primaryColor: "#1E3A5F",
        secondaryColor: "#0F243D",
        accentColor: "#0EA5E9",
        planVersionId: SEED_IDS.planVersions.professionalV1,
        subscriptionStatus: "ACTIVE",
      },
      {
        id: SEED_IDS.tenants.tenantC,
        code: "SYN-TENANT-C",
        slug: "demo-trading",
        displayName: "Plantivo Demo Trading",
        legalName: "Plantivo Demo Trading Synthetic Ltd",
        industry: "Trading",
        status: "TRIAL",
        domain: "demo-trading.localhost",
        primaryColor: "#2E3440",
        secondaryColor: "#1F242D",
        accentColor: "#10B981",
        planVersionId: SEED_IDS.planVersions.starterV1,
        subscriptionStatus: "TRIALING",
      },
    ];

    for (const t of tenantsData) {
      await client.query(
        `INSERT INTO platform.tenants (id, tenant_code, slug, display_name, legal_name, industry, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (slug) DO NOTHING`,
        [t.id, t.code, t.slug, t.displayName, t.legalName, t.industry, t.status],
      );

      await client.query(
        `INSERT INTO platform.tenant_domains (tenant_id, hostname, domain_type, verification_status, verified_at, is_primary)
         VALUES ($1, $2, 'SUBDOMAIN', 'VERIFIED', now(), true)
         ON CONFLICT (hostname) DO NOTHING`,
        [t.id, t.domain],
      );

      await client.query(
        `INSERT INTO platform.tenant_branding (tenant_id, display_name, primary_color, secondary_color, accent_color, support_email)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (tenant_id) DO NOTHING`,
        [
          t.id,
          t.displayName,
          t.primaryColor,
          t.secondaryColor,
          t.accentColor,
          `support@${t.slug}.plantivo-dev.test`,
        ],
      );

      await client.query(
        `INSERT INTO platform.subscriptions (tenant_id, plan_version_id, subscription_status, billing_cycle, starts_at, current_period_start, current_period_end)
         VALUES ($1, $2, $3, 'ANNUAL', now() - interval '1 day', now() - interval '1 day', now() + interval '364 days')
         ON CONFLICT DO NOTHING`,
        [t.id, t.planVersionId, t.subscriptionStatus],
      );
    }

    // Tenant B explicit restriction: disable PRODUCTION module on Professional plan
    const productionModId = moduleIds.get("PRODUCTION");
    if (productionModId) {
      await client.query(
        `INSERT INTO platform.tenant_entitlements (tenant_id, module_id, entitlement_type, reason)
         VALUES ($1, $2, 'DISABLE', 'Phase 1 synthetic restriction for Tenant B')
         ON CONFLICT (tenant_id, module_id) DO NOTHING`,
        [SEED_IDS.tenants.tenantB, productionModId],
      );
    }

    // Unverified custom domain for Tenant A (used in domain resolution negative tests)
    await client.query(
      `INSERT INTO platform.tenant_domains (tenant_id, hostname, domain_type, verification_status, is_primary)
       VALUES ($1, 'unverified-custom.plantivo-dev.test', 'CUSTOM_DOMAIN', 'PENDING', false)
       ON CONFLICT (hostname) DO NOTHING`,
      [SEED_IDS.tenants.tenantA],
    );

    // 5. Seed Companies, Branches, Plants, Warehouses, Departments
    const companiesData = [
      [
        SEED_IDS.companies.companyA1,
        SEED_IDS.tenants.tenantA,
        "SYN-CO-A1",
        "Synthetic Manufacturing Unit A1",
        "Company A1",
      ],
      [
        SEED_IDS.companies.companyA2,
        SEED_IDS.tenants.tenantA,
        "SYN-CO-A2",
        "Synthetic Manufacturing Unit A2",
        "Company A2",
      ],
      [
        SEED_IDS.companies.companyB1,
        SEED_IDS.tenants.tenantB,
        "SYN-CO-B1",
        "Synthetic Industrial Unit B1",
        "Company B1",
      ],
      [
        SEED_IDS.companies.companyC1,
        SEED_IDS.tenants.tenantC,
        "SYN-CO-C1",
        "Synthetic Trading Unit C1",
        "Company C1",
      ],
    ];
    for (const [id, tenantId, code, legalName, displayName] of companiesData) {
      await client.query(
        `INSERT INTO core.companies (id, tenant_id, company_code, legal_name, display_name, status)
         VALUES ($1, $2, $3, $4, $5, 'active')
         ON CONFLICT (tenant_id, company_code) DO NOTHING`,
        [id, tenantId, code, legalName, displayName],
      );
    }

    const branchesData = [
      [
        SEED_IDS.branches.branchA1,
        SEED_IDS.tenants.tenantA,
        SEED_IDS.companies.companyA1,
        "BR-A1",
        "Branch A1",
      ],
      [
        SEED_IDS.branches.branchA2,
        SEED_IDS.tenants.tenantA,
        SEED_IDS.companies.companyA2,
        "BR-A2",
        "Branch A2",
      ],
      [
        SEED_IDS.branches.branchB1,
        SEED_IDS.tenants.tenantB,
        SEED_IDS.companies.companyB1,
        "BR-B1",
        "Branch B1",
      ],
      [
        SEED_IDS.branches.branchC1,
        SEED_IDS.tenants.tenantC,
        SEED_IDS.companies.companyC1,
        "BR-C1",
        "Branch C1",
      ],
    ];
    for (const [id, tenantId, companyId, code, name] of branchesData) {
      await client.query(
        `INSERT INTO core.branches (id, tenant_id, company_id, branch_code, name, status)
         VALUES ($1, $2, $3, $4, $5, 'active')
         ON CONFLICT (company_id, branch_code) DO NOTHING`,
        [id, tenantId, companyId, code, name],
      );
    }

    const plantsData = [
      [
        SEED_IDS.plants.plantA1,
        SEED_IDS.tenants.tenantA,
        SEED_IDS.companies.companyA1,
        SEED_IDS.branches.branchA1,
        "PL-A1",
        "Plant A1",
      ],
      [
        SEED_IDS.plants.plantA1North,
        SEED_IDS.tenants.tenantA,
        SEED_IDS.companies.companyA1,
        SEED_IDS.branches.branchA1,
        "PL-A1-N",
        "Plant A1 North Bay",
      ],
      [
        SEED_IDS.plants.plantA2,
        SEED_IDS.tenants.tenantA,
        SEED_IDS.companies.companyA2,
        SEED_IDS.branches.branchA2,
        "PL-A2",
        "Plant A2",
      ],
      [
        SEED_IDS.plants.plantB1,
        SEED_IDS.tenants.tenantB,
        SEED_IDS.companies.companyB1,
        SEED_IDS.branches.branchB1,
        "PL-B1",
        "Plant B1",
      ],
    ];
    for (const [id, tenantId, companyId, branchId, code, name] of plantsData) {
      await client.query(
        `INSERT INTO core.plants (id, tenant_id, company_id, branch_id, plant_code, name, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'active')
         ON CONFLICT (company_id, plant_code) DO NOTHING`,
        [id, tenantId, companyId, branchId, code, name],
      );
    }

    const warehousesData = [
      [
        SEED_IDS.warehouses.warehouseA1,
        SEED_IDS.tenants.tenantA,
        SEED_IDS.companies.companyA1,
        SEED_IDS.plants.plantA1,
        "WH-A1",
        "Warehouse A1",
      ],
      [
        SEED_IDS.warehouses.warehouseB1,
        SEED_IDS.tenants.tenantB,
        SEED_IDS.companies.companyB1,
        SEED_IDS.plants.plantB1,
        "WH-B1",
        "Warehouse B1",
      ],
      [
        SEED_IDS.warehouses.warehouseC1,
        SEED_IDS.tenants.tenantC,
        SEED_IDS.companies.companyC1,
        null,
        "WH-C1",
        "Warehouse C1",
      ],
    ];
    for (const [id, tenantId, companyId, plantId, code, name] of warehousesData) {
      await client.query(
        `INSERT INTO core.warehouses (id, tenant_id, company_id, plant_id, warehouse_code, name, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'active')
         ON CONFLICT (company_id, warehouse_code) DO NOTHING`,
        [id, tenantId, companyId, plantId, code, name],
      );
    }

    // 6. Seed Synthetic Users, Memberships, Roles & Permissions
    const usersData = [
      [SEED_IDS.users.tenantAdminA, "tenant.admin.a@plantivo-dev.test", "Synthetic Tenant Admin A"],
      [SEED_IDS.users.companyOperatorA1, "operator.a1@plantivo-dev.test", "Synthetic Operator A1"],
      [SEED_IDS.users.companyOperatorB1, "operator.b1@plantivo-dev.test", "Synthetic Operator B1"],
      [
        SEED_IDS.users.platformOwner,
        "platform.owner@plantivo-dev.test",
        "Synthetic Platform Owner",
      ],
    ];
    for (const [id, email, name] of usersData) {
      await client.query(
        `INSERT INTO identity.users (id, normalized_email, display_name, status)
         VALUES ($1, $2, $3, 'active')
         ON CONFLICT (normalized_email) DO NOTHING`,
        [id, email, name],
      );
    }

    await client.query(
      `INSERT INTO platform.platform_memberships (user_id, platform_role, status)
       VALUES ($1, 'PLATFORM_OWNER', 'active')
       ON CONFLICT (user_id, platform_role) DO NOTHING`,
      [SEED_IDS.users.platformOwner],
    );

    const tenantMembershipsData = [
      [
        SEED_IDS.tenantMemberships.adminA,
        SEED_IDS.tenants.tenantA,
        SEED_IDS.users.tenantAdminA,
        "ADMIN",
      ],
      [
        SEED_IDS.tenantMemberships.operatorA1,
        SEED_IDS.tenants.tenantA,
        SEED_IDS.users.companyOperatorA1,
        "MEMBER",
      ],
      [
        SEED_IDS.tenantMemberships.operatorB1,
        SEED_IDS.tenants.tenantB,
        SEED_IDS.users.companyOperatorB1,
        "MEMBER",
      ],
    ];
    for (const [id, tenantId, userId, type] of tenantMembershipsData) {
      await client.query(
        `INSERT INTO identity.tenant_memberships (id, tenant_id, user_id, membership_type, status)
         VALUES ($1, $2, $3, $4, 'active')
         ON CONFLICT (tenant_id, user_id) DO NOTHING`,
        [id, tenantId, userId, type],
      );
    }

    const companyMembershipsData = [
      [
        SEED_IDS.companyMemberships.adminA1,
        SEED_IDS.tenants.tenantA,
        SEED_IDS.companies.companyA1,
        SEED_IDS.tenantMemberships.adminA,
        SEED_IDS.users.tenantAdminA,
      ],
      [
        SEED_IDS.companyMemberships.adminA2,
        SEED_IDS.tenants.tenantA,
        SEED_IDS.companies.companyA2,
        SEED_IDS.tenantMemberships.adminA,
        SEED_IDS.users.tenantAdminA,
      ],
      [
        SEED_IDS.companyMemberships.operatorA1,
        SEED_IDS.tenants.tenantA,
        SEED_IDS.companies.companyA1,
        SEED_IDS.tenantMemberships.operatorA1,
        SEED_IDS.users.companyOperatorA1,
      ],
      [
        SEED_IDS.companyMemberships.operatorB1,
        SEED_IDS.tenants.tenantB,
        SEED_IDS.companies.companyB1,
        SEED_IDS.tenantMemberships.operatorB1,
        SEED_IDS.users.companyOperatorB1,
      ],
    ];
    for (const [id, tenantId, companyId, tmId, userId] of companyMembershipsData) {
      await client.query(
        `INSERT INTO identity.company_memberships (id, tenant_id, company_id, tenant_membership_id, user_id, status)
         VALUES ($1, $2, $3, $4, $5, 'active')
         ON CONFLICT (company_id, user_id) DO NOTHING`,
        [id, tenantId, companyId, tmId, userId],
      );
    }

    const permDefs = [
      ["core.tenant.read", "CORE", "read", "Read tenant context and entitlements"],
      ["core.company.read", "CORE", "read", "Read company context"],
      ["core.plant.read", "CORE", "read", "Read plant records"],
      ["inventory.stock.read", "INVENTORY", "read", "Read inventory balances"],
      ["production.work_order.read", "PRODUCTION", "read", "Read production work orders"],
      ["crm.lead.read", "CRM", "read", "Read CRM leads"],
    ] as const;

    const permIds = new Map<string, string>();
    for (const [code, mod, action, desc] of permDefs) {
      const res = await client.query<{ id: string }>(
        `INSERT INTO identity.permissions (permission_code, module, action, description)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (permission_code) DO UPDATE SET description = EXCLUDED.description
         RETURNING id`,
        [code, mod, action, desc],
      );
      permIds.set(code, res.rows[0]!.id);
    }

    const rolesData: Array<[string, string, string | null, string, string]> = [
      [
        SEED_IDS.roles.tenantAdminA,
        SEED_IDS.tenants.tenantA,
        null,
        "TENANT_ADMIN",
        "Tenant A Administrator",
      ],
      [
        SEED_IDS.roles.plantOperatorA1,
        SEED_IDS.tenants.tenantA,
        SEED_IDS.companies.companyA1,
        "PLANT_OPERATOR",
        "Plant A1 Operator",
      ],
      [
        SEED_IDS.roles.plantOperatorB1,
        SEED_IDS.tenants.tenantB,
        SEED_IDS.companies.companyB1,
        "PLANT_OPERATOR",
        "Plant B1 Operator",
      ],
    ];
    for (const [id, tenantId, companyId, code, name] of rolesData) {
      await client.query(
        `INSERT INTO identity.roles (id, tenant_id, company_id, role_code, name, status)
         VALUES ($1, $2, $3, $4, $5, 'active')
         ON CONFLICT DO NOTHING`,
        [id, tenantId, companyId, code, name],
      );
    }

    // Grant permissions to seeded roles
    for (const code of [
      "core.tenant.read",
      "core.company.read",
      "core.plant.read",
      "inventory.stock.read",
      "production.work_order.read",
    ]) {
      const pId = permIds.get(code)!;
      await client.query(
        `INSERT INTO identity.role_permissions (tenant_id, role_id, permission_id)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [SEED_IDS.tenants.tenantA, SEED_IDS.roles.tenantAdminA, pId],
      );
    }
    for (const code of [
      "core.tenant.read",
      "core.plant.read",
      "inventory.stock.read",
      "production.work_order.read",
    ]) {
      const pId = permIds.get(code)!;
      await client.query(
        `INSERT INTO identity.role_permissions (tenant_id, role_id, permission_id)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [SEED_IDS.tenants.tenantA, SEED_IDS.roles.plantOperatorA1, pId],
      );
      await client.query(
        `INSERT INTO identity.role_permissions (tenant_id, role_id, permission_id)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [SEED_IDS.tenants.tenantB, SEED_IDS.roles.plantOperatorB1, pId],
      );
    }

    // Role assignments (idempotent check)
    const uraCheck = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM identity.user_role_assignments WHERE tenant_id = $1`,
      [SEED_IDS.tenants.tenantA],
    );
    if (Number(uraCheck.rows[0]?.count ?? "0") === 0) {
      await client.query(
        `INSERT INTO identity.user_role_assignments (tenant_id, tenant_membership_id, role_id, scope_type)
         VALUES ($1, $2, $3, 'TENANT')`,
        [SEED_IDS.tenants.tenantA, SEED_IDS.tenantMemberships.adminA, SEED_IDS.roles.tenantAdminA],
      );
      await client.query(
        `INSERT INTO identity.user_role_assignments (tenant_id, tenant_membership_id, role_id, scope_type, company_id, plant_id)
         VALUES ($1, $2, $3, 'PLANT', $4, $5)`,
        [
          SEED_IDS.tenants.tenantA,
          SEED_IDS.tenantMemberships.operatorA1,
          SEED_IDS.roles.plantOperatorA1,
          SEED_IDS.companies.companyA1,
          SEED_IDS.plants.plantA1,
        ],
      );
    }

    const uraCheckB = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM identity.user_role_assignments WHERE tenant_id = $1`,
      [SEED_IDS.tenants.tenantB],
    );
    if (Number(uraCheckB.rows[0]?.count ?? "0") === 0) {
      await client.query(
        `INSERT INTO identity.user_role_assignments (tenant_id, tenant_membership_id, role_id, scope_type, company_id, plant_id)
         VALUES ($1, $2, $3, 'PLANT', $4, $5)`,
        [
          SEED_IDS.tenants.tenantB,
          SEED_IDS.tenantMemberships.operatorB1,
          SEED_IDS.roles.plantOperatorB1,
          SEED_IDS.companies.companyB1,
          SEED_IDS.plants.plantB1,
        ],
      );
    }

    // Seed initial usage_records (MAX_COMPANIES & STORAGE_BYTES aligned with seeded tenants)
    await client.query(
      `INSERT INTO platform.usage_records (tenant_id, resource_type, measurement_period, quantity)
       VALUES
         ($1, 'MAX_COMPANIES', 'ALL_TIME', 2),
         ($2, 'MAX_COMPANIES', 'ALL_TIME', 1),
         ($3, 'MAX_COMPANIES', 'ALL_TIME', 1),
         ($1, 'STORAGE_BYTES', 'ALL_TIME', 134217728),
         ($2, 'STORAGE_BYTES', 'ALL_TIME', 67108864),
         ($3, 'STORAGE_BYTES', 'ALL_TIME', 16777216)
       ON CONFLICT (tenant_id, resource_type, measurement_period) DO NOTHING`,
      [SEED_IDS.tenants.tenantA, SEED_IDS.tenants.tenantB, SEED_IDS.tenants.tenantC],
    );

    // Phase 3: Seed configurable module dependency metadata
    const dependencyPairs: Array<[string, string]> = [
      ["PRODUCTION", "INVENTORY"],
      ["PRODUCTION", "BOM"],
      ["MRP", "BOM"],
      ["MRP", "INVENTORY"],
      ["PAYROLL", "HRMS"],
      ["DISPATCH", "SALES"],
      ["DISPATCH", "INVENTORY"],
    ];
    for (const [modCode, depCode] of dependencyPairs) {
      const mId = moduleIds.get(modCode);
      const dId = moduleIds.get(depCode);
      if (mId && dId) {
        await client.query(
          `INSERT INTO platform.module_dependencies (module_id, depends_on_module_id, is_mandatory)
           VALUES ($1, $2, true)
           ON CONFLICT (module_id, depends_on_module_id) DO NOTHING`,
          [mId, dId],
        );
      }
    }

    // Phase 3: Seed typed default Platform Settings
    await client.query(
      `INSERT INTO platform.platform_settings (setting_key, setting_value, version)
       VALUES
         ('general', $1::jsonb, 1),
         ('organization_defaults', $2::jsonb, 1),
         ('notifications', $3::jsonb, 1)
       ON CONFLICT (setting_key) DO NOTHING`,
      [
        JSON.stringify({
          productDisplayName: "Plantivo",
          supportEmail: "support@plantivo.local",
          supportPhone: "+91-000-000-0000",
          defaultTimezone: "Asia/Kolkata",
          defaultLanguage: "en",
          defaultCurrency: "INR",
          dateDisplayFormat: "MEDIUM_TEXT",
        }),
        JSON.stringify({
          defaultTrialPlanCode: "STARTER",
          defaultTrialDays: 14,
          usageWarningThresholdPercent: 80,
          defaultLanguage: "en",
          defaultTimezone: "Asia/Kolkata",
        }),
        JSON.stringify({
          trialReminderDaysBefore: 5,
          subscriptionExpiryReminderDaysBefore: 14,
          usageWarningThresholdPercent: 80,
          notifyOnJobFailures: true,
          notifyOnSecurityEvents: true,
        }),
      ],
    );

    // Phase 3: Seed baseline tenant status history if not present
    for (const t of tenantsData) {
      const histCheck = await client.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM platform.tenant_status_history WHERE tenant_id = $1`,
        [t.id],
      );
      if (Number(histCheck.rows[0]?.count ?? "0") === 0) {
        await client.query(
          `INSERT INTO platform.tenant_status_history (
            tenant_id, previous_status, new_status, reason, actor_id, request_id
          ) VALUES ($1, 'PROVISIONING', $2, 'Initial synthetic baseline organization setup', $3, 'seed-baseline')`,
          [t.id, t.status, SEED_IDS.users.platformOwner],
        );
      }
    }

    // Phase 3: Seed 7-day usage snapshots aligned to current tenant storage baselines
    const storageSeeds: Array<[string, number]> = [
      [SEED_IDS.tenants.tenantA, 134217728],
      [SEED_IDS.tenants.tenantB, 67108864],
      [SEED_IDS.tenants.tenantC, 16777216],
    ];
    for (const [tid, qty] of storageSeeds) {
      for (let dayOffset = 6; dayOffset >= 0; dayOffset -= 1) {
        const snapQty = Math.max(0, Math.round(qty * (1 - dayOffset * 0.05)));
        await client.query(
          `INSERT INTO platform.usage_snapshots (tenant_id, resource_type, quantity, snapshot_date)
           VALUES ($1, 'STORAGE_BYTES', $2, (CURRENT_DATE - $3::integer))
           ON CONFLICT (tenant_id, resource_type, snapshot_date) DO NOTHING`,
          [tid, snapQty, dayOffset],
        );
      }
    }

    // Phase 3: Seed initial deduplicated operational alert
    await client.query(
      `INSERT INTO platform.platform_notifications (
        category, severity, title, message, related_tenant_id, related_resource, target_roles, deduplication_key
      ) VALUES (
        'TRIAL_EXPIRING',
        'info',
        'Trial Workspace Monitoring Active',
        'Plantivo Demo Trading is operating on an active trial subscription under starter limits.',
        $1,
        '/organizations/10000000-0000-4000-8000-000000000003',
        ARRAY['PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_BILLING', 'PLATFORM_SUPPORT', 'PLATFORM_AUDITOR']::text[],
        'seed-trial-monitoring-tenant-c'
      )
      ON CONFLICT DO NOTHING`,
      [SEED_IDS.tenants.tenantC],
    );

    await client.query("COMMIT");
    logger.info("Plantivo synthetic development seed completed.");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    await client.query("RESET ROLE").catch(() => undefined);
    client.release();
    await pool.end();
  }
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  seedDevelopmentDatabase()
    .then(() => {
      console.log(JSON.stringify({ ok: true, seeded: true }));
      process.exit(0);
    })
    .catch((err: unknown) => {
      console.error("Seed failed:", err);
      process.exit(1);
    });
}
