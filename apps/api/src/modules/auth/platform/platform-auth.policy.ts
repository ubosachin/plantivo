import type { ServerConfig } from "@plantivo/config/server";
import type { PoolClient } from "pg";

export interface EffectivePlatformAuthPolicy {
  mfaMandatory: true;
  sessionIdleMinutes: number;
  sessionAbsoluteHours: number;
  reauthMinutes: number;
  failedLoginThreshold: number;
  restrictionMinutes: number;
  minPasswordLength: number;
}

export async function resolvePlatformAuthPolicy(
  client: PoolClient,
  config: ServerConfig,
): Promise<EffectivePlatformAuthPolicy> {
  const res = await client.query<{
    session_idle_minutes: number;
    session_absolute_hours: number;
    reauth_minutes: number;
    failed_login_threshold: number;
    restriction_minutes: number;
    min_password_length: number;
  }>(
    `SELECT
       session_idle_minutes,
       session_absolute_hours,
       reauth_minutes,
       failed_login_threshold,
       restriction_minutes,
       min_password_length
     FROM identity.authentication_policies
     WHERE policy_scope = 'PLATFORM'
     LIMIT 1`,
  );

  const row = res.rows[0];
  return {
    mfaMandatory: true,
    sessionIdleMinutes: Math.min(
      config.PLATFORM_SESSION_IDLE_MINUTES,
      row?.session_idle_minutes ?? config.PLATFORM_SESSION_IDLE_MINUTES,
    ),
    sessionAbsoluteHours: Math.min(
      config.PLATFORM_SESSION_ABSOLUTE_HOURS,
      row?.session_absolute_hours ?? config.PLATFORM_SESSION_ABSOLUTE_HOURS,
    ),
    reauthMinutes: Math.min(
      config.PLATFORM_REAUTH_MINUTES,
      row?.reauth_minutes ?? config.PLATFORM_REAUTH_MINUTES,
    ),
    failedLoginThreshold: Math.min(
      config.LOGIN_FAILURE_THRESHOLD,
      row?.failed_login_threshold ?? config.LOGIN_FAILURE_THRESHOLD,
    ),
    restrictionMinutes: Math.max(
      config.LOGIN_RESTRICTION_MINUTES,
      row?.restriction_minutes ?? config.LOGIN_RESTRICTION_MINUTES,
    ),
    minPasswordLength: Math.max(15, row?.min_password_length ?? 15),
  };
}
