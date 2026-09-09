"use client";

import { useEffect, useMemo, useState } from "react";
import { Search, Sparkles } from "lucide-react";
import { getLogs } from "@/lib/api";
import type { LogEntry, Severity } from "@/lib/mock-data";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";

const selectClasses =
  "rounded-lg border border-border bg-surface px-3 py-2 text-[13px] text-text-primary focus:border-primary focus:outline-none";

export default function LogsPage() {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [search, setSearch] = useState("");
  const [namespace, setNamespace] = useState("all");
  const [severity, setSeverity] = useState<"all" | Severity>("all");

  useEffect(() => {
    getLogs().then(setLogs);
  }, []);

  const namespaces = useMemo(
    () => Array.from(new Set(logs.map((log) => log.namespace).filter(Boolean))),
    [logs]
  );

  const filtered = logs.filter((log) => {
    if (namespace !== "all" && log.namespace !== namespace) return false;
    if (severity !== "all" && log.severity !== severity) return false;
    if (search && !log.message.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search log messages..."
            className="w-full rounded-lg border border-border bg-surface py-2 pl-9 pr-3 text-[13px] text-text-primary placeholder:text-text-muted focus:border-primary focus:outline-none"
          />
        </div>
        <select value={namespace} onChange={(event) => setNamespace(event.target.value)} className={selectClasses}>
          <option value="all">All namespaces</option>
          {namespaces.map((ns) => (
            <option key={ns} value={ns}>
              {ns}
            </option>
          ))}
        </select>
        <select
          value={severity}
          onChange={(event) => setSeverity(event.target.value as "all" | Severity)}
          className={selectClasses}
        >
          <option value="all">All severities</option>
          <option value="critical">Critical</option>
          <option value="warning">Warning</option>
          <option value="info">Info</option>
        </select>
        <select defaultValue="1h" className={selectClasses}>
          <option value="15m">Last 15 min</option>
          <option value="1h">Last 1 hour</option>
          <option value="24h">Last 24 hours</option>
        </select>
        <button
          type="button"
          className="flex items-center gap-1.5 rounded-lg bg-ai px-3 py-2 text-[13px] font-semibold text-white hover:opacity-90"
        >
          <Sparkles className="h-3.5 w-3.5" /> Ask AI about these logs
        </button>
      </div>

      <Card padded={false}>
        <div className="divide-y divide-border font-mono text-[12px]">
          {filtered.length === 0 && (
            <p className="p-6 text-center font-sans text-sm text-text-secondary">No logs match these filters.</p>
          )}
          {filtered.map((log, index) => (
            <div key={index} className="flex items-start gap-3 px-4 py-2.5 hover:bg-white/5">
              <span className="shrink-0 text-text-muted">{log.timestamp}</span>
              <Badge tone={log.severity}>{log.severity}</Badge>
              <span className="flex-1 text-text-secondary">{log.message}</span>
              <span className="shrink-0 text-text-muted">{log.source}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
