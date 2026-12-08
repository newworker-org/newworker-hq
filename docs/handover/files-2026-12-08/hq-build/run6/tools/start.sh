#!/usr/bin/env bash
# start.sh [checkout=/home/user/newworker-hq] [env file=run-env.sh]
# Starts the access service, the record runner and the work loop. Logs in logs/, ids in pids.txt.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CHECKOUT="$(cd "${1:-/home/user/newworker-hq}" && pwd)"
ENVF="${2:-run-env.sh}"
case "$ENVF" in /*) ;; *) ENVF="$HERE/$ENVF" ;; esac
LOGS="$HERE/logs"; PIDS="$HERE/pids.txt"
mkdir -p "$LOGS"
if [ -s "$PIDS" ] && while read -r _ p; do kill -0 "$p" 2>/dev/null && exit 0; done < "$PIDS"; then
  echo "pids.txt lists a running process: run stop.sh first" >&2; exit 1
fi
set -a; . "$ENVF"; set +a
[ -d "$CHECKOUT/apps/hq/dist" ] || (cd "$CHECKOUT" && pnpm --filter @hq/app build)
: > "$PIDS"
(cd "$CHECKOUT/services/access" && exec npx tsx src/server.ts) > "$LOGS/access.log" 2>&1 &
echo "access $!" >> "$PIDS"
(cd "$CHECKOUT" && exec uv run --project services/record python -m record_service.runner) > "$LOGS/record.log" 2>&1 &
echo "record $!" >> "$PIDS"
(cd "$CHECKOUT" && exec pnpm work:run) > "$LOGS/loop.log" 2>&1 &
echo "loop $!" >> "$PIDS"
echo "started on port ${PORT:-?}; ids in $PIDS; logs in $LOGS"
cat "$PIDS"
