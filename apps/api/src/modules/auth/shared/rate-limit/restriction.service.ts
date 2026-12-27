import type { ServerConfig } from "@plantivo/config/server";
import type { AuthenticationRealm } from "@plantivo/contracts";
import { maskNetworkIp, sha256Hex } from "@plantivo/database";
import type { Pool } from "pg";

import { AppError } from "../../../../common/errors.js";

export type RestrictionScopeType =
  "ACCOUNT" | "MFA" | "PASSWORD_RESET" | "INVITATION" | "REAUTHENTICATION" | "NETWORK";

export function buildScopeKeyHash(params: {
  realm: AuthenticationRealm;
  scopeType: RestrictionScopeType;
  identifier: string;
  config: ServerConfig;
}): string {
  return sha256Hex(
    `${params.config.STORAGE_SIGNING_SECRET}:${params.realm}:${params.scopeType}:${params.identifier.trim().toLowerCase()}`,
  );
}

export async function assertNotAuthRestricted(params: {
  pool: Pool;
  realm: AuthenticationRealm;
  scopeType: RestrictionScopeType;
  keyHashes: string[];
}): Promise<void> {
  for (const keyHash of params.keyHashes) {
    const res = await params.pool.query<{
      failure_count: number;
      restricted_until: Date | null;
      is_restricted: boolean;
    }>(`SELECT * FROM identity.check_login_restriction($1, $2, $3)`, [
      params.realm,
      params.scopeType,
      keyHash,
    ]);
    const row = res.rows[0];
    if (row?.is_restricted) {
      throw new AppError({
        statusCode: 429,
        code: "AUTH_TEMPORARILY_RESTRICTED",
        message:
          "Authentication is temporarily restricted due to repeated failed attempts. Please wait before trying again.",
        ...(row.restricted_until
          ? { details: { retryAt: new Date(row.restricted_until).toISOString() } }
          : {}),
      });
    }
  }
}

export async function recordAuthFailureCounter(params: {
  pool: Pool;
  realm: AuthenticationRealm;
  scopeType: RestrictionScopeType;
  keyHashes: string[];
  threshold: number;
  restrictionMinutes: number;
  userId?: string | null;
  tenantId?: string | null;
}): Promise<{ maxFailureCount: number; newlyRestricted: boolean; restrictedUntil: Date | null }> {
  let maxFailureCount = 0;
  let newlyRestricted = false;
  let restrictedUntil: Date | null = null;

  for (const keyHash of params.keyHashes) {
    const res = await params.pool.query<{
      failure_count: number;
      restricted_until: Date | null;
      is_restricted: boolean;
    }>(`SELECT * FROM identity.record_login_failure($1, $2, $3, $4, $5, $6, $7)`, [
      params.realm,
      params.scopeType,
      keyHash,
      params.threshold,
      params.restrictionMinutes,
      params.userId ?? null,
      params.realm === "PLATFORM" ? null : (params.tenantId ?? null),
    ]);
    const row = res.rows[0];
    if (row) {
      maxFailureCount = Math.max(maxFailureCount, row.failure_count);
      if (row.is_restricted) {
        newlyRestricted = true;
        if (row.restricted_until) {
          restrictedUntil = new Date(row.restricted_until);
        }
      }
    }
  }

  return { maxFailureCount, newlyRestricted, restrictedUntil };
}

export async function clearAuthFailureCounter(params: {
  pool: Pool;
  realm: AuthenticationRealm;
  scopeType: RestrictionScopeType;
  keyHashes: string[];
}): Promise<void> {
  for (const keyHash of params.keyHashes) {
    await params.pool.query(`SELECT identity.clear_login_restriction($1, $2, $3)`, [
      params.realm,
      params.scopeType,
      keyHash,
    ]);
  }
}

export async function applyProgressiveAuthDelay(failureCount: number): Promise<void> {
  if (failureCount <= 1) return;
  const delayMs = Math.min(800, (failureCount - 1) * 120);
  await new Promise((resolve) => setTimeout(resolve, delayMs));
}

export function buildNetworkScopeHash(params: {
  realm: AuthenticationRealm;
  ip: string | undefined;
  config: ServerConfig;
}): { networkReference: string; networkHash: string } {
  const networkReference = maskNetworkIp(params.ip);
  const networkHash = buildScopeKeyHash({
    realm: params.realm,
    scopeType: "NETWORK",
    identifier: networkReference,
    config: params.config,
  });
  return { networkReference, networkHash };
}
