# syntax=docker/dockerfile:1.7
# TypeScript toolchain + Playwright browsers. Runs as the host UID/GID (set by compose), never as root.
FROM oven/bun:1.4.5 AS bun

FROM mcr.microsoft.com/playwright:v1.56.1-noble
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
# World-writable cache roots so fresh named volumes are usable by any mapped UID.
RUN mkdir -p /cache/bun /home/dev && chmod -R 0777 /cache /home/dev
ENV HOME=/home/dev \
    BUN_INSTALL_CACHE_DIR=/cache/bun \
    PLAYWRIGHT_CHANNEL=bundled \
    MURI_IN_CONTAINER=1 \
    CI=1
WORKDIR /work
CMD ["bun", "run", "check"]
