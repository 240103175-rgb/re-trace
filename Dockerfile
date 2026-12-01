# One image for both environments. Development and production run the same build;
# APP_ENV and the env file decide how it behaves (see _docs/devops.md).

# ---------- build: install, build the React app, drop dev dependencies ----------
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

# ---------- runtime ----------
FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    PORT=3200 \
    OTEL_SERVICE_NAME=retrace-api
WORKDIR /app
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/backend ./backend
COPY --from=build --chown=node:node /app/frontend/dist ./frontend/dist
RUN mkdir -p /app/backend/data && chown node:node /app/backend/data

# Set by CI: the git SHA becomes service.version on every span, metric and log.
ARG APP_VERSION=dev
ENV APP_VERSION=${APP_VERSION}
LABEL org.opencontainers.image.source="https://github.com/240103175-rgb/kaskelen-booking" \
      org.opencontainers.image.revision=${APP_VERSION}

USER node
WORKDIR /app/backend
EXPOSE 3200
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://localhost:'+(process.env.PORT||3200)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--import", "./src/telemetry.js", "src/server.js"]
