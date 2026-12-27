import fs from "node:fs";
import path from "node:path";

import type { ServerConfig } from "@plantivo/config/server";
import type {
  AuthEmailTemplateKey,
  AuthenticationRealm,
  LocalMailboxMessage,
} from "@plantivo/contracts";
import { decryptSecretEnvelope, recordAuditEvent, withCleanTransaction } from "@plantivo/database";
import type { Logger } from "@plantivo/logger";
import nodemailer from "nodemailer";
import type { Pool } from "pg";

interface DecryptedEmailPayload {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailDeliveryResult {
  deliveryId: string;
  skippedDuplicate: boolean;
  providerMessageId: string;
  localMailboxFilePath?: string | undefined;
}

export async function processEmailDelivery(params: {
  pool: Pool;
  config: ServerConfig;
  logger: Logger;
  deliveryId: string;
  requestId?: string;
}): Promise<EmailDeliveryResult> {
  const { pool, config, logger, deliveryId } = params;

  const claimed = await pool.query<{
    id: string;
    tenant_id: string | null;
    authentication_realm: AuthenticationRealm;
    template_key: AuthEmailTemplateKey;
    recipient_hint: string;
    encrypted_payload: string | null;
    encryption_key_version: string;
    status: string;
    provider_message_id: string | null;
    request_id: string;
  }>(
    `UPDATE jobs.email_deliveries
     SET status = 'processing'
     WHERE id = $1 AND status IN ('queued', 'failed')
     RETURNING id, tenant_id, authentication_realm, template_key, recipient_hint,
               encrypted_payload, encryption_key_version, status, provider_message_id, request_id`,
    [deliveryId],
  );

  const row = claimed.rows[0];
  if (!row) {
    const existing = await pool.query<{ status: string; provider_message_id: string | null }>(
      `SELECT status, provider_message_id FROM jobs.email_deliveries WHERE id = $1 LIMIT 1`,
      [deliveryId],
    );
    if (existing.rows[0]?.status === "sent") {
      return {
        deliveryId,
        skippedDuplicate: true,
        providerMessageId: existing.rows[0].provider_message_id ?? `already-sent:${deliveryId}`,
      };
    }
    throw new Error(`Email delivery '${deliveryId}' not found or already processing.`);
  }

  if (!row.encrypted_payload) {
    throw new Error(`Email delivery '${deliveryId}' has no encrypted payload remaining.`);
  }

  try {
    const decryptedRaw = decryptSecretEnvelope({
      ciphertext: row.encrypted_payload,
      keyVersion: row.encryption_key_version,
      primaryKey: config.MFA_ENCRYPTION_KEY,
      primaryVersion: config.MFA_ENCRYPTION_KEY_VERSION,
      previousKeysRaw: config.MFA_PREVIOUS_ENCRYPTION_KEYS,
      aad: `email:${row.authentication_realm}:${row.tenant_id ?? "platform"}`,
    });
    const mail = JSON.parse(decryptedRaw) as DecryptedEmailPayload;

    let providerMessageId = `local-${deliveryId}@plantivo.local`;
    let localMailboxFilePath: string | undefined;

    // 1. Write to local dev mailbox if EMAIL_DRIVER=local
    if (config.EMAIL_DRIVER === "local") {
      const mailboxDir = path.resolve(config.LOCAL_MAILBOX_PATH);
      fs.mkdirSync(mailboxDir, { recursive: true, mode: 0o700 });
      const msg: LocalMailboxMessage = {
        id: deliveryId,
        templateKey: row.template_key,
        realm: row.authentication_realm,
        tenantId: row.tenant_id,
        to: mail.to,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        createdAt: new Date().toISOString(),
        providerMessageId,
      };
      localMailboxFilePath = path.join(mailboxDir, `${deliveryId}.json`);
      fs.writeFileSync(localMailboxFilePath, JSON.stringify(msg, null, 2), { mode: 0o600 });
    }

    // 2. Send over SMTP when EMAIL_DRIVER=smtp OR when local Mailpit SMTP_HOST is configured
    const shouldTrySmtp =
      config.EMAIL_DRIVER === "smtp" || (config.SMTP_HOST && config.SMTP_HOST.trim().length > 0);
    if (shouldTrySmtp && config.SMTP_HOST) {
      const transporter = nodemailer.createTransport({
        host: config.SMTP_HOST,
        port: config.SMTP_PORT,
        secure: config.SMTP_SECURE,
        ...(config.SMTP_USER
          ? {
              auth: {
                user: config.SMTP_USER,
                pass: config.SMTP_PASSWORD ?? "",
              },
            }
          : {}),
      });

      try {
        const info = await transporter.sendMail({
          from: `"${config.SMTP_FROM_NAME}" <${config.SMTP_FROM_ADDRESS}>`,
          to: mail.to,
          subject: mail.subject,
          html: mail.html,
          text: mail.text,
        });
        providerMessageId = info.messageId || providerMessageId;
      } catch (smtpErr) {
        if (config.EMAIL_DRIVER === "smtp") {
          throw smtpErr;
        }
        // In EMAIL_DRIVER=local mode, local file inbox remains valid if optional Mailpit daemon isn't running
        logger.debug(
          {
            deliveryId,
            errorMessage: smtpErr instanceof Error ? smtpErr.message : String(smtpErr),
          },
          "Optional local SMTP forward skipped in local mode",
        );
      }
    }

    // Scrub encrypted_payload immediately so zero raw tokens persist after delivery
    await pool.query(
      `UPDATE jobs.email_deliveries
       SET encrypted_payload = NULL,
           status = 'sent',
           provider_message_id = $2,
           error_message = NULL,
           sent_at = now()
       WHERE id = $1`,
      [deliveryId, providerMessageId],
    );

    logger.info(
      {
        deliveryId,
        templateKey: row.template_key,
        realm: row.authentication_realm,
        tenantId: row.tenant_id,
        recipientHint: row.recipient_hint,
        providerMessageId,
      },
      "Authentication email delivered and payload cleared",
    );

    return {
      deliveryId,
      skippedDuplicate: false,
      providerMessageId,
      localMailboxFilePath,
    };
  } catch (err) {
    const safeMsg = err instanceof Error ? err.message.slice(0, 240) : "Email delivery error";
    await pool
      .query(
        `UPDATE jobs.email_deliveries
         SET status = 'failed', error_message = $2
         WHERE id = $1`,
        [deliveryId, safeMsg],
      )
      .catch(() => undefined);

    await withCleanTransaction(pool, async ({ client }) => {
      await recordAuditEvent(client, {
        scope: "PLATFORM",
        tenantId: row.tenant_id,
        actorType: "WORKER",
        eventType: "AUTH_EMAIL_FAILED",
        entityType: "email_delivery",
        entityId: deliveryId,
        requestId: params.requestId ?? row.request_id,
        outcome: "failure",
        safeMetadata: {
          templateKey: row.template_key,
          realm: row.authentication_realm,
          errorMessage: safeMsg,
        },
      });
    }).catch(() => undefined);

    throw err;
  }
}
