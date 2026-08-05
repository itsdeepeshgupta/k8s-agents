# Monitoring stack

Prometheus + kube-state-metrics + node-exporter (metrics) and Loki + Fluent Bit
(logs) for the local `kind` cluster. Everything here is a hand-written, plain
Kubernetes YAML manifest — **no Helm install**, per this project's deployment
approach (see the root [CLAUDE.md](../CLAUDE.md)). One file per component,
`kubectl apply`, done.

No Alertmanager, no Grafana, no HA — this is a single-node local dev setup,
not a production stack.

This file is the quick-start. For a detailed walkthrough of every file and
resource in this stack — what each one is for and why it's configured the
way it is — see [ARCHITECTURE.md](ARCHITECTURE.md).

## What's in here

| File | Contents |
|---|---|
| `manifests/namespace.yaml` | the `monitoring` namespace |
| `manifests/prometheus.yaml` | ServiceAccount, RBAC, scrape config, Deployment, Service, PVC |
| `manifests/kube-state-metrics.yaml` | ServiceAccount, RBAC, Deployment, Service |
| `manifests/node-exporter.yaml` | ServiceAccount, DaemonSet (hostNetwork/hostPID), Service |
| `manifests/loki.yaml` | ConfigMap (filesystem storage, no S3), Deployment, Service, PVC |
| `manifests/fluent-bit.yaml` | ServiceAccount, RBAC, ConfigMap, DaemonSet — tails container logs, ships to Loki |
| `install.sh` | applies the namespace first, then everything else |
| `uninstall.sh` | deletes everything else first, then the namespace |

`generate-manifests.sh` and the `*-values.yaml` files are left over from the
original "render via `helm template`" plan and aren't used by the workflow
below — the manifests are maintained by hand instead.

## 1. Create the kind cluster

```bash
kind create cluster --config ../infra/kind-cluster.yaml
```

Single control-plane node, ports 80/443 and the full 30000-30100 NodePort
range mapped to the host. Confirm it's up:

```bash
kubectl config current-context   # kind-k8s-ai-sre
kubectl get nodes                # one node, Ready
```

## 2. Deploy the stack

```bash
./install.sh
```

Watch it come up:

```bash
kubectl get pods -n monitoring -w
```

Ctrl-C once `prometheus`, `loki`, `kube-state-metrics`, `node-exporter`, and
`fluent-bit` all show `Running` / `1/1`.

## 3. Verify it's actually working

Kill any stray port-forwards first, and give each one a moment to open its
tunnel before curling it — curling immediately after backgrounding races the
tunnel setup and produces a misleading empty-response error (see Gotchas).

```bash
pkill -f "kubectl port-forward" 2>/dev/null
sleep 1
```

**Prometheus is scraping targets:**
```bash
kubectl port-forward -n monitoring svc/prometheus 9090:9090 >/dev/null 2>&1 &
sleep 2
curl -s http://localhost:9090/api/v1/targets | python3 -c "import json,sys; d=json.load(sys.stdin); print(f'Active targets: {len(d[\"data\"][\"activeTargets\"])}')"
kill %1
```
Expect 5: prometheus itself, kube-state-metrics, node-exporter, kubelet, cadvisor.

**Loki is healthy:**
```bash
kubectl port-forward -n monitoring svc/loki 3100:3100 >/dev/null 2>&1 &
sleep 2
curl -s http://localhost:3100/ready
kill %1
```
`Ingester not ready: waiting for 15s after being ready` right after startup is
normal — see Gotchas.

**Fluent Bit is shipping logs into Loki:**
```bash
kubectl port-forward -n monitoring svc/loki 3100:3100 >/dev/null 2>&1 &
sleep 2
curl -s -G "http://localhost:3100/loki/api/v1/query" --data-urlencode 'query={job="fluentbit"}' | python3 -m json.tool | head -30
kill %1
```

## 4. Visual verification (browser UI)

The curl checks above are enough to confirm everything works, but sometimes
it's easier to just look at it.

**Prometheus ships its own web UI** — no extra install needed. Leave a
port-forward running (don't kill it this time):

```bash
kubectl port-forward -n monitoring svc/prometheus 9090:9090
```

Open **http://localhost:9090**:
- **Status → Targets** — the same 5 targets from the curl check, each should
  show `UP` in green
- **Graph** tab — run a query like `up`, `node_cpu_seconds_total`, or
  `kube_pod_status_phase` and see it rendered as a table/chart
- **Status → Service Discovery** — useful if an expected target isn't
  showing up under Targets

**Loki has no built-in UI** — it's API-only by design. To browse logs
visually, run Grafana as a throwaway local container (this is *not* part of
the deployed stack, nothing here gets committed, it's purely a local dev
tool):

```bash
# Keep these two running in the background/another terminal
kubectl port-forward -n monitoring svc/prometheus 9090:9090 &
kubectl port-forward -n monitoring svc/loki 3100:3100 &

# Throwaway Grafana container, host networking so it can reach localhost:9090/3100
docker run -d --name grafana-adhoc --network host grafana/grafana
```

Open **http://localhost:3000** (login `admin` / `admin`, skip the password
change prompt for a throwaway instance):
1. **Connections → Data sources → Add data source** → Prometheus → URL
   `http://localhost:9090` → Save & test
2. Same for Loki → URL `http://localhost:3100` → Save & test
3. **Explore** (compass icon, left sidebar) → pick the Loki data source →
   query `{job="fluentbit"}` to see actual log lines in a proper log viewer
   instead of raw JSON

Clean up when done:
```bash
docker rm -f grafana-adhoc
```

## Uninstall

```bash
./uninstall.sh
```

Or nuke the whole cluster instead:
```bash
kind delete cluster --name k8s-ai-sre
```

