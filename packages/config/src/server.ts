import fs from "node:fs";
import path from "node:path";

import dotenv from "dotenv";
import { z } from "zod";

let envLoaded = false;

export function loadDotEnvIfPresent(startDir: string = process.cwd()): void {
  if (envLoaded) {
    return;
  }
  envLoaded = true;

  let currentDir = path.resolve(startDir);
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = path.join(currentDir, ".env");
    if (fs.existsSync(candidate)) {
      dotenv.config({ path: candidate, override: false, quiet: true });
      return;
    }
    const parentDir = path.dirname(currentDir);
    if (parentDir === currentDir) {
      break;
    }
    currentDir = parentDir;
  }
}

const booleanString = z.union([z.boolean(), z.string()]).transform((val) => {
  if (typeof val === "boolean") return val;
  return val.toLowerCase() === "true" || val === "1";
});

const DEV_DEFAULT_STORAGE_SECRET = "plantivo-local-dev-storage-signing-secret-change-in-prod";
const DEV_DEFAULT_MFA_ENCRYPTION_KEY =
  "6b65792d706c616e7469766f2d6465762d6d66612d3031323334353637383961";

const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_ENV: z.enum(["development", "test", "staging", "production"]).default("development"),
  APP_NAME: z.string().trim().min(1).default("Plantivo"),
  APP_VERSION: z.string().trim().min(1).default("0.1.0"),
  APP_TIMEZONE: z.string().trim().min(1).default("Asia/Kolkata"),

  WEB_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  ADMIN_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),

  WEB_ORIGIN: z.string().trim().url().default("http://localhost:3000"),
  ADMIN_ORIGIN: z.string().trim().url().default("http://localhost:3001"),
  API_INTERNAL_URL: z.string().trim().url().default("http://127.0.0.1:4000"),
  PLATFORM_ADMIN_URL: z.string().trim().url().default("http://admin.localhost:3001"),
  TENANT_APP_URL: z.string().trim().url().default("http://app.localhost:3000"),

  PLATFORM_BASE_DOMAIN: z.string().trim().toLowerCase().min(1).default("localhost"),
  PLATFORM_ADMIN_HOST: z.string().trim().toLowerCase().min(1).default("admin.localhost"),
  TENANT_SUBDOMAINS_ENABLED: booleanString.default(true),
  CUSTOM_DOMAINS_ENABLED: booleanString.default(false),
  TRUSTED_PROXY_CIDRS: z
    .string()
    .default("127.0.0.1/32,::1/128")
    .transform((value) =>
      value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    ),

  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://plantivo_api:plantivo_dev_api_pass@127.0.0.1:5432/plantivo"),
  MIGRATION_DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://plantivo_migrator:plantivo_dev_migrator_pass@127.0.0.1:5432/plantivo"),
  WORKER_DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://plantivo_worker:plantivo_dev_worker_pass@127.0.0.1:5432/plantivo"),
  PLATFORM_DATABASE_URL: z
    .string()
    .min(1)
    .default(
      "postgresql://plantivo_platform_api:plantivo_dev_platform_pass@127.0.0.1:5432/plantivo",
    ),
  TEST_DATABASE_URL: z
    .string()
    .min(1)
    .default(
      "postgresql://plantivo_migrator:plantivo_dev_migrator_pass@127.0.0.1:5432/plantivo_test",
    ),

  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  DATABASE_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(500).max(60000).default(5000),
  DATABASE_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(300000).default(30000),
  DATABASE_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(500).max(120000).default(15000),

  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  CORS_ALLOWED_ORIGINS: z
    .string()
    .default("http://localhost:3000,http://localhost:3001,http://localhost:8080")
    .transform((value) =>
      value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    ),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60000),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(120),

  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  LOCAL_STORAGE_PATH: z.string().trim().min(1).default("./storage/local"),
  STORAGE_MAX_FILE_SIZE_BYTES: z.coerce.number().int().min(1024).default(10485760),
  STORAGE_SIGNING_SECRET: z.string().min(16).default(DEV_DEFAULT_STORAGE_SECRET),

  AWS_REGION: z.string().trim().default("ap-south-1"),
  AWS_S3_BUCKET: z.string().trim().optional(),
  AWS_ACCESS_KEY_ID: z.string().trim().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().trim().optional(),

  WORKER_HEARTBEAT_INTERVAL_MS: z.coerce.number().int().min(1000).default(15000),
  WORKER_STALE_AFTER_MS: z.coerce.number().int().min(5000).default(60000),

  // Phase 2 — Authentication, Sessions, MFA & Email Delivery
  PLATFORM_SESSION_COOKIE_NAME: z.string().trim().optional(),
  TENANT_SESSION_COOKIE_NAME: z.string().trim().optional(),
  AUTH_COOKIE_SECURE: booleanString.optional(),

  PLATFORM_SESSION_IDLE_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
  PLATFORM_SESSION_ABSOLUTE_HOURS: z.coerce.number().int().min(1).max(168).default(8),
  PLATFORM_REAUTH_MINUTES: z.coerce.number().int().min(1).max(60).default(5),

  TENANT_SESSION_IDLE_MINUTES: z.coerce.number().int().min(1).max(1440).default(30),
  TENANT_SESSION_ABSOLUTE_HOURS: z.coerce.number().int().min(1).max(168).default(12),
  TENANT_REAUTH_MINUTES: z.coerce.number().int().min(1).max(60).default(10),

  AUTH_CHALLENGE_TTL_MINUTES: z.coerce.number().int().min(1).max(30).default(5),
  PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(5).max(120).default(15),
  ACCOUNT_INVITATION_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(24),

  LOGIN_FAILURE_THRESHOLD: z.coerce.number().int().min(3).max(20).default(5),
  LOGIN_RESTRICTION_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),

  MFA_ISSUER: z.string().trim().min(1).max(64).default("Plantivo"),
  MFA_ENCRYPTION_KEY: z.string().trim().min(32).default(DEV_DEFAULT_MFA_ENCRYPTION_KEY),
  MFA_ENCRYPTION_KEY_VERSION: z.string().trim().min(1).max(32).default("v1"),
  MFA_PREVIOUS_ENCRYPTION_KEYS: z.string().trim().optional(),

  PASSWORD_HASH_MEMORY_KIB: z.coerce.number().int().min(19456).default(19456),
  PASSWORD_HASH_ITERATIONS: z.coerce.number().int().min(2).default(2),
  PASSWORD_HASH_PARALLELISM: z.coerce.number().int().min(1).default(1),

  EMAIL_DRIVER: z.enum(["local", "smtp"]).default("local"),
  LOCAL_MAILBOX_PATH: z.string().trim().min(1).default("./storage/mailbox"),
  SMTP_HOST: z.string().trim().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
  SMTP_SECURE: booleanString.default(false),
  SMTP_USER: z.string().trim().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM_ADDRESS: z.string().trim().email().default("no-reply@plantivo.local"),
  SMTP_FROM_NAME: z.string().trim().min(1).default("Plantivo"),
});

export type ServerConfig = Omit<
  z.infer<typeof serverEnvSchema>,
  "PLATFORM_SESSION_COOKIE_NAME" | "TENANT_SESSION_COOKIE_NAME" | "AUTH_COOKIE_SECURE"
> & {
  PLATFORM_SESSION_COOKIE_NAME: string;
  TENANT_SESSION_COOKIE_NAME: string;
  AUTH_COOKIE_SECURE: boolean;
};

export function loadServerConfig(rawEnv?: Record<string, string | undefined>): ServerConfig {
  if (!rawEnv) {
    loadDotEnvIfPresent();
  }
  const source = rawEnv ?? process.env;
  const parsed = serverEnvSchema.parse(source);
  const isProd = parsed.NODE_ENV === "production" || parsed.APP_ENV === "production";

  const authCookieSecure = parsed.AUTH_COOKIE_SECURE ?? isProd;
  const platformCookieName =
    parsed.PLATFORM_SESSION_COOKIE_NAME && parsed.PLATFORM_SESSION_COOKIE_NAME.length > 0
      ? parsed.PLATFORM_SESSION_COOKIE_NAME
      : isProd || authCookieSecure
        ? "__Host-plantivo-console"
        : "plantivo_console_sid";

  const tenantCookieName =
    parsed.TENANT_SESSION_COOKIE_NAME && parsed.TENANT_SESSION_COOKIE_NAME.length > 0
      ? parsed.TENANT_SESSION_COOKIE_NAME
      : isProd || authCookieSecure
        ? "__Host-plantivo-erp"
        : "plantivo_erp_sid";

  if (platformCookieName === tenantCookieName) {
    throw new Error("PLATFORM_SESSION_COOKIE_NAME and TENANT_SESSION_COOKIE_NAME must differ.");
  }

  if (isProd) {
    const requiredInProd = [
      "DATABASE_URL",
      "MIGRATION_DATABASE_URL",
      "WORKER_DATABASE_URL",
      "PLATFORM_DATABASE_URL",
      "STORAGE_SIGNING_SECRET",
      "MFA_ENCRYPTION_KEY",
      "CORS_ALLOWED_ORIGINS",
    ] as const;

    for (const key of requiredInProd) {
      if (!source[key] || source[key]!.trim().length === 0) {
        throw new Error(`Missing required production environment variable: ${key}`);
      }
    }

    if (
      parsed.STORAGE_SIGNING_SECRET === DEV_DEFAULT_STORAGE_SECRET ||
      parsed.STORAGE_SIGNING_SECRET.includes("change-in-prod")
    ) {
      throw new Error("STORAGE_SIGNING_SECRET must not use the development default in production.");
    }

    if (
      parsed.MFA_ENCRYPTION_KEY === DEV_DEFAULT_MFA_ENCRYPTION_KEY ||
      parsed.MFA_ENCRYPTION_KEY.includes("change-in-prod")
    ) {
      throw new Error("MFA_ENCRYPTION_KEY must not use the development default in production.");
    }

    if (!authCookieSecure) {
      throw new Error("AUTH_COOKIE_SECURE cannot be false in production.");
    }

    if (!platformCookieName.startsWith("__Host-") || !tenantCookieName.startsWith("__Host-")) {
      throw new Error("Production session cookies must use the __Host- cookie prefix.");
    }

    if (parsed.DATABASE_URL.includes("plantivo_dev_")) {
      throw new Error("DATABASE_URL must not use development credentials in production.");
    }

    if (parsed.STORAGE_DRIVER === "s3" && !parsed.AWS_S3_BUCKET) {
      throw new Error("AWS_S3_BUCKET is required when STORAGE_DRIVER=s3 in production.");
    }

    if (parsed.EMAIL_DRIVER === "smtp" && (!parsed.SMTP_HOST || parsed.SMTP_HOST.length === 0)) {
      throw new Error("SMTP_HOST is required when EMAIL_DRIVER=smtp in production.");
    }
  }

  return {
    ...parsed,
    PLATFORM_SESSION_COOKIE_NAME: platformCookieName,
    TENANT_SESSION_COOKIE_NAME: tenantCookieName,
    AUTH_COOKIE_SECURE: authCookieSecure,
  };
}
