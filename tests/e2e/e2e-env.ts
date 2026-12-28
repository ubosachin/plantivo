import { loadDotEnvIfPresent } from "@plantivo/config/server";

export interface E2eRuntimeConfig {
  webPort: number;
  adminPort: number;
  apiPort: number;
  webOrigin: string;
  adminOrigin: string;
  apiInternalUrl: string;
  tenantAppUrl: string;
  platformAdminUrl: string;
  corsAllowedOrigins: string;
  rateLimitMax: string;
}

function parsePort(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`Invalid E2E port value: '${raw}'`);
  }
  return parsed;
}

export function getE2eRuntimeConfig(
  rawEnv: Record<string, string | undefined> = process.env,
): E2eRuntimeConfig {
  loadDotEnvIfPresent();
  const webPort = parsePort(rawEnv["E2E_WEB_PORT"], 3100);
  const adminPort = parsePort(rawEnv["E2E_ADMIN_PORT"], 3101);
  const apiPort = parsePort(rawEnv["E2E_API_PORT"], 4100);

  const webOrigin = `http://localhost:${webPort}`;
  const adminOrigin = `http://localhost:${adminPort}`;
  const apiInternalUrl = `http://127.0.0.1:${apiPort}`;
  const tenantAppUrl = `http://app.localhost:${webPort}`;
  const platformAdminUrl = `http://admin.localhost:${adminPort}`;

  const corsAllowedOrigins = [
    webOrigin,
    adminOrigin,
    tenantAppUrl,
    platformAdminUrl,
    `http://demo-manufacturing.localhost:${webPort}`,
    `http://demo-industries.localhost:${webPort}`,
    `http://demo-trading.localhost:${webPort}`,
    "http://localhost:8080",
  ].join(",");

  const rateLimitMax = rawEnv["E2E_RATE_LIMIT_MAX"]?.trim() || "5000";

  return {
    webPort,
    adminPort,
    apiPort,
    webOrigin,
    adminOrigin,
    apiInternalUrl,
    tenantAppUrl,
    platformAdminUrl,
    corsAllowedOrigins,
    rateLimitMax,
  };
}

export function buildE2eServerEnv(
  cfg: E2eRuntimeConfig,
  baseEnv: Record<string, string | undefined> = process.env,
): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(baseEnv)) {
    if (value !== undefined) {
      clean[key] = value;
    }
  }
  return {
    ...clean,
    NODE_ENV: "test",
    APP_ENV: "test",
    WEB_PORT: String(cfg.webPort),
    ADMIN_PORT: String(cfg.adminPort),
    API_PORT: String(cfg.apiPort),
    WEB_ORIGIN: cfg.webOrigin,
    ADMIN_ORIGIN: cfg.adminOrigin,
    API_INTERNAL_URL: cfg.apiInternalUrl,
    TENANT_APP_URL: cfg.tenantAppUrl,
    PLATFORM_ADMIN_URL: cfg.platformAdminUrl,
    CORS_ALLOWED_ORIGINS: cfg.corsAllowedOrigins,
    RATE_LIMIT_MAX: cfg.rateLimitMax,
  };
}

export function e2eWebUrl(pathname = "", cfg: E2eRuntimeConfig = getE2eRuntimeConfig()): string {
  return `${cfg.webOrigin}${pathname}`;
}

export function e2eAdminLocalhostUrl(
  pathname = "",
  cfg: E2eRuntimeConfig = getE2eRuntimeConfig(),
): string {
  return `${cfg.adminOrigin}${pathname}`;
}

export function e2eAdminUrl(pathname = "", cfg: E2eRuntimeConfig = getE2eRuntimeConfig()): string {
  return `${cfg.platformAdminUrl}${pathname}`;
}

export function e2eTenantUrl(
  subdomain: string,
  pathname = "",
  cfg: E2eRuntimeConfig = getE2eRuntimeConfig(),
): string {
  return `http://${subdomain}.localhost:${cfg.webPort}${pathname}`;
}

export function e2eApiUrl(pathname = "", cfg: E2eRuntimeConfig = getE2eRuntimeConfig()): string {
  return `${cfg.apiInternalUrl}${pathname}`;
}
