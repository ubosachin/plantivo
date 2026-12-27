import type { ServerConfig } from "@plantivo/config/server";
import type { AuthenticationRealm, MfaSetupChallengePayload } from "@plantivo/contracts";
import { decryptSecretEnvelope, encryptSecretEnvelope } from "@plantivo/database";
import { Secret, TOTP } from "otpauth";
import QRCode from "qrcode";

import { AppError } from "../../../../common/errors.js";

const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;
const TOTP_WINDOW = 1; // +- 30s clock drift tolerance

export async function generateMfaEnrollmentSecret(params: {
  userId: string;
  normalizedEmail: string;
  realm: AuthenticationRealm;
  config: ServerConfig;
}): Promise<{
  encryptedSecret: string;
  encryptionKeyVersion: string;
  setupPayload: MfaSetupChallengePayload;
}> {
  const secret = new Secret({ size: 20 });
  const labelPrefix = params.realm === "PLATFORM" ? "Plantivo Console" : "Plantivo ERP";
  const issuer = params.config.MFA_ISSUER;

  const totp = new TOTP({
    issuer,
    label: `${labelPrefix}:${params.normalizedEmail}`,
    algorithm: "SHA1",
    digits: TOTP_DIGITS,
    period: TOTP_PERIOD_SECONDS,
    secret,
  });

  const otpauthUrl = totp.toString();
  const qrCodeDataUri = await QRCode.toDataURL(otpauthUrl, {
    width: 220,
    margin: 2,
    errorCorrectionLevel: "M",
  });

  const envelope = encryptSecretEnvelope({
    plaintext: secret.base32,
    primaryKey: params.config.MFA_ENCRYPTION_KEY,
    primaryVersion: params.config.MFA_ENCRYPTION_KEY_VERSION,
    aad: `${params.realm}:${params.userId}`,
  });

  return {
    encryptedSecret: envelope.ciphertext,
    encryptionKeyVersion: envelope.keyVersion,
    setupPayload: {
      issuer,
      accountLabel: `${labelPrefix}:${params.normalizedEmail}`,
      manualKey: secret.base32,
      qrCodeDataUri,
      keyVersion: envelope.keyVersion,
    },
  };
}

export function verifyTotpCodeWithReplayCheck(params: {
  encryptedSecret: string;
  encryptionKeyVersion: string;
  userId: string;
  realm: AuthenticationRealm;
  submittedCode: string;
  lastAcceptedTimeStep: number | null;
  config: ServerConfig;
  nowMs?: number;
}): { valid: boolean; acceptedTimeStep: number; replayed: boolean } {
  const nowMs = params.nowMs ?? Date.now();
  const cleanCode = params.submittedCode.replace(/[\s-]+/g, "");

  const base32Secret = decryptSecretEnvelope({
    ciphertext: params.encryptedSecret,
    keyVersion: params.encryptionKeyVersion,
    primaryKey: params.config.MFA_ENCRYPTION_KEY,
    primaryVersion: params.config.MFA_ENCRYPTION_KEY_VERSION,
    previousKeysRaw: params.config.MFA_PREVIOUS_ENCRYPTION_KEYS,
    aad: `${params.realm}:${params.userId}`,
  });

  const totp = new TOTP({
    issuer: params.config.MFA_ISSUER,
    algorithm: "SHA1",
    digits: TOTP_DIGITS,
    period: TOTP_PERIOD_SECONDS,
    secret: Secret.fromBase32(base32Secret),
  });

  const delta = totp.validate({
    token: cleanCode,
    window: TOTP_WINDOW,
    timestamp: nowMs,
  });

  if (delta === null) {
    return { valid: false, acceptedTimeStep: 0, replayed: false };
  }

  const currentStep = Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);
  const matchedStep = currentStep + delta;

  if (params.lastAcceptedTimeStep !== null && matchedStep <= params.lastAcceptedTimeStep) {
    return { valid: false, acceptedTimeStep: matchedStep, replayed: true };
  }

  return { valid: true, acceptedTimeStep: matchedStep, replayed: false };
}

export function assertTotpVerifiedResult(result: {
  valid: boolean;
  replayed: boolean;
  acceptedTimeStep: number;
}): number {
  if (result.replayed) {
    throw new AppError({
      statusCode: 401,
      code: "MFA_CODE_ALREADY_USED",
      message: "This authenticator code has already been used. Wait for the next code.",
    });
  }
  if (!result.valid) {
    throw new AppError({
      statusCode: 401,
      code: "MFA_INVALID_CODE",
      message: "The authenticator verification code is invalid or expired.",
    });
  }
  return result.acceptedTimeStep;
}
