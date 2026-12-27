import type { AuthSecuritySeverity, AuthenticationRealm } from "@plantivo/contracts";
import {
  maskNetworkIp,
  recordAuditEvent,
  recordSecurityEvent,
  withTenantTransaction,
} from "@plantivo/database";
import type { Request } from "express";
import type { Pool, PoolClient } from "pg";

export interface ClientDeviceMetadata {
  deviceLabel: string;
  browserFamily: string;
  operatingSystem: string;
  networkReference: string;
}

export function extractClientDeviceMetadata(req: Request): ClientDeviceMetadata {
  const ua = (req.header("user-agent") ?? "").trim();

  let browserFamily = "Unknown Browser";
  if (/Edg\//i.test(ua)) browserFamily = "Microsoft Edge";
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browserFamily = "Chrome";
  else if (/Firefox\//i.test(ua)) browserFamily = "Firefox";
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browserFamily = "Safari";
  else if (/Playwright|HeadlessChrome/i.test(ua)) browserFamily = "Chromium";
  else if (/node|supertest|curl/i.test(ua)) browserFamily = "API Client";

  let operatingSystem = "Unknown OS";
  if (/Mac OS X|Macintosh/i.test(ua)) operatingSystem = "macOS";
  else if (/Windows NT/i.test(ua)) operatingSystem = "Windows";
  else if (/Android/i.test(ua)) operatingSystem = "Android";
  else if (/iPhone|iPad|iPod/i.test(ua)) operatingSystem = "iOS";
  else if (/Linux/i.test(ua)) operatingSystem = "Linux";

  const deviceLabel = `${browserFamily} on ${operatingSystem}`;
  const forwarded = req.header("x-forwarded-for")?.split(",")[0]?.trim();
  const networkReference = maskNetworkIp(forwarded ?? req.socket.remoteAddress);

  return { deviceLabel, browserFamily, operatingSystem, networkReference };
}

export async function recordAuthSecurityEventInTx(
  client: PoolClient,
  params: {
    realm: AuthenticationRealm;
    userId?: string | null;
    tenantId?: string | null;
    companyId?: string | null;
    eventType: Parameters<typeof recordAuditEvent>[1]["eventType"];
    severity?: AuthSecuritySeverity;
    requestId: string;
    entityType: string;
    entityId: string;
    outcome: "success" | "denied" | "failure";
    safeMetadata?: Record<string, unknown>;
  },
): Promise<void> {
  await recordSecurityEvent(client, {
    userId: params.userId ?? null,
    authenticationRealm: params.realm,
    tenantId: params.realm === "PLATFORM" ? null : (params.tenantId ?? null),
    companyId: params.realm === "PLATFORM" ? null : (params.companyId ?? null),
    eventType: params.eventType,
    severity: params.severity ?? "info",
    requestId: params.requestId,
    safeMetadata: params.safeMetadata ?? {},
  });

  if (params.realm === "PLATFORM") {
    await recordAuditEvent(client, {
      scope: "PLATFORM",
      actorUserId: params.userId ?? null,
      actorType: params.userId ? "PLATFORM_ADMIN" : "SYSTEM",
      eventType: params.eventType,
      entityType: params.entityType,
      entityId: params.entityId,
      requestId: params.requestId,
      outcome: params.outcome,
      safeMetadata: params.safeMetadata ?? {},
    });
  } else if (params.tenantId) {
    await recordAuditEvent(client, {
      scope: "TENANT",
      tenantId: params.tenantId,
      companyId: params.companyId ?? null,
      actorUserId: params.userId ?? null,
      actorType: params.userId ? "TENANT_USER" : "SYSTEM",
      eventType: params.eventType,
      entityType: params.entityType,
      entityId: params.entityId,
      requestId: params.requestId,
      outcome: params.outcome,
      safeMetadata: params.safeMetadata ?? {},
    });
  }
}

/**
 * Persists authentication attempt and security event in an isolated transaction so
 * primary transaction rollbacks never hide failed login or access-denied evidence.
 */
export async function recordAuthAttemptAndEventStandalone(
  pool: Pool,
  params: {
    realm: AuthenticationRealm;
    userId?: string | null;
    tenantId?: string | null;
    companyId?: string | null;
    identifierReference: string;
    device: ClientDeviceMetadata;
    outcome: "success" | "failure" | "restricted";
    failureCategory?: string | null;
    eventType: Parameters<typeof recordAuditEvent>[1]["eventType"];
    severity?: AuthSecuritySeverity;
    requestId: string;
    safeMetadata?: Record<string, unknown>;
  },
): Promise<void> {
  const effectiveTenantId = params.realm === "PLATFORM" ? null : (params.tenantId ?? null);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `SELECT
        set_config('app.current_tenant_id', '', true),
        set_config('app.current_company_id', '', true),
        set_config('app.current_user_id', '', true),
        set_config('app.current_plant_id', '', true),
        set_config('app.current_scope_level', '', true)`,
    );

    await client.query(
      `INSERT INTO identity.login_attempts (
        user_id,
        tenant_id,
        authentication_realm,
        identifier_reference,
        network_reference,
        browser_family,
        operating_system,
        device_label,
        outcome,
        failure_category,
        request_id
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        params.userId ?? null,
        effectiveTenantId,
        params.realm,
        params.identifierReference,
        params.device.networkReference,
        params.device.browserFamily,
        params.device.operatingSystem,
        params.device.deviceLabel,
        params.outcome,
        params.failureCategory ?? null,
        params.requestId,
      ],
    );

    await recordSecurityEvent(client, {
      userId: params.userId ?? null,
      authenticationRealm: params.realm,
      tenantId: effectiveTenantId,
      companyId: params.realm === "PLATFORM" ? null : (params.companyId ?? null),
      eventType: params.eventType,
      severity:
        params.severity ??
        (params.outcome === "restricted"
          ? "high"
          : params.outcome === "failure"
            ? "warning"
            : "info"),
      requestId: params.requestId,
      safeMetadata: {
        ...(params.safeMetadata ?? {}),
        failureCategory: params.failureCategory ?? null,
        networkReference: params.device.networkReference,
      },
    });

    if (params.realm === "PLATFORM") {
      await recordAuditEvent(client, {
        scope: "PLATFORM",
        actorUserId: params.userId ?? null,
        actorType: params.userId ? "PLATFORM_ADMIN" : "SYSTEM",
        eventType: params.eventType,
        entityType: "authentication",
        entityId: params.userId ?? params.identifierReference,
        requestId: params.requestId,
        outcome: params.outcome === "success" ? "success" : "denied",
        safeMetadata: {
          ...(params.safeMetadata ?? {}),
          failureCategory: params.failureCategory ?? null,
          networkReference: params.device.networkReference,
        },
      });
    }
    await client.query("COMMIT");
  } catch {
    await client.query("ROLLBACK").catch(() => undefined);
  } finally {
    client.release();
  }

  // Record tenant-level audit failure inside tenant transaction when tenantId is known
  if (params.realm === "TENANT" && effectiveTenantId) {
    await withTenantTransaction(
      pool,
      {
        tenantId: effectiveTenantId,
        companyId: params.companyId ?? null,
        userId: params.userId ?? null,
        scopeLevel: "TENANT",
      },
      async ({ client: txClient }) => {
        await recordAuditEvent(txClient, {
          scope: "TENANT",
          tenantId: effectiveTenantId,
          companyId: params.companyId ?? null,
          actorUserId: params.userId ?? null,
          actorType: params.userId ? "TENANT_USER" : "SYSTEM",
          eventType: params.eventType,
          entityType: "authentication",
          entityId: params.userId ?? params.identifierReference,
          requestId: params.requestId,
          outcome: params.outcome === "success" ? "success" : "denied",
          safeMetadata: {
            ...(params.safeMetadata ?? {}),
            failureCategory: params.failureCategory ?? null,
            networkReference: params.device.networkReference,
          },
        });
      },
    ).catch(() => undefined);
  }
}
