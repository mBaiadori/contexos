# ADR 002: Central de Controle Global, Perfis de Runtime (`desktop` / `web`) e Core Git Unificado

- **Status:** Proposto (em avaliação)
- **Data:** 2026-12-07
- **Relacionado:** [ADR 001](./001-quality-gates-e-verificacao.md), [THREAT_MODEL.md](../THREAT_MODEL.md), [GLOBAL_CONTROL_CENTER_AND_RUNTIME_PLAN.md](../GLOBAL_CONTROL_CENTER_AND_RUNTIME_PLAN.md)

---

## Contexto

O Contexos está consolidando sua fronteira de produto como plataforma de governança de especificações, regras de negócio, jornadas e dicionário ubíquo para times não técnicos e técnicos — mantendo o código-fonte de engenharia em repositório separado (consumido pela IDE do desenvolvedor em modo leitura sobre a documentação).

A análise da base atual identificou quatro lacunas estruturais para operar simultaneamente em **Desktop local** e em **Web (servidor leve em nuvem)**:

1. **Ausência de travas e políticas globais do programa:** configurações globais de segurança, provedor padrão (`'antigravity'` como default em `ProviderManager`, `settings.service.ts` e `copilotStore.ts`) e troca de modo no chat ocorrem sem protocolo de bloqueio global nem separação formal frente às configurações por repositório (`.project.config.json`).
2. **Necessidade de avisos transparentes nos dois modos (API e Harness):** nenhum dos modos é inerentemente "isento de risco". Tanto o modo **API** (egresso de dados para terceiros, custo, instruções de prompt) quanto o modo **Harness** (execução via CLI fora da sandbox de ferramentas do Contexos, acesso ao workspace local, dependências no SO) exigem avisos claros, consentimento informado e limites configuráveis.
3. **Acoplamento atual do servidor a uso local único:** `app.ts`, `session.ts` e `storage.ts` assumem loopback (`localhost`/`127.0.0.1`), um único `activeSessionToken` global e diretório único em `projects/`, impedindo replicação direta para ambiente Web multi-usuário.
4. **Preservação de um único motor Git:** mesmo adicionando um perfil Web baseado em servidor, as operações de Git e governança de versões não devem ser duplicadas em duas implementações distintas.

---

## Decisões Arquiteturais

### 1. Hierarquia de Segurança e Separação Global vs. Repositório

As travas de segurança do aplicativo residem nas **Configurações Gerais do Programa (Central de Controle Global)**, com precedência estrita de cima para baixo:

1. **Nível 1 — Perfil de Runtime & Política de Deploy (`CONTEXOS_RUNTIME = desktop | web`, variáveis de ambiente):** imutável pela interface do usuário. Em `web`, desabilita fisicamente rotas e UI de execução de CLIs locais (`HTTP 403`).
2. **Nível 2 — Central de Controle Global:** define provedor padrão (`direct-api`), protocolo de habilitação do Harness, piso mínimo de política de privacidade/dados, controles avançados de API, limites operacionais e perfil de interface (`Simples` vs. `Avançado`).
3. **Nível 3 — Configuração do Repositório (`.project.config.json`):** controla taxonomias, idiomas e classificações locais de documentos.

**Invariante:** um repositório clonado ou importado **só pode aplicar regras mais restritivas** que a política global (ex.: marcar documentos como `confidential`), jamais enfraquecer travas definidas nos Níveis 1 ou 2.

---

### 2. Modos de IA com Avisos Explícitos e Escopo Inicial no Antigravity

Evita-se rotular os modos como "seguro" vs. "inseguro". Ambos operam com fronteiras de confiança distintas e devem exibir avisos explícitos:

- **Modo API (`direct-api`) — Padrão inicial:**
  - Executa no backend via API + catálogo controlado de ferramentas (`native-tools.ts`), sem acesso livre a shell do sistema operacional.
  - **Avisos obrigatórios:** destino dos dados (provedor externo vs. endpoint local), aplicação das regras de classificação (`ai-policy.service.ts`), limites de custo/payload e responsabilidade pelas instruções enviadas.
  - **Controles avançados na Central:** endpoints compatíveis (ex.: Ollama/On-Premise), seleção de modelos, timeouts, fallback e política por classificação, mantendo uma visão simplificada pronta para usuários não técnicos.
- **Modo Harness (`antigravity`) — Opcional apenas no Desktop:**
  - **Escopo inicial:** suporte oficial exclusivo ao **Antigravity (`agy`)** neste ciclo (`ClaudeCodeAdapter` permanece oculto atrás de feature flag experimental).
  - **Protocolo de bloqueio nas Configurações Gerais:** desabilitado por padrão; a ativação exige habilitar explicitamente na Central de Controle após leitura de alerta claro (escopo de acesso ao workspace, execução externa ao sandbox de tools do Contexos e requisitos locais) com registro de consentimento.
  - **Assistência de dependências alinhada ao `THREAT_MODEL.md`:** preflight read-only (`validateCliExecutable` + detecção de Git/autenticação) e guia nativo por SO — **Homebrew** (macOS), **`winget` como padrão no Windows** (com **Chocolatey** como alternativa e alerta de privilégio Admin/UAC) e guia Linux — sempre com cópia do comando oficial / link para documentação oficial. É vedada invocação arbitrária de shell (`shell: false` permanece obrigatório).

---

### 3. Motor Git Único e Centralizado para Desktop e Web

Todo o core Git (`git-core.ts`, `git-validate.ts`, `git-queries.ts`, `git-ops.ts`, `git.service.ts` e `drafts-trash.service.ts`) permanece **único, centralizado e compartilhado** entre `desktop` e `web`, preservando `execFile`/`spawn` com `shell: false`, validação estrita de referências e escrita atômica.

A diferença entre Desktop e Web fica isolada na camada de resolução de contexto (`WorkspaceContextResolver`) antes de invocar o core Git:

- **Em `desktop`:** resolve para o diretório local único (`projects/<owner>/<repo>`) e credenciais do usuário local.
- **Em `web`:** resolve para **`git worktree` isolado por usuário/sessão** sobre o clone base no disco do servidor (preservando integralmente `git-core`, `git-ops`, `git-queries` e o grafo de versões sem colisão de working tree e com baixo custo de disco por compartilhar o banco de objetos `.git`), usando o token Git vinculado à sessão autenticada.

---

## Consequências

### Positivas

- **Zero duplicação do core Git:** bugfixes, hardening contra command injection e regras de versionamento valem igualmente para Desktop e Web.
- **Proteção contra repositórios hostis:** `.project.config.json` deixa de poder sobrepor política de segurança do aplicativo.
- **Transparência real:** usuários técnicos e não técnicos recebem avisos honestos tanto sobre egress/custo de API quanto sobre execução local de CLI.
- **Caminho incremental para Nuvem leve:** permite evoluir o servidor atual para Web sem reescrever o frontend nem o motor Git.

### Trade-offs e Riscos

- **Refatoração de sessão e armazenamento para Web:** `session.ts`, `storage.ts` e `app.ts` precisarão suportar sessões por usuário e isolamento de worktree antes de exposição em nuvem pública.
- **Paridade de experiência no Modo API:** como o modo **API** (`direct-api`) passa a ser o padrão para não técnicos e Web, o `DirectApiProvider` exigirá streaming real e ferramentas mais completas de busca/quality gates para não depender do **Harness**.
