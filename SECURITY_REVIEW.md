# Security hardening review

## Changes in this pull request

- Production CORS configuration no longer includes localhost development origins. Development origins remain available outside production.
- Interactive FastAPI documentation endpoints (/docs, /redoc, /openapi.json) are disabled in production by default. Set API_DOCS_ENABLED=true only when explicitly required; review the exposure before enabling it.
- CORS methods and request headers are explicitly enumerated rather than using wildcards.
- Added regression tests for production CORS behavior and the admin dependency on every directly-declared /api/admin route.
- Added CI checks for Python compilation, backend tests, Python dependency advisories, frontend dependency advisories and production frontend build.

## Deployment notes

1. Review this pull request and wait for all CI checks to pass before merging.
2. Confirm Voroa has ENVIRONMENT=production and BACKEND_URL=https://api.ammahomepickles.in. Do not add API_DOCS_ENABLED=true unless there is a documented operational requirement.
3. After backend deployment, verify /api/health works and /docs, /redoc and /openapi.json return 404 in production.
4. Verify website, admin login, customer login, checkout, Razorpay verification, Shiprocket webhooks and mobile app flows in staging or controlled test transactions before production rollout.
5. This code change does not configure MongoDB Atlas, Cloudflare WAF, Voroa secrets, backups, or third-party provider dashboards; those require separate account-level review.

## Scope limits

All checks are defensive and non-destructive. No password guessing, authentication bypass, exploitation, or customer-data retrieval is performed. Static route tests are regression guards, not proof that the deployed service is secure.
