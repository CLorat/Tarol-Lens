#!/usr/bin/env bash
# Packs both packages, looks into them, and uses each as an application does. After eng/build.sh.
#   eng/verify-packages.sh            leaves the packages in artifacts/packages
set -euo pipefail
cd "$(dirname "$0")/.."; root=$PWD feed=$PWD/artifacts/packages language=$(cd ../Tarol-Language && pwd)
version=$(node -p "require('./npm/package.json').version")
rm -rf "$feed"; mkdir -p "$feed"
dotnet pack probe/Tarol.Lens -c Release -v q --nologo
(cd npm && npm pack --silent --pack-destination "$feed")
python3 -I eng/inspect-packages.py "$feed" "$version"

work=$(mktemp -d); trap 'rm -rf "$work"; [ -z "${host:-}" ] || kill "$host" 2>/dev/null || true' EXIT
# the command as it is installed, in a folder with nothing else
mkdir "$work/npm"; (cd "$work/npm" && npm init -y > /dev/null && npm install --silent --ignore-scripts --no-audit --no-fund "$feed"/clorat-tarol-lens-*.tgz)
lens=$work/npm/node_modules/.bin/tarol-lens
[ "$("$lens" --version)" = "$version" ] || { echo "the installed command has another version" >&2; exit 1; }

# a host of its own with the NuGet package: its Debug build has the hook, Release doesn't
mkdir "$work/host"; cp demo/Rentals.Live/Program.cs "$work/host/"
sed 's|<ProjectReference|<PackageReference Include="Tarol.Lens" Version="$(TarolVersion)" />\n    <ProjectReference|' demo/Rentals.Live/Rentals.Live.csproj > "$work/host/Rentals.Live.csproj"
cat > "$work/Directory.Build.props" <<X
<Project><PropertyGroup><TargetFramework>net11.0</TargetFramework><Nullable>enable</Nullable><ImplicitUsings>enable</ImplicitUsings><TarolLanguage>$language</TarolLanguage><TarolVersion>$version</TarolVersion></PropertyGroup></Project>
X
cat > "$work/nuget.config" <<X
<configuration><packageSources><clear /><add key="local" value="$feed" /><add key="nuget.org" value="https://api.nuget.org/v3/index.json" /></packageSources>
<packageSourceMapping><packageSource key="local"><package pattern="Tarol.Lens" /></packageSource><packageSource key="nuget.org"><package pattern="*" /></packageSource></packageSourceMapping></configuration>
X
# not from the machine's cache, where an earlier build of the same version may be
packages=$(dotnet nuget locals global-packages --list | sed 's/^[^:]*: //'); rm -rf "${packages%/}/tarol.lens/$version"
dotnet build "$work/host" -v q --nologo; dotnet build "$work/host" -c Release -v q --nologo
grep -q STARTUP_HOOKS "$work/host/bin/Debug/net11.0/Rentals.Live.runtimeconfig.json" || { echo "the Debug build has no hook" >&2; exit 1; }
! grep -q STARTUP_HOOKS "$work/host/bin/Release/net11.0/Rentals.Live.runtimeconfig.json" || { echo "the Release build has the hook" >&2; exit 1; }

# 1. somebody else starts the host (an AppHost, the IDE): the package attaches it
mkdir "$work/other"; echo "{ \"product\": \"$language/examples/rentals\", \"host\": { \"url\": \"http://127.0.0.1:5397\" } }" > "$work/other/tarol-lens.json"
TAROL_LENS_URL=http://127.0.0.1:4897 ASPNETCORE_ENVIRONMENT=Development dotnet run --no-build --project "$work/host" --no-launch-profile --urls http://127.0.0.1:5397 > "$work/host.txt" 2>&1 & host=$!
timeout 60 "$lens" test "$work/other" ReturnPricesTheRide ReturningIssuesTheInvoice --port 4897 | tee "$work/1.txt"; grep -q '^2 passed, 0 failed' "$work/1.txt"
kill "$host"; host=
# 2. the lens starts it, although it has the package too: attached once
mkdir "$work/own"; echo "{ \"product\": \"$language/examples/rentals\", \"host\": { \"url\": \"http://127.0.0.1:5000\", \"run\": \"dotnet run --no-build --project $work/host --no-launch-profile\" } }" > "$work/own/tarol-lens.json"
timeout 60 "$lens" test "$work/own" ReturnPricesTheRide OverdueByItselfAfterADay | tee "$work/2.txt"; grep -q '^2 passed, 0 failed' "$work/2.txt"
echo "verify-packages: OK"
