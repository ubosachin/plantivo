import { describe, expect, it } from "vitest";

import {
  evaluateUsageHealthStatus,
  getModuleImplementationState,
  resolveDateRangeWindow,
  sanitizeCsvCell,
} from "../../apps/api/src/modules/platform/console/console-helpers.js";
import {
  buildSafeCsvBuffer,
  buildSafeXlsxBuffer,
} from "../../apps/api/src/modules/platform/reports/spreadsheet-writer.js";
import {
  evaluatePlatformPermission,
  getPlatformRolePermissions,
  hasRecentPlatformReauthentication,
} from "../../packages/authorization/src/index.js";
import {
  ALL_PLATFORM_PERMISSION_CODES,
  type AuthenticatedPrincipal,
  type PlatformPrincipal,
} from "../../packages/contracts/src/index.js";
import { validatePlatformSubdomainSlug } from "../../packages/validation/src/index.js";

function makePlatformPrincipal(
  role: PlatformPrincipal["platformRole"],
  overrides?: Partial<PlatformPrincipal>,
): PlatformPrincipal {
  return {
    principalType: "PLATFORM_ADMIN",
    userId: "40000000-0000-4000-8000-000000000099",
    normalizedEmail: `${role.toLowerCase()}@plantivo-dev.test`,
    displayName: role,
    platformRole: role,
    platformMembershipId: "44000000-0000-4000-8000-000000000099",
    status: "active",
    mfaEnabled: true,
    authenticationLevel: "REAUTHENTICATED",
    lastReauthenticatedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe("Phase 3 Platform Console RBAC, Reauth, Quotas & Export Unit Tests", () => {
  it("enforces fixed 5-role Plantivo Console permission boundaries and blocks tenant principals", () => {
    const owner = makePlatformPrincipal("PLATFORM_OWNER");
    expect(getPlatformRolePermissions("PLATFORM_OWNER")).toHaveLength(
      ALL_PLATFORM_PERMISSION_CODES.length,
    );
    expect(evaluatePlatformPermission(owner, "platform.tenants.archive").allowed).toBe(true);
    expect(evaluatePlatformPermission(owner, "platform.team.manage").allowed).toBe(true);
    expect(evaluatePlatformPermission(owner, "platform.settings.update").allowed).toBe(true);

    const admin = makePlatformPrincipal("PLATFORM_ADMIN");
    expect(evaluatePlatformPermission(admin, "platform.tenants.create").allowed).toBe(true);
    expect(evaluatePlatformPermission(admin, "platform.tenants.suspend").allowed).toBe(true);
    expect(evaluatePlatformPermission(admin, "platform.entitlements.manage").allowed).toBe(true);
    expect(evaluatePlatformPermission(admin, "platform.tenants.archive").allowed).toBe(false);
    expect(evaluatePlatformPermission(admin, "platform.team.manage").allowed).toBe(false);
    expect(evaluatePlatformPermission(admin, "platform.settings.update").allowed).toBe(false);

    const support = makePlatformPrincipal("PLATFORM_SUPPORT");
    expect(evaluatePlatformPermission(support, "platform.tenants.read").allowed).toBe(true);
    expect(evaluatePlatformPermission(support, "platform.tenant_admins.resend").allowed).toBe(true);
    expect(evaluatePlatformPermission(support, "platform.tenants.suspend").allowed).toBe(false);
    expect(evaluatePlatformPermission(support, "platform.subscriptions.assign").allowed).toBe(
      false,
    );

    const billing = makePlatformPrincipal("PLATFORM_BILLING");
    expect(evaluatePlatformPermission(billing, "platform.subscriptions.read").allowed).toBe(true);
    expect(evaluatePlatformPermission(billing, "platform.subscriptions.assign").allowed).toBe(true);
    expect(evaluatePlatformPermission(billing, "platform.reports.export").allowed).toBe(true);
    expect(evaluatePlatformPermission(billing, "platform.security.read").allowed).toBe(false);
    expect(evaluatePlatformPermission(billing, "platform.audit.read").allowed).toBe(false);

    const auditor = makePlatformPrincipal("PLATFORM_AUDITOR");
    expect(evaluatePlatformPermission(auditor, "platform.audit.read").allowed).toBe(true);
    expect(evaluatePlatformPermission(auditor, "platform.security.read").allowed).toBe(true);
    expect(evaluatePlatformPermission(auditor, "platform.reports.read").allowed).toBe(true);
    expect(evaluatePlatformPermission(auditor, "platform.reports.export").allowed).toBe(false);
    expect(evaluatePlatformPermission(auditor, "platform.tenants.create").allowed).toBe(false);

    const noMfaOwner = makePlatformPrincipal("PLATFORM_OWNER", { mfaEnabled: false });
    expect(evaluatePlatformPermission(noMfaOwner, "platform.dashboard.read").allowed).toBe(false);

    const suspendedOwner = makePlatformPrincipal("PLATFORM_OWNER", { status: "suspended" });
    expect(evaluatePlatformPermission(suspendedOwner, "platform.dashboard.read").allowed).toBe(
      false,
    );

    const tenantUser: AuthenticatedPrincipal = {
      principalType: "TENANT_USER",
      userId: "40000000-0000-4000-8000-000000000001",
      normalizedEmail: "owner.a@plantivo-dev.test",
      displayName: "Tenant Owner",
      activeTenantId: "10000000-0000-4000-8000-000000000001",
      activeCompanyId: "20000000-0000-4000-8000-000000000001",
      activePlantId: null,
      membership: {
        tenantMembershipId: "41000000-0000-4000-8000-000000000001",
        tenantId: "10000000-0000-4000-8000-000000000001",
        membershipType: "OWNER",
        status: "active",
        companyMemberships: [],
        roleAssignments: [],
      },
    };
    expect(evaluatePlatformPermission(tenantUser, "platform.dashboard.read").allowed).toBe(false);
  });

  it("validates sensitive action reauthentication window boundaries", () => {
    const recent = makePlatformPrincipal("PLATFORM_OWNER", {
      authenticationLevel: "REAUTHENTICATED",
      lastReauthenticatedAt: new Date(Date.now() - 2 * 60 * 1000).toISOString(),
    });
    expect(hasRecentPlatformReauthentication(recent, 5)).toBe(true);

    const expired = makePlatformPrincipal("PLATFORM_OWNER", {
      authenticationLevel: "REAUTHENTICATED",
      lastReauthenticatedAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
    });
    expect(hasRecentPlatformReauthentication(expired, 5)).toBe(false);

    const standardOnly = makePlatformPrincipal("PLATFORM_OWNER", {
      authenticationLevel: "STANDARD",
      lastReauthenticatedAt: new Date().toISOString(),
    });
    expect(hasRecentPlatformReauthentication(standardOnly, 5)).toBe(false);
  });

  it("evaluates usage threshold statuses, unlimited semantics, and module implementation states", () => {
    expect(
      evaluateUsageHealthStatus({
        currentUsage: 5,
        limitValue: 10,
        isUnlimited: false,
        warningThresholdPercent: 80,
      }),
    ).toEqual({ status: "NORMAL", consumptionPercent: 50, remainingAllowance: 5 });

    expect(
      evaluateUsageHealthStatus({
        currentUsage: 8,
        limitValue: 10,
        isUnlimited: false,
        warningThresholdPercent: 80,
      }),
    ).toEqual({ status: "APPROACHING_LIMIT", consumptionPercent: 80, remainingAllowance: 2 });

    expect(
      evaluateUsageHealthStatus({
        currentUsage: 10,
        limitValue: 10,
        isUnlimited: false,
        warningThresholdPercent: 80,
      }),
    ).toEqual({ status: "LIMIT_REACHED", consumptionPercent: 100, remainingAllowance: 0 });

    expect(
      evaluateUsageHealthStatus({
        currentUsage: 12,
        limitValue: 10,
        isUnlimited: false,
        warningThresholdPercent: 80,
      }),
    ).toEqual({ status: "OVER_LIMIT", consumptionPercent: 120, remainingAllowance: 0 });

    expect(
      evaluateUsageHealthStatus({
        currentUsage: 99,
        limitValue: null,
        isUnlimited: true,
        warningThresholdPercent: 80,
      }),
    ).toEqual({ status: "UNLIMITED", consumptionPercent: null, remainingAllowance: null });

    expect(
      evaluateUsageHealthStatus({
        currentUsage: null,
        limitValue: 100,
        isUnlimited: false,
        warningThresholdPercent: 80,
      }).status,
    ).toBe("UNAVAILABLE");

    expect(getModuleImplementationState({ moduleCode: "CORE", isActive: true })).toBe("AVAILABLE");
    expect(getModuleImplementationState({ moduleCode: "PRODUCTION", isActive: true })).toBe(
      "REGISTERED",
    );
    expect(getModuleImplementationState({ moduleCode: "PRODUCTION", isActive: false })).toBe(
      "DISABLED",
    );
  });

  it("neutralizes CSV and XLSX spreadsheet formula injection payloads safely", () => {
    expect(sanitizeCsvCell("=cmd|'/C calc'!A0")).toBe("\"'=cmd|'/C calc'!A0\"");
    expect(sanitizeCsvCell("+SUM(A1:A2)")).toBe('"\'+SUM(A1:A2)"');
    expect(sanitizeCsvCell("-10+20")).toBe('"\'-10+20"');
    expect(sanitizeCsvCell("@IMPORTXML()")).toBe('"\'@IMPORTXML()"');
    expect(sanitizeCsvCell("Normal Org")).toBe('"Normal Org"');

    const csvBuf = buildSafeCsvBuffer(
      [
        { key: "name", label: "Organization" },
        { key: "note", label: "Note" },
      ],
      [{ name: '=HYPERLINK("https://bad.test")', note: 'Quoted "value"' }],
    );
    const csvText = csvBuf.toString("utf8");
    expect(csvText.startsWith("\uFEFF")).toBe(true);
    expect(csvText).toContain('"\'=HYPERLINK(""https://bad.test"")"');
    expect(csvText).toContain('"Quoted ""value"""');

    const xlsxBuf = buildSafeXlsxBuffer(
      "Audit Report",
      [{ key: "formula", label: "Value" }],
      [{ formula: "=1+1" }, { formula: "SafeText" }],
    );
    // OOXML XLSX files are valid PKZIP archives starting with 'PK\x03\x04'
    expect(xlsxBuf.subarray(0, 2).toString("utf8")).toBe("PK");
    expect(xlsxBuf.toString("latin1")).toContain("xl/worksheets/sheet1.xml");
  });

  it("rejects reserved subdomains and computes consistent date window presets", () => {
    expect(validatePlatformSubdomainSlug("admin")).toBe(false);
    expect(validatePlatformSubdomainSlug("app")).toBe(false);
    expect(validatePlatformSubdomainSlug("api")).toBe(false);
    expect(validatePlatformSubdomainSlug("acme-fabrication")).toBe(true);

    const win30 = resolveDateRangeWindow({ preset: "30d" });
    expect(win30.to.getTime() - win30.from.getTime()).toBeGreaterThanOrEqual(
      29 * 24 * 60 * 60 * 1000,
    );
  });
});
