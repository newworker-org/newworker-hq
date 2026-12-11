# The worker loop (services/access/src/cli/work-run.ts), as a container (Cloudflare Containers,
# infra/work/wrangler.jsonc).
#
#   docker build -f infra/work/Dockerfile -t hq-work .        from the repository's root
#
# What is in it: Node, the loop bundled into one file (infra/work/bundle.mjs), config/ and the
# worker cards, the system's CA file (for sslmode=verify-full to the database), and Chromium with
# the playwright-core package that drives it (the reports' PDFs, P.3). Nothing else:
# no pnpm, npm, yarn or corepack, no node_modules but playwright-core, no source. No setting and no secret:
# Cloudflare hands them to the container when it starts. Build arguments are never used.
#
# Who runs what:
#   - node is the container's first process, started with exec (no shell, no pnpm, no tsx), so
#     SIGTERM reaches the loop's own handler: no new task, 30 s for the running ones, then they
#     are given back and the process ends with 0 (src/work/pool.ts);
#   - it runs as the image's user "node", which owns no file of the image.
#
# The bundle stands four folders below /app, so every reader of config/ (four folders above its
# own file) finds /app.
#
# The base is pinned by its digest, which a tag cannot move. To move to a newer Node image,
# pull node:22-slim, read its digest (docker inspect --format '{{index .RepoDigests 0}}'), and
# change both lines below. Cloudflare runs linux/amd64.

FROM node:22-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS build
WORKDIR /build
# The packages first, so a change to our code alone does not fetch them again.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY services/access/package.json services/access/
COPY packages/contracts/package.json packages/contracts/
RUN corepack enable \
 && pnpm install --frozen-lockfile --filter newworker-hq --filter "@hq/access..."
COPY packages/contracts/src packages/contracts/src
COPY services/access/src services/access/src
COPY infra/work/bundle.mjs infra/work/
RUN node infra/work/bundle.mjs /build/out/work-run.mjs \
 && cp -rL services/access/node_modules/playwright-core /build/out/playwright-core

FROM node:22-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb
# The CA file the database address names (sslrootcert=/etc/ssl/certs/ca-certificates.crt).
# Then the package installers go: the loop never installs anything.
# Chromium prints the reports' PDFs (P.3, src/work/print.ts), through the one launcher in src/deck/measure.ts.
RUN apt-get update \
 && apt-get install --yes --no-install-recommends ca-certificates chromium \
 && rm -rf /var/lib/apt/lists/* \
 && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx \
    /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-* \
    /usr/local/bin/docker-entrypoint.sh
COPY --from=build --chmod=a+rX,go-w /build/out/work-run.mjs /app/services/access/dist/cli/work-run.mjs
COPY --from=build --chmod=a+rX,go-w /build/out/playwright-core /app/node_modules/playwright-core
# The system's Chromium, not Playwright's download. Its sandbox needs powers the container's user does not have, so
# it runs without one (measure.ts); it only ever opens a page we wrote, with no script, from text kept escaped.
ENV HQ_CHROMIUM=/usr/bin/chromium
COPY --chmod=a+rX,go-w config /app/config
COPY --chmod=a+rX,go-w workers /app/workers
USER node
WORKDIR /app
# No HTTP port: the loop takes its work from the database, never from a request.
ENTRYPOINT ["node", "/app/services/access/dist/cli/work-run.mjs"]
