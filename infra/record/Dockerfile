# The record service's runner, as a container (Cloudflare Containers, docs/deploy.md).
#
#   docker build -f infra/record/Dockerfile -t hq-record .        from the repository's root
#
# What is in it: Python, the runner's own packages (no test or lint tools), our code, the
# worker cards. Nothing else: no uv, no pip, no compiler, no shell script around the runner.
# No setting and no secret: Cloudflare hands them to the container when it starts
# (infra/record/host.ts). Build arguments are never used for a secret.
#
# Who runs what:
#   - the runner is the container's first process, started with exec (no shell, no uv),
#     so no process above it keeps a copy of its settings (docs/deploy.md, step 9);
#   - it runs as root only so that each file is read by a child under a user of its own
#     (reading/isolate.py). At start it gives up every right but the four it uses
#     (reading/confine.py, RUNNER_CAPABILITIES), and refuses to start when it cannot;
#   - nothing in the image runs as any other user: the reading users own no file and run
#     no other process. The code is readable by every user, so the child can load it.
#
# The base is pinned by its digest, which a tag cannot move. To move to a newer Python
# image, pull python:3.13-slim-trixie, read its digest, and change both lines below.
# Cloudflare runs linux/amd64.

FROM python:3.13-slim-trixie@sha256:7249d5587b78209a006dc4a3b5340678f84ea729239193aa559962cd8c1fce50 AS build
COPY --from=ghcr.io/astral-sh/uv:0.11.32@sha256:df4cae8f3a96d175e2e5f992e597550000edbe78fdc2594d5cd8de1a217f504c /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    UV_PROJECT_ENVIRONMENT=/app/.venv
WORKDIR /build
# The packages first, so a change to our code alone does not fetch them again.
COPY services/record/pyproject.toml services/record/uv.lock ./
RUN uv sync --locked --no-dev --no-install-project
COPY services/record/src ./src
# Our package as a plain install (not a link to /build), then the folder is not needed.
RUN uv sync --locked --no-dev --no-editable

FROM python:3.13-slim-trixie@sha256:7249d5587b78209a006dc4a3b5340678f84ea729239193aa559962cd8c1fce50
# pip is a package installer. The runner never installs anything.
RUN rm -rf /usr/local/bin/pip* /usr/local/lib/python3.13/site-packages/pip \
    /usr/local/lib/python3.13/site-packages/pip-*.dist-info
COPY --from=build --chmod=a+rX,go-w /app/.venv /app/.venv
COPY --chmod=a+rX,go-w workers /app/workers
# For a plain "docker run" only: on Cloudflare the host Worker passes HQ_WORKERS_DIR too.
ENV HQ_WORKERS_DIR=/app/workers
# How the fetcher reads the web: who we say we are, the hosts never fetched, the pace, the caps.
COPY --chmod=a+rX,go-w config/fetch.yaml /app/config/fetch.yaml
ENV HQ_FETCH_CONFIG=/app/config/fetch.yaml
WORKDIR /
# No HTTP port: the runner takes its work from the database, never from a request.
ENTRYPOINT ["/app/.venv/bin/python", "-I", "-m", "record_service.runner"]
