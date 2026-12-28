import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { loadDotEnvIfPresent, loadServerConfig } from "@plantivo/config/server";
import { expect, test, type Page } from "@playwright/test";
import { Secret, TOTP } from "otpauth";
import { Pool } from "pg";

import { e2eAdminUrl, e2eTenantUrl } from "./e2e-env.js";

loadDotEnvIfPresent();

const SEED_TENANT_A = "10000000-0000-4000-8000-000000000001";
const SEED_TENANT_B = "10000000-0000-4000-8000-000000000002";

const screenshotDir = process.env["E2E_SCREENSHOT_DIR"] || "";

async function capture(page: Page, fileName: string, fullPage = true) {
  if (!screenshotDir) return;
  fs.mkdirSync(screenshotDir, { recursive: true });
  await page.screenshot({ path: path.join(screenshotDir, fileName), fullPage });
}

function generateTotp(manualKey: string, issuer = "Plantivo", offsetSteps = 0): string {
  return new TOTP({
    issuer,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(manualKey),
  }).generate({ timestamp: Date.now() + offsetSteps * 30_000 });
}

async function fillOtpDigits(page: Page, code: string) {
  for (let i = 0; i < 6; i += 1) {
    await page.getByLabel(`Verification digit ${i + 1}`).fill(code[i] ?? "");
  }
}

async function assertNoHorizontalOverflow(page: Page) {
  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(hasOverflow).toBe(false);
}

test.describe("Phase 4 End-to-End Customer ERP Workspace Suite (Scenarios 1–10)", () => {
  const cfg = loadServerConfig();
  const dbUrl = cfg.MIGRATION_DATABASE_URL;
  const e2ePassphrase = `E2eWorkspace-${crypto.randomBytes(8).toString("base64url")}!2026`;

  let adminAMfaKey = "";
  const adminARecoveryCodes: string[] = [];
  let ownerMfaKey = "";

  test.beforeAll(async () => {
    execFileSync("pnpm", ["auth:seed:dev"], {
      env: { ...process.env, DEV_FIXTURE_PASSWORD: e2ePassphrase },
      stdio: "pipe",
    });

    const pool = new Pool({ connectionString: dbUrl, max: 1 });
    const client = await pool.connect();
    try {
      await client.query(`SET ROLE plantivo_owner`);
      await client.query(`DELETE FROM workspace.notifications`);
      await client.query(`DELETE FROM workspace.reminders`);
      await client.query(`DELETE FROM workspace.task_history`);
      await client.query(`DELETE FROM workspace.tasks`);
      await client.query(`DELETE FROM workspace.calendar_events`);
      await client.query(`DELETE FROM workspace.personal_notes`);
      await client.query(`DELETE FROM workspace.favorites`);
      await client.query(`DELETE FROM workspace.recent_pages`);
      await client.query(`DELETE FROM workspace.dashboard_layouts`);
      await client.query(`DELETE FROM workspace.user_preferences`);
      await client.query(`DELETE FROM identity.sessions`);
      await client.query(`DELETE FROM identity.authentication_challenges`);
      await client.query(`DELETE FROM identity.login_restrictions`);
      await client.query(`DELETE FROM identity.mfa_recovery_codes`);
      await client.query(`DELETE FROM identity.mfa_factors`);
      await client.query(`UPDATE platform.tenants SET status = 'ACTIVE' WHERE id IN ($1, $2)`, [
        SEED_TENANT_A,
        SEED_TENANT_B,
      ]);
      await client.query(
        `UPDATE platform.subscriptions
         SET subscription_status = 'ACTIVE',
             current_period_start = now() - interval '1 day',
             current_period_end = now() + interval '90 days',
             grace_period_ends_at = null
         WHERE tenant_id IN ($1, $2)`,
        [SEED_TENANT_A, SEED_TENANT_B],
      );
      await client.query(`RESET ROLE`);
    } finally {
      client.release();
      await pool.end();
    }
  });

  test.afterAll(async () => {
    const pool = new Pool({ connectionString: dbUrl, max: 1 });
    const client = await pool.connect();
    try {
      await client.query(`SET ROLE plantivo_owner`);
      await client.query(`UPDATE platform.tenants SET status = 'ACTIVE' WHERE id IN ($1, $2)`, [
        SEED_TENANT_A,
        SEED_TENANT_B,
      ]);
      await client.query(
        `UPDATE platform.subscriptions
         SET subscription_status = 'ACTIVE',
             current_period_start = now() - interval '1 day',
             current_period_end = now() + interval '90 days',
             grace_period_ends_at = null
         WHERE tenant_id IN ($1, $2)`,
        [SEED_TENANT_A, SEED_TENANT_B],
      );
      await client.query(
        `DELETE FROM platform.tenant_entitlements
         WHERE tenant_id = $1 AND module_id IN (SELECT id FROM platform.modules WHERE module_code = 'HRMS')`,
        [SEED_TENANT_A],
      );
      await client.query(`RESET ROLE`);
    } finally {
      client.release();
      await pool.end();
    }
  });

  async function signInCustomer(
    page: Page,
    params: { host: string; email: string; companyCode?: string },
  ) {
    await page.goto(e2eTenantUrl(params.host.replace(/\.localhost$/, ""), "/login"), {
      waitUntil: "networkidle",
    });
    await page.getByTestId("input-email").fill(params.email);
    await page.getByTestId("input-password").fill(e2ePassphrase);
    await page.getByTestId("signin-submit-btn").click();
    await page.waitForURL(/\/(auth\/mfa\/(setup|verify)|select-company|dashboard)/, {
      timeout: 20000,
    });

    if (page.url().includes("/auth/mfa/setup")) {
      await page.getByTestId("mfa-reveal-secret-btn").click();
      adminAMfaKey = (await page.getByTestId("mfa-manual-key").textContent())?.trim() ?? "";
      await fillOtpDigits(page, generateTotp(adminAMfaKey, cfg.MFA_ISSUER));
      await page.getByTestId("mfa-confirm-submit-btn").click();
      await expect(page.getByTestId("recovery-codes-grid")).toBeVisible();
      const codes = await page.getByTestId("recovery-codes-grid").locator("code").allTextContents();
      adminARecoveryCodes.push(...codes.map((c) => c.trim()).filter(Boolean));
      await page.getByLabel("I have saved these recovery codes in a secure location.").check();
      await page.getByTestId("mfa-enrollment-continue-btn").click();
      await page.waitForURL(/\/(select-company|dashboard)/, { timeout: 15000 });
    } else if (page.url().includes("/auth/mfa/verify")) {
      let verified = false;
      for (const offset of [0, 1]) {
        await fillOtpDigits(page, generateTotp(adminAMfaKey, cfg.MFA_ISSUER, offset));
        await page.getByTestId("mfa-verify-submit-btn").click();
        try {
          await page.waitForURL(/\/(select-company|dashboard)/, { timeout: 4000 });
          verified = true;
          break;
        } catch {
          // Retry with adjacent valid TOTP step or single-use recovery code
        }
      }
      if (!verified && adminARecoveryCodes.length > 0) {
        const rc = adminARecoveryCodes.shift()!;
        await page.getByTestId("use-recovery-code-link").click();
        await page.waitForURL("**/auth/mfa/recovery", { timeout: 10000 });
        await page.getByTestId("recovery-code-input").fill(rc);
        await page.getByTestId("recovery-submit-btn").click();
        await page.waitForURL(/\/(select-company|dashboard)/, { timeout: 15000 });
      }
    }

    if (page.url().includes("/select-company")) {
      await page.getByTestId(`company-card-${params.companyCode ?? "SYN-CO-A1"}`).click();
      await page.waitForURL("**/dashboard", { timeout: 15000 });
    }
    await expect(page.getByTestId("dashboard-heading")).toBeVisible({ timeout: 15000 });
  }

  test("Scenario 1, 7, 8 & 9: Tenant Admin dashboard, sidebar, plant selector, company switching, responsive viewports & dark mode", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const pageErrors: string[] = [];
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => pageErrors.push(e.message));

    try {
      await signInCustomer(page, {
        host: "demo-manufacturing.localhost",
        email: "tenant.admin.a@plantivo-dev.test",
        companyCode: "SYN-CO-A1",
      });

      await expect(page.getByTestId("dashboard-heading")).toContainText(
        "Plantivo Demo Manufacturing",
      );
      await expect(page.getByTestId("dashboard-company-code")).toContainText("SYN-CO-A1");
      await capture(page, "p4-01-dashboard-desktop.png");
      await capture(page, "p4-33-tenant-a-branded-workspace.png");
      await capture(page, "p4-05-sidebar-expanded.png");

      // Create private note in SYN-CO-A1 before switching companies (Scenario 7 isolation check)
      await page.goto(e2eTenantUrl("demo-manufacturing", "/workspace/notes"), {
        waitUntil: "networkidle",
      });
      await page.getByTestId("new-note-btn").click();
      await page.getByTestId("note-title-input").fill("Company A1 Confidential Memo");
      await page.getByTestId("note-content-input").fill("Scoped to SYN-CO-A1 only");
      await page.getByTestId("note-save-btn").click();
      await expect(page.getByText("Company A1 Confidential Memo")).toBeVisible();

      // Return to Dashboard & test sidebar collapse
      await page.goto(e2eTenantUrl("demo-manufacturing", "/dashboard"), {
        waitUntil: "networkidle",
      });
      await page.getByTestId("sidebar-collapse-btn").click();
      await capture(page, "p4-06-sidebar-collapsed.png");
      await page.getByTestId("sidebar-collapse-btn").click();

      // Plant Selector dropdown
      await page.getByTestId("plant-switcher-trigger").click();
      await expect(page.getByTestId("select-plant-PL-A1-N")).toBeVisible();
      await capture(page, "p4-09-plant-selector.png");
      await page.getByTestId("select-plant-PL-A1-N").click();
      await expect(page.getByTestId("active-plant-label")).toContainText("Plant A1 North Bay");

      // Dark mode toggle on Dashboard
      await page.getByTestId("workspace-theme-toggle-btn").click();
      await expect(page.locator("html")).toHaveClass(/dark/);
      await expect(page.getByTestId("kpi-open-tasks")).toHaveCSS(
        "background-color",
        "rgb(19, 33, 38)",
      );
      await page.waitForTimeout(250);
      await capture(page, "p4-02-dashboard-dark-mode.png");
      await page.getByTestId("workspace-theme-toggle-btn").click();

      // Module Launcher (27 modules, admin overview eligible)
      await page.goto(e2eTenantUrl("demo-manufacturing", "/workspace/modules"), {
        waitUntil: "networkidle",
      });
      await expect(page.getByTestId("module-launcher-heading")).toBeVisible();
      await capture(page, "p4-10-module-launcher.png");

      // Responsive viewports matrix (Scenario 8 & Section 39)
      await page.goto(e2eTenantUrl("demo-manufacturing", "/dashboard"), {
        waitUntil: "networkidle",
      });
      for (const vp of [
        { width: 1920, height: 1080 },
        { width: 1366, height: 768 },
        { width: 1024, height: 768 },
        { width: 768, height: 1024 },
        { width: 390, height: 844 },
        { width: 360, height: 800 },
      ]) {
        await page.setViewportSize(vp);
        await page.waitForTimeout(150);
        await assertNoHorizontalOverflow(page);
        if (vp.width === 768) {
          await capture(page, "p4-03-dashboard-tablet.png");
        } else if (vp.width === 390) {
          await capture(page, "p4-04-dashboard-mobile.png");
          await page.getByTestId("mobile-nav-open-btn").click();
          await expect(page.getByTestId("workspace-mobile-drawer")).toBeVisible();
          await capture(page, "p4-07-mobile-sidebar.png");
          await page.keyboard.press("Escape");
        }
      }

      // Restore desktop & verify Company Switcher -> SYN-CO-A2 empties SYN-CO-A1 data
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.getByTestId("company-switcher-trigger").click();
      await expect(page.getByTestId("switch-company-SYN-CO-A2")).toBeVisible();
      await capture(page, "p4-08-company-switcher.png");
      await page.getByTestId("switch-company-SYN-CO-A2").click();
      await expect(page.getByTestId("dashboard-company-code")).toContainText("SYN-CO-A2", {
        timeout: 15000,
      });
      await expect(page.getByText("No active personal tasks")).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId("kpi-open-tasks")).toContainText("0");
      await capture(page, "p4-31-empty-dashboard-state.png");

      await page.goto(e2eTenantUrl("demo-manufacturing", "/workspace/notes"), {
        waitUntil: "networkidle",
      });
      await expect(page.getByText("Company A1 Confidential Memo")).toHaveCount(0);

      expect(pageErrors).toEqual([]);
    } finally {
      await ctx.close();
    }
  });

  test("Scenario 2, 3, 4 & 5: Employee tasks, Kanban, calendar, reminders, notifications, notes isolation, favorites, search, profile, preferences, security & help", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const pageErrors: string[] = [];
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => pageErrors.push(e.message));

    try {
      // Restricted single-plant employee Operator A1
      await signInCustomer(page, {
        host: "demo-manufacturing.localhost",
        email: "operator.a1@plantivo-dev.test",
      });

      await expect(page.getByTestId("plant-switcher-trigger")).toHaveCount(0);
      await expect(page.getByTestId("dashboard-plant-badge")).toContainText("PL-A1");
      await capture(page, "p4-32-restricted-employee-view.png");

      // Quick Actions Menu
      await page.getByTestId("quick-actions-trigger").click();
      await expect(page.getByTestId("quick-action-quick-new_task")).toBeVisible();
      await capture(page, "p4-13-quick-actions.png");
      await page.keyboard.press("Escape");

      // My Workspace
      await page.goto(e2eTenantUrl("demo-manufacturing", "/workspace"), {
        waitUntil: "networkidle",
      });
      await expect(page.getByTestId("my-workspace-heading")).toBeVisible();
      await capture(page, "p4-14-my-workspace.png");

      // Create Task Form & Task Detail
      await page.goto(e2eTenantUrl("demo-manufacturing", "/tasks/new"), {
        waitUntil: "networkidle",
      });
      const todayYmd = new Date().toISOString().slice(0, 10);
      await page.getByTestId("task-title-input").fill("Inspect Weld Seam Fixture");
      await page.getByTestId("task-description-input").fill("Verify calibration tag on Bay 2");
      await page.getByTestId("task-priority-select").selectOption("HIGH");
      await page.getByTestId("task-due-date-input").fill(todayYmd);
      await capture(page, "p4-17-task-create-form.png");
      await page.getByTestId("task-submit-btn").click();
      await page.waitForURL(/\/tasks\/[0-9a-f-]{36}$/, { timeout: 15000 });
      const createdTaskId = page.url().split("/").pop()!;
      await expect(page.getByRole("heading", { name: "Inspect Weld Seam Fixture" })).toBeVisible({
        timeout: 10000,
      });
      await capture(page, "p4-18-task-details.png");

      // Task List & Kanban Board
      await page.goto(e2eTenantUrl("demo-manufacturing", "/tasks"), {
        waitUntil: "networkidle",
      });
      await expect(page.getByText("Inspect Weld Seam Fixture")).toBeVisible();
      await capture(page, "p4-15-task-list.png");

      await page.getByTestId("task-view-kanban").click();
      await expect(page.getByTestId("tasks-kanban-board")).toBeVisible();
      await page.getByTestId(`kanban-move-${createdTaskId}`).selectOption("COMPLETED");
      await expect(page.getByTestId(`kanban-move-${createdTaskId}`)).toHaveValue("COMPLETED");
      await capture(page, "p4-16-task-kanban.png");

      // Calendar Monthly, Weekly & Create Event Drawer + Reminder Notification sweep
      await page.goto(e2eTenantUrl("demo-manufacturing", "/calendar"), {
        waitUntil: "networkidle",
      });
      await page.getByTestId("new-event-btn").click();
      await page.getByTestId("calendar-event-title-input").fill("Morning Shop Floor Sync");
      await page.getByTestId("calendar-all-day-switch").click();
      await page.getByTestId("calendar-start-date-input").fill(todayYmd);
      await page.getByTestId("calendar-end-date-input").fill(todayYmd);
      await capture(page, "p4-21-calendar-event-form.png");
      await page.getByTestId("calendar-save-event-btn").click();
      await expect(page.getByText("Morning Shop Floor Sync")).toBeVisible();
      await capture(page, "p4-19-calendar-monthly.png");

      await page.getByTestId("calendar-view-week").click();
      await capture(page, "p4-20-calendar-weekly.png");

      // Seed a past due reminder in DB for operatorA1 and trigger Worker Reminder Sweep
      const remPool = new Pool({ connectionString: dbUrl, max: 1 });
      const remClient = await remPool.connect();
      try {
        await remClient.query(`SET ROLE plantivo_owner`);
        await remClient.query(
          `INSERT INTO workspace.reminders (tenant_id, company_id, recipient_user_id, task_id, scheduled_at, status, deduplication_key)
           SELECT tenant_id, company_id, owner_user_id, id, now() - interval '2 minutes', 'PENDING', 'e2e-rem-' || id::text
           FROM workspace.tasks WHERE owner_user_id = '40000000-0000-4000-8000-000000000002'
           ON CONFLICT DO NOTHING`,
        );
        // Reopen task or ensure due reminder targets a fresh open task
        const openTaskRes = await remClient.query<{ id: string }>(
          `INSERT INTO workspace.tasks (tenant_id, company_id, plant_id, owner_user_id, created_by, title, priority, status, due_date, reminder_at)
           VALUES ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '22000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000002', 'Confirm Ultrasonic Test Batch', 'URGENT', 'TODO', CURRENT_DATE, now() - interval '1 minute')
           RETURNING id`,
        );
        const openId = openTaskRes.rows[0]!.id;
        await remClient.query(
          `INSERT INTO workspace.reminders (tenant_id, company_id, recipient_user_id, task_id, scheduled_at, status, deduplication_key)
           VALUES ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002', $1::uuid, now() - interval '1 minute', 'PENDING', 'e2e-rem-open-' || $2::text)`,
          [openId, openId],
        );
        await remClient.query(`RESET ROLE`);
      } finally {
        remClient.release();
        await remPool.end();
      }

      const workerSweepPool = new Pool({ connectionString: cfg.WORKER_DATABASE_URL, max: 1 });
      try {
        const sweepRes = await workerSweepPool.query<{ emitted: number }>(
          `SELECT workspace.process_due_workspace_reminders_sweep() AS emitted`,
        );
        expect(Number(sweepRes.rows[0]?.emitted ?? 0)).toBeGreaterThanOrEqual(1);
      } finally {
        await workerSweepPool.end();
      }

      // Reload & inspect Notification Dropdown + Notification Centre
      await page.goto(e2eTenantUrl("demo-manufacturing", "/dashboard"), {
        waitUntil: "networkidle",
      });
      await expect(page.getByTestId("workspace-notification-badge")).toBeVisible({
        timeout: 10000,
      });
      await page.getByTestId("workspace-notification-bell").click();
      await capture(page, "p4-25-notification-dropdown.png");
      await page.goto(e2eTenantUrl("demo-manufacturing", "/notifications"), {
        waitUntil: "networkidle",
      });
      await expect(page.getByTestId("notifications-list")).toBeVisible();
      await capture(page, "p4-26-notification-centre.png");
      await page.getByTestId("notifications-mark-all-read").click();
      await expect(page.getByTestId("notifications-mark-all-read")).toBeDisabled();

      // Personal Notes
      await page.goto(e2eTenantUrl("demo-manufacturing", "/workspace/notes"), {
        waitUntil: "networkidle",
      });
      await page.getByTestId("new-note-btn").click();
      await page.getByTestId("note-title-input").fill("Private Operator Shift Memo");
      await page.getByTestId("note-content-input").fill("Keep torque wrench at 120 Nm.");
      await page.getByTestId("note-save-btn").click();
      await expect(page.getByText("Private Operator Shift Memo")).toBeVisible();
      await capture(page, "p4-22-personal-notes.png");

      // Favorites
      await page.goto(e2eTenantUrl("demo-manufacturing", "/favorites"), {
        waitUntil: "networkidle",
      });
      await page.getByTestId("add-favorite-select").selectOption("home.tasks");
      await page.getByTestId("add-favorite-submit").click();
      await expect(page.getByTestId("favorite-row-home.tasks")).toBeVisible();
      await capture(page, "p4-23-favorites.png");

      // Activity History
      await page.goto(e2eTenantUrl("demo-manufacturing", "/activity"), {
        waitUntil: "networkidle",
      });
      await expect(page.getByTestId("activity-timeline-card")).toBeVisible();
      await capture(page, "p4-24-recent-activity.png");

      // Global Search Command Palette (Ctrl+K)
      await page.keyboard.press("ControlOrMeta+k");
      await expect(page.getByTestId("workspace-command-palette-dialog")).toBeVisible();
      await page.getByTestId("workspace-command-palette-input").fill("Weld");
      await expect(
        page.getByTestId("workspace-command-palette-dialog").getByText("Quick Actions"),
      ).toHaveCount(0);
      await expect(
        page
          .getByTestId("workspace-command-palette-dialog")
          .getByText("Inspect Weld Seam Fixture"),
      ).toBeVisible({ timeout: 10000 });
      await capture(page, "p4-12-global-search.png", false);
      await page.keyboard.press("Escape");

      // Dashboard Customization & Persistence across browser reload (Scenario 5)
      await page.goto(e2eTenantUrl("demo-manufacturing", "/dashboard"), {
        waitUntil: "networkidle",
      });
      await page.getByTestId("customize-dashboard-btn").click();
      await expect(page.getByTestId("save-dashboard-layout-btn")).toBeVisible();
      await page.getByTestId("widget-toggle-favorites").click();
      await capture(page, "p4-11-dashboard-customization.png", false);
      await page.getByTestId("save-dashboard-layout-btn").click();
      await page.reload({ waitUntil: "networkidle" });
      await expect(page.getByTestId("widget-favorites")).toHaveCount(0);

      // Profile & Photo Upload
      await page.goto(e2eTenantUrl("demo-manufacturing", "/profile"), {
        waitUntil: "networkidle",
      });
      const tinyPng = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        "base64",
      );
      await page.getByTestId("profile-photo-upload").setInputFiles({
        name: "operator-avatar.png",
        mimeType: "image/png",
        buffer: tinyPng,
      });
      await expect(page.getByText("Profile photograph updated.")).toBeVisible({ timeout: 10000 });
      await page.getByTestId("preferred-display-name-input").fill("Operator A1 Workspace");
      await page.getByTestId("profile-save-btn").click();
      await expect(page.getByText("Preferred workspace display name updated.")).toBeVisible();
      await capture(page, "p4-27-user-profile.png");

      // User Preferences (Persistence + Reset)
      await page.goto(e2eTenantUrl("demo-manufacturing", "/settings/preferences"), {
        waitUntil: "networkidle",
      });
      await page.getByLabel("Compact (High-Density Tables)").check();
      await page.getByTestId("preferences-save-btn").click();
      await expect(page.getByText("Workspace preferences saved.")).toBeVisible();
      await capture(page, "p4-28-user-preferences.png");
      await page.reload({ waitUntil: "networkidle" });
      expect(await page.evaluate(() => document.documentElement.dataset["density"])).toBe(
        "compact",
      );

      // Account Security & Help Centre
      await page.goto(e2eTenantUrl("demo-manufacturing", "/settings/security"), {
        waitUntil: "networkidle",
      });
      await expect(page.getByTestId("change-password-btn")).toBeVisible();
      await capture(page, "p4-29-account-security.png");

      await page.goto(e2eTenantUrl("demo-manufacturing", "/help"), {
        waitUntil: "networkidle",
      });
      await expect(page.getByTestId("help-article-list")).toBeVisible();
      await page.getByTestId("help-article-btn-selecting-plant").click();
      await expect(page.getByTestId("help-article-detail")).toContainText("Authorized Plant");
      await capture(page, "p4-30-help-centre.png");

      // Verify sibling user (TenantAdminA) CANNOT access Operator A1's private note
      const adminCtx = await browser.newContext();
      const adminPage = await adminCtx.newPage();
      try {
        await signInCustomer(adminPage, {
          host: "demo-manufacturing.localhost",
          email: "tenant.admin.a@plantivo-dev.test",
          companyCode: "SYN-CO-A1",
        });
        await adminPage.goto(e2eTenantUrl("demo-manufacturing", "/workspace/notes"), {
          waitUntil: "networkidle",
        });
        await expect(adminPage.getByText("Private Operator Shift Memo")).toHaveCount(0);
      } finally {
        await adminCtx.close();
      }

      expect(pageErrors).toEqual([]);
    } finally {
      await ctx.close();
    }
  });

  test("Scenario 6 & 10: Plantivo Console module toggle reflects in Customer ERP, Tenant B branding & subscription restriction", async ({
    browser,
  }) => {
    // 1. Platform Owner signs into Plantivo Console & disables HRMS for Tenant A -> Customer reflects change -> Restores
    const consoleCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const consolePage = await consoleCtx.newPage();
    try {
      await consolePage.goto(e2eAdminUrl("/login"), { waitUntil: "networkidle" });
      await consolePage.getByTestId("console-email-input").fill("platform.owner@plantivo-dev.test");
      await consolePage.getByTestId("console-password-input").fill(e2ePassphrase);
      await consolePage.getByTestId("console-signin-submit-btn").click();
      await consolePage.waitForURL(/\/auth\/mfa\/(setup|verify)/, { timeout: 15000 });

      if (consolePage.url().includes("/auth/mfa/setup")) {
        await consolePage.getByTestId("console-mfa-reveal-secret-btn").click();
        ownerMfaKey =
          (await consolePage.getByTestId("console-mfa-manual-key").textContent())?.trim() ?? "";
        await fillOtpDigits(consolePage, generateTotp(ownerMfaKey, cfg.MFA_ISSUER));
        await consolePage.getByTestId("console-mfa-confirm-btn").click();
        await consolePage
          .getByLabel("I have saved these recovery codes in a secure location.")
          .check();
        await consolePage.getByTestId("console-mfa-enrollment-continue-btn").click();
      } else {
        await fillOtpDigits(consolePage, generateTotp(ownerMfaKey, cfg.MFA_ISSUER));
        await consolePage
          .getByRole("button", { name: /Verify/i })
          .first()
          .click();
      }
      await consolePage.waitForURL("**/dashboard", { timeout: 15000 });
      await expect(consolePage.getByTestId("console-dashboard-heading")).toBeVisible();

      // Disable HRMS via Entitlements Console
      await consolePage.goto(e2eAdminUrl("/entitlements"), {
        waitUntil: "networkidle",
      });
      await consolePage.getByRole("button", { name: /Add Entitlement Override/i }).click();
      await consolePage.locator("#ent-org-sel").selectOption(SEED_TENANT_A);
      const hrmsValue = await consolePage
        .locator("#ent-mod-sel option", { hasText: "(HRMS)" })
        .getAttribute("value");
      expect(hrmsValue).toBeTruthy();
      await consolePage.locator("#ent-mod-sel").selectOption(hrmsValue!);
      await consolePage.locator("#ent-action-sel").selectOption("DISABLE");
      await consolePage.locator("#ent-reason-input").fill("Phase 4 Console sync check");
      await consolePage.getByRole("button", { name: /Apply Override/i }).click();
      const reauthVisible = await consolePage
        .getByTestId("reauth-password-input")
        .isVisible()
        .catch(() => false);
      if (reauthVisible) {
        await consolePage.getByTestId("reauth-password-input").fill(e2ePassphrase);
        await consolePage.getByTestId("reauth-submit-btn").click();
      }
      await expect(
        consolePage.getByText("Module entitlement override applied and audited."),
      ).toBeVisible({ timeout: 15000 });

      // Customer ERP reflects HRMS module disabled status live
      const custCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const custPage = await custCtx.newPage();
      try {
        await signInCustomer(custPage, {
          host: "demo-manufacturing.localhost",
          email: "tenant.admin.a@plantivo-dev.test",
          companyCode: "SYN-CO-A1",
        });
        await custPage.goto(e2eTenantUrl("demo-manufacturing", "/workspace/modules"), {
          waitUntil: "networkidle",
        });
        await expect(custPage.getByTestId("module-card-HRMS")).toHaveCount(0);
        await custPage.getByTestId("modules-tab-admin").click();
        await expect(custPage.getByTestId("module-card-HRMS")).toContainText(
          /Disabled by Administrator/i,
        );
      } finally {
        await custCtx.close();
      }

      // Restore HRMS default override via Console
      await consolePage
        .locator("tr", { hasText: "Plantivo Demo Manufacturing" })
        .getByRole("button", { name: /Restore Default/i })
        .first()
        .click();
      await expect(consolePage.getByText(/Restored plan default for HRMS/i)).toBeVisible({
        timeout: 10000,
      });
    } finally {
      await consoleCtx.close();
    }

    // 2. Tenant B Branded Workspace check
    const tbCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const tbPage = await tbCtx.newPage();
    try {
      await signInCustomer(tbPage, {
        host: "demo-industries.localhost",
        email: "operator.b1@plantivo-dev.test",
      });
      await expect(tbPage.getByTestId("dashboard-heading")).toContainText(
        "Plantivo Demo Industries",
      );
      await capture(tbPage, "p4-34-tenant-b-branded-workspace.png");
    } finally {
      await tbCtx.close();
    }

    // 3. Subscription Restricted Workspace verification & capture (restored immediately in finally)
    const pool = new Pool({ connectionString: dbUrl, max: 1 });
    const client = await pool.connect();
    try {
      await client.query(`SET ROLE plantivo_owner`);
      await client.query(
        `UPDATE platform.subscriptions
         SET subscription_status = 'EXPIRED',
             current_period_start = now() - interval '31 days',
             current_period_end = now() - interval '1 day',
             grace_period_ends_at = null
         WHERE tenant_id = $1`,
        [SEED_TENANT_A],
      );
      await client.query(`RESET ROLE`);

      const subCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const subPage = await subCtx.newPage();
      try {
        await subPage.goto(e2eTenantUrl("demo-manufacturing", "/login"), {
          waitUntil: "networkidle",
        });
        await subPage.getByTestId("input-email").fill("operator.a1@plantivo-dev.test");
        await subPage.getByTestId("input-password").fill(e2ePassphrase);
        await subPage.getByTestId("signin-submit-btn").click();
        await subPage.waitForURL("**/subscription-expired", { timeout: 15000 });
        await expect(subPage.getByTestId("subscription-expired-alert")).toBeVisible();
        await capture(subPage, "p4-35-subscription-restricted-workspace.png");
      } finally {
        await subCtx.close();
      }
    } finally {
      await client.query(`SET ROLE plantivo_owner`);
      await client.query(
        `UPDATE platform.subscriptions
         SET subscription_status = 'ACTIVE',
             current_period_start = now() - interval '1 day',
             current_period_end = now() + interval '90 days',
             grace_period_ends_at = null
         WHERE tenant_id = $1`,
        [SEED_TENANT_A],
      );
      await client.query(`RESET ROLE`);
      client.release();
      await pool.end();
    }
  });
});
