#!/usr/bin/env bash
# Runs every migration in README order on a throwaway local Postgres, then checks what a
# member can do (guards.sql), once fresh and once after re-running them all.
# Needs initdb / pg_ctl / psql on PATH. Never connects to Supabase.
set -euo pipefail
cd "$(dirname "$0")/../.."
command -v initdb >/dev/null || { echo "Postgres isn't installed (needs initdb, pg_ctl, psql)"; exit 1; }
T=$(mktemp -d /tmp/mmsql.XXXXXX)
trap 'pg_ctl -D "$T/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$T"' EXIT
initdb -D "$T/data" -U postgres -A trust >/dev/null
pg_ctl -D "$T/data" -o "-c listen_addresses='' -k $T" -l "$T/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=warning"
sql() { psql -h "$T" -U postgres -d postgres -q -o /dev/null -v ON_ERROR_STOP=1 "$@"; }
run() { for f in "$@"; do sed '/create extension if not exists pg_net/d' "$f" | sql || { echo "FAILED: $f"; exit 1; }; done; }

files=(database.sql)
while read -r f; do files+=("$f"); done < <(sed -nE 's/^\| [0-9]+ \| `(supabase\/[^`]+\.sql)`.*/\1/p' README.md)
run tests/sql/supabase-stubs.sql "${files[@]}"
run tests/sql/guards.sql; echo "PASS  fresh install (${#files[@]} files)"

if sql -f supabase/security-lockdown.sql 2>/dev/null; then echo "FAILED: security-lockdown.sql ran twice"; exit 1; fi
again=(); for f in "${files[@]}"; do [[ $f == supabase/security-lockdown.sql ]] || again+=("$f"); done
run "${again[@]}"
run tests/sql/guards.sql; echo "PASS  after re-running files"
