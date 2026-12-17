# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS web
RUN npm install -g pnpm@10
WORKDIR /src/web
COPY web/package.json web/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY web/ ./
RUN pnpm build

FROM golang:1.26-bookworm AS build
ARG VERSION=dev
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
COPY --from=web /src/internal/web/static ./internal/web/static
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w -X main.version=${VERSION}" -o /out/resensa-server .

FROM node:22-bookworm-slim
ARG PI_VERSION=1.5.2
RUN npm install -g --ignore-scripts @earendil-works/pi-coding-agent@${PI_VERSION} \
    && npm cache clean --force
COPY --from=build /out/resensa-server /usr/local/bin/resensa-server
# node:22-slim already has the "node" user with UID 1000 (matches a typical
# Linux host user, so bind-mounted ~/.pi and ~/.resensa stay writable).
RUN mkdir -p /home/node/.resensa /home/node/.pi \
    && chown -R node:node /home/node
USER node
ENV HOME=/home/node \
    RESENSA_HOST=0.0.0.0 \
    RESENSA_NO_OPEN=1 \
    RESENSA_IN_CONTAINER=1
EXPOSE 4315
VOLUME ["/home/node/.resensa", "/home/node/.pi"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:4315/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["resensa-server"]
