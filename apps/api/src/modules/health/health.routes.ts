import type { ServerConfig } from "@plantivo/config/server";
import type { HealthLiveResponse, HealthReadyResponse } from "@plantivo/contracts";
import { Router } from "express";
import type { Pool } from "pg";

import { okEnvelope } from "../../common/errors.js";

export async function probeSystemReadiness(
  pool: Pool,
  config: ServerConfig,
): Promise<HealthReadyResponse> {
  let dbStatus: "connected" | "unavailable" = "unavailable";
  let latencyMs: number | null = null;
  let migrationsStatus: "ready" | "pending" | "unavailable" = "unavailable";
  let appliedCount = 0;
  let workerStatus: "operational" | "stale" | "unavailable" = "unavailable";
  let activeWorkers = 0;
  let lastHeartbeatAt: string | null = null;

  const start = Date.now();
  try {
    await pool.query("SELECT 1");
    latencyMs = Date.now() - start;
    dbStatus = "connected";
  } catch {
    return {
      status: "unavailable",
      database: { status: "unavailable", latencyMs: null },
      migrations: { status: "unavailable", appliedCount: 0 },
      worker: { status: "unavailable", activeWorkers: 0, lastHeartbeatAt: null },
    };
  }

  try {
    const migRes = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM drizzle.__drizzle_migrations`,
    );
    appliedCount = Number(migRes.rows[0]?.count ?? "0");
    migrationsStatus = appliedCount > 0 ? "ready" : "pending";
  } catch {
    migrationsStatus = "unavailable";
  }

  try {
    const hbRes = await pool.query<{
      worker_id: string;
      status: string;
      last_seen_at: Date;
    }>(
      `SELECT worker_id, status, last_seen_at
       FROM jobs.worker_heartbeats
       ORDER BY last_seen_at DESC`,
    );

    const nowMs = Date.now();
    const newest = hbRes.rows[0];
    if (newest) {
      lastHeartbeatAt = new Date(newest.last_seen_at).toISOString();
      const active = hbRes.rows.filter(
        (r) =>
          r.status === "running" &&
          nowMs - new Date(r.last_seen_at).getTime() <= config.WORKER_STALE_AFTER_MS,
      );
      activeWorkers = active.length;
      workerStatus = activeWorkers > 0 ? "operational" : "stale";
    }
  } catch {
    workerStatus = "unavailable";
  }

  const overallStatus: HealthReadyResponse["status"] =
    migrationsStatus === "ready" && workerStatus === "operational" ? "ready" : "degraded";

  return {
    status: overallStatus,
    database: { status: dbStatus, latencyMs },
    migrations: { status: migrationsStatus, appliedCount },
    worker: { status: workerStatus, activeWorkers, lastHeartbeatAt },
  };
}

export function createHealthRouter(pool: Pool, config: ServerConfig): Router {
  const router = Router();

  router.get("/health/live", (req, res) => {
    const data: HealthLiveResponse = {
      status: "ok",
      service: "plantivo-api",
      version: config.APP_VERSION,
      uptimeSeconds: Math.floor(process.uptime()),
    };
    res.json(okEnvelope(req.requestId, data));
  });

  router.get("/health/ready", async (req, res) => {
    const readiness = await probeSystemReadiness(pool, config);
    const statusCode = readiness.database.status === "connected" ? 200 : 503;
    res.status(statusCode).json(okEnvelope(req.requestId, readiness));
  });

  router.get("/version", (req, res) => {
    res.json(
      okEnvelope(req.requestId, {
        name: config.APP_NAME,
        version: config.APP_VERSION,
        environment: config.APP_ENV,
        timezone: config.APP_TIMEZONE,
      }),
    );
  });

  return router;
}
