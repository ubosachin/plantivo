import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { loadDotEnvIfPresent, loadServerConfig } from "@plantivo/config/server";
import { SEED_IDS, maskEmailForLogs, seedDevelopmentDatabase } from "@plantivo/database";
import { createLogger } from "@plantivo/logger";
import argon2 from "argon2";
import { Pool } from "pg";

loadDotEnvIfPresent();

export const PHASE2_SEED_IDS = {
  users: {
    platformSupport: "40000000-0000-4000-8000-000000000005",
    tenantAdminB: "40000000-0000-4000-8000-000000000006",
    multiTenantEmployee: "40000000-0000-4000-8000-000000000007",
    companyOperatorA2: "40000000-0000-4000-8000-000000000008",
  },
  tenantMemberships: {
    adminB: "41000000-0000-4000-8000-000000000004",
    multiA: "41000000-0000-4000-8000-000000000005",
    multiB: "41000000-0000-4000-8000-000000000006",
    operatorA2: "41000000-0000-4000-8000-000000000007",
  },
  companyMemberships: {
    adminB1: "42000000-0000-4000-8000-000000000005",
    multiA1: "42000000-0000-4000-8000-000000000006",
    multiA2: "42000000-0000-4000-8000-000000000007",
    multiB1: "42000000-0000-4000-8000-000000000008",
    operatorA2: "42000000-0000-4000-8000-000000000009",
  },
  roles: {
    tenantAdminB: "43000000-0000-4000-8000-000000000004",
  },
} as const;

export async function seedDevelopmentAuthFixtures(options?: {
  connectionString?: string;
  fixturePassword?: string;
}) {
  const config = loadServerConfig();
  if (config.NODE_ENV === "production" || config.APP_ENV === "production") {
    throw new Error("Development authentication fixtures MUST NOT be generated in production.");
  }

  const logger = createLogger({
    service: "plantivo-auth-seed-dev",
    level: config.LOG_LEVEL,
    environment: config.APP_ENV,
  });

  const dbUrl = options?.connectionString ?? config.MIGRATION_DATABASE_URL;
  await seedDevelopmentDatabase(dbUrl);

  // Use ephemeral CSPRNG passphrases per execution unless an explicit test fixture env passphrase is provided
  const rawDevPassword =
    options?.fixturePassword ??
    process.env["DEV_FIXTURE_PASSWORD"] ??
    `PlantivoDev-${crypto.randomBytes(12).toString("base64url")}!9`;

  const passwordHash = await argon2.hash(rawDevPassword, {
    type: argon2.argon2id,
    memoryCost: config.PASSWORD_HASH_MEMORY_KIB,
    timeCost: config.PASSWORD_HASH_ITERATIONS,
    parallelism: config.PASSWORD_HASH_PARALLELISM,
  });

  const pool = new Pool({ connectionString: dbUrl, max: 1 });
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query("SET ROLE plantivo_owner").catch(() => undefined);

    const extraUsers = [
      [
        PHASE2_SEED_IDS.users.platformSupport,
        "platform.support@plantivo-dev.test",
        "Synthetic Platform Support",
      ],
      [
        PHASE2_SEED_IDS.users.tenantAdminB,
        "tenant.admin.b@plantivo-dev.test",
        "Synthetic Tenant Admin B",
      ],
      [
        PHASE2_SEED_IDS.users.multiTenantEmployee,
        "multi.tenant@plantivo-dev.test",
        "Synthetic Multi-Tenant Employee",
      ],
      [
        PHASE2_SEED_IDS.users.companyOperatorA2,
        "operator.a2@plantivo-dev.test",
        "Synthetic Operator A2",
      ],
    ] as const;

    for (const [id, email, displayName] of extraUsers) {
      await client.query(
        `INSERT INTO identity.users (id, normalized_email, display_name, status)
         VALUES ($1, $2, $3, 'active')
         ON CONFLICT (normalized_email) DO UPDATE SET status = 'active'`,
        [id, email, displayName],
      );
    }

    await client.query(
      `INSERT INTO platform.platform_memberships (user_id, platform_role, status)
       VALUES ($1, 'PLATFORM_SUPPORT', 'active')
       ON CONFLICT (user_id, platform_role) DO NOTHING`,
      [PHASE2_SEED_IDS.users.platformSupport],
    );

    // Tenant & company memberships for new dev fixtures
    const tms = [
      [
        PHASE2_SEED_IDS.tenantMemberships.adminB,
        SEED_IDS.tenants.tenantB,
        PHASE2_SEED_IDS.users.tenantAdminB,
        "ADMIN",
      ],
      [
        PHASE2_SEED_IDS.tenantMemberships.multiA,
        SEED_IDS.tenants.tenantA,
        PHASE2_SEED_IDS.users.multiTenantEmployee,
        "MEMBER",
      ],
      [
        PHASE2_SEED_IDS.tenantMemberships.multiB,
        SEED_IDS.tenants.tenantB,
        PHASE2_SEED_IDS.users.multiTenantEmployee,
        "MEMBER",
      ],
      [
        PHASE2_SEED_IDS.tenantMemberships.operatorA2,
        SEED_IDS.tenants.tenantA,
        PHASE2_SEED_IDS.users.companyOperatorA2,
        "MEMBER",
      ],
    ] as const;

    for (const [id, tenantId, userId, type] of tms) {
      await client.query(
        `INSERT INTO identity.tenant_memberships (id, tenant_id, user_id, membership_type, status)
         VALUES ($1, $2, $3, $4, 'active')
         ON CONFLICT (tenant_id, user_id) DO NOTHING`,
        [id, tenantId, userId, type],
      );
    }

    const cms = [
      [
        PHASE2_SEED_IDS.companyMemberships.adminB1,
        SEED_IDS.tenants.tenantB,
        SEED_IDS.companies.companyB1,
        PHASE2_SEED_IDS.tenantMemberships.adminB,
        PHASE2_SEED_IDS.users.tenantAdminB,
      ],
      [
        PHASE2_SEED_IDS.companyMemberships.multiA1,
        SEED_IDS.tenants.tenantA,
        SEED_IDS.companies.companyA1,
        PHASE2_SEED_IDS.tenantMemberships.multiA,
        PHASE2_SEED_IDS.users.multiTenantEmployee,
      ],
      [
        PHASE2_SEED_IDS.companyMemberships.multiA2,
        SEED_IDS.tenants.tenantA,
        SEED_IDS.companies.companyA2,
        PHASE2_SEED_IDS.tenantMemberships.multiA,
        PHASE2_SEED_IDS.users.multiTenantEmployee,
      ],
      [
        PHASE2_SEED_IDS.companyMemberships.multiB1,
        SEED_IDS.tenants.tenantB,
        SEED_IDS.companies.companyB1,
        PHASE2_SEED_IDS.tenantMemberships.multiB,
        PHASE2_SEED_IDS.users.multiTenantEmployee,
      ],
      [
        PHASE2_SEED_IDS.companyMemberships.operatorA2,
        SEED_IDS.tenants.tenantA,
        SEED_IDS.companies.companyA2,
        PHASE2_SEED_IDS.tenantMemberships.operatorA2,
        PHASE2_SEED_IDS.users.companyOperatorA2,
      ],
    ] as const;

    for (const [id, tenantId, companyId, tmId, userId] of cms) {
      await client.query(
        `INSERT INTO identity.company_memberships (id, tenant_id, company_id, tenant_membership_id, user_id, status)
         VALUES ($1, $2, $3, $4, $5, 'active')
         ON CONFLICT (company_id, user_id) DO NOTHING`,
        [id, tenantId, companyId, tmId, userId],
      );
    }

    // Tenant B Admin Role + Permissions + Role Assignment for Multi-Tenant user
    await client.query(
      `INSERT INTO identity.roles (id, tenant_id, company_id, role_code, name, status)
       VALUES ($1, $2, NULL, 'TENANT_ADMIN', 'Tenant B Administrator', 'active')
       ON CONFLICT DO NOTHING`,
      [PHASE2_SEED_IDS.roles.tenantAdminB, SEED_IDS.tenants.tenantB],
    );
    await client.query(
      `INSERT INTO identity.role_permissions (tenant_id, role_id, permission_id)
       SELECT $1, $2, id FROM identity.permissions ON CONFLICT DO NOTHING`,
      [SEED_IDS.tenants.tenantB, PHASE2_SEED_IDS.roles.tenantAdminB],
    );

    const existingUraB = await client.query<{ id: string }>(
      `SELECT id FROM identity.user_role_assignments WHERE tenant_id = $1 AND tenant_membership_id = $2 LIMIT 1`,
      [SEED_IDS.tenants.tenantB, PHASE2_SEED_IDS.tenantMemberships.adminB],
    );
    if (existingUraB.rows.length === 0) {
      await client.query(
        `INSERT INTO identity.user_role_assignments (tenant_id, tenant_membership_id, role_id, scope_type)
         VALUES ($1, $2, $3, 'TENANT')`,
        [
          SEED_IDS.tenants.tenantB,
          PHASE2_SEED_IDS.tenantMemberships.adminB,
          PHASE2_SEED_IDS.roles.tenantAdminB,
        ],
      );
    }

    // Assign core.tenant.read + core.company.read role to Multi-Tenant user in Tenant A & Tenant B
    const existingMultiA = await client.query<{ id: string }>(
      `SELECT id FROM identity.user_role_assignments WHERE tenant_id = $1 AND tenant_membership_id = $2 LIMIT 1`,
      [SEED_IDS.tenants.tenantA, PHASE2_SEED_IDS.tenantMemberships.multiA],
    );
    if (existingMultiA.rows.length === 0) {
      await client.query(
        `INSERT INTO identity.user_role_assignments (tenant_id, tenant_membership_id, role_id, scope_type, company_id)
         VALUES ($1, $2, $3, 'COMPANY', $4)`,
        [
          SEED_IDS.tenants.tenantA,
          PHASE2_SEED_IDS.tenantMemberships.multiA,
          SEED_IDS.roles.plantOperatorA1,
          SEED_IDS.companies.companyA1,
        ],
      );
    }

    const existingMultiB = await client.query<{ id: string }>(
      `SELECT id FROM identity.user_role_assignments WHERE tenant_id = $1 AND tenant_membership_id = $2 LIMIT 1`,
      [SEED_IDS.tenants.tenantB, PHASE2_SEED_IDS.tenantMemberships.multiB],
    );
    if (existingMultiB.rows.length === 0) {
      await client.query(
        `INSERT INTO identity.user_role_assignments (tenant_id, tenant_membership_id, role_id, scope_type, company_id, plant_id)
         VALUES ($1, $2, $3, 'PLANT', $4, $5)`,
        [
          SEED_IDS.tenants.tenantB,
          PHASE2_SEED_IDS.tenantMemberships.multiB,
          SEED_IDS.roles.plantOperatorB1,
          SEED_IDS.companies.companyB1,
          SEED_IDS.plants.plantB1,
        ],
      );
    }

    const existingOpA2 = await client.query<{ id: string }>(
      `SELECT id FROM identity.user_role_assignments WHERE tenant_id = $1 AND tenant_membership_id = $2 LIMIT 1`,
      [SEED_IDS.tenants.tenantA, PHASE2_SEED_IDS.tenantMemberships.operatorA2],
    );
    if (existingOpA2.rows.length === 0) {
      await client.query(
        `INSERT INTO identity.user_role_assignments (tenant_id, tenant_membership_id, role_id, scope_type, company_id, plant_id)
         VALUES ($1, $2, $3, 'PLANT', $4, $5)`,
        [
          SEED_IDS.tenants.tenantA,
          PHASE2_SEED_IDS.tenantMemberships.operatorA2,
          SEED_IDS.roles.plantOperatorA1,
          SEED_IDS.companies.companyA2,
          SEED_IDS.plants.plantA2,
        ],
      );
    }

    // Employee Identifiers (including intentional identical code 'EMP-SHARED-01' across Company A2 and Company B1)
    const empIdentifiers = [
      [
        SEED_IDS.tenants.tenantA,
        SEED_IDS.companies.companyA1,
        SEED_IDS.companyMemberships.adminA1,
        "EMP-A1-ADMIN",
      ],
      [
        SEED_IDS.tenants.tenantA,
        SEED_IDS.companies.companyA2,
        SEED_IDS.companyMemberships.adminA2,
        "EMP-A2-ADMIN",
      ],
      [
        SEED_IDS.tenants.tenantA,
        SEED_IDS.companies.companyA1,
        SEED_IDS.companyMemberships.operatorA1,
        "EMP-A1-001",
      ],
      [
        SEED_IDS.tenants.tenantA,
        SEED_IDS.companies.companyA2,
        PHASE2_SEED_IDS.companyMemberships.operatorA2,
        "EMP-SHARED-01",
      ],
      [
        SEED_IDS.tenants.tenantB,
        SEED_IDS.companies.companyB1,
        PHASE2_SEED_IDS.companyMemberships.adminB1,
        "EMP-B1-ADMIN",
      ],
      [
        SEED_IDS.tenants.tenantB,
        SEED_IDS.companies.companyB1,
        SEED_IDS.companyMemberships.operatorB1,
        "EMP-SHARED-01",
      ],
      [
        SEED_IDS.tenants.tenantA,
        SEED_IDS.companies.companyA1,
        PHASE2_SEED_IDS.companyMemberships.multiA1,
        "EMP-MT-A1",
      ],
      [
        SEED_IDS.tenants.tenantA,
        SEED_IDS.companies.companyA2,
        PHASE2_SEED_IDS.companyMemberships.multiA2,
        "EMP-MT-A2",
      ],
      [
        SEED_IDS.tenants.tenantB,
        SEED_IDS.companies.companyB1,
        PHASE2_SEED_IDS.companyMemberships.multiB1,
        "EMP-MT-B1",
      ],
    ] as const;

    for (const [tenantId, companyId, cmId, empCode] of empIdentifiers) {
      await client.query(
        `INSERT INTO identity.employee_identifiers (tenant_id, company_id, company_membership_id, employee_code, normalized_employee_code, status)
         VALUES ($1, $2, $3, $4, $5, 'active')
         ON CONFLICT (company_membership_id) DO NOTHING`,
        [tenantId, companyId, cmId, empCode, empCode.toUpperCase()],
      );
    }

    // Realm-separated Argon2id credentials for dev fixtures
    const platformUsers = [SEED_IDS.users.platformOwner, PHASE2_SEED_IDS.users.platformSupport];
    for (const uid of platformUsers) {
      await client.query(
        `INSERT INTO identity.user_credentials (user_id, authentication_realm, password_hash, must_change_password, credential_version)
         VALUES ($1, 'PLATFORM', $2, false, 1)
         ON CONFLICT (user_id, authentication_realm)
         DO UPDATE SET password_hash = EXCLUDED.password_hash, updated_at = now()`,
        [uid, passwordHash],
      );
    }

    const tenantUsers = [
      SEED_IDS.users.tenantAdminA,
      SEED_IDS.users.companyOperatorA1,
      SEED_IDS.users.companyOperatorB1,
      PHASE2_SEED_IDS.users.tenantAdminB,
      PHASE2_SEED_IDS.users.multiTenantEmployee,
      PHASE2_SEED_IDS.users.companyOperatorA2,
    ];
    for (const uid of tenantUsers) {
      await client.query(
        `INSERT INTO identity.user_credentials (user_id, authentication_realm, password_hash, must_change_password, credential_version)
         VALUES ($1, 'TENANT', $2, false, 1)
         ON CONFLICT (user_id, authentication_realm)
         DO UPDATE SET password_hash = EXCLUDED.password_hash, updated_at = now()`,
        [uid, passwordHash],
      );
    }

    // Tenant A requires MFA for Admin roles (enabled by default in policy; operatorA1 can sign in with password while tenantAdminA requires MFA setup/login)
    await client.query(
      `INSERT INTO identity.authentication_policies (
        policy_scope, tenant_id, mfa_required, mfa_required_for_admin_roles,
        session_idle_minutes, session_absolute_hours, reauth_minutes,
        failed_login_threshold, restriction_minutes, min_password_length
      ) VALUES
        ('TENANT', $1, false, true, 30, 12, 10, 5, 15, 15),
        ('TENANT', $2, true, true, 20, 8, 5, 5, 15, 15)
       ON CONFLICT DO NOTHING`,
      [SEED_IDS.tenants.tenantA, SEED_IDS.tenants.tenantB],
    );

    await client.query("COMMIT");

    const mailboxDir = path.resolve(config.LOCAL_MAILBOX_PATH);
    fs.mkdirSync(mailboxDir, { recursive: true, mode: 0o700 });
    const fixtureNoticePath = path.join(mailboxDir, "dev-auth-fixtures.json");
    fs.writeFileSync(
      fixtureNoticePath,
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          note: "Local synthetic development accounts (gitignored; do not use in production).",
          identities: [
            {
              realm: "PLATFORM",
              role: "PLATFORM_OWNER",
              email: maskEmailForLogs("platform.owner@plantivo-dev.test"),
            },
            {
              realm: "PLATFORM",
              role: "PLATFORM_SUPPORT",
              email: maskEmailForLogs("platform.support@plantivo-dev.test"),
            },
            {
              realm: "TENANT",
              role: "Tenant A Admin",
              email: maskEmailForLogs("tenant.admin.a@plantivo-dev.test"),
              employeeCode: "EMP-A1-ADMIN",
            },
            {
              realm: "TENANT",
              role: "Tenant A Operator",
              email: maskEmailForLogs("operator.a1@plantivo-dev.test"),
              employeeCode: "EMP-A1-001",
            },
            {
              realm: "TENANT",
              role: "Tenant B Admin",
              email: maskEmailForLogs("tenant.admin.b@plantivo-dev.test"),
              employeeCode: "EMP-B1-ADMIN",
            },
            {
              realm: "TENANT",
              role: "Tenant B Operator",
              email: maskEmailForLogs("operator.b1@plantivo-dev.test"),
              employeeCode: "EMP-SHARED-01",
            },
            {
              realm: "TENANT",
              role: "Multi-Tenant Employee",
              email: maskEmailForLogs("multi.tenant@plantivo-dev.test"),
              employeeCode: "EMP-MT-A1 / EMP-MT-B1",
            },
          ],
        },
        null,
        2,
      ),
      { mode: 0o600 },
    );

    logger.info("Plantivo Phase 2 synthetic dev auth fixtures seeded cleanly.");
    return {
      ok: true,
      seededIdentities: 7,
      fixtureNoticePath,
    };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    await client.query("RESET ROLE").catch(() => undefined);
    client.release();
    await pool.end();
  }
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  seedDevelopmentAuthFixtures()
    .then((res) => {
      console.log(JSON.stringify(res, null, 2));
      process.exit(0);
    })
    .catch((err: unknown) => {
      console.error("Dev auth seed failed:", err);
      process.exit(1);
    });
}
