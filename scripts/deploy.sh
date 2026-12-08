#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
HOST="${DEPLOY_HOST:-nyx-vps}"
URL="${DEPLOY_URL:-https://poczta.mromanowski.eu}"
pnpm -r typecheck
pnpm -C apps/web build
rsync -a --delete apps/web/dist/ "$HOST:/opt/nyx-mail/web/"
rsync -a --delete apps/api/src "$HOST:/opt/nyx-mail/api/"
rsync -a apps/api/package.json "$HOST:/opt/nyx-mail/api/package.json"
ssh "$HOST" 'cd /opt/nyx-mail/api && PATH=/opt/node24/bin:$PATH npm install --omit=dev --ignore-scripts --no-audit --no-fund --loglevel=error && chown -R root:root /opt/nyx-mail && systemctl restart nyx-mail && sleep 1 && systemctl is-active nyx-mail'
curl -fsS "$URL/api/health" && echo
