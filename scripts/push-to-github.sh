#!/usr/bin/env bash
# Push this project to GitHub so Render Blueprint can deploy it.
# Usage:
#   GH_TOKEN=ghp_... ./scripts/push-to-github.sh https://github.com/<you>/<repo>.git
#   ./scripts/push-to-github.sh https://github.com/<you>/<repo>.git   # if gh auth login already done
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

REPO_URL="${1:-}"
if [ -z "$REPO_URL" ]; then
  echo "Usage: $0 https://github.com/<owner>/<repo>.git" >&2
  exit 1
fi

BRANCH="$(git branch --show-current)"
if [ -z "$BRANCH" ]; then
  echo "Not on a git branch" >&2
  exit 1
fi

if [ -n "${GH_TOKEN:-}${GITHUB_TOKEN:-}" ]; then
  TOKEN="${GH_TOKEN:-$GITHUB_TOKEN}"
  # Convert https://github.com/o/r.git → https://x-access-token:TOKEN@github.com/o/r.git
  AUTH_URL="$(echo "$REPO_URL" | sed -E "s#https://github.com/#https://x-access-token:${TOKEN}@github.com/#")"
  if git remote get-url origin >/dev/null 2>&1; then
    git remote set-url origin "$AUTH_URL"
  else
    git remote add origin "$AUTH_URL"
  fi
elif command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
  if git remote get-url origin >/dev/null 2>&1; then
    git remote set-url origin "$REPO_URL"
  else
    git remote add origin "$REPO_URL"
  fi
else
  echo "No GH_TOKEN/GITHUB_TOKEN and gh is not logged in." >&2
  echo "Create a GitHub repo, then either:" >&2
  echo "  export GH_TOKEN=... && $0 $REPO_URL" >&2
  echo "  or: gh auth login && $0 $REPO_URL" >&2
  exit 2
fi

echo "Pushing branch $BRANCH to origin…"
git push -u origin "$BRANCH"
echo "Done. Next: Render → New → Blueprint → select this repo (see DEPLOY.md)."
