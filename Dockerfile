# Stage 1: Build static frontend assets. The output is the same for every
# platform, so build it natively: Node can hang under QEMU emulation.
FROM --platform=$BUILDPLATFORM node:22-alpine AS builder

# git is required only at build time to resolve the pinned chico git tag dependency
RUN apk add --no-cache git

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src

ARG APP_VERSION=0.1.0
ARG GIT_SHA=unknown
ARG BUILD_TIME=unknown

ENV APP_VERSION=${APP_VERSION} \
    GIT_SHA=${GIT_SHA} \
    BUILD_TIME=${BUILD_TIME}

RUN npm run build

# Stage 2: Minimal non-root static file server
FROM caddy:2-alpine

ARG APP_VERSION=0.1.0
ARG GIT_SHA=unknown
ARG BUILD_TIME=unknown

LABEL org.opencontainers.image.title="outils" \
      org.opencontainers.image.description="Lightweight, privacy-first self-hosted developer utilities." \
      org.opencontainers.image.source="https://github.com/armando-nyt/outils" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.revision="${GIT_SHA}" \
      org.opencontainers.image.created="${BUILD_TIME}"

RUN addgroup -S -g 10001 outils \
    && adduser -S -u 10001 -G outils outils

ENV XDG_CONFIG_HOME=/tmp/caddy/config \
    XDG_DATA_HOME=/tmp/caddy/data

COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=builder /app/dist /srv

USER 10001:10001

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1

CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
