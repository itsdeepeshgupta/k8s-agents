"use client";

import { useEffect, useState } from "react";
import { getNamespaces } from "@/lib/api";
import type { MockNamespace } from "@/lib/mock-data";
import { useCluster } from "@/lib/ClusterContext";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";

export default function NamespacesPage() {
  const { selectedCluster } = useCluster();
  const [namespaces, setNamespaces] = useState<MockNamespace[]>([]);

  useEffect(() => {
    getNamespaces(selectedCluster ?? undefined).then(setNamespaces);
  }, [selectedCluster]);

  return (
    <Card padded={false}>
      <table className="w-full text-left text-[13px]">
        <thead>
          <tr className="border-b border-border text-[11px] uppercase tracking-wide text-text-muted">
            <th className="px-5 py-3">Name</th>
            <th className="px-5 py-3">Status</th>
            <th className="px-5 py-3">Pods</th>
            <th className="px-5 py-3">Age</th>
          </tr>
        </thead>
        <tbody>
          {namespaces.length === 0 && (
            <tr>
              <td colSpan={4} className="px-5 py-8 text-center text-text-secondary">
                No namespaces reporting yet.
              </td>
            </tr>
          )}
          {namespaces.map((namespace) => (
            <tr key={namespace.name} className="transition-colors hover:bg-white/5">
              <td className="px-5 py-3 font-medium text-text-primary">{namespace.name}</td>
              <td className="px-5 py-3">
                <Badge tone={namespace.status === "Active" ? "success" : "warning"}>{namespace.status}</Badge>
              </td>
              <td className="px-5 py-3 text-text-secondary">{namespace.pods}</td>
              <td className="px-5 py-3 text-text-muted">{namespace.age}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
