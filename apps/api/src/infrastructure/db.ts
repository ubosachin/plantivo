import { createDatabasePool, type DatabasePoolHandle } from "@plantivo/database";

export function createApiDatabasePool(connectionString: string): DatabasePoolHandle {
  return createDatabasePool(connectionString);
}
