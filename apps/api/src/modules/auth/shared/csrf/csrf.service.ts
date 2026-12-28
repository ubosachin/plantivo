import crypto from "node:crypto";

import type { ServerConfig } from "@plantivo/config/server";
import type { AuthenticationRealm } from "@plantivo/contracts";
import { timingSafeHexEquals } from "@plantivo/database";
import { resolveTenantFromHost } from "@plantivo/tenancy";
import type { Request, Response } from "express";
import type { Pool } from "pg";

import { AppError } from "../../../../common/errors.js";

const PLATFORM_PRE_CSRF_COOKIE = "plantivo_console_precsrf";
const TENANT_PRE_CSRF_COOKIE = "plantivo_erp_precsrf";

export function getPreCsrfCookieName(realm: AuthenticationRealm): string {
  return realm === "PLATFORM" ? PLATFORM_PRE_CSRF_COOKIE : TENANT_PRE_CSRF_COOKIE;
}

export function computeSessionCsrfToken(params: {
  realm: AuthenticationRealm;
  sessionId: string;
  csrfTokenHash: string;
  secret: string;
}): string {
  return crypto
    .createHmac("sha256", params.secret)
    .update(`session:${params.realm}:${params.sessionId}:${params.csrfTokenHash}`)
    .digest("base64url");
}

export function computePreLoginCsrfToken(params: {
  realm: AuthenticationRealm;
  preNonce: string;
  secret: string;
}): string {
  return crypto
    .createHmac("sha256", params.secret)
    .update(`pre:${params.realm}:${params.preNonce}`)
    .digest("base64url");
}

export function issuePreLoginCsrfCookie(params: {
  res: Response;
  realm: AuthenticationRealm;
  config: ServerConfig;
}): string {
  const preNonce = crypto.randomBytes(32).toString("base64url");
  const cookieName = getPreCsrfCookieName(params.realm);
  params.res.cookie(cookieName, preNonce, {
    httpOnly: true,
    secure: params.config.AUTH_COOKIE_SECURE,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 1000,
  });

  return computePreLoginCsrfToken({
    realm: params.realm,
    preNonce,
    secret: params.config.STORAGE_SIGNING_SECRET,
  });
}

export function readCookieValue(req: Request, cookieName: string): string | null {
  const cookies = (req as Request & { cookies?: Record<string, string | undefined> }).cookies;
  if (cookies && typeof cookies[cookieName] === "string" && cookies[cookieName]!.length > 0) {
    return cookies[cookieName]!;
  }
  const rawCookieHeader = req.header("cookie");
  if (!rawCookieHeader) return null;
  for (const part of rawCookieHeader.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === cookieName) {
      return decodeURIComponent(part.slice(eqIdx + 1).trim());
    }
  }
  return null;
}

export async function assertAllowedRealmOrigin(params: {
  req: Request;
  realm: AuthenticationRealm;
  pool: Pool;
  config: ServerConfig;
}): Promise<void> {
  const originHeader = params.req.header("origin");
  const refererHeader = params.req.header("referer");
  const rawSource = originHeader ?? refererHeader;

  if (!rawSource) {
    // Non-browser API clients without Origin/Referer still must satisfy CSRF token validation
    return;
  }

  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(rawSource);
  } catch {
    throw new AppError({
      statusCode: 403,
      code: "ORIGIN_NOT_ALLOWED",
      message: "Request origin is malformed or disallowed.",
    });
  }

  const normalizedOrigin = `${parsedOrigin.protocol}//${parsedOrigin.host}`.toLowerCase();
  const originHostname = parsedOrigin.hostname.toLowerCase();
  const isProd = params.config.NODE_ENV === "production" || params.config.APP_ENV === "production";

  if (isProd && parsedOrigin.protocol !== "https:") {
    throw new AppError({
      statusCode: 403,
      code: "ORIGIN_NOT_ALLOWED",
      message: "HTTPS origin is required in production.",
    });
  }

  if (params.realm === "PLATFORM") {
    const adminOrigin = new URL(params.config.PLATFORM_ADMIN_URL).origin.toLowerCase();
    const configuredAdminOrigin = new URL(params.config.ADMIN_ORIGIN).origin.toLowerCase();
    const allowedSet = new Set([
      adminOrigin,
      configuredAdminOrigin,
      ...params.config.CORS_ALLOWED_ORIGINS.map((o) => o.toLowerCase()).filter(
        (o) =>
          o.includes("admin.") ||
          o.includes(`:${params.config.ADMIN_PORT}`) ||
          (!isProd && o === `http://${params.config.PLATFORM_ADMIN_HOST}:8080`),
      ),
    ]);
    if (
      allowedSet.has(normalizedOrigin) ||
      originHostname === params.config.PLATFORM_ADMIN_HOST.toLowerCase()
    ) {
      return;
    }
    throw new AppError({
      statusCode: 403,
      code: "ORIGIN_NOT_ALLOWED",
      message: "Origin is not permitted for Plantivo Console authentication.",
    });
  }

  // TENANT realm origin validation
  const allowedStaticTenantOrigins = new Set([
    new URL(params.config.TENANT_APP_URL).origin.toLowerCase(),
    new URL(params.config.WEB_ORIGIN).origin.toLowerCase(),
    ...params.config.CORS_ALLOWED_ORIGINS.map((o) => o.toLowerCase()),
  ]);

  if (allowedStaticTenantOrigins.has(normalizedOrigin)) {
    return;
  }

  const hostRes = await resolveTenantFromHost(params.pool, originHostname, params.config);
  if (
    hostRes.hostKind === "CUSTOMER_APP" ||
    (hostRes.tenant && (hostRes.tenant.status === "ACTIVE" || hostRes.tenant.status === "TRIAL"))
  ) {
    return;
  }

  throw new AppError({
    statusCode: 403,
    code: "ORIGIN_NOT_ALLOWED",
    message: "Origin is not authorized for tenant authentication.",
  });
}

export function validateCsrfTokenForRequest(params: {
  req: Request;
  realm: AuthenticationRealm;
  config: ServerConfig;
  activeSession?: { sessionId: string; csrfTokenHash: string } | null;
}): void {
  const headerToken = params.req.header("x-csrf-token");
  if (!headerToken || headerToken.length < 16) {
    throw new AppError({
      statusCode: 403,
      code: "CSRF_TOKEN_INVALID",
      message: "Security CSRF verification failed. Refresh the page and try again.",
    });
  }

  if (params.activeSession) {
    const expected = computeSessionCsrfToken({
      realm: params.realm,
      sessionId: params.activeSession.sessionId,
      csrfTokenHash: params.activeSession.csrfTokenHash,
      secret: params.config.STORAGE_SIGNING_SECRET,
    });
    if (!timingSafeHexEquals(headerToken, expected)) {
      throw new AppError({
        statusCode: 403,
        code: "CSRF_TOKEN_INVALID",
        message: "Session CSRF token mismatch. Refresh and retry.",
      });
    }
    return;
  }

  const preNonce = readCookieValue(params.req, getPreCsrfCookieName(params.realm));
  if (!preNonce) {
    throw new AppError({
      statusCode: 403,
      code: "CSRF_TOKEN_INVALID",
      message: "Missing CSRF verification cookie. Refresh the page and retry.",
    });
  }

  const expectedPre = computePreLoginCsrfToken({
    realm: params.realm,
    preNonce,
    secret: params.config.STORAGE_SIGNING_SECRET,
  });

  if (!timingSafeHexEquals(headerToken, expectedPre)) {
    throw new AppError({
      statusCode: 403,
      code: "CSRF_TOKEN_INVALID",
      message: "Invalid CSRF token. Refresh the page and retry.",
    });
  }
}
