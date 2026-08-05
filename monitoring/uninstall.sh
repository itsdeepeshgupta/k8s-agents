#!/usr/bin/env bash
# Removes everything applied by install.sh.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MANIFESTS_DIR="${SCRIPT_DIR}/manifests"

kubectl delete -f "${MANIFESTS_DIR}"
