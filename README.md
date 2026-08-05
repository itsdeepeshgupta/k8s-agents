# AI-Powered Kubernetes SRE Platform

An autonomous AI SRE platform that continuously monitors Kubernetes clusters, detects failures in real time, performs root cause analysis, explains incidents in both technical and plain English, and recommends safe fixes. This is not a chatbot — it watches the cluster 24/7 and surfaces problems without being asked, then proposes (but never executes) remediation.

## Tech stack

- **Backend**: Python 3.11+, FastAPI, `kubernetes` Python client
- **Frontend**: React, Next.js, Tailwind CSS, WebSocket client
- **Database**: PostgreSQL 16 + pgvector (incidents, events, audit log, RAG embeddings)
- **Cache**: Redis (optional; PG LISTEN/NOTIFY used initially)
- **Metrics**: kube-prometheus-stack (deployed via generated YAML manifests)
- **Logs**: Loki + Fluent Bit (deployed via generated YAML manifests)
- **Tracing**: OpenTelemetry + Jaeger (Phase 2+)
- **LLM**: Anthropic Claude API (Sonnet) via the `anthropic` Python SDK, behind an internal LLM Gateway that scrubs PII/secrets
- **Local dev**: Docker Compose (Postgres), kind (Kubernetes-in-Docker)
- **Deployment**: `helm template` to render manifests, `kubectl apply -f` to deploy — no `helm install`

## Setup

### Prerequisites
- Docker Desktop
- [kind](https://kind.sigs.k8s.io/)
- kubectl
- Python 3.11+
- Node.js 18+

### 1. Create the local Kubernetes cluster
```bash
kind create cluster --config infra/kind-cluster.yaml
```

### 2. Start PostgreSQL
```bash
docker compose -f infra/docker-compose.yml up -d
```

### 3. Install Python dependencies
```bash
python -m venv .venv
.venv\Scripts\activate   # Windows
pip install -r requirements.txt
```

### 4. Install UI dependencies
```bash
cd ui
npm install
```

### 5. Generate and deploy the monitoring stack
```bash
monitoring/generate-manifests.sh
monitoring/install.sh
```

See [CLAUDE.md](CLAUDE.md) for full architectural context and the current project phase.

## License

MIT — see [LICENSE](LICENSE).
