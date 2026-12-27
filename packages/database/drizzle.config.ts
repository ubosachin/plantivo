import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/schema/index.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url:
      process.env["MIGRATION_DATABASE_URL"] ??
      "postgresql://plantivo_migrator:plantivo_dev_migrator_pass@127.0.0.1:5432/plantivo",
  },
  schemaFilter: ["platform", "core", "identity", "audit", "jobs"],
  strict: true,
  verbose: true,
});
