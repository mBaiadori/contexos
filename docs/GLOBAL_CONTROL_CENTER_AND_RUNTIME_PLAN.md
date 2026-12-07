# Plano Mestre: Central de Controle Global, Perfis de Runtime (`desktop` / `web`) e Core Git Unificado

> **Documento de Arquitetura Prática e Avaliação de Execução**  
> **ADR Associado:** [ADR 002 — Central de Controle Global, Runtime e Core Git](./adr/002-central-controle-global-runtime-e-git-core.md)  
> **Referência de Segurança:** [THREAT_MODEL.md](./THREAT_MODEL.md) | **Invariantes:** [CONSTRAINTS.md](../CONSTRAINTS.md)

---

## 1. Visão Geral e Princípios Invariantes

Este plano consolida a arquitetura para operar o **Contexos** como plataforma de governança de especificações, regras de negócio e jornadas em dois modos de entrega (**Desktop local** e **Web leve em nuvem**), sem duplicar o motor Git e garantindo avisos claros e travas globais em ambos os modos de IA.

### Princípios Invariantes

1. **Transparência sobre Risco (sem falsa dicotomia "seguro vs. inseguro"):**
   - Tanto o modo **API** (`direct-api`) quanto o modo **Harness** (`antigravity`) possuem fronteiras de confiança e responsabilidades do usuário. Ambos exibem avisos objetivos sobre destino de dados, permissões, custos e impacto.
2. **Política Global Acima do Repositório:**
   - Travas de segurança, habilitação do Harness, política mínima de privacidade e limites de API pertencem às **Configurações Gerais do Programa**, nunca ao `.project.config.json` de cada repositório. Um repositório pode apenas **restringir mais**, nunca relaxar travas globais.
3. **Core Git Único e Centralizado:**
   - `git-core.ts`, `git-validate.ts`, `git-queries.ts`, `git-ops.ts`, `git.service.ts` e `drafts-trash.service.ts` formam um único motor centralizado para Desktop e Web, preservando `shell: false`, validação estrita de refs/paths e escrita atômica.
4. **Escopo Inicial Focado em Antigravity (`agy`):**
   - O único harness CLI habilitado neste ciclo é o **Antigravity**, restrito ao runtime `desktop` e atrás de protocolo de bloqueio explícito. `ClaudeCodeAdapter` permanece desativado por flag experimental.
5. **Separação Docs/Governança vs. Código de Engenharia:**
   - Repositórios de documentação/negócio operados no Contexos não expõem código de aplicação; o time de engenharia conecta-se ao repositório de documentação em modo somente-leitura a partir da própria IDE.
6. **Conformidade Estrita com o Threat Model (`shell: false`):**
   - Nenhuma rotina do sistema executa shell livre para instalar dependências ou rodar comandos do usuário.

---

## 2. Arquitetura Alvo: Fronteiras, Runtime e Git Core Unificado

```mermaid
flowchart TD
    subgraph UI["Frontend SPA (Visão Simples vs. Avançada)"]
        Editor["Editor Estilo Notion + Rich Diff + Dicionário"]
        ControlCenter["Central de Controle Global (Segurança & API)"]
        RepoSettings["Configurações do Repositório (.project.config.json)"]
    end

    subgraph RuntimeGate["Camada de Política & Runtime (CONTEXOS_RUNTIME)"]
        PolicyEngine["GlobalPolicyService (Env/Deploy > Global > Repo)"]
        SessionAuth["SessionResolver (Loopback Local vs. Usuário Web)"]
        WorkspaceRes["WorkspaceContextResolver (Repo Único vs. Worktree Isolado)"]
    end

    subgraph Core["Core Unificado do Servidor (Fastify)"]
        GitCore["Git Core Único (git-core / git-ops / git-queries / git-validate)"]
        DirectAPI["DirectApiProvider + native-tools (Padrão Desktop & Web)"]
        AgyAdapter["AntigravityAdapter (Somente Desktop + Opt-in Auditado)"]
        CliPreflight["Preflight Read-Only & Guia de Dependências (SO)"]
    end

    Editor --> SessionAuth
    ControlCenter --> PolicyEngine
    RepoSettings --> PolicyEngine
    SessionAuth --> WorkspaceRes
    WorkspaceRes --> GitCore
    PolicyEngine --> DirectAPI
    PolicyEngine --> AgyAdapter
    ControlCenter --> CliPreflight
```

---

## 3. Matriz Comparativa: Desktop vs. Web (o que é igual e o que muda)

| Dimensão                          | Runtime `desktop` (Local / Offline)                                                | Runtime `web` (Servidor Leve em Nuvem)                                             |
| :-------------------------------- | :--------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------- |
| **Motor Git**                     | **Mesmo Git Core centralizado** (`execFile` com `shell: false`)                    | **Mesmo Git Core centralizado** (`execFile` com `shell: false`)                    |
| **Resolução de Workspace**        | Diretório local único em `projects/<owner>/<repo>`                                 | `git worktree` isolado por usuário/sessão no servidor (mesmo `.git` object store)  |
| **Sessão e Rede**                 | Loopback `127.0.0.1` / `localhost` + `activeSessionToken`                          | Origens/Host configuráveis via env + sessão autenticada individual por usuário     |
| **Modo API (`direct-api`)**       | Disponível (chave do usuário ou endpoint local como Ollama)                        | Disponível (chave/política gerenciada pelo workspace/admin + endpoints permitidos) |
| **Modo Harness (`antigravity`)**  | **Permitido com trava:** desativado por padrão; requer opt-in + alerta + preflight | **Bloqueado fisicamente:** oculto na UI e rejeitado com `HTTP 403` no backend      |
| **Assistência de Instalação CLI** | Preflight read-only + instruções/cópia de comando por SO                           | **Desabilitado**                                                                   |
| **Offline**                       | Clone Git completo na máquina + rascunhos locais                                   | Cache/rascunhos de leitura e edição no navegador (sincroniza ao reconectar)        |

---

## 4. Desenho da Central de Controle Global vs. Repositório

### 4.1 Configurações Gerais do Programa (Central de Controle Global)

Consolida regras que hoje estão ausentes ou espalhadas entre `config.json`, `ProviderManager.ts` e seletores do `AICopilotPanel.tsx`:

1. **Aba Segurança & Governança Global:**
   - Indicador claro do runtime ativo (`Desktop Local` vs. `Web Cloud` — somente-leitura).
   - **Piso Mínimo de Classificação / Privacidade:** define se documentos `restricted` ou `confidential` bloqueiam provedores externos em qualquer projeto (`ai-policy.service.ts` passa a respeitar o piso global).
   - **Protocolo do Modo Harness (Antigravity):**
     - Desligado por padrão (`harness.enabled = false`).
     - Exige aceite explícito de alerta de risco (acesso local ao workspace, execução externa à sandbox de tools do Contexos, requisitos de login/binário local).
     - Registra timestamp e contexto de ativação em trilha de auditoria.
   - **Regras de Bloqueio na Troca de Modo:** no chat/Copilot, o seletor de provedor não pode alternar silenciosamente para **Harness** sem que a trava global esteja habilitada.
2. **Aba API & Controles Avançados ("Melhor dos Dois Mundos"):**
   - **Modo Essencial (Padrão / Não-Técnico):** seleção simplificada de perfil pronto para uso no modo **API**, mantendo termos técnicos ocultos, mas preservando avisos claros de envio de dados e aprovação humana em alterações (`docs_propose_diff`).
   - **Modo Avançado (Desenvolvedores / Admin de API):**
     - Provedor, modelo ativo e endpoint customizado (OpenAI-compatible, Gemini, Anthropic, Ollama/On-Premise com validação SSRF).
     - Controles refinados: limites de contexto/tokens, timeout, parâmetros de geração, fallback, habilitação granular de `native-tools.ts` e diagnóstico de chamadas/latência.
     - Avisos explícitos do modo **API**: destino de dados (externo vs. local), política de classificação aplicada e estimativa/limites de consumo.
3. **Aba Harness & Dependências (visível apenas em `desktop`):**
   - **Preflight Read-Only:** verifica Git, presença do binário `agy` via `validateCliExecutable` (allowlist + permissões seguras) e status de autenticação.
   - **Guia de Instalação por SO (sem execução automática de shell livre):**
     - **macOS:** instruções e comando copiável para Homebrew / instalador oficial.
     - **Windows:** **`winget` como opção primária** (nativo no Windows 10/11, sem bootstrap extra) e **Chocolatey como alternativa secundária** (com alerta explícito sobre privilégios de Administrador/UAC).
     - **Linux:** instruções e comando copiável conforme documentação oficial.
     - Link direto para a documentação oficial e revalidação com um clique após instalação.

### 4.2 Configurações do Repositório (`.project.config.json`)

Mantém exclusivamente o escopo do projeto em [SettingsSubView.tsx](../frontend/src/views/subviews/settings/index.tsx):

- Taxonomias dinâmicas (categorias, tags, badges, status e cores),
- Idiomas e governança linguística do projeto,
- Classificação de documentos/pastas e regras de revisão/PR — **subordinadas** ao piso global.

---

## 5. Marcos Práticos de Execução

### Marco 1 — Política Global, Terminologia de Avisos e Travas no Backend

- **Objetivo:** estabelecer a hierarquia `Runtime/Env > Global > Repo` e proteger todas as rotas antes de construir novas telas.
- **Ações práticas:**
  1. Criar schema e serviço de **Política Global** (`server/src/schemas/global-policy.schema.json` e módulo de política global) separado do `.project.config.json`.
  2. Introduzir `CONTEXOS_RUNTIME` (`desktop` default local, `web` para nuvem) em `server/src/config/constants.ts`.
  3. Alterar provedor padrão de `'antigravity'` para `'direct-api'` em `ProviderManager.ts`, `settings.service.ts` e `copilotStore.ts`.
  4. Ocultar `claude-code` atrás de feature flag experimental desabilitada por padrão (escopo focado em Antigravity).
  5. Bloquear execução de `AntigravityAdapter` (`HTTP 403`) sempre que `runtime === 'web'` ou `globalPolicy.harness.enabled !== true` ou consentimento não registrado.
  6. Garantir no `ai-policy.service.ts` que o `.project.config.json` nunca relaxe restrições da política global.
  7. Atualizar [THREAT_MODEL.md](./THREAT_MODEL.md) cobrindo fronteiras `desktop` vs. `web`, hierarquia Global > Repo e avisos de API/CLI.
- **Critério de aceite:** testes unitários e de segurança validando `403` no modo Web, bloqueio de troca sem consentimento e precedência global sobre repo hostil.

### Marco 2 — Central de Controle Global & Fluxo do Harness no Desktop

- **Objetivo:** entregar na UI a Central de Controle unificada com separação clara entre Global e Repositório, além do protocolo de avisos e preflight do Harness (Antigravity).
- **Ações práticas:**
  1. Criar rota/visão dedicada para a **Central de Controle Global** no frontend (separada de `SettingsSubView` do repositório).
  2. Implementar fluxo de habilitação do modo **Harness** (Desktop only, escopo Antigravity): modal de aviso claro, registro de aceite, preflight read-only (`agy` + Git + auth) e guia de comandos copiáveis (`Homebrew`, `winget` primário / `Chocolatey` alternativo + docs oficiais).
  3. Exibir avisos claros também no modo **API** (destino externo vs. local, política de documentos sensíveis e revisão obrigatória de patches).
  4. Ajustar `AICopilotPanel.tsx` e `CopilotModelSelector.tsx` para respeitar o estado das travas globais, redirecionando o usuário para a Central de Controle caso tente usar **Harness** bloqueado.
- **Critério de aceite:** usuário não consegue habilitar **Harness** diretamente pelo chat sem passar pelo protocolo global; em modo Web, opções de **Harness** e instaladores não aparecem.

### Marco 3 — Evolução do Modo API ("Melhor dos Dois Mundos")

- **Objetivo:** tornar o modo **API** completo, fluido e suficiente para o dia a dia de usuários não técnicos, ao mesmo tempo em que oferece controles refinados para devs/admins.
- **Ações práticas:**
  1. Implementar streaming real token-a-token no `DirectApiProvider.ts` (eliminando emissão em bloco único).
  2. Expandir `native-tools.ts` com ferramentas orientadas a governança de regras e jornadas:
     - Busca textual/trechos nos documentos do repositório,
     - Validador estrutural de quality gates da especificação (órfãos, frontmatter, termos fora do dicionário, checklist do rigor),
     - Análise de impacto entre documentos linkados.
  3. Construir o modo **Avançado de API** na Central de Controle (endpoints compatíveis, limites de tokens/contexto, fallback, timeout, controles de `native-tools` e diagnóstico de chamadas), mantendo o **Modo Essencial** limpo para não técnicos.
- **Critério de aceite:** fluxo ponta a ponta de criar, revisar via rich diff e validar uma especificação executa 100% via `direct-api` com streaming e quality gates ativos.

### Marco 4 — Runtime Web Leve Multi-Usuário com Core Git Único

- **Objetivo:** permitir replicação do servidor para nuvem leve preservando integralmente o core Git centralizado.
- **Ações práticas:**
  1. Parametrizar `CORS`, `Host` e política de cookies (`Secure` quando HTTPS) em `server/src/app.ts` conforme `CONTEXOS_RUNTIME=web`.
  2. Evoluir `server/src/security/session.ts` e `storage.ts` para suportar sessões isoladas por usuário autenticado no modo Web (sem compartilhar `activeSessionToken` nem `config.json` único entre usuários).
  3. Introduzir `WorkspaceContextResolver` mantendo `git-core.ts`, `git-ops.ts`, `git-queries.ts` e `git.service.ts` inalterados no núcleo: em `desktop` aponta para `projects/<owner>/<repo>`; em `web` resolve worktree/checkout isolado por usuário/sessão.
  4. Consolidar filtro/suporte para repositórios dedicados exclusivamente à documentação/governança (sem código de engenharia exposto na árvore).
- **Critério de aceite:** dois usuários simultâneos no modo `web` editam e versionam documentos no mesmo repositório remoto via o mesmo Git Core sem colisão de working tree, sem acesso a CLI local e passando integralmente no `npm run verify`.

---

## 6. Decisões Consolidadas & Padrões Adotados

- [x] **Nomenclatura oficial dos modos na UI:** **`API`** e **`Harness`** (escopo inicial do Harness restrito ao Antigravity).
- [x] **Assistência de instalação no Windows (padrão recomendado):** **`winget`** como opção primária (nativo no Windows 10/11, sem precisar instalar gerenciador prévio) + **`Chocolatey`** como alternativa documentada (com aviso de Admin/UAC).
- [x] **Isolamento de workspace no Marco 4 (Web — padrão recomendado):** **`git worktree` isolado por usuário/sessão no disco do servidor**, porque reutiliza 100% do mesmo core Git (`git-core`, `git-ops`, `git-queries`, grafo de versões) do Desktop com baixo uso de disco em repositórios de documentação.
- [ ] Manter `npm run verify` obrigatório ao final de cada marco, sem relaxar `CONSTRAINTS.md` ou `scripts/guards.mjs`.
