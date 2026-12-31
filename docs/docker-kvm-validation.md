# Isolated KVM validation (no publication)

Use a fresh disposable Debian 13 or Ubuntu VM on the KVM lab network, with
Docker Engine and Compose v2 already installed. Snapshot the VM first. Do not
reuse a production host, wallet, SQLite database, origin, credentials or Docker
project. Do not log in to Docker Hub or push an image. The test only needs
public image/dependency downloads while building.

## Build the PR images

```sh
docker version
docker compose version
docker buildx version
uname -m
git clone --branch feature/docker-hub-release https://github.com/twister65/Nault.git nault-docker-lab
cd nault-docker-lab
git rev-parse HEAD
docker buildx build --platform linux/amd64 --load \
  --build-arg GITHUB_SHA="$(git rev-parse HEAD)" \
  --label "org.opencontainers.image.revision=$(git rev-parse HEAD)" -t nault-ci:test .
docker image inspect --format '{{.Os}}/{{.Architecture}} {{index .Config.Labels "org.opencontainers.image.revision"}}' nault-ci:test
docker run --rm nault-ci:test nginx -t
cd ..
git clone https://github.com/twister65/nault-web-push-backend.git push-docker-lab
cd push-docker-lab
git checkout --detach 6a6a05a1b8b6368ddf7872b44641a13a7fc535bf
```

The local build includes the compiled PWA and its revision. On a native ARM64
machine substitute `linux/arm64`; an x86 KVM VM does not provide native ARM64
execution. CI runs both native architectures. Emulation, if already available,
is supplementary and does not replace the ARM64 runner.

## Disposable same-origin Compose smoke test

Check that TCP 8080 and the Compose subnet 172.29.65.0/29 are unused before
starting. The project name `nault-smoke` must not exist on this VM.
Generate disposable credentials only in the newly cloned backend directory.
Do not print their contents.

```sh
umask 077
mkdir -m 0700 docker/credentials
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:prime256v1 -out docker/credentials/vapid.pem
openssl rand -out docker/credentials/storage.key 32
openssl rand -hex 32 > docker/credentials/release.token
chmod 0600 docker/credentials/*
sudo chown -R 10001:10001 docker/credentials

export NAULT_PWA_IMAGE=nault-ci:test
export NAULT_PUSH_IMAGE=nault-web-push-backend:ci
export NAULT_PUSH_ORIGIN=https://wallet.example.org
export NAULT_PUSH_VAPID_CONTACT=mailto:operator@example.org
export NAULT_PUSH_NODE_HOST=offline-node.invalid
export NAULT_PUSH_SUBSCRIPTIONS_ENABLED=0
export NAULT_PUSH_DELIVERY_ENABLED=0
printf 'networks:\n  egress:\n    internal: true\n' > compose.ci.yaml
export COMPOSE_FILE=compose.yaml:compose.ci.yaml
docker compose config --quiet
docker compose -p nault-smoke build web-push
docker compose -p nault-smoke up -d --no-build
bash docker/smoke.sh
docker compose -p nault-smoke ps
curl -fsS http://127.0.0.1:8080/ -o /tmp/nault-lab-index.html
curl -fsS http://127.0.0.1:8080/configure-app -o /tmp/nault-lab-route.html
cmp /tmp/nault-lab-index.html /tmp/nault-lab-route.html
curl -fsS http://127.0.0.1:8080/ngsw.json -o /tmp/nault-lab-ngsw.json
```

Expected: config reports disabled enrollment, private routes return 404,
direct untrusted backend access returns 403, SQLite persists after recreation,
and backend health returns 503 because no node is connected. The PWA shell
and service worker manifest are served through the real reverse proxy.
The two services are not production-ready merely because this test passes.

Run retention and other unit tests in both profiles:
```sh
for profile in production test; do
  docker run --rm --network none \
    -e NAULT_PUSH_CONTAINER=0 -e NAULT_PUSH_PROFILE="$profile" \
    -e NAULT_PUSH_ORIGIN -e NAULT_PUSH_VAPID_CONTACT \
    -e PYTHONPATH=/app:/src/tests -v "$PWD:/src:ro" -w /src \
    nault-web-push-backend:ci python -m unittest discover -s /src/tests -v
done
```

For functional acceptance, use a second explicitly isolated lab deployment
with a private synchronized RsNano node on the lab network and a trusted
HTTPS origin. Configure the PWA RPC/WS/PoW independently (do not use Twister32
production services). Verify health, service worker installation, enrollment,
revocation, recovery after restart and notification delivery with disposable
wallets only; allow enrollment/delivery and provider egress only when ready
for that controlled test. Confirm 180-day retention and no replay, and never
copy the production subscription database or VAPID/storage keys. Document
any unresolved issues before merging.

Clean up only this disposable project's resources:
```sh
docker compose -p nault-smoke down -v --remove-orphans
sudo rm -rf docker/credentials
unset COMPOSE_FILE NAULT_PUSH_ORIGIN NAULT_PUSH_VAPID_CONTACT NAULT_PUSH_NODE_HOST NAULT_PUSH_SUBSCRIPTIONS_ENABLED NAULT_PUSH_DELIVERY_ENABLED NAULT_PWA_IMAGE NAULT_PUSH_IMAGE
```
No release tag, Docker Hub login, external Web Push announcement or production
deployment is part of this procedure.
