import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { loadDotEnvIfPresent, loadServerConfig } from "@plantivo/config/server";
import {
  generateOpaqueToken,
  maskEmailForLogs,
  recordAuditEvent,
  recordSecurityEvent,
  sha256Hex,
} from "@plantivo/database";
import { createLogger } from "@plantivo/logger";
import { authEmailSchema, normalizeEmployeeCode } from "@plantivo/validation";
import { Pool } from "pg";

import { queueAuthEmailNotification } from "../../apps/api/src/modules/auth/shared/notifications/email-queue.service.js";
import { processEmailDelivery } from "../../apps/worker/src/mailer.js";

loadDotEnvIfPresent();

export interface ProvisionTenantAdminOptions {
  tenantIdentifier: string;
  companyCode: string;
  fullName: string;
  email: string;
  employeeId: string;
  role?: "ADMIN" | "OWNER";
  connectionString?: string;
}

export async function provisionTenantAdmin(options: ProvisionTenantAdminOptions) {
  const config = loadServerConfig();
  const logger = createLogger({
    service: "plantivo-provision-tenant-admin",
    level: config.LOG_LEVEL,
    environment: config.APP_ENV,
  });

  const normalizedEmail = authEmailSchema.parse(options.email);
  const fullName = options.fullName.trim();
  const normalizedEmpCode = normalizeEmployeeCode(options.employeeId);
  const membershipType = options.role ?? "ADMIN";
  if (membershipType !== "ADMIN" && membershipType !== "OWNER") {
    throw new Error("Tenant admin provisioning role must be ADMIN or OWNER.");
  }

  const dbUrl = options.connectionString ?? config.MIGRATION_DATABASE_URL;
  const pool = new Pool({ connectionString: dbUrl, max: 1 });
  const client = await pool.connect();
  const requestId = `provision-${crypto.randomUUID()}`;

  try {
    await client.query("BEGIN");
    await client.query("SET ROLE plantivo_owner").catch(() => undefined);

    const tenantRes = await client.query<{ id: string; slug: string; display_name: string }>(
      `SELECT id, slug, display_name
       FROM platform.tenants
       WHERE (lower(slug) = lower($1) OR upper(tenant_code) = upper($1))
         AND status <> 'ARCHIVED'
       LIMIT 1`,
      [options.tenantIdentifier.trim()],
    );
    const tenant = tenantRes.rows[0];
    if (!tenant) {
      throw new Error(`Tenant '${options.tenantIdentifier}' was not found or is archived.`);
    }

    const compRes = await client.query<{ id: string; display_name: string }>(
      `SELECT id, display_name
       FROM core.companies
       WHERE tenant_id = $1 AND upper(company_code) = upper($2) AND status = 'active'
       LIMIT 1`,
      [tenant.id, options.companyCode.trim()],
    );
    const company = compRes.rows[0];
    if (!company) {
      throw new Error(
        `Company '${options.companyCode}' does not exist or is inactive under tenant '${tenant.slug}'.`,
      );
    }

    const userRes = await client.query<{ id: string }>(
      `INSERT INTO identity.users (normalized_email, display_name, status)
       VALUES ($1, $2, 'invited')
       ON CONFLICT (normalized_email)
       DO UPDATE SET display_name = EXCLUDED.display_name, updated_at = now()
       RETURNING id`,
      [normalizedEmail, fullName],
    );
    const userId = userRes.rows[0]!.id;

    const tmRes = await client.query<{ id: string }>(
      `INSERT INTO identity.tenant_memberships (tenant_id, user_id, membership_type, status)
       VALUES ($1, $2, $3, 'invited')
       ON CONFLICT (tenant_id, user_id)
       DO UPDATE SET membership_type = EXCLUDED.membership_type, updated_at = now()
       RETURNING id`,
      [tenant.id, userId, membershipType],
    );
    const tenantMembershipId = tmRes.rows[0]!.id;

    const cmRes = await client.query<{ id: string }>(
      `INSERT INTO identity.company_memberships (tenant_id, company_id, tenant_membership_id, user_id, status)
       VALUES ($1, $2, $3, $4, 'invited')
       ON CONFLICT (company_id, user_id)
       DO UPDATE SET updated_at = now()
       RETURNING id`,
      [tenant.id, company.id, tenantMembershipId, userId],
    );
    const companyMembershipId = cmRes.rows[0]!.id;

    await client.query(
      `INSERT INTO identity.employee_identifiers (tenant_id, company_id, company_membership_id, employee_code, normalized_employee_code, status)
       VALUES ($1, $2, $3, $4, $5, 'active')
       ON CONFLICT (company_membership_id)
       DO UPDATE SET employee_code = EXCLUDED.employee_code, normalized_employee_code = EXCLUDED.normalized_employee_code, updated_at = now()`,
      [tenant.id, company.id, companyMembershipId, options.employeeId.trim(), normalizedEmpCode],
    );

    // Ensure a TENANT_ADMIN role exists cleanly with core + tenant permissions
    const roleRes = await client.query<{ id: string }>(
      `INSERT INTO identity.roles (tenant_id, company_id, role_code, name, description, status)
       VALUES ($1, NULL, 'TENANT_ADMIN', 'Tenant Administrator', 'Provisioned organization administrator role', 'active')
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [tenant.id],
    );
    let roleId = roleRes.rows[0]?.id;
    if (!roleId) {
      const existingRole = await client.query<{ id: string }>(
        `SELECT id FROM identity.roles
         WHERE tenant_id = $1 AND company_id IS NULL AND role_code = 'TENANT_ADMIN'
         LIMIT 1`,
        [tenant.id],
      );
      roleId = existingRole.rows[0]!.id;
    }

    await client.query(
      `INSERT INTO identity.role_permissions (tenant_id, role_id, permission_id)
       SELECT $1, $2, p.id FROM identity.permissions p
       ON CONFLICT DO NOTHING`,
      [tenant.id, roleId],
    );

    const uraExisting = await client.query<{ id: string }>(
      `SELECT id FROM identity.user_role_assignments
       WHERE tenant_id = $1 AND tenant_membership_id = $2 AND role_id = $3 AND scope_type = 'TENANT'
       LIMIT 1`,
      [tenant.id, tenantMembershipId, roleId],
    );
    if (uraExisting.rows.length === 0) {
      await client.query(
        `INSERT INTO identity.user_role_assignments (tenant_id, tenant_membership_id, role_id, scope_type)
         VALUES ($1, $2, $3, 'TENANT')`,
        [tenant.id, tenantMembershipId, roleId],
      );
    }

    const rawInviteToken = generateOpaqueToken(32);
    const expiresAt = new Date(Date.now() + config.ACCOUNT_INVITATION_TTL_HOURS * 60 * 60 * 1000);

    await client.query(
      `INSERT INTO identity.account_invitations (
        user_id,
        authentication_realm,
        tenant_id,
        company_id,
        tenant_membership_id,
        company_membership_id,
        intended_role_summary,
        invitation_token_hash,
        expires_at
      ) VALUES ($1, 'TENANT', $2, $3, $4, $5, $6, $7, $8)`,
      [
        userId,
        tenant.id,
        company.id,
        tenantMembershipId,
        companyMembershipId,
        membershipType === "OWNER" ? "Tenant Owner" : "Tenant Administrator",
        sha256Hex(rawInviteToken),
        expiresAt.toISOString(),
      ],
    );

    const domainRes = await client.query<{ hostname: string }>(
      `SELECT hostname FROM platform.tenant_domains
       WHERE tenant_id = $1 AND verification_status = 'VERIFIED'
       ORDER BY is_primary DESC, created_at ASC LIMIT 1`,
      [tenant.id],
    );
    const targetHost = domainRes.rows[0]?.hostname;
    const baseAppUrl = targetHost
      ? `${config.AUTH_COOKIE_SECURE ? "https" : "http"}://${targetHost}:${config.WEB_PORT}`
      : config.TENANT_APP_URL.replace(/\/+$/, "");

    const activationUrl = `${baseAppUrl}/activate-account?token=${encodeURIComponent(rawInviteToken)}`;

    const emailPayload = await queueAuthEmailNotification({
      client,
      config,
      realm: "TENANT",
      tenantId: tenant.id,
      templateKey: "TENANT_INVITATION",
      toEmail: normalizedEmail,
      recipientName: fullName,
      brandName: tenant.display_name,
      actionUrl: activationUrl,
      ttlLabel: `${config.ACCOUNT_INVITATION_TTL_HOURS} hours`,
      detailLine: `${company.display_name} (${membershipType})`,
      requestId,
    });

    await recordAuditEvent(client, {
      scope: "TENANT",
      tenantId: tenant.id,
      companyId: company.id,
      actorUserId: userId,
      actorType: "SYSTEM",
      eventType: "AUTH_TENANT_ADMIN_PROVISIONED",
      entityType: "tenant_membership",
      entityId: tenantMembershipId,
      requestId,
      outcome: "success",
      safeMetadata: {
        maskedEmail: maskEmailForLogs(normalizedEmail),
        employeeCode: normalizedEmpCode,
        membershipType,
      },
    });

    await recordSecurityEvent(client, {
      userId,
      authenticationRealm: "TENANT",
      tenantId: tenant.id,
      companyId: company.id,
      eventType: "AUTH_TENANT_ADMIN_PROVISIONED",
      severity: "high",
      requestId,
      safeMetadata: { deliveryId: emailPayload.deliveryId },
    });

    await client.query("COMMIT");

    const workerUrlObj = new URL(config.WORKER_DATABASE_URL);
    if (options.connectionString) {
      workerUrlObj.pathname = new URL(options.connectionString).pathname;
    }
    const workerPool = new Pool({ connectionString: workerUrlObj.toString(), max: 1 });
    let mailboxFile: string | undefined;
    try {
      const delivered = await processEmailDelivery({
        pool: workerPool,
        config,
        logger,
        deliveryId: emailPayload.deliveryId,
        requestId,
      });
      mailboxFile = delivered.localMailboxFilePath;
    } finally {
      await workerPool.end();
    }

    return {
      ok: true,
      userId,
      tenantId: tenant.id,
      companyId: company.id,
      employeeCode: normalizedEmpCode,
      maskedEmail: maskEmailForLogs(normalizedEmail),
      deliveryId: emailPayload.deliveryId,
      ...(mailboxFile && config.NODE_ENV !== "production" ? { mailboxFile } : {}),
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

function parseArgs(argv: string[]): ProvisionTenantAdminOptions {
  const opts: Record<string, string> = {};
  for (const arg of argv) {
    if (arg.startsWith("--password") || arg === "-p") {
      throw new Error(
        "Security violation: passwords cannot be passed via CLI arguments. Use the activation link.",
      );
    }
    const eq = arg.indexOf("=");
    if (arg.startsWith("--") && eq > 2) {
      opts[arg.slice(2, eq)] = arg.slice(eq + 1);
    }
  }
  if (
    !opts["tenant"] ||
    !opts["company"] ||
    !opts["name"] ||
    !opts["email"] ||
    !opts["employee-id"]
  ) {
    throw new Error(
      'Usage: pnpm auth:provision-tenant-admin -- --tenant="demo-manufacturing" --company="SYN-CO-A1" --name="Admin Name" --email="admin@example.com" --employee-id="EMP-001" [--role="ADMIN"]',
    );
  }
  return {
    tenantIdentifier: opts["tenant"],
    companyCode: opts["company"],
    fullName: opts["name"],
    email: opts["email"],
    employeeId: opts["employee-id"],
    role: opts["role"] === "OWNER" ? "OWNER" : "ADMIN",
  };
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  const parsed = parseArgs(process.argv.slice(2));
  provisionTenantAdmin(parsed)
    .then((res) => {
      console.log(JSON.stringify(res, null, 2));
      process.exit(0);
    })
    .catch((err: unknown) => {
      console.error("Provision failed:", err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
