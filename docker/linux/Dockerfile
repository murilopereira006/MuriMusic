# syntax=docker/dockerfile:1.7
# Linux desktop builder. Ubuntu 22.04 (glibc 2.35) so AppImage/DEB run on Debian 12+/Ubuntu 22.04+.
FROM oven/bun:1.4.5 AS bun

FROM ubuntu:22.04
ARG RUSTUP_VERSION=1.28.2
ARG RUSTUP_SHA256=20a06e644b0d9bd2fbdbfd52d42540bdde820ea7df86e92e533c073da0cdd43c
ARG RUST_VERSION=1.92.0
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl file git build-essential pkg-config xdg-utils \
      libwebkit2gtk-4.1-dev libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev \
      libasound2-dev libgtk-3-dev \
    && rm -rf /var/lib/apt/lists/*
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
# rustup-init is verified against a pinned SHA-256 before it runs.
ENV RUSTUP_HOME=/opt/rustup CARGO_HOME=/opt/cargo-bootstrap
RUN curl -fsSLo /tmp/rustup-init \
      "https://static.rust-lang.org/rustup/archive/${RUSTUP_VERSION}/x86_64-unknown-linux-gnu/rustup-init" \
 && echo "${RUSTUP_SHA256}  /tmp/rustup-init" | sha256sum -c - \
 && chmod +x /tmp/rustup-init \
 && /tmp/rustup-init -y --no-modify-path --profile minimal --default-toolchain "${RUST_VERSION}" \
      -c clippy -c rustfmt \
 && rm /tmp/rustup-init \
 && chmod -R a+rX /opt/rustup /opt/cargo-bootstrap
ENV PATH=/opt/cargo-bootstrap/bin:$PATH \
    CARGO_HOME=/cache/cargo \
    CARGO_TARGET_DIR=/cache/target \
    BUN_INSTALL_CACHE_DIR=/cache/bun \
    APPIMAGE_EXTRACT_AND_RUN=1 \
    HOME=/home/dev
RUN mkdir -p /cache/cargo /cache/target /cache/bun /home/dev && chmod -R 0777 /cache /home/dev
WORKDIR /work
CMD ["bun", "run", "build:desktop"]
