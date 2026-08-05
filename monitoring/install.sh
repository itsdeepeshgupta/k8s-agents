#!/usr/bin/env bash
# Applies the committed YAML manifests to the cluster. Does NOT run
# `helm install` — see CLAUDE.md's deployment approach.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MANIFESTS_DIR="${SCRIPT_DIR}/manifests"

# The monitoring Namespace must exist before any namespaced resource in the
# rest of the directory can be applied.
kubectl apply -f "${MANIFESTS_DIR}/namespace.yaml"
kubectl apply -f "${MANIFESTS_DIR}"
