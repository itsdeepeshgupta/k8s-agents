"use client";

import { Area, AreaChart, ResponsiveContainer } from "recharts";

const TONE_COLORS: Record<string, string> = {
  primary: "#3b82f6",
  success: "#22c55e",
  warning: "#f59e0b",
  danger: "#ef4444",
  ai: "#a855f7",
};

/** Small area chart with a soft glow — used for Resource Health tiles and
 * anywhere else that wants "current trend" at a glance without axes. */
export default function AreaChartMini({
  data,
  tone = "primary",
  height = 40,
}: {
  data: number[];
  tone?: keyof typeof TONE_COLORS;
  height?: number;
}) {
  const points = data.map((value, index) => ({ index, value }));
  const color = TONE_COLORS[tone] ?? TONE_COLORS.primary;
  const gradientId = `area-glow-${tone}`;

  return (
    <div style={{ height }} className="drop-shadow-[0_0_6px_rgba(59,130,246,0.25)]">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.35} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="value"
            stroke={color}
            strokeWidth={1.75}
            fill={`url(#${gradientId})`}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
