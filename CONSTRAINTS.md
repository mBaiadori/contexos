# CONSTRAINTS.md — Barra de Qualidade e Invariantes (Contexos)

Regras inegociáveis do repositório. Nenhuma alteração deve relaxar estes critérios sem aprovação explícita.

## 1. Segurança e Fronteiras de Entrada

- **Path Traversal:** Todo acesso a arquivos de repositório no servidor deve passar por `getSafeRepoPath` (ou equivalentes validados em `server/src/config/constants.ts`).
- **SSRF:** Toda requisição HTTP para URL externa no servidor deve usar `validateUrlForSSRF` / `safeFetch`.
- **Segredos:** Nunca commitar `.env`, `.vault.enc`, tokens, chaves privadas ou credenciais reais.
- **Execução e DOM:** Respeitar integralmente os limites de `scripts/guards.mjs` (sem `new Function`, sem `dangerouslySetInnerHTML` não sanitizado, sem `any` em código novo).

## 2. Tipagem e Qualidade de Código

- **TypeScript estrito:** Não silenciar erros com `@ts-ignore`, `@ts-expect-error` sem justificativa técnica documentada ou `any`.
- **Atributos HTML não padrão em JSX:** Usar spread tipado em vez de `@ts-ignore` (ex.: `{...({ webkitdirectory: "", directory: "" } as Record<string, string>)}`).
- **Taxonomias e Design System:** Seguir `.agents/AGENTS.md` (cores dinâmicas de `.project.config.json`, Material Design 3 tokens e ícones padronizados).

## 3. Verificação Obrigatória

- Antes de concluir qualquer entrega, rodar `npm run verify` (cobrindo `tsc` de `server`, `frontend` app + strict e `desktop`, testes unitários, `oxlint`, build de produção e `scripts/guards.mjs`).
