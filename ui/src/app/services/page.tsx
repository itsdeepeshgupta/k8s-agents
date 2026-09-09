"use client";

import { useEffect, useState } from "react";
import { getServices, type ServiceSummary } from "@/lib/api";
import { useCluster } from "@/lib/ClusterContext";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";

function formatPorts(service: ServiceSummary): string {
  if (service.ports.length === 0) return "—";
  return service.ports
    .map((p) => (p.nodePort ? `${p.port}:${p.nodePort}/${p.protocol}` : `${p.port}/${p.protocol}`))
    .join(", ");
}

export default function ServicesPage() {
  const { selectedCluster } = useCluster();
  const [services, setServices] = useState<ServiceSummary[]>([]);

  useEffect(() => {
    getServices(selectedCluster ?? undefined).then(setServices);
  }, [selectedCluster]);

  return (
    <Card padded={false}>
      <table className="w-full text-left text-[13px]">
        <thead>
          <tr className="border-b border-border text-[11px] uppercase tracking-wide text-text-muted">
            <th className="px-5 py-3">Name</th>
            <th className="px-5 py-3">Namespace</th>
            <th className="px-5 py-3">Type</th>
            <th className="px-5 py-3">Cluster IP</th>
            <th className="px-5 py-3">Ports</th>
            <th className="px-5 py-3">Matching Pods</th>
            <th className="px-5 py-3">Age</th>
          </tr>
        </thead>
        <tbody>
          {services.length === 0 && (
            <tr>
              <td colSpan={7} className="px-5 py-8 text-center text-text-secondary">
                No services reporting yet.
              </td>
            </tr>
          )}
          {services.map((service) => (
            <tr key={`${service.namespace}/${service.name}`} className="transition-colors hover:bg-white/5">
              <td className="px-5 py-3 font-medium text-text-primary">{service.name}</td>
              <td className="px-5 py-3 text-text-secondary">{service.namespace}</td>
              <td className="px-5 py-3">
                <Badge tone="neutral">{service.type}</Badge>
              </td>
              <td className="px-5 py-3 text-text-secondary">{service.clusterIP}</td>
              <td className="px-5 py-3 text-text-secondary">{formatPorts(service)}</td>
              <td className="px-5 py-3">
                <span className={service.matchingPods === 0 ? "text-danger" : "text-text-secondary"}>
                  {service.matchingPods}
                </span>
              </td>
              <td className="px-5 py-3 text-text-muted">{service.age}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
