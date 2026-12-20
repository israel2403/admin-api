#!/bin/sh
# Runs the built image locked down like in Kubernetes (memory data source, no identity) and checks
# health, the ADMIN guard, the JSON:API 404 and media-type handling.
set -eu
: "${IMAGE_REF:?Set IMAGE_REF}"
run_id="admin-api-smoke-${BUILD_NUMBER:-local}-$$"
CURL='curlimages/curl:8.17.0@sha256:935d9100e9ba842cdb060de42472c7ca90cfe9a7c96e4dacb55e79e560b3ff40'
mkdir -p ci-reports
cleanup() {
    docker logs "$run_id-app" >ci-reports/smoke-application.log 2>&1 || true
    docker rm -fv "$run_id-app" >/dev/null 2>&1 || true
    docker network rm "$run_id" >/dev/null 2>&1 || true
}
trap cleanup EXIT
docker network create "$run_id" >/dev/null
docker run -d --name "$run_id-app" --network "$run_id" --network-alias app \
    --read-only --cap-drop ALL --security-opt no-new-privileges:true --user 1000:1000 \
    -e DATA_SOURCE=memory -e APP_DOWNLOAD_HOST=api.invalid -e IDENTITY_URL=http://identity.invalid \
    -e IDENTITY_JWKS_URI=http://identity.invalid/oauth2/jwks \
    "$IMAGE_REF" >/dev/null
curl_in() { docker run --rm --network "$run_id" "$CURL" "$@"; }
JSON_API='application/vnd.api+json'
fail() { echo "$1" >&2; exit 1; }
# curl runs in its own container, so read everything from its stdout (headers included).
curl_in --fail --silent --show-error --retry 30 --retry-all-errors --retry-delay 1 --include \
    -H "Accept: $JSON_API" http://app:3000/api/v1/admin/health >ci-reports/smoke-health.txt
grep -qi "^content-type: $JSON_API" ci-reports/smoke-health.txt || fail 'Health is not JSON:API'
grep -q '"type":"health"' ci-reports/smoke-health.txt || fail 'Health document missing'
# Without a token every other route is a JSON:API 401 that asks for a bearer token.
curl_in --silent --show-error --include -H "Accept: $JSON_API" \
    http://app:3000/api/v1/admin/variants >ci-reports/smoke-401.txt
head -1 ci-reports/smoke-401.txt | grep -q ' 401' || fail 'Expected HTTP 401 without a token'
grep -qi '^www-authenticate: bearer' ci-reports/smoke-401.txt || fail 'Missing WWW-Authenticate'
grep -q '"errors"' ci-reports/smoke-401.txt || fail '401 is not a JSON:API error document'
curl_in --silent --show-error --include -H "Accept: $JSON_API" \
    http://app:3000/api/v1/not-a-route >ci-reports/smoke-404.txt
head -1 ci-reports/smoke-404.txt | grep -q ' 404' || fail 'Expected HTTP 404'
grep -q '"errors"' ci-reports/smoke-404.txt || fail '404 is not a JSON:API error document'
status=$(curl_in --silent --output /dev/null --write-out '%{http_code}' \
    -X POST -H 'Content-Type: application/json' --data '{}' http://app:3000/api/v1/admin/specialists)
case "$status" in 401|415) ;; *) fail "Expected HTTP 401 or 415, received $status";; esac
