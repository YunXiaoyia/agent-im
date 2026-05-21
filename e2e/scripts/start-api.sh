#!/usr/bin/env bash
set -euo pipefail

ROOT="/home/yunyi/Desktop/Bytedance_cmp/agent-im"
cd "$ROOT"

export NODE_ENV=test
export JWT_SECRET=e2e-test-secret
export HOST=127.0.0.1
export CORS_ALLOWLIST=http://127.0.0.1:5173
export DATABASE_URL=file:/home/yunyi/Desktop/Bytedance_cmp/agent-im/apps/api/prisma/e2e-test.db

rm -f "$ROOT/apps/api/prisma/e2e-test.db" "$ROOT/apps/api/prisma/e2e-test.db-journal"

pnpm --filter api exec prisma generate
pnpm --filter api build
pnpm --filter api exec prisma migrate deploy
sqlite3 "$ROOT/apps/api/prisma/e2e-test.db" < "$ROOT/e2e/scripts/seed-e2e.sql"

cd "$ROOT/apps/api"

exec node dist/index.js
