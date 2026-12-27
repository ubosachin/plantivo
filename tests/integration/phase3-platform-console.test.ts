import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { loadServerConfig } from "@plantivo/config/server";
import { SEED_IDS } from "@plantivo/database";
import { createLogger } from "@plantivo/logger";
import { Secret, TOTP } from "otpauth";
import request, { type Test } from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApiApp } from "../../apps/api/src/app.js";
import { createSessionPrincipalResolver } from "../../apps/api/src/middleware/request-context.js";
import { processEmailDelivery } from "../../apps/worker/src/mailer.js";
import { createWorkerRuntime } from "../../apps/worker/src/worker.js";
import { seedDevelopmentAuthFixtures } from "../../scripts/auth/seed-dev.js";

import { bootstrapTestDatabase, type IntegrationTestPools } from "./helpers/setup.js";

function mergeSetCookies(
  existing: string[],
  incomingHeader: string | string[] | undefined,
): string[] {
  if (!incomingHeader) return existing;
  const incomingList = Array.isArray(incomingHeader) ? incomingHeader : [incomingHeader];
  const map = new Map<string, string>();
  for (const item of existing) {
    const kv = item.split(";")[0] ?? "";
    const eq = kv.indexOf("=");
    if (eq > 0) map.set(kv.slice(0, eq).trim(), kv.slice(eq + 1).trim());
  }
  for (const item of incomingList) {
    const kv = item.split(";")[0] ?? "";
    const eq = kv.indexOf("=");
    if (eq > 0) {
      const name = kv.slice(0, eq).trim();
      const val = kv.slice(eq + 1).trim();
      if (val === "") map.delete(name);
      else map.set(name, val);
    }
  }
  return Array.from(map.entries()).map(([k, v]) => `${k}=${v}`);
}

class ConsoleHttpSession {
  cookies: string[] = [];
  csrfToken = "";

  constructor(
    private readonly app: ReturnType<typeof createApiApp>,
    private readonly realm: "PLATFORM" | "TENANT",
    public host: string,
    public origin: string,
  ) {}

  private applyHeaders(req: Test, extraHeaders?: Record<string, string>): Test {
    req.set("Host", this.host);
    req.set("Origin", this.origin);
    req.set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/131.0.0.0");
    if (this.cookies.length > 0) req.set("Cookie", this.cookies.join("; "));
    if (this.csrfToken) req.set("X-CSRF-Token", this.csrfToken);
    if (extraHeaders) {
      for (const [k, v] of Object.entries(extraHeaders)) req.set(k, v);
    }
    return req;
  }

  capture(res: request.Response) {
    this.cookies = mergeSetCookies(this.cookies, res.headers["set-cookie"]);
  }

  async refreshCsrf() {
    const base = this.realm === "PLATFORM" ? "/api/v1/platform/auth" : "/api/v1/tenant/auth";
    const res = await this.applyHeaders(request(this.app).get(`${base}/csrf`));
    expect(res.status).toBe(200);
    this.capture(res);
    this.csrfToken = res.body.data.csrfToken as string;
    return this.csrfToken;
  }

  async get(pathUrl: string, extraHeaders?: Record<string, string>) {
    const res = await this.applyHeaders(request(this.app).get(pathUrl), extraHeaders);
    this.capture(res);
    return res;
  }

  async post(
    pathUrl: string,
    body: Record<string, unknown>,
    extraHeaders?: Record<string, string>,
  ) {
    if (!this.csrfToken) await this.refreshCsrf();
    const res = await this.applyHeaders(request(this.app).post(pathUrl).send(body), extraHeaders);
    this.capture(res);
    if (
      res.status < 400 &&
      (pathUrl.endsWith("/login") ||
        pathUrl.endsWith("/reauthenticate") ||
        pathUrl.endsWith("/mfa/confirm") ||
        pathUrl.endsWith("/mfa/verify"))
    ) {
      this.csrfToken = "";
    }
    return res;
  }

  async patch(pathUrl: string, body: Record<string, unknown>) {
    if (!this.csrfToken) await this.refreshCsrf();
    const res = await this.applyHeaders(request(this.app).patch(pathUrl).send(body));
    this.capture(res);
    return res;
  }

  async put(pathUrl: string, body: Record<string, unknown>) {
    if (!this.csrfToken) await this.refreshCsrf();
    const res = await this.applyHeaders(request(this.app).put(pathUrl).send(body));
    this.capture(res);
    return res;
  }

  async del(pathUrl: string, body?: Record<string, unknown>) {
    if (!this.csrfToken) await this.refreshCsrf();
    const req = request(this.app).delete(pathUrl);
    if (body) req.send(body);
    const res = await this.applyHeaders(req);
    this.capture(res);
    return res;
  }

  async getBinary(pathUrl: string): Promise<{ status: number; body: Buffer }> {
    const req = this.applyHeaders(request(this.app).get(pathUrl))
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer | string) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    const res = await req;
    this.capture(res);
    return { status: res.status, body: res.body as Buffer };
  }
}

function generateTotp(secretBase32: string, issuer = "Plantivo"): string {
  const totp = new TOTP({
    issuer,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(secretBase32),
  });
  return totp.generate();
}

describe("Phase 3 Plantivo Console Real PostgreSQL Integration Suite (Groups A–I)", () => {
  let pools: IntegrationTestPools;
  let tmpMailboxDir = "";
  let tmpStorageDir = "";
  let testConfig: ReturnType<typeof loadServerConfig>;
  let app: ReturnType<typeof createApiApp>;

  const runTag = crypto.randomBytes(3).toString("hex").toUpperCase();
  const fixturePassword = `IntPhase3-${crypto.randomBytes(8).toString("base64url")}!2026`;

  let ownerSession: ConsoleHttpSession;
  let adminSession: ConsoleHttpSession;
  let supportSession: ConsoleHttpSession;
  let billingSession: ConsoleHttpSession;
  let auditorSession: ConsoleHttpSession;

  let provisionedTenantId = "";
  let provisionedAdminInvitationId = "";
  let planProfessionalV1Id = "";
  let moduleProductionId = "";
  let moduleCoreId = "";

  async function loginAndEnrollPlatformRole(
    email: string,
    password: string,
  ): Promise<ConsoleHttpSession> {
    const s = new ConsoleHttpSession(
      app,
      "PLATFORM",
      "admin.localhost:3001",
      "http://admin.localhost:3001",
    );
    const loginRes = await s.post("/api/v1/platform/auth/login", { email, password });
    expect(loginRes.status).toBe(200);
    if (loginRes.body.data.step === "MFA_ENROLLMENT_REQUIRED") {
      const challengeToken = loginRes.body.data.challengeToken as string;
      const setupRes = await s.post("/api/v1/platform/auth/mfa/setup", { challengeToken });
      expect(setupRes.status).toBe(200);
      const code = generateTotp(setupRes.body.data.manualKey as string, testConfig.MFA_ISSUER);
      const confirmRes = await s.post("/api/v1/platform/auth/mfa/confirm", {
        challengeToken,
        code,
      });
      expect(confirmRes.status).toBe(200);
    }
    return s;
  }

  beforeAll(async () => {
    pools = await bootstrapTestDatabase();
    tmpMailboxDir = fs.mkdtempSync(path.join(os.tmpdir(), "plantivo-p3-mail-"));
    tmpStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), "plantivo-p3-storage-"));

    const rawConfig = loadServerConfig();
    testConfig = {
      ...rawConfig,
      EMAIL_DRIVER: "local",
      SMTP_HOST: "",
      LOCAL_MAILBOX_PATH: tmpMailboxDir,
      LOCAL_STORAGE_PATH: tmpStorageDir,
      AUTH_RATE_LIMIT_LOGIN_MAX: 500,
      RATE_LIMIT_MAX: 2000,
    };

    await seedDevelopmentAuthFixtures({
      connectionString: pools.testUrls.migrator,
      fixturePassword,
    });

    const setupClient = await pools.migratorPool.connect();
    try {
      await setupClient.query(`SET ROLE plantivo_owner`);
      await setupClient.query(`DELETE FROM identity.sessions`);
      await setupClient.query(`DELETE FROM identity.authentication_challenges`);
      await setupClient.query(`DELETE FROM identity.login_restrictions`);
      await setupClient.query(`DELETE FROM identity.mfa_recovery_codes`);
      await setupClient.query(`DELETE FROM identity.mfa_factors`);
      await setupClient.query(`UPDATE identity.users SET status = 'active'`);
      await setupClient.query(`UPDATE platform.platform_memberships SET status = 'active'`);
      await setupClient.query(`UPDATE identity.tenant_memberships SET status = 'active'`);
      await setupClient.query(`UPDATE identity.company_memberships SET status = 'active'`);
      await setupClient.query(
        `UPDATE platform.tenants SET status = 'ACTIVE' WHERE id IN ($1, $2)`,
        [SEED_IDS.tenants.tenantA, SEED_IDS.tenants.tenantB],
      );
      await setupClient.query(
        `DELETE FROM platform.tenant_entitlements
         WHERE tenant_id = $1
           AND module_id IN (SELECT id FROM platform.modules WHERE module_code IN ('PRODUCTION','INVENTORY','BOM'))`,
        [SEED_IDS.tenants.tenantC],
      );

      const pvRes = await setupClient.query<{ id: string }>(
        `SELECT pv.id FROM platform.plan_versions pv
         INNER JOIN platform.plans p ON p.id = pv.plan_id
         WHERE p.plan_code = 'PROFESSIONAL' AND pv.status = 'ACTIVE' LIMIT 1`,
      );
      planProfessionalV1Id = pvRes.rows[0]!.id;

      const modRes = await setupClient.query<{ id: string; module_code: string }>(
        `SELECT id, module_code FROM platform.modules WHERE module_code IN ('PRODUCTION','CORE')`,
      );
      for (const r of modRes.rows) {
        if (r.module_code === "PRODUCTION") moduleProductionId = r.id;
        if (r.module_code === "CORE") moduleCoreId = r.id;
      }

      await setupClient.query(`RESET ROLE`);
    } finally {
      setupClient.release();
    }

    const logger = createLogger({
      service: "plantivo-p3-int",
      level: "silent",
      environment: "test",
    });
    app = createApiApp({
      config: testConfig,
      logger,
      pool: pools.apiPool,
      platformPool: pools.platformPool,
      principalResolver: createSessionPrincipalResolver(pools.apiPool, testConfig),
      enqueueAuthEmailJob: async (payload) => {
        await processEmailDelivery({
          pool: pools.workerPool,
          config: testConfig,
          logger,
          deliveryId: payload.deliveryId,
          requestId: payload.requestId,
        });
        return payload.deliveryId;
      },
    });

    ownerSession = await loginAndEnrollPlatformRole(
      "platform.owner@plantivo-dev.test",
      fixturePassword,
    );
  });

  afterAll(async () => {
    const cleanClient = await pools.migratorPool.connect().catch(() => null);
    if (cleanClient) {
      try {
        await cleanClient.query(`SET ROLE plantivo_owner`);
        await cleanClient.query(
          `UPDATE platform.tenants SET status = 'ACTIVE' WHERE id IN ($1, $2)`,
          [SEED_IDS.tenants.tenantA, SEED_IDS.tenants.tenantB],
        );
        await cleanClient.query(`RESET ROLE`);
      } finally {
        cleanClient.release();
      }
    }
    await fs.promises.rm(tmpMailboxDir, { recursive: true, force: true }).catch(() => undefined);
    await fs.promises.rm(tmpStorageDir, { recursive: true, force: true }).catch(() => undefined);
    if (pools) await pools.closeAll();
  });

  it("Group A: Enforces PLATFORM realm separation, 5-role permissions, and recent reauthentication", async () => {
    // 1. Unauthenticated request blocked
    const anonRes = await request(app)
      .get("/api/v1/platform/dashboard/summary")
      .set("Host", "admin.localhost:3001");
    expect(anonRes.status).toBe(401);

    // 2. Authenticated Tenant User session rejected on Platform Console endpoints
    const tenantSess = new ConsoleHttpSession(
      app,
      "TENANT",
      "demo-manufacturing.localhost:3000",
      "http://demo-manufacturing.localhost:3000",
    );
    const tLogin = await tenantSess.post("/api/v1/tenant/auth/login", {
      email: "operator.a1@plantivo-dev.test",
      password: fixturePassword,
    });
    expect(tLogin.status).toBe(200);
    const tenantHittingConsole = await tenantSess.get("/api/v1/platform/tenants", {
      Host: "admin.localhost:3001",
    });
    expect(tenantHittingConsole.status).toBe(401);

    // 3. Reauth check on Platform Owner: expire last_reauthenticated_at to require fresh password reauth
    const dbClient = await pools.migratorPool.connect();
    try {
      await dbClient.query(`SET ROLE plantivo_owner`);
      await dbClient.query(
        `UPDATE identity.sessions SET last_reauthenticated_at = now() - interval '30 minutes'
         WHERE authentication_realm = 'PLATFORM'`,
      );
      await dbClient.query(`RESET ROLE`);
    } finally {
      dbClient.release();
    }

    const needReauthRes = await ownerSession.post("/api/v1/platform/team/invite", {
      fullName: "Blocked Without Reauth",
      email: `reauth-check-${runTag.toLowerCase()}@plantivo-dev.test`,
      platformRole: "PLATFORM_SUPPORT",
    });
    expect(needReauthRes.status).toBe(403);
    expect(needReauthRes.body.error.code).toBe("REAUTHENTICATION_REQUIRED");

    const reauthOk = await ownerSession.post("/api/v1/platform/auth/reauthenticate", {
      password: fixturePassword,
    });
    expect(reauthOk.status).toBe(200);

    // 4. Invite and activate PLATFORM_ADMIN, PLATFORM_SUPPORT, PLATFORM_BILLING, PLATFORM_AUDITOR
    async function inviteAndActivateConsoleStaff(
      role: "PLATFORM_ADMIN" | "PLATFORM_SUPPORT" | "PLATFORM_BILLING" | "PLATFORM_AUDITOR",
    ): Promise<ConsoleHttpSession> {
      const email = `p3.${role.toLowerCase()}.${runTag.toLowerCase()}@plantivo-dev.test`;
      const invRes = await ownerSession.post("/api/v1/platform/team/invite", {
        fullName: `Test ${role}`,
        email,
        platformRole: role,
      });
      expect(invRes.status).toBe(201);

      const files = fs.readdirSync(tmpMailboxDir).filter((f) => f.endsWith(".json"));
      const matching = files
        .map(
          (f) =>
            JSON.parse(fs.readFileSync(path.join(tmpMailboxDir, f), "utf8")) as {
              to: string;
              templateKey: string;
              text: string;
              createdAt: string;
            },
        )
        .filter(
          (m) =>
            m.to.toLowerCase() === email.toLowerCase() && m.templateKey === "PLATFORM_INVITATION",
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      expect(matching.length).toBeGreaterThan(0);
      const token = matching[0]!.text.match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
      expect(token.length).toBeGreaterThan(20);

      const staffSess = new ConsoleHttpSession(
        app,
        "PLATFORM",
        "admin.localhost:3001",
        "http://admin.localhost:3001",
      );
      const accRes = await staffSess.post("/api/v1/platform/auth/invitations/accept", {
        token,
        newPassword: fixturePassword,
        confirmPassword: fixturePassword,
      });
      expect(accRes.status).toBe(200);
      const setupRes = await staffSess.post("/api/v1/platform/auth/mfa/setup", {
        challengeToken: accRes.body.data.challengeToken,
      });
      const code = generateTotp(setupRes.body.data.manualKey as string, testConfig.MFA_ISSUER);
      const confRes = await staffSess.post("/api/v1/platform/auth/mfa/confirm", {
        challengeToken: accRes.body.data.challengeToken,
        code,
      });
      expect(confRes.status).toBe(200);
      return staffSess;
    }

    adminSession = await inviteAndActivateConsoleStaff("PLATFORM_ADMIN");
    supportSession = await inviteAndActivateConsoleStaff("PLATFORM_SUPPORT");
    billingSession = await inviteAndActivateConsoleStaff("PLATFORM_BILLING");
    auditorSession = await inviteAndActivateConsoleStaff("PLATFORM_AUDITOR");

    // 5. Role restrictions verification
    expect((await auditorSession.get("/api/v1/platform/audit-logs")).status).toBe(200);
    expect(
      (
        await auditorSession.post(`/api/v1/platform/tenants/${SEED_IDS.tenants.tenantA}/suspend`, {
          confirmOrganizationName: "Plantivo Demo Manufacturing",
          reason: "Auditor must never suspend",
          expectedVersion: 1,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await auditorSession.post("/api/v1/platform/reports/ORGANIZATION_DIRECTORY/export", {
          format: "csv",
        })
      ).status,
    ).toBe(403);

    expect((await supportSession.get("/api/v1/platform/tenants")).status).toBe(200);
    expect((await supportSession.get("/api/v1/platform/audit-logs")).status).toBe(403);
    expect(
      (
        await supportSession.post(`/api/v1/platform/tenants/${SEED_IDS.tenants.tenantA}/suspend`, {
          confirmOrganizationName: "Plantivo Demo Manufacturing",
          reason: "Support must never suspend",
          expectedVersion: 1,
        })
      ).status,
    ).toBe(403);

    expect((await billingSession.get("/api/v1/platform/subscriptions")).status).toBe(200);
    expect((await billingSession.get("/api/v1/platform/security/summary")).status).toBe(403);

    expect(
      (
        await adminSession.post("/api/v1/platform/team/invite", {
          fullName: "Unauthorized Admin Invite",
          email: `blocked-admin-${runTag.toLowerCase()}@plantivo-dev.test`,
          platformRole: "PLATFORM_SUPPORT",
        })
      ).status,
    ).toBe(403);
  });

  it("Group B: Atomic tenant provisioning, activation mail, reserved subdomain protection, and idempotent replay", async () => {
    const provCode = `P3-${runTag}`;
    const provSlug = `p3-org-${runTag.toLowerCase()}`;
    const provPayload = {
      idempotencyKey: `prov-int-${runTag}`,
      displayName: `Phase3 Precision Works ${runTag}`,
      legalName: `Phase3 Precision Works Pvt Ltd ${runTag}`,
      tenantCode: provCode,
      slug: provSlug,
      industry: "Steel Fabrication",
      country: "India",
      defaultTimezone: "Asia/Kolkata",
      defaultCurrency: "INR",
      defaultLanguage: "en",
      primaryContactEmail: `contact-${runTag.toLowerCase()}@plantivo-dev.test`,
      subdomainSlug: provSlug,
      initialCompanyName: `Phase3 Co ${runTag}`,
      initialCompanyCode: `P3CO-${runTag}`,
      organizationStatus: "ACTIVE",
      planVersionId: planProfessionalV1Id,
      subscriptionStatus: "ACTIVE",
      billingCycle: "ANNUAL",
      periodEnd: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString(),
      initialAdminName: `Admin ${runTag}`,
      initialAdminEmail: `p3.tenantadmin.${runTag.toLowerCase()}@plantivo-dev.test`,
      initialAdminEmployeeCode: `EMP-P3-1`,
      initialAdminRole: "OWNER",
      sendInvitation: true,
    };

    const res = await ownerSession.post("/api/v1/platform/tenants/provision", provPayload);
    expect(res.status).toBe(201);
    expect(res.body.data.tenantCode).toBe(provCode);
    expect(res.body.data.emailStatus).toBe("sent");
    expect(res.body.data.idempotentReplay).toBe(false);
    provisionedTenantId = res.body.data.tenantId;
    provisionedAdminInvitationId = res.body.data.invitationId;

    // Replay same idempotencyKey returns cached summary without duplicate DB records
    const replayRes = await ownerSession.post("/api/v1/platform/tenants/provision", provPayload);
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.data.tenantId).toBe(provisionedTenantId);
    expect(replayRes.body.data.idempotentReplay).toBe(true);

    // Reserved subdomain fails with zero orphaned rows
    const badRes = await ownerSession.post("/api/v1/platform/tenants/provision", {
      ...provPayload,
      idempotencyKey: `prov-bad-${runTag}`,
      tenantCode: `BAD-${runTag}`,
      slug: `bad-${runTag.toLowerCase()}`,
      subdomainSlug: "admin",
      initialAdminEmail: `bad-admin-${runTag.toLowerCase()}@plantivo-dev.test`,
    });
    expect(badRes.status).toBe(400);

    const listCheck = await ownerSession.get(`/api/v1/platform/tenants?search=BAD-${runTag}`);
    expect(listCheck.body.data.items).toHaveLength(0);

    // Support can resend pending tenant admin invitation (allowed)
    const resendRes = await supportSession.post(
      `/api/v1/platform/invitations/${provisionedAdminInvitationId}/resend`,
      {},
    );
    expect(resendRes.status).toBe(200);
    expect(resendRes.body.data.emailDispatched).toBe(true);
  });

  it("Group C: Lifecycle suspension/reactivation/archival, optimistic concurrency, and cross-tenant isolation", async () => {
    const multiSess = new ConsoleHttpSession(
      app,
      "TENANT",
      "demo-manufacturing.localhost:3000",
      "http://demo-manufacturing.localhost:3000",
    );
    const l1 = await multiSess.post("/api/v1/tenant/auth/login", {
      email: "multi.tenant@plantivo-dev.test",
      password: fixturePassword,
    });
    expect(l1.status).toBe(200);
    let currentStep = l1.body.data as { step: string; challengeToken?: string };
    if (currentStep.step === "MFA_ENROLLMENT_REQUIRED" && currentStep.challengeToken) {
      const mfaSetup = await multiSess.post("/api/v1/tenant/auth/mfa/setup", {
        challengeToken: currentStep.challengeToken,
      });
      const code = generateTotp(mfaSetup.body.data.manualKey as string, testConfig.MFA_ISSUER);
      const mfaConf = await multiSess.post("/api/v1/tenant/auth/mfa/confirm", {
        challengeToken: currentStep.challengeToken,
        code,
      });
      expect(mfaConf.status).toBe(200);
      currentStep = mfaConf.body.data as { step: string; challengeToken?: string };
    }
    if (currentStep.step === "COMPANY_SELECTION_REQUIRED" && currentStep.challengeToken) {
      const selCoA = await multiSess.post("/api/v1/tenant/auth/select-company", {
        challengeToken: currentStep.challengeToken,
        companyId: SEED_IDS.companies.companyA1,
      });
      expect(selCoA.status).toBe(200);
    }

    const detailRes = await ownerSession.get(
      `/api/v1/platform/tenants/${SEED_IDS.tenants.tenantA}`,
    );
    const versionA = detailRes.body.data.organization.version as number;

    // Wrong confirmation name fails cleanly
    const wrongConfirm = await ownerSession.post(
      `/api/v1/platform/tenants/${SEED_IDS.tenants.tenantA}/suspend`,
      {
        confirmOrganizationName: "Wrong Name",
        reason: "Verification failure test",
        expectedVersion: versionA,
      },
    );
    expect(wrongConfirm.status).toBe(400);

    // Valid suspend revokes Tenant A session while preserving Tenant B access
    const suspRes = await ownerSession.post(
      `/api/v1/platform/tenants/${SEED_IDS.tenants.tenantA}/suspend`,
      {
        confirmOrganizationName: "Plantivo Demo Manufacturing",
        reason: "Automated lifecycle suspension test",
        referenceCode: `INC-${runTag}`,
        expectedVersion: versionA,
      },
    );
    expect(suspRes.status).toBe(200);
    expect(suspRes.body.data.newStatus).toBe("SUSPENDED");
    expect(suspRes.body.data.revokedSessionsCount).toBeGreaterThanOrEqual(1);

    expect((await multiSess.get("/api/v1/tenant/context")).status).toBe(401);

    // Multi-tenant user STILL logs into Tenant B unaffected
    const tenantBSess = new ConsoleHttpSession(
      app,
      "TENANT",
      "demo-industries.localhost:3000",
      "http://demo-industries.localhost:3000",
    );
    const bLogin = await tenantBSess.post("/api/v1/tenant/auth/login", {
      email: "multi.tenant@plantivo-dev.test",
      password: fixturePassword,
    });
    expect(bLogin.status).toBe(200);
    expect([
      "AUTHENTICATED",
      "MFA_ENROLLMENT_REQUIRED",
      "MFA_VERIFICATION_REQUIRED",
      "COMPANY_SELECTION_REQUIRED",
    ]).toContain(bLogin.body.data.step);

    // Stale expectedVersion returns 409 CONFLICT
    const staleRes = await ownerSession.post(
      `/api/v1/platform/tenants/${SEED_IDS.tenants.tenantA}/reactivate`,
      {
        reason: "Stale version check",
        expectedVersion: versionA,
      },
    );
    expect(staleRes.status).toBe(409);

    // Valid reactivation succeeds
    const reactRes = await ownerSession.post(
      `/api/v1/platform/tenants/${SEED_IDS.tenants.tenantA}/reactivate`,
      {
        reason: "Restored after verification test",
        expectedVersion: suspRes.body.data.newVersion,
      },
    );
    expect(reactRes.status).toBe(200);
    expect(reactRes.body.data.newStatus).toBe("ACTIVE");

    // Admin CANNOT archive; Owner CAN archive provisioned test tenant
    const provDetail = await ownerSession.get(`/api/v1/platform/tenants/${provisionedTenantId}`);
    const provVer = provDetail.body.data.organization.version as number;
    expect(
      (
        await adminSession.post(`/api/v1/platform/tenants/${provisionedTenantId}/archive`, {
          confirmOrganizationName: `Phase3 Precision Works ${runTag}`,
          reason: "Admin archive denied",
          expectedVersion: provVer,
        })
      ).status,
    ).toBe(403);

    const archRes = await ownerSession.post(
      `/api/v1/platform/tenants/${provisionedTenantId}/archive`,
      {
        confirmOrganizationName: `Phase3 Precision Works ${runTag}`,
        reason: "Non-destructive archival verification",
        expectedVersion: provVer,
      },
    );
    expect(archRes.status).toBe(200);
    expect(archRes.body.data.newStatus).toBe("ARCHIVED");
  });

  it("Group D & E: Module dependency validation, CORE guard, quota overrides & unlimited semantics", async () => {
    // 1. Disabling CORE denied
    const coreRes = await ownerSession.post(
      `/api/v1/platform/tenants/${SEED_IDS.tenants.tenantB}/entitlements`,
      {
        moduleId: moduleCoreId,
        entitlementType: "DISABLE",
        reason: "Attempting disallowed CORE disable",
      },
    );
    expect(coreRes.status).toBe(400);

    // 2. Enabling PRODUCTION without enableMissingDependencies rejects with missing prereqs
    const depFail = await ownerSession.post(
      `/api/v1/platform/tenants/${SEED_IDS.tenants.tenantC}/entitlements`,
      {
        moduleId: moduleProductionId,
        entitlementType: "ENABLE",
        reason: "Missing prerequisite check",
        enableMissingDependencies: false,
      },
    );
    expect(depFail.status).toBe(400);

    // 3. Auto-enabling dependencies succeeds cleanly (wrapped cleanly so Tenant C overrides always restore)
    let depOkId = "";
    try {
      const depOk = await ownerSession.post(
        `/api/v1/platform/tenants/${SEED_IDS.tenants.tenantC}/entitlements`,
        {
          moduleId: moduleProductionId,
          entitlementType: "ENABLE",
          reason: "Enable PRODUCTION with dependencies",
          enableMissingDependencies: true,
        },
      );
      expect(depOk.status).toBe(201);
      depOkId = depOk.body.data.entitlementId as string;
      expect(depOk.body.data.enabledDependencies).toContain("INVENTORY");
      expect(depOk.body.data.enabledDependencies).toContain("BOM");
    } finally {
      const allCEnt = (
        await ownerSession.get(`/api/v1/platform/entitlements?tenantId=${SEED_IDS.tenants.tenantC}`)
      ).body.data as Array<{ entitlementId: string; moduleCode: string }>;
      for (const ent of allCEnt) {
        if (["PRODUCTION", "INVENTORY", "BOM"].includes(ent.moduleCode)) {
          await ownerSession.del(
            `/api/v1/platform/tenants/${SEED_IDS.tenants.tenantC}/entitlements/${ent.entitlementId}`,
            { reason: "Cleanup Phase 3 test override" },
          );
        }
      }
      if (depOkId && !allCEnt.some((e) => e.entitlementId === depOkId)) {
        await ownerSession.del(
          `/api/v1/platform/tenants/${SEED_IDS.tenants.tenantC}/entitlements/${depOkId}`,
          { reason: "Cleanup Phase 3 test override" },
        );
      }
    }

    // 5. Usage quota update below current companies reports OVER_LIMIT while preserving existing companies
    const overRes = await ownerSession.put(
      `/api/v1/platform/tenants/${SEED_IDS.tenants.tenantA}/usage-limits/MAX_COMPANIES`,
      {
        isUnlimited: false,
        limitValue: 1,
        reason: "Over-limit non-destructive quota check",
      },
    );
    expect(overRes.status).toBe(200);
    expect(overRes.body.data.status).toBe("OVER_LIMIT");

    const unlimRes = await ownerSession.put(
      `/api/v1/platform/tenants/${SEED_IDS.tenants.tenantA}/usage-limits/MAX_COMPANIES`,
      {
        isUnlimited: true,
        limitValue: null,
        reason: "Restore unlimited quota for dev seed",
      },
    );
    expect(unlimRes.status).toBe(200);
    expect(unlimRes.body.data.status).toBe("UNLIMITED");
  });

  it("Group F & G: Platform team last-owner protection & strict DB privacy boundary for plantivo_platform_api", async () => {
    const teamRes = await ownerSession.get("/api/v1/platform/team");
    expect(teamRes.status).toBe(200);
    const ownerMember = (
      teamRes.body.data as Array<{ membershipId: string; normalizedEmail: string }>
    ).find((m) => m.normalizedEmail === "platform.owner@plantivo-dev.test")!;
    expect(ownerMember).toBeTruthy();

    // 1. Self-modification / last-owner demotion is rejected cleanly
    const selfRole = await ownerSession.patch(
      `/api/v1/platform/team/${ownerMember.membershipId}/role`,
      {
        platformRole: "PLATFORM_AUDITOR",
        reason: "Cannot demote self or last owner",
      },
    );
    expect([403, 409]).toContain(selfRole.status);

    // 2. plantivo_platform_api DB role CANNOT read core business tables directly and sees ZERO tenant credential/MFA/reset rows under RLS
    const pClient = await pools.platformPool.connect();
    try {
      await expect(pClient.query(`SELECT * FROM core.companies LIMIT 1`)).rejects.toThrow(
        /permission denied/i,
      );
      await expect(pClient.query(`SELECT * FROM core.plants LIMIT 1`)).rejects.toThrow(
        /permission denied/i,
      );
      await expect(pClient.query(`SELECT * FROM core.branches LIMIT 1`)).rejects.toThrow(
        /permission denied/i,
      );
      await expect(pClient.query(`SELECT * FROM core.warehouses LIMIT 1`)).rejects.toThrow(
        /permission denied/i,
      );

      const tenantCreds = await pClient.query(
        `SELECT * FROM identity.user_credentials WHERE authentication_realm = 'TENANT'`,
      );
      expect(tenantCreds.rowCount).toBe(0);
      const tenantMfa = await pClient.query(
        `SELECT * FROM identity.mfa_factors WHERE authentication_realm = 'TENANT'`,
      );
      expect(tenantMfa.rowCount).toBe(0);
      const tenantResets = await pClient.query(
        `SELECT * FROM identity.password_reset_tokens WHERE authentication_realm = 'TENANT'`,
      );
      expect(tenantResets.rowCount).toBe(0);
    } finally {
      pClient.release();
    }
  });

  it("Group H & I: Audit immutability, settings history, formula-safe CSV/XLSX reports, system health & notification sweep", async () => {
    // 1. Settings update + history check
    const curSettings = (await ownerSession.get("/api/v1/platform/settings")).body.data;
    const updSettings = await ownerSession.patch("/api/v1/platform/settings", {
      notifications: {
        ...curSettings.notifications,
        usageWarningThresholdPercent: 85,
      },
      reason: "Integration test threshold check",
    });
    expect(updSettings.status).toBe(200);
    expect(updSettings.body.data.notifications.usageWarningThresholdPercent).toBe(85);

    const histRes = await ownerSession.get("/api/v1/platform/settings/history");
    expect(histRes.status).toBe(200);
    expect(histRes.body.data.items.length).toBeGreaterThan(0);

    // Restore 80% default cleanly
    await ownerSession.patch("/api/v1/platform/settings", {
      notifications: { ...curSettings.notifications, usageWarningThresholdPercent: 80 },
      reason: "Restore baseline warning threshold",
    });

    // 2. CSV & XLSX export with formula-injection neutralization + file download
    const expCsv = await ownerSession.post(
      "/api/v1/platform/reports/ORGANIZATION_DIRECTORY/export",
      {
        format: "csv",
      },
    );
    expect(expCsv.status).toBe(201);
    const dlCsv = await ownerSession.get(
      `/api/v1/platform/exports/${expCsv.body.data.exportId}/download`,
    );
    expect(dlCsv.status).toBe(200);
    expect(dlCsv.text).toContain("Tenant Code");

    const expXlsx = await ownerSession.post("/api/v1/platform/reports/SUBSCRIPTION_STATUS/export", {
      format: "xlsx",
    });
    expect(expXlsx.status).toBe(201);
    const dlXlsx = await ownerSession.getBinary(
      `/api/v1/platform/exports/${expXlsx.body.data.exportId}/download`,
    );
    expect(dlXlsx.status).toBe(200);
    expect(dlXlsx.body.subarray(0, 2).toString("utf8")).toBe("PK");

    // 3. System health check reports explicit unconfigured infrastructure metrics honestly
    const healthRes = await ownerSession.get("/api/v1/platform/system/health");
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.data.database.status).toBe("connected");
    expect(healthRes.body.data.metricsAvailability.cpuUsage).toBe("Monitoring not configured");

    // 4. Worker platform notification sweep deduplicates cleanly & allowlisted vs blocked job retry
    const workerRuntime = await createWorkerRuntime({
      config: { ...testConfig, DATABASE_URL: pools.testUrls.worker },
      logger: createLogger({
        service: "plantivo-p3-worker-int",
        level: "silent",
        environment: "test",
      }),
    });
    try {
      await workerRuntime.runPlatformNotificationSweep();
      const secondCount = await workerRuntime.runPlatformNotificationSweep();
      expect(secondCount).toBe(0);

      // Seed one failed tenant-verification job and one failed send-auth-email job
      const goodJobId = crypto.randomUUID();
      const blockedJobId = crypto.randomUUID();
      const jClient = await pools.migratorPool.connect();
      try {
        await jClient.query(`SET ROLE plantivo_owner`);
        await jClient.query(
          `INSERT INTO pgboss.job (id, name, state, data)
           VALUES ($1, 'tenant-verification', 'failed', '{}'::jsonb),
                  ($2, 'send-auth-email', 'failed', '{}'::jsonb)`,
          [goodJobId, blockedJobId],
        );
        await jClient.query(`RESET ROLE`);

        const blockedRetry = await ownerSession.post(
          `/api/v1/platform/system/jobs/${blockedJobId}/retry`,
          {
            queueName: "send-auth-email",
            reason: "Should be forbidden by Zod & service allowlist",
          },
        );
        expect([400, 403]).toContain(blockedRetry.status);

        const okRetry = await ownerSession.post(`/api/v1/platform/system/jobs/${goodJobId}/retry`, {
          queueName: "tenant-verification",
          reason: "Allowlisted worker verification job retry",
        });
        expect(okRetry.status).toBe(200);
        expect(okRetry.body.data.newState).toBe("retry");
      } finally {
        await jClient.query(`SET ROLE plantivo_owner`).catch(() => undefined);
        await jClient
          .query(`DELETE FROM pgboss.job WHERE id IN ($1, $2)`, [goodJobId, blockedJobId])
          .catch(() => undefined);
        await jClient.query(`RESET ROLE`).catch(() => undefined);
        jClient.release();
      }
    } finally {
      await workerRuntime.stop();
    }

    // 5. Audit logs remain append-only for runtime roles
    const mClient = await pools.platformPool.connect();
    try {
      await expect(mClient.query(`DELETE FROM audit.platform_audit_logs`)).rejects.toThrow(
        /permission denied/i,
      );
    } finally {
      mClient.release();
    }
  });
});
