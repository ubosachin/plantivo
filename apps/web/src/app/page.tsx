import { PlantivoApiClient } from "@plantivo/api-client";
import { headers } from "next/headers";

import {
  PlatformStatusDashboard,
  type InitialWebTelemetry,
} from "../components/platform-status-dashboard";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const incomingHeaders = await headers();
  const host =
    incomingHeaders.get("x-forwarded-host") ?? incomingHeaders.get("host") ?? "localhost";
  const apiInternalUrl = process.env["API_INTERNAL_URL"] ?? "http://127.0.0.1:4000";
  const client = new PlantivoApiClient({
    baseUrl: `${apiInternalUrl.replace(/\/+$/, "")}/api/v1`,
    headers: {
      "x-forwarded-host": host,
    },
  });

  const initialTelemetry: InitialWebTelemetry = {
    branding: null,
    systemStatus: null,
    healthLive: null,
    healthReady: null,
    initialError: null,
  };

  try {
    const [brandingRes, liveRes, readyRes] = await Promise.all([
      client.getPublicBranding(),
      client.getHealthLive(),
      client.getHealthReady().catch(() => null),
    ]);
    initialTelemetry.branding = brandingRes.data;
    initialTelemetry.healthLive = liveRes.data;
    initialTelemetry.healthReady = readyRes?.data ?? null;

    const statusRes = await client.getSystemStatus().catch(() => null);
    initialTelemetry.systemStatus = statusRes?.data ?? null;
  } catch (err: unknown) {
    initialTelemetry.initialError =
      err instanceof Error ? err.message : "Backend API unavailable during SSR check.";
  }

  return <PlatformStatusDashboard initialTelemetry={initialTelemetry} />;
}
