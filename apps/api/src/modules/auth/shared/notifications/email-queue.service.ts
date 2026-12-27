import type { ServerConfig } from "@plantivo/config/server";
import type { AuthEmailTemplateKey, AuthenticationRealm } from "@plantivo/contracts";
import { encryptSecretEnvelope, maskEmailForLogs } from "@plantivo/database";
import type { PoolClient } from "pg";

export interface AuthEmailQueuePayload {
  deliveryId: string;
  authenticationRealm: AuthenticationRealm;
  tenantId: string | null;
  templateKey: AuthEmailTemplateKey;
  requestId: string;
}

export type EnqueueAuthEmailFn = (payload: AuthEmailQueuePayload) => Promise<void>;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildAuthEmailContent(params: {
  templateKey: AuthEmailTemplateKey;
  realm: AuthenticationRealm;
  recipientName: string;
  brandName: string;
  actionUrl?: string;
  ttlLabel?: string;
  detailLine?: string;
  primaryColor?: string;
}): { subject: string; html: string; text: string } {
  const brand = params.brandName || "Plantivo";
  const realmTitle = params.realm === "PLATFORM" ? "Plantivo Console" : brand;
  const color = params.primaryColor || (params.realm === "PLATFORM" ? "#0B1725" : "#123B36");

  const specs: Record<
    AuthEmailTemplateKey,
    { subject: string; heading: string; body: string; ctaLabel?: string }
  > = {
    PLATFORM_INVITATION: {
      subject: "Activate your Plantivo Console administrator account",
      heading: "Plantivo Console Invitation",
      body: `You have been invited to Plantivo Console (${params.detailLine ?? "Platform Administration"}). Activate your account and enroll two-factor authentication before signing in.`,
      ctaLabel: "Activate Administrator Account",
    },
    TENANT_INVITATION: {
      subject: `Activate your ${realmTitle} workspace account`,
      heading: `Invitation to ${realmTitle}`,
      body: `You have been provisioned an account in ${realmTitle} (${params.detailLine ?? "Workspace Access"}). Use the secure link below to activate your membership.`,
      ctaLabel: "Activate Workspace Account",
    },
    ACCOUNT_ACTIVATED: {
      subject: `Your ${realmTitle} account is now active`,
      heading: "Account Activated",
      body: `Your ${realmTitle} access has been activated cleanly. You can now sign in with your configured credentials.`,
    },
    PASSWORD_RESET: {
      subject: `Reset your ${realmTitle} password`,
      heading: "Password Reset Request",
      body: `A password reset was requested for your ${realmTitle} account. This single-use link expires in ${params.ttlLabel ?? "15 minutes"}.`,
      ctaLabel: "Reset Password",
    },
    PASSWORD_CHANGED: {
      subject: `Security notice: Your ${realmTitle} password was changed`,
      heading: "Password Changed",
      body: `Your ${realmTitle} password was updated and all previous sessions in this realm were signed out. If this was not you, contact your security administrator immediately.`,
    },
    NEW_DEVICE_SIGNIN: {
      subject: `New sign-in detected for ${realmTitle}`,
      heading: "New Device Sign-In",
      body: `A new session was started on ${params.detailLine ?? "an unrecognized device"}. If this was not you, visit Account Security -> Active Devices immediately.`,
    },
    MFA_ENABLED: {
      subject: `Two-factor authentication enabled on ${realmTitle}`,
      heading: "Two-Factor Authentication Enabled",
      body: `TOTP authenticator verification is now active on your ${realmTitle} account. Store your single-use recovery codes safely offline.`,
    },
    MFA_REPLACED: {
      subject: `Two-factor authenticator replaced on ${realmTitle}`,
      heading: "Authenticator App Replaced",
      body: `Your registered authenticator device for ${realmTitle} was replaced and previous recovery codes were regenerated.`,
    },
    RECOVERY_CODE_CONSUMED: {
      subject: `MFA recovery code used on ${realmTitle}`,
      heading: "Recovery Code Consumed",
      body: `One of your single-use recovery codes was used to verify your identity (${params.detailLine ?? "check remaining count"}). We recommend regenerating your recovery code set after signing in.`,
    },
    SECURITY_NOTIFICATION: {
      subject: `Security activity on ${realmTitle}`,
      heading: "Account Security Notice",
      body: params.detailLine ?? `A security change was recorded on your ${realmTitle} account.`,
    },
  };

  const spec = specs[params.templateKey];
  const safeName = escapeHtml(params.recipientName);
  const safeHeading = escapeHtml(spec.heading);
  const safeBody = escapeHtml(spec.body);
  const safeUrl = params.actionUrl ? escapeHtml(params.actionUrl) : null;

  const ctaHtml =
    safeUrl && spec.ctaLabel
      ? `<p style="margin:24px 0;"><a href="${safeUrl}" style="display:inline-block;padding:11px 20px;background-color:${escapeHtml(color)};color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;font-size:14px;">${escapeHtml(spec.ctaLabel)}</a></p><p style="font-size:12px;color:#64748b;word-break:break-all;">Direct link: ${safeUrl}</p>`
      : "";

  const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:24px;background:#f6f8fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#172b2a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
    <tr>
      <td style="padding:20px 24px;background:${escapeHtml(color)};color:#ffffff;">
        <div style="font-size:15px;font-weight:700;letter-spacing:0.06em;">${escapeHtml(realmTitle.toUpperCase())}</div>
        <div style="font-size:11px;opacity:0.85;margin-top:2px;">One Platform. Every Operation.</div>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;">
        <h1 style="margin:0 0 12px;font-size:18px;color:#172b2a;">${safeHeading}</h1>
        <p style="margin:0 0 12px;font-size:14px;line-height:1.5;">Hello ${safeName},</p>
        <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">${safeBody}</p>
        ${ctaHtml}
        <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0 16px;" />
        <p style="margin:0;font-size:11px;color:#64748b;">This is an automated security notification from Plantivo. Do not share verification or activation links with anyone.</p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textLines = [
    `${realmTitle} — ${spec.heading}`,
    "",
    `Hello ${params.recipientName},`,
    "",
    spec.body,
    ...(params.actionUrl ? ["", `Action link: ${params.actionUrl}`] : []),
    "",
    "This is an automated security notification from Plantivo.",
  ];

  return {
    subject: spec.subject,
    html,
    text: textLines.join("\n"),
  };
}

/**
 * Encrypts sensitive email content (including one-time reset/invitation links) BEFORE writing
 * to jobs.email_deliveries and emits only an opaque deliveryId to pg-boss so raw secrets are
 * never stored inside persistent pgboss.job payloads.
 */
export async function queueAuthEmailNotification(params: {
  client: PoolClient;
  config: ServerConfig;
  realm: AuthenticationRealm;
  tenantId?: string | null;
  templateKey: AuthEmailTemplateKey;
  toEmail: string;
  recipientName: string;
  brandName?: string;
  actionUrl?: string;
  ttlLabel?: string;
  detailLine?: string;
  primaryColor?: string;
  requestId: string;
}): Promise<AuthEmailQueuePayload> {
  const effectiveTenantId = params.realm === "PLATFORM" ? null : (params.tenantId ?? null);
  const content = buildAuthEmailContent({
    templateKey: params.templateKey,
    realm: params.realm,
    recipientName: params.recipientName,
    brandName: params.brandName ?? "Plantivo",
    ...(params.actionUrl !== undefined ? { actionUrl: params.actionUrl } : {}),
    ...(params.ttlLabel !== undefined ? { ttlLabel: params.ttlLabel } : {}),
    ...(params.detailLine !== undefined ? { detailLine: params.detailLine } : {}),
    ...(params.primaryColor !== undefined ? { primaryColor: params.primaryColor } : {}),
  });

  const payloadJson = JSON.stringify({
    to: params.toEmail,
    subject: content.subject,
    html: content.html,
    text: content.text,
  });

  const envelope = encryptSecretEnvelope({
    plaintext: payloadJson,
    primaryKey: params.config.MFA_ENCRYPTION_KEY,
    primaryVersion: params.config.MFA_ENCRYPTION_KEY_VERSION,
    aad: `email:${params.realm}:${effectiveTenantId ?? "platform"}`,
  });

  const insertRes = await params.client.query<{ id: string }>(
    `INSERT INTO jobs.email_deliveries (
      tenant_id,
      authentication_realm,
      template_key,
      recipient_hint,
      encrypted_payload,
      encryption_key_version,
      status,
      request_id
    ) VALUES ($1, $2, $3, $4, $5, $6, 'queued', $7)
    RETURNING id`,
    [
      effectiveTenantId,
      params.realm,
      params.templateKey,
      maskEmailForLogs(params.toEmail),
      envelope.ciphertext,
      envelope.keyVersion,
      params.requestId,
    ],
  );

  const deliveryId = insertRes.rows[0]!.id;

  return {
    deliveryId,
    authenticationRealm: params.realm,
    tenantId: effectiveTenantId,
    templateKey: params.templateKey,
    requestId: params.requestId,
  };
}

export async function dispatchEmailQueueItems(
  enqueueEmailJob: EnqueueAuthEmailFn | undefined,
  items: AuthEmailQueuePayload[],
): Promise<void> {
  if (!enqueueEmailJob || items.length === 0) return;
  for (const item of items) {
    await enqueueEmailJob(item).catch(() => undefined);
  }
}

export function buildTrustedAppUrl(params: {
  realm: AuthenticationRealm;
  config: ServerConfig;
  pathWithQuery: string;
  verifiedTenantHost?: string | null;
}): string {
  const baseUrl =
    params.realm === "PLATFORM"
      ? params.config.PLATFORM_ADMIN_URL
      : params.verifiedTenantHost
        ? `${params.config.AUTH_COOKIE_SECURE ? "https" : "http"}://${params.verifiedTenantHost}`
        : params.config.TENANT_APP_URL;

  const normalizedBase = baseUrl.replace(/\/+$/, "");
  const normalizedPath = params.pathWithQuery.startsWith("/")
    ? params.pathWithQuery
    : `/${params.pathWithQuery}`;
  return `${normalizedBase}${normalizedPath}`;
}
