# Deploying the demo to Render

Status: configuration written; not yet deployed. Synthetic data only.

## Steps
1. Sign in at https://dashboard.render.com with GitHub and allow access to the repository.
2. New > Blueprint > select the repository and the branch that contains `render.yaml`.
3. When asked for `SEED_PASSWORD`, enter a strong password (10+ characters, upper, lower, digit). The instance is public and all demo accounts, including the administrator, use it.
4. Apply. Wait for the database and the three services to become live.
5. Check the service URLs. If any differs from the values in `render.yaml`, update `WEB_ORIGIN`, `PUBLIC_API_URL`, `ANALYTICS_URL` (API service) and `API_INTERNAL_URL` (web service), then redeploy both with "Clear build cache & deploy".
6. Open the web URL and sign in as `admin@medicore.test` with your `SEED_PASSWORD`.

## Free-plan limits
- Services sleep when idle; the first request afterwards is slow. Reports may return "unavailable" until the analytics service has woken: retry.
- The free database expires 30 days after creation and has no backups.
- The worker runs inside the API container. There is no FHIR server, so FHIR export jobs fail unless `FHIR_BASE_URL` points at a test server.
- The analytics service is publicly reachable (token-protected) and uses the application database user, not the read-only role.
- The API sits behind the web proxy, so rate limits may be shared between users.

For a real deployment see [DEPLOYMENT.md](DEPLOYMENT.md).
