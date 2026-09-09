"use client";

import { Line, LineChart, ResponsiveContainer } from "recharts";

const TONE_COLORS: Record<string, string> = {
  primary: "#3b82f6",
  success: "#22c55e",
  warning: "#f59e0b",
  danger: "#ef4444",
  ai: "#a855f7",
};

export default function Sparkline({
  data,
  tone = "primary",
  height = 32,
}: {
  data: number[];
  tone?: keyof typeof TONE_COLORS;
  height?: number;
}) {
  const points = data.map((value, index) => ({ index, value }));
  const color = TONE_COLORS[tone] ?? TONE_COLORS.primary;

  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 2, right: 2, bottom: 2, left: 2 }}>
          <Line type="monotone" dataKey="value" stroke={color} strokeWidth={1.75} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
