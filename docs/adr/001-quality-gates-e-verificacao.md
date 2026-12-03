# ADR 001: Estratégia de Quality Gates Locais e Verificação

- **Status:** Aceito
- **Data:** 2026-12-03
- **Contexto:** Erros de tipagem no frontend (como atributos não padrão em JSX sem cobertura de `@ts-ignore`) só eram detectados no CI remoto após o push, atrasando releases e gerando retrabalho.
- **Decisão:**
  1. Manter um `pre-commit` rápido com **Husky + `lint-staged`** (`oxlint` no frontend e `prettier --write` nos arquivos modificados).
  2. Adicionar um `pre-push` com **checagem de TypeScript (`npm run typecheck`)** cobrindo `server`, `frontend` (`tsconfig.app.json` + `tsconfig.strict.json`) e `desktop`.
  3. Espelhar no `scripts/verify.sh` (`npm run verify`) todos os gates de tipagem, lint, testes, build e `scripts/guards.mjs` exigidos pelo CI.
- **Consequência:** Commits permanecem rápidos (segundos) enquanto erros de tipo e regressões são barrados localmente antes do push e do release.
