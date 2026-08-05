# Project: AI-Powered Kubernetes SRE Platform

## What this is
An autonomous AI SRE platform that continuously monitors Kubernetes clusters, detects failures in real time, performs root cause analysis, explains incidents in both technical and plain English, and recommends safe fixes. This is NOT a chatbot — it watches 24/7 and surfaces problems without being asked.

## Key architectural decisions (already made)
- **Language**: Python (FastAPI) for backend/agents, React + Next.js + Tailwind for frontend
- **Multi-agent, single deployable**: 18 specialized agents as modules inside one FastAPI service (not separate microservices)
- **Detection is rule-based, not LLM**: Incident detection uses deterministic pattern matching for speed. LLM only enters at RCA/explanation stage
- **Read-only mode**: No cluster mutations. Platform proposes fixes with kubectl commands, human executes manually
- **Single-user, no auth**: Personal project. No admin dashboard, no user DB, no login system
- **Event-sourced core**: Every event is immutable in PostgreSQL. Dashboard gets live updates via WebSocket
- **LLM**: Claude API (Sonnet) via Anthropic SDK. All calls go through an internal LLM Gateway that scrubs PII/secrets before sending
- **No Helm for deploying**: Use `helm template` to generate plain YAML manifests, then deploy with `kubectl apply -f`. All generated manifests are committed to the repo under monitoring/manifests/ so everything is visible and editable. The developer is familiar with kubectl and manifest files, not Helm.

## Tech stack
- Local cluster: kind (Kubernetes-in-Docker)
- Backend: Python 3.11+, FastAPI, kubernetes Python client
- Frontend: React, Next.js, Tailwind CSS, WebSocket client
- Database: PostgreSQL (incidents, events, audit) + pgvector extension (RAG embeddings)
- Cache: Redis (optional at start, use PG LISTEN/NOTIFY initially)
- Metrics: kube-prometheus-stack (deployed via generated YAML manifests, not helm install)
- Logs: Loki + Fluent Bit (deployed via generated YAML manifests)
- Tracing: OpenTelemetry + Jaeger (Phase 2+)
- LLM: Anthropic Claude API (Sonnet) via anthropic Python SDK
- Local dev: Docker Compose for Postgres/Redis, kind for K8s
- Deployment method: plain kubectl apply -f on YAML manifests (NOT helm install)

## Important: Deployment approach
NEVER use `helm install` or `helm upgrade`. Always:
1. Use `helm template` to render charts into plain YAML files under monitoring/manifests/
2. Commit those YAML files to git
3. Apply with `kubectl apply -f monitoring/manifests/`
4. Create a monitoring/generate-manifests.sh script that re-generates when values change
5. Create a monitoring/install.sh that does `kubectl apply` on all manifests
6. Create a monitoring/uninstall.sh that does `kubectl delete` on all manifests

This way the developer can read, edit, and understand every resource being deployed.

## The 18 agents (modules inside services/agents/)
| Agent | LLM? | Module file |
|---|---|---|
| Cluster Observer | No | cluster_observer.py |
| Incident Detection | No | incident_detection.py |
| Predictive | Optional | predictive.py |
| Root Cause Analysis | Yes | root_cause_analysis.py |
| Log Analysis | Yes | log_analysis.py |
| Metrics Correlation | Optional | metrics_correlation.py |
| Networking | Optional | networking.py |
| Storage | No | storage.py |
| Scheduler | No | scheduler.py |
| Security | Optional | security.py |
| Change & Config | No | change_config.py |
| Remediation | Yes | remediation.py |
| Executive Summary | Yes | executive_summary.py |
| Learning & Memory | Yes | learning_memory.py |
| Cost Optimizer | Optional | cost_optimizer.py |
| SLO Tracker | No | slo_tracker.py |
| Deploy Analyzer | Yes | deploy_analyzer.py |
| Infra Graph | No | (in services/infra_graph/) |

## Issues to detect (rule-based, no LLM)
CrashLoopBackOff, ImagePullBackOff, OOMKilled (exit 137), Pending/unschedulable, Evicted pods, NotReady nodes, Readiness/liveness probe failures, Deployment rollout failures, Replica mismatch, HPA not scaling, DNS failures, Storage/PVC issues, Resource starvation, RBAC permission errors, Certificate/secret issues, Networking/ingress failures

## 9-step data flow
1. Collect (K8s API watch + Prometheus + Loki + Git)
2. Detect (rule-based, sub-second, no LLM)
3. Predict (metric trends, warn before crash)
4. Investigate (RCA fans out to specialist agents)
5. Explain (dual tech + business view via LLM)
6. Recommend (least-disruptive fix, risk-tagged)
7. Approve (human reviews in dashboard)
8. Execute (human runs kubectl manually)
9. Learn (store in pgvector for RAG)

## K8s RBAC (ServiceAccounts)
- k8s-ops-watcher: get/list/watch on all resource types, cluster-wide, read-only
- k8s-ops-log-agent: get/list on pods/log
- k8s-ops-security: get/list on roles/bindings/secrets(metadata only)
- k8s-ops-remediation: disabled by default, per-namespace opt-in (future)

## Security rules
- Watcher has ZERO write verbs
- LLM Gateway scrubs secrets/tokens/connection strings before sending to Claude API
- K8s Secrets referenced by name only, never by value
- No exec/attach/port-forward permissions for any component
- Immutable append-only event log

## Dashboard pages
- Home: cluster health score, node/pod/namespace health panels, live event stream
- Incident detail: technical view + business view toggle, evidence chain
- Timeline: what happened, when, what changed before, who triggered
- Recommendations: proposed fixes with risk tags and kubectl commands

## Folder structure
```
k8s-ai-sre-platform/
  .github/workflows/ci.yml
  services/
    watcher/                    # K8s informers
    agents/                     # All 18 agent modules
    llm_gateway/                # Claude API, PII scrub
    api_gateway/                # FastAPI, WebSocket
    notifications/              # Slack/Teams
    infra_graph/                # Dependency graph
  ui/                           # Next.js + React + Tailwind
    src/app/
    src/components/
    src/lib/
  schemas/                      # Pydantic event schemas
  policies/                     # RBAC + NetworkPolicy YAML
  infra/
    docker-compose.yml
    kind-cluster.yaml
  monitoring/
    prometheus-values.yaml      # Values for helm template generation
    loki-values.yaml
    fluentbit-values.yaml
    generate-manifests.sh       # Runs helm template to generate YAMLs
    install.sh                  # kubectl apply -f on all manifests
    uninstall.sh                # kubectl delete -f on all manifests
    manifests/                  # Generated plain YAML files (committed to git)
      prometheus-stack.yaml
      loki.yaml
      fluent-bit.yaml
  test/
    chaos/                      # Failure-inducing scripts
    integration/
  docs/
  CLAUDE.md                     # This file
  README.md
  LICENSE
  .gitignore
```

## Current phase: PHASE 0 — Foundations
Goal: working watcher + rule-based detection + PostgreSQL event store + minimal dashboard

### Phase 0 tasks (in order):
1. Create kind cluster config + spin up
2. Generate monitoring stack manifests (helm template) and deploy with kubectl apply
3. Create docker-compose.yml for PostgreSQL + DB schema
4. Build Cluster Watcher (Python kubernetes client, informers for pods/deployments/nodes/events)
5. Build Incident Detection Agent (rule-based: CrashLoopBackOff, OOMKilled, Pending, NotReady, ImagePullBackOff)
6. Build API Gateway (FastAPI: /health, /incidents, /events, /cluster/health + WebSocket)
7. Build minimal dashboard (health scores + live events + incident cards)
8. Write chaos test scripts (deploy crashing pods, OOM pods, bad images)
9. End-to-end test and wrap-up

## What NOT to build yet
- No LLM integration (Phase 1)
- No admin dashboard, no auth, no user management
- No Slack/Teams notifications (Phase 3)
- No direct helm install — always generate manifests first, then kubectl apply
- No cloud deployment (Phase 4)
