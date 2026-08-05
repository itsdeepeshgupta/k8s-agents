#!/usr/bin/env bash
# Renders each monitoring chart with `helm template` into plain YAML under
# monitoring/manifests/, so every deployed resource is visible and committed
# to git. Never runs `helm install` / `helm upgrade` — see CLAUDE.md.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MANIFESTS_DIR="${SCRIPT_DIR}/manifests"

echo "TODO: helm repo add / helm template for kube-prometheus-stack, loki, fluent-bit"
echo "Output directory: ${MANIFESTS_DIR}"
