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

echo "=== 5/10: Frontend Linter (oxlint) ==="
(cd frontend && npm run lint)

echo "=== 6/10: Monorepo ESLint Check ==="
npm run lint

echo "=== 7/10: Frontend Unit & Security Tests ==="
(cd frontend && npm test)

echo "=== 8/10: Frontend Production Build ==="
(cd frontend && npm run build)

echo "=== 9/10: Desktop TypeScript Check ==="
(cd desktop && npx tsc --noEmit)

echo "=== 10/11: Static Security & Quality Guards ==="
node scripts/guards.mjs

echo "=== 11/11: Prettier Format Check ==="
npm run format:check

echo "🎉 VERIFICATION COMPLETED SUCCESSFULLY!"
