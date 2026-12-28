import { spawn } from "node:child_process";
import path from "node:path";

import { loadDotEnvIfPresent } from "@plantivo/config/server";
import { Pool } from "pg";

import { buildE2eServerEnv, getE2eRuntimeConfig } from "./e2e-env.js";

export default async function globalSetup() {
  loadDotEnvIfPresent();
  const e2eConfig = getE2eRuntimeConfig();
  const e2eEnv = buildE2eServerEnv(e2eConfig);

  const rootDir = process.cwd();
  const workerProc = spawn("node", [path.join(rootDir, "apps/worker/dist/index.js")], {
    cwd: rootDir,
    env: e2eEnv,
    stdio: "pipe",
  });

  const dbUrl =
    e2eEnv["DATABASE_URL"] ??
    "postgresql://plantivo_api:plantivo_dev_api_pass@127.0.0.1:5432/plantivo";
  const pool = new Pool({ connectionString: dbUrl, max: 1 });

  try {
    for (let i = 0; i < 25; i += 1) {
      const res = await pool
        .query<{ cnt: string }>(
          `SELECT count(*)::text AS cnt FROM jobs.worker_heartbeats WHERE status = 'running' AND last_seen_at > now() - interval '30 seconds'`,
        )
        .catch(() => ({ rows: [{ cnt: "0" }] }));
      if (Number(res.rows[0]?.cnt ?? "0") > 0) {
        break;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  } finally {
    await pool.end();
  }

  return async () => {
    if (!workerProc.killed) {
      workerProc.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 500));
    }
  };
}
