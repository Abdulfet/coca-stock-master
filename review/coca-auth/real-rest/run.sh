#!/usr/bin/env bash
# Disposable, separately named local Supabase stack. No remote project, secrets or data.
set -euo pipefail
umask 077
base="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# Require explicitly supplied LOCAL review SQL; never fetch hosted schema.
test "$#" = 1 || { echo "Usage: bash run.sh /absolute/path/to/synthetic-workspace-reference.sql" >&2; exit 2; }
migration="$(realpath -- "$1")"
test -f "$migration" && test -s "$migration"
case "$migration" in *.sql) ;; *) echo "Expected a local review SQL file" >&2; exit 2;; esac
work="$(mktemp -d "${RUNNER_TEMP:-/tmp}/coca-auth-ci-XXXXXX")"
cleanup() {
  local result=$?
  (cd "$work" && supabase stop --no-backup >/dev/null 2>&1) || true
  rm -rf -- "$work"
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
unset SUPABASE_ACCESS_TOKEN SUPABASE_DB_PASSWORD SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY SUPABASE_SECRET_KEY SUPABASE_ANON_KEY SUPABASE_PUBLISHABLE_KEY SUPABASE_PROJECT_ID
export SUPABASE_TELEMETRY_DISABLED=true
cd "$work"
supabase init >/dev/null
supabase start -x studio,imgproxy,edge-runtime,logflare,vector >"$work/start.log" 2>&1 || {
  echo "::error::Disposable local Supabase startup failed; no hosted systems accessed."
  tail -20 "$work/start.log" | sed -E 's/(eyJ[A-Za-z0-9_.-]+|sb_secret_[A-Za-z0-9_-]+|sb_publishable_[A-Za-z0-9_-]+)/[local-key-redacted]/g'
  exit 1
}
supabase status -o env >"$work/status.env"
db_container="supabase_db_$(basename "$work")"
docker inspect -f '{{.State.Running}}' "$db_container" | grep -qx true
node "$base/real-rest-test.cjs" "$work/status.env" "$db_container" "$base/fixture.sql" "$migration"
