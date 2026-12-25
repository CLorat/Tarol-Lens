#!/usr/bin/env bash
# Builds the lens and the example product, and starts it beside its model.  Ctrl C ends all of it.
#   SKIP_BUILD=1 ./run.sh    without building        ConnectionStrings__Rentals="Host=…" ./run.sh    stores in PostgreSQL
set -euo pipefail
cd "$(dirname "$0")"
[ -n "${SKIP_BUILD:-}" ] || eng/build.sh
exec node npm/dist/tarol-lens.js live demo "$@"
