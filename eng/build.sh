#!/usr/bin/env bash
# What the lens and its example need, from a fresh checkout. Tarol-Language is used from beside this folder, and cloned there when it is missing.
set -euo pipefail
cd "$(dirname "$0")/.."
lang=../Tarol-Language version=$(sed -n 's|.*<TarolVersion>\(.*\)</TarolVersion>.*|\1|p' Directory.Build.props)
# the lens bundles the language's sources, of the release it is built with
[ -d "$lang" ] || git clone -q --depth 1 -c advice.detachedHead=false --branch "v$version" https://github.com/CLorat/Tarol-Language "$lang"
[ -d "$lang/node_modules" ] || (cd "$lang" && npm ci --silent --ignore-scripts --no-audit --no-fund)
[ -d "$lang/packages/language/src/language/generated" ] || (cd "$lang" && npm run --silent langium:generate)
[ -d node_modules ] || npm ci --silent --ignore-scripts --no-audit --no-fund
node eng/pack.mjs
# the example's own nuget.config asks GitHub Packages for Tarol, which needs a token: everything comes from nuget.org here
dotnet build -v q --nologo demo/Rentals.Live -p:RestoreConfigFile="$PWD/nuget.config"
(cd demo/rentals-ui && { [ -d node_modules ] || npm ci --silent --ignore-scripts --no-audit --no-fund; } && npx vite build --logLevel warn)
