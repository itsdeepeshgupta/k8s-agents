import type { LucideIcon } from "lucide-react";
import {
  LayoutDashboard,
  AlertTriangle,
  Search,
  Sparkles,
  Boxes,
  Network,
  Server,
  Container,
  FileText,
  LineChart,
  CalendarClock,
  History,
  Target,
  FileSearch,
  Layers,
  Plug,
  Users,
  Settings as SettingsIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  badge?: number;
  title: string;
  description: string;
}

export interface NavSection {
  title: string;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    title: "OVERVIEW",
    items: [
      {
        label: "Overview",
        href: "/",
        icon: LayoutDashboard,
        title: "Overview",
        description: "Real-time operational overview of your Kubernetes platform",
      },
    ],
  },
  {
    title: "OPERATIONS",
    items: [
      {
        label: "Incidents",
        href: "/incidents",
        icon: AlertTriangle,
        title: "Incidents",
        description: "Active and resolved incidents across your cluster",
      },
      {
        label: "Investigations",
        href: "/investigations",
        icon: Search,
        title: "Investigations",
        description: "AI-driven root cause investigations in progress",
      },
      {
        label: "AI Actions",
        href: "/ai-actions",
        icon: Sparkles,
        title: "AI Actions",
        description: "Recommended and executed remediation actions",
      },
    ],
  },
  {
    title: "OBSERVABILITY",
    items: [
      {
        label: "Workloads",
        href: "/workloads",
        icon: Boxes,
        title: "Workloads",
        description: "Deployments, StatefulSets, DaemonSets, Jobs, and CronJobs",
      },
      {
        label: "Services",
        href: "/services",
        icon: Network,
        title: "Services",
        description: "Cluster services and their endpoints",
      },
      {
        label: "Infrastructure",
        href: "/infrastructure",
        icon: Server,
        title: "Infrastructure",
        description: "Nodes, storage, and networking infrastructure",
      },
      {
        label: "Pods",
        href: "/pods",
        icon: Container,
        title: "Pods",
        description: "All pods running in the cluster",
      },
      {
        label: "Logs",
        href: "/logs",
        icon: FileText,
        title: "Logs",
        description: "Aggregated logs across all workloads",
      },
      {
        label: "Metrics",
        href: "/metrics",
        icon: LineChart,
        title: "Metrics",
        description: "Cluster-wide resource utilization over time",
      },
      {
        label: "Events",
        href: "/events",
        icon: CalendarClock,
        title: "Events",
        description: "Raw Kubernetes events across the cluster",
      },
    ],
  },
  {
    title: "INTELLIGENCE",
    items: [
      {
        label: "Changes",
        href: "/changes",
        icon: History,
        title: "Changes",
        description: "Chronological record of deployments and configuration changes",
      },
      {
        label: "SLOs/SLAs",
        href: "/slos",
        icon: Target,
        title: "SLOs / SLAs",
        description: "Service level objectives, error budgets, and burn rate",
      },
      {
        label: "Postmortems",
        href: "/postmortems",
        icon: FileSearch,
        title: "Postmortems",
        description: "AI-generated incident postmortems and preventive recommendations",
      },
    ],
  },
  {
    title: "ADMINISTRATION",
    items: [
      {
        label: "Clusters",
        href: "/clusters",
        icon: Layers,
        title: "Clusters",
        description: "Manage connected Kubernetes clusters",
      },
      {
        label: "Integrations",
        href: "/integrations",
        icon: Plug,
        title: "Integrations",
        description: "Connect external tools and notification channels",
      },
      {
        label: "Users & RBAC",
        href: "/users-rbac",
        icon: Users,
        title: "Users & RBAC",
        description: "Manage users, roles, and permissions",
      },
      {
        label: "Settings",
        href: "/settings",
        icon: SettingsIcon,
        title: "Settings",
        description: "Platform configuration",
      },
    ],
  },
];

/** Routes reachable via drill-down (KPI cards, placeholders) rather than a
 * direct sidebar entry — still need a title/description for the header. */
export const EXTRA_ROUTE_META: Record<string, { title: string; description: string }> = {
  "/nodes": { title: "Nodes", description: "Cluster nodes, resource capacity, and conditions" },
  "/namespaces": { title: "Namespaces", description: "Kubernetes namespaces in this cluster" },
  "/storage": { title: "Storage", description: "Persistent volumes and storage classes" },
};

export function findRouteMeta(pathname: string): { title: string; description: string } {
  for (const section of NAV_SECTIONS) {
    for (const item of section.items) {
      if (item.href === pathname) return { title: item.title, description: item.description };
    }
  }
  if (EXTRA_ROUTE_META[pathname]) return EXTRA_ROUTE_META[pathname];
  if (pathname.startsWith("/incidents/")) {
    return { title: "Incident Detail", description: "Full incident timeline, evidence, and AI analysis" };
  }
  return { title: "KubeAssist", description: "" };
}
