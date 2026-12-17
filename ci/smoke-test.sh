#!/bin/sh
# Runs the built image locked down like in Kubernetes and checks two real responses.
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
    "$IMAGE_REF" >/dev/null
curl_in() { docker run --rm --network "$run_id" "$CURL" "$@"; }
JSON_API='application/vnd.api+json'
# curl runs in its own container, so read everything from its stdout (headers included).
curl_in --fail --silent --show-error --retry 30 --retry-all-errors --retry-delay 1 --include \
    -H "Accept: $JSON_API" http://app:3000/api/v1/variants >ci-reports/smoke-variants.txt
grep -qi "^content-type: $JSON_API" ci-reports/smoke-variants.txt
grep -q '"type":"variants"' ci-reports/smoke-variants.txt
# Errors are JSON:API documents too, and a wrong media type is refused.
curl_in --silent --show-error --include -H "Accept: $JSON_API" \
    http://app:3000/api/v1/specialists/not-a-uuid >ci-reports/smoke-404.txt
head -1 ci-reports/smoke-404.txt | grep -q ' 404' || { echo 'Expected HTTP 404' >&2; exit 1; }
grep -q '"errors"' ci-reports/smoke-404.txt
status=$(curl_in --silent --output /dev/null --write-out '%{http_code}' \
    -X POST -H 'Content-Type: application/json' --data '{}' http://app:3000/api/v1/specialists)
[ "$status" = 415 ] || { echo "Expected HTTP 415, received $status" >&2; exit 1; }
echo 'Smoke test passed'
