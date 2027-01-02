# Build with the same exact Node.js/npm toolchain as CI and Debian-salon.
FROM node:24.22.1-bookworm@sha256:d862bb5d082c5ae0210ac07e8c0344cb8cf7bef6d78e9b8c50c179da923108ea AS build
WORKDIR /usr/src/app
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential python3 pkg-config libudev-dev libusb-1.0-0-dev \
    && rm -rf /var/lib/apt/lists/*
RUN npm install --global --ignore-scripts --no-audit --no-fund npm@12.2.3 \
    && test "$(node --version)" = "v24.22.1" \
    && test "$(npm --version)" = "12.2.3"
COPY package.json package-lock.json ./
COPY scripts/prepare-glob-compat.cjs scripts/glob-legacy-compat.cjs \
     scripts/prepare-nanocurrency-web-compat.cjs scripts/prepare-zxing-reader-compat.cjs \
     scripts/test-npm-install-policy.test.cjs ./scripts/
RUN node --test scripts/test-npm-install-policy.test.cjs \
    && npm ci --legacy-peer-deps --strict-allow-scripts --include=optional --no-audit --no-fund
COPY . .
# Preserve the existing build-only OpenSSL setting; it is not in the runtime image.
ARG GITHUB_SHA
RUN GITHUB_SHA="$GITHUB_SHA" NODE_OPTIONS=--openssl-legacy-provider npm run wallet:build

# Only the compiled web assets are included in the runtime image.
FROM nginx:1.30.9-alpine-slim@sha256:2192246648c6f5e77d39051cc572201eca0eb006a4bad0347eeab4768415b682
# Refresh the remaining affected Alpine packages from the signed v3.24 repositories.
# Pin the reviewed versions available for both amd64 and arm64; fail closed if unavailable.
RUN apk add --no-cache --upgrade \
    busybox=1.37.0-r35 busybox-binsh=1.37.0-r35 ssl_client=1.37.0-r35 zlib=1.4-r0
COPY .docker/nginx.conf /etc/nginx/nginx.conf
COPY --from=build /usr/src/app/dist /usr/share/nginx/html
