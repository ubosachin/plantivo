import type { AuditRecordInput } from "@plantivo/contracts";
import type { PoolClient } from "pg";

const SENSITIVE_KEY_PATTERN = /(password|secret|token|authorization|cookie|connectionString|key)/i;

export function sanitizeAuditMetadata(
  metadata: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!metadata) {
    return {};
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      sanitized[key] = "[REDACTED]";
      continue;
    }
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      sanitized[key] = sanitizeAuditMetadata(value as Record<string, unknown>);
      continue;
    }
    sanitized[key] = value;
  }
  return sanitized;
}

export async function recordAuditEvent(client: PoolClient, input: AuditRecordInput): Promise<void> {
  const safeMetadata = sanitizeAuditMetadata(input.safeMetadata);

  if (input.scope === "PLATFORM") {
    await client.query(
      `INSERT INTO audit.platform_audit_logs (
        target_tenant_id,
        actor_user_id,
        actor_type,
        event_type,
        entity_type,
        entity_id,
        request_id,
        outcome,
        safe_metadata
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
      [
        input.tenantId ?? null,
        input.actorUserId ?? null,
        input.actorType,
        input.eventType,
        input.entityType,
        input.entityId,
        input.requestId,
        input.outcome,
        JSON.stringify(safeMetadata),
      ],
    );
    return;
  }

  if (!input.tenantId) {
    throw new Error("tenantId is required when recording a TENANT audit event.");
  }

  await client.query(
    `INSERT INTO audit.tenant_audit_logs (
      tenant_id,
      company_id,
      actor_user_id,
      actor_type,
      event_type,
      entity_type,
      entity_id,
      request_id,
      outcome,
      safe_metadata
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)`,
    [
      input.tenantId,
      input.companyId ?? null,
      input.actorUserId ?? null,
      input.actorType,
      input.eventType,
      input.entityType,
      input.entityId,
      input.requestId,
      input.outcome,
      JSON.stringify(safeMetadata),
    ],
  );
}
