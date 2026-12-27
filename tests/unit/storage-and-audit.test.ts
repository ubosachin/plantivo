import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { sanitizeAuditMetadata } from "../../packages/database/src/audit.js";
import { sanitizeConnectionString } from "../../packages/logger/src/index.js";
import {
  LocalTenantStorageAdapter,
  StorageSecurityError,
  verifySignedDownloadToken,
} from "../../packages/tenancy/src/index.js";

describe("Tenant-scoped storage & security redaction", () => {
  const tenantA = "10000000-0000-4000-8000-000000000001";
  const tenantB = "10000000-0000-4000-8000-000000000002";
  const companyA1 = "20000000-0000-4000-8000-000000000001";
  const companyA2 = "20000000-0000-4000-8000-000000000002";
  const secret = "unit-test-signing-secret-0123456789";

  it("isolates local storage uploads/downloads by tenant and company without AWS credentials", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "plantivo-storage-"));
    try {
      const storage = new LocalTenantStorageAdapter({
        basePath: tmpDir,
        maxBytes: 1024 * 1024,
        signingSecret: secret,
      });

      const uploaded = await storage.putObject({
        tenantId: tenantA,
        companyId: companyA1,
        category: "documents",
        fileName: "spec-sheet.pdf",
        contentType: "application/pdf",
        body: Buffer.from("PDF-CONTENT-TEST"),
      });

      expect(
        uploaded.objectKey.startsWith(`tenants/${tenantA}/companies/${companyA1}/documents/`),
      ).toBe(true);

      const url = await storage.createAuthorizedDownloadUrl({
        tenantId: tenantA,
        companyId: companyA1,
        objectKey: uploaded.objectKey,
      });
      const token = new URL(`http://localhost${url}`).searchParams.get("token")!;

      const bytes = await storage.readAuthorizedObject({
        token,
        expectedTenantId: tenantA,
        expectedCompanyId: companyA1,
      });
      expect(bytes.toString("utf8")).toBe("PDF-CONTENT-TEST");

      await expect(
        storage.readAuthorizedObject({
          token,
          expectedTenantId: tenantB,
          expectedCompanyId: companyA1,
        }),
      ).rejects.toThrow(StorageSecurityError);

      await expect(
        storage.readAuthorizedObject({
          token,
          expectedTenantId: tenantA,
          expectedCompanyId: companyA2,
        }),
      ).rejects.toThrow(StorageSecurityError);

      expect(() =>
        verifySignedDownloadToken({
          token: `${token}tampered`,
          expectedTenantId: tenantA,
          expectedCompanyId: companyA1,
          signingSecret: secret,
        }),
      ).toThrow(StorageSecurityError);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("rejects invalid file types and oversized payloads", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "plantivo-storage-val-"));
    try {
      const storage = new LocalTenantStorageAdapter({
        basePath: tmpDir,
        maxBytes: 10,
        signingSecret: secret,
      });

      await expect(
        storage.putObject({
          tenantId: tenantA,
          companyId: companyA1,
          category: "documents",
          fileName: "large.pdf",
          contentType: "application/pdf",
          body: Buffer.from("01234567890123456789"),
        }),
      ).rejects.toThrow(StorageSecurityError);

      await expect(
        storage.putObject({
          tenantId: tenantA,
          companyId: companyA1,
          category: "documents",
          fileName: "payload.exe",
          contentType: "application/x-msdownload",
          body: Buffer.from("ok"),
        }),
      ).rejects.toThrow(StorageSecurityError);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("redacts secrets in audit metadata and DB connection strings", () => {
    expect(
      sanitizeConnectionString("postgresql://plantivo_api:supersecret@127.0.0.1:5432/plantivo"),
    ).toBe("postgresql://plantivo_api:***@127.0.0.1:5432/plantivo");

    const redacted = sanitizeAuditMetadata({
      password: "secret",
      nested: { sessionToken: "abc", okField: "safe" },
    });
    expect(redacted["password"]).toBe("[REDACTED]");
    expect((redacted["nested"] as Record<string, unknown>)["sessionToken"]).toBe("[REDACTED]");
    expect((redacted["nested"] as Record<string, unknown>)["okField"]).toBe("safe");
  });
});
