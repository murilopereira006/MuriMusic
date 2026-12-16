# syntax=docker/dockerfile:1.7
# Android builder: JDK 21, SDK platform 36, Gradle via the project wrapper.
# Building this image means accepting the Android SDK License (https://developer.android.com/studio/terms).
# That choice is the operator's: pass --build-arg ANDROID_SDK_LICENSE=accepted yourself.
FROM oven/bun:1.4.5 AS bun
FROM eclipse-temurin:21.0.5_11-jdk-jammy AS jdk

FROM ubuntu:22.04
ARG ANDROID_SDK_LICENSE=not-accepted
ARG CMDLINE_TOOLS_VERSION=11076708
ARG CMDLINE_TOOLS_SHA256=2d2d50857e4eb553af5a6dc3ad507a17adf43d115264b1afc116f95c92e5e258
ARG PLATFORM=android-36
ARG BUILD_TOOLS=36.0.0
RUN test "${ANDROID_SDK_LICENSE}" = "accepted" || { \
      echo "Refusing to build: pass --build-arg ANDROID_SDK_LICENSE=accepted after reading the Android SDK License." >&2; exit 1; }
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl unzip git \
    && rm -rf /var/lib/apt/lists/*
COPY --from=jdk /opt/java/openjdk /opt/java/openjdk
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
ENV JAVA_HOME=/opt/java/openjdk \
    ANDROID_HOME=/opt/android-sdk \
    ANDROID_SDK_ROOT=/opt/android-sdk
ENV PATH=$JAVA_HOME/bin:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH
RUN mkdir -p "$ANDROID_HOME/cmdline-tools" \
 && curl -fsSLo /tmp/cmdline.zip "https://dl.google.com/android/repository/commandlinetools-linux-${CMDLINE_TOOLS_VERSION}_latest.zip" \
 && echo "${CMDLINE_TOOLS_SHA256}  /tmp/cmdline.zip" | sha256sum -c - \
 && unzip -q /tmp/cmdline.zip -d "$ANDROID_HOME/cmdline-tools" \
 && mv "$ANDROID_HOME/cmdline-tools/cmdline-tools" "$ANDROID_HOME/cmdline-tools/latest" \
 && rm /tmp/cmdline.zip \
 && yes | sdkmanager --licenses >/dev/null \
 && sdkmanager "platform-tools" "platforms;${PLATFORM}" "build-tools;${BUILD_TOOLS}" \
 && chmod -R a+rX "$ANDROID_HOME"
ENV GRADLE_USER_HOME=/cache/gradle \
    BUN_INSTALL_CACHE_DIR=/cache/bun \
    HOME=/home/dev
RUN mkdir -p /cache/gradle /cache/bun /home/dev && chmod -R 0777 /cache /home/dev
WORKDIR /work
CMD ["bun", "run", "build:android", "--", "--variant", "debug"]
