import { describe, expect, it } from "vitest";

import {
  evaluatePlatformAuthorization,
  evaluateTenantAuthorization,
} from "../../packages/authorization/src/index.js";
import type {
  AuthenticatedPrincipal,
  PlatformPrincipal,
} from "../../packages/contracts/src/index.js";
import {
  evaluateModuleDecision,
  evaluateUsageLimit,
  getSubscriptionAccessMode,
} from "../../packages/entitlements/src/index.js";

const tenantA = "10000000-0000-4000-8000-000000000001";
const tenantB = "10000000-0000-4000-8000-000000000002";
const companyA1 = "20000000-0000-4000-8000-000000000001";
const companyA2 = "20000000-0000-4000-8000-000000000002";
const plantA1 = "22000000-0000-4000-8000-000000000001";
const plantA2 = "22000000-0000-4000-8000-000000000002";

const companyOperator: AuthenticatedPrincipal = {
  principalType: "TENANT_USER",
  userId: "40000000-0000-4000-8000-000000000002",
  normalizedEmail: "operator.a1@plantivo-dev.test",
  displayName: "Operator A1",
  activeTenantId: tenantA,
  activeCompanyId: companyA1,
  activePlantId: plantA1,
  membership: {
    tenantMembershipId: "41000000-0000-4000-8000-000000000002",
    tenantId: tenantA,
    membershipType: "MEMBER",
    status: "active",
    companyMemberships: [
      {
        companyMembershipId: "42000000-0000-4000-8000-000000000003",
        companyId: companyA1,
        status: "active",
      },
    ],
    roleAssignments: [
      {
        roleId: "43000000-0000-4000-8000-000000000002",
        roleCode: "PLANT_OPERATOR",
        scopeType: "PLANT",
        companyId: companyA1,
        plantId: plantA1,
        permissions: ["core.plant.read", "production.work_order.read"],
      },
    ],
  },
};

const platformAdmin: PlatformPrincipal = {
  principalType: "PLATFORM_ADMIN",
  userId: "40000000-0000-4000-8000-000000000004",
  normalizedEmail: "platform.owner@plantivo-dev.test",
  displayName: "Platform Owner",
  platformRole: "PLATFORM_OWNER",
  status: "active",
};

describe("Authorization boundary & scope evaluator", () => {
  it("allows authorized plant-scoped principal and blocks cross-plant/cross-company/cross-tenant", () => {
    expect(
      evaluateTenantAuthorization(companyOperator, "core.plant.read", {
        scopeType: "PLANT",
        tenantId: tenantA,
        companyId: companyA1,
        plantId: plantA1,
      }).allowed,
    ).toBe(true);

    expect(
      evaluateTenantAuthorization(companyOperator, "core.plant.read", {
        scopeType: "PLANT",
        tenantId: tenantA,
        companyId: companyA1,
        plantId: plantA2,
      }).allowed,
    ).toBe(false);

    expect(
      evaluateTenantAuthorization(companyOperator, "core.plant.read", {
        scopeType: "COMPANY",
        tenantId: tenantA,
        companyId: companyA2,
      }).allowed,
    ).toBe(false);

    expect(
      evaluateTenantAuthorization(companyOperator, "core.plant.read", {
        scopeType: "PLANT",
        tenantId: tenantB,
        companyId: companyA1,
        plantId: plantA1,
      }).allowed,
    ).toBe(false);
  });

  it("prevents platform principals from silently accessing tenant business operations", () => {
    const decision = evaluateTenantAuthorization(platformAdmin, "core.plant.read", {
      scopeType: "PLANT",
      tenantId: tenantA,
      companyId: companyA1,
      plantId: plantA1,
    });
    expect(decision.allowed).toBe(false);

    expect(
      evaluatePlatformAuthorization(companyOperator, ["PLATFORM_OWNER"], "manage_tenants").allowed,
    ).toBe(false);
    expect(
      evaluatePlatformAuthorization(platformAdmin, ["PLATFORM_OWNER"], "manage_tenants").allowed,
    ).toBe(true);
  });
});

describe("Subscription access modes, entitlement precedence & quotas", () => {
  const now = new Date("2026-12-27T00:00:00Z");
  const activeSub = {
    id: "sub-1",
    tenantId: tenantA,
    planVersionId: "pv-1",
    planCode: "PROFESSIONAL",
    planVersion: 1,
    subscriptionStatus: "ACTIVE" as const,
    currentPeriodStart: new Date("2026-12-01T00:00:00Z"),
    currentPeriodEnd: new Date("2027-01-01T00:00:00Z"),
    trialEndsAt: null,
    gracePeriodEndsAt: null,
  };

  it("evaluates access modes across lifecycle states", () => {
    expect(getSubscriptionAccessMode("ACTIVE", activeSub, now)).toBe("FULL");
    expect(getSubscriptionAccessMode("SUSPENDED", activeSub, now)).toBe("BLOCKED");
    expect(
      getSubscriptionAccessMode("ACTIVE", { ...activeSub, subscriptionStatus: "EXPIRED" }, now),
    ).toBe("EXPIRED_RESTRICTED");
    expect(
      getSubscriptionAccessMode(
        "ACTIVE",
        { ...activeSub, subscriptionStatus: "GRACE_PERIOD" },
        now,
      ),
    ).toBe("GRACE_READ_ONLY");
  });

  it("enforces deterministic entitlement rules and ensures feature flags cannot bypass licensing", () => {
    const deniedByOverride = evaluateModuleDecision({
      tenantId: tenantA,
      tenantStatus: "ACTIVE",
      moduleCode: "PRODUCTION",
      isCoreModule: false,
      isModuleActive: true,
      subscription: activeSub,
      planModules: new Set(["CORE", "PRODUCTION"]),
      overrides: [
        {
          moduleCode: "PRODUCTION",
          entitlementType: "DISABLE",
          effectiveFrom: new Date("2026-12-01T00:00:00Z"),
          effectiveUntil: null,
          reason: "Restricted",
        },
      ],
      featureFlags: [],
      now,
    });
    expect(deniedByOverride.allowed).toBe(false);
    expect(deniedByOverride.source).toBe("TENANT_OVERRIDE_DISABLE");

    const flagCannotBypass = evaluateModuleDecision({
      tenantId: tenantA,
      tenantStatus: "ACTIVE",
      moduleCode: "AI_ASSISTANT",
      isCoreModule: false,
      isModuleActive: true,
      subscription: activeSub,
      planModules: new Set(["CORE"]),
      overrides: [],
      featureFlags: [
        {
          flagKey: "module.ai_assistant",
          tenantId: tenantA,
          enabled: true,
          effectiveFrom: new Date("2026-12-01T00:00:00Z"),
          effectiveUntil: null,
        },
      ],
      now,
    });
    expect(flagCannotBypass.allowed).toBe(false);
    expect(flagCannotBypass.source).toBe("MODULE_NOT_IN_PLAN");
  });

  it("evaluates finite and unlimited usage limits", () => {
    const ok = evaluateUsageLimit({
      resourceType: "MAX_PLANTS",
      unit: "COUNT",
      limitValue: 5,
      isUnlimited: false,
      source: "PLAN_DEFAULT",
      currentUsage: 4,
      requestedDelta: 1,
    });
    expect(ok.allowed).toBe(true);

    const exceeded = evaluateUsageLimit({
      resourceType: "MAX_PLANTS",
      unit: "COUNT",
      limitValue: 5,
      isUnlimited: false,
      source: "PLAN_DEFAULT",
      currentUsage: 5,
      requestedDelta: 1,
    });
    expect(exceeded.allowed).toBe(false);
    expect(exceeded.exceededBy).toBe(1);

    const unlimited = evaluateUsageLimit({
      resourceType: "STORAGE_BYTES",
      unit: "BYTES",
      limitValue: null,
      isUnlimited: true,
      source: "UNLIMITED",
      currentUsage: 999999999,
      requestedDelta: 100000,
    });
    expect(unlimited.allowed).toBe(true);
    expect(unlimited.isUnlimited).toBe(true);
  });
});
