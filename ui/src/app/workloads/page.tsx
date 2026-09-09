"use client";

import { useEffect, useState } from "react";
import { getDaemonSets, getDeployments } from "@/lib/api";
import type { MockDeployment } from "@/lib/mock-data";
import { useCluster } from "@/lib/ClusterContext";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import Tabs from "@/components/ui/Tabs";

type WorkloadTab = "deployments" | "statefulsets" | "daemonsets" | "jobs" | "cronjobs";

export default function WorkloadsPage() {
  const { selectedCluster } = useCluster();
  const [deployments, setDeployments] = useState<MockDeployment[]>([]);
  const [daemonSets, setDaemonSets] = useState<Awaited<ReturnType<typeof getDaemonSets>>>([]);
  const [tab, setTab] = useState<WorkloadTab>("deployments");

  useEffect(() => {
    getDeployments(selectedCluster ?? undefined).then(setDeployments);
    getDaemonSets(selectedCluster ?? undefined).then(setDaemonSets);
  }, [selectedCluster]);

  return (
    <div className="space-y-4">
      <Tabs
        active={tab}
        onChange={(key) => setTab(key as WorkloadTab)}
        options={[
          { key: "deployments", label: "Deployments", count: deployments.length },
          { key: "statefulsets", label: "StatefulSets", count: 0 },
          { key: "daemonsets", label: "DaemonSets", count: daemonSets.length },
          { key: "jobs", label: "Jobs", count: 0 },
          { key: "cronjobs", label: "CronJobs", count: 0 },
        ]}
      />

      <Card padded={false}>
        {tab === "deployments" && (
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-border text-[11px] uppercase tracking-wide text-text-muted">
                <th className="px-5 py-3">Name</th>
                <th className="px-5 py-3">Namespace</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Replicas</th>
                <th className="px-5 py-3">Age</th>
              </tr>
            </thead>
            <tbody>
              {deployments.map((deployment) => (
                <tr key={deployment.name} className="transition-colors hover:bg-white/5">
                  <td className="px-5 py-3 font-medium text-text-primary">{deployment.name}</td>
                  <td className="px-5 py-3 text-text-secondary">{deployment.namespace}</td>
                  <td className="px-5 py-3">
                    <Badge tone={deployment.status === "Healthy" ? "success" : "warning"}>{deployment.status}</Badge>
                  </td>
                  <td className="px-5 py-3 text-text-secondary">{deployment.replicas}</td>
                  <td className="px-5 py-3 text-text-muted">{deployment.age}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === "daemonsets" && (
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-border text-[11px] uppercase tracking-wide text-text-muted">
                <th className="px-5 py-3">Name</th>
                <th className="px-5 py-3">Namespace</th>
                <th className="px-5 py-3">Ready</th>
                <th className="px-5 py-3">Age</th>
              </tr>
            </thead>
            <tbody>
              {daemonSets.map((ds) => (
                <tr key={ds.name} className="transition-colors hover:bg-white/5">
                  <td className="px-5 py-3 font-medium text-text-primary">{ds.name}</td>
                  <td className="px-5 py-3 text-text-secondary">{ds.namespace}</td>
                  <td className="px-5 py-3 text-text-secondary">
                    {ds.ready}/{ds.desired}
                  </td>
                  <td className="px-5 py-3 text-text-muted">{ds.age}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {(tab === "statefulsets" || tab === "jobs" || tab === "cronjobs") && (
          <p className="p-8 text-center text-sm text-text-secondary">
            The Watcher doesn&apos;t track {tab.replace("sets", " sets")} yet — this isn&apos;t
            saying your cluster has none.
          </p>
        )}

        {tab === "deployments" && deployments.length === 0 && (
          <p className="p-8 text-center text-sm text-text-secondary">No deployments found.</p>
        )}
        {tab === "daemonsets" && daemonSets.length === 0 && (
          <p className="p-8 text-center text-sm text-text-secondary">No DaemonSets found.</p>
        )}
      </Card>
    </div>
  );
}
