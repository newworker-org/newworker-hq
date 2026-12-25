# The test copy in one container (docs/test-copy.md): the HQ's page with its API, the worker loop with its browser, and
# the program that works on the runs of customers' teams.
#
#   docker build -f infra/test/Dockerfile -t hq-test .        from the repository's root
#
# Like infra/work/Dockerfile, which says why each thing is as it is: Node, four bundled files, config/ and the worker cards,
# the built page, and Chromium with playwright-core. No source, no package manager, no setting and no secret.
#
# All bundles stand four folders below /app, so every reader of config/ finds /app.

FROM node:22-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS build
WORKDIR /build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY services/access/package.json services/access/
COPY packages/contracts/package.json packages/contracts/
COPY apps/hq/package.json apps/hq/
RUN corepack enable \
 && pnpm install --frozen-lockfile --filter newworker-hq --filter "@hq/access..." --filter "@hq/app..."
COPY packages/contracts packages/contracts
COPY services/access/src services/access/src
COPY config config
COPY apps/hq apps/hq
COPY infra/work/bundle.mjs infra/work/
RUN node infra/work/bundle.mjs /build/out/work-run.mjs \
 && node infra/work/bundle.mjs /build/out/server.mjs services/access/src/server.ts \
 && node infra/work/bundle.mjs /build/out/case-runner.mjs services/access/src/cli/case-runner.ts \
 && node infra/work/bundle.mjs /build/out/pdf-inside.mjs services/access/src/pages/pdf-inside.mjs \
 && pnpm --filter @hq/app build \
 && cp -rL services/access/node_modules/playwright-core /build/out/playwright-core

FROM node:22-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb
RUN apt-get update \
 && apt-get install --yes --no-install-recommends ca-certificates chromium \
 && rm -rf /var/lib/apt/lists/* \
 && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx \
    /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-* \
    /usr/local/bin/docker-entrypoint.sh
COPY --from=build --chmod=a+rX,go-w /build/out/work-run.mjs /build/out/server.mjs /build/out/case-runner.mjs /build/out/pdf-inside.mjs /app/services/access/dist/cli/
COPY --from=build --chmod=a+rX,go-w /build/out/playwright-core /app/node_modules/playwright-core
COPY --from=build --chmod=a+rX,go-w /build/apps/hq/dist /app/apps/hq/dist
COPY --chmod=a+rX,go-w infra/test/start.mjs /app/start.mjs
COPY --chmod=a+rX,go-w config /app/config
COPY --chmod=a+rX,go-w workers /app/workers
# HQ_BUSY_PORT: only the Worker in front reaches it (infra/test/keep.ts). STORAGE_DIR: gone at each sleep, so nothing that
# must last is kept there.
ENV HQ_CHROMIUM=/usr/bin/chromium PORT=8787 HQ_BUSY_PORT=8788 STORAGE_DIR=/tmp/storage
USER node
WORKDIR /app
EXPOSE 8787 8788
ENTRYPOINT ["node", "/app/start.mjs", "/app/services/access/dist/cli/server.mjs", "/app/services/access/dist/cli/work-run.mjs", "/app/services/access/dist/cli/case-runner.mjs"]
