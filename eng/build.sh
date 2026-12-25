#!/usr/bin/env bash
# What the lens and its example need, from fresh checkouts of this repository and, beside it, Tarol-Language.
set -euo pipefail
cd "$(dirname "$0")/.."
lang=../Tarol-Language; [ -d "$lang" ] || { echo "Tarol-Language has to be checked out beside this folder: the lens bundles its sources." >&2; exit 1; }
[ -d "$lang/node_modules" ] || (cd "$lang" && npm ci --silent --ignore-scripts)
npm ci --silent --ignore-scripts --no-audit --no-fund
node eng/pack.mjs
dotnet build -v q --nologo demo/Rentals.Live
(cd demo/rentals-ui && { [ -d node_modules ] || npm ci --silent --ignore-scripts --no-audit --no-fund; } && npx vite build --logLevel warn)
