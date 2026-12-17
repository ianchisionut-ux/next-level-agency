"use client";

import { ResponsiveContainer, AreaChart, Area } from "recharts";
import type { ReactNode } from "react";

type SparkPoint = { [key: string]: string | number };

interface Props {
  label: string;
  value: string;
  trend?: { value: string; positive: boolean };
  accent?: "signal" | "success" | "warning" | "error" | "teal" | "violet";
  icon?: ReactNode;
  data: SparkPoint[];
  dataKey: string;
}

const ACCENT_TEXT = {
  signal: "text-signal-bright",
  success: "text-state-success",
  warning: "text-state-warning",
  error: "text-state-error",
  teal: "text-teal-700",
  violet: "text-violet-700",
};

const ACCENT_BADGE = {
  signal: "bg-gradient-to-br from-[#4F7CFF] to-[#2451E0]",
  success: "bg-gradient-to-br from-[#34D399] to-[#059669]",
  warning: "bg-gradient-to-br from-[#FBBF24] to-[#D97706]",
  error: "bg-gradient-to-br from-[#F87171] to-[#DC2626]",
  teal: "bg-teal-700",
  violet: "bg-violet-700",
};

const ACCENT_STROKE = {
  signal: "#3B66F6",
  success: "#16A34A",
  warning: "#D97706",
  error: "#DC2626",
  teal: "#0f766e",
  violet: "#6d28d9",
};

export function StatCardChart({ label, value, trend, accent = "signal", icon, data, dataKey }: Props) {
  const gradientId = `spark-${dataKey}-${accent}`;

  return (
    <div data-tone={accent} className="signal-stat-card glass-card rounded-2xl p-4 overflow-hidden">
      <div className="flex items-center gap-3.5">
        {icon && (
          <div
            className={`signal-stat-icon icon-badge-gradient flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-white ${ACCENT_BADGE[accent]}`}
          >
            {icon}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className={`signal-stat-value font-mono text-xl font-semibold ${ACCENT_TEXT[accent]}`}>{value}</span>
            {trend && (
              <span className={`text-xs font-mono ${trend.positive ? "text-state-success" : "text-state-error"}`}>
                {trend.positive ? "↑" : "↓"} {trend.value}
              </span>
            )}
          </div>
          <p className="signal-stat-label text-xs text-mist-500">{label}</p>
        </div>
      </div>

      {data.length > 1 && (
        <div className="h-10 -mx-1 mt-2">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={ACCENT_STROKE[accent]} stopOpacity={0.35} />
                  <stop offset="100%" stopColor={ACCENT_STROKE[accent]} stopOpacity={0} />
                </linearGradient>
              </defs>
              <Area
                type="monotone"
                dataKey={dataKey}
                stroke={ACCENT_STROKE[accent]}
                strokeWidth={1.75}
                fill={`url(#${gradientId})`}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
