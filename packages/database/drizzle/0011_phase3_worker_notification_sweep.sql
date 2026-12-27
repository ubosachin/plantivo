-- Additive Phase 3 migration 0011: narrowly scoped SECURITY DEFINER notification sweep for worker.
-- Preserves all prior migrations (0000..0010) and leaves plantivo_worker table RLS unchanged.

CREATE OR REPLACE FUNCTION platform.generate_platform_notifications_sweep()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, platform, pgboss, jobs
AS $$
DECLARE
  v_notif jsonb;
  v_trial_days integer := 5;
  v_expiry_days integer := 14;
  v_usage_threshold integer := 80;
  v_notify_jobs boolean := true;
  v_inserted integer := 0;
  v_batch integer := 0;
BEGIN
  SELECT setting_value INTO v_notif
  FROM platform.platform_settings
  WHERE setting_key = 'notifications'
  LIMIT 1;

  IF v_notif IS NOT NULL THEN
    v_trial_days := GREATEST(1, LEAST(30, COALESCE((v_notif->>'trialReminderDaysBefore')::integer, 5)));
    v_expiry_days := GREATEST(1, LEAST(60, COALESCE((v_notif->>'subscriptionExpiryReminderDaysBefore')::integer, 14)));
    v_usage_threshold := GREATEST(50, LEAST(99, COALESCE((v_notif->>'usageWarningThresholdPercent')::integer, 80)));
    v_notify_jobs := COALESCE((v_notif->>'notifyOnJobFailures')::boolean, true);
  END IF;

  -- 1. Trials ending within reminder window
  INSERT INTO platform.platform_notifications (
    category, severity, title, message, related_tenant_id, related_resource, target_roles, deduplication_key
  )
  SELECT
    'TRIAL_EXPIRING',
    'warning',
    'Trial Expiring Soon: ' || t.display_name,
    'Trial period ends on ' || to_char(COALESCE(s.trial_ends_at, s.current_period_end) AT TIME ZONE 'UTC', 'YYYY-MM-DD') || '.',
    t.id,
    '/organizations/' || t.id::text,
    ARRAY['PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_BILLING', 'PLATFORM_AUDITOR']::text[],
    'trial-expiring-' || s.id::text || '-' || CURRENT_DATE::text
  FROM platform.subscriptions s
  INNER JOIN platform.tenants t ON t.id = s.tenant_id
  WHERE t.status <> 'ARCHIVED'
    AND s.subscription_status = 'TRIALING'
    AND COALESCE(s.trial_ends_at, s.current_period_end) > now()
    AND COALESCE(s.trial_ends_at, s.current_period_end) <= now() + make_interval(days => v_trial_days)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_batch = ROW_COUNT;
  v_inserted := v_inserted + v_batch;

  -- 2. Active subscriptions nearing renewal/expiry
  INSERT INTO platform.platform_notifications (
    category, severity, title, message, related_tenant_id, related_resource, target_roles, deduplication_key
  )
  SELECT
    'SUBSCRIPTION_EXPIRING',
    'warning',
    'Subscription Renewal Approaching: ' || t.display_name,
    'Current subscription period ends on ' || to_char(s.current_period_end AT TIME ZONE 'UTC', 'YYYY-MM-DD') || '.',
    t.id,
    '/organizations/' || t.id::text,
    ARRAY['PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_BILLING', 'PLATFORM_AUDITOR']::text[],
    'sub-expiring-' || s.id::text || '-' || CURRENT_DATE::text
  FROM platform.subscriptions s
  INNER JOIN platform.tenants t ON t.id = s.tenant_id
  WHERE t.status <> 'ARCHIVED'
    AND s.subscription_status IN ('ACTIVE', 'GRACE_PERIOD')
    AND s.current_period_end > now()
    AND s.current_period_end <= now() + make_interval(days => v_expiry_days)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_batch = ROW_COUNT;
  v_inserted := v_inserted + v_batch;

  -- 3. Expired or past-due subscriptions requiring commercial review
  INSERT INTO platform.platform_notifications (
    category, severity, title, message, related_tenant_id, related_resource, target_roles, deduplication_key
  )
  SELECT
    'SUBSCRIPTION_EXPIRED',
    'high',
    'Subscription Attention Required: ' || t.display_name,
    'Subscription status is ' || s.subscription_status || '; review renewal or grace policy.',
    t.id,
    '/organizations/' || t.id::text,
    ARRAY['PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_BILLING', 'PLATFORM_AUDITOR']::text[],
    'sub-expired-' || s.id::text || '-' || CURRENT_DATE::text
  FROM platform.subscriptions s
  INNER JOIN platform.tenants t ON t.id = s.tenant_id
  WHERE t.status <> 'ARCHIVED'
    AND s.subscription_status IN ('EXPIRED', 'PAST_DUE')
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_batch = ROW_COUNT;
  v_inserted := v_inserted + v_batch;

  -- 4. Storage consumption approaching or exceeding effective limit
  INSERT INTO platform.platform_notifications (
    category, severity, title, message, related_tenant_id, related_resource, target_roles, deduplication_key
  )
  SELECT
    'USAGE_THRESHOLD',
    CASE WHEN ur.quantity >= eff.effective_limit THEN 'high' ELSE 'warning' END,
    'Storage Quota Alert: ' || t.display_name,
    'Storage consumption reached ' || round((ur.quantity::numeric / eff.effective_limit::numeric) * 100)::text || '% of allocated limit.',
    t.id,
    '/organizations/' || t.id::text,
    ARRAY['PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_BILLING']::text[],
    'usage-warn-' || t.id::text || '-STORAGE_BYTES-' || CURRENT_DATE::text
  FROM platform.tenants t
  INNER JOIN platform.usage_records ur
    ON ur.tenant_id = t.id AND ur.resource_type = 'STORAGE_BYTES' AND ur.measurement_period = 'ALL_TIME'
  LEFT JOIN LATERAL (
    SELECT s.plan_version_id
    FROM platform.subscriptions s
    WHERE s.tenant_id = t.id
    ORDER BY s.created_at DESC
    LIMIT 1
  ) sub ON true
  LEFT JOIN platform.usage_limits tul
    ON tul.tenant_id = t.id AND tul.resource_type = 'STORAGE_BYTES'
  LEFT JOIN platform.usage_limits pul
    ON pul.plan_version_id = sub.plan_version_id AND pul.resource_type = 'STORAGE_BYTES'
  CROSS JOIN LATERAL (
    SELECT
      COALESCE(tul.is_unlimited, pul.is_unlimited, false) AS is_unlimited,
      COALESCE(tul.limit_value, pul.limit_value) AS effective_limit
  ) eff
  WHERE t.status <> 'ARCHIVED'
    AND NOT eff.is_unlimited
    AND eff.effective_limit IS NOT NULL
    AND eff.effective_limit > 0
    AND (ur.quantity::numeric * 100) >= (eff.effective_limit::numeric * v_usage_threshold)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_batch = ROW_COUNT;
  v_inserted := v_inserted + v_batch;

  -- 5. Recent failed background jobs
  IF v_notify_jobs THEN
    INSERT INTO platform.platform_notifications (
      category, severity, title, message, related_tenant_id, related_resource, target_roles, deduplication_key
    )
    SELECT
      'JOB_FAILED',
      'high',
      'Background Job Failure (' || j.name || ')',
      'Background queue job ' || j.id::text || ' failed and may require investigation.',
      CASE
        WHEN jsonb_typeof(j.data) = 'object' AND (j.data ? 'tenantId')
             AND (j.data->>'tenantId') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN (j.data->>'tenantId')::uuid
        ELSE NULL
      END,
      '/system/jobs',
      ARRAY['PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_SUPPORT']::text[],
      'job-failed-' || j.id::text
    FROM pgboss.job j
    WHERE j.state = 'failed'
      AND j.created_on >= now() - interval '24 hours'
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_batch = ROW_COUNT;
    v_inserted := v_inserted + v_batch;
  END IF;

  RETURN v_inserted;
END;
$$;

REVOKE ALL ON FUNCTION platform.generate_platform_notifications_sweep() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.generate_platform_notifications_sweep() TO plantivo_worker;
GRANT EXECUTE ON FUNCTION platform.generate_platform_notifications_sweep() TO plantivo_owner;
