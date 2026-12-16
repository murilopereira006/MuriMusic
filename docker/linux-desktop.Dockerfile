# Reproducible Linux desktop build (AppImage + DEB). Pinned base images; no secrets.
FROM oven/bun:1.4.5 AS bun
FROM rust:1.92-bookworm
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
RUN apt-get update && apt-get install -y --no-install-recommends \
      libwebkit2gtk-4.1-dev build-essential libxdo-dev libssl-dev \
      libayatana-appindicator3-dev librsvg2-dev file xdg-utils \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY . .
RUN bun install --frozen-lockfile
CMD ["bun", "run", "build:desktop"]
