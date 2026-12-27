import {
  VALID_DASHBOARD_WIDGET_IDS,
  VALID_NAVIGATION_KEYS,
  WORKSPACE_DASHBOARD_WIDGETS,
} from "@plantivo/contracts";
import { z } from "zod";

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;

function isValidCalendarDateString(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) return false;
  const parts = value.split("-").map(Number);
  const year = parts[0] ?? 0;
  const month = parts[1] ?? 0;
  const day = parts[2] ?? 0;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function containsDisallowedMarkup(value: string): boolean {
  return (
    /<\/?\s*(script|iframe|object|embed|svg|style|img|a|form|meta|link|base)\b/i.test(value) ||
    /javascript\s*:/i.test(value) ||
    /data\s*:\s*text\/html/i.test(value) ||
    /\bon[a-z]+\s*=/i.test(value)
  );
}

export const safeWorkspaceTextSchema = (maxLen: number) =>
  z
    .string()
    .trim()
    .min(1, "Field cannot be empty.")
    .max(maxLen, `Must be at most ${maxLen} characters.`)
    .refine(
      (val) => !containsDisallowedMarkup(val) && !/[<>]/.test(val),
      "Disallowed HTML tags or unsafe script directives are not permitted.",
    );

export const safeOptionalWorkspaceDescriptionSchema = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen, `Must be at most ${maxLen} characters.`)
    .refine(
      (val) => !containsDisallowedMarkup(val),
      "HTML scripts, frames, and executable markup are not permitted.",
    )
    .nullable()
    .optional();

export const calendarDateOnlySchema = z
  .string()
  .trim()
  .refine(isValidCalendarDateString, "Invalid calendar date (expected YYYY-MM-DD).");

export const selectPlantSchema = z.object({
  plantId: z.string().uuid().nullable(),
  expectedCompanyId: z.string().uuid().optional(),
});

export const dashboardWidgetLayoutItemSchema = z.object({
  widgetId: z
    .string()
    .trim()
    .refine((id) => VALID_DASHBOARD_WIDGET_IDS.has(id), "Unknown dashboard widget identifier."),
  order: z.number().int().min(0).max(100),
  size: z.enum(["compact", "standard", "wide", "full"]),
  visible: z.boolean(),
});

export const dashboardLayoutUpdateSchema = z
  .object({
    templateKey: z
      .enum([
        "GENERAL",
        "DIRECTOR",
        "DEPARTMENT",
        "FACTORY",
        "ENGINEERING",
        "INVENTORY",
        "QUALITY",
        "HR",
        "FINANCE",
        "SALES",
      ])
      .default("GENERAL"),
    widgets: z.array(dashboardWidgetLayoutItemSchema).min(1).max(30),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .superRefine((data, ctx) => {
    const seen = new Set<string>();
    const defMap = new Map(WORKSPACE_DASHBOARD_WIDGETS.map((d) => [d.widgetId, d]));
    for (const item of data.widgets) {
      if (seen.has(item.widgetId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["widgets"],
          message: `Duplicate widget '${item.widgetId}' in layout.`,
        });
        return;
      }
      seen.add(item.widgetId);
      const def = defMap.get(item.widgetId);
      if (!def || def.availabilityStatus !== "AVAILABLE") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["widgets"],
          message: `Widget '${item.widgetId}' is not active in this phase.`,
        });
        return;
      }
      if (!def.allowedSizes.includes(item.size)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["widgets"],
          message: `Size '${item.size}' is not allowed for widget '${item.widgetId}'.`,
        });
        return;
      }
    }
  });

export const createTaskSchema = z
  .object({
    title: safeWorkspaceTextSchema(180),
    description: safeOptionalWorkspaceDescriptionSchema(4000),
    priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).default("MEDIUM"),
    status: z.enum(["TODO", "IN_PROGRESS"]).default("TODO"),
    category: safeWorkspaceTextSchema(48).default("GENERAL"),
    labels: z.array(safeWorkspaceTextSchema(32)).max(10).default([]),
    plantId: z.string().uuid().nullable().optional(),
    startDate: calendarDateOnlySchema.nullable().optional(),
    dueDate: calendarDateOnlySchema.nullable().optional(),
    dueAt: z.string().datetime().nullable().optional(),
    reminderAt: z.string().datetime().nullable().optional(),
    expectedCompanyId: z.string().uuid().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.startDate && data.dueDate && data.dueDate < data.startDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["dueDate"],
        message: "Due date cannot precede start date.",
      });
    }
    if (data.dueAt && !data.dueDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["dueDate"],
        message: "Due date is required when a specific due time is set.",
      });
    }
    if (data.reminderAt && data.dueAt) {
      if (new Date(data.reminderAt).getTime() > new Date(data.dueAt).getTime()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["reminderAt"],
          message: "Reminder time cannot occur after the task due time.",
        });
      }
    } else if (data.reminderAt && data.dueDate) {
      const remDate = data.reminderAt.slice(0, 10);
      if (remDate > data.dueDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["reminderAt"],
          message: "Reminder date cannot be after the task due date.",
        });
      }
    }
  });

export const updateTaskSchema = z
  .object({
    title: safeWorkspaceTextSchema(180).optional(),
    description: safeOptionalWorkspaceDescriptionSchema(4000),
    priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
    status: z.enum(["TODO", "IN_PROGRESS", "COMPLETED", "CANCELLED"]).optional(),
    category: safeWorkspaceTextSchema(48).optional(),
    labels: z.array(safeWorkspaceTextSchema(32)).max(10).optional(),
    plantId: z.string().uuid().nullable().optional(),
    startDate: calendarDateOnlySchema.nullable().optional(),
    dueDate: calendarDateOnlySchema.nullable().optional(),
    dueAt: z.string().datetime().nullable().optional(),
    reminderAt: z.string().datetime().nullable().optional(),
    expectedVersion: z.number().int().min(1),
  })
  .superRefine((data, ctx) => {
    if (data.startDate && data.dueDate && data.dueDate < data.startDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["dueDate"],
        message: "Due date cannot precede start date.",
      });
    }
    if (data.dueAt && data.dueDate === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["dueDate"],
        message: "Due date cannot be cleared while a specific due time is set.",
      });
    }
    if (data.reminderAt && data.dueAt) {
      if (new Date(data.reminderAt).getTime() > new Date(data.dueAt).getTime()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["reminderAt"],
          message: "Reminder time cannot occur after the task due time.",
        });
      }
    }
  });

export const taskActionSchema = z.object({
  expectedVersion: z.number().int().min(1).optional(),
});

export const taskQuerySchema = z.object({
  status: z.enum(["ALL", "OPEN", "TODO", "IN_PROGRESS", "COMPLETED", "CANCELLED"]).default("ALL"),
  priority: z.enum(["ALL", "LOW", "MEDIUM", "HIGH", "URGENT"]).default("ALL"),
  viewFilter: z.enum(["all", "today", "upcoming", "overdue", "completed"]).default("all"),
  includeArchived: z.coerce.boolean().default(false),
  search: z.string().trim().max(120).optional(),
  sortBy: z.enum(["dueDate", "priority", "updatedAt", "createdAt", "title"]).default("dueDate"),
  sortOrder: z.enum(["asc", "desc"]).default("asc"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const createCalendarEventSchema = z
  .object({
    title: safeWorkspaceTextSchema(160),
    description: safeOptionalWorkspaceDescriptionSchema(4000),
    eventType: z.enum(["PERSONAL", "MEETING", "REMINDER", "DEADLINE"]).default("PERSONAL"),
    allDay: z.boolean().default(false),
    startsAt: z.string().datetime().nullable().optional(),
    endsAt: z.string().datetime().nullable().optional(),
    startDate: calendarDateOnlySchema.nullable().optional(),
    endDate: calendarDateOnlySchema.nullable().optional(),
    timezone: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .refine(isValidTimezone, "Unsupported IANA timezone.")
      .default("Asia/Kolkata"),
    location: safeOptionalWorkspaceDescriptionSchema(160),
    color: z.string().trim().regex(HEX_COLOR_REGEX, "Invalid color hex code.").default("#14B88A"),
    plantId: z.string().uuid().nullable().optional(),
    reminderAt: z.string().datetime().nullable().optional(),
    expectedCompanyId: z.string().uuid().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.allDay) {
      if (!data.startDate || !data.endDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["startDate"],
          message: "Start date and end date are required for all-day events.",
        });
        return;
      }
      if (data.endDate < data.startDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["endDate"],
          message: "End date cannot precede start date.",
        });
      }
      if (data.reminderAt) {
        const eventDayStart = new Date(`${data.startDate}T23:59:59.999Z`).getTime();
        if (new Date(data.reminderAt).getTime() > eventDayStart) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["reminderAt"],
            message: "Reminder cannot occur after the scheduled event date.",
          });
        }
      }
    } else {
      if (!data.startsAt || !data.endsAt) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["startsAt"],
          message: "Start and end timestamps are required for timed events.",
        });
        return;
      }
      if (new Date(data.endsAt).getTime() < new Date(data.startsAt).getTime()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["endsAt"],
          message: "End time cannot precede start time.",
        });
      }
      if (
        data.reminderAt &&
        new Date(data.reminderAt).getTime() > new Date(data.startsAt).getTime()
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["reminderAt"],
          message: "Reminder cannot occur after the event starts.",
        });
      }
    }
  });

export const updateCalendarEventSchema = z.object({
  title: safeWorkspaceTextSchema(160).optional(),
  description: safeOptionalWorkspaceDescriptionSchema(4000),
  eventType: z.enum(["PERSONAL", "MEETING", "REMINDER", "DEADLINE"]).optional(),
  allDay: z.boolean().optional(),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  startDate: calendarDateOnlySchema.nullable().optional(),
  endDate: calendarDateOnlySchema.nullable().optional(),
  timezone: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .refine(isValidTimezone, "Unsupported IANA timezone.")
    .optional(),
  location: safeOptionalWorkspaceDescriptionSchema(160),
  color: z.string().trim().regex(HEX_COLOR_REGEX).optional(),
  plantId: z.string().uuid().nullable().optional(),
  reminderAt: z.string().datetime().nullable().optional(),
  expectedVersion: z.number().int().min(1),
});

export const calendarQuerySchema = z.object({
  from: z.string().trim().optional(),
  to: z.string().trim().optional(),
  includeCancelled: z.coerce.boolean().default(false),
});

export const createNoteSchema = z.object({
  title: safeWorkspaceTextSchema(140),
  content: safeOptionalWorkspaceDescriptionSchema(8000).transform((v) => v ?? ""),
  colorLabel: z.enum(["slate", "emerald", "amber", "sky", "rose"]).default("slate"),
  pinned: z.boolean().default(false),
  expectedCompanyId: z.string().uuid().optional(),
});

export const updateNoteSchema = z.object({
  title: safeWorkspaceTextSchema(140).optional(),
  content: safeOptionalWorkspaceDescriptionSchema(8000),
  colorLabel: z.enum(["slate", "emerald", "amber", "sky", "rose"]).optional(),
  pinned: z.boolean().optional(),
  expectedVersion: z.number().int().min(1),
});

export const noteQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  includeArchived: z.coerce.boolean().default(false),
});

export const addFavoriteSchema = z.object({
  navigationKey: z
    .string()
    .trim()
    .refine((k) => VALID_NAVIGATION_KEYS.has(k), "Invalid workspace navigation destination."),
  pinned: z.boolean().default(false),
});

export const reorderFavoritesSchema = z.object({
  orderedFavoriteIds: z.array(z.string().uuid()).min(1).max(100),
});

export const trackRecentPageSchema = z.object({
  navigationKey: z
    .string()
    .trim()
    .refine((k) => VALID_NAVIGATION_KEYS.has(k), "Invalid workspace navigation destination."),
});

const ALLOWED_LANDING_PAGES = [
  "/dashboard",
  "/workspace",
  "/workspace/modules",
  "/tasks",
  "/calendar",
  "/favorites",
  "/notifications",
] as const;

export const updatePreferencesSchema = z.object({
  defaultCompanyId: z.string().uuid().nullable().optional(),
  defaultPlantId: z.string().uuid().nullable().optional(),
  theme: z.enum(["light", "dark", "system"]).optional(),
  density: z.enum(["comfortable", "compact"]).optional(),
  reducedMotion: z.boolean().optional(),
  sidebarCollapsed: z.boolean().optional(),
  timezone: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .refine(isValidTimezone, "Unsupported IANA timezone.")
    .optional(),
  dateFormat: z.enum(["DD MMM YYYY", "YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY"]).optional(),
  timeFormat: z.enum(["12h", "24h"]).optional(),
  numberFormat: z.enum(["en-IN", "en-US"]).optional(),
  language: z.enum(["en"]).optional(),
  defaultLandingPage: z.enum(ALLOWED_LANDING_PAGES).optional(),
  defaultTaskView: z.enum(["list", "kanban", "calendar"]).optional(),
  defaultCalendarView: z.enum(["month", "week", "day", "agenda"]).optional(),
  tablePageSize: z.coerce.number().int().min(10).max(100).optional(),
  workspaceSectionOrder: z
    .array(
      z.enum(["tasks", "schedule", "favorites", "recent", "notes", "notifications", "modules"]),
    )
    .min(1)
    .max(10)
    .optional(),
  tablePreferences: z
    .record(
      z.string().trim().min(1).max(64),
      z.object({
        columnVisibility: z.record(z.string().max(64), z.boolean()).optional(),
        columnOrder: z.array(z.string().max(64)).max(50).optional(),
        pageSize: z.coerce.number().int().min(10).max(100).optional(),
      }),
    )
    .optional(),
  taskRemindersEnabled: z.boolean().optional(),
  calendarRemindersEnabled: z.boolean().optional(),
  appNotificationsEnabled: z.boolean().optional(),
  emailNotificationsEnabled: z.boolean().optional(),
  expectedVersion: z.number().int().min(1).optional(),
});

export const updateProfileSchema = z
  .object({
    preferredDisplayName: safeWorkspaceTextSchema(100).nullable(),
  })
  .strict();

export const uploadProfilePhotoSchema = z.object({
  fileName: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[A-Za-z0-9._-]+$/, "Filename contains unsupported characters."),
  contentType: z.enum(["image/png", "image/jpeg", "image/webp"]),
  base64Data: z
    .string()
    .min(8)
    .max(4_000_000, "Encoded profile photograph exceeds maximum size limit."),
});

export const notificationsQuerySchema = z.object({
  category: z
    .enum([
      "ALL",
      "TASK_DUE",
      "TASK_OVERDUE",
      "EVENT_REMINDER",
      "ACCOUNT_SECURITY",
      "MEMBERSHIP_UPDATE",
      "COMPANY_ACCESS_CHANGE",
      "MODULE_ACCESS_CHANGE",
      "SUBSCRIPTION_NOTICE",
    ])
    .default("ALL"),
  readStatus: z.enum(["all", "unread", "read"]).default("all"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const workspaceSearchQuerySchema = z.object({
  q: z.string().trim().max(120).default(""),
  limit: z.coerce.number().int().min(1).max(20).default(8),
});

export const workspaceDashboardQuerySchema = z.object({
  preset: z.enum(["today", "week", "month", "custom"]).default("month"),
  from: z.string().trim().optional(),
  to: z.string().trim().optional(),
});

export const workspaceActivityQuerySchema = z.object({
  type: z.enum(["ALL", "AUTH", "TASK", "CALENDAR", "NOTES", "PROFILE", "CONTEXT"]).default("ALL"),
  from: z.string().trim().optional(),
  to: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
