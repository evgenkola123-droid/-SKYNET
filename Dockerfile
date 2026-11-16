# Private staging build. Unpack the official NEXUS 0.5.2 sources from the supplied archive.
FROM alpine:3.20 AS sources
WORKDIR /source
COPY nexus-source.tar.gz SHA256SUMS.txt /tmp/
RUN cd /tmp && sha256sum -c SHA256SUMS.txt && tar -xzf nexus-source.tar.gz -C /source && test -s /source/package-lock.json && test -s /source/Dockerfile

FROM node:22-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 CHECKPOINT_DISABLE=1 PRISMA_HIDE_UPDATE_MESSAGE=true NPM_CONFIG_CACHE=/tmp/npm-cache
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl python3 python3-venv poppler-utils antiword libreoffice-writer ffmpeg tesseract-ocr tesseract-ocr-eng tesseract-ocr-rus && rm -rf /var/lib/apt/lists/*
COPY --from=sources /source/requirements-documents.txt ./
RUN python3 -m venv /opt/documents && /opt/documents/bin/pip install --no-cache-dir -r requirements-documents.txt
ENV NEXUS_PYTHON=/opt/documents/bin/python3

FROM base AS dependencies
COPY --from=sources /source/package.json /source/package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM dependencies AS builder
COPY --from=sources /source/ ./
ENV DATABASE_URL=file:/app/db/custom.db
RUN npm run build

FROM dependencies AS production-dependencies
RUN npm prune --omit=dev --no-audit --no-fund

FROM base AS runner
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 DATABASE_URL=file:/data/nexus/custom.db NEXUS_DATA_DIR=/data/nexus NEXUS_SAFE_START=true TELEGRAM_ENABLED=false
COPY --from=production-dependencies --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/prisma ./prisma
COPY --from=builder --chown=node:node /app/scripts ./scripts
COPY --from=builder --chown=node:node /app/src/lib ./src/lib
COPY --from=builder --chown=node:node /app/tsconfig.json /app/package.json ./
COPY --from=sources --chown=node:node /source/docker-entrypoint.sh ./
RUN chmod +x docker-entrypoint.sh && mkdir -p /app/.next/cache /data/nexus && chown -R node:node /app/.next/cache /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=10s --start-period=90s --retries=3 CMD ["node", "scripts/healthcheck.mjs"]
ENTRYPOINT ["./docker-entrypoint.sh"]
