---
name: safe-route-handler
description: Padrão obrigatório ao criar ou alterar rotas Fastify e handlers de entrada no servidor do Contexos.
---

# Checklist de Route Handler Seguro (Fastify)

1. **Validação de caminho de arquivo/repositório:** resolver sempre via `getSafeRepoPath` / `resolveRepoDir` e rejeitar `..` ou paths fora do workspace.
2. **Validação de URLs externas:** qualquer fetch/webhook deve passar por `validateUrlForSSRF` / `safeFetch`.
3. **Limites de payload e anexos:** validar tipos, tamanhos máximos e rejeitar campos/anexos inválidos com `400` explícito antes de processar ou persistir.
4. **Serialização segura:** evitar referências circulares em logs/SSE/telemetria (usar `safeJsonStringify` quando aplicável).
5. **Testes:** adicionar ao menos 1 teste para o caso válido e 1 teste para entrada inválida/bloqueada.

## Critério de Pronto

- `npm run verify` passando sem erros.
