-- ==============================================================================
-- Migration 0015: Phase 4 Workspace FORCE RLS, Ownership Isolation,
-- Narrow Worker Reminder Sweep, Cleanup Procedures, pg-boss Queue & Grants
-- ==============================================================================

-- 1. Enable & Force Row-Level Security on All workspace.* Tables
ALTER TABLE workspace.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace.user_preferences FORCE ROW LEVEL SECURITY;
ALTER TABLE workspace.dashboard_layouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace.dashboard_layouts FORCE ROW LEVEL SECURITY;
ALTER TABLE workspace.favorites ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace.favorites FORCE ROW LEVEL SECURITY;
ALTER TABLE workspace.recent_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace.recent_pages FORCE ROW LEVEL SECURITY;
ALTER TABLE workspace.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace.tasks FORCE ROW LEVEL SECURITY;
ALTER TABLE workspace.task_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace.task_history FORCE ROW LEVEL SECURITY;
ALTER TABLE workspace.calendar_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace.calendar_events FORCE ROW LEVEL SECURITY;
ALTER TABLE workspace.reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace.reminders FORCE ROW LEVEL SECURITY;
ALTER TABLE workspace.personal_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace.personal_notes FORCE ROW LEVEL SECURITY;
ALTER TABLE workspace.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace.notifications FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- 2. Apply Fail-Closed Ownership + Tenant/Company Policies & Least-Privilege Grants
DO $$
DECLARE
  r RECORD;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_owner') THEN
    FOR r IN
      SELECT n.nspname AS schema_name, c.relname AS table_name
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relrowsecurity = true
        AND n.nspname = 'workspace'
    LOOP
      EXECUTE format(
        'DROP POLICY IF EXISTS p_owner_full_access ON %I.%I',
        r.schema_name,
        r.table_name
      );
      EXECUTE format(
        'CREATE POLICY p_owner_full_access ON %I.%I FOR ALL TO plantivo_owner USING (true) WITH CHECK (true)',
        r.schema_name,
        r.table_name
      );
    END LOOP;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_api') THEN
    -- User preferences: strictly scoped to tenant + current user
    DROP POLICY IF EXISTS p_workspace_prefs_api ON workspace.user_preferences;
    CREATE POLICY p_workspace_prefs_api ON workspace.user_preferences
      FOR ALL TO plantivo_api
      USING (tenant_id = core.current_tenant_id() AND user_id = core.current_user_id())
      WITH CHECK (tenant_id = core.current_tenant_id() AND user_id = core.current_user_id());

    -- Dashboard layouts: tenant + user + optional company scope
    DROP POLICY IF EXISTS p_workspace_layouts_api ON workspace.dashboard_layouts;
    CREATE POLICY p_workspace_layouts_api ON workspace.dashboard_layouts
      FOR ALL TO plantivo_api
      USING (
        tenant_id = core.current_tenant_id()
        AND user_id = core.current_user_id()
        AND (company_id IS NULL OR core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      )
      WITH CHECK (
        tenant_id = core.current_tenant_id()
        AND user_id = core.current_user_id()
        AND (company_id IS NULL OR core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      );

    -- Favorites: tenant + user + optional company scope
    DROP POLICY IF EXISTS p_workspace_favorites_api ON workspace.favorites;
    CREATE POLICY p_workspace_favorites_api ON workspace.favorites
      FOR ALL TO plantivo_api
      USING (
        tenant_id = core.current_tenant_id()
        AND user_id = core.current_user_id()
        AND (company_id IS NULL OR core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      )
      WITH CHECK (
        tenant_id = core.current_tenant_id()
        AND user_id = core.current_user_id()
        AND (company_id IS NULL OR core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      );

    -- Recent pages: tenant + user + optional company scope
    DROP POLICY IF EXISTS p_workspace_recent_api ON workspace.recent_pages;
    CREATE POLICY p_workspace_recent_api ON workspace.recent_pages
      FOR ALL TO plantivo_api
      USING (
        tenant_id = core.current_tenant_id()
        AND user_id = core.current_user_id()
        AND (company_id IS NULL OR core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      )
      WITH CHECK (
        tenant_id = core.current_tenant_id()
        AND user_id = core.current_user_id()
        AND (company_id IS NULL OR core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      );

    -- Personal tasks: tenant + owner + company + optional plant scope
    DROP POLICY IF EXISTS p_workspace_tasks_api ON workspace.tasks;
    CREATE POLICY p_workspace_tasks_api ON workspace.tasks
      FOR ALL TO plantivo_api
      USING (
        tenant_id = core.current_tenant_id()
        AND owner_user_id = core.current_user_id()
        AND (core.is_tenant_wide_scope() OR company_id = core.current_company_id())
        AND (plant_id IS NULL OR core.current_plant_id() IS NULL OR plant_id = core.current_plant_id() OR core.is_tenant_wide_scope())
      )
      WITH CHECK (
        tenant_id = core.current_tenant_id()
        AND owner_user_id = core.current_user_id()
        AND (core.is_tenant_wide_scope() OR company_id = core.current_company_id())
        AND (plant_id IS NULL OR core.current_plant_id() IS NULL OR plant_id = core.current_plant_id() OR core.is_tenant_wide_scope())
      );

    -- Task history: append-only via owner task existence
    DROP POLICY IF EXISTS p_workspace_task_history_api_select ON workspace.task_history;
    CREATE POLICY p_workspace_task_history_api_select ON workspace.task_history
      FOR SELECT TO plantivo_api
      USING (
        tenant_id = core.current_tenant_id()
        AND (core.is_tenant_wide_scope() OR company_id = core.current_company_id())
        AND EXISTS (
          SELECT 1 FROM workspace.tasks t
          WHERE t.id = task_id
            AND t.tenant_id = workspace.task_history.tenant_id
            AND t.company_id = workspace.task_history.company_id
            AND t.owner_user_id = core.current_user_id()
        )
      );

    DROP POLICY IF EXISTS p_workspace_task_history_api_insert ON workspace.task_history;
    CREATE POLICY p_workspace_task_history_api_insert ON workspace.task_history
      FOR INSERT TO plantivo_api
      WITH CHECK (
        tenant_id = core.current_tenant_id()
        AND actor_user_id = core.current_user_id()
        AND (core.is_tenant_wide_scope() OR company_id = core.current_company_id())
        AND EXISTS (
          SELECT 1 FROM workspace.tasks t
          WHERE t.id = task_id
            AND t.tenant_id = workspace.task_history.tenant_id
            AND t.company_id = workspace.task_history.company_id
            AND t.owner_user_id = core.current_user_id()
        )
      );

    -- Personal calendar events: tenant + owner + company + optional plant scope
    DROP POLICY IF EXISTS p_workspace_events_api ON workspace.calendar_events;
    CREATE POLICY p_workspace_events_api ON workspace.calendar_events
      FOR ALL TO plantivo_api
      USING (
        tenant_id = core.current_tenant_id()
        AND owner_user_id = core.current_user_id()
        AND (core.is_tenant_wide_scope() OR company_id = core.current_company_id())
        AND (plant_id IS NULL OR core.current_plant_id() IS NULL OR plant_id = core.current_plant_id() OR core.is_tenant_wide_scope())
      )
      WITH CHECK (
        tenant_id = core.current_tenant_id()
        AND owner_user_id = core.current_user_id()
        AND (core.is_tenant_wide_scope() OR company_id = core.current_company_id())
        AND (plant_id IS NULL OR core.current_plant_id() IS NULL OR plant_id = core.current_plant_id() OR core.is_tenant_wide_scope())
      );

    -- Reminders: tenant + recipient + company scope
    DROP POLICY IF EXISTS p_workspace_reminders_api ON workspace.reminders;
    CREATE POLICY p_workspace_reminders_api ON workspace.reminders
      FOR ALL TO plantivo_api
      USING (
        tenant_id = core.current_tenant_id()
        AND recipient_user_id = core.current_user_id()
        AND (core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      )
      WITH CHECK (
        tenant_id = core.current_tenant_id()
        AND recipient_user_id = core.current_user_id()
        AND (core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      );

    -- Personal notes: strict owner + tenant + company isolation
    DROP POLICY IF EXISTS p_workspace_notes_api ON workspace.personal_notes;
    CREATE POLICY p_workspace_notes_api ON workspace.personal_notes
      FOR ALL TO plantivo_api
      USING (
        tenant_id = core.current_tenant_id()
        AND owner_user_id = core.current_user_id()
        AND (core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      )
      WITH CHECK (
        tenant_id = core.current_tenant_id()
        AND owner_user_id = core.current_user_id()
        AND (core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      );

    -- Customer workspace notifications: strict recipient + tenant + optional company scope
    DROP POLICY IF EXISTS p_workspace_notifications_api ON workspace.notifications;
    CREATE POLICY p_workspace_notifications_api ON workspace.notifications
      FOR ALL TO plantivo_api
      USING (
        tenant_id = core.current_tenant_id()
        AND recipient_user_id = core.current_user_id()
        AND (company_id IS NULL OR core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      )
      WITH CHECK (
        tenant_id = core.current_tenant_id()
        AND recipient_user_id = core.current_user_id()
        AND (company_id IS NULL OR core.is_tenant_wide_scope() OR company_id = core.current_company_id())
      );

    GRANT USAGE ON SCHEMA workspace TO plantivo_api;
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      workspace.user_preferences,
      workspace.dashboard_layouts,
      workspace.favorites,
      workspace.recent_pages,
      workspace.tasks,
      workspace.calendar_events,
      workspace.reminders,
      workspace.personal_notes,
      workspace.notifications
    TO plantivo_api;
    GRANT SELECT, INSERT ON workspace.task_history TO plantivo_api;
  END IF;
END
$$;
--> statement-breakpoint

-- NOTE: plantivo_platform_api deliberately receives ZERO USAGE or table privileges on workspace.*!

-- 3. Register pg-boss queue for workspace reminder sweeps
SELECT pgboss.create_queue('workspace-reminders', '{"policy":"standard","partition":true,"retryLimit":3,"retryDelay":10}'::jsonb);
--> statement-breakpoint

-- 4. Narrow SECURITY DEFINER Worker Reminder Sweep & Cleanup Functions
CREATE OR REPLACE FUNCTION workspace.process_due_workspace_reminders_sweep()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, workspace, core, identity, platform
AS $$
#variable_conflict use_column
DECLARE
  v_rem RECORD;
  v_task RECORD;
  v_event RECORD;
  v_inserted integer := 0;
  v_batch integer := 0;
BEGIN
  IF session_user NOT IN ('plantivo_worker', 'plantivo_owner', 'plantivo_migrator', 'postgres') THEN
    RAISE EXCEPTION 'Unauthorized caller % for workspace.process_due_workspace_reminders_sweep', session_user;
  END IF;

  -- A. Process explicit task & calendar reminders scheduled up to now()
  FOR v_rem IN
    SELECT
      r.id,
      r.tenant_id,
      r.company_id,
      r.recipient_user_id,
      r.task_id,
      r.calendar_event_id,
      r.scheduled_at,
      r.deduplication_key,
      t.status AS tenant_status,
      u.status AS user_status,
      tm.status AS tenant_membership_status,
      c.status AS company_status,
      COALESCE(up.app_notifications_enabled, true) AS app_notif_enabled,
      COALESCE(up.task_reminders_enabled, true) AS task_rem_enabled,
      COALESCE(up.calendar_reminders_enabled, true) AS cal_rem_enabled,
      COALESCE(
        (
          SELECT s.subscription_status IN ('TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD')
          FROM platform.subscriptions s
          WHERE s.tenant_id = r.tenant_id
          ORDER BY s.created_at DESC
          LIMIT 1
        ),
        false
      ) AS sub_eligible
    FROM workspace.reminders r
    INNER JOIN platform.tenants t ON t.id = r.tenant_id
    INNER JOIN identity.users u ON u.id = r.recipient_user_id
    INNER JOIN identity.tenant_memberships tm ON tm.tenant_id = r.tenant_id AND tm.user_id = r.recipient_user_id
    INNER JOIN core.companies c ON c.tenant_id = r.tenant_id AND c.id = r.company_id
    LEFT JOIN workspace.user_preferences up ON up.tenant_id = r.tenant_id AND up.user_id = r.recipient_user_id
    WHERE r.status = 'PENDING'
      AND r.scheduled_at <= now()
    FOR UPDATE OF r SKIP LOCKED
  LOOP
    IF v_rem.tenant_status NOT IN ('ACTIVE', 'TRIAL')
       OR v_rem.user_status <> 'active'
       OR v_rem.tenant_membership_status <> 'active'
       OR v_rem.company_status <> 'active'
       OR NOT v_rem.sub_eligible THEN
      UPDATE workspace.reminders
      SET status = 'CANCELLED', processed_at = now(), updated_at = now()
      WHERE id = v_rem.id;
      CONTINUE;
    END IF;

    IF v_rem.task_id IS NOT NULL THEN
      SELECT wt.id, wt.title, wt.status, wt.archived_at, wt.owner_user_id, wt.due_date
      INTO v_task
      FROM workspace.tasks wt
      WHERE wt.id = v_rem.task_id
        AND wt.tenant_id = v_rem.tenant_id
        AND wt.company_id = v_rem.company_id;

      IF NOT FOUND
         OR v_task.owner_user_id <> v_rem.recipient_user_id
         OR v_task.archived_at IS NOT NULL
         OR v_task.status IN ('COMPLETED', 'CANCELLED') THEN
        UPDATE workspace.reminders
        SET status = 'CANCELLED', processed_at = now(), updated_at = now()
        WHERE id = v_rem.id;
        CONTINUE;
      END IF;

      IF NOT v_rem.app_notif_enabled OR NOT v_rem.task_rem_enabled THEN
        UPDATE workspace.reminders
        SET status = 'SKIPPED', processed_at = now(), updated_at = now()
        WHERE id = v_rem.id;
        CONTINUE;
      END IF;

      INSERT INTO workspace.notifications (
        tenant_id, company_id, recipient_user_id, category, severity,
        title, safe_message, destination_key, resource_reference, deduplication_key
      )
      VALUES (
        v_rem.tenant_id,
        v_rem.company_id,
        v_rem.recipient_user_id,
        'TASK_DUE',
        'warning',
        'Task Reminder: ' || left(v_task.title, 90),
        CASE WHEN v_task.due_date IS NOT NULL
          THEN 'Scheduled task deadline reminder (' || v_task.due_date::text || ').'
          ELSE 'Scheduled task reminder is ready for review.'
        END,
        'home.tasks',
        '/tasks/' || v_task.id::text,
        'rem:' || v_rem.deduplication_key
      )
      ON CONFLICT (tenant_id, recipient_user_id, deduplication_key)
      WHERE deduplication_key IS NOT NULL
      DO NOTHING;

      GET DIAGNOSTICS v_batch = ROW_COUNT;
      v_inserted := v_inserted + v_batch;

      UPDATE workspace.reminders
      SET status = 'SENT', processed_at = now(), updated_at = now()
      WHERE id = v_rem.id;
    ELSIF v_rem.calendar_event_id IS NOT NULL THEN
      SELECT ce.id, ce.title, ce.status, ce.owner_user_id, ce.all_day, ce.start_date, ce.starts_at, ce.timezone
      INTO v_event
      FROM workspace.calendar_events ce
      WHERE ce.id = v_rem.calendar_event_id
        AND ce.tenant_id = v_rem.tenant_id
        AND ce.company_id = v_rem.company_id;

      IF NOT FOUND
         OR v_event.owner_user_id <> v_rem.recipient_user_id
         OR v_event.status = 'CANCELLED' THEN
        UPDATE workspace.reminders
        SET status = 'CANCELLED', processed_at = now(), updated_at = now()
        WHERE id = v_rem.id;
        CONTINUE;
      END IF;

      IF NOT v_rem.app_notif_enabled OR NOT v_rem.cal_rem_enabled THEN
        UPDATE workspace.reminders
        SET status = 'SKIPPED', processed_at = now(), updated_at = now()
        WHERE id = v_rem.id;
        CONTINUE;
      END IF;

      INSERT INTO workspace.notifications (
        tenant_id, company_id, recipient_user_id, category, severity,
        title, safe_message, destination_key, resource_reference, deduplication_key
      )
      VALUES (
        v_rem.tenant_id,
        v_rem.company_id,
        v_rem.recipient_user_id,
        'EVENT_REMINDER',
        'info',
        'Upcoming Event: ' || left(v_event.title, 90),
        CASE WHEN v_event.all_day
          THEN 'All-day event scheduled for ' || v_event.start_date::text || '.'
          ELSE 'Event starts at ' || to_char(v_event.starts_at AT TIME ZONE COALESCE(v_event.timezone, 'UTC'), 'YYYY-MM-DD HH24:MI') || ' (' || COALESCE(v_event.timezone, 'UTC') || ').'
        END,
        'home.calendar',
        '/calendar?eventId=' || v_event.id::text,
        'rem:' || v_rem.deduplication_key
      )
      ON CONFLICT (tenant_id, recipient_user_id, deduplication_key)
      WHERE deduplication_key IS NOT NULL
      DO NOTHING;

      GET DIAGNOSTICS v_batch = ROW_COUNT;
      v_inserted := v_inserted + v_batch;

      UPDATE workspace.reminders
      SET status = 'SENT', processed_at = now(), updated_at = now()
      WHERE id = v_rem.id;
    END IF;
  END LOOP;

  -- B. Deduplicated Overdue Task Notifications for Open / In-Progress non-archived tasks
  INSERT INTO workspace.notifications (
    tenant_id, company_id, recipient_user_id, category, severity,
    title, safe_message, destination_key, resource_reference, deduplication_key
  )
  SELECT
    wt.tenant_id,
    wt.company_id,
    wt.owner_user_id,
    'TASK_OVERDUE',
    'high',
    'Task Overdue: ' || left(wt.title, 90),
    'Task deadline (' || wt.due_date::text || ') has passed.',
    'home.tasks',
    '/tasks/' || wt.id::text,
    'overdue:' || wt.id::text || ':' || wt.due_date::text
  FROM workspace.tasks wt
  INNER JOIN platform.tenants t ON t.id = wt.tenant_id
  INNER JOIN identity.users u ON u.id = wt.owner_user_id
  INNER JOIN identity.tenant_memberships tm ON tm.tenant_id = wt.tenant_id AND tm.user_id = wt.owner_user_id
  INNER JOIN core.companies c ON c.tenant_id = wt.tenant_id AND c.id = wt.company_id
  LEFT JOIN workspace.user_preferences up ON up.tenant_id = wt.tenant_id AND up.user_id = wt.owner_user_id
  WHERE wt.archived_at IS NULL
    AND wt.status IN ('TODO', 'IN_PROGRESS')
    AND t.status IN ('ACTIVE', 'TRIAL')
    AND u.status = 'active'
    AND tm.status = 'active'
    AND c.status = 'active'
    AND COALESCE(up.app_notifications_enabled, true) = true
    AND COALESCE(up.task_reminders_enabled, true) = true
    AND EXISTS (
      SELECT 1 FROM platform.subscriptions s
      WHERE s.tenant_id = wt.tenant_id
        AND s.subscription_status IN ('TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD')
    )
    AND (
      (wt.due_at IS NOT NULL AND wt.due_at < now())
      OR
      (wt.due_at IS NULL AND wt.due_date IS NOT NULL AND wt.due_date < (now() AT TIME ZONE COALESCE(up.timezone, t.default_timezone, 'UTC'))::date)
    )
  ON CONFLICT (tenant_id, recipient_user_id, deduplication_key)
  WHERE deduplication_key IS NOT NULL
  DO NOTHING;

  GET DIAGNOSTICS v_batch = ROW_COUNT;
  v_inserted := v_inserted + v_batch;

  RETURN v_inserted;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION workspace.cleanup_old_workspace_artifacts(p_retention_days integer DEFAULT 90)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, workspace
AS $$
DECLARE
  v_days integer := GREATEST(7, LEAST(365, COALESCE(p_retention_days, 90)));
  v_deleted integer := 0;
  v_batch integer := 0;
BEGIN
  IF session_user NOT IN ('plantivo_worker', 'plantivo_owner', 'plantivo_migrator', 'postgres') THEN
    RAISE EXCEPTION 'Unauthorized caller % for workspace.cleanup_old_workspace_artifacts', session_user;
  END IF;

  DELETE FROM workspace.notifications
  WHERE read_at IS NOT NULL
    AND read_at < now() - make_interval(days => v_days);
  GET DIAGNOSTICS v_batch = ROW_COUNT;
  v_deleted := v_deleted + v_batch;

  DELETE FROM workspace.recent_pages
  WHERE last_visited_at < now() - make_interval(days => v_days);
  GET DIAGNOSTICS v_batch = ROW_COUNT;
  v_deleted := v_deleted + v_batch;

  DELETE FROM workspace.reminders
  WHERE status IN ('SENT', 'CANCELLED', 'SKIPPED')
    AND created_at < now() - make_interval(days => v_days);
  GET DIAGNOSTICS v_batch = ROW_COUNT;
  v_deleted := v_deleted + v_batch;

  RETURN v_deleted;
END;
$$;
--> statement-breakpoint

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_worker') THEN
    GRANT USAGE ON SCHEMA workspace TO plantivo_worker;
    REVOKE ALL ON FUNCTION workspace.process_due_workspace_reminders_sweep() FROM PUBLIC;
    REVOKE ALL ON FUNCTION workspace.cleanup_old_workspace_artifacts(integer) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION workspace.process_due_workspace_reminders_sweep() TO plantivo_worker, plantivo_owner;
    GRANT EXECUTE ON FUNCTION workspace.cleanup_old_workspace_artifacts(integer) TO plantivo_worker, plantivo_owner;
    GRANT ALL ON ALL TABLES IN SCHEMA pgboss TO plantivo_worker;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'plantivo_api') THEN
    GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA pgboss TO plantivo_api;
  END IF;
END
$$;
