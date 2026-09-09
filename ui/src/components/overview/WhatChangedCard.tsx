"use client";

import Link from "next/link";
import { ArrowRight, Box, FileCode2, GitBranch, RefreshCw } from "lucide-react";
import Card, { CardHeader } from "@/components/ui/Card";
import type { ChangeEntry, ChangeType } from "@/lib/mock-data";

const TYPE_ICON: Record<ChangeType, typeof Box> = {
  deployment: Box,
  configmap: FileCode2,
  image: GitBranch,
  argocd: RefreshCw,
};

const TYPE_COLOR: Record<ChangeType, string> = {
  deployment: "bg-primary/15 text-primary",
  configmap: "bg-ai/15 text-ai",
  image: "bg-warning/15 text-warning",
  argocd: "bg-success/15 text-success",
};

export default function WhatChangedCard({ changes }: { changes: ChangeEntry[] }) {
  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title="What Changed?"
        action={
          <Link href="/changes" className="flex items-center gap-1 text-[12px] font-medium text-primary hover:underline">
            View all changes <ArrowRight className="h-3 w-3" />
          </Link>
        }
      />
      {changes.length === 0 ? (
        <p className="flex-1 text-[13px] text-text-secondary">
          No deployment changes observed yet on this cluster.
        </p>
      ) : (
        <ul className="flex-1 space-y-2.5">
          {changes.slice(0, 4).map((change, index) => {
            const Icon = TYPE_ICON[change.type];
            return (
              <li key={index} className="flex items-start gap-2.5">
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${TYPE_COLOR[change.type]}`}>
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[13px] font-medium text-text-primary">{change.title}</span>
                    <span className="shrink-0 text-[11px] text-text-muted">{change.time}</span>
                  </div>
                  <p className="truncate text-[12px] text-text-secondary">{change.detail}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
