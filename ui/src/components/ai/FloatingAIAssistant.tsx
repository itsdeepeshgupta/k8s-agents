"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Brain, Send, X } from "lucide-react";
import { getClusterHealth } from "@/lib/api";
import { useCluster } from "@/lib/ClusterContext";

const STORAGE_KEY = "kubeassist.aiAssistant.open";

function contextMessage(pathname: string, activeIncidents: number, criticalIncidents: number): string {
  if (pathname.startsWith("/incidents/")) {
    return "I'm investigating this incident. Ask me about the root cause, evidence, or a safe fix — though real RCA arrives with the Phase 1 agent.";
  }
  const incidentSummary =
    activeIncidents === 0
      ? "no active incidents"
      : `${activeIncidents} active incident(s)${criticalIncidents ? `, ${criticalIncidents} critical` : ""}`;
  if (pathname === "/") {
    return `Right now there ${activeIncidents === 0 ? "are" : "are"} ${incidentSummary}. How can I help?`;
  }
  if (pathname === "/incidents") {
    return activeIncidents === 0
      ? "No active incidents right now."
      : `You have ${incidentSummary}. Want a summary of what's happening?`;
  }
  if (pathname === "/logs") {
    return "Ask me about these logs and I can correlate them with recent changes and incidents.";
  }
  if (pathname === "/metrics") {
    return "I can help explain any unusual trend in these charts.";
  }
  return "Ask me anything about this cluster, an incident, or a resource you're looking at.";
}

function quickActionsFor(pathname: string): string[] {
  if (pathname.startsWith("/incidents")) {
    return ["Explain current incident", "Analyze logs", "Check recent changes", "Suggest remediation"];
  }
  return ["Explain current incident", "Analyze logs", "Check recent changes", "Compare with healthy pods"];
}

interface ChatLine {
  from: "ai" | "user";
  text: string;
}

export default function FloatingAIAssistant() {
  const pathname = usePathname();
  const { selectedCluster } = useCluster();
  const [open, setOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatLine[]>([]);
  const [activeIncidents, setActiveIncidents] = useState(0);
  const [criticalIncidents, setCriticalIncidents] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "true") setOpen(true);
    setHydrated(true);
  }, []);

  useEffect(() => {
    getClusterHealth(selectedCluster ?? undefined).then((health) => {
      setActiveIncidents(health.counts.incidents.active);
      setCriticalIncidents(health.counts.alerts.critical);
    });
  }, [selectedCluster]);

  useEffect(() => {
    if (!hydrated) return;
    window.localStorage.setItem(STORAGE_KEY, String(open));
  }, [open, hydrated]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages, open]);

  function send(text: string) {
    if (!text.trim()) return;
    setMessages((prev) => [
      ...prev,
      { from: "user", text },
      {
        from: "ai",
        text:
          "This is a UI preview — the AI Root Cause Analysis and Log Analysis agents that would answer " +
          "this arrive in Phase 1. For now this panel just demonstrates the intended interaction.",
      },
    ]);
    setInput("");
  }

  return (
    <>
      {open && (
        <div className="fixed bottom-24 right-5 z-50 flex h-[480px] w-[340px] flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl sm:right-6">
          <div className="flex items-center justify-between border-b border-border bg-surface px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-ai/15 text-ai">
                <Brain className="h-4 w-4" />
              </span>
              <span className="text-sm font-semibold text-text-primary">AI Assistant</span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded p-1 text-text-secondary hover:bg-white/5 hover:text-text-primary"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
            <div className="rounded-lg bg-white/5 px-3 py-2 text-[13px] text-text-secondary">
              {contextMessage(pathname, activeIncidents, criticalIncidents)}
            </div>
            {messages.map((line, index) => (
              <div
                key={index}
                className={`rounded-lg px-3 py-2 text-[13px] ${
                  line.from === "user"
                    ? "ml-6 bg-primary/15 text-text-primary"
                    : "mr-6 bg-white/5 text-text-secondary"
                }`}
              >
                {line.text}
              </div>
            ))}

            <div>
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                Quick Actions
              </div>
              <div className="flex flex-col gap-1.5">
                {quickActionsFor(pathname).map((action) => (
                  <button
                    key={action}
                    type="button"
                    onClick={() => send(action)}
                    className="rounded-lg border border-border px-3 py-1.5 text-left text-[13px] text-text-secondary transition-colors hover:border-border-hover hover:bg-white/5 hover:text-text-primary"
                  >
                    {action}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="border-t border-border p-3">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                send(input);
              }}
              className="flex items-center gap-2"
            >
              <input
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder="Ask me anything..."
                className="flex-1 rounded-lg border border-border bg-surface px-3 py-2 text-[13px] text-text-primary placeholder:text-text-muted focus:border-primary focus:outline-none"
              />
              <button
                type="submit"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-ai text-white transition-opacity hover:opacity-90"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
            <p className="mt-2 text-[11px] text-text-muted">AI may make mistakes. Verify important info.</p>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="fixed bottom-5 right-5 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-ai text-white shadow-[0_4px_20px_rgba(168,85,247,0.5)] transition-transform hover:scale-105 sm:right-6"
        title="AI Assistant"
      >
        <Brain className="h-6 w-6" />
        {activeIncidents > 0 && (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1 text-[11px] font-semibold text-white">
            {activeIncidents}
          </span>
        )}
      </button>
    </>
  );
}
