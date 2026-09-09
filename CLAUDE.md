# Project: AI-Powered Kubernetes SRE Platform (KubeAssist)

## What this is
An autonomous AI SRE platform that continuously monitors Kubernetes clusters, detects failures in real time, performs root cause analysis, explains incidents in both technical and plain English, and recommends safe fixes. This is NOT a chatbot — it watches 24/7 and surfaces problems without being asked.

## Current status: PHASE 0 — Task 0.7 (Dashboard)
Tasks 0.1-0.6 are COMPLETE:
- ✅ 0.1 Project skeleton + folder structure + docker-compose + kind config
- ✅ 0.2 Monitoring stack manifests (Prometheus, Loki, Fluent Bit, kube-state-metrics, node-exporter)
- ✅ 0.3 PostgreSQL schema (cluster_events, incidents, findings tables)
- ✅ 0.4 Cluster Watcher (Python kubernetes client, informers for all resource types)
- ✅ 0.5 Incident Detection Agent (rule-based: CrashLoopBackOff, OOMKilled, Pending, NotReady, etc.)
- ✅ 0.6 API Gateway (FastAPI: /health, /incidents, /events, /cluster/health + WebSocket)
- 🔄 0.7 Dashboard (Next.js + React + Tailwind) — CURRENT TASK
- ⬜ 0.8 Chaos test scripts
- ⬜ 0.9 Phase 0 wrap-up

## Key architectural decisions (already made)
- **Language**: Python (FastAPI) for backend/agents, React + Next.js + Tailwind for frontend
- **Multi-agent, single deployable**: 18 specialized agents as modules inside one FastAPI service
- **Detection is rule-based, not LLM**: Incident detection uses deterministic pattern matching. LLM only at RCA/explanation stage
- **Read-only mode**: No cluster mutations. Platform proposes fixes, human executes manually
- **Single-user, no auth**: Personal project. No admin dashboard, no user DB, no login system
- **Event-sourced core**: Every event is immutable in PostgreSQL. Dashboard gets live updates via WebSocket
- **LLM**: Claude API (Sonnet) via Anthropic SDK through internal LLM Gateway with PII scrubbing
- **Deployment**: Plain kubectl apply manifest files, NOT helm install

## Tech stack
- Local cluster: kind (Kubernetes-in-Docker)
- Backend: Python 3.11+, FastAPI, kubernetes Python client
- Frontend: React, Next.js 14 (App Router), TypeScript, Tailwind CSS
- Database: PostgreSQL 16 + pgvector extension
- Metrics: kube-prometheus-stack (plain YAML manifests)
- Logs: Loki + Fluent Bit (plain YAML manifests)
- LLM: Anthropic Claude API (Sonnet) via anthropic Python SDK
- Local dev: Docker Compose for Postgres, kind for K8s

## Dashboard design direction
The dashboard is an AI-first SRE operations platform, NOT a generic Kubernetes dashboard with a chatbot.

Design system:
- Background: #0b0f17, Surface: #0f1523, Card: #121a29, Border: #1f2937
- Primary: #3b82f6, Success: #22c55e, Warning: #f59e0b, Danger: #ef4444, AI/Purple: #a855f7
- Font: Inter, dark theme, enterprise-grade
- See docs/ui-spec.md and docs/reference images for full visual spec

Product principle — the user journey is:
Detect → Understand → Investigate → Correlate → Explain → Recommend → Approve → Remediate → Verify → Learn

Overview page priority (top to bottom):
1. Cluster Health (score + AI assessment)
2. KPI row (Nodes, Pods, Deployments, Namespaces, Alerts — with sparklines)
3. AI Incident Center (critical incidents with business context + AI reasoning)
4. Three-column: AI Investigation Progress | Business Impact (biz/tech toggle) | What Changed?
5. Three-column: Resource Health (CPU/Mem/Net/Storage with real values) | What Changed? | Recent Incidents
6. Platform Timeline (horizontal)
7. Floating AI Assistant (bottom-right popup, context-aware)

Sidebar structure:
- OVERVIEW: Overview
- OPERATIONS: Incidents, Investigations, AI Actions
- OBSERVABILITY: Workloads, Services, Infrastructure, Logs, Metrics, Events
- INTELLIGENCE: Changes, SLOs/SLAs, Postmortems
- ADMINISTRATION: Clusters, Integrations, Users & RBAC, Settings

Consistent mock data (use EVERYWHERE):
- Nodes: 3 (3 healthy)
- Pods: 24 (22 running, 1 pending, 1 failed)
- Deployments: 6 (5 healthy, 1 degraded)
- Namespaces: 4 (4 active, 0 terminating)
- Alerts: 3 (1 critical, 2 warning)
- Incidents: 3 active

Resource values:
- CPU: 42% (1.26 / 3.00 cores, avg 41%)
- Memory: 67% (10.7 / 16 GiB, avg 65%)
- Network: 31% (312 Mbps / 1 Gbps, avg 29%)
- Storage: 54% (276 / 500 GiB, avg 52%)

## The 18 agents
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

## API endpoints (already built)
- GET /health
- GET /api/v1/incidents (params: status, limit, offset)
- GET /api/v1/incidents/{id} (with findings)
- GET /api/v1/events (params: resource_kind, namespace, limit)
- GET /api/v1/cluster/health (health score, node/pod counts, incident counts)
- WebSocket /ws/events (push new incidents and events)

## What NOT to build yet
- No LLM integration (Phase 1)
- No Slack/Teams notifications (Phase 3)
- No cloud deployment (Phase 4)