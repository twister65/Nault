# Private Vercel Web Push test

This branch is for the `nault-wallet-staging` project only. Do not merge its test-only proxy or configuration into master. The application code and release version follow master; the existing master staging deployment workflow must be adapted before promoting this branch, or later master deployments will remove the bridge; only the Vercel test bridge, its routing, API-local npm configuration, tests and this document differ.

## Configuration

Configure the existing server-side Production environment variables:

- `NAULT_PUSH_TEST_PROXY_TOKEN`: 64 hexadecimal characters generated on Debian-salon.
- `NAULT_PUSH_TEST_ALLOWED_IPS`: comma-separated exact client IP addresses.

Never include these values in frontend builds, Git, screenshots or shared logs. The API fails closed when unconfigured. Vercel forwards only the permitted config and subscription requests to the separately authenticated test instance at `https://twister32.changeip.org/api/push-test/`, backed by the local test service on port 7086. No production subscriptions or VAPID keys are shared. Use dedicated low-value test accounts. Vercel infrastructure may retain request metadata including paths.

## Build and verification

The root install/build commands are identical to master: managed Node.js 24.x
and npm 12.2.3 via `scripts/vercel-pwa.sh`. The PWA install explicitly disables
dependency lifecycle scripts and runs the reviewed compatibility patches.
The API has no package dependencies; its script-free npm settings reside in
`api/.npmrc`, not at the repository root, so native desktop CI can still run
strictly approved install scripts.
Run the offline proxy tests before any deployment:

```bash
node --test scripts/test-vercel-web-push-proxy.test.cjs
```

The proxy remains fail-closed for this exact host and authorized IPs only.
Do not enable automatic deployment of maintenance branches.

## After synchronizing with master

Deploy this branch to the existing test project and retain its stable allowed origin `https://nault-wallet-staging.vercel.app`. A temporary preview URL is not an allowed origin. Verify that `GET /api/push/config` from an authorized client returns JSON (not the SPA HTML fallback), that enrollment and existing subscription management work, and that incoming/outgoing notifications and RPC/PoW regressions pass. The release notification is a separate verified deployment announcement through the test backend; updating this branch alone must not announce an unverified build. Do not alter the production PWA or its backend for this test.

Revoke the bridge token and remove test subscriptions when testing is finished. See [Web Push backend design](pwa-receivable-web-push-backend.md) for the application behavior and safety requirements.

Before deployment, authorize this exact origin on the separately authenticated Debian-salon test bridge and test backend. Configure the two secret/server-side variables in this Vercel project. Do not copy secret values through Git or logs. Do not promote until these prerequisites have been verified.
