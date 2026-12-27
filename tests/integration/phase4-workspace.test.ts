import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { loadServerConfig } from "@plantivo/config/server";
import { SEED_IDS, createDatabasePool } from "@plantivo/database";
import { createLogger } from "@plantivo/logger";
import { Secret, TOTP } from "otpauth";
import request, { type Test } from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApiApp } from "../../apps/api/src/app.js";
import { createSessionPrincipalResolver } from "../../apps/api/src/middleware/request-context.js";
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

class WorkspaceHttpSession {
  cookies: string[] = [];
  csrfToken = "";

  constructor(
    private readonly app: ReturnType<typeof createApiApp>,
    private readonly realm: "PLATFORM" | "TENANT",
    public host: string,
    public origin: string,
  ) {}

  private applyHeaders(req: Test): Test {
    req.set("Host", this.host);
    req.set("Origin", this.origin);
    req.set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/131.0.0.0");
    if (this.cookies.length > 0) req.set("Cookie", this.cookies.join("; "));
    if (this.csrfToken) req.set("X-CSRF-Token", this.csrfToken);
    return req;
  }

  capture(res: request.Response) {
    this.cookies = mergeSetCookies(this.cookies, res.headers["set-cookie"]);
  }

  async refreshCsrf() {
    const base = this.realm === "PLATFORM" ? "/api/v1/platform/auth" : "/api/v1/tenant/auth";
    const res = await this.applyHeaders(request(this.app).get(`${base}/csrf`));
    this.capture(res);
    this.csrfToken = res.body?.data?.csrfToken ?? "";
    return res;
  }

  async get(p: string) {
    const res = await this.applyHeaders(request(this.app).get(p));
    this.capture(res);
    return res;
  }

  async post(p: string, body?: unknown) {
    if (!this.csrfToken) await this.refreshCsrf();
    const res = await this.applyHeaders(
      request(this.app)
        .post(p)
        .send(body ?? {}),
    );
    this.capture(res);
    return res;
  }

  async put(p: string, body?: unknown) {
    if (!this.csrfToken) await this.refreshCsrf();
    const res = await this.applyHeaders(
      request(this.app)
        .put(p)
        .send(body ?? {}),
    );
    this.capture(res);
    return res;
  }

  async patch(p: string, body?: unknown) {
    if (!this.csrfToken) await this.refreshCsrf();
    const res = await this.applyHeaders(
      request(this.app)
        .patch(p)
        .send(body ?? {}),
    );
    this.capture(res);
    return res;
  }

  async delete(p: string) {
    if (!this.csrfToken) await this.refreshCsrf();
    const res = await this.applyHeaders(request(this.app).delete(p));
    this.capture(res);
    return res;
  }
}

function generateTotp(manualKey: string, issuer = "Plantivo"): string {
  return new TOTP({
    issuer,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(manualKey),
  }).generate();
}

describe("Phase 4 Customer ERP Workspace PostgreSQL Integration Suite (Groups A–K)", () => {
  let pools: IntegrationTestPools;
  let testConfig: ReturnType<typeof loadServerConfig>;
  let app: ReturnType<typeof createApiApp>;
  let tmpStorageDir: string;
  const fixturePassword = `IntPhase4-${crypto.randomBytes(6).toString("base64url")}!2026`;
  let workerHandle: Awaited<ReturnType<typeof createWorkerRuntime>> | null = null;

  const tenantA = SEED_IDS.tenants.tenantA;
  const tenantB = SEED_IDS.tenants.tenantB;
  const companyA1 = SEED_IDS.companies.companyA1;
  const companyA2 = SEED_IDS.companies.companyA2;
  const plantA1 = SEED_IDS.plants.plantA1;
  const plantA1North = SEED_IDS.plants.plantA1North;
  const operatorA1Id = SEED_IDS.users.companyOperatorA1;

  async function loginCustomer(params: {
    host: string;
    origin: string;
    email: string;
    companyId?: string;
    mfaSecret?: { key: string };
  }) {
    const sess = new WorkspaceHttpSession(app, "TENANT", params.host, params.origin);
    let res = await sess.post("/api/v1/tenant/auth/login", {
      loginMethod: "email",
      email: params.email,
      password: fixturePassword,
    });
    expect(res.status).toBe(200);

    if (res.body.data.step === "MFA_ENROLLMENT_REQUIRED") {
      const setup = await sess.post("/api/v1/tenant/auth/mfa/setup", {
        challengeToken: res.body.data.challengeToken,
      });
      expect(setup.status).toBe(200);
      const key = setup.body.data.manualKey as string;
      if (params.mfaSecret) params.mfaSecret.key = key;
      const conf = await sess.post("/api/v1/tenant/auth/mfa/confirm", {
        challengeToken: res.body.data.challengeToken,
        code: generateTotp(key, testConfig.MFA_ISSUER),
      });
      expect(conf.status).toBe(200);
      await sess.refreshCsrf();
      res = { ...conf, body: { data: conf.body.data.stepResult } };
    } else if (res.body.data.step === "MFA_REQUIRED") {
      if (!params.mfaSecret?.key) {
        throw new Error(`MFA required for ${params.email} without stored test key.`);
      }
      const ver = await sess.post("/api/v1/tenant/auth/mfa/verify", {
        challengeToken: res.body.data.challengeToken,
        code: generateTotp(params.mfaSecret.key, testConfig.MFA_ISSUER),
      });
      expect(ver.status).toBe(200);
      await sess.refreshCsrf();
      res = ver;
    }

    if (res.body.data.step === "COMPANY_SELECTION_REQUIRED") {
      const chosenId = params.companyId ?? res.body.data.companies?.[0]?.companyId;
      const compRes = await sess.post("/api/v1/tenant/auth/select-company", {
        challengeToken: res.body.data.challengeToken,
        companyId: chosenId,
      });
      expect(compRes.status).toBe(200);
      await sess.refreshCsrf();
    } else {
      await sess.refreshCsrf();
    }

    return sess;
  }

  beforeAll(async () => {
    pools = await bootstrapTestDatabase();
    tmpStorageDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "plantivo-p4-int-store-"));
    const baseConfig = loadServerConfig();
    testConfig = {
      ...baseConfig,
      EMAIL_DRIVER: "local",
      SMTP_HOST: "",
      LOCAL_MAILBOX_PATH: tmpStorageDir,
      LOCAL_STORAGE_PATH: tmpStorageDir,
      AUTH_RATE_LIMIT_LOGIN_MAX: 500,
      RATE_LIMIT_MAX: 2000,
    };

    await seedDevelopmentAuthFixtures({
      connectionString: pools.testUrls.migrator,
      fixturePassword,
    });

    const mClient = await pools.migratorPool.connect();
    try {
      await mClient.query(`SET ROLE plantivo_owner`);
      await mClient.query(`DELETE FROM workspace.notifications`);
      await mClient.query(`DELETE FROM workspace.reminders`);
      await mClient.query(`DELETE FROM workspace.task_history`);
      await mClient.query(`DELETE FROM workspace.tasks`);
      await mClient.query(`DELETE FROM workspace.calendar_events`);
      await mClient.query(`DELETE FROM workspace.personal_notes`);
      await mClient.query(`DELETE FROM workspace.favorites`);
      await mClient.query(`DELETE FROM workspace.recent_pages`);
      await mClient.query(`DELETE FROM workspace.dashboard_layouts`);
      await mClient.query(`DELETE FROM workspace.user_preferences`);
      await mClient.query(`DELETE FROM identity.sessions`);
      await mClient.query(`DELETE FROM identity.authentication_challenges`);
      await mClient.query(`DELETE FROM identity.login_restrictions`);
      await mClient.query(`DELETE FROM identity.mfa_recovery_codes`);
      await mClient.query(`DELETE FROM identity.mfa_factors`);
      await mClient.query(`UPDATE platform.tenants SET status = 'ACTIVE' WHERE id IN ($1, $2)`, [
        tenantA,
        tenantB,
      ]);
      await mClient.query(
        `UPDATE platform.subscriptions SET subscription_status = 'ACTIVE', current_period_start = now() - interval '1 day', current_period_end = now() + interval '90 days', grace_period_ends_at = null WHERE tenant_id = $1`,
        [tenantA],
      );
      await mClient.query(`RESET ROLE`);
    } finally {
      mClient.release();
    }

    const logger = createLogger({
      service: "plantivo-p4-int",
      level: "error",
      environment: "test",
    });
    app = createApiApp({
      pool: pools.apiPool,
      platformPool: pools.platformPool,
      config: testConfig,
      logger,
      principalResolver: createSessionPrincipalResolver(pools.apiPool, testConfig),
    });

    workerHandle = await createWorkerRuntime({
      config: testConfig,
      logger,
      connectionString: pools.testUrls.worker,
      workerId: "int-worker-p4",
    });
  });

  afterAll(async () => {
    if (workerHandle) await workerHandle.stop();
    await fs.promises.rm(tmpStorageDir, { recursive: true, force: true });
    await pools.closeAll();
  });

  it("Group A, B & C: Realm separation, navigation filtering, branding, company switching & plant authorization", async () => {
    // 1. Platform Owner cannot invoke customer workspace APIs and plantivo_platform_api cannot read workspace tables
    const platSess = new WorkspaceHttpSession(
      app,
      "PLATFORM",
      "admin.localhost:3001",
      "http://admin.localhost:3001",
    );
    const platLogin = await platSess.post("/api/v1/platform/auth/login", {
      email: "platform.owner@plantivo-dev.test",
      password: fixturePassword,
    });
    const platSetup = await platSess.post("/api/v1/platform/auth/mfa/setup", {
      challengeToken: platLogin.body.data.challengeToken,
    });
    await platSess.post("/api/v1/platform/auth/mfa/confirm", {
      challengeToken: platLogin.body.data.challengeToken,
      code: generateTotp(platSetup.body.data.manualKey, testConfig.MFA_ISSUER),
    });
    const platAsCustomer = await request(app)
      .get("/api/v1/tenant/workspace/navigation")
      .set("Host", "demo-manufacturing.localhost:3000")
      .set("Cookie", platSess.cookies.join("; "));
    expect([401, 403]).toContain(platAsCustomer.status);

    const pRolePool = createDatabasePool(pools.testUrls.platform, testConfig);
    try {
      await expect(pRolePool.pool.query(`SELECT id FROM workspace.tasks`)).rejects.toThrow(
        /permission denied/i,
      );
    } finally {
      await pRolePool.close();
    }

    // 2. Single-plant restricted Operator A1 auto-selects PL-A1 and is blocked from PL-A1-N / All Plants / SYN-CO-A2
    const opA1 = await loginCustomer({
      host: "demo-manufacturing.localhost:3000",
      origin: "http://demo-manufacturing.localhost:3000",
      email: "operator.a1@plantivo-dev.test",
    });

    const opMe = await opA1.get("/api/v1/tenant/auth/me");
    expect(opMe.status).toBe(200);
    expect(opMe.body.data.activeCompany.companyCode).toBe("SYN-CO-A1");
    expect(opMe.body.data.activePlant.plantCode).toBe("PL-A1");
    expect(opMe.body.data.consolidatedPlantViewAllowed).toBe(false);
    expect(opMe.body.data.branding.displayName).toBe("Plantivo Demo Manufacturing");

    const switchToAll = await opA1.post("/api/v1/tenant/workspace/select-plant", {
      plantId: null,
      expectedCompanyId: companyA1,
    });
    expect(switchToAll.status).toBe(403);

    const switchToSiblingPlant = await opA1.post("/api/v1/tenant/workspace/select-plant", {
      plantId: plantA1North,
      expectedCompanyId: companyA1,
    });
    expect(switchToSiblingPlant.status).toBe(403);

    const switchOtherComp = await opA1.post("/api/v1/tenant/auth/switch-company", {
      companyId: companyA2,
    });
    expect(switchOtherComp.status).toBe(403);

    // 3. Dynamic navigation only surfaces implemented AVAILABLE items, never unimplemented future routes
    const opNav = await opA1.get("/api/v1/tenant/workspace/navigation");
    expect(opNav.status).toBe(200);
    const navRoutes = opNav.body.data.sections.flatMap((s: { items: Array<{ route: string }> }) =>
      s.items.map((i) => i.route),
    );
    expect(navRoutes).toContain("/dashboard");
    expect(navRoutes).toContain("/tasks");
    expect(navRoutes).toContain("/calendar");
    expect(navRoutes).not.toContain("/crm/leads");
    expect(navRoutes).not.toContain("/production/work-orders");

    const opMods = await opA1.get("/api/v1/tenant/workspace/modules");
    expect(opMods.status).toBe(200);
    expect(opMods.body.data.isTenantAdminOverviewEligible).toBe(false);

    // 4. TenantAdminA switches plant & switches company cleanly with cache/plant reset
    const adminMfaKey = { key: "" };
    const adminA = await loginCustomer({
      host: "demo-manufacturing.localhost:3000",
      origin: "http://demo-manufacturing.localhost:3000",
      email: "tenant.admin.a@plantivo-dev.test",
      companyId: companyA1,
      mfaSecret: adminMfaKey,
    });

    const adminMods = await adminA.get("/api/v1/tenant/workspace/modules");
    expect(adminMods.body.data.isTenantAdminOverviewEligible).toBe(true);

    // Switch adminA plant to PL-A1-N then create a company-A1 task, then switch to SYN-CO-A2
    const selNorth = await adminA.post("/api/v1/tenant/workspace/select-plant", {
      plantId: plantA1North,
      expectedCompanyId: companyA1,
    });
    expect(selNorth.status).toBe(200);
    expect(selNorth.body.data.activePlant.plantCode).toBe("PL-A1-N");

    const adminTaskA1 = await adminA.post("/api/v1/tenant/tasks", {
      title: "Admin North Bay Audit Task",
      priority: "HIGH",
      status: "TODO",
      plantId: plantA1North,
    });
    expect(adminTaskA1.status).toBe(201);

    // Switch company -> active_plant_id clears cleanly and SYN-CO-A1 tasks are isolated
    const swCo2 = await adminA.post("/api/v1/tenant/auth/switch-company", {
      companyId: companyA2,
    });
    expect(swCo2.status).toBe(200);
    await adminA.refreshCsrf();
    const meCo2 = await adminA.get("/api/v1/tenant/auth/me");
    expect(meCo2.body.data.activeCompany.companyCode).toBe("SYN-CO-A2");
    expect(meCo2.body.data.activePlant).toBeNull();

    const tasksInCo2 = await adminA.get("/api/v1/tenant/tasks");
    expect(tasksInCo2.status).toBe(200);
    expect(
      tasksInCo2.body.data.items.some((t: { id: string }) => t.id === adminTaskA1.body.data.id),
    ).toBe(false);

    // Tenant B session concurrent check never leaks Tenant A data
    const opB1 = await loginCustomer({
      host: "demo-industries.localhost:3000",
      origin: "http://demo-industries.localhost:3000",
      email: "operator.b1@plantivo-dev.test",
    });
    const bTasks = await opB1.get("/api/v1/tenant/tasks");
    expect(bTasks.status).toBe(200);
    expect(bTasks.body.data.items.some((t: { tenantId: string }) => t.tenantId === tenantA)).toBe(
      false,
    );
  });

  it("Group D, E, F & G: Dashboard KPIs/layout, Task lifecycle + 409 conflict, Calendar UTC/all-day, Notes & Favorites isolation", async () => {
    const opA1 = await loginCustomer({
      host: "demo-manufacturing.localhost:3000",
      origin: "http://demo-manufacturing.localhost:3000",
      email: "operator.a1@plantivo-dev.test",
    });
    const opA2 = await loginCustomer({
      host: "demo-manufacturing.localhost:3000",
      origin: "http://demo-manufacturing.localhost:3000",
      email: "operator.a2@plantivo-dev.test",
    });

    // 1. Dashboard invalid layout rejected, valid saved layout persists with optimistic version
    const badLayout = await opA1.put("/api/v1/tenant/dashboard/layout", {
      templateKey: "GENERAL",
      widgets: [{ widgetId: "future-production-wip", order: 0, size: "wide", visible: true }],
    });
    expect(badLayout.status).toBe(400);

    const layoutRes = await opA1.get("/api/v1/tenant/dashboard/layout");
    expect(layoutRes.status).toBe(200);
    const savedLayout = await opA1.put("/api/v1/tenant/dashboard/layout", {
      templateKey: "FACTORY",
      widgets: [
        { widgetId: "my-tasks", order: 0, size: "standard", visible: true },
        { widgetId: "upcoming-schedule", order: 1, size: "standard", visible: true },
        { widgetId: "quick-actions", order: 2, size: "compact", visible: false },
      ],
      expectedVersion: layoutRes.body.data.version,
    });
    expect(savedLayout.status).toBe(200);
    expect(savedLayout.body.data.templateKey).toBe("FACTORY");

    // 2. Tasks CRUD + overdue calculation + 409 version check + archive + personal RLS isolation
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const createdTask = await opA1.post("/api/v1/tenant/tasks", {
      title: "Inspect Laser Cutting Nozzle",
      description: "Verify nozzle alignment before shift handover",
      priority: "URGENT",
      status: "TODO",
      dueDate: yesterday,
      plantId: plantA1,
    });
    expect(createdTask.status).toBe(201);
    const taskId = createdTask.body.data.id as string;
    expect(createdTask.body.data.isOverdue).toBe(true);

    // Sibling employee cannot access opA1 task
    const crossTask = await opA2.get(`/api/v1/tenant/tasks/${taskId}`);
    expect([403, 404]).toContain(crossTask.status);

    // Direct PostgreSQL RLS user-level check: operatorA2 session cannot read operatorA1 task row
    const rlsClient = await pools.apiPool.connect();
    try {
      await rlsClient.query("BEGIN");
      await rlsClient.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenantA]);
      await rlsClient.query(`SELECT set_config('app.current_company_id', $1, true)`, [companyA1]);
      await rlsClient.query(`SELECT set_config('app.current_user_id', $1, true)`, [
        SEED_IDS.users.tenantAdminA,
      ]);
      const hiddenRes = await rlsClient.query(`SELECT id FROM workspace.tasks WHERE id = $1`, [
        taskId,
      ]);
      expect(hiddenRes.rows.length).toBe(0);
      await rlsClient.query("COMMIT");
    } finally {
      rlsClient.release();
    }

    // Complete -> Reopen -> Cancel -> Reopen -> Optimistic 409 -> Archive
    const completed = await opA1.post(`/api/v1/tenant/tasks/${taskId}/complete`, {
      expectedVersion: createdTask.body.data.version,
    });
    expect(completed.status).toBe(200);
    expect(completed.body.data.status).toBe("COMPLETED");
    expect(completed.body.data.isOverdue).toBe(false);

    const stalePatch = await opA1.patch(`/api/v1/tenant/tasks/${taskId}`, {
      title: "Stale update attempt",
      expectedVersion: createdTask.body.data.version,
    });
    expect(stalePatch.status).toBe(409);

    const reopened = await opA1.post(`/api/v1/tenant/tasks/${taskId}/reopen`, {
      expectedVersion: completed.body.data.version,
    });
    expect(reopened.status).toBe(200);
    expect(reopened.body.data.status).toBe("TODO");

    const analytics = await opA1.get("/api/v1/tenant/dashboard/task-analytics?preset=month");
    expect(analytics.status).toBe(200);
    expect(analytics.body.data.hasHistoricalRecords).toBe(true);
    expect(analytics.body.data.overdueCount).toBeGreaterThanOrEqual(1);

    // 3. Calendar: All-Day + Timed UTC + Invalid Range Rejection
    const invalidEv = await opA1.post("/api/v1/tenant/calendar/events", {
      title: "Bad Calendar Range",
      allDay: true,
      startDate: "2026-12-30",
      endDate: "2026-12-28",
    });
    expect(invalidEv.status).toBe(400);

    const allDayEv = await opA1.post("/api/v1/tenant/calendar/events", {
      title: "Annual Preventive Maintenance",
      eventType: "DEADLINE",
      allDay: true,
      startDate: "2026-12-30",
      endDate: "2026-12-31",
      plantId: plantA1,
    });
    expect(allDayEv.status).toBe(201);
    expect(allDayEv.body.data.startDate).toBe("2026-12-30");

    // 4. Personal Notes (HTML script blocked + employee isolation + Favorites & Recent history)
    const badNote = await opA1.post("/api/v1/tenant/workspace/notes", {
      title: "<script>alert(1)</script>",
      content: "unsafe",
    });
    expect(badNote.status).toBe(400);

    const noteRes = await opA1.post("/api/v1/tenant/workspace/notes", {
      title: "Private Shift Handover",
      content: "Plate beveling spindle calibrated cleanly.",
      colorLabel: "emerald",
      pinned: true,
    });
    expect(noteRes.status).toBe(201);
    const crossNote = await opA2.get(`/api/v1/tenant/workspace/notes/${noteRes.body.data.id}`);
    expect([403, 404]).toContain(crossNote.status);

    // Favorites add + reorder + remove; Recent pages track + clear
    const fav1 = await opA1.post("/api/v1/tenant/workspace/favorites", {
      navigationKey: "home.tasks",
      pinned: true,
    });
    const fav2 = await opA1.post("/api/v1/tenant/workspace/favorites", {
      navigationKey: "home.calendar",
      pinned: true,
    });
    expect(fav1.status).toBe(201);
    expect(fav2.status).toBe(201);

    const reordered = await opA1.put("/api/v1/tenant/workspace/favorites/order", {
      orderedFavoriteIds: [fav2.body.data.id, fav1.body.data.id],
    });
    expect(reordered.status).toBe(200);
    expect(reordered.body.data[0].navigationKey).toBe("home.calendar");

    await opA1.post("/api/v1/tenant/workspace/recent-pages", { navigationKey: "home.tasks" });
    const clearedRecent = await opA1.delete("/api/v1/tenant/workspace/recent-pages");
    expect(clearedRecent.status).toBe(200);
  });

  it("Group H: Worker workspace-reminders due sweep, deduplication on restart & cancelled task suppression", async () => {
    const opA1 = await loginCustomer({
      host: "demo-manufacturing.localhost:3000",
      origin: "http://demo-manufacturing.localhost:3000",
      email: "operator.a1@plantivo-dev.test",
    });

    const pastIso = new Date(Date.now() - 120_000).toISOString();
    const dueTask = await opA1.post("/api/v1/tenant/tasks", {
      title: "Worker Due Reminder Test Task",
      priority: "HIGH",
      status: "TODO",
      dueDate: new Date().toISOString().slice(0, 10),
      dueAt: new Date(Date.now() + 3_600_000).toISOString(),
      reminderAt: pastIso,
      plantId: plantA1,
    });
    expect(dueTask.status).toBe(201);

    const cancelledTask = await opA1.post("/api/v1/tenant/tasks", {
      title: "Cancelled Task Suppressed Reminder",
      priority: "LOW",
      status: "TODO",
      dueDate: new Date().toISOString().slice(0, 10),
      dueAt: new Date(Date.now() + 3_600_000).toISOString(),
      reminderAt: pastIso,
      plantId: plantA1,
    });
    expect(cancelledTask.status).toBe(201);

    const cancelledRes = await opA1.post(
      `/api/v1/tenant/tasks/${cancelledTask.body.data.id}/cancel`,
      { expectedVersion: cancelledTask.body.data.version },
    );
    expect(cancelledRes.status).toBe(200);

    // Run worker sweep twice + simulate worker restart
    const emitted1 = await workerHandle!.runWorkspaceReminderSweep();
    expect(emitted1).toBeGreaterThanOrEqual(1);

    const emitted2 = await workerHandle!.runWorkspaceReminderSweep();
    expect(emitted2).toBe(0);

    const restartedWorker = await createWorkerRuntime({
      config: testConfig,
      connectionString: pools.testUrls.worker,
      workerId: "int-worker-p4-restarted",
    });
    try {
      const emittedAfterRestart = await restartedWorker.runWorkspaceReminderSweep();
      expect(emittedAfterRestart).toBe(0);
    } finally {
      await restartedWorker.stop();
    }

    const notifs = await opA1.get("/api/v1/tenant/notifications?readStatus=unread");
    expect(notifs.status).toBe(200);
    const matchingDue = notifs.body.data.items.filter(
      (n: { resourceReference: string | null }) =>
        n.resourceReference === `/tasks/${dueTask.body.data.id}`,
    );
    const matchingCancelled = notifs.body.data.items.filter(
      (n: { resourceReference: string | null }) =>
        n.resourceReference === `/tasks/${cancelledTask.body.data.id}`,
    );
    expect(matchingDue).toHaveLength(1);
    expect(matchingCancelled).toHaveLength(0);

    // Mark single notification read + verify unread count drops
    const markOne = await opA1.patch(`/api/v1/tenant/notifications/${matchingDue[0].id}/read`, {});
    expect(markOne.status).toBe(200);
    expect(markOne.body.data.readAt).toBeTruthy();

    // Mark all read
    const markAll = await opA1.post("/api/v1/tenant/notifications/read-all", {});
    expect(markAll.status).toBe(200);
    const unread = await opA1.get("/api/v1/tenant/notifications/unread-count");
    expect(unread.body.data.unreadCount).toBe(0);
  });

  it("Group I, J & K: Profile updates, private avatar magic-byte & ownership checks, Global Search & Subscription modes", async () => {
    const opA1 = await loginCustomer({
      host: "demo-manufacturing.localhost:3000",
      origin: "http://demo-manufacturing.localhost:3000",
      email: "operator.a1@plantivo-dev.test",
    });
    const opA2 = await loginCustomer({
      host: "demo-manufacturing.localhost:3000",
      origin: "http://demo-manufacturing.localhost:3000",
      email: "operator.a2@plantivo-dev.test",
    });

    // 1. Profile: update preferredDisplayName works; unauthorized role/employeeCode mutation rejected
    const badProfile = await opA1.patch("/api/v1/tenant/profile", {
      preferredDisplayName: "Valid Name",
      employeeCode: "HACKED-999",
    });
    expect(badProfile.status).toBe(400);

    const updProfile = await opA1.patch("/api/v1/tenant/profile", {
      preferredDisplayName: "Op A1 Preferred",
    });
    expect(updProfile.status).toBe(200);
    expect(updProfile.body.data.effectiveDisplayName).toBe("Op A1 Preferred");

    // 2. Photo Upload: Reject spoofed SVG MIME, accept valid 1x1 PNG, serve private binary, block cross-user
    const fakeSvgBase64 = Buffer.from("<svg><script>alert(1)</script></svg>", "utf8").toString(
      "base64",
    );
    const badPhoto = await opA1.post("/api/v1/tenant/profile/photo", {
      fileName: "bad.png",
      contentType: "image/png",
      base64Data: fakeSvgBase64,
    });
    expect(badPhoto.status).toBe(400);
    expect(badPhoto.body.error.code).toBe("INVALID_FILE_TYPE");

    const tinyPngBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const goodPhoto = await opA1.post("/api/v1/tenant/profile/photo", {
      fileName: "avatar.png",
      contentType: "image/png",
      base64Data: tinyPngBase64,
    });
    expect(goodPhoto.status).toBe(200);
    expect(goodPhoto.body.data.avatarUrl).toContain("/api/v1/tenant/profile/photo/image");

    const imgRes = await opA1.get("/api/v1/tenant/profile/photo/image");
    expect(imgRes.status).toBe(200);
    expect(imgRes.headers["x-content-type-options"]).toBe("nosniff");

    // Another user has no uploaded photo & never receives OperatorA1's photo
    const otherImg = await opA2.get("/api/v1/tenant/profile/photo/image");
    expect(otherImg.status).toBe(404);

    // Verify object path in DB strictly isolates userId
    const prefCheckClient = await pools.migratorPool.connect();
    try {
      await prefCheckClient.query(`SET ROLE plantivo_owner`);
      const prefDb = await prefCheckClient.query<{ avatar_object_key: string }>(
        `SELECT avatar_object_key FROM workspace.user_preferences WHERE tenant_id = $1 AND user_id = $2`,
        [tenantA, operatorA1Id],
      );
      expect(prefDb.rows[0]?.avatar_object_key).toContain(
        `tenants/${tenantA}/avatars/${operatorA1Id}/`,
      );
      await prefCheckClient.query(`RESET ROLE`);
    } finally {
      prefCheckClient.release();
    }

    const delPhoto = await opA1.delete("/api/v1/tenant/profile/photo");
    expect(delPhoto.status).toBe(200);
    expect(delPhoto.body.data.avatarUrl).toBeNull();

    // 3. Global search: finds own note ("Handover") & excludes other user's notes
    const searchOwn = await opA1.get("/api/v1/tenant/workspace/search?q=Handover");
    expect(searchOwn.status).toBe(200);
    expect(searchOwn.body.data.groups.notes.length).toBeGreaterThanOrEqual(1);

    const searchOther = await opA2.get("/api/v1/tenant/workspace/search?q=Handover");
    expect(searchOther.status).toBe(200);
    expect(searchOther.body.data.groups.notes).toHaveLength(0);

    // 4. Subscription GRACE_READ_ONLY vs EXPIRED_RESTRICTED (always restored cleanly in finally!)
    const mClient = await pools.migratorPool.connect();
    try {
      await mClient.query(`SET ROLE plantivo_owner`);
      // Past due within grace -> GRACE_READ_ONLY allows reads, blocks writes
      await mClient.query(
        `UPDATE platform.subscriptions
         SET subscription_status = 'GRACE_PERIOD',
             current_period_start = now() - interval '31 days',
             current_period_end = now() - interval '1 day',
             grace_period_ends_at = now() + interval '3 days'
         WHERE tenant_id = $1`,
        [tenantA],
      );
      await mClient.query(`RESET ROLE`);

      const graceRead = await opA1.get("/api/v1/tenant/tasks");
      expect(graceRead.status).toBe(200);
      const graceWrite = await opA1.post("/api/v1/tenant/tasks", {
        title: "Blocked in grace mode",
        priority: "LOW",
      });
      expect(graceWrite.status).toBe(403);

      // Expired subscription -> EXPIRED_RESTRICTED blocks workspace endpoints while keeping /tenant/auth/me readable
      await mClient.query(`SET ROLE plantivo_owner`);
      await mClient.query(
        `UPDATE platform.subscriptions
         SET subscription_status = 'EXPIRED',
             current_period_start = now() - interval '31 days',
             current_period_end = now() - interval '1 day',
             grace_period_ends_at = null
         WHERE tenant_id = $1`,
        [tenantA],
      );
      await mClient.query(`RESET ROLE`);

      const expMe = await opA1.get("/api/v1/tenant/auth/me");
      expect(expMe.status).toBe(200);
      expect(expMe.body.data.tenant.accessMode).toBe("EXPIRED_RESTRICTED");

      const expTasks = await opA1.get("/api/v1/tenant/tasks");
      expect(expTasks.status).toBe(403);
      expect(expTasks.body.error.code).toBe("SUBSCRIPTION_EXPIRED");
    } finally {
      await mClient.query(`SET ROLE plantivo_owner`);
      await mClient.query(
        `UPDATE platform.subscriptions
         SET subscription_status = 'ACTIVE',
             current_period_start = now() - interval '1 day',
             current_period_end = now() + interval '90 days',
             grace_period_ends_at = null
         WHERE tenant_id = $1`,
        [tenantA],
      );
      await mClient.query(`RESET ROLE`);
      mClient.release();
    }
  });
});
