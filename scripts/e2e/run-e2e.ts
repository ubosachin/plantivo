import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { buildE2eServerEnv, getE2eRuntimeConfig } from "../../tests/e2e/e2e-env.js";

const rootDir = process.cwd();
const e2eConfig = getE2eRuntimeConfig(process.env);
const e2eEnv = buildE2eServerEnv(e2eConfig, process.env);

function runCommand(command: string, args: string[], env: Record<string, string>): void {
  execFileSync(command, args, {
    cwd: rootDir,
    env,
    stdio: "inherit",
  });
}

function routesManifestTargetsE2eApi(appDir: string): boolean {
  const manifestPath = path.join(rootDir, appDir, ".next/routes-manifest.json");
  const buildIdPath = path.join(rootDir, appDir, ".next/BUILD_ID");
  if (!fs.existsSync(manifestPath) || !fs.existsSync(buildIdPath)) {
    return false;
  }
  try {
    const manifestRaw = fs.readFileSync(manifestPath, "utf8");
    return manifestRaw.includes(`${e2eConfig.apiInternalUrl}/api/v1/:path*`);
  } catch {
    return false;
  }
}

function main(): void {
  const skipBuild = process.env["E2E_SKIP_BUILD"] === "1";

  const apiEntry = path.join(rootDir, "apps/api/dist/server.js");
  const workerEntry = path.join(rootDir, "apps/worker/dist/index.js");

  if (!skipBuild || !fs.existsSync(apiEntry) || !fs.existsSync(workerEntry)) {
    console.log("[e2e] Ensuring backend API & worker production bundles are built...");
    runCommand("pnpm", ["--filter", "@plantivo/api...", "build"], e2eEnv);
    runCommand("pnpm", ["--filter", "@plantivo/worker...", "build"], e2eEnv);
  }

  const webMatches = routesManifestTargetsE2eApi("apps/web");
  const adminMatches = routesManifestTargetsE2eApi("apps/admin");

  if (!skipBuild || !webMatches || !adminMatches) {
    console.log(
      `[e2e] Building @plantivo/web & @plantivo/admin production bundles for API_INTERNAL_URL=${e2eConfig.apiInternalUrl}...`,
    );
    const nextBuildEnv: Record<string, string> = {
      ...e2eEnv,
      NODE_ENV: "production",
    };
    runCommand("pnpm", ["--filter", "@plantivo/web...", "build"], nextBuildEnv);
    runCommand("pnpm", ["--filter", "@plantivo/admin...", "build"], nextBuildEnv);
  }

  const passThroughArgs = process.argv.slice(2);
  console.log(
    `[e2e] Starting Playwright on isolated ports web=${e2eConfig.webPort}, admin=${e2eConfig.adminPort}, api=${e2eConfig.apiPort}`,
  );
  runCommand("pnpm", ["exec", "playwright", "test", ...passThroughArgs], e2eEnv);
}

main();
