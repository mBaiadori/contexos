# Papéis e Limites dos Agentes (Contexos)

## Implementador

- **Autônomo para:** editar código em `server/`, `frontend/` e `desktop/`, criar/atualizar testes unitários, rodar `npm run typecheck`, `npm run verify` e `graphify update .`.
- **Exige aprovação humana:**
  - Alterar `docs/THREAT_MODEL.md`, `CONSTRAINTS.md` ou `scripts/guards.mjs`.
  - Alterar fluxos de autenticação, criptografia (`.vault.enc`), permissões de acesso ou `validateUrlForSSRF`.
  - Alterar workflows de CI/CD (`.github/workflows/`), publicar releases (`npm run release`) ou fazer `git push --force` em tags/branches.

## Revisor

- **Foco:** checar validação de entrada (path traversal, SSRF, limites de payload), tratamento de erros sem vazar segredos, cobertura de testes para caminhos críticos e aderência a `.agents/AGENTS.md`.
