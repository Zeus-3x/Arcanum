# Two images: `web` is the site, `worker` updates card data and changes the database.
FROM node:26-slim AS base
WORKDIR /app

FROM base AS manifests
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/

FROM manifests AS build
RUN npm ci
COPY tsconfig.base.json ./
COPY research/config research/config
COPY packages packages
COPY apps/web apps/web
ENV BUILD_FOR_CONTAINER=true NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM base AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static apps/web/.next/static
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]

FROM manifests AS worker
ENV NODE_ENV=production
RUN npm ci --omit=dev --workspace @arcanum/worker --workspace @arcanum/db --workspace @arcanum/core && npm cache clean --force
COPY research/config research/config
COPY packages packages
COPY apps/worker apps/worker
USER node
CMD ["node", "apps/worker/src/main.ts"]
