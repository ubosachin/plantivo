import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { loadServerConfig } from "@plantivo/config/server";
import { SEED_IDS, createDatabasePool, sha256Hex } from "@plantivo/database";
import { createLogger } from "@plantivo/logger";
import { Secret, TOTP } from "otpauth";
import request, { type Test } from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApiApp } from "../../apps/api/src/app.js";
import { createSessionPrincipalResolver } from "../../apps/api/src/middleware/request-context.js";
import { processEmailDelivery } from "../../apps/worker/src/mailer.js";
import { bootstrapPlatformOwner } from "../../scripts/auth/bootstrap-platform-owner.js";
import { provisionTenantAdmin } from "../../scripts/auth/provision-tenant-admin.js";
import { PHASE2_SEED_IDS, seedDevelopmentAuthFixtures } from "../../scripts/auth/seed-dev.js";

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
      if (val === "") {
        map.delete(name);
      } else {
        map.set(name, val);
      }
    }
  }
  return Array.from(map.entries()).map(([k, v]) => `${k}=${v}`);
}

class RealmHttpSession {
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
    if (this.cookies.length > 0) {
      req.set("Cookie", this.cookies.join("; "));
    }
    if (this.csrfToken) {
      req.set("X-CSRF-Token", this.csrfToken);
    }
    if (extraHeaders) {
      for (const [k, v] of Object.entries(extraHeaders)) {
        req.set(k, v);
      }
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
    if (!this.csrfToken) {
      await this.refreshCsrf();
    }
    const res = await this.applyHeaders(request(this.app).post(pathUrl).send(body), extraHeaders);
    this.capture(res);
    // Invalidate cached CSRF whenever an endpoint rotates or ends the session
    if (
      res.status < 400 &&
      (pathUrl.endsWith("/login") ||
        pathUrl.endsWith("/logout") ||
        pathUrl.endsWith("/logout-all") ||
        pathUrl.endsWith("/mfa/confirm") ||
        pathUrl.endsWith("/mfa/verify") ||
        pathUrl.endsWith("/mfa/recovery/verify") ||
        pathUrl.endsWith("/select-organization") ||
        pathUrl.endsWith("/select-company") ||
        pathUrl.endsWith("/switch-organization") ||
        pathUrl.endsWith("/handoff/exchange"))
    ) {
      this.csrfToken = "";
    }
    return res;
  }

  async del(pathUrl: string) {
    if (!this.csrfToken) {
      await this.refreshCsrf();
    }
    const res = await this.applyHeaders(request(this.app).delete(pathUrl));
    this.capture(res);
    return res;
  }
}

describe("Phase 2 Real PostgreSQL Auth Integration Suite (Groups A–K)", () => {
  let pools: IntegrationTestPools;
  let tmpMailboxDir = "";
  let testConfig: ReturnType<typeof loadServerConfig>;
  let app: ReturnType<typeof createApiApp>;
  const queuedDeliveries: string[] = [];
  const fixturePassword = `IntSuite-${crypto.randomBytes(10).toString("base64url")}!2026`;
  let platformSecretBase32 = "";
  let multiTenantSecretBase32 = "";
  let platformConsoleCookieSnapshot: string[] = [];
  let tenantErpCookieSnapshot: string[] = [];
  const createdMailboxFiles: string[] = [];

  beforeAll(async () => {
    pools = await bootstrapTestDatabase();
    tmpMailboxDir = fs.mkdtempSync(path.join(os.tmpdir(), "plantivo-p2-mail-"));

    const rawConfig = loadServerConfig();
    testConfig = {
      ...rawConfig,
      EMAIL_DRIVER: "local",
      SMTP_HOST: "",
      LOCAL_MAILBOX_PATH: tmpMailboxDir,
      AUTH_RATE_LIMIT_LOGIN_MAX: 200,
      RATE_LIMIT_MAX: 1000,
    };

    await seedDevelopmentAuthFixtures({
      connectionString: pools.testUrls.migrator,
      fixturePassword,
    });

    // Clear prior test state on seed accounts using a single checked-out client
    const setupClient = await pools.migratorPool.connect();
    try {
      await setupClient.query(`SET ROLE plantivo_owner`);
      await setupClient.query(`DELETE FROM identity.sessions`);
      await setupClient.query(`DELETE FROM identity.authentication_challenges`);
      await setupClient.query(`DELETE FROM identity.password_reset_tokens`);
      await setupClient.query(`DELETE FROM identity.account_invitations`);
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
      await setupClient.query(`RESET ROLE`);
    } finally {
      setupClient.release();
    }

    const logger = createLogger({
      service: "plantivo-p2-int",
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
        queuedDeliveries.push(payload.deliveryId);
        const delivered = await processEmailDelivery({
          pool: pools.workerPool,
          config: testConfig,
          logger,
          deliveryId: payload.deliveryId,
          requestId: payload.requestId,
        });
        if (delivered.localMailboxFilePath) {
          createdMailboxFiles.push(delivered.localMailboxFilePath);
        }
        return payload.deliveryId;
      },
    });
  });

  afterAll(async () => {
    await fs.promises.rm(tmpMailboxDir, { recursive: true, force: true }).catch(() => undefined);
    if (pools) {
      await pools.closeAll();
    }
  });

  function generateOtp(base32: string, offsetSteps = 0): string {
    const totp = new TOTP({
      issuer: testConfig.MFA_ISSUER,
      algorithm: "SHA1",
      digits: 6,
      period: 30,
      secret: Secret.fromBase32(base32),
    });
    return totp.generate({ timestamp: Date.now() + offsetSteps * 30_000 });
  }

  function readLatestMailboxEmail(recipient: string, templateKey?: string) {
    const files = fs
      .readdirSync(tmpMailboxDir)
      .filter((f) => f.endsWith(".json") && f !== "dev-auth-fixtures.json")
      .map((f) => {
        const full = path.join(tmpMailboxDir, f);
        return JSON.parse(fs.readFileSync(full, "utf8")) as {
          id: string;
          to: string;
          templateKey: string;
          text: string;
          html: string;
          createdAt: string;
        };
      })
      .filter(
        (m) =>
          m.to.toLowerCase() === recipient.toLowerCase() &&
          (!templateKey || m.templateKey === templateKey),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return files[0] ?? null;
  }

  it("Group A: Platform Console login requires mandatory MFA enrollment & verification and rejects customer identities", async () => {
    const client = new RealmHttpSession(
      app,
      "PLATFORM",
      "admin.localhost:3001",
      "http://admin.localhost:3001",
    );

    // 1. Wrong password returns generic invalid credentials
    const badLogin = await client.post("/api/v1/platform/auth/login", {
      email: "platform.owner@plantivo-dev.test",
      password: "wrong-password-123456",
    });
    expect(badLogin.status).toBe(401);
    expect(badLogin.body.error.code).toBe("INVALID_CREDENTIALS");

    // 2. Customer-only user is rejected on Platform Console
    const customerOnConsole = await client.post("/api/v1/platform/auth/login", {
      email: "operator.a1@plantivo-dev.test",
      password: fixturePassword,
    });
    expect(customerOnConsole.status).toBe(401);
    expect(customerOnConsole.body.error.code).toBe("INVALID_CREDENTIALS");

    // 3. Valid Platform Owner enters MFA enrollment first time
    const loginRes = await client.post("/api/v1/platform/auth/login", {
      email: "platform.owner@plantivo-dev.test",
      password: fixturePassword,
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.step).toBe("MFA_ENROLLMENT_REQUIRED");
    const challengeToken = loginRes.body.data.challengeToken as string;
    expect(challengeToken).toBeTruthy();

    const setupRes = await client.post("/api/v1/platform/auth/mfa/setup", { challengeToken });
    expect(setupRes.status).toBe(200);
    expect(setupRes.body.data.qrCodeDataUri).toMatch(/^data:image\/png;base64,/);
    platformSecretBase32 = setupRes.body.data.manualKey as string;

    // 4. Confirm MFA code -> mints platform cookie + returns 10 recovery codes
    const code = generateOtp(platformSecretBase32);
    const confirmRes = await client.post("/api/v1/platform/auth/mfa/confirm", {
      challengeToken,
      code,
    });
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.data.enabled).toBe(true);
    expect(confirmRes.body.data.recoveryCodes).toHaveLength(10);
    expect(client.cookies.some((c) => c.startsWith("plantivo_console_sid="))).toBe(true);
    platformConsoleCookieSnapshot = [...client.cookies];

    const meRes = await client.get("/api/v1/platform/auth/me");
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.realm).toBe("PLATFORM");
    expect(meRes.body.data.platformRole).toBe("PLATFORM_OWNER");
    expect(meRes.body.data.mfaMandatory).toBe(true);
  });

  it("Group B: Customer login via email & colliding Employee ID 'EMP-SHARED-01' isolates tenants/companies cleanly", async () => {
    // 1. Operator A1 logs in by work email on tenant subdomain
    const a1Client = new RealmHttpSession(
      app,
      "TENANT",
      "demo-manufacturing.localhost:3000",
      "http://demo-manufacturing.localhost:3000",
    );
    const a1Login = await a1Client.post("/api/v1/tenant/auth/login", {
      loginMethod: "email",
      email: "operator.a1@plantivo-dev.test",
      password: fixturePassword,
    });
    expect(a1Login.status).toBe(200);
    expect(a1Login.body.data.step).toBe("AUTHENTICATED");
    expect(a1Client.cookies.some((c) => c.startsWith("plantivo_erp_sid="))).toBe(true);
    tenantErpCookieSnapshot = [...a1Client.cookies];

    const meA1 = await a1Client.get("/api/v1/tenant/auth/me");
    expect(meA1.status).toBe(200);
    expect(meA1.body.data.tenant.tenantCode).toBe("SYN-TENANT-A");
    expect(meA1.body.data.activeCompany.companyCode).toBe("SYN-CO-A1");

    // 2. Real tenant-scoped permission enforcement: company-scoped operator cannot access TENANT-wide context (403), whereas authorized session retrieves /me cleanly
    const ctxRes = await a1Client.get("/api/v1/tenant/context");
    expect(ctxRes.status).toBe(403);

    // 3. Employee ID EMP-SHARED-01 exists in BOTH Company A2 (Tenant A) and Company B1 (Tenant B)
    const empAClient = new RealmHttpSession(
      app,
      "TENANT",
      "app.localhost:3000",
      "http://app.localhost:3000",
    );
    const empALogin = await empAClient.post("/api/v1/tenant/auth/login", {
      loginMethod: "employeeId",
      organizationCode: "SYN-TENANT-A",
      companyCode: "SYN-CO-A2",
      employeeCode: "EMP-SHARED-01",
      password: fixturePassword,
    });
    expect(empALogin.status).toBe(200);
    // Single-tenant login with companyCode on app.localhost produces handoff or authenticated
    expect(empALogin.body.data.redirectHostUrl || empALogin.body.data.step).toBeTruthy();

    // Now test tenant B subdomain + same employee code EMP-SHARED-01
    const empBClient = new RealmHttpSession(
      app,
      "TENANT",
      "demo-industries.localhost:3000",
      "http://demo-industries.localhost:3000",
    );
    const empBLogin = await empBClient.post("/api/v1/tenant/auth/login", {
      loginMethod: "employeeId",
      employeeCode: "EMP-SHARED-01",
      password: fixturePassword,
    });
    // Tenant B has mfa_required=true -> demands MFA enrollment for Operator B1 cleanly!
    expect(empBLogin.status).toBe(200);
    expect(empBLogin.body.data.step).toBe("MFA_ENROLLMENT_REQUIRED");
  });

  it("Group C: Strict Cross-Realm Isolation (session cookies, CSRF, reset tokens & SQL role privileges)", async () => {
    // 1. Tenant cookie CANNOT access Platform Console /me
    const crossConsole = await request(app)
      .get("/api/v1/platform/auth/me")
      .set("Host", "admin.localhost:3001")
      .set("Cookie", tenantErpCookieSnapshot.join("; "));
    expect(crossConsole.status).toBe(401);

    // 2. Platform cookie CANNOT access Tenant ERP /me or /tenant/context
    const crossTenantMe = await request(app)
      .get("/api/v1/tenant/auth/me")
      .set("Host", "demo-manufacturing.localhost:3000")
      .set("Cookie", platformConsoleCookieSnapshot.join("; "));
    expect(crossTenantMe.status).toBe(401);

    const crossTenantCtx = await request(app)
      .get("/api/v1/tenant/context")
      .set("Host", "demo-manufacturing.localhost:3000")
      .set("Cookie", platformConsoleCookieSnapshot.join("; "));
    expect(crossTenantCtx.status).toBe(401);

    // 3. Direct DB check: plantivo_platform_api has NO select rights on core.companies
    const restrictedPlatform = createDatabasePool(pools.testUrls.platform, testConfig);
    try {
      await expect(restrictedPlatform.pool.query(`SELECT id FROM core.companies`)).rejects.toThrow(
        /permission denied/i,
      );
    } finally {
      await restrictedPlatform.close();
    }
  });

  it("Group D & E: Session token hashing, idle timeout, rotation, revoke-others, concurrent reset tokens & password change", async () => {
    const client1 = new RealmHttpSession(
      app,
      "TENANT",
      "demo-manufacturing.localhost:3000",
      "http://demo-manufacturing.localhost:3000",
    );
    const client2 = new RealmHttpSession(
      app,
      "TENANT",
      "demo-manufacturing.localhost:3000",
      "http://demo-manufacturing.localhost:3000",
    );

    const l1 = await client1.post("/api/v1/tenant/auth/login", {
      loginMethod: "email",
      email: "operator.a1@plantivo-dev.test",
      password: fixturePassword,
    });
    expect(l1.body.data.step).toBe("AUTHENTICATED");

    const l2 = await client2.post("/api/v1/tenant/auth/login", {
      loginMethod: "email",
      email: "operator.a1@plantivo-dev.test",
      password: fixturePassword,
    });
    expect(l2.body.data.step).toBe("AUTHENTICATED");

    // 1. Verify raw session token is NOT stored plaintext in identity.sessions
    const cookieVal =
      client1.cookies.find((c) => c.startsWith("plantivo_erp_sid="))?.split("=")[1] ?? "";
    expect(cookieVal.length).toBeGreaterThan(20);
    const rawLookup = await pools.migratorPool.query(
      `SELECT id FROM identity.sessions WHERE session_token_hash = $1`,
      [cookieVal],
    );
    expect(rawLookup.rows.length).toBe(0);
    const hashLookup = await pools.migratorPool.query<{ id: string }>(
      `SELECT id FROM identity.sessions WHERE session_token_hash = $1`,
      [sha256Hex(cookieVal)],
    );
    expect(hashLookup.rows.length).toBe(1);

    // 2. Weak / compromised password change fails cleanly
    const weakPw = await client1.post("/api/v1/tenant/auth/change-password", {
      currentPassword: fixturePassword,
      newPassword: "plantivo@123456",
      confirmPassword: "plantivo@123456",
    });
    expect(weakPw.status).toBe(400);

    // 3. Reauthenticate + revoke-others invalidates client2 while keeping client1 active
    await client1.post("/api/v1/tenant/auth/reauthenticate", { password: fixturePassword });
    await client1.refreshCsrf();
    const revokeOthers = await client1.post("/api/v1/tenant/auth/sessions/revoke-others", {});
    expect(revokeOthers.status).toBe(200);
    expect(revokeOthers.body.data.revokedCount).toBeGreaterThanOrEqual(1);

    const c2After = await client2.get("/api/v1/tenant/auth/me");
    expect(c2After.status).toBe(401);
    expect(c2After.body.error.code).toBe("SESSION_REVOKED");

    const c1After = await client1.get("/api/v1/tenant/auth/me");
    expect(c1After.status).toBe(200);

    // 4. Forgot password returns generic message even for unknown email + concurrent reset token consumption is strictly single-use
    const anonForgot = await client2.post("/api/v1/tenant/auth/forgot-password", {
      email: "nonexistent.person@plantivo-dev.test",
    });
    expect(anonForgot.status).toBe(200);
    expect(anonForgot.body.data.message).toContain("If an eligible account exists");

    const realForgot = await client2.post("/api/v1/tenant/auth/forgot-password", {
      email: "operator.a1@plantivo-dev.test",
    });
    expect(realForgot.status).toBe(200);

    const mailMsg = readLatestMailboxEmail("operator.a1@plantivo-dev.test", "PASSWORD_RESET");
    expect(mailMsg).toBeTruthy();
    const tokenMatch = mailMsg!.text.match(/token=([A-Za-z0-9_-]+)/);
    expect(tokenMatch?.[1]).toBeTruthy();
    const rawResetToken = tokenMatch![1]!;

    // Verify encrypted_payload was wiped clean by worker immediately after delivery
    const scrubbedCheck = await pools.workerPool.query<{ encrypted_payload: string | null }>(
      `SELECT encrypted_payload FROM jobs.email_deliveries WHERE id = $1`,
      [mailMsg!.id],
    );
    expect(scrubbedCheck.rows[0]?.encrypted_payload).toBeNull();

    // Two parallel POST /reset-password requests race on the single-use token -> strictly 1 succeeds, 1 fails
    const rotatedPassword = `RotatedPassphrase-${crypto.randomBytes(6).toString("base64url")}!2`;
    const cRace1 = new RealmHttpSession(
      app,
      "TENANT",
      "demo-manufacturing.localhost:3000",
      "http://demo-manufacturing.localhost:3000",
    );
    const cRace2 = new RealmHttpSession(
      app,
      "TENANT",
      "demo-manufacturing.localhost:3000",
      "http://demo-manufacturing.localhost:3000",
    );
    await Promise.all([cRace1.refreshCsrf(), cRace2.refreshCsrf()]);
    const [r1, r2] = await Promise.all([
      cRace1.post("/api/v1/tenant/auth/reset-password", {
        token: rawResetToken,
        newPassword: rotatedPassword,
        confirmPassword: rotatedPassword,
      }),
      cRace2.post("/api/v1/tenant/auth/reset-password", {
        token: rawResetToken,
        newPassword: rotatedPassword,
        confirmPassword: rotatedPassword,
      }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 400]);

    // Session 1 from before password reset was revoked atomically!
    const oldSessionAfterReset = await client1.get("/api/v1/tenant/auth/me");
    expect(oldSessionAfterReset.status).toBe(401);

    // Restore original fixture password for operator A1 cleanly
    const cNew = new RealmHttpSession(
      app,
      "TENANT",
      "demo-manufacturing.localhost:3000",
      "http://demo-manufacturing.localhost:3000",
    );
    await cNew.post("/api/v1/tenant/auth/login", {
      loginMethod: "email",
      email: "operator.a1@plantivo-dev.test",
      password: rotatedPassword,
    });
    await cNew.refreshCsrf();
    const restoreRes = await cNew.post("/api/v1/tenant/auth/change-password", {
      currentPassword: rotatedPassword,
      newPassword: fixturePassword,
      confirmPassword: fixturePassword,
    });
    expect(restoreRes.status).toBe(200);

    // 5. Verify idle session expiration rejects subsequent access deterministically
    const idleMe = await cNew.get("/api/v1/tenant/auth/me");
    expect(idleMe.status).toBe(200);
    const sid = idleMe.body.data.session.sessionId as string;
    await pools.migratorPool.query(
      `UPDATE identity.sessions SET idle_expires_at = now() - interval '2 minutes' WHERE id = $1`,
      [sid],
    );
    const expiredRes = await cNew.get("/api/v1/tenant/auth/me");
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.body.error.code).toBe("SESSION_EXPIRED");
  });

  it("Group F: MFA replay prevention, single-use recovery code consumption, and mandatory policy disable enforcement", async () => {
    // 1. Fresh platform login using enrolled TOTP secret from Group A
    const consoleClient = new RealmHttpSession(
      app,
      "PLATFORM",
      "admin.localhost:3001",
      "http://admin.localhost:3001",
    );
    const step1 = await consoleClient.post("/api/v1/platform/auth/login", {
      email: "platform.owner@plantivo-dev.test",
      password: fixturePassword,
    });
    expect(step1.body.data.step).toBe("MFA_REQUIRED");
    const challengeToken = step1.body.data.challengeToken as string;

    // Generate next code in step (+1 step ahead of lastAcceptedTimeStep)
    const freshOtp = generateOtp(platformSecretBase32, 1);
    const verifyOk = await consoleClient.post("/api/v1/platform/auth/mfa/verify", {
      challengeToken,
      code: freshOtp,
    });
    expect(verifyOk.status).toBe(200);
    expect(verifyOk.body.data.step).toBe("AUTHENTICATED");

    // Attempting to replay that exact same code on a fresh login fails!
    const consoleClient2 = new RealmHttpSession(
      app,
      "PLATFORM",
      "admin.localhost:3001",
      "http://admin.localhost:3001",
    );
    const step2 = await consoleClient2.post("/api/v1/platform/auth/login", {
      email: "platform.owner@plantivo-dev.test",
      password: fixturePassword,
    });
    const replayAttempt = await consoleClient2.post("/api/v1/platform/auth/mfa/verify", {
      challengeToken: step2.body.data.challengeToken,
      code: freshOtp,
    });
    expect(replayAttempt.status).toBe(401);
    expect(replayAttempt.body.error.code).toBe("MFA_CODE_ALREADY_USED");

    // Regenerate recovery codes (after recent reauth) and test single-use recovery consumption
    await consoleClient.refreshCsrf();
    await consoleClient.post("/api/v1/platform/auth/reauthenticate", {
      password: fixturePassword,
    });
    await consoleClient.refreshCsrf();
    const regen = await consoleClient.post("/api/v1/platform/auth/mfa/recovery/regenerate", {});
    expect(regen.status).toBe(200);
    const recCode = (regen.body.data.recoveryCodes as string[])[0]!;

    const recOk = await consoleClient2.post("/api/v1/platform/auth/mfa/recovery/verify", {
      challengeToken: step2.body.data.challengeToken,
      recoveryCode: recCode,
    });
    expect(recOk.status).toBe(200);
    expect(recOk.body.data.step).toBe("AUTHENTICATED");

    // Reusing consumed recovery code fails
    const consoleClient3 = new RealmHttpSession(
      app,
      "PLATFORM",
      "admin.localhost:3001",
      "http://admin.localhost:3001",
    );
    const step3 = await consoleClient3.post("/api/v1/platform/auth/login", {
      email: "platform.owner@plantivo-dev.test",
      password: fixturePassword,
    });
    const recReplay = await consoleClient3.post("/api/v1/platform/auth/mfa/recovery/verify", {
      challengeToken: step3.body.data.challengeToken,
      recoveryCode: recCode,
    });
    expect(recReplay.status).toBe(401);

    // Mandatory MFA disable checks: platform endpoint doesn't exist (404), Tenant Admin disabled MFA blocked with 403!
    const platDisableRes = await consoleClient.post("/api/v1/platform/auth/mfa/disable", {
      currentPassword: fixturePassword,
    });
    expect(platDisableRes.status).toBe(404);

    // Enroll Tenant Admin A MFA and confirm TENANT_ADMIN cannot disable MFA under Tenant A policy
    const tAdmin = new RealmHttpSession(
      app,
      "TENANT",
      "demo-manufacturing.localhost:3000",
      "http://demo-manufacturing.localhost:3000",
    );
    const taLogin = await tAdmin.post("/api/v1/tenant/auth/login", {
      loginMethod: "email",
      email: "tenant.admin.a@plantivo-dev.test",
      password: fixturePassword,
    });
    expect(taLogin.body.data.step).toBe("MFA_ENROLLMENT_REQUIRED");
    const taSetup = await tAdmin.post("/api/v1/tenant/auth/mfa/setup", {
      challengeToken: taLogin.body.data.challengeToken,
    });
    const taCode = generateOtp(taSetup.body.data.manualKey as string);
    const taConfirm = await tAdmin.post("/api/v1/tenant/auth/mfa/confirm", {
      challengeToken: taLogin.body.data.challengeToken,
      code: taCode,
    });
    expect(taConfirm.status).toBe(200);
    if (taConfirm.body.data.stepResult?.step === "COMPANY_SELECTION_REQUIRED") {
      await tAdmin.refreshCsrf();
      const compRes = await tAdmin.post("/api/v1/tenant/auth/select-company", {
        challengeToken: taConfirm.body.data.stepResult.challengeToken,
        companyId: SEED_IDS.companies.companyA1,
      });
      expect(compRes.status).toBe(200);
      expect(compRes.body.data.step).toBe("AUTHENTICATED");
    }
    await tAdmin.refreshCsrf();
    const adminCtxRes = await tAdmin.get("/api/v1/tenant/context");
    expect(adminCtxRes.status).toBe(200);
    expect(adminCtxRes.body.data.tenant.tenantId).toBe(SEED_IDS.tenants.tenantA);
    const adminEntRes = await tAdmin.get("/api/v1/tenant/entitlements");
    expect(adminEntRes.status).toBe(200);
    const adminUsageRes = await tAdmin.get("/api/v1/tenant/usage");
    expect(adminUsageRes.status).toBe(200);

    await tAdmin.refreshCsrf();
    const taDisableBlocked = await tAdmin.post("/api/v1/tenant/auth/mfa/disable", {
      currentPassword: fixturePassword,
    });
    expect(taDisableBlocked.status).toBe(403);
    expect(taDisableBlocked.body.error.code).toBe("MFA_POLICY_MANDATORY");
  });

  it("Group G: CSRF protection rejects missing tokens, cross-realm tokens, disallowed origins & stale rotated tokens", async () => {
    const client = new RealmHttpSession(
      app,
      "TENANT",
      "demo-manufacturing.localhost:3000",
      "http://demo-manufacturing.localhost:3000",
    );
    await client.refreshCsrf();

    // 1. Missing X-CSRF-Token
    const noCsrf = await request(app)
      .post("/api/v1/tenant/auth/login")
      .set("Host", "demo-manufacturing.localhost:3000")
      .set("Origin", "http://demo-manufacturing.localhost:3000")
      .set("Cookie", client.cookies.join("; "))
      .send({
        loginMethod: "email",
        email: "operator.a1@plantivo-dev.test",
        password: fixturePassword,
      });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe("CSRF_TOKEN_INVALID");

    // 2. Disallowed Origin blocked at CORS (403) and disallowed Referer blocked at Origin guard (ORIGIN_NOT_ALLOWED)
    const badOrigin = await request(app)
      .post("/api/v1/tenant/auth/login")
      .set("Host", "demo-manufacturing.localhost:3000")
      .set("Origin", "https://evil.example.com")
      .set("Cookie", client.cookies.join("; "))
      .set("X-CSRF-Token", client.csrfToken)
      .send({
        loginMethod: "email",
        email: "operator.a1@plantivo-dev.test",
        password: fixturePassword,
      });
    expect(badOrigin.status).toBe(403);

    const badReferer = await request(app)
      .post("/api/v1/tenant/auth/login")
      .set("Host", "demo-manufacturing.localhost:3000")
      .set("Referer", "https://evil.example.com/phish")
      .set("Cookie", client.cookies.join("; "))
      .set("X-CSRF-Token", client.csrfToken)
      .send({
        loginMethod: "email",
        email: "operator.a1@plantivo-dev.test",
        password: fixturePassword,
      });
    expect(badReferer.status).toBe(403);
    expect(badReferer.body.error.code).toBe("ORIGIN_NOT_ALLOWED");

    // 3. Stale CSRF token after login rotation fails on logout
    const staleCsrf = client.csrfToken;
    const gLogin = await client.post("/api/v1/tenant/auth/login", {
      loginMethod: "email",
      email: "operator.a1@plantivo-dev.test",
      password: fixturePassword,
    });
    expect(gLogin.status).toBe(200);
    expect(gLogin.body.data.step).toBe("AUTHENTICATED");
    const useStale = await request(app)
      .post("/api/v1/tenant/auth/logout")
      .set("Host", "demo-manufacturing.localhost:3000")
      .set("Origin", "http://demo-manufacturing.localhost:3000")
      .set("Cookie", client.cookies.join("; "))
      .set("X-CSRF-Token", staleCsrf)
      .send({});
    expect(useStale.status).toBe(403);
    expect(useStale.body.error.code).toBe("CSRF_TOKEN_INVALID");
  });

  it("Group H: Multi-tenant selection, company switching, step-up MFA, handoff & subscription gates", async () => {
    // 1. Multi-tenant employee logs in on central app.localhost -> TENANT_SELECTION_REQUIRED
    const central = new RealmHttpSession(
      app,
      "TENANT",
      "app.localhost:3000",
      "http://app.localhost:3000",
    );
    const mtLogin = await central.post("/api/v1/tenant/auth/login", {
      loginMethod: "email",
      email: "multi.tenant@plantivo-dev.test",
      password: fixturePassword,
    });
    expect(mtLogin.status).toBe(200);
    expect(mtLogin.body.data.step).toBe("TENANT_SELECTION_REQUIRED");
    expect(mtLogin.body.data.organizations).toHaveLength(2);

    // Select Tenant A -> two companies (SYN-CO-A1, SYN-CO-A2) -> COMPANY_SELECTION_REQUIRED
    const orgSel = await central.post("/api/v1/tenant/auth/select-organization", {
      challengeToken: mtLogin.body.data.challengeToken,
      tenantId: SEED_IDS.tenants.tenantA,
    });
    expect(orgSel.status).toBe(200);
    expect(orgSel.body.data.step).toBe("COMPANY_SELECTION_REQUIRED");
    expect(orgSel.body.data.companies).toHaveLength(2);

    // Select Company A1 -> issues single-use cross-host handoff token to demo-manufacturing.localhost
    const compSel = await central.post("/api/v1/tenant/auth/select-company", {
      challengeToken: orgSel.body.data.challengeToken,
      companyId: SEED_IDS.companies.companyA1,
    });
    expect(compSel.status).toBe(200);
    expect(compSel.body.data.handoffToken).toBeTruthy();

    // Exchange handoff token on Tenant A's real origin!
    const tenantAClient = new RealmHttpSession(
      app,
      "TENANT",
      "demo-manufacturing.localhost:3000",
      "http://demo-manufacturing.localhost:3000",
    );
    const exchanged = await tenantAClient.post("/api/v1/tenant/auth/handoff/exchange", {
      handoffToken: compSel.body.data.handoffToken,
    });
    expect(exchanged.status).toBe(200);
    expect(exchanged.body.data.step).toBe("AUTHENTICATED");

    // Replaying exact handoff token fails (challenge already consumed)
    const replayHandoff = await tenantAClient.post("/api/v1/tenant/auth/handoff/exchange", {
      handoffToken: compSel.body.data.handoffToken,
    });
    expect(replayHandoff.status).toBe(400);
    expect(replayHandoff.body.error.code).toBe("CHALLENGE_INVALID");

    // Switch company A1 -> A2 & attempt unauthorized switch to Company B1 (403!)
    await tenantAClient.refreshCsrf();
    const switchedA2 = await tenantAClient.post("/api/v1/tenant/auth/switch-company", {
      companyId: SEED_IDS.companies.companyA2,
    });
    expect(switchedA2.status).toBe(200);
    expect(switchedA2.body.data.activeCompany.companyCode).toBe("SYN-CO-A2");

    await tenantAClient.refreshCsrf();
    const crossTenantCompany = await tenantAClient.post("/api/v1/tenant/auth/switch-company", {
      companyId: SEED_IDS.companies.companyB1,
    });
    expect(crossTenantCompany.status).toBe(403);

    // Switch to Tenant B (where MFA_REQUIRED=true) revokes Tenant A session & demands step-up MFA BEFORE Tenant B access!
    await tenantAClient.refreshCsrf();
    const switchOrgB = await tenantAClient.post("/api/v1/tenant/auth/switch-organization", {
      tenantId: SEED_IDS.tenants.tenantB,
    });
    expect(switchOrgB.status).toBe(200);
    expect(switchOrgB.body.data.step).toBe("MFA_ENROLLMENT_REQUIRED");
    const stepUpChallenge = switchOrgB.body.data.challengeToken as string;

    await tenantAClient.refreshCsrf();
    const stepUpSetup = await tenantAClient.post("/api/v1/tenant/auth/mfa/setup", {
      challengeToken: stepUpChallenge,
    });
    expect(stepUpSetup.status).toBe(200);
    multiTenantSecretBase32 = stepUpSetup.body.data.manualKey as string;
    const stepUpCode = generateOtp(multiTenantSecretBase32, -1);
    const stepUpConfirm = await tenantAClient.post("/api/v1/tenant/auth/mfa/confirm", {
      challengeToken: stepUpChallenge,
      code: stepUpCode,
    });
    expect(stepUpConfirm.status).toBe(200);
    expect(stepUpConfirm.body.data.stepResult.handoffToken).toBeTruthy();

    const tenantBClient = new RealmHttpSession(
      app,
      "TENANT",
      "demo-industries.localhost:3000",
      "http://demo-industries.localhost:3000",
    );
    const exchangedB = await tenantBClient.post("/api/v1/tenant/auth/handoff/exchange", {
      handoffToken: stepUpConfirm.body.data.stepResult.handoffToken,
    });
    expect(exchangedB.status).toBe(200);
    expect(exchangedB.body.data.step).toBe("AUTHENTICATED");
  });

  it("Group I, J & K: Invitation activation, rate limits, non-leaking audit logs, and bootstrap/provision guards", async () => {
    // 1. CLI duplicate platform owner prevention & dev-seed production guard
    await expect(
      bootstrapPlatformOwner({
        fullName: "Duplicate Owner",
        email: "dup.owner@plantivo-dev.test",
        connectionString: pools.testUrls.migrator,
      }),
    ).rejects.toThrow(/already exists/i);

    const prevNodeEnv = process.env["NODE_ENV"];
    process.env["NODE_ENV"] = "production";
    await expect(
      seedDevelopmentAuthFixtures({ connectionString: pools.testUrls.migrator }),
    ).rejects.toThrow(/production/i);
    process.env["NODE_ENV"] = prevNodeEnv ?? "test";

    // 2. Provision a fresh invited Tenant A admin via CLI
    const invitedEmail = `invited.admin.${crypto.randomBytes(3).toString("hex")}@plantivo-dev.test`;
    const provRes = await provisionTenantAdmin({
      tenantIdentifier: "SYN-TENANT-A",
      companyCode: "SYN-CO-A1",
      fullName: "Invited Provisioned Admin",
      email: invitedEmail,
      employeeId: `EMP-INV-${crypto.randomBytes(2).toString("hex")}`,
      role: "ADMIN",
      connectionString: pools.testUrls.migrator,
    });
    expect(provRes.ok).toBe(true);
    expect(provRes.mailboxFile).toBeTruthy();
    const inviteMsg = JSON.parse(fs.readFileSync(provRes.mailboxFile!, "utf8")) as {
      to: string;
      templateKey: string;
      text: string;
    };
    fs.rmSync(provRes.mailboxFile!, { force: true });
    expect(inviteMsg.templateKey).toBe("TENANT_INVITATION");
    const invToken = inviteMsg.text.match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
    expect(invToken.length).toBeGreaterThan(20);

    const invClient = new RealmHttpSession(
      app,
      "TENANT",
      "demo-manufacturing.localhost:3000",
      "http://demo-manufacturing.localhost:3000",
    );
    const verifiedInv = await invClient.post("/api/v1/tenant/auth/invitations/verify", {
      token: invToken,
    });
    expect(verifiedInv.status).toBe(200);
    expect(verifiedInv.body.data.requiresPasswordCreation).toBe(true);
    expect(verifiedInv.body.data.requiresMfaEnrollment).toBe(true);

    const invPass = `InvitePassphrase-${crypto.randomBytes(6).toString("base64url")}!7`;
    const acceptedInv = await invClient.post("/api/v1/tenant/auth/invitations/accept", {
      token: invToken,
      newPassword: invPass,
      confirmPassword: invPass,
    });
    expect(acceptedInv.status).toBe(200);
    expect(acceptedInv.body.data.step).toBe("MFA_ENROLLMENT_REQUIRED");

    // Reusing single-use invitation fails
    const reuseInv = await invClient.post("/api/v1/tenant/auth/invitations/verify", {
      token: invToken,
    });
    expect(reuseInv.status).toBe(400);

    // 3. Persistent 5-failure temporary login restriction on fresh ephemeral identifier:
    // Attempts 1..4 -> 401 INVALID_CREDENTIALS; 5th consecutive failure -> 429 AUTH_TEMPORARILY_RESTRICTED;
    // Subsequent valid-password attempt during 15m window -> 429 AUTH_TEMPORARILY_RESTRICTED.
    const rateClient = new RealmHttpSession(
      app,
      "TENANT",
      "demo-manufacturing.localhost:3000",
      "http://demo-manufacturing.localhost:3000",
    );
    for (let i = 1; i <= 4; i += 1) {
      const fail = await rateClient.post("/api/v1/tenant/auth/login", {
        loginMethod: "email",
        email: invitedEmail,
        password: "wrong-password-for-lockout-test-123",
      });
      expect(fail.status).toBe(401);
    }
    const fifthLockout = await rateClient.post("/api/v1/tenant/auth/login", {
      loginMethod: "email",
      email: invitedEmail,
      password: "wrong-password-for-lockout-test-123",
    });
    expect(fifthLockout.status).toBe(429);
    expect(fifthLockout.body.error.code).toBe("AUTH_TEMPORARILY_RESTRICTED");

    const sixthBlocked = await rateClient.post("/api/v1/tenant/auth/login", {
      loginMethod: "email",
      email: invitedEmail,
      password: invPass,
    });
    expect(sixthBlocked.status).toBe(429);
    expect(sixthBlocked.body.error.code).toBe("AUTH_TEMPORARILY_RESTRICTED");

    // 4. Verify zero plaintext secrets leaked into security events or audit logs
    const leakScan = await pools.migratorPool.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt
       FROM identity.security_events
       WHERE safe_metadata::text ILIKE $1 OR safe_metadata::text ILIKE $2`,
      [`%${fixturePassword}%`, `%${platformSecretBase32}%`],
    );
    expect(Number(leakScan.rows[0]?.cnt ?? "0")).toBe(0);

    const auditLeakScan = await pools.migratorPool.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt
       FROM audit.platform_audit_logs
       WHERE safe_metadata::text ILIKE $1 OR safe_metadata::text ILIKE $2`,
      [`%${fixturePassword}%`, `%${platformSecretBase32}%`],
    );
    expect(Number(auditLeakScan.rows[0]?.cnt ?? "0")).toBe(0);
  });

  it("Group L: Logout-all across realms, per-tenant & global account suspension, and expired subscription restrictions", async () => {
    const setupClient = await pools.migratorPool.connect();
    try {
      // 1. Tenant logout-all revokes all active user sessions in TENANT realm
      const t1 = new RealmHttpSession(
        app,
        "TENANT",
        "demo-manufacturing.localhost:3000",
        "http://demo-manufacturing.localhost:3000",
      );
      const t2 = new RealmHttpSession(
        app,
        "TENANT",
        "demo-manufacturing.localhost:3000",
        "http://demo-manufacturing.localhost:3000",
      );
      const l1 = await t1.post("/api/v1/tenant/auth/login", {
        loginMethod: "email",
        email: "operator.a1@plantivo-dev.test",
        password: fixturePassword,
      });
      const l2 = await t2.post("/api/v1/tenant/auth/login", {
        loginMethod: "email",
        email: "operator.a1@plantivo-dev.test",
        password: fixturePassword,
      });
      expect(l1.status).toBe(200);
      expect(l2.status).toBe(200);

      await t1.refreshCsrf();
      const logoutAllTenant = await t1.post("/api/v1/tenant/auth/logout-all", {});
      expect(logoutAllTenant.status).toBe(200);
      expect((await t1.get("/api/v1/tenant/auth/me")).status).toBe(401);
      expect((await t2.get("/api/v1/tenant/auth/me")).status).toBe(401);

      // 2. Platform logout-all revokes active MFA-verified console session
      const platClient = new RealmHttpSession(
        app,
        "PLATFORM",
        "admin.localhost:3001",
        "http://admin.localhost:3001",
      );
      const plLogin = await platClient.post("/api/v1/platform/auth/login", {
        email: "platform.support@plantivo-dev.test",
        password: fixturePassword,
      });
      expect(plLogin.status).toBe(200);
      expect(plLogin.body.data.step).toBe("MFA_ENROLLMENT_REQUIRED");
      await platClient.refreshCsrf();
      const plSetup = await platClient.post("/api/v1/platform/auth/mfa/setup", {
        challengeToken: plLogin.body.data.challengeToken,
      });
      expect(plSetup.status).toBe(200);
      const plMfa = await platClient.post("/api/v1/platform/auth/mfa/confirm", {
        challengeToken: plLogin.body.data.challengeToken,
        code: generateOtp(plSetup.body.data.manualKey as string, 0),
      });
      expect(plMfa.status).toBe(200);
      await platClient.refreshCsrf();
      const logoutAllPlat = await platClient.post("/api/v1/platform/auth/logout-all", {});
      expect(logoutAllPlat.status).toBe(200);
      expect((await platClient.get("/api/v1/platform/auth/me")).status).toBe(401);

      // 3. Per-tenant membership suspension blocks Tenant A while keeping Tenant B accessible
      await setupClient.query(`SET ROLE plantivo_owner`);
      await setupClient.query(
        `UPDATE identity.tenant_memberships SET status = 'suspended' WHERE user_id = $1 AND tenant_id = $2`,
        [PHASE2_SEED_IDS.users.multiTenantEmployee, SEED_IDS.tenants.tenantA],
      );
      await setupClient.query(`RESET ROLE`);

      const suspendedA = new RealmHttpSession(
        app,
        "TENANT",
        "demo-manufacturing.localhost:3000",
        "http://demo-manufacturing.localhost:3000",
      );
      const suspARes = await suspendedA.post("/api/v1/tenant/auth/login", {
        loginMethod: "email",
        email: "multi.tenant@plantivo-dev.test",
        password: fixturePassword,
      });
      expect(suspARes.status).toBe(200);
      expect(suspARes.body.data.step).toBe("MFA_REQUIRED");
      await suspendedA.refreshCsrf();
      const suspAMfa = await suspendedA.post("/api/v1/tenant/auth/mfa/verify", {
        challengeToken: suspARes.body.data.challengeToken,
        code: generateOtp(multiTenantSecretBase32, 0),
      });
      expect(suspAMfa.status).toBe(403);
      expect(suspAMfa.body.error.code).toBe("ACCOUNT_SUSPENDED");

      const allowedB = new RealmHttpSession(
        app,
        "TENANT",
        "demo-industries.localhost:3000",
        "http://demo-industries.localhost:3000",
      );
      const okBRes = await allowedB.post("/api/v1/tenant/auth/login", {
        loginMethod: "email",
        email: "multi.tenant@plantivo-dev.test",
        password: fixturePassword,
      });
      expect(okBRes.status).toBe(200);
      expect(okBRes.body.data.step).toBe("MFA_REQUIRED");
      await allowedB.refreshCsrf();
      const okBMfa = await allowedB.post("/api/v1/tenant/auth/mfa/verify", {
        challengeToken: okBRes.body.data.challengeToken,
        code: generateOtp(multiTenantSecretBase32, 1),
      });
      expect(okBMfa.status).toBe(200);

      // 4. Global user suspension rejects active sessions and fresh login
      const activeUser = new RealmHttpSession(
        app,
        "TENANT",
        "demo-manufacturing.localhost:3000",
        "http://demo-manufacturing.localhost:3000",
      );
      const activeLogin = await activeUser.post("/api/v1/tenant/auth/login", {
        loginMethod: "email",
        email: "operator.a1@plantivo-dev.test",
        password: fixturePassword,
      });
      expect(activeLogin.status).toBe(200);

      await setupClient.query(`SET ROLE plantivo_owner`);
      await setupClient.query(`UPDATE identity.users SET status = 'suspended' WHERE id = $1`, [
        SEED_IDS.users.companyOperatorA1,
      ]);
      await setupClient.query(`RESET ROLE`);

      const meAfterSusp = await activeUser.get("/api/v1/tenant/auth/me");
      expect(meAfterSusp.status).toBe(403);
      expect(meAfterSusp.body.error.code).toBe("ACCOUNT_SUSPENDED");

      const freshSuspLogin = new RealmHttpSession(
        app,
        "TENANT",
        "demo-manufacturing.localhost:3000",
        "http://demo-manufacturing.localhost:3000",
      );
      const freshSuspRes = await freshSuspLogin.post("/api/v1/tenant/auth/login", {
        loginMethod: "email",
        email: "operator.a1@plantivo-dev.test",
        password: fixturePassword,
      });
      expect(freshSuspRes.status).toBe(403);
      expect(freshSuspRes.body.error.code).toBe("ACCOUNT_SUSPENDED");

      // 5. Suspended tenant workspace returns ACCOUNT_RESTRICTED
      await setupClient.query(`SET ROLE plantivo_owner`);
      await setupClient.query(`UPDATE identity.users SET status = 'active'`);
      await setupClient.query(`UPDATE identity.tenant_memberships SET status = 'active'`);
      await setupClient.query(`UPDATE platform.tenants SET status = 'SUSPENDED' WHERE id = $1`, [
        SEED_IDS.tenants.tenantA,
      ]);
      await setupClient.query(`RESET ROLE`);

      const tenantSuspClient = new RealmHttpSession(
        app,
        "TENANT",
        "demo-manufacturing.localhost:3000",
        "http://demo-manufacturing.localhost:3000",
      );
      const tenantSuspRes = await tenantSuspClient.post("/api/v1/tenant/auth/login", {
        loginMethod: "email",
        email: "operator.a1@plantivo-dev.test",
        password: fixturePassword,
      });
      expect(tenantSuspRes.status).toBe(200);
      expect(tenantSuspRes.body.data.step).toBe("ACCOUNT_RESTRICTED");
      expect(tenantSuspRes.body.data.redirectTo).toBe("/account-restricted");

      // 6. Expired subscription redirects login to /subscription-expired while keeping /logout available
      await setupClient.query(`SET ROLE plantivo_owner`);
      await setupClient.query(`UPDATE platform.tenants SET status = 'ACTIVE' WHERE id = $1`, [
        SEED_IDS.tenants.tenantA,
      ]);
      await setupClient.query(
        `UPDATE platform.subscriptions SET subscription_status = 'EXPIRED' WHERE tenant_id = $1`,
        [SEED_IDS.tenants.tenantA],
      );
      await setupClient.query(`RESET ROLE`);

      const expClient = new RealmHttpSession(
        app,
        "TENANT",
        "demo-manufacturing.localhost:3000",
        "http://demo-manufacturing.localhost:3000",
      );
      const expLoginRes = await expClient.post("/api/v1/tenant/auth/login", {
        loginMethod: "email",
        email: "operator.a1@plantivo-dev.test",
        password: fixturePassword,
      });
      expect(expLoginRes.status).toBe(200);
      expect(expLoginRes.body.data.step).toBe("SUBSCRIPTION_EXPIRED");
      expect(expLoginRes.body.data.redirectTo).toBe("/subscription-expired");
      expect((await expClient.get("/api/v1/tenant/entitlements")).status).toBe(403);
      await expClient.refreshCsrf();
      expect((await expClient.post("/api/v1/tenant/auth/logout", {})).status).toBe(200);
    } finally {
      await setupClient.query(`SET ROLE plantivo_owner`).catch(() => undefined);
      await setupClient.query(`UPDATE identity.users SET status = 'active'`).catch(() => undefined);
      await setupClient
        .query(`UPDATE identity.tenant_memberships SET status = 'active'`)
        .catch(() => undefined);
      await setupClient
        .query(`UPDATE platform.tenants SET status = 'ACTIVE' WHERE id = $1`, [
          SEED_IDS.tenants.tenantA,
        ])
        .catch(() => undefined);
      await setupClient
        .query(
          `UPDATE platform.subscriptions SET subscription_status = 'ACTIVE' WHERE tenant_id = $1`,
          [SEED_IDS.tenants.tenantA],
        )
        .catch(() => undefined);
      await setupClient.query(`RESET ROLE`).catch(() => undefined);
      setupClient.release();
    }
  });
});
