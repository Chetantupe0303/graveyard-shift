# Match .node-version. Update the immutable manifest and tag together.
FROM node:22.23.2-bookworm-slim@sha256:48e4b67d85f87bd551df43704e24d252f56cc5f8e9718841aace50f19948f0f9 AS base
WORKDIR /nightguard

FROM base AS build
RUN npm install --global --ignore-scripts --no-audit --no-fund pnpm@9.15.9
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/package.json
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY tsconfig.json ./
COPY packages/shared/tsconfig.json packages/shared/tsconfig.json
COPY packages/shared/src packages/shared/src
COPY apps/dashboard apps/dashboard
RUN --network=none pnpm build

FROM base AS rehearsal
COPY --from=build /nightguard/node_modules node_modules
COPY --from=build /nightguard/packages/shared/node_modules packages/shared/node_modules
COPY --from=build /nightguard/packages/shared/dist packages/shared/dist
COPY --from=build /nightguard/packages/shared/package.json packages/shared/package.json
COPY --from=build /nightguard/apps/dashboard/dist apps/dashboard/dist
COPY docs/evidence/phase-3-live.md docs/evidence/phase-4-live.md docs/evidence/
COPY scripts/phase6.mjs scripts/compose-check.mjs scripts/
USER node
CMD ["node", "scripts/compose-check.mjs"]
