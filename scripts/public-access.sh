#!/usr/bin/env bash
# Keep the resume-tailor app reachable via a public URL.
# Writes the active URL to data/public-url.json for the UI / agent to share.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
mkdir -p "$ROOT/data"
URL_FILE="$ROOT/data/public-url.json"
LOG_FILE="${TMPDIR:-/tmp}/resume-tailor-public.log"
LT_BIN="${LT_BIN:-npx --yes localtunnel}"

write_url() {
  local url="$1"
  local via="$2"
  cat >"$URL_FILE" <<EOF
{
  "url": "$url",
  "via": "$via",
  "updatedAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
EOF
  echo "Public URL ($via): $url"
}

ensure_app() {
  if curl -fsS --max-time 3 "http://127.0.0.1:3000/" >/dev/null 2>&1; then
    return 0
  fi
  echo "Starting Next.js on :3000…"
  if [ -f .env.local ]; then set -a; # shellcheck disable=SC1091
    source .env.local
    set +a
  fi
  nohup npm run dev -- -p 3000 -H 0.0.0.0 >>"$LOG_FILE" 2>&1 &
  for _ in $(seq 1 30); do
    if curl -fsS --max-time 2 "http://127.0.0.1:3000/" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  echo "App failed to start. See $LOG_FILE" >&2
  return 1
}

start_localtunnel() {
  pkill -f 'localtunnel --port 3000' 2>/dev/null || true
  sleep 1
  rm -f /tmp/localtunnel.log
  nohup bash -c "$LT_BIN --port 3000 2>&1 | tee /tmp/localtunnel.log" >/dev/null 2>&1 &
  for _ in $(seq 1 40); do
    if grep -Eo 'https://[a-zA-Z0-9.-]+\.(loca\.lt|localtunnel\.me)' /tmp/localtunnel.log >/dev/null 2>&1; then
      url="$(grep -Eo 'https://[a-zA-Z0-9.-]+\.(loca\.lt|localtunnel\.me)' /tmp/localtunnel.log | head -1)"
      write_url "$url" "localtunnel"
      return 0
    fi
    sleep 1
  done
  echo "localtunnel failed to publish a URL" >&2
  return 1
}

ensure_app
start_localtunnel
echo "Temporary agent/dev tunnel only. For daily use, deploy to Render (see DEPLOY.md) and bookmark *.onrender.com."
