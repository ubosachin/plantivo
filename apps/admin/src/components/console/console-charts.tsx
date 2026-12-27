"use client";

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

export function CreationTrendChart({
  data,
}: {
  data: Array<{ date: string; organizationsCreated: number; activeOrganizations: number }>;
}) {
  const mounted = useChartMounted();
  if (!mounted) {
    return <div className="h-56 w-full rounded bg-[var(--plantivo-surface-elevated)]" />;
  }

  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--plantivo-border)" />
          <XAxis
            dataKey="date"
            tick={{ fontSize: 11, fill: "var(--plantivo-text-secondary)" }}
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
            dataKey="activeOrganizations"
            name="Active Organizations"
            stroke="#123B36"
            fill="#14B88A"
            fillOpacity={0.18}
          />
          <Area
            type="monotone"
            dataKey="organizationsCreated"
            name="Created on Date"
            stroke="#14B88A"
            fill="#14B88A"
            fillOpacity={0.35}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DistributionBarChart({
  data,
  nameKey,
  valueKey,
  valueLabel,
  barColor = "#14B88A",
}: {
  data: Array<Record<string, string | number>>;
  nameKey: string;
  valueKey: string;
  valueLabel: string;
  barColor?: string;
}) {
  const mounted = useChartMounted();
  if (!mounted) {
    return <div className="h-56 w-full rounded bg-[var(--plantivo-surface-elevated)]" />;
  }

  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--plantivo-border)" />
          <XAxis
            dataKey={nameKey}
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
          <Bar dataKey={valueKey} name={valueLabel} fill={barColor} radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
