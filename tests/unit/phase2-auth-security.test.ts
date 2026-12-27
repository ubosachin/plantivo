import crypto from "node:crypto";

import { loadServerConfig } from "@plantivo/config/server";
import {
  decryptSecretEnvelope,
  encryptSecretEnvelope,
  maskEmailForLogs,
  maskNetworkIp,
  sanitizeAuditMetadata,
} from "@plantivo/database";
import {
  evaluatePasswordPolicy,
  isCommonCompromisedPassword,
  policyPasswordSchema,
} from "@plantivo/validation";
import { Secret, TOTP } from "otpauth";
import { describe, expect, it } from "vitest";

import {
  computePreLoginCsrfToken,
  computeSessionCsrfToken,
} from "../../apps/api/src/modules/auth/shared/csrf/csrf.service.js";
import {
  generateMfaEnrollmentSecret,
  verifyTotpCodeWithReplayCheck,
} from "../../apps/api/src/modules/auth/shared/mfa/mfa.service.js";
import {
  assertPasswordCompliesWithPolicy,
  hashPassword,
  needsPasswordRehash,
  verifyPassword,
} from "../../apps/api/src/modules/auth/shared/passwords/password.service.js";
import { normalizeRecoveryCode } from "../../apps/api/src/modules/auth/shared/recovery/recovery.service.js";

describe("Phase 2 Auth Security Unit Tests", () => {
  const baseConfig = loadServerConfig();

  it("hashes passwords with Argon2id >= 19 MiB and detects weak hash rehash upgrades", async () => {
    const passphrase = "SteelBay!Fabrication 2026 — δ";
    const hash = await hashPassword(passphrase, baseConfig);

    expect(hash.startsWith("$argon2id$")).toBe(true);
    expect(hash).toContain(`m=${baseConfig.PASSWORD_HASH_MEMORY_KIB}`);
    expect(await verifyPassword(hash, passphrase)).toBe(true);
    expect(await verifyPassword(hash, "SteelBay!Fabrication 2026 — X")).toBe(false);
    expect(needsPasswordRehash(hash, baseConfig)).toBe(false);

    expect(
      needsPasswordRehash(hash, {
        ...baseConfig,
        PASSWORD_HASH_MEMORY_KIB: baseConfig.PASSWORD_HASH_MEMORY_KIB + 4096,
      }),
    ).toBe(true);
  });

  it("enforces 15-char passphrase policy preserving spaces & Unicode and rejecting compromised secrets", () => {
    const spacedPassphrase = "  my plantivo passphrase — தமிழ் 99  ";
    expect(evaluatePasswordPolicy(spacedPassphrase).valid).toBe(true);
    expect(policyPasswordSchema.parse(spacedPassphrase)).toBe(spacedPassphrase);

    const shortRes = evaluatePasswordPolicy("ShortPass12!");
    expect(shortRes.valid).toBe(false);
    expect(shortRes.reasonCode).toBe("PASSWORD_POLICY_VIOLATION");

    const overMax = "A".repeat(125) + "B1cD";
    expect(evaluatePasswordPolicy(overMax).valid).toBe(false);

    expect(isCommonCompromisedPassword("plantivo@123456")).toBe(true);
    expect(evaluatePasswordPolicy("plantivo@123456").reasonCode).toBe("PASSWORD_COMPROMISED");
    expect(evaluatePasswordPolicy("zzzzzzzzzzzzzzz").reasonCode).toBe("PASSWORD_COMPROMISED");

    expect(() =>
      assertPasswordCompliesWithPolicy("employee.a1@plantivo.test", {
        email: "employee.a1@plantivo.test",
      }),
    ).toThrow();
  });

  it("encrypts MFA secrets with AES-256-GCM, supports key rotation, and binds AAD to realm+user", () => {
    const oldKey = crypto.randomBytes(32).toString("hex");
    const newKey = crypto.randomBytes(32).toString("hex");
    const plaintextSecret = new Secret({ size: 20 }).base32;

    const oldEnvelope = encryptSecretEnvelope({
      plaintext: plaintextSecret,
      primaryKey: oldKey,
      primaryVersion: "v0",
      aad: "PLATFORM:user-1",
    });

    const decryptedUnderRotatedRing = decryptSecretEnvelope({
      ciphertext: oldEnvelope.ciphertext,
      keyVersion: "v0",
      primaryKey: newKey,
      primaryVersion: "v1",
      previousKeysRaw: `v0:${oldKey}`,
      aad: "PLATFORM:user-1",
    });
    expect(decryptedUnderRotatedRing).toBe(plaintextSecret);

    expect(() =>
      decryptSecretEnvelope({
        ciphertext: oldEnvelope.ciphertext,
        keyVersion: "v0",
        primaryKey: newKey,
        primaryVersion: "v1",
        previousKeysRaw: `v0:${oldKey}`,
        aad: "TENANT:user-1",
      }),
    ).toThrow();
  });

  it("generates local TOTP QR data URIs and rejects time-step replay attacks", async () => {
    const userId = crypto.randomUUID();
    const mfaCfg = {
      ...baseConfig,
      MFA_ENCRYPTION_KEY: crypto.randomBytes(32).toString("hex"),
      MFA_ENCRYPTION_KEY_VERSION: "v1",
    };

    const enrolled = await generateMfaEnrollmentSecret({
      userId,
      normalizedEmail: "security.check@plantivo-dev.test",
      realm: "PLATFORM",
      config: mfaCfg,
    });

    expect(enrolled.setupPayload.qrCodeDataUri.startsWith("data:image/png;base64,")).toBe(true);
    expect(enrolled.setupPayload.manualKey.length).toBeGreaterThanOrEqual(16);

    const fixedMs = 1_750_000_000_000;
    const totp = new TOTP({
      issuer: mfaCfg.MFA_ISSUER,
      algorithm: "SHA1",
      digits: 6,
      period: 30,
      secret: Secret.fromBase32(enrolled.setupPayload.manualKey),
    });
    const code = totp.generate({ timestamp: fixedMs });

    const first = verifyTotpCodeWithReplayCheck({
      encryptedSecret: enrolled.encryptedSecret,
      encryptionKeyVersion: enrolled.encryptionKeyVersion,
      userId,
      realm: "PLATFORM",
      submittedCode: code,
      lastAcceptedTimeStep: null,
      config: mfaCfg,
      nowMs: fixedMs,
    });
    expect(first.valid).toBe(true);
    expect(first.replayed).toBe(false);

    const replay = verifyTotpCodeWithReplayCheck({
      encryptedSecret: enrolled.encryptedSecret,
      encryptionKeyVersion: enrolled.encryptionKeyVersion,
      userId,
      realm: "PLATFORM",
      submittedCode: code,
      lastAcceptedTimeStep: first.acceptedTimeStep,
      config: mfaCfg,
      nowMs: fixedMs,
    });
    expect(replay.valid).toBe(false);
    expect(replay.replayed).toBe(true);
  });

  it("derives realm-isolated CSRF tokens, normalizes recovery codes, and redacts sensitive metadata", () => {
    expect(normalizeRecoveryCode(" a1b2c - d3e4f ")).toBe("A1B2CD3E4F");

    const prePlatform = computePreLoginCsrfToken({
      realm: "PLATFORM",
      preNonce: "nonce-123",
      secret: "test-secret",
    });
    const preTenant = computePreLoginCsrfToken({
      realm: "TENANT",
      preNonce: "nonce-123",
      secret: "test-secret",
    });
    expect(prePlatform).not.toBe(preTenant);

    const sessA = computeSessionCsrfToken({
      realm: "TENANT",
      sessionId: "sess-1",
      csrfTokenHash: "hash-a",
      secret: "test-secret",
    });
    const sessB = computeSessionCsrfToken({
      realm: "TENANT",
      sessionId: "sess-1",
      csrfTokenHash: "hash-b",
      secret: "test-secret",
    });
    expect(sessA).not.toBe(sessB);

    expect(maskEmailForLogs("platform.owner@plantivo-dev.test")).not.toContain("platform.owner");
    expect(maskNetworkIp("203.0.113.45")).toBe("203.0.113.x");

    const redacted = sanitizeAuditMetadata({
      passwordHash: "$argon2id$secret",
      challengeToken: "secret-tok",
      recoveryCodes: ["AAAA-BBBB"],
      safeField: "ok",
    });
    expect(redacted["passwordHash"]).toBe("[REDACTED]");
    expect(redacted["challengeToken"]).toBe("[REDACTED]");
    expect(redacted["recoveryCodes"]).toBe("[REDACTED]");
    expect(redacted["safeField"]).toBe("ok");
  });
});
