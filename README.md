# admin-api

REST API behind the corpus administration console ([admin-web](https://github.com/israel2403/admin-web)):
statistics, specialists, contributors and the contributor → specialist assignment.

## Rules

- A contributor has at most one specialist; two specialists never review the same contributor.
- Only an ACTIVE specialist that serves the contributor's latest contribution variant can be assigned. A contributor without a contribution can be assigned to any ACTIVE specialist.
- A bulk assignment is all or nothing; a 409 returns an error pointing to each contributor that failed.

## API (`/api/v1/admin`, JSON:API 1.1)

Send `Accept: application/vnd.api+json` and `Content-Type: application/vnd.api+json` on writes.
Media negotiation follows identity-service, including its JSON:API 1.1 profile exception.
Charset, extension and other unsupported content parameters return 415, while unacceptable
representations return 406. Successful 204 operations have no document body.

| Method and path | Purpose |
|---|---|
| `GET /variants`, `GET /categories` | Reference resources (same codes as recording-service) |
| `GET /specialists` | List using `filter[search]`, `filter[variant]`, `filter[status]` |
| `GET /specialists/:id?include=contributors` | Specialist with contributor linkage and optional included resources |
| `POST /specialists` | Register a specialist through identity |
| `POST /specialists/:id/relationships/contributors` | Add contributor identifiers in one atomic operation (204) |
| `GET /contributors?include=specialist` | Directory using `filter[search]`, `filter[variant]`, `filter[specialist]`, `filter[unassigned]`, `filter[status]` |
| `POST /contributors` | Register a contributor |
| `PATCH /contributors/:id/relationships/specialist` | Assign or reassign, or unassign with `data: null`. Returns the linkage document (200). |
| `GET /analytics/summary`, `/by-category`, `/by-variant`, `/weekly?filter[weeks]=8`, `/by-specialist` | Dashboard resources |

Create requests use `{"data":{"type":"specialists","attributes":{…}}}` or the
corresponding contributor type, including the password, and return the identity registration document with 201 and a `Location` header. Client-generated IDs
are rejected with 403 `CLIENT_ID_NOT_SUPPORTED`. Lists include `data`, `meta.total`
and `links.self`. Related resources are deduplicated in `included`.

An assignment request identifies the specialist as
`{"data":{"type":"specialists","id":"<uuid>"}}`. Bulk requests carry an array of
contributor identifiers under `data`. A conflict returns one error per failing contributor
with a pointer `/data/<index>`.

Errors use `{"errors":[{"status":"422","code":"INVALID_VALUE","title":"Invalid value","detail":"…","source":{"pointer":"/data/attributes/email"}}]}`.
Codes and statuses follow the identity-service catalog, including
`EMAIL_ALREADY_REGISTERED` (409), `INVALID_STATE_TRANSITION` (409),
`RESOURCE_TYPE_CONFLICT` (409), `RESOURCE_NOT_FOUND` (404), `UNSUPPORTED_QUERY_PARAMETER`
(400), and field validation errors (400 or 422). Query errors use `source.parameter`.
Valid incoming request IDs are echoed in `X-Request-Id`; otherwise a new ID is generated.

Data is stored in PostgreSQL and projected from Kafka events. Authentication is required for all directory and analytics requests.

## Development

```sh
npm ci
npm run start:dev                 # http://127.0.0.1:3000/api/v1/admin
npm run lint && npm test && npm run test:e2e && npm run build
```

Environment: `PORT` (3000), `HOST` (127.0.0.1; the image uses 0.0.0.0), `CORS_ORIGIN`
(http://localhost:5173, only needed for the Vite dev server).

## Container and CI

- `Dockerfile` runs lint, unit and e2e tests and the build, then ships only production
  dependencies on Node 26 Alpine as the `node` user (npm removed from the runtime image).
- Pull requests run `.github/workflows/checks.yml`.
- Jenkins (`Jenkinsfile`, multibranch job `admin-api-ci`) builds every branch: Trivy source scan,
  image build, Trivy image scan and `ci/smoke-test.sh`. On `main` it pushes
  `israelhf24/admin-api:sha-<commit>-build-<n>` and starts `staging/admin-api-promote`
  (`Jenkinsfile.staging`), which deploys the digest to the `admin-staging` namespace and rolls
  back if the rollout fails.

## Real data and authentication

The API is served under `/api/v1/admin`. The health probe
`GET /api/v1/admin/health` is public; the directory and analytics routes require
an identity-issued ES384 bearer token with the ADMIN role.

Set `IDENTITY_URL` to the identity-service origin and `IDENTITY_JWKS_URI` to
its JWKS endpoint. The default `DATA_SOURCE=postgres` uses `PGHOST`, `PGPORT`
(default 5432), `PGDATABASE`, `PGUSER`, and `PGPASSWORD`. The configured
database user must be able to create the admin schema and run migrations.
Set `KAFKA_BOOTSTRAP`, `KAFKA_CA_PATH` and `KAFKA_PASSWORD` for the Kafka
admin-api identity. The consumer group is admin. The pure JavaScript [Platformatic Kafka client](https://github.com/platformatic/kafka/tree/v2.14.0) uses TLS with the configured CA and SCRAM-SHA-512. Assignment publication is
retried through the transactional outbox.

Use `DATA_SOURCE=memory` for an empty local demo with real identity login.
Test fixtures live in `test/seed.ts`; they are excluded from the production build.
Passwords and bearer tokens are forwarded to identity only when required and
are never stored in PostgreSQL.
