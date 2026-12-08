#!/usr/bin/env bash
# stop.sh: stops the processes listed in pids.txt (and their children). SIGINT first, as the runner
# gives its task back on it, then SIGTERM, and only for a process that is still there after 15 s, SIGKILL.
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PIDS="$HERE/pids.txt"
[ -s "$PIDS" ] || { echo "no pids.txt"; exit 0; }
tree() { local p; for p in $(pgrep -P "$1" 2>/dev/null); do tree "$p"; done; echo "$1"; }
while read -r name pid; do
  all="$(tree "$pid")"
  for p in $all; do kill -INT "$p" 2>/dev/null; done
  echo "$name $pid: SIGINT"
done < "$PIDS"
for i in $(seq 1 15); do
  alive=0
  while read -r _ pid; do kill -0 "$pid" 2>/dev/null && alive=1; done < "$PIDS"
  [ $alive = 0 ] && break; sleep 1
done
while read -r name pid; do
  if kill -0 "$pid" 2>/dev/null; then
    for p in $(tree "$pid"); do kill -TERM "$p" 2>/dev/null; done; sleep 2
    for p in $(tree "$pid"); do kill -KILL "$p" 2>/dev/null; done
    echo "$name $pid: needed SIGTERM"
  else echo "$name $pid: stopped"; fi
done < "$PIDS"
: > "$PIDS"
