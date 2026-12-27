import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { companies, plants } from "./core.js";
import { users } from "./identity.js";
import { tenants } from "./platform.js";
import { workspaceSchema } from "./schemas.js";

export const userPreferences = workspaceSchema.table(
  "user_preferences",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    defaultCompanyId: uuid("default_company_id"),
    defaultPlantId: uuid("default_plant_id"),
    preferredDisplayName: text("preferred_display_name"),
    avatarObjectKey: text("avatar_object_key"),
    avatarContentType: text("avatar_content_type"),
    avatarSizeBytes: integer("avatar_size_bytes"),
    theme: text("theme").notNull().default("system"),
    density: text("density").notNull().default("comfortable"),
    reducedMotion: boolean("reduced_motion").notNull().default(false),
    sidebarCollapsed: boolean("sidebar_collapsed").notNull().default(false),
    timezone: text("timezone").notNull().default("Asia/Kolkata"),
    dateFormat: text("date_format").notNull().default("DD MMM YYYY"),
    timeFormat: text("time_format").notNull().default("24h"),
    numberFormat: text("number_format").notNull().default("en-IN"),
    language: text("language").notNull().default("en"),
    defaultLandingPage: text("default_landing_page").notNull().default("/dashboard"),
    defaultTaskView: text("default_task_view").notNull().default("list"),
    defaultCalendarView: text("default_calendar_view").notNull().default("month"),
    tablePageSize: integer("table_page_size").notNull().default(25),
    workspaceSectionOrder: jsonb("workspace_section_order")
      .notNull()
      .default(["tasks", "schedule", "favorites", "recent", "notes", "notifications", "modules"]),
    tablePreferences: jsonb("table_preferences").notNull().default({}),
    taskRemindersEnabled: boolean("task_reminders_enabled").notNull().default(true),
    calendarRemindersEnabled: boolean("calendar_reminders_enabled").notNull().default(true),
    appNotificationsEnabled: boolean("app_notifications_enabled").notNull().default(true),
    emailNotificationsEnabled: boolean("email_notifications_enabled").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    version: integer("version").notNull().default(1),
  },
  (t) => [
    uniqueIndex("uq_workspace_user_prefs_tenant_user").on(t.tenantId, t.userId),
    foreignKey({
      columns: [t.tenantId, t.defaultCompanyId],
      foreignColumns: [companies.tenantId, companies.id],
      name: "fk_workspace_prefs_tenant_company",
    }).onDelete("set null"),
    foreignKey({
      columns: [t.tenantId, t.defaultCompanyId, t.defaultPlantId],
      foreignColumns: [plants.tenantId, plants.companyId, plants.id],
      name: "fk_workspace_prefs_tenant_company_plant",
    }).onDelete("set null"),
    check("chk_workspace_prefs_theme", sql`${t.theme} IN ('light', 'dark', 'system')`),
    check("chk_workspace_prefs_density", sql`${t.density} IN ('comfortable', 'compact')`),
    check("chk_workspace_prefs_time_format", sql`${t.timeFormat} IN ('12h', '24h')`),
    check(
      "chk_workspace_prefs_task_view",
      sql`${t.defaultTaskView} IN ('list', 'kanban', 'calendar')`,
    ),
    check(
      "chk_workspace_prefs_calendar_view",
      sql`${t.defaultCalendarView} IN ('month', 'week', 'day', 'agenda')`,
    ),
    check(
      "chk_workspace_prefs_page_size",
      sql`${t.tablePageSize} >= 10 AND ${t.tablePageSize} <= 100`,
    ),
    check(
      "chk_workspace_prefs_plant_requires_company",
      sql`${t.defaultPlantId} IS NULL OR ${t.defaultCompanyId} IS NOT NULL`,
    ),
    check("chk_workspace_prefs_version", sql`${t.version} >= 1`),
  ],
);

export const dashboardLayouts = workspaceSchema.table(
  "dashboard_layouts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    companyId: uuid("company_id"),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    layoutVersion: integer("layout_version").notNull().default(1),
    templateKey: text("template_key").notNull().default("GENERAL"),
    widgetConfiguration: jsonb("widget_configuration").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    version: integer("version").notNull().default(1),
  },
  (t) => [
    unique("uq_workspace_dashboard_layouts_scope")
      .on(t.tenantId, t.companyId, t.userId)
      .nullsNotDistinct(),
    foreignKey({
      columns: [t.tenantId, t.companyId],
      foreignColumns: [companies.tenantId, companies.id],
      name: "fk_workspace_layouts_tenant_company",
    }).onDelete("restrict"),
    check("chk_workspace_layouts_version", sql`${t.version} >= 1 AND ${t.layoutVersion} >= 1`),
  ],
);

export const favorites = workspaceSchema.table(
  "favorites",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    companyId: uuid("company_id"),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    navigationKey: text("navigation_key").notNull(),
    pinned: boolean("pinned").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_workspace_favorites_scope_key")
      .on(t.tenantId, t.companyId, t.userId, t.navigationKey)
      .nullsNotDistinct(),
    index("idx_workspace_favorites_lookup").on(t.tenantId, t.companyId, t.userId, t.sortOrder),
    foreignKey({
      columns: [t.tenantId, t.companyId],
      foreignColumns: [companies.tenantId, companies.id],
      name: "fk_workspace_favorites_tenant_company",
    }).onDelete("restrict"),
  ],
);

export const recentPages = workspaceSchema.table(
  "recent_pages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    companyId: uuid("company_id"),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    navigationKey: text("navigation_key").notNull(),
    safeTitle: text("safe_title").notNull(),
    lastVisitedAt: timestamp("last_visited_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_workspace_recent_pages_scope_key")
      .on(t.tenantId, t.companyId, t.userId, t.navigationKey)
      .nullsNotDistinct(),
    index("idx_workspace_recent_pages_lookup").on(
      t.tenantId,
      t.companyId,
      t.userId,
      t.lastVisitedAt,
    ),
    foreignKey({
      columns: [t.tenantId, t.companyId],
      foreignColumns: [companies.tenantId, companies.id],
      name: "fk_workspace_recent_tenant_company",
    }).onDelete("restrict"),
  ],
);

export const tasks = workspaceSchema.table(
  "tasks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    plantId: uuid("plant_id"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    description: text("description"),
    priority: text("priority").notNull().default("MEDIUM"),
    status: text("status").notNull().default("TODO"),
    category: text("category").notNull().default("GENERAL"),
    labels: text("labels")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    startDate: date("start_date", { mode: "string" }),
    dueDate: date("due_date", { mode: "string" }),
    dueAt: timestamp("due_at", { withTimezone: true }),
    reminderAt: timestamp("reminder_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    version: integer("version").notNull().default(1),
  },
  (t) => [
    unique("uq_workspace_tasks_tenant_company_id").on(t.tenantId, t.companyId, t.id),
    index("idx_workspace_tasks_owner_status_due").on(
      t.tenantId,
      t.companyId,
      t.ownerUserId,
      t.status,
      t.dueDate,
    ),
    index("idx_workspace_tasks_owner_archived").on(t.tenantId, t.ownerUserId, t.archivedAt),
    foreignKey({
      columns: [t.tenantId, t.companyId],
      foreignColumns: [companies.tenantId, companies.id],
      name: "fk_workspace_tasks_tenant_company",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.tenantId, t.companyId, t.plantId],
      foreignColumns: [plants.tenantId, plants.companyId, plants.id],
      name: "fk_workspace_tasks_tenant_company_plant",
    }).onDelete("restrict"),
    check(
      "chk_workspace_tasks_priority",
      sql`${t.priority} IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')`,
    ),
    check(
      "chk_workspace_tasks_status",
      sql`${t.status} IN ('TODO', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')`,
    ),
    check(
      "chk_workspace_tasks_date_order",
      sql`${t.startDate} IS NULL OR ${t.dueDate} IS NULL OR ${t.dueDate} >= ${t.startDate}`,
    ),
    check(
      "chk_workspace_tasks_due_at_requires_date",
      sql`${t.dueAt} IS NULL OR ${t.dueDate} IS NOT NULL`,
    ),
    check("chk_workspace_tasks_version", sql`${t.version} >= 1`),
  ],
);

export const taskHistory = workspaceSchema.table(
  "task_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    taskId: uuid("task_id").notNull(),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    action: text("action").notNull(),
    fromStatus: text("from_status"),
    toStatus: text("to_status"),
    safeChangeSummary: jsonb("safe_change_summary").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_workspace_task_history_task_time").on(t.tenantId, t.taskId, t.createdAt),
    foreignKey({
      columns: [t.tenantId, t.companyId, t.taskId],
      foreignColumns: [tasks.tenantId, tasks.companyId, tasks.id],
      name: "fk_workspace_task_history_task",
    }).onDelete("cascade"),
    check(
      "chk_workspace_task_history_action",
      sql`${t.action} IN ('CREATED', 'UPDATED', 'STATUS_CHANGED', 'COMPLETED', 'REOPENED', 'CANCELLED', 'ARCHIVED')`,
    ),
  ],
);

export const calendarEvents = workspaceSchema.table(
  "calendar_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    plantId: uuid("plant_id"),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    description: text("description"),
    eventType: text("event_type").notNull().default("PERSONAL"),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    allDay: boolean("all_day").notNull().default(false),
    startDate: date("start_date", { mode: "string" }),
    endDate: date("end_date", { mode: "string" }),
    timezone: text("timezone").notNull().default("Asia/Kolkata"),
    location: text("location"),
    color: text("color").notNull().default("#14B88A"),
    status: text("status").notNull().default("SCHEDULED"),
    reminderAt: timestamp("reminder_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    version: integer("version").notNull().default(1),
  },
  (t) => [
    unique("uq_workspace_calendar_events_tenant_company_id").on(t.tenantId, t.companyId, t.id),
    index("idx_workspace_events_owner_range").on(
      t.tenantId,
      t.companyId,
      t.ownerUserId,
      t.status,
      t.startsAt,
      t.startDate,
    ),
    foreignKey({
      columns: [t.tenantId, t.companyId],
      foreignColumns: [companies.tenantId, companies.id],
      name: "fk_workspace_events_tenant_company",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.tenantId, t.companyId, t.plantId],
      foreignColumns: [plants.tenantId, plants.companyId, plants.id],
      name: "fk_workspace_events_tenant_company_plant",
    }).onDelete("restrict"),
    check(
      "chk_workspace_events_type",
      sql`${t.eventType} IN ('PERSONAL', 'MEETING', 'REMINDER', 'DEADLINE')`,
    ),
    check("chk_workspace_events_status", sql`${t.status} IN ('SCHEDULED', 'CANCELLED')`),
    check(
      "chk_workspace_events_schedule_mode",
      sql`(
        (${t.allDay} = true AND ${t.startDate} IS NOT NULL AND ${t.endDate} IS NOT NULL AND ${t.endDate} >= ${t.startDate} AND ${t.startsAt} IS NULL AND ${t.endsAt} IS NULL)
        OR
        (${t.allDay} = false AND ${t.startsAt} IS NOT NULL AND ${t.endsAt} IS NOT NULL AND ${t.endsAt} >= ${t.startsAt})
      )`,
    ),
    check(
      "chk_workspace_events_reminder_order",
      sql`${t.reminderAt} IS NULL OR ${t.startsAt} IS NULL OR ${t.reminderAt} <= ${t.startsAt}`,
    ),
    check("chk_workspace_events_version", sql`${t.version} >= 1`),
  ],
);

export const reminders = workspaceSchema.table(
  "reminders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    recipientUserId: uuid("recipient_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    taskId: uuid("task_id"),
    calendarEventId: uuid("calendar_event_id"),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    status: text("status").notNull().default("PENDING"),
    deduplicationKey: text("deduplication_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("uq_workspace_reminders_dedup").on(t.tenantId, t.deduplicationKey),
    index("idx_workspace_reminders_due").on(t.status, t.scheduledAt),
    foreignKey({
      columns: [t.tenantId, t.companyId],
      foreignColumns: [companies.tenantId, companies.id],
      name: "fk_workspace_reminders_tenant_company",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.tenantId, t.companyId, t.taskId],
      foreignColumns: [tasks.tenantId, tasks.companyId, tasks.id],
      name: "fk_workspace_reminders_task",
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.tenantId, t.companyId, t.calendarEventId],
      foreignColumns: [calendarEvents.tenantId, calendarEvents.companyId, calendarEvents.id],
      name: "fk_workspace_reminders_event",
    }).onDelete("cascade"),
    check(
      "chk_workspace_reminders_target",
      sql`(${t.taskId} IS NOT NULL AND ${t.calendarEventId} IS NULL) OR (${t.taskId} IS NULL AND ${t.calendarEventId} IS NOT NULL)`,
    ),
    check(
      "chk_workspace_reminders_status",
      sql`${t.status} IN ('PENDING', 'SENT', 'CANCELLED', 'SKIPPED')`,
    ),
  ],
);

export const personalNotes = workspaceSchema.table(
  "personal_notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    content: text("content").notNull().default(""),
    colorLabel: text("color_label").notNull().default("slate"),
    pinned: boolean("pinned").notNull().default(false),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    version: integer("version").notNull().default(1),
  },
  (t) => [
    index("idx_workspace_notes_owner").on(
      t.tenantId,
      t.companyId,
      t.ownerUserId,
      t.pinned,
      t.archivedAt,
    ),
    foreignKey({
      columns: [t.tenantId, t.companyId],
      foreignColumns: [companies.tenantId, companies.id],
      name: "fk_workspace_notes_tenant_company",
    }).onDelete("restrict"),
    check(
      "chk_workspace_notes_color",
      sql`${t.colorLabel} IN ('slate', 'emerald', 'amber', 'sky', 'rose')`,
    ),
    check("chk_workspace_notes_version", sql`${t.version} >= 1`),
  ],
);

export const notifications = workspaceSchema.table(
  "notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    companyId: uuid("company_id"),
    recipientUserId: uuid("recipient_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    category: text("category").notNull(),
    severity: text("severity").notNull().default("info"),
    title: text("title").notNull(),
    safeMessage: text("safe_message").notNull(),
    destinationKey: text("destination_key"),
    resourceReference: text("resource_reference"),
    deduplicationKey: text("deduplication_key"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_workspace_notifications_dedup")
      .on(t.tenantId, t.recipientUserId, t.deduplicationKey)
      .where(sql`${t.deduplicationKey} IS NOT NULL`),
    index("idx_workspace_notifications_recipient_unread").on(
      t.tenantId,
      t.recipientUserId,
      t.readAt,
      t.createdAt,
    ),
    foreignKey({
      columns: [t.tenantId, t.companyId],
      foreignColumns: [companies.tenantId, companies.id],
      name: "fk_workspace_notifications_tenant_company",
    }).onDelete("restrict"),
    check(
      "chk_workspace_notifications_category",
      sql`${t.category} IN ('TASK_DUE', 'TASK_OVERDUE', 'EVENT_REMINDER', 'ACCOUNT_SECURITY', 'MEMBERSHIP_UPDATE', 'COMPANY_ACCESS_CHANGE', 'MODULE_ACCESS_CHANGE', 'SUBSCRIPTION_NOTICE')`,
    ),
    check(
      "chk_workspace_notifications_severity",
      sql`${t.severity} IN ('info', 'warning', 'high', 'critical')`,
    ),
  ],
);
