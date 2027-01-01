#!/usr/bin/env bash
# Plays the example's tests on PostgreSQL (needs Docker): three hosts at once, each with a database of its own in one server. Alone and in
# memory a commit can be read at once; here another transaction is always open, and the feed shows a commit a moment late.
set -euo pipefail
cd "$(dirname "$0")/.."; out=$(mktemp -d); server=$(docker run -d --rm -e POSTGRES_PASSWORD=lens -p 127.0.0.1::5432 postgres:17-alpine)
trap 'docker stop -t 1 "$server" > /dev/null; rm -rf "$out"' EXIT
port=$(docker port "$server" 5432/tcp | head -1 | sed 's/.*://')
# over TCP: the image's first start listens on its socket only
for _ in $(seq 60); do docker exec "$server" pg_isready -q -h 127.0.0.1 && break; sleep 0.5; done
dotnet build demo/Rentals.Live -v q --nologo > /dev/null # not three times at once
failed=0 plays=()
for n in 1 2 3; do
    docker exec "$server" createdb -h 127.0.0.1 -U postgres "lens$n"
    ConnectionStrings__Rentals="Host=127.0.0.1;Port=$port;Username=postgres;Password=lens;Database=lens$n" node npm/dist/tarol-lens.js test demo > "$out/$n" 2>&1 & plays+=($!)
done
# formatted texts and their pictures, while another transaction is open nearly all the time: each commit is readable a third of a second late
docker exec "$server" createdb -h 127.0.0.1 -U postgres texts
docker exec "$server" sh -c 'while psql -q -U postgres -d texts -c "begin; select pg_current_xact_id(); select pg_sleep(0.3); commit"; do :; done' > /dev/null 2>&1 &
ConnectionStrings__Rentals="Host=127.0.0.1;Port=$port;Username=postgres;Password=lens;Database=texts" node eng/test.mjs texts.test.ts --test-reporter=spec > "$out/texts" 2>&1 & texts=$!
for n in 1 2 3; do wait "${plays[$((n - 1))]}" || { failed=1; grep -A 12 FAIL "$out/$n" || cat "$out/$n"; }; tail -1 "$out/$n"; done
wait "$texts" || { failed=1; cat "$out/texts"; }; grep -E '^ℹ (pass|fail)' "$out/texts"
# and the picture of a saved text was kept there, by the commit that saved it
[ "$(docker exec "$server" psql -U postgres -d texts -tAc 'select count(*) from tarol.scoped_files where kept_at is not null')" -gt 0 ] || { failed=1; echo "no picture was kept"; }
exit $failed
