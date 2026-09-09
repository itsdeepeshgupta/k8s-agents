export type ProgressTone = "primary" | "success" | "warning" | "danger" | "ai";

const TONE_CLASSES: Record<ProgressTone, string> = {
  primary: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  ai: "bg-ai",
};

export default function ProgressBar({
  percent,
  tone = "primary",
  className = "",
  trackClassName = "",
}: {
  percent: number;
  tone?: ProgressTone;
  className?: string;
  trackClassName?: string;
}) {
  const clamped = Math.min(100, Math.max(0, percent));
  return (
    <div className={`h-1.5 w-full overflow-hidden rounded-full bg-white/5 ${trackClassName}`}>
      <div
        className={`h-full rounded-full transition-all duration-500 ${TONE_CLASSES[tone]} ${className}`}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}
