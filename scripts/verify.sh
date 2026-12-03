#!/usr/bin/env bash
set -e

echo "=== 1/9: Server TypeScript Check ==="
(cd server && npx tsc --noEmit)

echo "=== 2/9: Server Unit Tests ==="
(cd server && npm test)

echo "=== 3/9: Frontend Standard TypeScript Check ==="
(cd frontend && npx tsc -p tsconfig.app.json --noEmit)

echo "=== 4/9: Frontend Strict TypeScript Check ==="
(cd frontend && npx tsc -p tsconfig.strict.json --noEmit)

echo "=== 5/9: Frontend Linter (oxlint) ==="
(cd frontend && npm run lint)

echo "=== 6/9: Frontend Unit & Security Tests ==="
(cd frontend && npm test)

echo "=== 7/9: Frontend Production Build ==="
(cd frontend && npm run build)

echo "=== 8/9: Desktop TypeScript Check ==="
(cd desktop && npx tsc --noEmit)

echo "=== 9/9: Static Security & Quality Guards ==="
node scripts/guards.mjs

echo "🎉 VERIFICATION COMPLETED SUCCESSFULLY!"
