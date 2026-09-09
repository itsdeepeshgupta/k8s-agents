"use client";

import { useState, type ReactNode } from "react";
import Sidebar from "./Sidebar";
import TopHeader from "./TopHeader";
import FloatingAIAssistant from "@/components/ai/FloatingAIAssistant";

export default function AppShell({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen bg-background text-text-primary">
      <Sidebar
        collapsed={collapsed}
        onToggleCollapsed={() => setCollapsed((v) => !v)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />
      <div className={`transition-all duration-200 ${collapsed ? "lg:pl-[72px]" : "lg:pl-[260px]"}`}>
        <TopHeader onOpenMobileNav={() => setMobileOpen(true)} />
        <main className="px-4 py-6 sm:px-6">{children}</main>
      </div>
      <FloatingAIAssistant />
    </div>
  );
}
