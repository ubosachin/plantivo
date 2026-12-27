import type { ServerConfig } from "@plantivo/config/server";
import type { AuthenticationRealm, ChallengeType } from "@plantivo/contracts";
import { generateOpaqueToken, sha256Hex } from "@plantivo/database";
import type { Pool, PoolClient } from "pg";

import { AppError } from "../../../../common/errors.js";

export interface ChallengeRecord {
  challengeId: string;
  userId: string;
  tenantId: string | null;
  companyId: string | null;
  challengeType: ChallengeType;
  challengeMetadata: Record<string, unknown>;
  expiresAt: Date;
  consumedAt: Date | null;
  attemptCount: number;
}

export async function createChallenge(
  client: PoolClient,
  params: {
    userId: string;
    realm: AuthenticationRealm;
    tenantId?: string | null;
    companyId?: string | null;
    challengeType: ChallengeType;
    metadata?: Record<string, unknown>;
    ttlMinutes?: number;
    config: ServerConfig;
  },
): Promise<{ rawToken: string; expiresAt: Date }> {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = sha256Hex(rawToken);
  const ttlMinutes = params.ttlMinutes ?? params.config.AUTH_CHALLENGE_TTL_MINUTES;
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);
  const tenantId = params.realm === "PLATFORM" ? null : (params.tenantId ?? null);
  const companyId = params.realm === "PLATFORM" ? null : (params.companyId ?? null);

  await client.query(
    `INSERT INTO identity.authentication_challenges (
      user_id,
      authentication_realm,
      tenant_id,
      company_id,
      challenge_type,
      challenge_token_hash,
      challenge_metadata,
      expires_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
    [
      params.userId,
      params.realm,
      tenantId,
      companyId,
      params.challengeType,
      tokenHash,
      JSON.stringify(params.metadata ?? {}),
      expiresAt.toISOString(),
    ],
  );

  return { rawToken, expiresAt };
}

export async function lookupChallengeByRawToken(
  pool: Pool,
  realm: AuthenticationRealm,
  rawToken: string,
): Promise<ChallengeRecord> {
  const tokenHash = sha256Hex(rawToken);
  if (realm === "PLATFORM") {
    const res = await pool.query<{
      challenge_id: string;
      user_id: string;
      challenge_type: ChallengeType;
      challenge_metadata: Record<string, unknown>;
      expires_at: Date;
      consumed_at: Date | null;
      attempt_count: number;
    }>(`SELECT * FROM identity.platform_lookup_challenge($1)`, [tokenHash]);
    const row = res.rows[0];
    if (!row) {
      throw new AppError({
        statusCode: 400,
        code: "CHALLENGE_INVALID",
        message: "Authentication challenge is invalid or no longer active.",
      });
    }
    if (row.consumed_at) {
      throw new AppError({
        statusCode: 400,
        code: "CHALLENGE_INVALID",
        message: "This authentication challenge has already been completed.",
      });
    }
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      throw new AppError({
        statusCode: 401,
        code: "CHALLENGE_EXPIRED",
        message: "Your authentication step has expired. Please sign in again.",
      });
    }
    return {
      challengeId: row.challenge_id,
      userId: row.user_id,
      tenantId: null,
      companyId: null,
      challengeType: row.challenge_type,
      challengeMetadata: row.challenge_metadata ?? {},
      expiresAt: new Date(row.expires_at),
      consumedAt: row.consumed_at ? new Date(row.consumed_at) : null,
      attemptCount: row.attempt_count,
    };
  }

  const res = await pool.query<{
    challenge_id: string;
    user_id: string;
    tenant_id: string | null;
    company_id: string | null;
    challenge_type: ChallengeType;
    challenge_metadata: Record<string, unknown>;
    expires_at: Date;
    consumed_at: Date | null;
    attempt_count: number;
  }>(`SELECT * FROM identity.tenant_lookup_challenge($1)`, [tokenHash]);
  const row = res.rows[0];
  if (!row) {
    throw new AppError({
      statusCode: 400,
      code: "CHALLENGE_INVALID",
      message: "Authentication challenge is invalid or no longer active.",
    });
  }
  if (row.consumed_at) {
    throw new AppError({
      statusCode: 400,
      code: "CHALLENGE_INVALID",
      message: "This authentication challenge has already been completed.",
    });
  }
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    throw new AppError({
      statusCode: 401,
      code: "CHALLENGE_EXPIRED",
      message: "Your authentication step has expired. Please sign in again.",
    });
  }

  return {
    challengeId: row.challenge_id,
    userId: row.user_id,
    tenantId: row.tenant_id,
    companyId: row.company_id,
    challengeType: row.challenge_type,
    challengeMetadata: row.challenge_metadata ?? {},
    expiresAt: new Date(row.expires_at),
    consumedAt: row.consumed_at ? new Date(row.consumed_at) : null,
    attemptCount: row.attempt_count,
  };
}

export async function consumeChallengeAtomic(
  poolOrClient: Pool | PoolClient,
  realm: AuthenticationRealm,
  rawToken: string,
  expectedType: ChallengeType,
): Promise<{
  challengeId: string;
  userId: string;
  tenantId: string | null;
  companyId: string | null;
  challengeMetadata: Record<string, unknown>;
} | null> {
  const tokenHash = sha256Hex(rawToken);
  if (realm === "PLATFORM") {
    const res = await poolOrClient.query<{
      challenge_id: string;
      user_id: string;
      challenge_type: ChallengeType;
      challenge_metadata: Record<string, unknown>;
    }>(`SELECT * FROM identity.platform_consume_challenge($1, $2)`, [tokenHash, expectedType]);
    const row = res.rows[0];
    if (!row) return null;
    return {
      challengeId: row.challenge_id,
      userId: row.user_id,
      tenantId: null,
      companyId: null,
      challengeMetadata: row.challenge_metadata ?? {},
    };
  }

  const res = await poolOrClient.query<{
    challenge_id: string;
    user_id: string;
    tenant_id: string | null;
    company_id: string | null;
    challenge_type: ChallengeType;
    challenge_metadata: Record<string, unknown>;
  }>(`SELECT * FROM identity.tenant_consume_challenge($1, $2)`, [tokenHash, expectedType]);
  const row = res.rows[0];
  if (!row) return null;
  return {
    challengeId: row.challenge_id,
    userId: row.user_id,
    tenantId: row.tenant_id,
    companyId: row.company_id,
    challengeMetadata: row.challenge_metadata ?? {},
  };
}

export async function recordFailedChallengeAttempt(
  pool: Pool,
  realm: AuthenticationRealm,
  rawToken: string,
  maxAttempts = 5,
): Promise<void> {
  const tokenHash = sha256Hex(rawToken);
  await pool.query(`SELECT * FROM identity.increment_challenge_attempt($1, $2, $3)`, [
    realm,
    tokenHash,
    maxAttempts,
  ]);
}
