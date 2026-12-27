import crypto from "node:crypto";

import type { AuthenticationRealm } from "@plantivo/contracts";
import { sha256Hex } from "@plantivo/database";
import type { PoolClient } from "pg";

const RECOVERY_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateSingleRecoveryCode(): string {
  const bytes = crypto.randomBytes(10);
  let chars = "";
  for (let i = 0; i < 10; i += 1) {
    const idx = bytes[i]! % RECOVERY_CODE_ALPHABET.length;
    chars += RECOVERY_CODE_ALPHABET[idx];
  }
  return `${chars.slice(0, 5)}-${chars.slice(5, 10)}`;
}

export function normalizeRecoveryCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

export async function generateAndStoreRecoveryCodes(
  client: PoolClient,
  params: {
    userId: string;
    realm: AuthenticationRealm;
    count?: number;
  },
): Promise<string[]> {
  const count = params.count ?? 10;

  // Invalidate any previous unused recovery code set for this user + realm
  await client.query(
    `DELETE FROM identity.mfa_recovery_codes
     WHERE user_id = $1 AND authentication_realm = $2`,
    [params.userId, params.realm],
  );

  const plaintextCodes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const formatted = generateSingleRecoveryCode();
    plaintextCodes.push(formatted);
    const normalizedHash = sha256Hex(normalizeRecoveryCode(formatted));
    await client.query(
      `INSERT INTO identity.mfa_recovery_codes (user_id, authentication_realm, code_hash)
       VALUES ($1, $2, $3)`,
      [params.userId, params.realm, normalizedHash],
    );
  }

  return plaintextCodes;
}

export async function consumeRecoveryCodeAtomic(
  client: PoolClient,
  params: {
    userId: string;
    realm: AuthenticationRealm;
    submittedCode: string;
  },
): Promise<{ consumed: boolean; remainingCount: number }> {
  const codeHash = sha256Hex(normalizeRecoveryCode(params.submittedCode));

  const res = await client.query<{ id: string }>(
    `UPDATE identity.mfa_recovery_codes
     SET consumed_at = now()
     WHERE user_id = $1
       AND authentication_realm = $2
       AND code_hash = $3
       AND consumed_at IS NULL
     RETURNING id`,
    [params.userId, params.realm, codeHash],
  );

  const remainingRes = await client.query<{ count: string }>(
    `SELECT count(*)::text AS count
     FROM identity.mfa_recovery_codes
     WHERE user_id = $1 AND authentication_realm = $2 AND consumed_at IS NULL`,
    [params.userId, params.realm],
  );

  return {
    consumed: res.rows.length === 1,
    remainingCount: Number(remainingRes.rows[0]?.count ?? "0"),
  };
}

export async function getRemainingRecoveryCodeCount(
  client: PoolClient,
  userId: string,
  realm: AuthenticationRealm,
): Promise<number> {
  const res = await client.query<{ count: string }>(
    `SELECT count(*)::text AS count
     FROM identity.mfa_recovery_codes
     WHERE user_id = $1 AND authentication_realm = $2 AND consumed_at IS NULL`,
    [userId, realm],
  );
  return Number(res.rows[0]?.count ?? "0");
}
