-- ==============================================================================
-- Migration 0014: Phase 4 Customer ERP Workspace Schema & Session Plant Context
-- Additive migration preserving all Phase 1-3 migrations (0000..0013).
-- ==============================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_owner') THEN
    EXECUTE 'CREATE SCHEMA IF NOT EXISTS workspace AUTHORIZATION plantivo_owner';
  ELSE
    CREATE SCHEMA IF NOT EXISTS workspace;
  END IF;
END
$$;
--> statement-breakpoint

-- Add composite constraint on (tenant_id, user_id) for tenant membership FK targets
ALTER TABLE identity.tenant_memberships
  ADD CONSTRAINT uq_identity_tenant_memberships_tenant_user_key UNIQUE (tenant_id, user_id);
--> statement-breakpoint

-- Extend identity.sessions with validated company-bound optional active_plant_id
ALTER TABLE identity.sessions
  ADD COLUMN IF NOT EXISTS active_plant_id uuid;
--> statement-breakpoint

ALTER TABLE identity.sessions
  ADD CONSTRAINT fk_identity_sessions_tenant_company_plant
  FOREIGN KEY (tenant_id, active_company_id, active_plant_id)
  REFERENCES core.plants (tenant_id, company_id, id)
  ON DELETE RESTRICT;
--> statement-breakpoint

ALTER TABLE identity.sessions
  ADD CONSTRAINT chk_identity_sessions_plant_scope
  CHECK (
    active_plant_id IS NULL
    OR (
      authentication_realm = 'TENANT'
      AND tenant_id IS NOT NULL
      AND active_company_id IS NOT NULL
    )
  );
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS idx_identity_sessions_tenant_company_plant
  ON identity.sessions (tenant_id, active_company_id, active_plant_id)
  WHERE active_plant_id IS NOT NULL;
--> statement-breakpoint

-- 1. workspace.user_preferences
CREATE TABLE workspace.user_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES platform.tenants(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE RESTRICT,
  default_company_id uuid,
  default_plant_id uuid,
  preferred_display_name text,
  avatar_object_key text,
  avatar_content_type text,
  avatar_size_bytes integer,
  theme text NOT NULL DEFAULT 'system',
  density text NOT NULL DEFAULT 'comfortable',
  reduced_motion boolean NOT NULL DEFAULT false,
  sidebar_collapsed boolean NOT NULL DEFAULT false,
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  date_format text NOT NULL DEFAULT 'DD MMM YYYY',
  time_format text NOT NULL DEFAULT '24h',
  number_format text NOT NULL DEFAULT 'en-IN',
  language text NOT NULL DEFAULT 'en',
  default_landing_page text NOT NULL DEFAULT '/dashboard',
  default_task_view text NOT NULL DEFAULT 'list',
  default_calendar_view text NOT NULL DEFAULT 'month',
  table_page_size integer NOT NULL DEFAULT 25,
  workspace_section_order jsonb NOT NULL DEFAULT '["tasks","schedule","favorites","recent","notes","notifications","modules"]'::jsonb,
  table_preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  task_reminders_enabled boolean NOT NULL DEFAULT true,
  calendar_reminders_enabled boolean NOT NULL DEFAULT true,
  app_notifications_enabled boolean NOT NULL DEFAULT true,
  email_notifications_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CONSTRAINT fk_workspace_prefs_tenant_membership
    FOREIGN KEY (tenant_id, user_id) REFERENCES identity.tenant_memberships(tenant_id, user_id) ON DELETE RESTRICT,
  CONSTRAINT fk_workspace_prefs_tenant_company
    FOREIGN KEY (tenant_id, default_company_id) REFERENCES core.companies(tenant_id, id) ON DELETE SET NULL,
  CONSTRAINT fk_workspace_prefs_tenant_company_plant
    FOREIGN KEY (tenant_id, default_company_id, default_plant_id) REFERENCES core.plants(tenant_id, company_id, id) ON DELETE SET NULL,
  CONSTRAINT chk_workspace_prefs_theme CHECK (theme IN ('light', 'dark', 'system')),
  CONSTRAINT chk_workspace_prefs_density CHECK (density IN ('comfortable', 'compact')),
  CONSTRAINT chk_workspace_prefs_time_format CHECK (time_format IN ('12h', '24h')),
  CONSTRAINT chk_workspace_prefs_task_view CHECK (default_task_view IN ('list', 'kanban', 'calendar')),
  CONSTRAINT chk_workspace_prefs_calendar_view CHECK (default_calendar_view IN ('month', 'week', 'day', 'agenda')),
  CONSTRAINT chk_workspace_prefs_page_size CHECK (table_page_size >= 10 AND table_page_size <= 100),
  CONSTRAINT chk_workspace_prefs_plant_requires_company CHECK (default_plant_id IS NULL OR default_company_id IS NOT NULL),
  CONSTRAINT chk_workspace_prefs_version CHECK (version >= 1)
);
--> statement-breakpoint

CREATE UNIQUE INDEX uq_workspace_user_prefs_tenant_user
  ON workspace.user_preferences (tenant_id, user_id);
--> statement-breakpoint

-- 2. workspace.dashboard_layouts
CREATE TABLE workspace.dashboard_layouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES platform.tenants(id) ON DELETE RESTRICT,
  company_id uuid,
  user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE RESTRICT,
  layout_version integer NOT NULL DEFAULT 1,
  template_key text NOT NULL DEFAULT 'GENERAL',
  widget_configuration jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CONSTRAINT uq_workspace_dashboard_layouts_scope UNIQUE NULLS NOT DISTINCT (tenant_id, company_id, user_id),
  CONSTRAINT fk_workspace_layouts_tenant_membership
    FOREIGN KEY (tenant_id, user_id) REFERENCES identity.tenant_memberships(tenant_id, user_id) ON DELETE RESTRICT,
  CONSTRAINT fk_workspace_layouts_tenant_company
    FOREIGN KEY (tenant_id, company_id) REFERENCES core.companies(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT chk_workspace_layouts_version CHECK (version >= 1 AND layout_version >= 1)
);
--> statement-breakpoint

-- 3. workspace.favorites
CREATE TABLE workspace.favorites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES platform.tenants(id) ON DELETE RESTRICT,
  company_id uuid,
  user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE RESTRICT,
  navigation_key text NOT NULL,
  pinned boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_workspace_favorites_scope_key UNIQUE NULLS NOT DISTINCT (tenant_id, company_id, user_id, navigation_key),
  CONSTRAINT fk_workspace_favorites_tenant_membership
    FOREIGN KEY (tenant_id, user_id) REFERENCES identity.tenant_memberships(tenant_id, user_id) ON DELETE RESTRICT,
  CONSTRAINT fk_workspace_favorites_tenant_company
    FOREIGN KEY (tenant_id, company_id) REFERENCES core.companies(tenant_id, id) ON DELETE RESTRICT
);
--> statement-breakpoint

CREATE INDEX idx_workspace_favorites_lookup
  ON workspace.favorites (tenant_id, company_id, user_id, sort_order);
--> statement-breakpoint

-- 4. workspace.recent_pages
CREATE TABLE workspace.recent_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES platform.tenants(id) ON DELETE RESTRICT,
  company_id uuid,
  user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE RESTRICT,
  navigation_key text NOT NULL,
  safe_title text NOT NULL,
  last_visited_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_workspace_recent_pages_scope_key UNIQUE NULLS NOT DISTINCT (tenant_id, company_id, user_id, navigation_key),
  CONSTRAINT fk_workspace_recent_tenant_membership
    FOREIGN KEY (tenant_id, user_id) REFERENCES identity.tenant_memberships(tenant_id, user_id) ON DELETE RESTRICT,
  CONSTRAINT fk_workspace_recent_tenant_company
    FOREIGN KEY (tenant_id, company_id) REFERENCES core.companies(tenant_id, id) ON DELETE RESTRICT
);
--> statement-breakpoint

CREATE INDEX idx_workspace_recent_pages_lookup
  ON workspace.recent_pages (tenant_id, company_id, user_id, last_visited_at DESC);
--> statement-breakpoint

-- 5. workspace.tasks
CREATE TABLE workspace.tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES platform.tenants(id) ON DELETE RESTRICT,
  company_id uuid NOT NULL,
  plant_id uuid,
  created_by uuid NOT NULL REFERENCES identity.users(id) ON DELETE RESTRICT,
  owner_user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE RESTRICT,
  title text NOT NULL,
  description text,
  priority text NOT NULL DEFAULT 'MEDIUM',
  status text NOT NULL DEFAULT 'TODO',
  category text NOT NULL DEFAULT 'GENERAL',
  labels text[] NOT NULL DEFAULT '{}'::text[],
  start_date date,
  due_date date,
  due_at timestamptz,
  reminder_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CONSTRAINT uq_workspace_tasks_tenant_company_id UNIQUE (tenant_id, company_id, id),
  CONSTRAINT fk_workspace_tasks_owner_membership
    FOREIGN KEY (tenant_id, owner_user_id) REFERENCES identity.tenant_memberships(tenant_id, user_id) ON DELETE RESTRICT,
  CONSTRAINT fk_workspace_tasks_tenant_company
    FOREIGN KEY (tenant_id, company_id) REFERENCES core.companies(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_workspace_tasks_tenant_company_plant
    FOREIGN KEY (tenant_id, company_id, plant_id) REFERENCES core.plants(tenant_id, company_id, id) ON DELETE RESTRICT,
  CONSTRAINT chk_workspace_tasks_priority CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
  CONSTRAINT chk_workspace_tasks_status CHECK (status IN ('TODO', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  CONSTRAINT chk_workspace_tasks_date_order CHECK (start_date IS NULL OR due_date IS NULL OR due_date >= start_date),
  CONSTRAINT chk_workspace_tasks_due_at_requires_date CHECK (due_at IS NULL OR due_date IS NOT NULL),
  CONSTRAINT chk_workspace_tasks_version CHECK (version >= 1)
);
--> statement-breakpoint

CREATE INDEX idx_workspace_tasks_owner_status_due
  ON workspace.tasks (tenant_id, company_id, owner_user_id, status, due_date);
--> statement-breakpoint

CREATE INDEX idx_workspace_tasks_owner_archived
  ON workspace.tasks (tenant_id, owner_user_id, archived_at);
--> statement-breakpoint

-- 6. workspace.task_history
CREATE TABLE workspace.task_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES platform.tenants(id) ON DELETE RESTRICT,
  company_id uuid NOT NULL,
  task_id uuid NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE RESTRICT,
  action text NOT NULL,
  from_status text,
  to_status text,
  safe_change_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_workspace_task_history_task
    FOREIGN KEY (tenant_id, company_id, task_id) REFERENCES workspace.tasks(tenant_id, company_id, id) ON DELETE CASCADE,
  CONSTRAINT chk_workspace_task_history_action
    CHECK (action IN ('CREATED', 'UPDATED', 'STATUS_CHANGED', 'COMPLETED', 'REOPENED', 'CANCELLED', 'ARCHIVED'))
);
--> statement-breakpoint

CREATE INDEX idx_workspace_task_history_task_time
  ON workspace.task_history (tenant_id, task_id, created_at DESC);
--> statement-breakpoint

-- 7. workspace.calendar_events
CREATE TABLE workspace.calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES platform.tenants(id) ON DELETE RESTRICT,
  company_id uuid NOT NULL,
  plant_id uuid,
  owner_user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE RESTRICT,
  title text NOT NULL,
  description text,
  event_type text NOT NULL DEFAULT 'PERSONAL',
  starts_at timestamptz,
  ends_at timestamptz,
  all_day boolean NOT NULL DEFAULT false,
  start_date date,
  end_date date,
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  location text,
  color text NOT NULL DEFAULT '#14B88A',
  status text NOT NULL DEFAULT 'SCHEDULED',
  reminder_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CONSTRAINT uq_workspace_calendar_events_tenant_company_id UNIQUE (tenant_id, company_id, id),
  CONSTRAINT fk_workspace_events_owner_membership
    FOREIGN KEY (tenant_id, owner_user_id) REFERENCES identity.tenant_memberships(tenant_id, user_id) ON DELETE RESTRICT,
  CONSTRAINT fk_workspace_events_tenant_company
    FOREIGN KEY (tenant_id, company_id) REFERENCES core.companies(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_workspace_events_tenant_company_plant
    FOREIGN KEY (tenant_id, company_id, plant_id) REFERENCES core.plants(tenant_id, company_id, id) ON DELETE RESTRICT,
  CONSTRAINT chk_workspace_events_type CHECK (event_type IN ('PERSONAL', 'MEETING', 'REMINDER', 'DEADLINE')),
  CONSTRAINT chk_workspace_events_status CHECK (status IN ('SCHEDULED', 'CANCELLED')),
  CONSTRAINT chk_workspace_events_schedule_mode CHECK (
    (all_day = true AND start_date IS NOT NULL AND end_date IS NOT NULL AND end_date >= start_date AND starts_at IS NULL AND ends_at IS NULL)
    OR
    (all_day = false AND starts_at IS NOT NULL AND ends_at IS NOT NULL AND ends_at >= starts_at)
  ),
  CONSTRAINT chk_workspace_events_reminder_order CHECK (reminder_at IS NULL OR starts_at IS NULL OR reminder_at <= starts_at),
  CONSTRAINT chk_workspace_events_version CHECK (version >= 1)
);
--> statement-breakpoint

CREATE INDEX idx_workspace_events_owner_range
  ON workspace.calendar_events (tenant_id, company_id, owner_user_id, status, starts_at, start_date);
--> statement-breakpoint

-- 8. workspace.reminders
CREATE TABLE workspace.reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES platform.tenants(id) ON DELETE RESTRICT,
  company_id uuid NOT NULL,
  recipient_user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE RESTRICT,
  task_id uuid,
  calendar_event_id uuid,
  scheduled_at timestamptz NOT NULL,
  processed_at timestamptz,
  status text NOT NULL DEFAULT 'PENDING',
  deduplication_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_workspace_reminders_dedup UNIQUE (tenant_id, deduplication_key),
  CONSTRAINT fk_workspace_reminders_recipient_membership
    FOREIGN KEY (tenant_id, recipient_user_id) REFERENCES identity.tenant_memberships(tenant_id, user_id) ON DELETE RESTRICT,
  CONSTRAINT fk_workspace_reminders_tenant_company
    FOREIGN KEY (tenant_id, company_id) REFERENCES core.companies(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_workspace_reminders_task
    FOREIGN KEY (tenant_id, company_id, task_id) REFERENCES workspace.tasks(tenant_id, company_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_workspace_reminders_event
    FOREIGN KEY (tenant_id, company_id, calendar_event_id) REFERENCES workspace.calendar_events(tenant_id, company_id, id) ON DELETE CASCADE,
  CONSTRAINT chk_workspace_reminders_target CHECK (
    (task_id IS NOT NULL AND calendar_event_id IS NULL)
    OR
    (task_id IS NULL AND calendar_event_id IS NOT NULL)
  ),
  CONSTRAINT chk_workspace_reminders_status CHECK (status IN ('PENDING', 'SENT', 'CANCELLED', 'SKIPPED'))
);
--> statement-breakpoint

CREATE INDEX idx_workspace_reminders_due
  ON workspace.reminders (status, scheduled_at)
  WHERE status = 'PENDING';
--> statement-breakpoint

-- 9. workspace.personal_notes
CREATE TABLE workspace.personal_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES platform.tenants(id) ON DELETE RESTRICT,
  company_id uuid NOT NULL,
  owner_user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE RESTRICT,
  title text NOT NULL,
  content text NOT NULL DEFAULT '',
  color_label text NOT NULL DEFAULT 'slate',
  pinned boolean NOT NULL DEFAULT false,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CONSTRAINT fk_workspace_notes_owner_membership
    FOREIGN KEY (tenant_id, owner_user_id) REFERENCES identity.tenant_memberships(tenant_id, user_id) ON DELETE RESTRICT,
  CONSTRAINT fk_workspace_notes_tenant_company
    FOREIGN KEY (tenant_id, company_id) REFERENCES core.companies(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT chk_workspace_notes_color CHECK (color_label IN ('slate', 'emerald', 'amber', 'sky', 'rose')),
  CONSTRAINT chk_workspace_notes_version CHECK (version >= 1)
);
--> statement-breakpoint

CREATE INDEX idx_workspace_notes_owner
  ON workspace.personal_notes (tenant_id, company_id, owner_user_id, pinned DESC, updated_at DESC);
--> statement-breakpoint

-- 10. workspace.notifications
CREATE TABLE workspace.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES platform.tenants(id) ON DELETE RESTRICT,
  company_id uuid,
  recipient_user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE RESTRICT,
  category text NOT NULL,
  severity text NOT NULL DEFAULT 'info',
  title text NOT NULL,
  safe_message text NOT NULL,
  destination_key text,
  resource_reference text,
  deduplication_key text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_workspace_notifications_recipient_membership
    FOREIGN KEY (tenant_id, recipient_user_id) REFERENCES identity.tenant_memberships(tenant_id, user_id) ON DELETE RESTRICT,
  CONSTRAINT fk_workspace_notifications_tenant_company
    FOREIGN KEY (tenant_id, company_id) REFERENCES core.companies(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT chk_workspace_notifications_category CHECK (
    category IN (
      'TASK_DUE',
      'TASK_OVERDUE',
      'EVENT_REMINDER',
      'ACCOUNT_SECURITY',
      'MEMBERSHIP_UPDATE',
      'COMPANY_ACCESS_CHANGE',
      'MODULE_ACCESS_CHANGE',
      'SUBSCRIPTION_NOTICE'
    )
  ),
  CONSTRAINT chk_workspace_notifications_severity CHECK (severity IN ('info', 'warning', 'high', 'critical'))
);
--> statement-breakpoint

CREATE UNIQUE INDEX uq_workspace_notifications_dedup
  ON workspace.notifications (tenant_id, recipient_user_id, deduplication_key)
  WHERE deduplication_key IS NOT NULL;
--> statement-breakpoint

CREATE INDEX idx_workspace_notifications_recipient_unread
  ON workspace.notifications (tenant_id, recipient_user_id, read_at, created_at DESC);
