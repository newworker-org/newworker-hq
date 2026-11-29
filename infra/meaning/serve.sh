#!/usr/bin/env bash
# pnpm meaning:serve: starts the meaning server on 127.0.0.1:8790 (HQ_MEANING_PORT to change). The packages go
# into infra/meaning/.venv from ready-made wheels only. Run "pnpm meaning:fetch" once first.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ ! -x "$here/.venv/bin/python" ]; then
  uv venv -q "$here/.venv"
  uv pip install -q --python "$here/.venv/bin/python" --only-binary :all: -r "$here/requirements.txt"
fi
exec "$here/.venv/bin/python" -I "$here/server.py"
