import { pgSchema } from "drizzle-orm/pg-core";

export const platformSchema = pgSchema("platform");
export const coreSchema = pgSchema("core");
export const identitySchema = pgSchema("identity");
export const auditSchema = pgSchema("audit");
export const jobsSchema = pgSchema("jobs");
export const workspaceSchema = pgSchema("workspace");
