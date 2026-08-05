#!/usr/bin/env bash
# Applies the generated, committed YAML manifests to the cluster.
# Does NOT run `helm install` — manifests are pre-rendered by generate-manifests.sh.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MANIFESTS_DIR="${SCRIPT_DIR}/manifests"

kubectl apply -f "${MANIFESTS_DIR}"
