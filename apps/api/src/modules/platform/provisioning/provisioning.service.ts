import crypto from "node:crypto";

import type { ServerConfig } from "@plantivo/config/server";
import type { ProvisionTenantResult } from "@plantivo/contracts";
import {
  generateOpaqueToken,
  recordAuditEvent,
  sha256Hex,
  withUserTransaction,
} from "@plantivo/database";
import type { provisionTenantSchema, z } from "@plantivo/validation";
import type { Pool } from "pg";

import { AppError } from "../../../common/errors.js";
import {
  buildTrustedAppUrl,
  queueAuthEmailNotification,
  type AuthEmailQueuePayload,
  type EnqueueAuthEmailFn,
} from "../../auth/shared/notifications/email-queue.service.js";
import { rethrowBoundaryAppError } from "../console/console-auth.middleware.js";
import { insertDeduplicatedPlatformNotification } from "../console/console-helpers.js";

export type ProvisionTenantInput = z.infer<typeof provisionTenantSchema>;

function fingerprintRequest(input: ProvisionTenantInput): string {
  const canonical = JSON.stringify({
    tenantCode: input.tenantCode,
    slug: input.slug,
    subdomainSlug: input.subdomainSlug,
    initialCompanyCode: input.initialCompanyCode,
    planVersionId: input.planVersionId,
    initialAdminEmail: input.initialAdminEmail,
  });
  return sha256Hex(canonical);
}

export async function provisionTenantOrganization(params: {
  platformPool: Pool;
  config: ServerConfig;
  actorUserId: string;
  input: ProvisionTenantInput;
  requestId: string;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Promise<ProvisionTenantResult> {
  const { input } = params;
  const fingerprint = fingerprintRequest(input);
  const hostname = `${input.subdomainSlug}.${params.config.PLATFORM_BASE_DOMAIN}`;
  const startsAt = input.startsAt ? new Date(input.startsAt) : new Date();
  const periodEnd = new Date(input.periodEnd);
  const trialEndsAt = input.trialEndsAt
    ? new Date(input.trialEndsAt)
    : input.subscriptionStatus === "TRIALING"
      ? new Date(startsAt.getTime() + 14 * 24 * 60 * 60 * 1000)
      : null;

  if (periodEnd <= startsAt) {
    throw new AppError({
      statusCode: 400,
      code: "VALIDATION_ERROR",
      message: "Subscription period end must be after start date.",
    });
  }

  let queuedEmail: AuthEmailQueuePayload | null = null;
  let txResult: {
    result: Omit<ProvisionTenantResult, "emailStatus">;
    emailQueued: boolean;
  };

  try {
    txResult = await withUserTransaction(
      params.platformPool,
      params.actorUserId,
      async ({ client }) => {
        // Idempotent replay check & serialization lock
        const existingOpRes = await client.query<{
          id: string;
          request_fingerprint: string;
          status: string;
          response_summary: Omit<ProvisionTenantResult, "emailStatus"> | null;
        }>(
          `SELECT id, request_fingerprint, status, response_summary
           FROM platform.provisioning_operations
           WHERE idempotency_reference = $1
           FOR UPDATE`,
          [input.idempotencyKey],
        );

        const existingOp = existingOpRes.rows[0];
        if (existingOp) {
          if (existingOp.request_fingerprint !== fingerprint) {
            throw new AppError({
              statusCode: 409,
              code: "CONFLICT",
              message:
                "Idempotency key was already used with different organization provisioning details.",
            });
          }
          if (existingOp.status === "COMPLETED" && existingOp.response_summary) {
            return {
              result: {
                ...existingOp.response_summary,
                idempotentReplay: true,
              },
              emailQueued: false,
            };
          }
        } else {
          await client.query(
            `INSERT INTO platform.provisioning_operations (
              idempotency_reference, request_fingerprint, status, initiated_by
            ) VALUES ($1, $2, 'PENDING', $3)`,
            [input.idempotencyKey, fingerprint, params.actorUserId],
          );
        }

        const rawInviteToken = generateOpaqueToken(32);
        const inviteExpiresAt = new Date(
          Date.now() + params.config.ACCOUNT_INVITATION_TTL_HOURS * 60 * 60 * 1000,
        );

        const provRes = await client.query<{
          tenant_id: string;
          company_id: string;
          subscription_id: string;
          domain_id: string;
          admin_user_id: string;
          invitation_id: string | null;
          tenant_membership_id: string;
        }>(
          `SELECT * FROM platform.provision_tenant_workspace(
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
            $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30
          )`,
          [
            params.actorUserId,
            params.requestId,
            input.tenantCode,
            input.slug,
            input.displayName,
            input.legalName ?? null,
            input.industry,
            input.country ?? null,
            input.defaultTimezone,
            input.defaultCurrency,
            input.defaultLanguage,
            input.primaryContactEmail,
            input.primaryContactPhone ?? null,
            input.organizationStatus,
            hostname,
            input.initialCompanyCode,
            input.initialCompanyName,
            input.planVersionId,
            input.subscriptionStatus,
            input.billingCycle,
            startsAt.toISOString(),
            trialEndsAt ? trialEndsAt.toISOString() : null,
            periodEnd.toISOString(),
            input.initialAdminName,
            input.initialAdminEmail,
            input.initialAdminEmployeeCode,
            input.initialAdminRole,
            input.sendInvitation,
            sha256Hex(rawInviteToken),
            inviteExpiresAt.toISOString(),
          ],
        );

        const pRow = provRes.rows[0]!;
        if (input.sendInvitation) {
          const verifiedHostForLink =
            params.config.PLATFORM_BASE_DOMAIN === "localhost"
              ? `${hostname}:${params.config.WEB_PORT}`
              : hostname;
          const activationUrl = buildTrustedAppUrl({
            realm: "TENANT",
            config: params.config,
            verifiedTenantHost: verifiedHostForLink,
            pathWithQuery: `/activate-account?token=${encodeURIComponent(rawInviteToken)}`,
          });

          queuedEmail = await queueAuthEmailNotification({
            client,
            config: params.config,
            realm: "TENANT",
            tenantId: pRow.tenant_id,
            templateKey: "TENANT_INVITATION",
            toEmail: input.initialAdminEmail,
            recipientName: input.initialAdminName,
            brandName: input.displayName,
            actionUrl: activationUrl,
            ttlLabel: `${params.config.ACCOUNT_INVITATION_TTL_HOURS} hours`,
            detailLine: `${input.initialCompanyName} (${input.initialAdminRole})`,
            requestId: params.requestId,
          });
        }

        const summary: Omit<ProvisionTenantResult, "emailStatus"> = {
          tenantId: pRow.tenant_id,
          tenantCode: input.tenantCode,
          slug: input.slug,
          displayName: input.displayName,
          companyId: pRow.company_id,
          companyCode: input.initialCompanyCode,
          subscriptionId: pRow.subscription_id,
          domainHostname: hostname,
          initialAdminUserId: pRow.admin_user_id,
          invitationId: pRow.invitation_id,
          idempotentReplay: false,
        };

        await client.query(
          `UPDATE platform.provisioning_operations
           SET tenant_id = $2,
               status = 'COMPLETED',
               response_summary = $3::jsonb,
               completed_at = now()
           WHERE idempotency_reference = $1`,
          [input.idempotencyKey, pRow.tenant_id, JSON.stringify(summary)],
        );

        await recordAuditEvent(client, {
          scope: "PLATFORM",
          tenantId: pRow.tenant_id,
          actorUserId: params.actorUserId,
          actorType: "PLATFORM_ADMIN",
          eventType: "TENANT_CREATED",
          entityType: "tenant",
          entityId: pRow.tenant_id,
          requestId: params.requestId,
          outcome: "success",
          safeMetadata: {
            tenantCode: input.tenantCode,
            slug: input.slug,
            companyCode: input.initialCompanyCode,
            planVersionId: input.planVersionId,
            domainHostname: hostname,
          },
        });

        if (input.sendInvitation && pRow.invitation_id) {
          await recordAuditEvent(client, {
            scope: "PLATFORM",
            tenantId: pRow.tenant_id,
            actorUserId: params.actorUserId,
            actorType: "PLATFORM_ADMIN",
            eventType: "TENANT_ADMIN_INVITED",
            entityType: "invitation",
            entityId: pRow.invitation_id,
            requestId: params.requestId,
            outcome: "success",
            safeMetadata: {
              role: input.initialAdminRole,
              companyId: pRow.company_id,
            },
          });
        }

        await insertDeduplicatedPlatformNotification(client, {
          category: "ORGANIZATION_CREATED",
          severity: "info",
          title: `New Organization Created: ${input.displayName}`,
          message: `${input.tenantCode} (${hostname}) provisioned cleanly with initial company ${input.initialCompanyCode}.`,
          relatedTenantId: pRow.tenant_id,
          relatedResource: `/organizations/${pRow.tenant_id}`,
          targetRoles: ["PLATFORM_OWNER", "PLATFORM_ADMIN", "PLATFORM_BILLING", "PLATFORM_AUDITOR"],
          deduplicationKey: `org-created-${pRow.tenant_id}`,
        });

        return { result: summary, emailQueued: Boolean(queuedEmail) };
      },
    );
  } catch (err) {
    rethrowBoundaryAppError(err);
  }

  // Commit succeeded — process notification delivery after commit cleanly.
  // If email dispatch fails, retain organization + pending invitation with safe retry action.
  let emailStatus: ProvisionTenantResult["emailStatus"] = input.sendInvitation
    ? "queued"
    : "skipped";

  if (queuedEmail && params.enqueueEmailJob) {
    try {
      await params.enqueueEmailJob(queuedEmail);
      emailStatus = "sent";
    } catch {
      emailStatus = "failed";
      await withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
        await insertDeduplicatedPlatformNotification(client, {
          category: "ADMIN_INVITATION_FAILED",
          severity: "warning",
          title: `Invitation Delivery Pending: ${input.displayName}`,
          message: `Organization ${input.tenantCode} was created, but administrator activation email delivery failed and can be retried.`,
          relatedTenantId: txResult.result.tenantId,
          relatedResource: `/client-administrators`,
          targetRoles: ["PLATFORM_OWNER", "PLATFORM_ADMIN", "PLATFORM_SUPPORT"],
          deduplicationKey: `invite-failed-${crypto.randomUUID()}`,
        });
      }).catch(() => undefined);
    }
  }

  return {
    ...txResult.result,
    emailStatus,
  };
}
