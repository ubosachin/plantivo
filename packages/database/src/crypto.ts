import crypto from "node:crypto";

export interface EncryptedEnvelope {
  ciphertext: string;
  keyVersion: string;
}

function parseKeyMaterial(rawKey: string): Buffer {
  const trimmed = rawKey.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }
  const b64 = Buffer.from(trimmed, "base64");
  if (b64.length === 32) {
    return b64;
  }
  // Derive deterministic 32-byte AES-256 key via SHA-256 when arbitrary passphrase/hex string is supplied
  return crypto.createHash("sha256").update(trimmed, "utf8").digest();
}

function parseKeyRing(params: {
  primaryKey: string;
  primaryVersion: string;
  previousKeysRaw?: string | undefined;
}): Map<string, Buffer> {
  const ring = new Map<string, Buffer>();
  ring.set(params.primaryVersion, parseKeyMaterial(params.primaryKey));

  const prevRaw = params.previousKeysRaw?.trim();
  if (prevRaw) {
    if (prevRaw.startsWith("{")) {
      const parsed = JSON.parse(prevRaw) as Record<string, string>;
      for (const [ver, keyVal] of Object.entries(parsed)) {
        if (ver && keyVal) {
          ring.set(ver, parseKeyMaterial(keyVal));
        }
      }
    } else {
      for (const entry of prevRaw.split(",")) {
        const idx = entry.indexOf(":");
        if (idx > 0) {
          const ver = entry.slice(0, idx).trim();
          const keyVal = entry.slice(idx + 1).trim();
          if (ver && keyVal) {
            ring.set(ver, parseKeyMaterial(keyVal));
          }
        }
      }
    }
  }
  return ring;
}

export function encryptSecretEnvelope(params: {
  plaintext: string;
  primaryKey: string;
  primaryVersion: string;
  aad?: string;
}): EncryptedEnvelope {
  const key = parseKeyMaterial(params.primaryKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  if (params.aad) {
    cipher.setAAD(Buffer.from(params.aad, "utf8"));
  }
  const encrypted = Buffer.concat([cipher.update(params.plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const payload = `${iv.toString("base64url")}.${authTag.toString("base64url")}.${encrypted.toString("base64url")}`;
  return {
    ciphertext: payload,
    keyVersion: params.primaryVersion,
  };
}

export function decryptSecretEnvelope(params: {
  ciphertext: string;
  keyVersion: string;
  primaryKey: string;
  primaryVersion: string;
  previousKeysRaw?: string | undefined;
  aad?: string;
}): string {
  const ring = parseKeyRing(params);
  const key = ring.get(params.keyVersion);
  if (!key) {
    throw new Error(`Decryption key version '${params.keyVersion}' is not configured.`);
  }

  const parts = params.ciphertext.split(".");
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw new Error("Malformed encrypted envelope format.");
  }

  const iv = Buffer.from(parts[0], "base64url");
  const authTag = Buffer.from(parts[1], "base64url");
  const data = Buffer.from(parts[2], "base64url");

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  if (params.aad) {
    decipher.setAAD(Buffer.from(params.aad, "utf8"));
  }
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
  return decrypted.toString("utf8");
}

export function generateOpaqueToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString("base64url");
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

export function timingSafeHexEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function maskEmailForLogs(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

export function maskNetworkIp(ipRaw: string | null | undefined): string {
  if (!ipRaw) return "unknown";
  const normalized = ipRaw.startsWith("::ffff:") ? ipRaw.slice(7) : ipRaw;
  if (normalized.includes(".")) {
    const parts = normalized.split(".");
    if (parts.length === 4) {
      return `${parts[0]}.${parts[1]}.${parts[2]}.x`;
    }
  }
  if (normalized.includes(":")) {
    const parts = normalized.split(":");
    return `${parts.slice(0, 3).join(":")}:xxxx`;
  }
  return "masked";
}
