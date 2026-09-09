"use client";

export interface TabOption {
  key: string;
  label: string;
  count?: number;
}

export default function Tabs({
  options,
  active,
  onChange,
}: {
  options: TabOption[];
  active: string;
  onChange: (key: string) => void;
}) {
  return (
    <div className="flex items-center gap-1 rounded-lg border border-border bg-surface p-1">
      {options.map((option) => {
        const isActive = option.key === active;
        return (
          <button
            key={option.key}
            type="button"
            onClick={() => onChange(option.key)}
            className={`rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors ${
              isActive
                ? "bg-primary text-white"
                : "text-text-secondary hover:bg-white/5 hover:text-text-primary"
            }`}
          >
            {option.label}
            {option.count !== undefined && (
              <span className={`ml-1.5 ${isActive ? "text-white/80" : "text-text-muted"}`}>
                ({option.count})
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
