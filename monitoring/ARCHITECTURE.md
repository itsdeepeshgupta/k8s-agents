# Monitoring stack — detailed explanation

[README.md](README.md) is the quick-start: create the cluster, run
`install.sh`, verify it works. This file is the deep dive — for every file in
`monitoring/`, what it is, what each resource inside it does, and why it's
configured the way it is.

If you just want to run the thing, use the README. Come here when you want to
understand *why* a file looks the way it does, or you're about to change one
and want to know what you might break.

---

## The big picture

This stack collects two kinds of cluster telemetry and stores them locally:

- **Metrics** (numbers over time — CPU, memory, pod status, restart counts)
  are scraped by **Prometheus** from three sources: **kube-state-metrics**
  (the state of Kubernetes *objects* — deployments, pods, nodes, as reported
  by the API server), **node-exporter** (the state of the *hosts* — CPU,
  disk, memory, network, read straight from `/proc` and `/sys`), and the
  **kubelet**/**cadvisor** endpoints (per-container resource usage).
- **Logs** (raw text lines from every container) are tailed by **Fluent
  Bit** off the node's filesystem, enriched with Kubernetes metadata (which
  pod/namespace/container a line came from), and shipped to **Loki**, which
  indexes and stores them.

This is exactly the "Collect" step of the 9-step data flow described in the
root [CLAUDE.md](../CLAUDE.md) — later phases build a Watcher and an
Incident Detection Agent that read from Prometheus and Loki instead of
talking to the Kubernetes API directly for everything.

Everything runs as a single replica with no high availability, because this
is a local `kind` cluster for development, not a production deployment.

---

## `manifests/namespace.yaml`

```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: monitoring
```

Just the namespace every other resource in this stack lives in. It's applied
first by `install.sh` because every other manifest is namespaced —
`kubectl apply` would fail on all of them if `monitoring` didn't exist yet.

---

## `manifests/prometheus.yaml`

**ServiceAccount / ClusterRole / ClusterRoleBinding** — Prometheus needs to
talk to the Kubernetes API to do service discovery (find node objects so it
knows what to scrape) and to proxy through the API server to reach the
kubelet's `/metrics` and `/metrics/cadvisor` endpoints on each node. The
ClusterRole grants read-only (`get`/`list`/`watch`) access to `nodes`,
`nodes/proxy`, `nodes/metrics`, `services`, `endpoints`, `pods`, and
`ingresses`, plus a `nonResourceURLs: ["/metrics"]` rule (Prometheus itself
exposes metrics at a non-resource URL, and needs permission to fetch other
non-resource metrics endpoints the same way). Cluster-scoped because nodes
aren't namespaced.

**ConfigMap `prometheus-config`** — holds `prometheus.yml`, mounted into the
container at `/etc/prometheus/prometheus.yml`. Five scrape jobs:

| Job | How it finds targets | What it collects |
|---|---|---|
| `prometheus` | static target `localhost:9090` | Prometheus's own metrics |
| `kube-state-metrics` | static target, cluster DNS name | K8s object state (pod phases, deployment replica counts, etc.) |
| `node-exporter` | `kubernetes_sd_configs` role `pod`, filtered by label/port | host-level metrics (CPU, memory, disk, network) |
| `kubernetes-kubelet` | `kubernetes_sd_configs` role `node`, proxied through the API server | per-node kubelet summary metrics |
| `kubernetes-cadvisor` | same as kubelet, different metrics path | per-container resource usage |

The kubelet and cadvisor jobs use `bearer_token_file`/`ca_file` pointing at
the ServiceAccount's mounted credentials (auto-injected into every pod at
`/var/run/secrets/kubernetes.io/serviceaccount/`) to authenticate through the
API server proxy — this is the standard way to reach kubelet metrics without
needing direct network access to each node's kubelet port.

The `node-exporter` job deliberately uses pod-based service discovery
instead of the node-exporter *Service*, because node-exporter pods use
`hostNetwork`, and pod-role service discovery gives Prometheus the actual
node IP directly rather than going through a Service abstraction that adds
little value for `hostNetwork` pods.

**Deployment** — one replica, `strategy: Recreate` (not the default
`RollingUpdate`) because the PVC below is `ReadWriteOnce`: a second pod
can't mount it until the first one is fully terminated, so a rolling update
would just hang trying to start the new pod. Runs as UID `65534` (`nobody`,
the image's own default) with `fsGroup: 65534` so the mounted PVC is
group-writable by that user. Resource limits are 250m CPU / 512Mi memory per
the Phase 0 spec; `--storage.tsdb.retention.time=3d` keeps local disk usage
bounded since this is dev, not a system you want holding months of data.

**Service** — ClusterIP on port 9090, DNS name
`prometheus.monitoring.svc.cluster.local`, what the `kube-state-metrics`
scrape job and any future in-cluster consumer (like the Watcher, later)
would use.

**PersistentVolumeClaim** — 10Gi, `ReadWriteOnce`, backed by kind's default
`local-path-provisioner` StorageClass. This is where the actual TSDB
(time-series database) blocks live, so metrics survive a pod restart.

---

## `manifests/kube-state-metrics.yaml`

kube-state-metrics (KSM) is a separate tool from Prometheus itself: it
watches the Kubernetes API and turns object *state* into Prometheus metrics
— things like `kube_pod_status_phase`, `kube_deployment_status_replicas`,
`kube_node_status_condition`. Prometheus can't derive these on its own; KSM
is the translation layer.

**ServiceAccount / ClusterRole / ClusterRoleBinding** — broad read-only
access across most core and common API groups (`configmaps`, `pods`,
`nodes`, `services`, `deployments`, `statefulsets`, `jobs`,
`horizontalpodautoscalers`, `networkpolicies`, `leases`, etc.) because KSM's
entire job is exposing the state of *all* of these object types as metrics.
This is the same set of permissions the upstream kube-state-metrics project
ships by default.

**Deployment** — one replica, exposes two ports: `8080` (the actual metrics
endpoint Prometheus scrapes) and `8081` (a separate "telemetry" endpoint for
KSM's own internal self-monitoring metrics, e.g. how long API calls take).

**Service** — ClusterIP exposing both ports, so Prometheus's
`kube-state-metrics` scrape job can reach `kube-state-metrics.monitoring.svc.cluster.local:8080`.

---

## `manifests/node-exporter.yaml`

node-exporter reads host-level metrics directly from the node's `/proc` and
`/sys` filesystems — things no Kubernetes API can tell you, like actual CPU
time spent per core or disk I/O.

**ServiceAccount** — present but doesn't need any RBAC rules bound to it;
node-exporter never talks to the Kubernetes API, it only reads the local
filesystem. The ServiceAccount exists mainly for consistency/auditability.

**DaemonSet** — one pod per node, by definition (metrics are per-host).
Runs with `hostNetwork: true` and `hostPID: true` so it can see the host's
real network interfaces and process table rather than a sandboxed
container's own. Three read-only `hostPath` volume mounts: `/proc`, `/sys`,
and `/` (mounted at `/host/root`) — this is how it reads real host metrics
from inside a container. The `--collector.filesystem.mount-points-exclude`
flag keeps it from trying to report on virtual/container-internal
filesystems that would just add noise.

**`tolerations: [{operator: Exists}]`** is the important, easy-to-miss
detail: this kind cluster (see [infra/kind-cluster.yaml](../infra/kind-cluster.yaml))
has exactly one node, and it's a control-plane node, which by default carries
a `NoSchedule` taint so regular workloads don't land on it. A DaemonSet that
needs to run *everywhere* — which node-exporter does, since there's nowhere
else — has to explicitly tolerate that taint, or it sits in `Pending`
forever with "0/1 nodes are available" in its events. Fluent Bit's DaemonSet
has the identical toleration for the identical reason.

**Service** — headless (`clusterIP: None`), because node-exporter pods use
`hostNetwork` and there's no meaningful load-balancing VIP to give them; a
plain ClusterIP Service would work too, but headless is the more idiomatic
choice for per-node exporters where you conceptually want to reach each pod
individually rather than a random one behind a VIP. Prometheus doesn't
actually use this Service to scrape (see the pod-based service discovery
note above) — it's here mainly for any other in-cluster consumer that might
want to reach a specific node's metrics directly.

---

## `manifests/loki.yaml`

**ConfigMap `loki-config`** — `loki.yaml`, Loki's own config file, mounted
at `/etc/loki/loki.yaml`. Key sections:

- `auth_enabled: false` — no multi-tenancy; every request is treated as
  tenant `fake`. Fine for a single-user local dev setup.
- `common.instance_addr: 127.0.0.1` — hardcoded rather than
  auto-detected. Loki's ring lifecycler tries to pick a network interface at
  startup to advertise itself to the (in this case, single-instance,
  in-memory) ring; auto-detection can fail/panic in some container network
  setups, and since there's only one Loki instance talking to itself, the
  loopback address is perfectly correct here.
- `common.storage.filesystem` — chunks and rules stored on local disk (the
  PVC below) rather than S3/GCS/Azure Blob, per the "no S3" requirement for
  local dev.
- `common.ring.kvstore.store: inmemory` — the ring (used to coordinate
  multiple Loki instances) is kept in the process's own memory rather than
  an external store like Consul/etcd, because `replication_factor: 1` means
  there's nothing to coordinate — just one instance.
- `schema_config` — `store: tsdb`, `schema: v13` is the current recommended
  index format for new Loki installs; `object_store: filesystem` ties it to
  the storage config above.
- `limits_config.retention_period: 72h` — logs older than 3 days are
  eligible for deletion, keeping local disk usage bounded.
- `compactor` — `retention_enabled: true` turns on the above retention
  policy, and `delete_request_store: filesystem` is **required** by Loki
  whenever retention is enabled (it needs somewhere to persist the
  tombstone/delete-request records the compactor acts on); Loki refuses to
  start without it once retention is turned on.

**Deployment** — one replica, `strategy: Recreate` for the same
`ReadWriteOnce`-PVC reason as Prometheus. Runs as UID `10001` (the image's
own non-root default), `fsGroup: 10001` so the PVC is writable by that user.
Exposes both `3100` (HTTP — the query/push API) and `9096` (gRPC).

**Service** — ClusterIP on `3100`/`9096`; this is what Fluent Bit's `loki`
output plugin points at (`loki.monitoring.svc:3100`).

**PersistentVolumeClaim** — 5Gi, `ReadWriteOnce`; where chunks, the index,
and the write-ahead log actually live on disk.

---

## `manifests/fluent-bit.yaml`

**ServiceAccount / ClusterRole / ClusterRoleBinding** — Fluent Bit's
`kubernetes` filter (below) needs to look up pod and namespace metadata from
the API server to attach labels like pod name and namespace to each log
line, so it gets read-only `get`/`list`/`watch` on `namespaces` and `pods` —
nothing more.

**ConfigMap `fluent-bit-config`** — two files:

- `parsers.conf` defines a custom `cri` parser: a regex that splits each
  line into a timestamp, stream (`stdout`/`stderr`), a log tag, and the
  actual log message. This matters because **kind nodes run containerd**,
  not the old Docker/dockershim runtime — under containerd,
  `/var/log/containers/*.log` content is in **CRI log format**, not the
  Docker JSON format. Fluent Bit's built-in `docker` parser would silently
  fail to parse every single line under containerd, so this config
  explicitly uses `cri` instead.
- `fluent-bit.conf` has three stanzas:
  - `[INPUT]` — `tail` reads `/var/log/containers/*.log` (these are symlinks
    the kubelet maintains, pointing at the real per-container log files
    under `/var/log/pods/`), parsed with the `cri` parser above.
  - `[FILTER]` — the `kubernetes` filter enriches each line with pod
    metadata (namespace, pod name, container name, labels) by querying the
    API server, using the same auto-mounted ServiceAccount token every pod
    gets. `Merge_Log: On` unpacks the container's own log message as
    structured fields where possible.
  - `[OUTPUT]` — the `loki` output plugin ships everything to
    `loki.monitoring.svc:3100`, attaching `job=fluentbit` plus namespace/pod/
    container as Loki labels via `Label_keys`, using Loki's record-accessor
    syntax (`$kubernetes['namespace_name']`, etc.) to pull those values out
    of the metadata the `kubernetes` filter just attached.

**DaemonSet** — one pod per node (logs are per-host, same reasoning as
node-exporter), with the same `tolerations: [{operator: Exists}]` needed to
schedule onto this single control-plane-only cluster. Volume mounts:
`/var/log` (read-only — where the container log symlinks and actual pod log
files live) and `/var/lib/docker/containers` (read-only, `DirectoryOrCreate`
— included per the original spec, but on a containerd-based kind node this
path is typically empty/absent, since that's Docker's log layout, not
containerd's; `DirectoryOrCreate` just keeps the mount from failing rather
than assuming that layout exists).

---

## `install.sh` / `uninstall.sh`

`install.sh` applies `namespace.yaml` on its own first, then the whole
`manifests/` directory (which harmlessly re-applies the namespace a second
time — `kubectl apply` is idempotent). The explicit first step exists
because every other file is namespaced; applying them before the namespace
exists would fail outright.

`uninstall.sh` does the reverse: every file *except* `namespace.yaml` first,
then the namespace last. Deleting the namespace first would work too
(Kubernetes cascades and deletes everything inside it), but doing components
first is faster to reason about and matches the mirror image of install
order.

---

## Why some of this looks more "hand-built" than a typical Helm chart

None of this was generated by `helm template` — every file was written by
hand, on purpose, per the root [CLAUDE.md](../CLAUDE.md)'s deployment
approach: the developer should be able to open any manifest here and
understand every resource in it, rather than tracing through templated
Helm values files to figure out what actually gets deployed. That's also why
each component is a single file with every resource it needs, instead of the
more typical one-resource-per-file layout Helm charts use.

See [README.md](README.md)'s **Gotchas** section for the specific mistakes
this hand-written approach ran into along the way (a stale Helm release
colliding with these manifests, Loki's `instance_addr` and
`delete_request_store` requirements, the `cri`-vs-`docker` parser trap) —
useful context if you're debugging something that looks similar.
