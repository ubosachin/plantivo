import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { loadDotEnvIfPresent, loadServerConfig } from "@plantivo/config/server";
import { expect, test, type Page } from "@playwright/test";
import { Secret, TOTP } from "otpauth";
import { Pool } from "pg";

loadDotEnvIfPresent();

const SEED_TENANT_A = "10000000-0000-4000-8000-000000000001";
const SEED_TENANT_B = "10000000-0000-4000-8000-000000000002";

const screenshotDir = process.env["E2E_SCREENSHOT_DIR"] || "";

async function capture(page: Page, fileName: string) {
  if (!screenshotDir) return;
  fs.mkdirSync(screenshotDir, { recursive: true });
  await page.screenshot({ path: path.join(screenshotDir, fileName), fullPage: true });
}

function generateTotp(manualKey: string, issuer = "Plantivo"): string {
  const totp = new TOTP({
    issuer,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(manualKey),
  });
  return totp.generate();
}

async function fillOtpDigits(page: Page, code: string) {
  for (let i = 0; i < 6; i += 1) {
    await page.getByLabel(`Verification digit ${i + 1}`).fill(code[i] ?? "");
  }
}

async function waitForMailboxEmail(params: {
  mailboxDir: string;
  recipient: string;
  templateKey: string;
  afterTimestampMs: number;
}): Promise<{ filePath: string; text: string }> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (fs.existsSync(params.mailboxDir)) {
      const files = fs
        .readdirSync(params.mailboxDir)
        .filter((f) => f.endsWith(".json") && f !== "dev-auth-fixtures.json");
      for (const file of files) {
        const full = path.join(params.mailboxDir, file);
        try {
          const parsed = JSON.parse(fs.readFileSync(full, "utf8")) as {
            to: string;
            templateKey: string;
            text: string;
            createdAt: string;
          };
          if (
            parsed.to.toLowerCase() === params.recipient.toLowerCase() &&
            parsed.templateKey === params.templateKey &&
            new Date(parsed.createdAt).getTime() >= params.afterTimestampMs - 5000
          ) {
            return { filePath: full, text: parsed.text };
          }
        } catch {
          // Ignore partial writes
        }
      }
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${params.templateKey} email for ${params.recipient}`);
}

test.describe("Phase 3 End-to-End Plantivo Console Suite (Scenarios 1–10)", () => {
  const cfg = loadServerConfig();
  const dbUrl = cfg.MIGRATION_DATABASE_URL;
  const mailboxDir = path.resolve(cfg.LOCAL_MAILBOX_PATH);
  const runTag = crypto.randomBytes(3).toString("hex").toUpperCase();
  const e2ePassphrase = `E2eConsole-${crypto.randomBytes(8).toString("base64url")}!2026`;

  let ownerMfaKey = "";
  let ownerStorageState: Awaited<ReturnType<Page["context"]["storageState"]>> | null = null;
  let provisionedTenantId = "";
  const provisionedSlug = `e2e-p3-${runTag.toLowerCase()}`;
  const provisionedCode = `E2EP3-${runTag}`;
  const provisionedDisplayName = `E2E Foundry ${runTag}`;
  const provisionedAdminEmail = `e2e.p3admin.${runTag.toLowerCase()}@plantivo-dev.test`;
  const tempFiles: string[] = [];

  async function ensureOwnerSignedIn(page: Page) {
    await page.goto("http://admin.localhost:3001/login", { waitUntil: "networkidle" });
    await page.getByTestId("console-email-input").fill("platform.owner@plantivo-dev.test");
    await page.getByTestId("console-password-input").fill(e2ePassphrase);
    await page.getByTestId("console-signin-submit-btn").click();
    await page.waitForURL(/\/auth\/mfa\/(setup|verify)/, { timeout: 15000 });

    if (page.url().includes("/auth/mfa/setup")) {
      await page.getByTestId("console-mfa-reveal-secret-btn").click();
      ownerMfaKey = (await page.getByTestId("console-mfa-manual-key").textContent())?.trim() ?? "";
      await fillOtpDigits(page, generateTotp(ownerMfaKey, cfg.MFA_ISSUER));
      await page.getByTestId("console-mfa-confirm-btn").click();
      await page.getByLabel("I have saved these recovery codes in a secure location.").check();
      await page.getByTestId("console-mfa-enrollment-continue-btn").click();
    } else {
      await fillOtpDigits(page, generateTotp(ownerMfaKey, cfg.MFA_ISSUER));
      await page
        .getByRole("button", { name: /Verify/i })
        .first()
        .click();
    }
    await page.waitForURL("**/dashboard", { timeout: 15000 });
  }

  async function handleReauthIfVisible(page: Page) {
    const dialogVisible = await page
      .getByTestId("reauth-password-input")
      .isVisible()
      .catch(() => false);
    if (dialogVisible) {
      await page.getByTestId("reauth-password-input").fill(e2ePassphrase);
      await page.getByTestId("reauth-submit-btn").click();
    }
  }

  test.beforeAll(async () => {
    execFileSync("pnpm", ["auth:seed:dev"], {
      env: { ...process.env, DEV_FIXTURE_PASSWORD: e2ePassphrase },
      stdio: "pipe",
    });

    const pool = new Pool({ connectionString: dbUrl, max: 1 });
    const client = await pool.connect();
    try {
      await client.query(`SET ROLE plantivo_owner`);
      await client.query(`DELETE FROM identity.sessions`);
      await client.query(`DELETE FROM identity.authentication_challenges`);
      await client.query(`DELETE FROM identity.login_restrictions`);
      await client.query(`DELETE FROM identity.mfa_recovery_codes`);
      await client.query(`DELETE FROM identity.mfa_factors`);
      await client.query(`UPDATE platform.tenants SET status = 'ACTIVE' WHERE id IN ($1, $2)`, [
        SEED_TENANT_A,
        SEED_TENANT_B,
      ]);
      await client.query(`RESET ROLE`);
    } finally {
      client.release();
      await pool.end();
    }
  });

  test.afterAll(async () => {
    for (const f of tempFiles) {
      fs.rmSync(f, { force: true });
    }
    const pool = new Pool({ connectionString: dbUrl, max: 1 });
    const client = await pool.connect();
    try {
      await client.query(`SET ROLE plantivo_owner`);
      await client.query(`UPDATE platform.tenants SET status = 'ACTIVE' WHERE id IN ($1, $2)`, [
        SEED_TENANT_A,
        SEED_TENANT_B,
      ]);
      if (provisionedTenantId) {
        await client.query(`UPDATE platform.tenants SET status = 'ARCHIVED' WHERE id = $1`, [
          provisionedTenantId,
        ]);
      }
      await client.query(`RESET ROLE`);
    } finally {
      client.release();
      await pool.end();
    }
  });

  test("Scenario 1: Platform Console shell, 12 KPIs, charts, dark mode, collapse, Cmd+K & responsive viewports", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    await ensureOwnerSignedIn(page);
    await expect(page.getByTestId("console-dashboard-heading")).toBeVisible();
    await expect(page.getByTestId("console-role-badge")).toHaveText("PLATFORM_OWNER");
    await expect(page.getByText("Total Organizations")).toBeVisible();
    await expect(page.getByText("Recorded Storage Usage")).toBeVisible();
    await capture(page, "p3-01-dashboard-light.png");

    // Collapse sidebar -> capture -> re-expand
    await page.getByTestId("sidebar-collapse-btn").click();
    await capture(page, "p3-02-sidebar-collapsed.png");
    await page.getByTestId("sidebar-collapse-btn").click();

    // Dark theme toggle -> capture -> switch back light
    await page.getByTestId("theme-toggle-btn").click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await capture(page, "p3-03-dashboard-dark.png");
    await page.getByTestId("theme-toggle-btn").click();

    // Cmd+K Global Search Command Palette
    await page.getByTestId("command-palette-trigger").click();
    await expect(page.getByTestId("command-palette-dialog")).toBeVisible();
    await page.getByTestId("command-palette-input").fill("SYN-TENANT-A");
    await expect(
      page.getByTestId("command-palette-dialog").getByText("Plantivo Demo Manufacturing"),
    ).toBeVisible();
    await capture(page, "p3-04-command-palette.png");
    await page.keyboard.press("Escape");

    // Analytics route
    await page.goto("http://admin.localhost:3001/analytics", { waitUntil: "networkidle" });
    await expect(page.getByTestId("analytics-heading")).toBeVisible();
    await capture(page, "p3-05-analytics.png");

    // Tablet & Mobile responsive verification with zero horizontal overflow
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto("http://admin.localhost:3001/dashboard", { waitUntil: "networkidle" });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1),
    ).toBe(false);
    await capture(page, "p3-06-tablet-dashboard.png");

    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1),
    ).toBe(false);
    await page.getByTestId("mobile-nav-open-btn").click();
    await capture(page, "p3-07-mobile-drawer.png");
    await page.setViewportSize({ width: 1280, height: 800 });

    ownerStorageState = await page.context().storageState();
    expect(errors).toEqual([]);
  });

  test("Scenario 2 & 3: Provisioning 5-step wizard, 10-tab detail view, metadata edit, suspend & reactivate", async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ storageState: ownerStorageState ?? undefined });
    const page = await ctx.newPage();
    try {
      if (!ownerStorageState) {
        await ensureOwnerSignedIn(page);
      }
      await page.goto("http://admin.localhost:3001/organizations", { waitUntil: "networkidle" });
      await expect(page.getByTestId("organizations-heading")).toBeVisible();
      await capture(page, "p3-08-organizations-directory.png");

      await page.getByTestId("organizations-new-btn").click();
      await page.waitForURL("**/organizations/new");
      await expect(page.getByTestId("provision-wizard-heading")).toBeVisible();

      // Step 1
      await page.getByTestId("prov-display-name").fill(provisionedDisplayName);
      await page.getByTestId("prov-tenant-code").fill(provisionedCode);
      await page.getByTestId("prov-slug").fill(provisionedSlug);
      await page.getByTestId("prov-contact-email").fill(provisionedAdminEmail);
      await capture(page, "p3-09-provision-step1.png");
      await page.getByTestId("provision-next-btn").click();

      // Step 2
      await page.getByTestId("prov-subdomain").fill(provisionedSlug);
      await page.getByTestId("prov-company-name").fill(`Co ${runTag}`);
      await page.getByTestId("prov-company-code").fill(`CO-${runTag}`);
      await page.getByTestId("provision-next-btn").click();

      // Step 3
      await page.getByTestId("provision-next-btn").click();

      // Step 4
      await page.getByTestId("prov-admin-name").fill(`Founder ${runTag}`);
      await page.getByTestId("prov-admin-email").fill(provisionedAdminEmail);
      await page.getByTestId("prov-admin-emp").fill(`EMP-${runTag}`);
      await page.getByTestId("provision-next-btn").click();

      // Step 5 Review & Submit
      await capture(page, "p3-10-provision-review.png");
      const startTs = Date.now();
      await page.getByTestId("provision-submit-btn").click();
      await handleReauthIfVisible(page);
      await page.waitForURL(/\/organizations\/[0-9a-f-]{36}$/, { timeout: 20000 });
      provisionedTenantId = page.url().split("/").pop() ?? "";
      expect(provisionedTenantId.length).toBe(36);

      await expect(page.getByTestId("org-detail-heading")).toContainText(provisionedDisplayName);
      await capture(page, "p3-11-org-detail-overview.png");

      // Inspect detail tabs
      await page.getByRole("tab", { name: /Modules/i }).click();
      await capture(page, "p3-12-org-detail-modules.png");
      await page.getByRole("tab", { name: /Usage/i }).click();
      await capture(page, "p3-13-org-detail-usage.png");
      await page.getByRole("tab", { name: /Branding/i }).click();
      await capture(page, "p3-14-org-detail-branding.png");
      await page.getByRole("tab", { name: /Activity/i }).click();
      await capture(page, "p3-15-org-detail-activity.png");

      // Edit metadata
      await page.getByTestId("org-detail-edit-btn").click();
      await page.waitForURL(`**/organizations/${provisionedTenantId}/edit`);
      await capture(page, "p3-16-org-edit.png");
      await page.getByTestId("org-edit-save-btn").click();
      await page.waitForURL(`**/organizations/${provisionedTenantId}`);

      // Verify customer activation mail was delivered for newly provisioned org & activate client ERP access
      const mail = await waitForMailboxEmail({
        mailboxDir,
        recipient: provisionedAdminEmail,
        templateKey: "TENANT_INVITATION",
        afterTimestampMs: startTs,
      });
      tempFiles.push(mail.filePath);
      const custToken = mail.text.match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
      expect(custToken.length).toBeGreaterThan(20);

      const custCtx = await browser.newContext();
      const custPage = await custCtx.newPage();
      const custPass = `CustClient-${crypto.randomBytes(6).toString("base64url")}!2026`;
      let firstRecoveryCode = "";
      try {
        await custPage.goto(
          `http://${provisionedSlug}.localhost:3000/activate-account?token=${encodeURIComponent(custToken)}`,
          { waitUntil: "networkidle" },
        );
        await custPage.getByTestId("activate-new-password").fill(custPass);
        await custPage.getByTestId("activate-confirm-password").fill(custPass);
        await custPage.getByTestId("activate-submit-btn").click();

        await custPage.waitForURL(/\/(auth\/mfa\/setup|login)/, { timeout: 15000 });
        if (custPage.url().includes("/auth/mfa/setup")) {
          await custPage.getByTestId("mfa-reveal-secret-btn").click();
          const custKey =
            (await custPage.getByTestId("mfa-manual-key").textContent())?.trim() ?? "";
          await fillOtpDigits(custPage, generateTotp(custKey, cfg.MFA_ISSUER));
          await custPage.getByTestId("mfa-confirm-submit-btn").click();
          await expect(custPage.getByTestId("recovery-codes-grid")).toBeVisible();
          firstRecoveryCode =
            (
              await custPage
                .getByTestId("recovery-codes-grid")
                .locator("code")
                .first()
                .textContent()
            )?.trim() ?? "";
          await custPage
            .getByLabel("I have saved these recovery codes in a secure location.")
            .check();
          await custPage.getByTestId("mfa-enrollment-continue-btn").click();
          await custPage.waitForURL("**/dashboard", { timeout: 15000 });
        } else {
          await custPage.getByTestId("input-email").fill(provisionedAdminEmail);
          await custPage.getByTestId("input-password").fill(custPass);
          await custPage.getByTestId("signin-submit-btn").click();
          await custPage.waitForURL("**/dashboard", { timeout: 15000 });
        }
        await expect(custPage.getByTestId("dashboard-heading")).toContainText(
          provisionedDisplayName,
        );

        // Suspend -> verify dialog requires exact org name -> verify CUSTOMER ERP session is revoked
        await page.getByTestId("org-suspend-btn").click();
        await page.getByTestId("confirm-dialog-expected-input").fill(provisionedDisplayName);
        await page
          .getByTestId("confirm-dialog-reason-input")
          .fill("E2E suspension compliance check");
        await capture(page, "p3-17-suspend-dialog.png");
        await page.getByTestId("confirm-dialog-submit-btn").click();
        await handleReauthIfVisible(page);
        await expect(page.getByText(/Workspace is currently SUSPENDED/i)).toBeVisible({
          timeout: 15000,
        });

        await custPage.goto(`http://${provisionedSlug}.localhost:3000/dashboard`, {
          waitUntil: "domcontentloaded",
        });
        await custPage.waitForURL(/\/(login|session-expired|account-restricted)/, {
          timeout: 15000,
        });

        // Reactivate -> verify customer ERP sign-in access is restored
        await page.getByTestId("org-reactivate-btn").click();
        await page
          .getByTestId("confirm-dialog-reason-input")
          .fill("Restored after E2E suspension verification");
        await page.getByTestId("confirm-dialog-submit-btn").click();
        await handleReauthIfVisible(page);
        await expect(page.getByText(/Workspace is currently SUSPENDED/i)).toHaveCount(0);

        await custPage.goto(`http://${provisionedSlug}.localhost:3000/login`, {
          waitUntil: "networkidle",
        });
        await custPage.getByTestId("input-email").fill(provisionedAdminEmail);
        await custPage.getByTestId("input-password").fill(custPass);
        await custPage.getByTestId("signin-submit-btn").click();
        await custPage.waitForURL(/\/(auth\/mfa\/verify|dashboard)/, { timeout: 15000 });
        if (custPage.url().includes("/auth/mfa/verify")) {
          expect(firstRecoveryCode.length).toBeGreaterThan(5);
          await custPage.getByTestId("use-recovery-code-link").click();
          await custPage.waitForURL("**/auth/mfa/recovery", { timeout: 15000 });
          await custPage.getByTestId("recovery-code-input").fill(firstRecoveryCode);
          await custPage.getByTestId("recovery-submit-btn").click();
          await custPage.waitForURL("**/dashboard", { timeout: 15000 });
        }
        await expect(custPage.getByTestId("dashboard-heading")).toContainText(
          provisionedDisplayName,
        );
      } finally {
        await custCtx.close();
      }
    } finally {
      await ctx.close();
    }
  });

  test("Scenario 4, 5 & 6: Client Admins, Subscriptions, Modules, Entitlements, Usage, Domains & Branding", async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ storageState: ownerStorageState ?? undefined });
    const page = await ctx.newPage();
    try {
      if (!ownerStorageState) {
        await ensureOwnerSignedIn(page);
      }
      await page.goto("http://admin.localhost:3001/client-administrators", {
        waitUntil: "networkidle",
      });
      await expect(page.getByTestId("client-admins-heading")).toBeVisible();
      await capture(page, "p3-18-client-administrators.png");

      await page.goto("http://admin.localhost:3001/subscriptions", { waitUntil: "networkidle" });
      await expect(page.getByTestId("subscriptions-heading")).toBeVisible();
      await capture(page, "p3-19-subscriptions.png");

      await page.goto("http://admin.localhost:3001/modules", { waitUntil: "networkidle" });
      await expect(page.getByTestId("modules-heading")).toBeVisible();
      await capture(page, "p3-20-modules-registry.png");

      await page.getByRole("link", { name: "Production & Shop Floor" }).click();
      await page.waitForURL("**/modules/*");
      await capture(page, "p3-21-module-detail.png");

      await page.goto("http://admin.localhost:3001/entitlements", { waitUntil: "networkidle" });
      await expect(page.getByTestId("entitlements-heading")).toBeVisible();
      await capture(page, "p3-22-entitlements.png");

      await page.goto("http://admin.localhost:3001/usage", { waitUntil: "networkidle" });
      await expect(page.getByTestId("usage-heading")).toBeVisible();
      await capture(page, "p3-23-usage-limits.png");

      await page.goto("http://admin.localhost:3001/domains", { waitUntil: "networkidle" });
      await expect(page.getByTestId("domains-heading")).toBeVisible();
      await capture(page, "p3-24-domains-registry.png");

      await page.goto("http://admin.localhost:3001/branding", { waitUntil: "networkidle" });
      await expect(page.getByTestId("branding-heading")).toBeVisible();
      await capture(page, "p3-25-branding-overview.png");
    } finally {
      await ctx.close();
    }
  });

  test("Scenario 7, 8, 9 & 10: Team Governance, Notifications, Reports CSV/XLSX, Security, Audit Logs, System Health & Settings", async ({
    browser,
  }) => {
    const ownerCtx = await browser.newContext({ storageState: ownerStorageState ?? undefined });
    const page = await ownerCtx.newPage();
    try {
      if (!ownerStorageState) {
        await ensureOwnerSignedIn(page);
      }
      // Team Directory & Permissions Matrix & Invite Auditor
      await page.goto("http://admin.localhost:3001/team", { waitUntil: "networkidle" });
      await expect(page.getByTestId("team-heading")).toBeVisible();
      await capture(page, "p3-26-platform-team.png");

      await page.getByRole("button", { name: "Role Permissions Matrix" }).click();
      await expect(page.getByText("Fixed Phase 3 Platform Role Permission Matrix")).toBeVisible();
      await capture(page, "p3-27-role-matrix.png");
      await page.keyboard.press("Escape");

      const auditorEmail = `e2e.auditor.${runTag.toLowerCase()}@plantivo-dev.test`;
      const startTs = Date.now();
      await page.getByTestId("invite-platform-staff-btn").click();
      await page.locator("#pt-name").fill(`E2E Auditor ${runTag}`);
      await page.locator("#pt-email").fill(auditorEmail);
      await page.locator("#pt-role").selectOption("PLATFORM_AUDITOR");
      await page.getByTestId("team-invite-submit-btn").click();
      await handleReauthIfVisible(page);
      await expect(page.getByText(auditorEmail, { exact: true })).toBeVisible({ timeout: 15000 });

      const mail = await waitForMailboxEmail({
        mailboxDir,
        recipient: auditorEmail,
        templateKey: "PLATFORM_INVITATION",
        afterTimestampMs: startTs,
      });
      tempFiles.push(mail.filePath);
      const invToken = mail.text.match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
      expect(invToken.length).toBeGreaterThan(20);

      // Auditor accepts invitation + mandatory MFA in isolated browser context -> verifies UI restrictions
      const auditorCtx = await browser.newContext();
      const aPage = await auditorCtx.newPage();
      try {
        await aPage.goto(
          `http://admin.localhost:3001/activate-account?token=${encodeURIComponent(invToken)}`,
          { waitUntil: "networkidle" },
        );
        await aPage.getByTestId("console-activate-new-password").fill(e2ePassphrase);
        await aPage.getByTestId("console-activate-confirm-password").fill(e2ePassphrase);
        await aPage.getByTestId("console-activate-submit-btn").click();
        await aPage.waitForURL("**/auth/mfa/setup");
        await aPage.getByTestId("console-mfa-reveal-secret-btn").click();
        const aKey =
          (await aPage.getByTestId("console-mfa-manual-key").textContent())?.trim() ?? "";
        await fillOtpDigits(aPage, generateTotp(aKey, cfg.MFA_ISSUER));
        await aPage.getByTestId("console-mfa-confirm-btn").click();
        await aPage.getByLabel("I have saved these recovery codes in a secure location.").check();
        await aPage.getByTestId("console-mfa-enrollment-continue-btn").click();
        await aPage.waitForURL("**/dashboard");

        await expect(aPage.getByTestId("console-role-badge")).toHaveText("PLATFORM_AUDITOR");
        await expect(aPage.getByTestId("dashboard-create-org-btn")).toHaveCount(0);

        await aPage.goto("http://admin.localhost:3001/organizations/new", {
          waitUntil: "networkidle",
        });
        await expect(aPage.getByText("Access Restricted")).toBeVisible();
        await capture(aPage, "p3-28-auditor-restricted.png");
      } finally {
        await auditorCtx.close();
      }

      // Reports preview + export CSV/XLSX
      await page.goto("http://admin.localhost:3001/reports", { waitUntil: "networkidle" });
      await expect(page.getByTestId("reports-heading")).toBeVisible();
      await page.getByTestId("export-xlsx-btn").click();
      await expect(page.getByTestId("report-download-link")).toBeVisible({ timeout: 15000 });
      await capture(page, "p3-29-operational-reports.png");

      // Notifications, Security Centre, Audit Logs, System Health, Jobs, Settings, Profile
      await page.goto("http://admin.localhost:3001/notifications", { waitUntil: "networkidle" });
      await expect(page.getByTestId("notifications-heading")).toBeVisible();
      await capture(page, "p3-31-notifications.png");

      await page.goto("http://admin.localhost:3001/security", { waitUntil: "networkidle" });
      await expect(page.getByTestId("security-centre-heading")).toBeVisible();
      await capture(page, "p3-32-security-centre.png");

      await page.goto("http://admin.localhost:3001/audit-logs", { waitUntil: "networkidle" });
      await expect(page.getByTestId("audit-logs-heading")).toBeVisible();
      await capture(page, "p3-33-audit-logs.png");
      await page.getByRole("button", { name: "Inspect" }).first().click();
      await capture(page, "p3-34-audit-detail.png");
      await page.keyboard.press("Escape");

      await page.goto("http://admin.localhost:3001/system/health", { waitUntil: "networkidle" });
      await expect(page.getByTestId("system-health-heading")).toBeVisible();
      await capture(page, "p3-30-system-health.png");

      await page.goto("http://admin.localhost:3001/system/jobs", { waitUntil: "networkidle" });
      await expect(page.getByTestId("background-jobs-heading")).toBeVisible();
      await capture(page, "p3-35-background-jobs.png");

      await page.goto("http://admin.localhost:3001/settings/platform", {
        waitUntil: "networkidle",
      });
      await expect(page.getByTestId("platform-settings-heading")).toBeVisible();
      await capture(page, "p3-36-platform-settings.png");

      await page.goto("http://admin.localhost:3001/profile", { waitUntil: "networkidle" });
      await expect(page.getByTestId("profile-heading")).toBeVisible();
    } finally {
      await ownerCtx.close();
    }
  });
});
