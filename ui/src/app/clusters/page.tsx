"use client";

import { useEffect, useState } from "react";
import { Check, Layers, Server } from "lucide-react";
import { getClusters, type ClusterSummary } from "@/lib/api";
import { useCluster } from "@/lib/ClusterContext";
import Card, { CardHeader } from "@/components/ui/Card";

function relativeTime(iso: string | null): string {
  if (!iso) return "never";
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.max(0, Math.round(diffMs / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export default function ClustersPage() {
  const { selectedCluster, setSelectedCluster } = useCluster();
  const [clusters, setClusters] = useState<ClusterSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getClusters()
      .then(setClusters)
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-text-primary">Clusters</h1>
        <p className="mt-1 text-sm text-text-secondary">
          Every cluster with a Watcher reporting into this Postgres shows up here — dev, uat, prod,
          whatever you name them.
        </p>
      </div>

      {loading && <p className="text-sm text-text-secondary">Loading…</p>}

      {!loading && clusters.length === 0 && (
        <Card className="flex flex-col items-center justify-center py-16 text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-white/5">
            <Layers className="h-6 w-6 text-text-muted" />
          </div>
          <p className="max-w-sm text-sm text-text-secondary">
            No clusters reporting yet. Start the Watcher against a kubeconfig context and
            it&apos;ll appear here within a few seconds.
          </p>
        </Card>
      )}

      {!loading && clusters.length > 0 && (
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(280px,1fr))]">
          {clusters.map((cluster) => (
            <Card key={cluster.cluster_id} className="max-w-md">
              <CardHeader
                title={
                  <span className="flex items-center gap-2">
                    <Server className="h-4 w-4 text-primary" />
                    {cluster.cluster_id}
                  </span>
                }
                action={
                  cluster.cluster_id === selectedCluster ? (
                    <span className="flex items-center gap-1 text-[12px] font-medium text-primary">
                      <Check className="h-3.5 w-3.5" /> Selected
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSelectedCluster(cluster.cluster_id)}
                      className="text-[12px] font-medium text-primary hover:underline"
                    >
                      Select
                    </button>
                  )
                }
              />
              <dl className="grid grid-cols-2 gap-3 text-[13px]">
                <div>
                  <dt className="text-[11px] uppercase tracking-wide text-text-muted">Events recorded</dt>
                  <dd className="text-text-primary">{cluster.event_count.toLocaleString()}</dd>
                </div>
                <div>
                  <dt className="text-[11px] uppercase tracking-wide text-text-muted">Last seen</dt>
                  <dd className="text-text-primary">{relativeTime(cluster.last_seen)}</dd>
                </div>
              </dl>
            </Card>
          ))}
        </div>
      )}

      <Card>
        <CardHeader title="Add another cluster" />
        <p className="mb-3 text-[13px] text-text-secondary">
          Each cluster is watched by its own Watcher process, pointed at a different kubeconfig
          context via <code className="rounded bg-white/5 px-1 py-0.5">CLUSTER_ID</code> and{" "}
          <code className="rounded bg-white/5 px-1 py-0.5">KUBECONFIG_CONTEXT</code>. All of them
          write into this same Postgres, so the dashboard picks up a new cluster automatically —
          nothing to configure here.
        </p>
        <pre className="overflow-x-auto rounded-lg bg-white/5 p-3 text-[12px] text-text-secondary">
          <code>
            CLUSTER_ID=dev KUBECONFIG_CONTEXT=kind-dev python -m services.watcher.main{"\n"}
            CLUSTER_ID=uat KUBECONFIG_CONTEXT=kind-uat python -m services.watcher.main{"\n"}
            CLUSTER_ID=prod KUBECONFIG_CONTEXT=kind-prod python -m services.watcher.main
          </code>
        </pre>
        <p className="mt-3 text-[12px] text-text-muted">
          Prometheus is per-cluster too — set{" "}
          <code className="rounded bg-white/5 px-1 py-0.5">PROMETHEUS_URL_DEV</code>,{" "}
          <code className="rounded bg-white/5 px-1 py-0.5">PROMETHEUS_URL_UAT</code>, etc. on the
          API Gateway if each cluster&apos;s Prometheus is reachable at a different address.
        </p>
      </Card>
    </div>
  );
}
