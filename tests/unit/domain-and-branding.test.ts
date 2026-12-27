import { describe, expect, it } from "vitest";

import {
  classifyHostKind,
  extractEffectiveHost,
  isReservedSubdomain,
  normalizeHostname,
  sanitizeTenantBranding,
  validateTenantDomainCandidate,
} from "../../packages/tenancy/src/index.js";

describe("Domain normalization & reserved subdomain protection", () => {
  it("normalizes ports, trailing dots, case, and CSV headers", () => {
    expect(normalizeHostname("DEMO-Manufacturing.Localhost:3000.")).toBe(
      "demo-manufacturing.localhost",
    );
    expect(normalizeHostname("tenant-a.plantivo.com, proxy.internal")).toBe(
      "tenant-a.plantivo.com",
    );
    expect(normalizeHostname("invalid host !!")).toBeNull();
  });

  it("blocks reserved subdomains from tenant registration", () => {
    for (const reserved of [
      "admin",
      "api",
      "app",
      "www",
      "mail",
      "support",
      "billing",
      "status",
      "docs",
      "assets",
      "cdn",
      "auth",
    ]) {
      expect(isReservedSubdomain(reserved)).toBe(true);
      const check = validateTenantDomainCandidate({
        hostname: `${reserved}.plantivo.com`,
        domainType: "SUBDOMAIN",
        platformBaseDomain: "plantivo.com",
      });
      expect(check.valid).toBe(false);
    }

    const valid = validateTenantDomainCandidate({
      hostname: "acme-steel.plantivo.com",
      domainType: "SUBDOMAIN",
      platformBaseDomain: "plantivo.com",
    });
    expect(valid.valid).toBe(true);
    expect(valid.normalizedHostname).toBe("acme-steel.plantivo.com");
  });

  it("only trusts X-Forwarded-Host from configured trusted proxy CIDRs", () => {
    const trusted = extractEffectiveHost({
      hostHeader: "internal-api:4000",
      forwardedHostHeader: "demo-manufacturing.localhost",
      remoteAddress: "127.0.0.1",
      trustedProxyCidrs: ["127.0.0.1/32"],
    });
    expect(trusted).toBe("demo-manufacturing.localhost");

    const untrusted = extractEffectiveHost({
      hostHeader: "api.localhost",
      forwardedHostHeader: "demo-manufacturing.localhost",
      remoteAddress: "203.0.113.42",
      trustedProxyCidrs: ["127.0.0.1/32"],
    });
    expect(untrusted).toBe("api.localhost");
  });

  it("classifies platform hosts separately from tenant hosts", () => {
    const cfg = { PLATFORM_BASE_DOMAIN: "plantivo.com", PLATFORM_ADMIN_HOST: "admin.plantivo.com" };
    expect(classifyHostKind("admin.plantivo.com", cfg).hostKind).toBe("PLATFORM_ADMIN");
    expect(classifyHostKind("api.plantivo.com", cfg).hostKind).toBe("PLATFORM_API");
    expect(classifyHostKind("app.plantivo.com", cfg).hostKind).toBe("CUSTOMER_APP");
    expect(classifyHostKind("demo.plantivo.com", cfg).hostKind).toBe("TENANT");
  });
});

describe("Branding sanitization & fallback safety", () => {
  const tenantId = "10000000-0000-4000-8000-000000000001";
  const otherTenantId = "10000000-0000-4000-8000-000000000002";

  it("strips unsafe colors, HTML/script strings, and cross-tenant asset keys", () => {
    const sanitized = sanitizeTenantBranding(
      {
        displayName: "<script>alert(1)</script>",
        primaryColor: "javascript:alert(1)",
        secondaryColor: "#0C302C",
        accentColor: "not-a-color",
        logoObjectKey: `tenants/${otherTenantId}/branding/logo.png`,
        faviconObjectKey: "https://evil.example/favicon.ico",
        loginImageObjectKey: `tenants/${tenantId}/branding/bg.png`,
      },
      tenantId,
    );

    expect(sanitized.displayName).toBe("Plantivo");
    expect(sanitized.primaryColor).toBe("#123B36");
    expect(sanitized.secondaryColor).toBe("#0C302C");
    expect(sanitized.accentColor).toBe("#14B88A");
    expect(sanitized.logoObjectKey).toBeNull();
    expect(sanitized.faviconObjectKey).toBeNull();
    expect(sanitized.loginImageObjectKey).toBe(`tenants/${tenantId}/branding/bg.png`);
  });

  it("suppresses synthetic development email addresses in production mode", () => {
    const prodSanitized = sanitizeTenantBranding(
      {
        displayName: "Acme Steel",
        supportEmail: "support@demo-manufacturing.plantivo-dev.test",
      },
      tenantId,
      { suppressDevEmail: true },
    );
    expect(prodSanitized.supportEmail).toBeNull();

    const realEmailPreserved = sanitizeTenantBranding(
      {
        displayName: "Acme Steel",
        supportEmail: "support@acmesteel.co.in",
      },
      tenantId,
      { suppressDevEmail: true },
    );
    expect(realEmailPreserved.supportEmail).toBe("support@acmesteel.co.in");
  });
});
