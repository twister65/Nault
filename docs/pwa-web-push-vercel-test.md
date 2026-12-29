# Vercel Web Push test bridge

The same test-only Vercel function is included in master so that new PRs and
the automatic staging deployment inherit it. It is not a production Web Push
backend and must not be used by a production wallet.

## Exact origins

| Project | Stable origin | Deployment policy |
| --- | --- | --- |
| Staging | `https://nault-wallet-staging.vercel.app` | Automatic deployment of master |
| Tablet | `https://nault-tablet-css-test.vercel.app` | Manually select a reviewed PR revision |
| Android | `https://nault-android-test.vercel.app` | Manually select a reviewed test revision |

Only these three HTTPS origins are allowed. Arbitrary preview URLs are
deliberately rejected, even if they end in `.vercel.app`. No wildcard CORS
or IP rule is required on Debian-salon.

## Configuration and isolation

In each existing test project, configure these **server-side Production**
environment variables:

- `NAULT_PUSH_TEST_PROXY_TOKEN`: the existing 64-character hexadecimal test bridge token.
- `NAULT_PUSH_TEST_ALLOWED_IPS`: comma-separated exact authorized client IP addresses.

Do not expose these values to frontend builds, Git, screenshots or logs.
Do not enable these credentials for arbitrary Preview deployments or supply
them to unreviewed/fork PR code. Missing or invalid configuration, a different
host, or an unauthorized client IP fails closed. The proxy also checks the
request Origin and Sec-Fetch-Site for changes to subscriptions, validates
bearer credentials for existing subscriptions and limits request body size.
Only the permitted config and subscription paths reach
`https://twister32.changeip.org/api/push-test/`, the separately authenticated
test service on port 7086; production subscriptions and VAPID keys are not used.
Vercel infrastructure may retain request metadata.

The root build/install commands remain those of master. The API has no
package dependencies and its own script-free npm settings. Automatic deployments
of maintenance branches remain disabled. Automatic Git-integration deployments
of `master` are also disabled in `vercel.json`: a merge must not replace the
selected Tablet or Android builds. The existing
`.github/workflows/vercel-staging-production.yml` workflow remains enabled and
explicitly deploys the exact master commit to Staging Production using the
Vercel Deployments API. The rule only suppresses automatic Git integration
deployments; authorized manual deployments and eligible non-master PR previews
remain available. Apache/static desktop deployments do not execute this Vercel
function.

After merging a change to this policy, verify the Staging workflow succeeds,
the Staging domain serves the merged commit, and neither Tablet nor Android
starts a new deployment for that master commit. Confirm that a later eligible
PR still produces its usual preview, then explicitly deploy the reviewed commit
to the intended test project's stable domain to exercise Web Push.

## Testing a PR on Tablet

1. Ensure the PR contains the shared bridge (update its branch from master
   if it predates the integration). Review the exact commit, including
   its build scripts, before permitting it to execute with test credentials.
   Do not promote untrusted fork PRs or arbitrary code.
2. In the **nault-tablet-css-test** project, deploy that exact reviewed PR
   commit to the project's Production target so the existing stable Tablet
   domain serves it. This is the test project, not the Debian-salon production
   wallet. Confirm the deployment's Git SHA matches the reviewed commit.
3. From an authorized device, use the stable Tablet origin above, not the
   generated preview URL. Verify `GET /api/push/config` returns JSON rather
   than the SPA HTML fallback, and check existing subscription management,
   enrollment, receiving and sending notifications, and absence of duplicates.
4. For a different PR, repeat with its reviewed commit. When finished,
   redeploy a known-good test revision. Keep Staging tracking master;
   do not promote PR deployments to the Staging project.

A release notification is a separate verified test-backend deployment
announcement; selecting a PR for Tablet does not announce a release.

## Validation

```bash
node --test scripts/test-vercel-web-push-proxy.test.cjs
```

The CI Vercel PWA regression job also runs the proxy tests. They use mocked
transport and synthetic credentials only. The obsolete Staging maintenance branch was removed after validation of the
shared bridge on the stable Staging domain. Existing Tablet and
Android maintenance branches may be kept; when synchronizing them after the
integration, retain the shared proxy, routing, tests and documentation from
master rather than their earlier single-host copies.

See [Web Push backend design](pwa-receivable-web-push-backend.md) for application
behavior and safety requirements.
