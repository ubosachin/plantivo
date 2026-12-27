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
import { authEmailSchema } from "@plantivo/validation";
import { Pool } from "pg";

import { queueAuthEmailNotification } from "../../apps/api/src/modules/auth/shared/notifications/email-queue.service.js";
import { processEmailDelivery } from "../../apps/worker/src/mailer.js";

loadDotEnvIfPresent();

export interface BootstrapPlatformOwnerOptions {
  fullName: string;
  email: string;
  connectionString?: string;
}

export async function bootstrapPlatformOwner(options: BootstrapPlatformOwnerOptions) {
  const config = loadServerConfig();
  const logger = createLogger({
    service: "plantivo-auth-bootstrap",
    level: config.LOG_LEVEL,
    environment: config.APP_ENV,
  });

  const normalizedEmail = authEmailSchema.parse(options.email);
  const fullName = options.fullName.trim();
  if (fullName.length < 2 || fullName.length > 120) {
    throw new Error("Full name must be between 2 and 120 characters.");
  }

  const dbUrl = options.connectionString ?? config.MIGRATION_DATABASE_URL;
  const pool = new Pool({ connectionString: dbUrl, max: 1 });
  const client = await pool.connect();

  let deliveryId = "";
  let userId = "";
  let membershipId = "";
  const requestId = `bootstrap-${crypto.randomUUID()}`;

  try {
    await client.query("BEGIN");
    await client.query("SET ROLE plantivo_owner").catch(() => undefined);

    const existingOwner = await client.query<{ id: string }>(
      `SELECT id FROM platform.platform_memberships
       WHERE platform_role = 'PLATFORM_OWNER'
       LIMIT 1`,
    );
    if (existingOwner.rows.length > 0) {
      throw new Error(
        "An initial Plantivo Platform Owner already exists. Duplicate bootstrap is refused.",
      );
    }

    const userRes = await client.query<{ id: string; status: string }>(
      `INSERT INTO identity.users (normalized_email, display_name, status)
       VALUES ($1, $2, 'invited')
       ON CONFLICT (normalized_email)
       DO UPDATE SET display_name = EXCLUDED.display_name, updated_at = now()
       RETURNING id, status`,
      [normalizedEmail, fullName],
    );
    userId = userRes.rows[0]!.id;

    const pmRes = await client.query<{ id: string }>(
      `INSERT INTO platform.platform_memberships (user_id, platform_role, status)
       VALUES ($1, 'PLATFORM_OWNER', 'invited')
       RETURNING id`,
      [userId],
    );
    membershipId = pmRes.rows[0]!.id;

    const rawInviteToken = generateOpaqueToken(32);
    const inviteTokenHash = sha256Hex(rawInviteToken);
    const expiresAt = new Date(Date.now() + config.ACCOUNT_INVITATION_TTL_HOURS * 60 * 60 * 1000);

    await client.query(
      `INSERT INTO identity.account_invitations (
        user_id,
        authentication_realm,
        platform_membership_id,
        intended_role_summary,
        invitation_token_hash,
        expires_at
      ) VALUES ($1, 'PLATFORM', $2, 'Platform Owner', $3, $4)`,
      [userId, membershipId, inviteTokenHash, expiresAt.toISOString()],
    );

    const activationUrl = `${config.PLATFORM_ADMIN_URL.replace(/\/+$/, "")}/activate-account?token=${encodeURIComponent(rawInviteToken)}`;

    const emailPayload = await queueAuthEmailNotification({
      client,
      config,
      realm: "PLATFORM",
      templateKey: "PLATFORM_INVITATION",
      toEmail: normalizedEmail,
      recipientName: fullName,
      actionUrl: activationUrl,
      ttlLabel: `${config.ACCOUNT_INVITATION_TTL_HOURS} hours`,
      detailLine: "Plantivo Platform Owner",
      requestId,
    });
    deliveryId = emailPayload.deliveryId;

    await recordAuditEvent(client, {
      scope: "PLATFORM",
      actorUserId: userId,
      actorType: "SYSTEM",
      eventType: "AUTH_PLATFORM_OWNER_BOOTSTRAPPED",
      entityType: "platform_membership",
      entityId: membershipId,
      requestId,
      outcome: "success",
      safeMetadata: {
        maskedEmail: maskEmailForLogs(normalizedEmail),
        platformRole: "PLATFORM_OWNER",
      },
    });

    await recordSecurityEvent(client, {
      userId,
      authenticationRealm: "PLATFORM",
      eventType: "AUTH_PLATFORM_OWNER_BOOTSTRAPPED",
      severity: "high",
      requestId,
      safeMetadata: { deliveryId },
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
        deliveryId,
        requestId,
      });
      mailboxFile = delivered.localMailboxFilePath;
    } finally {
      await workerPool.end();
    }

    return {
      ok: true,
      userId,
      membershipId,
      maskedEmail: maskEmailForLogs(normalizedEmail),
      deliveryId,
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

function parseArgs(argv: string[]): { name: string; email: string } {
  let name = "";
  let email = "";
  for (const arg of argv) {
    if (arg.startsWith("--password") || arg === "-p") {
      throw new Error(
        "Security violation: passwords must NEVER be passed as CLI arguments. Use activation email instead.",
      );
    }
    if (arg.startsWith("--name=")) {
      name = arg.slice("--name=".length);
    } else if (arg.startsWith("--email=")) {
      email = arg.slice("--email=".length);
    }
  }
  if (!name || !email) {
    throw new Error(
      'Usage: pnpm auth:bootstrap-platform-owner -- --name="Full Name" --email="owner@company.com"',
    );
  }
  return { name, email };
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  const { name, email } = parseArgs(process.argv.slice(2));
  bootstrapPlatformOwner({ fullName: name, email })
    .then((res) => {
      console.log(JSON.stringify(res, null, 2));
      process.exit(0);
    })
    .catch((err: unknown) => {
      console.error("Bootstrap failed:", err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
