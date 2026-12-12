#!/usr/bin/env bash
# Type-checks the Supabase Edge Functions with Deno (copied to a temp dir so the repo's package.json does not change module resolution).
set -euo pipefail
cd "$(dirname "$0")/.."
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
cp -r supabase/functions/. "$tmp/"
cd "$tmp"
for fn in ai-copilot ai-orchestrator; do npx --yes deno@2 check --no-lock "$fn/index.ts"; done
