# admin-api

REST API behind the corpus administration console ([admin-web](https://github.com/israel2403/admin-web)):
statistics, specialists, contributors and the contributor → specialist assignment.

## Rules

- A contributor has at most one specialist; two specialists never review the same contributor.
- Only an ACTIVE specialist that serves the contributor's variant can be assigned.
- A bulk assignment is all or nothing; a 409 returns an error pointing to each contributor that failed.

## API (`/api/v1`, JSON:API 1.1)

Send `Accept: application/vnd.api+json` and `Content-Type: application/vnd.api+json` on writes.
Media negotiation follows identity-service, including its JSON:API 1.1 profile exception.
Charset, extension and other unsupported content parameters return 415, while unacceptable
representations return 406. Successful 204 operations have no document body.

| Method and path | Purpose |
|---|---|
| `GET /variants`, `GET /categories` | Reference resources (same codes as recording-service) |
| `GET /specialists` | List using `filter[search]`, `filter[variant]`, `filter[status]` |
| `GET /specialists/:id?include=contributors` | Specialist with contributor linkage and optional included resources |
| `POST /specialists` | Register an invited specialist |
| `POST /specialists/:id/relationships/contributors` | Add contributor identifiers in one atomic operation (204) |
| `GET /contributors?include=specialist` | Directory using `filter[search]`, `filter[variant]`, `filter[specialist]`, `filter[unassigned]`, `filter[status]` |
| `POST /contributors` | Register a contributor |
| `PATCH /contributors/:id/relationships/specialist` | Assign or reassign, or unassign with `data: null`. Returns the linkage document (200). |
| `GET /analytics/summary`, `/by-category`, `/by-variant`, `/weekly?filter[weeks]=8`, `/by-specialist` | Dashboard resources |

Create requests use `{"data":{"type":"specialists","attributes":{…}}}` or the
corresponding contributor type and return 201 with a `Location` header. Client-generated IDs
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

Data is in memory and fictional (seeded at start-up) behind repository interfaces, so a
database or the platform's Kafka topics can replace it without changing the controllers.
There is no authentication yet (`TODO(auth)` in `src/main.ts`): the ADMIN JWT from
identity-service will guard every route. Until then the service is not exposed publicly.

## Development

```sh
npm ci
npm run start:dev                 # http://127.0.0.1:3000/api/v1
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
