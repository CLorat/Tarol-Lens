#!/usr/bin/env bash
# The whole stage: the rentals host with the probe, its UI, the lens.  Ctrl C ends all of it.
set -euo pipefail
cd "$(dirname "$0")"; here=$PWD
trap 'kill $(jobs -p) 2>/dev/null || true' EXIT
[ -n "${SKIP_BUILD:-}" ] || { dotnet build -v q demo/Rentals.Live; dotnet build -v q probe/Tarol.Lens.Probe; (cd demo/rentals-ui && npm ci --silent && npx vite build); [ -d ../Tarol-Language/node_modules ] || (cd ../Tarol-Language && npm ci --silent); (cd app && npm ci --silent && npm run -s data rentals && npx vite build); }
LENS_URL=http://127.0.0.1:4800 DOTNET_STARTUP_HOOKS=$here/probe/Tarol.Lens.Probe/bin/Debug/net11.0/Tarol.Lens.Probe.dll ASPNETCORE_ENVIRONMENT=Development \
  dotnet demo/Rentals.Live/bin/Debug/net11.0/Rentals.Live.dll --urls http://127.0.0.1:5090 --Logging:LogLevel:Default=Warning &
(cd demo/rentals-ui && exec node_modules/.bin/vite preview --host 127.0.0.1) >/dev/null &
node server/lens.mjs &
wait
