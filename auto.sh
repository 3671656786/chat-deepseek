#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
exec node scripts/auto.mjs "${1:-install}"
