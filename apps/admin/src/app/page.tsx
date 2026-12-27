import { PlantivoApiClient } from "@plantivo/api-client";

import { ConsoleFoundation, type InitialAdminTelemetry } from "../components/console-foundation";

export const dynamic = "force-dynamic";

export default async function AdminHomePage() {
  const apiInternalUrl = process.env["API_INTERNAL_URL"] ?? "http://127.0.0.1:4000";
  const client = new PlantivoApiClient({
    baseUrl: `${apiInternalUrl.replace(/\/+$/, "")}/api/v1`,
  });

  const initialTelemetry: InitialAdminTelemetry = {
    live: null,
    ready: null,
    version: null,
  };

  try {
    const [liveRes, versionRes, readyRes] = await Promise.all([
      client.getHealthLive(),
      client.getVersion(),
      client.getHealthReady().catch(() => null),
    ]);
    initialTelemetry.live = liveRes.data;
    initialTelemetry.version = versionRes.data;
    initialTelemetry.ready = readyRes?.data ?? null;
  } catch {
    // Client component displays real unavailable state and retry control
  }

  return <ConsoleFoundation initialTelemetry={initialTelemetry} />;
}
