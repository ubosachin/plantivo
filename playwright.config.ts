import { defineConfig, devices } from "@playwright/test";

import { buildE2eServerEnv, getE2eRuntimeConfig } from "./tests/e2e/e2e-env.js";

const e2eConfig = getE2eRuntimeConfig();
const e2eEnv = buildE2eServerEnv(e2eConfig);

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: "list",
  timeout: 60000,
  globalSetup: "./tests/e2e/global-setup.ts",
  use: {
    baseURL: e2eConfig.webOrigin,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: "node apps/api/dist/server.js",
      url: `http://127.0.0.1:${e2eConfig.apiPort}/api/v1/health/live`,
      reuseExistingServer: process.env["E2E_REUSE_SERVER"] === "true",
      timeout: 30000,
      stdout: "pipe",
      stderr: "pipe",
      env: e2eEnv,
    },
    {
      command: `pnpm --filter @plantivo/web exec next start --port ${e2eConfig.webPort}`,
      url: `http://127.0.0.1:${e2eConfig.webPort}`,
      reuseExistingServer: process.env["E2E_REUSE_SERVER"] === "true",
      timeout: 45000,
      stdout: "pipe",
      stderr: "pipe",
      env: {
        ...e2eEnv,
        NODE_ENV: "production",
        PORT: String(e2eConfig.webPort),
      },
    },
    {
      command: `pnpm --filter @plantivo/admin exec next start --port ${e2eConfig.adminPort}`,
      url: `http://127.0.0.1:${e2eConfig.adminPort}`,
      reuseExistingServer: process.env["E2E_REUSE_SERVER"] === "true",
      timeout: 45000,
      stdout: "pipe",
      stderr: "pipe",
      env: {
        ...e2eEnv,
        NODE_ENV: "production",
        PORT: String(e2eConfig.adminPort),
      },
    },
  ],
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: e2eConfig.webOrigin,
      },
    },
  ],
});
