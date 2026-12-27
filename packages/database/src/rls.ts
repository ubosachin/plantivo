import { uuidSchema } from "@plantivo/validation";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Pool, PoolClient } from "pg";

import * as schema from "./schema/index.js";

export interface TenantDbContext {
  tenantId: string;
  companyId?: string | null;
  userId?: string | null;
  plantId?: string | null;
  scopeLevel?: "TENANT" | "COMPANY" | "PLANT";
}

export class InvalidDbContextError extends Error {
  readonly code = "INVALID_TENANT_CONTEXT";
  constructor(message: string) {
    super(message);
    this.name = "InvalidDbContextError";
  }
}

function validateOptionalUuid(value: string | null | undefined, label: string): string {
  if (value === undefined || value === null || value === "") {
    return "";
  }
  const parsed = uuidSchema.safeParse(value);
  if (!parsed.success) {
    throw new InvalidDbContextError(`Invalid UUID provided for ${label}.`);
  }
  return parsed.data;
}

/**
 * Runs database operations on a single checked-out connection inside a transaction
 * with transaction-local PostgreSQL RLS GUCs (`app.current_*`).
 * Fails closed if tenantId is missing or invalid, and resets GUCs before returning
 * the connection to the pool.
 */
export async function withTenantTransaction<T>(
  pool: Pool,
  context: TenantDbContext,
  callback: (tx: { db: NodePgDatabase<typeof schema>; client: PoolClient }) => Promise<T>,
): Promise<T> {
  const tenantCheck = uuidSchema.safeParse(context.tenantId);
  if (!tenantCheck.success) {
    throw new InvalidDbContextError("Valid tenantId is required to establish RLS context.");
  }

  const tenantId = tenantCheck.data;
  const companyId = validateOptionalUuid(context.companyId, "companyId");
  const userId = validateOptionalUuid(context.userId, "userId");
  const plantId = validateOptionalUuid(context.plantId, "plantId");
  const scopeLevel = context.scopeLevel ?? (companyId ? "COMPANY" : "RESTRICTED");

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `SELECT
        set_config('app.current_tenant_id', $1, true),
        set_config('app.current_company_id', $2, true),
        set_config('app.current_user_id', $3, true),
        set_config('app.current_plant_id', $4, true),
        set_config('app.current_scope_level', $5, true)`,
      [tenantId, companyId, userId, plantId, scopeLevel],
    );

    const txDb = drizzle(client, { schema });
    const result = await callback({ db: txDb, client });
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    await client
      .query(
        `SELECT
          set_config('app.current_tenant_id', '', true),
          set_config('app.current_company_id', '', true),
          set_config('app.current_user_id', '', true),
          set_config('app.current_plant_id', '', true),
          set_config('app.current_scope_level', '', true)`,
      )
      .catch(() => undefined);
    client.release();
  }
}

/**
 * Runs a transaction explicitly WITHOUT tenant context (e.g., for platform-level queries
 * or verifying fail-closed RLS behavior).
 */
export async function withCleanTransaction<T>(
  pool: Pool,
  callback: (tx: { db: NodePgDatabase<typeof schema>; client: PoolClient }) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `SELECT
        set_config('app.current_tenant_id', '', true),
        set_config('app.current_company_id', '', true),
        set_config('app.current_user_id', '', true),
        set_config('app.current_plant_id', '', true),
        set_config('app.current_scope_level', '', true)`,
    );
    const txDb = drizzle(client, { schema });
    const result = await callback({ db: txDb, client });
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    await client
      .query(
        `SELECT
          set_config('app.current_tenant_id', '', true),
          set_config('app.current_company_id', '', true),
          set_config('app.current_user_id', '', true),
          set_config('app.current_plant_id', '', true),
          set_config('app.current_scope_level', '', true)`,
      )
      .catch(() => undefined);
    client.release();
  }
}

export async function withUserTransaction<T>(
  pool: Pool,
  userId: string,
  callback: (tx: { db: NodePgDatabase<typeof schema>; client: PoolClient }) => Promise<T>,
): Promise<T> {
  const userCheck = uuidSchema.safeParse(userId);
  if (!userCheck.success) {
    throw new InvalidDbContextError("Valid userId is required to establish user RLS context.");
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `SELECT
        set_config('app.current_tenant_id', '', true),
        set_config('app.current_company_id', '', true),
        set_config('app.current_user_id', $1, true),
        set_config('app.current_plant_id', '', true),
        set_config('app.current_scope_level', 'USER', true)`,
      [userCheck.data],
    );
    const txDb = drizzle(client, { schema });
    const result = await callback({ db: txDb, client });
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    await client
      .query(
        `SELECT
          set_config('app.current_tenant_id', '', true),
          set_config('app.current_company_id', '', true),
          set_config('app.current_user_id', '', true),
          set_config('app.current_plant_id', '', true),
          set_config('app.current_scope_level', '', true)`,
      )
      .catch(() => undefined);
    client.release();
  }
}
