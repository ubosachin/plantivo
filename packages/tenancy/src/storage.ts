import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { ServerConfig } from "@plantivo/config/server";
import type {
  SignedDownloadTokenPayload,
  StorageCategory,
  StorageObjectReference,
} from "@plantivo/contracts";
import { storageUploadValidationSchema } from "@plantivo/validation";

export class StorageSecurityError extends Error {
  readonly code: "STORAGE_ACCESS_DENIED" | "INVALID_FILE_TYPE" | "FILE_TOO_LARGE";
  constructor(
    code: "STORAGE_ACCESS_DENIED" | "INVALID_FILE_TYPE" | "FILE_TOO_LARGE",
    message: string,
  ) {
    super(message);
    this.name = "StorageSecurityError";
    this.code = code;
  }
}

export function validateImageMagicBytes(
  body: Buffer,
  contentType: "image/png" | "image/jpeg" | "image/webp",
): boolean {
  if (contentType === "image/png") {
    return (
      body.byteLength >= 8 &&
      body[0] === 0x89 &&
      body[1] === 0x50 &&
      body[2] === 0x4e &&
      body[3] === 0x47 &&
      body[4] === 0x0d &&
      body[5] === 0x0a &&
      body[6] === 0x1a &&
      body[7] === 0x0a
    );
  }
  if (contentType === "image/jpeg") {
    return body.byteLength >= 3 && body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff;
  }
  if (contentType === "image/webp") {
    return (
      body.byteLength >= 12 &&
      body.subarray(0, 4).toString("ascii") === "RIFF" &&
      body.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  return false;
}

export function buildTenantObjectKey(params: {
  tenantId: string;
  companyId: string | null;
  userId?: string | null | undefined;
  category: StorageCategory;
  fileName: string;
}): string {
  const safeBase = path.basename(params.fileName).replace(/[^A-Za-z0-9._-]/g, "_");
  const objectId = `${crypto.randomUUID()}-${safeBase}`;

  if (params.category === "branding") {
    return `tenants/${params.tenantId}/branding/${objectId}`;
  }
  if (params.category === "avatars") {
    if (!params.userId) {
      throw new StorageSecurityError(
        "STORAGE_ACCESS_DENIED",
        "userId is required for profile avatar storage.",
      );
    }
    return `tenants/${params.tenantId}/avatars/${params.userId}/${objectId}`;
  }
  if (params.category === "exports") {
    return `tenants/${params.tenantId}/exports/${objectId}`;
  }
  if (!params.companyId) {
    throw new StorageSecurityError(
      "STORAGE_ACCESS_DENIED",
      `companyId is required for storage category '${params.category}'.`,
    );
  }
  return `tenants/${params.tenantId}/companies/${params.companyId}/${params.category}/${objectId}`;
}

export function assertObjectOwnership(params: {
  objectKey: string;
  tenantId: string;
  companyId: string | null;
  expectedUserId?: string | null | undefined;
}): void {
  if (params.objectKey.includes("..") || params.objectKey.startsWith("/")) {
    throw new StorageSecurityError("STORAGE_ACCESS_DENIED", "Invalid storage object key path.");
  }
  const expectedTenantPrefix = `tenants/${params.tenantId}/`;
  if (!params.objectKey.startsWith(expectedTenantPrefix)) {
    throw new StorageSecurityError(
      "STORAGE_ACCESS_DENIED",
      "Cross-tenant storage object access is denied.",
    );
  }

  const companyPrefixMatch = /^tenants\/[^/]+\/companies\/([0-9a-f-]{36})\//i.exec(
    params.objectKey,
  );
  if (companyPrefixMatch) {
    const keyCompanyId = companyPrefixMatch[1];
    if (!params.companyId || params.companyId !== keyCompanyId) {
      throw new StorageSecurityError(
        "STORAGE_ACCESS_DENIED",
        "Cross-company storage object access is denied.",
      );
    }
  }

  const avatarPrefixMatch = /^tenants\/[^/]+\/avatars\/([0-9a-f-]{36})\//i.exec(params.objectKey);
  if (avatarPrefixMatch) {
    const keyUserId = avatarPrefixMatch[1];
    if (!params.expectedUserId || params.expectedUserId !== keyUserId) {
      throw new StorageSecurityError(
        "STORAGE_ACCESS_DENIED",
        "Cross-user profile object access is denied.",
      );
    }
  }
}

export function createSignedDownloadToken(
  payload: Omit<SignedDownloadTokenPayload, "expiresAtEpochMs">,
  signingSecret: string,
  ttlSeconds: number = 300,
): string {
  const fullPayload: SignedDownloadTokenPayload = {
    ...payload,
    expiresAtEpochMs: Date.now() + ttlSeconds * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", signingSecret).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySignedDownloadToken(params: {
  token: string;
  expectedTenantId: string;
  expectedCompanyId: string | null;
  signingSecret: string;
}): SignedDownloadTokenPayload {
  const parts = params.token.split(".");
  if (parts.length !== 2) {
    throw new StorageSecurityError("STORAGE_ACCESS_DENIED", "Malformed download token.");
  }
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) {
    throw new StorageSecurityError("STORAGE_ACCESS_DENIED", "Malformed download token.");
  }

  const expectedSig = crypto
    .createHmac("sha256", params.signingSecret)
    .update(encoded)
    .digest("base64url");

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    throw new StorageSecurityError("STORAGE_ACCESS_DENIED", "Invalid download token signature.");
  }

  const payload = JSON.parse(
    Buffer.from(encoded, "base64url").toString("utf8"),
  ) as SignedDownloadTokenPayload;

  if (Date.now() > payload.expiresAtEpochMs) {
    throw new StorageSecurityError("STORAGE_ACCESS_DENIED", "Download link has expired.");
  }

  if (payload.tenantId !== params.expectedTenantId) {
    throw new StorageSecurityError(
      "STORAGE_ACCESS_DENIED",
      "Download token tenant does not match authorized tenant.",
    );
  }

  assertObjectOwnership({
    objectKey: payload.objectKey,
    tenantId: params.expectedTenantId,
    companyId: params.expectedCompanyId,
    expectedUserId: payload.userId,
  });

  return payload;
}

export interface TenantStorageAdapter {
  readonly driver: "local" | "s3";
  putObject(params: {
    tenantId: string;
    companyId: string | null;
    userId?: string | null | undefined;
    category: StorageCategory;
    fileName: string;
    contentType: string;
    body: Buffer;
  }): Promise<StorageObjectReference>;
  createAuthorizedDownloadUrl(params: {
    tenantId: string;
    companyId: string | null;
    userId?: string | null | undefined;
    objectKey: string;
    ttlSeconds?: number;
  }): Promise<string>;
  readAuthorizedObject(params: {
    token: string;
    expectedTenantId: string;
    expectedCompanyId: string | null;
    expectedUserId?: string | null | undefined;
  }): Promise<Buffer>;
  readObjectDirect(params: {
    objectKey: string;
    expectedTenantId: string;
    expectedCompanyId: string | null;
    expectedUserId?: string | null | undefined;
  }): Promise<Buffer>;
  deleteObject(params: {
    objectKey: string;
    tenantId: string;
    companyId: string | null;
    userId?: string | null | undefined;
  }): Promise<void>;
}

export class LocalTenantStorageAdapter implements TenantStorageAdapter {
  readonly driver = "local" as const;
  private readonly basePath: string;
  private readonly maxBytes: number;
  private readonly signingSecret: string;

  constructor(options: { basePath: string; maxBytes: number; signingSecret: string }) {
    this.basePath = path.resolve(options.basePath);
    this.maxBytes = options.maxBytes;
    this.signingSecret = options.signingSecret;
  }

  private resolveSafeDiskPath(objectKey: string): string {
    const resolved = path.resolve(this.basePath, objectKey);
    if (!resolved.startsWith(`${this.basePath}${path.sep}`)) {
      throw new StorageSecurityError(
        "STORAGE_ACCESS_DENIED",
        "Resolved path escapes storage root.",
      );
    }
    return resolved;
  }

  async putObject(params: {
    tenantId: string;
    companyId: string | null;
    userId?: string | null | undefined;
    category: StorageCategory;
    fileName: string;
    contentType: string;
    body: Buffer;
  }): Promise<StorageObjectReference> {
    if (params.body.byteLength > this.maxBytes) {
      throw new StorageSecurityError(
        "FILE_TOO_LARGE",
        `File size ${params.body.byteLength} exceeds max allowed ${this.maxBytes} bytes.`,
      );
    }

    const parsed = storageUploadValidationSchema.safeParse({
      tenantId: params.tenantId,
      companyId: params.companyId,
      userId: params.userId ?? null,
      category: params.category,
      fileName: params.fileName,
      contentType: params.contentType,
      sizeBytes: params.body.byteLength,
    });
    if (!parsed.success) {
      throw new StorageSecurityError(
        "INVALID_FILE_TYPE",
        parsed.error.issues[0]?.message ?? "Invalid upload metadata or MIME type.",
      );
    }

    const objectKey = buildTenantObjectKey({
      tenantId: params.tenantId,
      companyId: params.companyId,
      userId: params.userId,
      category: params.category,
      fileName: params.fileName,
    });
    assertObjectOwnership({
      objectKey,
      tenantId: params.tenantId,
      companyId: params.companyId,
      expectedUserId: params.userId,
    });

    const fullPath = this.resolveSafeDiskPath(objectKey);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, params.body, { mode: 0o600 });

    return {
      tenantId: params.tenantId,
      companyId: params.companyId,
      userId: params.userId ?? null,
      category: params.category,
      objectKey,
      contentType: params.contentType,
      sizeBytes: params.body.byteLength,
    };
  }

  async createAuthorizedDownloadUrl(params: {
    tenantId: string;
    companyId: string | null;
    userId?: string | null | undefined;
    objectKey: string;
    ttlSeconds?: number;
  }): Promise<string> {
    assertObjectOwnership({
      objectKey: params.objectKey,
      tenantId: params.tenantId,
      companyId: params.companyId,
      expectedUserId: params.userId,
    });

    const token = createSignedDownloadToken(
      {
        tenantId: params.tenantId,
        companyId: params.companyId,
        userId: params.userId ?? null,
        objectKey: params.objectKey,
      },
      this.signingSecret,
      params.ttlSeconds ?? 300,
    );
    return `/api/v1/storage/download?token=${encodeURIComponent(token)}`;
  }

  async readAuthorizedObject(params: {
    token: string;
    expectedTenantId: string;
    expectedCompanyId: string | null;
    expectedUserId?: string | null | undefined;
  }): Promise<Buffer> {
    const payload = verifySignedDownloadToken({
      token: params.token,
      expectedTenantId: params.expectedTenantId,
      expectedCompanyId: params.expectedCompanyId,
      signingSecret: this.signingSecret,
    });
    assertObjectOwnership({
      objectKey: payload.objectKey,
      tenantId: params.expectedTenantId,
      companyId: params.expectedCompanyId,
      expectedUserId: params.expectedUserId ?? payload.userId,
    });

    const fullPath = this.resolveSafeDiskPath(payload.objectKey);
    return fs.readFile(fullPath);
  }

  async readObjectDirect(params: {
    objectKey: string;
    expectedTenantId: string;
    expectedCompanyId: string | null;
    expectedUserId?: string | null | undefined;
  }): Promise<Buffer> {
    assertObjectOwnership({
      objectKey: params.objectKey,
      tenantId: params.expectedTenantId,
      companyId: params.expectedCompanyId,
      expectedUserId: params.expectedUserId,
    });
    const fullPath = this.resolveSafeDiskPath(params.objectKey);
    return fs.readFile(fullPath);
  }

  async deleteObject(params: {
    objectKey: string;
    tenantId: string;
    companyId: string | null;
    userId?: string | null | undefined;
  }): Promise<void> {
    assertObjectOwnership({
      objectKey: params.objectKey,
      tenantId: params.tenantId,
      companyId: params.companyId,
      expectedUserId: params.userId,
    });
    const fullPath = this.resolveSafeDiskPath(params.objectKey);
    await fs.rm(fullPath, { force: true });
  }
}

export class S3TenantStorageAdapter implements TenantStorageAdapter {
  readonly driver = "s3" as const;
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly maxBytes: number;

  constructor(options: {
    region: string;
    bucket: string;
    maxBytes: number;
    accessKeyId?: string | undefined;
    secretAccessKey?: string | undefined;
  }) {
    this.bucket = options.bucket;
    this.maxBytes = options.maxBytes;
    this.client = new S3Client({
      region: options.region,
      ...(options.accessKeyId && options.secretAccessKey
        ? {
            credentials: {
              accessKeyId: options.accessKeyId,
              secretAccessKey: options.secretAccessKey,
            },
          }
        : {}),
    });
  }

  async putObject(params: {
    tenantId: string;
    companyId: string | null;
    userId?: string | null | undefined;
    category: StorageCategory;
    fileName: string;
    contentType: string;
    body: Buffer;
  }): Promise<StorageObjectReference> {
    if (params.body.byteLength > this.maxBytes) {
      throw new StorageSecurityError(
        "FILE_TOO_LARGE",
        `File size ${params.body.byteLength} exceeds max allowed ${this.maxBytes} bytes.`,
      );
    }

    const parsed = storageUploadValidationSchema.safeParse({
      tenantId: params.tenantId,
      companyId: params.companyId,
      userId: params.userId ?? null,
      category: params.category,
      fileName: params.fileName,
      contentType: params.contentType,
      sizeBytes: params.body.byteLength,
    });
    if (!parsed.success) {
      throw new StorageSecurityError(
        "INVALID_FILE_TYPE",
        parsed.error.issues[0]?.message ?? "Invalid upload metadata or MIME type.",
      );
    }

    const objectKey = buildTenantObjectKey({
      tenantId: params.tenantId,
      companyId: params.companyId,
      userId: params.userId,
      category: params.category,
      fileName: params.fileName,
    });
    assertObjectOwnership({
      objectKey,
      tenantId: params.tenantId,
      companyId: params.companyId,
      expectedUserId: params.userId,
    });

    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: objectKey,
        Body: params.body,
        ContentType: params.contentType,
      }),
    );

    return {
      tenantId: params.tenantId,
      companyId: params.companyId,
      userId: params.userId ?? null,
      category: params.category,
      objectKey,
      contentType: params.contentType,
      sizeBytes: params.body.byteLength,
    };
  }

  async createAuthorizedDownloadUrl(params: {
    tenantId: string;
    companyId: string | null;
    userId?: string | null | undefined;
    objectKey: string;
    ttlSeconds?: number;
  }): Promise<string> {
    assertObjectOwnership({
      objectKey: params.objectKey,
      tenantId: params.tenantId,
      companyId: params.companyId,
      expectedUserId: params.userId,
    });

    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: params.objectKey,
      }),
      { expiresIn: params.ttlSeconds ?? 300 },
    );
  }

  async readAuthorizedObject(): Promise<Buffer> {
    throw new StorageSecurityError(
      "STORAGE_ACCESS_DENIED",
      "Direct S3 proxy read is disabled; use authorized presigned download URL.",
    );
  }

  async readObjectDirect(params: {
    objectKey: string;
    expectedTenantId: string;
    expectedCompanyId: string | null;
    expectedUserId?: string | null | undefined;
  }): Promise<Buffer> {
    assertObjectOwnership({
      objectKey: params.objectKey,
      tenantId: params.expectedTenantId,
      companyId: params.expectedCompanyId,
      expectedUserId: params.expectedUserId,
    });
    const out = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: params.objectKey,
      }),
    );
    if (!out.Body) {
      throw new StorageSecurityError("STORAGE_ACCESS_DENIED", "Storage object payload missing.");
    }
    const bytes = await out.Body.transformToByteArray();
    return Buffer.from(bytes);
  }

  async deleteObject(params: {
    objectKey: string;
    tenantId: string;
    companyId: string | null;
    userId?: string | null | undefined;
  }): Promise<void> {
    assertObjectOwnership({
      objectKey: params.objectKey,
      tenantId: params.tenantId,
      companyId: params.companyId,
      expectedUserId: params.userId,
    });
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: params.objectKey,
      }),
    );
  }
}

export function createStorageAdapter(config: ServerConfig): TenantStorageAdapter {
  if (config.STORAGE_DRIVER === "s3") {
    if (!config.AWS_S3_BUCKET) {
      throw new Error("AWS_S3_BUCKET must be configured when STORAGE_DRIVER=s3.");
    }
    return new S3TenantStorageAdapter({
      region: config.AWS_REGION,
      bucket: config.AWS_S3_BUCKET,
      maxBytes: config.STORAGE_MAX_FILE_SIZE_BYTES,
      accessKeyId: config.AWS_ACCESS_KEY_ID,
      secretAccessKey: config.AWS_SECRET_ACCESS_KEY,
    });
  }

  return new LocalTenantStorageAdapter({
    basePath: config.LOCAL_STORAGE_PATH,
    maxBytes: config.STORAGE_MAX_FILE_SIZE_BYTES,
    signingSecret: config.STORAGE_SIGNING_SECRET,
  });
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function buildPlatformExportObjectKey(exportId: string, format: "csv" | "xlsx"): string {
  if (!UUID_REGEX.test(exportId)) {
    throw new StorageSecurityError("STORAGE_ACCESS_DENIED", "Invalid platform export identifier.");
  }
  return `platform/exports/${exportId}.${format}`;
}

export async function savePlatformExportFile(
  config: ServerConfig,
  params: { exportId: string; format: "csv" | "xlsx"; contentType: string; body: Buffer },
): Promise<string> {
  if (params.body.byteLength > config.STORAGE_MAX_FILE_SIZE_BYTES) {
    throw new StorageSecurityError(
      "FILE_TOO_LARGE",
      `Platform export size ${params.body.byteLength} exceeds configured storage limit.`,
    );
  }
  const objectKey = buildPlatformExportObjectKey(params.exportId, params.format);

  if (config.STORAGE_DRIVER === "s3") {
    if (!config.AWS_S3_BUCKET) {
      throw new Error("AWS_S3_BUCKET must be configured when STORAGE_DRIVER=s3.");
    }
    const client = new S3Client({
      region: config.AWS_REGION,
      ...(config.AWS_ACCESS_KEY_ID && config.AWS_SECRET_ACCESS_KEY
        ? {
            credentials: {
              accessKeyId: config.AWS_ACCESS_KEY_ID,
              secretAccessKey: config.AWS_SECRET_ACCESS_KEY,
            },
          }
        : {}),
    });
    await client.send(
      new PutObjectCommand({
        Bucket: config.AWS_S3_BUCKET,
        Key: objectKey,
        Body: params.body,
        ContentType: params.contentType,
      }),
    );
    return objectKey;
  }

  const basePath = path.resolve(config.LOCAL_STORAGE_PATH);
  const fullPath = path.resolve(basePath, objectKey);
  if (!fullPath.startsWith(`${basePath}${path.sep}`)) {
    throw new StorageSecurityError("STORAGE_ACCESS_DENIED", "Export path escapes storage root.");
  }
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, params.body, { mode: 0o600 });
  return objectKey;
}

export async function readPlatformExportFile(
  config: ServerConfig,
  objectKey: string,
): Promise<Buffer> {
  if (!/^platform\/exports\/[0-9a-f-]{36}\.(csv|xlsx)$/i.test(objectKey)) {
    throw new StorageSecurityError("STORAGE_ACCESS_DENIED", "Invalid platform export object key.");
  }

  if (config.STORAGE_DRIVER === "s3") {
    if (!config.AWS_S3_BUCKET) {
      throw new Error("AWS_S3_BUCKET must be configured when STORAGE_DRIVER=s3.");
    }
    const client = new S3Client({
      region: config.AWS_REGION,
      ...(config.AWS_ACCESS_KEY_ID && config.AWS_SECRET_ACCESS_KEY
        ? {
            credentials: {
              accessKeyId: config.AWS_ACCESS_KEY_ID,
              secretAccessKey: config.AWS_SECRET_ACCESS_KEY,
            },
          }
        : {}),
    });
    const out = await client.send(
      new GetObjectCommand({ Bucket: config.AWS_S3_BUCKET, Key: objectKey }),
    );
    if (!out.Body) {
      throw new StorageSecurityError("STORAGE_ACCESS_DENIED", "Platform export payload missing.");
    }
    const bytes = await out.Body.transformToByteArray();
    return Buffer.from(bytes);
  }

  const basePath = path.resolve(config.LOCAL_STORAGE_PATH);
  const fullPath = path.resolve(basePath, objectKey);
  if (!fullPath.startsWith(`${basePath}${path.sep}`)) {
    throw new StorageSecurityError("STORAGE_ACCESS_DENIED", "Export path escapes storage root.");
  }
  return fs.readFile(fullPath);
}
