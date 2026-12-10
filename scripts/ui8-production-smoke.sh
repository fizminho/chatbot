#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${SEMBANG_BASE_URL:-https://sembang.binalah.com}"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

CURL_HEADERS=()
HAS_ACCESS_TOKEN=0
if [[ -n "${CF_ACCESS_CLIENT_ID:-}" || -n "${CF_ACCESS_CLIENT_SECRET:-}" ]]; then
  if [[ -z "${CF_ACCESS_CLIENT_ID:-}" || -z "${CF_ACCESS_CLIENT_SECRET:-}" ]]; then
    echo "::error::Both CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET must be configured together."
    exit 1
  fi
  HAS_ACCESS_TOKEN=1
  CURL_HEADERS=(-H "CF-Access-Client-Id: ${CF_ACCESS_CLIENT_ID}" -H "CF-Access-Client-Secret: ${CF_ACCESS_CLIENT_SECRET}")
fi

is_access_response() {
  case "$1" in
    301|302|303|307|308|401|403) return 0 ;;
    *) return 1 ;;
  esac
}

request() {
  local path="$1" headers="$2" body="$3"
  curl --silent --show-error --max-time 30 "${CURL_HEADERS[@]}" \
    --dump-header "$headers" --output "$body" --write-out '%{http_code}' \
    "${BASE_URL}${path}"
}

echo "Checking production health endpoint..."
HEALTH_STATUS="$(request /health "$TMP_DIR/health.headers" "$TMP_DIR/health.json")"
if [[ "$HEALTH_STATUS" == "200" ]]; then
  node --input-type=module - "$TMP_DIR/health.json" <<'NODE'
import { readFileSync } from "node:fs";
const payload = JSON.parse(readFileSync(process.argv[2], "utf8"));
if (payload.status !== "ok" || !payload.version || payload.version === "unversioned") {
  throw new Error("Production /health payload is missing healthy status or release version.");
}
console.log("Production health is OK:", payload.version);
NODE
elif [[ "$HAS_ACCESS_TOKEN" == "0" ]] && is_access_response "$HEALTH_STATUS"; then
  echo "Health endpoint is behind Cloudflare Access (HTTP $HEALTH_STATUS); authenticated health check skipped."
else
  echo "::error::Production /health returned unexpected HTTP $HEALTH_STATUS."
  cat "$TMP_DIR/health.json"
  exit 1
fi

echo "Checking unauthenticated API boundary..."
API_STATUS="$(request /api/dashboard "$TMP_DIR/api.headers" "$TMP_DIR/api.body")"
if [[ "$HAS_ACCESS_TOKEN" == "1" ]]; then
  if [[ "$API_STATUS" != "200" ]]; then
    echo "::error::Authenticated /api/dashboard returned HTTP $API_STATUS."
    cat "$TMP_DIR/api.body"
    exit 1
  fi
  echo "Authenticated dashboard API returned HTTP 200."
else
  if [[ "$API_STATUS" == "200" ]] || ! is_access_response "$API_STATUS"; then
    echo "::error::Unauthenticated /api/dashboard was not protected (HTTP $API_STATUS)."
    cat "$TMP_DIR/api.body"
    exit 1
  fi
  echo "Unauthenticated dashboard API is protected (HTTP $API_STATUS)."
fi

echo "Checking production React asset delivery..."
ROOT_STATUS="$(request / "$TMP_DIR/root.headers" "$TMP_DIR/root.html")"
if [[ "$ROOT_STATUS" == "200" ]]; then
  for header in X-Content-Type-Options Referrer-Policy Permissions-Policy X-Frame-Options; do
    if ! grep -qi "^$header:" "$TMP_DIR/root.headers"; then
      echo "::error::Production HTML is missing the $header response header."
      exit 1
    fi
  done
  ASSET_PATH="$(grep -Eo 'src="[^"]+\.js"' "$TMP_DIR/root.html" | head -n 1 | cut -d '"' -f 2)"
  if [[ -z "$ASSET_PATH" ]]; then
    echo "::error::Production HTML does not reference a JavaScript entry asset."
    exit 1
  fi
  if [[ "$ASSET_PATH" != http* ]]; then
    ASSET_PATH="/${ASSET_PATH#./}"
  fi
  ASSET_STATUS="$(request "$ASSET_PATH" "$TMP_DIR/asset.headers" "$TMP_DIR/asset.js")"
  if [[ "$ASSET_STATUS" != "200" || ! -s "$TMP_DIR/asset.js" ]] || ! grep -qi 'javascript' "$TMP_DIR/asset.headers"; then
    echo "::error::React entry asset failed (HTTP $ASSET_STATUS)."
    exit 1
  fi
  echo "React entry asset and production security headers are OK."
elif [[ "$HAS_ACCESS_TOKEN" == "0" ]] && is_access_response "$ROOT_STATUS"; then
  echo "App shell is behind Cloudflare Access (HTTP $ROOT_STATUS); asset check requires an Access service token."
else
  echo "::error::Production app root returned unexpected HTTP $ROOT_STATUS."
  cat "$TMP_DIR/root.html"
  exit 1
fi

echo "Production smoke checks completed."
