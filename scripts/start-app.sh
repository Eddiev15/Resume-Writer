#!/usr/bin/env bash
# One-command local start: install deps if needed, ensure Chromium, run on :3000.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PORT="${PORT:-3000}"
HOST="${HOST:-0.0.0.0}"

if [ ! -d node_modules ]; then
  echo "Installing npm dependencies…"
  npm ci
fi

echo "Ensuring Playwright Chromium…"
npx playwright install chromium

if [ -f .env.local ]; then
  set -a
  # shellcheck disable=SC1091
  source .env.local
  set +a
elif [ ! -f .env.example ]; then
  :
else
  echo "Tip: cp .env.example .env.local and set ANTHROPIC_API_KEY / APP_USER / APP_PASSWORD"
fi

if [ ! -d .next ]; then
  echo "Building production bundle…"
  npm run build
fi

echo ""
echo "Resume Tailor is starting."
echo "Open: http://localhost:${PORT}"
echo "Stop with Ctrl+C"
echo ""

exec npx next start -H "$HOST" -p "$PORT"
