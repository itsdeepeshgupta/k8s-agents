"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { getClusters, type ClusterSummary } from "./api";

interface ClusterContextValue {
  clusters: ClusterSummary[];
  selectedCluster: string | null;
  setSelectedCluster: (id: string) => void;
  loading: boolean;
}

const ClusterContext = createContext<ClusterContextValue | null>(null);

const STORAGE_KEY = "kubeassist.selectedCluster";

/**
 * Real multi-cluster support: GET /api/v1/clusters reports whichever
 * cluster_ids actually have data in Postgres (each tagged by a Watcher
 * instance started against a different kubeconfig context — see
 * services/watcher/README.md). This provider fetches that real list once,
 * lets the user pick one (persisted in localStorage), and every data-fetch
 * across the app reads the selection from here rather than assuming a
 * single hardcoded cluster.
 */
export function ClusterProvider({ children }: { children: ReactNode }) {
  const [clusters, setClusters] = useState<ClusterSummary[]>([]);
  const [selectedCluster, setSelectedClusterState] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    getClusters().then((list) => {
      if (cancelled) return;
      setClusters(list);
      const stored = window.localStorage.getItem(STORAGE_KEY);
      const initial =
        stored && list.some((c) => c.cluster_id === stored) ? stored : (list[0]?.cluster_id ?? null);
      setSelectedClusterState(initial);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function setSelectedCluster(id: string) {
    setSelectedClusterState(id);
    window.localStorage.setItem(STORAGE_KEY, id);
  }

  return (
    <ClusterContext.Provider value={{ clusters, selectedCluster, setSelectedCluster, loading }}>
      {children}
    </ClusterContext.Provider>
  );
}

export function useCluster(): ClusterContextValue {
  const ctx = useContext(ClusterContext);
  if (!ctx) throw new Error("useCluster must be used within a ClusterProvider");
  return ctx;
}
