# Incident Detection Agent

Rule-based failure detection — **no LLM**, per the root [CLAUDE.md](../../CLAUDE.md)
("Detection is rule-based, not LLM: Incident Detection Agent uses
deterministic pattern matching for speed. LLM only enters at RCA/explanation
stage"). This is the "Detect" step of the 9-step data flow, sitting directly
after the Watcher's "Collect" step.

Like the Watcher, this is a long-running daemon — it does not exit on its
own.

## What's in here

| File | Purpose |
|---|---|
| `incident_detection.py` | All the logic: the 9 `@detection_rule` functions, the rule registry, the `incidents` table reconciliation (create/dedup/resolve), and the polling loop. |
| `detection_runner.py` | Thin entry point — sets up logging, wires `SIGINT`/`SIGTERM` to a shutdown flag, calls `incident_detection.run_detector()`. This is the file you actually run. |
| `__init__.py` | Empty — makes `agents` an importable package (`services.agents`). |

## ⚠️ This agent does not talk to Kubernetes — it only reads `cluster_events`

This is the single most important thing to understand before running this,
and the exact issue that caused a "nothing is happening" debugging session
while building this: **the Incident Detection Agent has no Kubernetes client
at all.** It polls the `cluster_events` table every 2 seconds and reacts to
whatever's already there. If the [Watcher](../watcher/) isn't *also*
running, `cluster_events` never gets new rows, and this agent will sit
completely silent forever — not broken, just correctly reporting that there
is nothing new to look at.

**Both processes must be running at the same time** for anything to happen:
```bash
pgrep -af "services.watcher.main"          # confirm the watcher is alive
pgrep -af "services.agents.detection_runner"
```

## What it detects

One `@detection_rule` function per row. "Resolves when" describes what makes
the rule return `matched=False` and close any open incident for that
resource — not every rule can auto-resolve (see Gotchas).

| Rule | Fires when | Resolves when |
|---|---|---|
| `CrashLoopBackOff` | a container's `state.waiting.reason == "CrashLoopBackOff"` | that container leaves the waiting state |
| `ImagePullBackOff` | `state.waiting.reason` is `"ImagePullBackOff"` or `"ErrImagePull"` | image pull succeeds |
| `OOMKilled` | `lastState.terminated.reason == "OOMKilled"` or `exitCode == 137` | container's last-known termination no longer shows that |
| `Pending` | pod `status.phase == "Pending"` for **over 60s** (measured from `metadata.creationTimestamp`) | phase leaves `Pending` |
| `NotReady` | node's `Ready` condition `status != "True"` | condition flips back to `"True"` |
| `Evicted` | pod `status.phase == "Failed"` and `status.reason == "Evicted"` | never — see Gotchas |
| `ProbeFailure` | a Kubernetes `Event` with `reason == "Unhealthy"` (identity comes from the event's `involvedObject`, not the Event resource itself) | never — see Gotchas |
| `DeploymentRolloutStuck` | Deployment's `Progressing` condition `status == "False"` | condition flips back to `"True"` |
| `ReplicaMismatch` | `spec.replicas != status.readyReplicas` for **over 60s** (tracked in-memory per resource — Kubernetes has no field for "since when has this been mismatched") | replicas match again |

## Prerequisites

1. The [Watcher](../watcher/) running against the same database (see above —
   this is not optional).
2. Postgres running with the schema applied — see
   [services/api_gateway/db/README.md](../api_gateway/db/README.md).
3. Python deps installed in an activated virtualenv.

## Running it

```bash
DATABASE_URL=postgresql://sre:devpassword@localhost:5432/k8s_sre python -m services.agents.detection_runner
```
`DATABASE_URL` defaults to that same value if omitted.

Backgrounded, so it doesn't lock your terminal (same reasoning as the
Watcher's README):
```bash
pkill -f "services.agents.detection_runner"
DATABASE_URL=postgresql://sre:devpassword@localhost:5432/k8s_sre python -m services.agents.detection_runner > /tmp/detector.log 2>&1 &
tail -f /tmp/detector.log
```

**Stopping it:** `Ctrl+C`, or `pkill -f "services.agents.detection_runner"` if
backgrounded. Unlike the Watcher, this one has no blocking thread I/O to
wait out — it checks the shutdown flag with `asyncio.wait_for`, so it exits
within a couple seconds either way.

## Resetting to a clean state

Useful before re-running any of the scenarios below from scratch:
```bash
pkill -f "services.watcher.main"
pkill -f "services.agents.detection_runner"
kubectl delete pod crash-test bad-image test-nginx oom-test stuck-rollout mismatch-test --ignore-not-found
kubectl delete deployment stuck-rollout mismatch-test --ignore-not-found

docker exec -it $(docker ps -q -f name=postgres) psql -U sre -d k8s_sre -c "TRUNCATE cluster_events, incidents, findings;"
docker exec -it $(docker ps -q -f name=postgres) psql -U sre -d k8s_sre -c \
  "SELECT (SELECT count(*) FROM cluster_events) AS events, (SELECT count(*) FROM incidents) AS incidents;"
```
That last query prints one row containing two zero counts, shown as
`0 | 0` — psql's `(1 row)` footer is just saying "one row came back," not
reporting a count of 1. Easy to misread the first time.

Then restart both processes as shown above before staging a new scenario.

## Verifying each rule

The first four were confirmed working against a real cluster while building
this; the rest are straightforward to stage the same way if you want full
coverage, but weren't run live — their logic is covered by an automated
synthetic test suite (fake events + a fake DB pool, no live cluster needed)
that ran clean before this was called done.

**CrashLoopBackOff:**
```bash
kubectl run crash-test --image=busybox -- /bin/sh -c "exit 1"
```
Wait a few minutes — the container needs at least one restart-backoff cycle
before it actually shows `waiting: CrashLoopBackOff` rather than just
`terminated: Error` (30s often isn't enough; ~90s usually is). Expect it to
flap between `resolved` and `open` a few times as the container cycles
between waiting and terminated — that's the real container state changing,
not a bug (see Gotchas).

**ImagePullBackOff** (also triggers `Pending`, since a pod that can never
pull its image never leaves `Pending` phase either):
```bash
kubectl run bad-image --image=nonexistent-image:v999
```

**ProbeFailure:** nothing to stage — watch long enough and it tends to fire
on its own from real control-plane pods (`kube-apiserver-...`,
`kube-scheduler-...`) having transient probe blips. Confirmed exactly this
way while building this agent.

**OOMKilled:**
```bash
kubectl run oom-test --image=polinux/stress --limits=memory=50Mi --requests=memory=50Mi -- stress --vm 1 --vm-bytes 150M --vm-hang 0
```

**DeploymentRolloutStuck:** the default `progressDeadlineSeconds` is 600
(10 minutes), too slow to wait out for a manual check — give it a short one:
```bash
kubectl apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: stuck-rollout
spec:
  replicas: 1
  progressDeadlineSeconds: 30
  selector:
    matchLabels: {app: stuck-rollout}
  template:
    metadata:
      labels: {app: stuck-rollout}
    spec:
      containers:
        - name: app
          image: nonexistent-image:v1
EOF
```
Wait past the 30s deadline, then check.

**ReplicaMismatch:** request more CPU per replica than the cluster can ever
schedule, so `readyReplicas` stays below `spec.replicas` indefinitely:
```bash
kubectl create deployment mismatch-test --image=nginx --replicas=3
kubectl set resources deployment mismatch-test --requests=cpu=100
```

**NotReady** — ⚠️ more invasive than the others: this takes down the
*entire* single-node cluster, not just one resource, since `kind` here has
only one node. Only do this if you're prepared to wait it out and recover:
```bash
docker pause k8s-ai-sre-control-plane
# wait ~40s+ for the node-monitor-grace-period to elapse, then check incidents
docker unpause k8s-ai-sre-control-plane
```

**Evicted** — the hardest to trigger deliberately in a small local cluster
(it needs real node-level disk/memory pressure to make the kubelet evict
something). Not staged live for that reason; covered by the synthetic test
suite instead.

## Design notes / gotchas

- **Rule contract is tri-state, not boolean.** Each rule returns `None`
  (not applicable, or not enough information yet — e.g. a pod that's only
  been `Pending` for 10 seconds), `matched=True` (create an incident if none
  is open), or `matched=False` (explicitly confirmed clear — resolve any
  open incident). `None` is deliberately a no-op in both directions, so an
  incident is never created too early or resolved based on insufficient
  evidence.
- **`ProbeFailure` and `Evicted` never auto-resolve.** A Kubernetes `Event`
  is an immutable record of something that already happened — there's no
  corresponding "probe passed again" event to key a resolution off. An
  evicted pod's `status.phase` just stays `Failed`/`Evicted` permanently
  once it happens. Both are expected to require a human (or a future agent)
  to resolve them explicitly; this isn't a bug to fix later so much as an
  honest reflection of what those signals actually are.
- **CrashLoopBackOff (and any waiting-state rule) can flap.** A crashing
  container's `state` genuinely alternates between `waiting:
  CrashLoopBackOff` and `terminated: Error` as it cycles through restart
  attempts. Each transition out of the waiting state resolves the current
  incident; the next crash creates a fresh one. You will see multiple
  `resolved`/`open` rows for the same resource+type over time — that's
  correct given the current no-debounce design, not a duplicate-detection
  failure. A later phase could debounce this the same way `Pending` waits
  out a threshold before firing, if the noise becomes a problem.
- **Dedup key** is `(cluster_id, resource_kind, resource_name,
  resource_namespace, incident_type)`, using `IS NOT DISTINCT FROM` for the
  nullable namespace column — plain `=` never matches `NULL = NULL` in SQL,
  which matters for cluster-scoped resources like `Node`.
- **Polling cursor is `(created_at, id)`, not `created_at` alone** — guards
  against silently skipping a row that lands on the exact same microsecond
  timestamp as the previous poll's watermark.
- **On restart, the agent only looks forward from "now."** No history is
  re-scanned. In practice this rarely matters: the Watcher's own reconnect
  behavior re-emits fresh `ADDED` events for everything periodically anyway
  (see its README), so an already-bad resource gets re-evaluated again soon
  regardless.
