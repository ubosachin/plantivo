"use client";

import type { WorkspaceTaskAnalyticsResponse } from "@plantivo/contracts";
import * as React from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";

const noopSubscribe = () => () => {};
function useChartMounted() {
  return React.useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

export function TaskAnalyticsCharts({ data }: { data: WorkspaceTaskAnalyticsResponse }) {
  const mounted = useChartMounted();
  if (!mounted) {
    return <div className="h-52 w-full rounded bg-[var(--plantivo-surface-elevated)]" />;
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-[var(--plantivo-text-secondary)]">
          Task Status Breakdown
        </p>
        <div className="h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={data.statusBreakdown}
              margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="var(--plantivo-border)" />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: "var(--plantivo-text-secondary)" }}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fontSize: 11, fill: "var(--plantivo-text-secondary)" }}
              />
              <RechartsTooltip
                contentStyle={{
                  backgroundColor: "var(--plantivo-surface)",
                  borderColor: "var(--plantivo-border)",
                  fontSize: "12px",
                  color: "var(--plantivo-text-primary)",
                }}
              />
              <Bar dataKey="count" name="Tasks" fill="#14B88A" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="text-xs font-medium text-[var(--plantivo-text-secondary)]">
          Created vs Completed Trend
        </p>
        <div className="h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={data.completionTrend.slice(-14)}
              margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="var(--plantivo-border)" />
              <XAxis
                dataKey="date"
                tick={{ fontSize: 10, fill: "var(--plantivo-text-secondary)" }}
                tickFormatter={(v: string) => v.slice(5)}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fontSize: 11, fill: "var(--plantivo-text-secondary)" }}
              />
              <RechartsTooltip
                contentStyle={{
                  backgroundColor: "var(--plantivo-surface)",
                  borderColor: "var(--plantivo-border)",
                  fontSize: "12px",
                  color: "var(--plantivo-text-primary)",
                }}
              />
              <Area
                type="monotone"
                dataKey="created"
                name="Created"
                stroke="#123B36"
                fill="#123B36"
                fillOpacity={0.18}
              />
              <Area
                type="monotone"
                dataKey="completed"
                name="Completed"
                stroke="#14B88A"
                fill="#14B88A"
                fillOpacity={0.35}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
