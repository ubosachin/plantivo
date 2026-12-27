import type { ServerConfig } from "@plantivo/config/server";
import { evaluatePasswordPolicy } from "@plantivo/validation";
import argon2 from "argon2";

import { AppError } from "../../../../common/errors.js";

export async function hashPassword(
  plaintext: string,
  config: Pick<
    ServerConfig,
    "PASSWORD_HASH_MEMORY_KIB" | "PASSWORD_HASH_ITERATIONS" | "PASSWORD_HASH_PARALLELISM"
  >,
): Promise<string> {
  return argon2.hash(plaintext, {
    type: argon2.argon2id,
    memoryCost: config.PASSWORD_HASH_MEMORY_KIB,
    timeCost: config.PASSWORD_HASH_ITERATIONS,
    parallelism: config.PASSWORD_HASH_PARALLELISM,
  });
}

export async function verifyPassword(hash: string, plaintext: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plaintext);
  } catch {
    return false;
  }
}

export function needsPasswordRehash(
  hash: string,
  config: Pick<
    ServerConfig,
    "PASSWORD_HASH_MEMORY_KIB" | "PASSWORD_HASH_ITERATIONS" | "PASSWORD_HASH_PARALLELISM"
  >,
): boolean {
  return argon2.needsRehash(hash, {
    memoryCost: config.PASSWORD_HASH_MEMORY_KIB,
    timeCost: config.PASSWORD_HASH_ITERATIONS,
    parallelism: config.PASSWORD_HASH_PARALLELISM,
  });
}

export function assertPasswordCompliesWithPolicy(
  plaintext: string,
  hints?: { email?: string; employeeCode?: string; displayName?: string },
): void {
  const result = evaluatePasswordPolicy(plaintext, hints);
  if (!result.valid) {
    throw new AppError({
      statusCode: 400,
      code: result.reasonCode ?? "PASSWORD_POLICY_VIOLATION",
      message: result.errors[0] ?? "Password does not meet security policy requirements.",
      details: { violations: result.errors },
    });
  }
}
