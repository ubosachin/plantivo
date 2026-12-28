import fs from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { e2eAdminLocalhostUrl, e2eApiUrl, e2eTenantUrl, e2eWebUrl } from "./e2e-env.js";

const screenshotDir = process.env["E2E_SCREENSHOT_DIR"] || "";

async function maybeCapture(page: Page, fileName: string) {
  if (!screenshotDir) return;
  fs.mkdirSync(screenshotDir, { recursive: true });
  await page.screenshot({ path: path.join(screenshotDir, fileName), fullPage: true });
}

test.describe("Test Group J — Plantivo Web, Console & End-to-End API Integration", () => {
  test("loads customer application with live backend, DB, migration & worker status", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(e2eWebUrl("/"), { waitUntil: "networkidle" });

    await expect(page.getByText("PLANTIVO", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("One Platform. Every Operation.")).toBeVisible();
    await expect(page.getByText("Operational").first()).toBeVisible();
    await expect(page.getByText("Connected").first()).toBeVisible();
    await expect(page.getByText("Ready").first()).toBeVisible();

    // Verify manual refresh updates check timestamp cleanly
    const beforeRefresh = await page.getByTestId("last-check-time").textContent();
    await page.waitForTimeout(50);
    await page.getByTestId("refresh-telemetry-btn").click();
    await expect(page.getByTestId("last-check-time")).not.toHaveText(beforeRefresh ?? "never");

    // Verify development verification job dispatch form works end-to-end
    await page.getByLabel("Verification Job Note").fill("Playwright E2E verification job");
    await page.getByRole("button", { name: "Dispatch Verification Job" }).click();
    await expect(page.getByText("Verification Job Queued")).toBeVisible();

    await maybeCapture(page, "web-default-desktop.png");
    expect(pageErrors).toEqual([]);
  });

  test("resolves distinct tenant white-label branding across subdomains and warns on unknown tenant", async ({
    page,
  }) => {
    await page.goto(e2eTenantUrl("demo-manufacturing"), { waitUntil: "networkidle" });
    await expect(page.getByTestId("branding-display-name")).toHaveText(
      "Plantivo Demo Manufacturing",
    );
    await expect(page.getByTestId("branding-tenant-slug")).toHaveText("demo-manufacturing");
    await maybeCapture(page, "web-tenant-a.png");

    await page.goto(e2eTenantUrl("demo-industries"), { waitUntil: "networkidle" });
    await expect(page.getByTestId("branding-display-name")).toHaveText("Plantivo Demo Industries");
    await expect(page.getByTestId("branding-tenant-slug")).toHaveText("demo-industries");
    await maybeCapture(page, "web-tenant-b.png");

    await page.goto(e2eTenantUrl("unknown-tenant"), { waitUntil: "networkidle" });
    await expect(page.getByText("Unknown Tenant Hostname")).toBeVisible();
    await expect(page.getByTestId("branding-display-name")).toHaveText("Plantivo");
    await expect(page.getByTestId("branding-tenant-slug")).toHaveText("none (platform default)");
  });

  test("displays error state when backend is unavailable and recovers on retry", async ({
    page,
  }) => {
    await page.goto(e2eWebUrl("/"), { waitUntil: "networkidle" });

    let blockBackend = true;
    await page.route("**/api/v1/**", async (route) => {
      if (blockBackend) {
        await route.abort("failed");
        return;
      }
      await route.continue();
    });

    await page.getByTestId("refresh-telemetry-btn").click();
    await expect(page.getByText("Backend API Unavailable")).toBeVisible();

    blockBackend = false;
    await page.getByRole("button", { name: "Retry Connection" }).click();
    await expect(page.getByText("Backend API Unavailable")).toHaveCount(0);
    await expect(page.getByText("Operational").first()).toBeVisible();
  });

  test("loads Plantivo Console with restricted Phase 1 state and zero fake data", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(e2eAdminLocalhostUrl("/"), { waitUntil: "networkidle" });
    await expect(
      page.getByRole("heading", { name: "Plantivo Console — Platform Administration" }),
    ).toBeVisible();
    await expect(page.getByText("Restricted Phase 1 Development Entry")).toBeVisible();
    await expect(
      page.getByText("Platform Administration Console Reserved for Phase 3"),
    ).toBeVisible();
    await expect(page.getByText("Connected").first()).toBeVisible();

    await maybeCapture(page, "admin-console-desktop.png");
    expect(pageErrors).toEqual([]);
  });

  test("rejects unauthenticated access on protected API routes and supports mobile viewport", async ({
    page,
    request,
  }) => {
    for (const pathName of [
      "/api/v1/tenant/context",
      "/api/v1/tenant/entitlements",
      "/api/v1/tenant/usage",
    ]) {
      const res = await request.get(e2eApiUrl(pathName));
      expect(res.status()).toBe(401);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(e2eWebUrl("/"), { waitUntil: "networkidle" });
    const overflowWeb = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflowWeb).toBe(false);
    await maybeCapture(page, "web-mobile.png");

    await page.goto(e2eAdminLocalhostUrl("/"), { waitUntil: "networkidle" });
    const overflowAdmin = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflowAdmin).toBe(false);
  });
});
