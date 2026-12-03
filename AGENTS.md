# Projeto: Contexos

## Stack e Comandos

- Gerenciador: `npm` (workspaces: `server/`, `frontend/`, `desktop/`)
- Tipagem completa: `npm run typecheck`
- Verificação completa (CI local): `npm run verify`
- Formatação: `npm run format` / `npm run format:check`

## Regras Inegociáveis

1. Nunca commitar segredos, chaves privadas, `.env` ou `.vault.enc`.
2. Validar todo input externo na borda (paths com `getSafeRepoPath`, URLs com `validateUrlForSSRF`, limites de payload/anexos).
3. Não relaxar regras de `CONSTRAINTS.md`, `scripts/guards.mjs` nem silenciar erros de TypeScript (`@ts-ignore`, `any`).
4. Seguir estritamente as diretrizes de UI/Design System e taxonomias dinâmicas em `.agents/AGENTS.md`.
5. Rodar `npm run verify` antes de finalizar qualquer alteração significativa ou release.

## Referências

- Diretrizes de Design & Taxonomias: `.agents/AGENTS.md`
- Papéis e Limites de Agentes: `.agents/rules/agents.md`
- Modelo de Ameaças: `docs/THREAT_MODEL.md`
- Barra de Qualidade: `CONSTRAINTS.md`
- Arquitetura em Grafo: `graphify-out/` (consultar com `graphify query` antes de buscas amplas)
