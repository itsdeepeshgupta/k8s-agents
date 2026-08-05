#!/usr/bin/env bash
# Removes everything applied by install.sh, in reverse order: every
# component first, then the monitoring Namespace itself last.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MANIFESTS_DIR="${SCRIPT_DIR}/manifests"

for f in "${MANIFESTS_DIR}"/*.yaml; do
  [ "$(basename "${f}")" = "namespace.yaml" ] && continue
  kubectl delete -f "${f}" --ignore-not-found=true
done

kubectl delete -f "${MANIFESTS_DIR}/namespace.yaml" --ignore-not-found=true
