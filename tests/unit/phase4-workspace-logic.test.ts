import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  computeWcagContrast,
  formatWorkspaceDate,
  formatWorkspaceNumber,
  resolveSafeTenantCssVariables,
} from "../../apps/web/src/lib/workspace-theme.js";
import {
  VALID_DASHBOARD_WIDGET_IDS,
  VALID_NAVIGATION_KEYS,
  WORKSPACE_DASHBOARD_WIDGETS,
  WORKSPACE_HELP_ARTICLES,
  WORKSPACE_NAVIGATION_REGISTRY,
  WORKSPACE_QUICK_ACTIONS_REGISTRY,
  type TenantBrandingConfig,
} from "../../packages/contracts/src/index.js";
import {
  LocalTenantStorageAdapter,
  StorageSecurityError,
  validateImageMagicBytes,
} from "../../packages/tenancy/src/index.js";
import {
  addFavoriteSchema,
  createCalendarEventSchema,
  createTaskSchema,
  dashboardLayoutUpdateSchema,
  updateProfileSchema,
} from "../../packages/validation/src/index.js";

const LOW_CONTRAST_BRANDING: TenantBrandingConfig = {
  tenantId: "10000000-0000-4000-8000-000000000001",
  displayName: "Low Contrast Corp",
  logoObjectKey: null,
  faviconObjectKey: null,
  primaryColor: "#F5F7F9", // Very light gray — fails 4.5:1 against white
  secondaryColor: "#E2E8F0",
  accentColor: "#F8FAFC",
  loginImageObjectKey: null,
  supportEmail: null,
  supportPhone: null,
};

const VALID_BRANDING: TenantBrandingConfig = {
  tenantId: "10000000-0000-4000-8000-000000000001",
  displayName: "ForgeWorks Manufacturing",
  logoObjectKey: null,
  faviconObjectKey: null,
  primaryColor: "#0F3D3E",
  secondaryColor: "#145354",
  accentColor: "#14B88A",
  loginImageObjectKey: null,
  supportEmail: "support@forgeworks.example",
  supportPhone: null,
};

describe("Phase 4 Customer ERP Workspace Registries, Validation, Contrast & Storage Unit Tests", () => {
  it("registers all 18 ERP navigation sections cleanly and separates AVAILABLE routes from PLANNED modules", () => {
    const sections = new Set(WORKSPACE_NAVIGATION_REGISTRY.map((i) => i.section));
    expect(sections.size).toBe(18);

    const keys = WORKSPACE_NAVIGATION_REGISTRY.map((i) => i.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(VALID_NAVIGATION_KEYS.size).toBe(keys.length);

    const routes = WORKSPACE_NAVIGATION_REGISTRY.map((i) => i.route);
    expect(new Set(routes).size).toBe(routes.length);

    const available = WORKSPACE_NAVIGATION_REGISTRY.filter(
      (i) => i.implementationStatus === "AVAILABLE",
    );
    expect(available.length).toBeGreaterThanOrEqual(13);
    expect(available.every((i) => i.section === "HOME" || i.section === "SETTINGS")).toBe(true);

    const planned = WORKSPACE_NAVIGATION_REGISTRY.filter(
      (i) => i.implementationStatus === "PLANNED",
    );
    expect(planned.length).toBeGreaterThan(50);
    expect(planned.every((p) => p.favoriteEligible === false)).toBe(true);

    const activeQuick = WORKSPACE_QUICK_ACTIONS_REGISTRY.filter(
      (q) => q.implementationStatus === "AVAILABLE",
    );
    expect(activeQuick.map((q) => q.key)).toContain("quick.new_task");
    expect(activeQuick.map((q) => q.key)).toContain("quick.new_event");

    const availableWidgets = WORKSPACE_DASHBOARD_WIDGETS.filter(
      (w) => w.availabilityStatus === "AVAILABLE",
    );
    expect(availableWidgets.length).toBe(9);
    expect(VALID_DASHBOARD_WIDGET_IDS.has("future-production-wip")).toBe(true);
    expect(WORKSPACE_HELP_ARTICLES.length).toBeGreaterThanOrEqual(10);
  });

  it("enforces WCAG contrast fallbacks on low-contrast tenant branding in light and dark modes", () => {
    expect(computeWcagContrast("#0C302C", "#FFFFFF")).toBeGreaterThan(10);
    expect(computeWcagContrast("#F5F7F9", "#FFFFFF")).toBeLessThan(1.5);

    const lightFallback = resolveSafeTenantCssVariables({
      branding: LOW_CONTRAST_BRANDING,
      isDark: false,
    });
    expect(lightFallback["--plantivo-primary"]).toBe("#123B36");
    expect(lightFallback["--plantivo-sidebar-bg"]).toBe("#0C302C");
    expect(lightFallback["--plantivo-accent"]).toBe("#14B88A");

    const darkFallback = resolveSafeTenantCssVariables({
      branding: { ...LOW_CONTRAST_BRANDING, accentColor: "#111827" },
      isDark: true,
    });
    expect(darkFallback["--plantivo-accent"]).toBe("#20C69A");

    const preserved = resolveSafeTenantCssVariables({
      branding: VALID_BRANDING,
      isDark: false,
    });
    expect(preserved["--plantivo-primary"]).toBe("#0F3D3E");
    expect(preserved["--plantivo-accent"]).toBe("#14B88A");
  });

  it("formats workspace dates cleanly without off-by-one shifts on dateOnly values", () => {
    expect(
      formatWorkspaceDate("2026-12-30", {
        dateFormat: "DD MMM YYYY",
        timezone: "America/Los_Angeles",
        dateOnly: true,
      }),
    ).toBe("30 Dec 2026");

    expect(
      formatWorkspaceDate("2026-12-30", {
        dateFormat: "YYYY-MM-DD",
        timezone: "Asia/Kolkata",
        dateOnly: true,
      }),
    ).toBe("2026-12-30");

    expect(formatWorkspaceNumber(123456, "en-IN")).toBe("1,23,456");
    expect(formatWorkspaceNumber(123456, "en-US")).toBe("123,456");
  });

  it("validates dashboard layout, task, calendar, favorite, and profile Zod schemas strictly", () => {
    expect(
      dashboardLayoutUpdateSchema.safeParse({
        templateKey: "GENERAL",
        widgets: [
          { widgetId: "my-tasks", order: 0, size: "standard", visible: true },
          { widgetId: "upcoming-schedule", order: 1, size: "standard", visible: true },
        ],
      }).success,
    ).toBe(true);

    // Reject unknown widget & PLANNED widget & disallowed sizes
    expect(
      dashboardLayoutUpdateSchema.safeParse({
        templateKey: "GENERAL",
        widgets: [
          { widgetId: "<script>alert(1)</script>", order: 0, size: "standard", visible: true },
        ],
      }).success,
    ).toBe(false);
    expect(
      dashboardLayoutUpdateSchema.safeParse({
        templateKey: "GENERAL",
        widgets: [{ widgetId: "future-production-wip", order: 0, size: "wide", visible: true }],
      }).success,
    ).toBe(false);

    // Reject XSS & impossible task schedules
    expect(
      createTaskSchema.safeParse({
        title: "<script>evil()</script>",
        priority: "MEDIUM",
      }).success,
    ).toBe(false);
    expect(
      createTaskSchema.safeParse({
        title: "Dispatch check",
        startDate: "2026-12-30",
        dueDate: "2026-12-28",
      }).success,
    ).toBe(false);
    expect(
      createTaskSchema.safeParse({
        title: "Reminder check",
        dueDate: "2026-12-29",
        dueAt: "2026-12-29T10:00:00.000Z",
        reminderAt: "2026-12-29T11:00:00.000Z",
      }).success,
    ).toBe(false);

    // Reject invalid calendar schedules & timezones
    expect(
      createCalendarEventSchema.safeParse({
        title: "All-day range",
        allDay: true,
        startDate: "2026-12-30",
        endDate: "2026-12-29",
      }).success,
    ).toBe(false);
    expect(
      createCalendarEventSchema.safeParse({
        title: "Bad timezone",
        allDay: false,
        startsAt: "2026-12-30T09:00:00.000Z",
        endsAt: "2026-12-30T10:00:00.000Z",
        timezone: "Invalid/Mars_City",
      }).success,
    ).toBe(false);

    // Reject privilege escalation fields on strict profile updates & unsafe favorite keys
    expect(
      updateProfileSchema.safeParse({
        preferredDisplayName: "Alice",
        employeeCode: "ADMIN-OVERRIDE",
      }).success,
    ).toBe(false);
    expect(addFavoriteSchema.safeParse({ navigationKey: "javascript:alert(1)" }).success).toBe(
      false,
    );
  });

  it("verifies image magic bytes and isolates private user avatar storage ownership", async () => {
    const validPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const validJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const spoofedSvg = Buffer.from("<svg onload=alert(1)></svg>", "utf8");

    expect(validateImageMagicBytes(validPng, "image/png")).toBe(true);
    expect(validateImageMagicBytes(validJpeg, "image/jpeg")).toBe(true);
    expect(validateImageMagicBytes(spoofedSvg, "image/png")).toBe(false);
    expect(validateImageMagicBytes(spoofedSvg, "image/webp")).toBe(false);

    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "plantivo-p4-storage-"));
    try {
      const adapter = new LocalTenantStorageAdapter({
        basePath: tempDir,
        maxBytes: 2 * 1024 * 1024,
        signingSecret: crypto.randomBytes(32).toString("hex"),
      });

      const tenantId = "10000000-0000-4000-8000-000000000001";
      const ownerUserId = "40000000-0000-4000-8000-000000000002";
      const siblingUserId = "40000000-0000-4000-8000-000000000001";

      const uploaded = await adapter.putObject({
        tenantId,
        companyId: null,
        userId: ownerUserId,
        category: "avatars",
        fileName: "avatar.png",
        contentType: "image/png",
        body: validPng,
      });

      expect(uploaded.objectKey).toContain(`tenants/${tenantId}/avatars/${ownerUserId}/`);
      const fetched = await adapter.readObjectDirect({
        objectKey: uploaded.objectKey,
        expectedTenantId: tenantId,
        expectedCompanyId: null,
        expectedUserId: ownerUserId,
      });
      expect(fetched.equals(validPng)).toBe(true);

      await expect(
        adapter.readObjectDirect({
          objectKey: uploaded.objectKey,
          expectedTenantId: tenantId,
          expectedCompanyId: null,
          expectedUserId: siblingUserId,
        }),
      ).rejects.toBeInstanceOf(StorageSecurityError);

      await adapter.deleteObject({
        objectKey: uploaded.objectKey,
        tenantId,
        companyId: null,
        userId: ownerUserId,
      });
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });
});
