# admin-api

REST API behind the corpus administration console ([admin-web](https://github.com/israel2403/admin-web)):
statistics, specialists, contributors and the contributor → specialist assignment.

## Rules

- A contributor has at most one specialist; two specialists never review the same contributor.
- Only an ACTIVE specialist that serves the contributor's variant can be assigned.
- A bulk assignment is all or nothing; a 409 lists the contributors that failed.

## API (`/api/v1`, JSON)

| Method and path | Purpose |
|---|---|
| `GET /catalog` | Variants and categories (same codes as recording-service) |
| `GET /specialists`, `GET /specialists/:id`, `POST /specialists` | List (search, variant, status), profile with contributors, register |
| `POST /specialists/:id/contributors` | Bulk assignment |
| `GET /contributors`, `POST /contributors` | Directory (search, variant, specialist, unassigned, status), register |
| `PUT /contributors/:id/specialist`, `DELETE /contributors/:id/specialist` | Assign or reassign, unassign |
| `GET /analytics/summary`, `/by-category`, `/by-variant`, `/weekly?weeks=`, `/by-specialist` | Dashboard data |

Errors: `{ "error": { "code": "VALIDATION" | "NOT_FOUND" | "CONFLICT" | "INTERNAL", "message": "…" } }`.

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
