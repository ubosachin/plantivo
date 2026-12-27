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

async function maybeCapture(page: Page, fileName: string) {
  if (!screenshotDir) return;
  fs.mkdirSync(screenshotDir, { recursive: true });
  await page.screenshot({ path: path.join(screenshotDir, fileName), fullPage: true });
}

function generateTotp(manualKey: string, issuer = "Plantivo", offsetSteps = 0): string {
  const totp = new TOTP({
    issuer,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(manualKey),
  });
  return totp.generate({ timestamp: Date.now() + offsetSteps * 30_000 });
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
}): Promise<{ id: string; filePath: string; text: string }> {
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
            id: string;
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
            return { id: parsed.id, filePath: full, text: parsed.text };
          }
        } catch {
          // Ignore partial file reads
        }
      }
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(
    `Timed out waiting for ${params.templateKey} email for ${params.recipient} in ${params.mailboxDir}`,
  );
}

test.describe("Phase 2 End-to-End Authentication, MFA, Isolation & Device Flows", () => {
  const cfg = loadServerConfig();
  const dbUrl = cfg.MIGRATION_DATABASE_URL;
  const mailboxDir = path.resolve(cfg.LOCAL_MAILBOX_PATH);
  const e2ePassphrase = `E2ePlantivo-${crypto.randomBytes(8).toString("base64url")}!2026`;
  const tempMailboxFiles: string[] = [];
  let preExistingMailboxFiles = new Set<string>();
  let platformMfaManualKey = "";

  test.beforeAll(async () => {
    if (fs.existsSync(mailboxDir)) {
      preExistingMailboxFiles = new Set(fs.readdirSync(mailboxDir));
    }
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
      await client.query(`DELETE FROM identity.password_reset_tokens`);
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
    for (const fp of tempMailboxFiles) {
      fs.rmSync(fp, { force: true });
    }
    if (fs.existsSync(mailboxDir)) {
      for (const f of fs.readdirSync(mailboxDir)) {
        if (
          !preExistingMailboxFiles.has(f) &&
          f.endsWith(".json") &&
          f !== "dev-auth-fixtures.json"
        ) {
          fs.rmSync(path.join(mailboxDir, f), { force: true });
        }
      }
    }
  });

  test("Scenario 1: Platform Console login + mandatory MFA enrollment & settings separation", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("http://admin.localhost:3001/login", { waitUntil: "networkidle" });
    await expect(page.getByText("Sign in to Platform Administration")).toBeVisible();
    await expect(page.getByText("Organization code")).toHaveCount(0);
    await maybeCapture(page, "console-login-desktop.png");

    await page.getByTestId("console-email-input").fill("platform.owner@plantivo-dev.test");
    await page.getByTestId("console-password-input").fill(e2ePassphrase);
    await page.getByTestId("console-signin-submit-btn").click();

    await page.waitForURL("**/auth/mfa/setup");
    await expect(page.getByTestId("console-mfa-qr-image-masked")).toBeVisible();
    await expect(page.getByTestId("console-mfa-manual-key-masked")).toBeVisible();
    await expect(page.getByTestId("console-mfa-manual-key")).toHaveCount(0);
    await maybeCapture(page, "console-mfa-setup.png");

    await page.getByTestId("console-mfa-reveal-secret-btn").click();
    await expect(page.getByTestId("console-mfa-qr-image")).toBeVisible();
    const manualKey =
      (await page.getByTestId("console-mfa-manual-key").textContent())?.trim() ?? "";
    expect(manualKey.length).toBeGreaterThanOrEqual(16);
    platformMfaManualKey = manualKey;

    const code = generateTotp(manualKey, cfg.MFA_ISSUER);
    await fillOtpDigits(page, code);
    await page.getByTestId("console-mfa-confirm-btn").click();

    await expect(page.getByTestId("recovery-codes-grid")).toBeVisible();
    await page.getByLabel("I have saved these recovery codes in a secure location.").check();
    await page.getByTestId("console-mfa-enrollment-continue-btn").click();

    await page.waitForURL("**/dashboard");
    await expect(page.getByTestId("console-dashboard-heading")).toBeVisible();
    await expect(page.getByTestId("console-role-badge")).toHaveText("PLATFORM_OWNER");
    await maybeCapture(page, "console-dashboard.png");

    await page.goto("http://admin.localhost:3001/settings/security", { waitUntil: "networkidle" });
    await expect(page.getByText("Mandatory Platform MFA")).toBeVisible();
    await expect(page.getByRole("button", { name: "Disable MFA" })).toHaveCount(0);
    await maybeCapture(page, "console-security.png");
    expect(pageErrors).toEqual([]);
  });

  test("Scenario 2: White-label customer login (desktop + mobile) & colliding Employee ID login", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("http://demo-manufacturing.localhost:3000/login", { waitUntil: "networkidle" });
    await expect(page.getByTestId("auth-card-title")).toHaveText(
      "Welcome to Plantivo Demo Manufacturing",
    );
    await expect(page.getByText(/ISO-REALM/i)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "System status" })).toHaveCount(0);
    await maybeCapture(page, "customer-login-desktop.png");

    // Verify mobile viewport responsiveness & zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(hasOverflow).toBe(false);
    await maybeCapture(page, "customer-login-mobile.png");
    await page.setViewportSize({ width: 1280, height: 800 });

    // Tenant B renders distinct branding
    await page.goto("http://demo-industries.localhost:3000/login", { waitUntil: "networkidle" });
    await expect(page.getByTestId("auth-card-title")).toHaveText(
      "Welcome to Plantivo Demo Industries",
    );
    await maybeCapture(page, "customer-tenant-b-login.png");

    // Employee ID login on Tenant A subdomain
    await page.goto("http://demo-manufacturing.localhost:3000/login", { waitUntil: "networkidle" });
    await page.getByTestId("tab-employee-login").click();
    await expect(page.getByTestId("input-org-code")).toHaveCount(0);
    await page.getByTestId("input-employee-code").fill("EMP-A1-001");
    await page.getByTestId("input-employee-password").fill(e2ePassphrase);
    await page.getByTestId("employee-signin-submit-btn").click();

    await page.waitForURL("**/dashboard");
    await expect(page.getByTestId("dashboard-heading")).toContainText(
      "Plantivo Demo Manufacturing",
    );
    await expect(page.getByTestId("dashboard-company-code")).toContainText("SYN-CO-A1");
    await page.getByTestId("logout-btn").click();
    await page.waitForURL("**/login");
    expect(pageErrors).toEqual([]);
  });

  test("Scenario 3 & 4: Central multi-tenant selection -> cross-host handoff -> company switching", async ({
    page,
  }) => {
    await page.goto("http://app.localhost:3000/login", { waitUntil: "networkidle" });
    await expect(page.getByTestId("auth-card-title")).toHaveText("Welcome back");

    await page.getByTestId("input-email").fill("multi.tenant@plantivo-dev.test");
    await page.getByTestId("input-password").fill(e2ePassphrase);
    await page.getByTestId("signin-submit-btn").click();

    await page.waitForURL("**/select-organization");
    await expect(page.getByTestId("org-card-SYN-TENANT-A")).toBeVisible();
    await expect(page.getByTestId("org-card-SYN-TENANT-B")).toBeVisible();
    await maybeCapture(page, "customer-select-organization.png");

    await page.getByTestId("org-card-SYN-TENANT-A").click();
    await page.waitForURL("**/select-company");
    await expect(page.getByTestId("company-card-SYN-CO-A1")).toBeVisible();
    await maybeCapture(page, "customer-select-company.png");
    await page.getByTestId("company-card-SYN-CO-A1").click();

    // Expect cross-host handoff onto demo-manufacturing.localhost:3000 cleanly
    await page.waitForURL("http://demo-manufacturing.localhost:3000/dashboard", { timeout: 20000 });
    expect(page.url()).not.toContain("handoff=");
    await expect(page.getByTestId("dashboard-company-code")).toContainText("SYN-CO-A1");

    // Switch Company A1 -> A2 from workspace header
    await page.getByTestId("company-switcher-trigger").click();
    await page.getByTestId("switch-company-SYN-CO-A2").click();
    await expect(page.getByTestId("dashboard-company-code")).toContainText("SYN-CO-A2");
    await maybeCapture(page, "customer-dashboard-company-switched.png");
  });

  test("Scenario 5: Active devices remote revocation across independent browser contexts", async ({
    browser,
  }) => {
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const p1 = await ctx1.newPage();
    const p2 = await ctx2.newPage();

    try {
      for (const p of [p1, p2]) {
        await p.goto("http://demo-manufacturing.localhost:3000/login", {
          waitUntil: "networkidle",
        });
        await p.getByTestId("input-email").fill("operator.a1@plantivo-dev.test");
        await p.getByTestId("input-password").fill(e2ePassphrase);
        await p.getByTestId("signin-submit-btn").click();
        await p.waitForURL("**/dashboard");
      }

      await p1.goto("http://demo-manufacturing.localhost:3000/settings/sessions", {
        waitUntil: "networkidle",
      });
      await expect(p1.getByTestId("current-session-badge")).toBeVisible();
      await maybeCapture(p1, "customer-sessions.png");

      // Click "Revoke" (the non-current session button, which reads "Revoke" while current reads "Sign Out")
      const revokeBtn = p1.getByRole("button", { name: "Revoke" }).first();
      await expect(revokeBtn).toBeVisible();
      await revokeBtn.click();
      const deleteSessionPromise = p1.waitForResponse(
        (res) =>
          res.url().includes("/api/v1/tenant/auth/sessions/") &&
          res.request().method() === "DELETE",
      );
      await p1.getByRole("button", { name: "Confirm Sign Out" }).click();
      const deleteRes = await deleteSessionPromise;
      expect(deleteRes.status()).toBe(200);
      await expect(p1.getByRole("dialog")).toHaveCount(0);
      await expect(p1.getByText("Signed-In Sessions (1)")).toBeVisible();
      await expect(p1.getByRole("button", { name: "Revoke" })).toHaveCount(0);

      // Context 2 loses access on navigation/refresh
      await p2.reload({ waitUntil: "domcontentloaded" });
      await p2.waitForURL(/\/(session-expired|login)/, { timeout: 15000 });

      // Context 1 inspects Login History table cleanly
      await p1.goto("http://demo-manufacturing.localhost:3000/settings/login-history", {
        waitUntil: "networkidle",
      });
      await expect(p1.getByText("SIGN_IN_SUCCEEDED").first()).toBeVisible();
      await maybeCapture(p1, "customer-login-history.png");
    } finally {
      await ctx1.close();
      await ctx2.close();
    }
  });

  test("Scenario 6: Forgot password + mailbox reset link non-consumption on GET + passphrase update", async ({
    page,
  }) => {
    const startTs = Date.now();
    await page.goto("http://demo-manufacturing.localhost:3000/forgot-password", {
      waitUntil: "networkidle",
    });
    await maybeCapture(page, "customer-forgot-password.png");
    await page.getByTestId("forgot-email-input").fill("operator.a1@plantivo-dev.test");
    await page.getByTestId("forgot-submit-btn").click();
    await expect(page.getByTestId("forgot-password-success")).toBeVisible();

    const mail = await waitForMailboxEmail({
      mailboxDir,
      recipient: "operator.a1@plantivo-dev.test",
      templateKey: "PASSWORD_RESET",
      afterTimestampMs: startTs,
    });
    tempMailboxFiles.push(mail.filePath);

    const token = mail.text.match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";
    expect(token.length).toBeGreaterThan(20);

    // Opening reset link AND reloading MUST NOT auto-consume the reset token
    await page.goto(
      `http://demo-manufacturing.localhost:3000/reset-password?token=${encodeURIComponent(token)}`,
      { waitUntil: "networkidle" },
    );
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByTestId("reset-new-password")).toBeVisible();
    await maybeCapture(page, "customer-reset-password.png");

    const rotated = `E2eRotated-${crypto.randomBytes(6).toString("base64url")}!9`;
    await page.getByTestId("reset-new-password").fill(rotated);
    await page.getByTestId("reset-confirm-password").fill(rotated);
    await page.getByTestId("reset-submit-btn").click();
    await expect(page.getByTestId("reset-password-success")).toBeVisible();

    await page.waitForURL("**/login", { timeout: 10000 });
    await page.getByTestId("input-email").fill("operator.a1@plantivo-dev.test");
    await page.getByTestId("input-password").fill(rotated);
    await page.getByTestId("signin-submit-btn").click();
    await page.waitForURL("**/dashboard");

    // Restore original E2E passphrase cleanly via Security Settings
    await page.goto("http://demo-manufacturing.localhost:3000/settings/security", {
      waitUntil: "networkidle",
    });
    await page.locator("#change-current-pw").fill(rotated);
    await page.locator("#change-new-pw").fill(e2ePassphrase);
    await page.locator("#change-confirm-pw").fill(e2ePassphrase);
    await page.getByTestId("change-password-btn").click();
    await expect(page.getByText("Password updated and current session rotated")).toBeVisible();
    await maybeCapture(page, "customer-security-settings.png");
  });

  test("Scenario 7: Invited tenant admin activation + mandatory MFA enrollment in browser", async ({
    page,
  }) => {
    const invitedEmail = `e2e.invited.${crypto.randomBytes(3).toString("hex")}@plantivo-dev.test`;
    const provOut = execFileSync(
      "pnpm",
      [
        "auth:provision-tenant-admin",
        "--tenant=SYN-TENANT-A",
        "--company=SYN-CO-A1",
        "--name=E2E Provisioned Admin",
        `--email=${invitedEmail}`,
        `--employee-id=EMP-E2E-${crypto.randomBytes(2).toString("hex").toUpperCase()}`,
        "--role=ADMIN",
      ],
      { encoding: "utf8" },
    );
    const lastJsonStart = provOut.lastIndexOf("\n{");
    const prov = JSON.parse(lastJsonStart >= 0 ? provOut.slice(lastJsonStart) : provOut) as {
      ok: boolean;
      mailboxFile?: string;
    };
    expect(prov.ok).toBe(true);
    expect(prov.mailboxFile).toBeTruthy();
    if (prov.mailboxFile) {
      tempMailboxFiles.push(prov.mailboxFile);
    }
    const mail = JSON.parse(fs.readFileSync(prov.mailboxFile!, "utf8")) as { text: string };
    const inviteToken = mail.text.match(/token=([A-Za-z0-9_-]+)/)?.[1] ?? "";

    await page.goto(
      `http://demo-manufacturing.localhost:3000/activate-account?token=${encodeURIComponent(inviteToken)}`,
      { waitUntil: "networkidle" },
    );
    await expect(page.getByText("E2E Provisioned Admin")).toBeVisible();

    const invPass = `InvitePass-${crypto.randomBytes(6).toString("base64url")}!88`;
    await page.getByTestId("activate-new-password").fill(invPass);
    await page.getByTestId("activate-confirm-password").fill(invPass);
    await page.getByTestId("activate-submit-btn").click();

    await page.waitForURL("**/auth/mfa/setup");
    await expect(page.getByTestId("mfa-qr-image-masked")).toBeVisible();
    await page.getByTestId("mfa-reveal-secret-btn").click();
    const manualKey = (await page.getByTestId("mfa-manual-key").textContent())?.trim() ?? "";
    const code = generateTotp(manualKey, cfg.MFA_ISSUER);
    await fillOtpDigits(page, code);
    await page.getByTestId("mfa-confirm-submit-btn").click();

    await expect(page.getByTestId("recovery-codes-grid")).toBeVisible();
    await page.getByLabel("I have saved these recovery codes in a secure location.").check();
    await page.getByTestId("mfa-enrollment-continue-btn").click();

    await page.waitForURL("**/dashboard");
    await expect(page.getByTestId("dashboard-heading")).toContainText(
      "Plantivo Demo Manufacturing",
    );
  });

  test("Scenario 8: Simultaneous isolated Platform Console and Customer ERP sessions & unauthenticated redirect", async ({
    page,
    browser,
  }) => {
    // 1. Verify unauthenticated user on protected ERP route redirects to /login
    const anonCtx = await browser.newContext();
    const anonPage = await anonCtx.newPage();
    try {
      await anonPage.goto("http://demo-manufacturing.localhost:3000/dashboard", {
        waitUntil: "networkidle",
      });
      await anonPage.waitForURL("**/login");
    } finally {
      await anonCtx.close();
    }

    // 2. Sign into Platform Console on admin.localhost:3001 via MFA verification screen
    await page.goto("http://admin.localhost:3001/login", { waitUntil: "networkidle" });
    await page.getByTestId("console-email-input").fill("platform.owner@plantivo-dev.test");
    await page.getByTestId("console-password-input").fill(e2ePassphrase);
    await page.getByTestId("console-signin-submit-btn").click();

    await page.waitForURL(/\/auth\/mfa\/(verify|setup)/);
    if (page.url().includes("/auth/mfa/setup")) {
      await page.getByTestId("console-mfa-reveal-secret-btn").click();
      const setupKey =
        (await page.getByTestId("console-mfa-manual-key").textContent())?.trim() ?? "";
      await fillOtpDigits(page, generateTotp(setupKey, cfg.MFA_ISSUER));
      await page.getByTestId("console-mfa-confirm-btn").click();
      await expect(page.getByTestId("recovery-codes-grid")).toBeVisible();
      await page.getByLabel("I have saved these recovery codes in a secure location.").check();
      await page.getByTestId("console-mfa-enrollment-continue-btn").click();
    } else {
      await expect(page.getByText("Platform MFA verification")).toBeVisible();
      await maybeCapture(page, "console-mfa-verify.png");
      const nextCode = generateTotp(platformMfaManualKey, cfg.MFA_ISSUER, 1);
      await fillOtpDigits(page, nextCode);
      await page.getByTestId("console-mfa-verify-submit-btn").click();
    }
    await page.waitForURL("**/dashboard");
    await expect(page.getByTestId("console-dashboard-heading")).toBeVisible();

    // 3. In the EXACT SAME browser context, sign into Customer ERP on demo-manufacturing.localhost:3000
    await page.goto("http://demo-manufacturing.localhost:3000/login", { waitUntil: "networkidle" });
    await page.getByTestId("input-email").fill("operator.a1@plantivo-dev.test");
    await page.getByTestId("input-password").fill(e2ePassphrase);
    await page.getByTestId("signin-submit-btn").click();
    await page.waitForURL("**/dashboard");
    await expect(page.getByTestId("dashboard-heading")).toContainText(
      "Plantivo Demo Manufacturing",
    );

    // 4. Revisit Console dashboard — Platform Console session stays intact alongside Customer ERP session!
    await page.goto("http://admin.localhost:3001/dashboard", { waitUntil: "networkidle" });
    await expect(page.getByTestId("console-dashboard-heading")).toBeVisible();
    await expect(page.getByTestId("console-role-badge")).toHaveText("PLATFORM_OWNER");

    // 5. Revisit Customer ERP dashboard — stays intact too!
    await page.goto("http://demo-manufacturing.localhost:3000/dashboard", {
      waitUntil: "networkidle",
    });
    await expect(page.getByTestId("dashboard-heading")).toContainText(
      "Plantivo Demo Manufacturing",
    );
  });

  test("Scenario 9: Restricted account and expired subscription security pages", async ({
    page,
  }) => {
    await page.goto("http://demo-manufacturing.localhost:3000/account-restricted", {
      waitUntil: "networkidle",
    });
    await expect(page.getByTestId("account-restricted-alert")).toBeVisible();
    await expect(page.getByRole("link", { name: "Return to Sign In" })).toBeVisible();

    await page.goto("http://demo-manufacturing.localhost:3000/subscription-expired", {
      waitUntil: "networkidle",
    });
    await expect(page.getByTestId("subscription-expired-alert")).toBeVisible();
    await expect(page.getByRole("link", { name: "Account Security Settings" })).toBeVisible();

    await page.goto("http://admin.localhost:3001/account-restricted", {
      waitUntil: "networkidle",
    });
    await expect(page.getByText(/suspended|restricted|control plane/i).first()).toBeVisible();
  });
});
