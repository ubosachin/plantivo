# syntax=docker/dockerfile:1.7
FROM node:22.22.0-bookworm-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN npm install -g pnpm@12.29.0
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/api/package.json apps/api/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/admin/package.json apps/admin/package.json
COPY packages/typescript-config/package.json packages/typescript-config/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/validation/package.json packages/validation/package.json
COPY packages/config/package.json packages/config/package.json
COPY packages/logger/package.json packages/logger/package.json
COPY packages/database/package.json packages/database/package.json
COPY packages/authorization/package.json packages/authorization/package.json
COPY packages/entitlements/package.json packages/entitlements/package.json
COPY packages/tenancy/package.json packages/tenancy/package.json
COPY packages/api-client/package.json packages/api-client/package.json
COPY packages/ui/package.json packages/ui/package.json
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY tsconfig.json ./
COPY packages/typescript-config ./packages/typescript-config
COPY packages/contracts ./packages/contracts
COPY packages/validation ./packages/validation
COPY packages/config ./packages/config
COPY packages/api-client ./packages/api-client
COPY packages/ui ./packages/ui
COPY apps/admin ./apps/admin
ARG API_INTERNAL_URL=http://127.0.0.1:4000
ENV API_INTERNAL_URL=${API_INTERNAL_URL}
ENV NEXT_TELEMETRY_DISABLED=1
ENV NEXT_STANDALONE=true
RUN pnpm --filter @plantivo/admin... build

FROM node:22.22.0-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3001
ENV HOSTNAME=0.0.0.0
RUN groupadd --system --gid 1001 plantivo && useradd --system --uid 1001 --gid 1001 plantivo
COPY --from=build /app/apps/admin/.next/standalone ./
COPY --from=build /app/apps/admin/.next/static ./apps/admin/.next/static
USER plantivo
EXPOSE 3001
CMD ["node", "apps/admin/server.js"]
