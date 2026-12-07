import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ContexosRuntime,
  getContexosRuntime,
  getGlobalPolicyPath,
  isExperimentalClaudeCliEnabled,
} from '../../config/constants.js';
import { loadConfig } from '../../config/storage.js';
import { writeJsonAtomic } from '../../utils/atomic-write.js';
import { validateCliExecutable } from '../../utils/cli-validate.js';
import { executeGit } from '../../utils/git-core.js';
import { validateJsonSchema } from '../../utils/schema.validator.js';
import type { ProviderId } from '../ai/providers/provider.types.js';

export type AiPolicyFloor = 'allow_external' | 'local_only' | 'deny';
export type UiExperienceMode = 'simple' | 'advanced';
export type DefaultAiMode = 'direct-api' | 'antigravity';

export interface GlobalSecurityPolicy {
  version: 1;
  default_mode: DefaultAiMode;
  ui_experience_mode: UiExperienceMode;
  docs_only_filter?: boolean;
  privacy: {
    min_policy: AiPolicyFloor;
    block_external_for_confidential: boolean;
    block_external_for_restricted: boolean;
  };
  harness: {
    enabled: boolean;
    consent_accepted: boolean;
    consent_accepted_at: string | null;
    consent_version: string | null;
    allowed_provider: 'antigravity';
  };
  api_controls: {
    allow_custom_endpoints: boolean;
    max_context_tokens: number;
    request_timeout_ms: number;
    fallback_provider: string | null;
    enabled_tools: string[] | null;
  };
}

export interface GlobalPolicyPatch {
  default_mode?: DefaultAiMode;
  ui_experience_mode?: UiExperienceMode;
  docs_only_filter?: boolean;
  privacy?: Partial<GlobalSecurityPolicy['privacy']>;
  harness?: Partial<Omit<GlobalSecurityPolicy['harness'], 'allowed_provider'>>;
  api_controls?: Partial<GlobalSecurityPolicy['api_controls']>;
}

export interface EffectiveGlobalPolicyResponse {
  runtime: ContexosRuntime;
  policy: GlobalSecurityPolicy;
  locks: {
    harness_blocked_by_runtime: boolean;
    experimental_claude_enabled: boolean;
  };
}

export interface HarnessInstallOption {
  manager: string;
  label: string;
  recommended: boolean;
  command: string;
  notes?: string;
}

export interface HarnessPreflightResponse {
  supported: boolean;
  runtime: ContexosRuntime;
  reason?: string;
  os_platform?: NodeJS.Platform;
  checks?: {
    git_installed: boolean;
    git_version: string;
    cli_found: boolean;
    cli_path: string | null;
    cli_error?: string;
    cli_authenticated: boolean;
    auth_details: string;
  };
  install_guides?: {
    official_docs_url: string;
    macos: HarnessInstallOption[];
    windows: HarnessInstallOption[];
    linux: HarnessInstallOption[];
  };
}

export class GlobalPolicyError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 400, code = 'GLOBAL_POLICY_ERROR') {
    super(message);
    this.name = 'GlobalPolicyError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export const HARNESS_CONSENT_VERSION = '1.0';

export const DEFAULT_GLOBAL_POLICY: GlobalSecurityPolicy = {
  version: 1,
  default_mode: 'direct-api',
  ui_experience_mode: 'simple',
  docs_only_filter: false,
  privacy: {
    min_policy: 'allow_external',
    block_external_for_confidential: true,
    block_external_for_restricted: true,
  },
  harness: {
    enabled: false,
    consent_accepted: false,
    consent_accepted_at: null,
    consent_version: null,
    allowed_provider: 'antigravity',
  },
  api_controls: {
    allow_custom_endpoints: true,
    max_context_tokens: 128000,
    request_timeout_ms: 60000,
    fallback_provider: null,
    enabled_tools: null,
  },
};

function cloneDefaults(): GlobalSecurityPolicy {
  return {
    version: 1,
    default_mode: DEFAULT_GLOBAL_POLICY.default_mode,
    ui_experience_mode: DEFAULT_GLOBAL_POLICY.ui_experience_mode,
    docs_only_filter: DEFAULT_GLOBAL_POLICY.docs_only_filter,
    privacy: { ...DEFAULT_GLOBAL_POLICY.privacy },
    harness: { ...DEFAULT_GLOBAL_POLICY.harness },
    api_controls: {
      ...DEFAULT_GLOBAL_POLICY.api_controls,
      enabled_tools: null,
    },
  };
}

function mergeWithDefaults(
  raw: Partial<GlobalSecurityPolicy> | null | undefined
): GlobalSecurityPolicy {
  const base = cloneDefaults();
  if (!raw || typeof raw !== 'object') return base;

  const merged: GlobalSecurityPolicy = {
    version: 1,
    default_mode: raw.default_mode === 'antigravity' ? 'antigravity' : 'direct-api',
    ui_experience_mode: raw.ui_experience_mode === 'advanced' ? 'advanced' : 'simple',
    docs_only_filter:
      typeof raw.docs_only_filter === 'boolean' ? raw.docs_only_filter : base.docs_only_filter,
    privacy: {
      min_policy:
        raw.privacy?.min_policy === 'deny' ||
        raw.privacy?.min_policy === 'local_only' ||
        raw.privacy?.min_policy === 'allow_external'
          ? raw.privacy.min_policy
          : base.privacy.min_policy,
      block_external_for_confidential:
        typeof raw.privacy?.block_external_for_confidential === 'boolean'
          ? raw.privacy.block_external_for_confidential
          : base.privacy.block_external_for_confidential,
      block_external_for_restricted:
        typeof raw.privacy?.block_external_for_restricted === 'boolean'
          ? raw.privacy.block_external_for_restricted
          : base.privacy.block_external_for_restricted,
    },
    harness: {
      enabled: Boolean(raw.harness?.enabled),
      consent_accepted: Boolean(raw.harness?.consent_accepted),
      consent_accepted_at:
        typeof raw.harness?.consent_accepted_at === 'string'
          ? raw.harness.consent_accepted_at
          : null,
      consent_version:
        typeof raw.harness?.consent_version === 'string' ? raw.harness.consent_version : null,
      allowed_provider: 'antigravity',
    },
    api_controls: {
      allow_custom_endpoints:
        typeof raw.api_controls?.allow_custom_endpoints === 'boolean'
          ? raw.api_controls.allow_custom_endpoints
          : base.api_controls.allow_custom_endpoints,
      max_context_tokens:
        typeof raw.api_controls?.max_context_tokens === 'number' &&
        Number.isInteger(raw.api_controls.max_context_tokens)
          ? raw.api_controls.max_context_tokens
          : base.api_controls.max_context_tokens,
      request_timeout_ms:
        typeof raw.api_controls?.request_timeout_ms === 'number' &&
        Number.isInteger(raw.api_controls.request_timeout_ms)
          ? raw.api_controls.request_timeout_ms
          : base.api_controls.request_timeout_ms,
      fallback_provider:
        typeof raw.api_controls?.fallback_provider === 'string'
          ? raw.api_controls.fallback_provider
          : null,
      enabled_tools: Array.isArray(raw.api_controls?.enabled_tools)
        ? raw.api_controls.enabled_tools.filter((t): t is string => typeof t === 'string')
        : null,
    },
  };

  // Invariante: se não houver consentimento válido, o Harness não pode permanecer ativo
  if (!merged.harness.consent_accepted) {
    merged.harness.enabled = false;
  }
  if (!merged.harness.enabled && merged.default_mode === 'antigravity') {
    merged.default_mode = 'direct-api';
  }

  return merged;
}

function findAgyBinaryReadOnly(): {
  found: boolean;
  realPath: string | null;
  error?: string;
} {
  const cfg = loadConfig();
  const customPath = (
    cfg.settings?.antigravity_cli_path ||
    process.env.ANTIGRAVITY_CLI_PATH ||
    ''
  ).trim();

  if (customPath) {
    const res = validateCliExecutable(customPath, ['agy', 'antigravity']);
    if (res.valid && res.realPath) {
      return { found: true, realPath: res.realPath };
    }
    return {
      found: false,
      realPath: null,
      error: res.error || `Caminho configurado inválido: ${customPath}`,
    };
  }

  const home = process.env.HOME || os.homedir();
  const candidates = [
    path.join(home, '.local', 'bin', 'agy'),
    '/usr/local/bin/agy',
    '/opt/homebrew/bin/agy',
    path.join(home, '.antigravity', 'antigravity', 'bin', 'agy'),
    path.join(home, '.antigravity-ide', 'antigravity-ide', 'bin', 'agy'),
  ];

  const pathEnv = process.env.PATH || '';
  for (const dir of pathEnv.split(path.delimiter)) {
    const trimmed = dir.trim();
    if (!trimmed) continue;
    candidates.push(path.join(trimmed, 'agy'));
    if (process.platform === 'win32') {
      candidates.push(path.join(trimmed, 'agy.exe'));
      candidates.push(path.join(trimmed, 'antigravity.exe'));
    }
  }

  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate);
    const res = validateCliExecutable(candidate, ['agy', 'antigravity']);
    if (res.valid && res.realPath) {
      return { found: true, realPath: res.realPath };
    }
  }

  return {
    found: false,
    realPath: null,
    error: 'Executável oficial do Antigravity (agy) não localizado nos diretórios padrão ou PATH.',
  };
}

export class GlobalPolicyService {
  loadStoredPolicy(): GlobalSecurityPolicy {
    const policyPath = getGlobalPolicyPath();
    if (!fs.existsSync(policyPath)) {
      return cloneDefaults();
    }

    try {
      const raw = fs.readFileSync(policyPath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<GlobalSecurityPolicy>;
      return mergeWithDefaults(parsed);
    } catch {
      return cloneDefaults();
    }
  }

  getEffectiveGlobalPolicy(): EffectiveGlobalPolicyResponse {
    const runtime = getContexosRuntime();
    const stored = this.loadStoredPolicy();
    const isWeb = runtime === 'web';

    const effectivePolicy: GlobalSecurityPolicy = isWeb
      ? {
          ...stored,
          default_mode: 'direct-api',
          harness: {
            ...stored.harness,
            enabled: false,
          },
        }
      : stored;

    return {
      runtime,
      policy: effectivePolicy,
      locks: {
        harness_blocked_by_runtime: isWeb,
        experimental_claude_enabled: isExperimentalClaudeCliEnabled(),
      },
    };
  }

  updateGlobalPolicy(patch: GlobalPolicyPatch): EffectiveGlobalPolicyResponse {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw new GlobalPolicyError('Payload de política global inválido.', 400, 'INVALID_PAYLOAD');
    }

    const runtime = getContexosRuntime();
    const current = this.loadStoredPolicy();

    const nextHarnessEnabled =
      patch.harness?.enabled !== undefined
        ? Boolean(patch.harness.enabled)
        : current.harness.enabled;

    if (runtime === 'web' && nextHarnessEnabled) {
      throw new GlobalPolicyError(
        'Modo Harness desabilitado no runtime Web. Apenas o modo API é permitido em ambiente servidor/nuvem.',
        403,
        'HARNESS_BLOCKED_BY_RUNTIME'
      );
    }

    const nextConsentAccepted =
      patch.harness?.consent_accepted !== undefined
        ? Boolean(patch.harness.consent_accepted)
        : current.harness.consent_accepted;

    if (nextHarnessEnabled && !nextConsentAccepted) {
      throw new GlobalPolicyError(
        'Para ativar o modo Harness é obrigatório ler os avisos de risco e confirmar o consentimento explícito.',
        400,
        'HARNESS_CONSENT_REQUIRED'
      );
    }

    let consentAcceptedAt = current.harness.consent_accepted_at;
    let consentVersion = current.harness.consent_version;

    if (nextHarnessEnabled && nextConsentAccepted) {
      if (!current.harness.enabled || !current.harness.consent_accepted) {
        consentAcceptedAt = new Date().toISOString();
        consentVersion = HARNESS_CONSENT_VERSION;
      }
    } else if (!nextConsentAccepted) {
      consentAcceptedAt = null;
      consentVersion = null;
    }

    const requestedDefaultMode = patch.default_mode ?? current.default_mode;
    if (requestedDefaultMode === 'antigravity' && (runtime === 'web' || !nextHarnessEnabled)) {
      throw new GlobalPolicyError(
        'Não é possível definir Harness como modo padrão enquanto o protocolo Harness estiver bloqueado ou desativado.',
        403,
        'HARNESS_NOT_ENABLED'
      );
    }

    const nextPolicy: GlobalSecurityPolicy = {
      version: 1,
      default_mode: nextHarnessEnabled ? requestedDefaultMode : 'direct-api',
      ui_experience_mode: patch.ui_experience_mode ?? current.ui_experience_mode,
      docs_only_filter:
        patch.docs_only_filter !== undefined
          ? Boolean(patch.docs_only_filter)
          : current.docs_only_filter,
      privacy: {
        min_policy: patch.privacy?.min_policy ?? current.privacy.min_policy,
        block_external_for_confidential:
          patch.privacy?.block_external_for_confidential ??
          current.privacy.block_external_for_confidential,
        block_external_for_restricted:
          patch.privacy?.block_external_for_restricted ??
          current.privacy.block_external_for_restricted,
      },
      harness: {
        enabled: nextHarnessEnabled,
        consent_accepted: nextConsentAccepted,
        consent_accepted_at: consentAcceptedAt,
        consent_version: consentVersion,
        allowed_provider: 'antigravity',
      },
      api_controls: {
        allow_custom_endpoints:
          patch.api_controls?.allow_custom_endpoints ?? current.api_controls.allow_custom_endpoints,
        max_context_tokens:
          patch.api_controls?.max_context_tokens ?? current.api_controls.max_context_tokens,
        request_timeout_ms:
          patch.api_controls?.request_timeout_ms ?? current.api_controls.request_timeout_ms,
        fallback_provider:
          patch.api_controls?.fallback_provider !== undefined
            ? patch.api_controls.fallback_provider
            : current.api_controls.fallback_provider,
        enabled_tools:
          patch.api_controls?.enabled_tools !== undefined
            ? patch.api_controls.enabled_tools
            : current.api_controls.enabled_tools,
      },
    };

    const validation = validateJsonSchema('global-policy', nextPolicy);
    if (!validation.valid) {
      throw new GlobalPolicyError(
        `Configuração de política global inválida: ${(validation.errors || []).join('; ')}`,
        400,
        'INVALID_GLOBAL_POLICY_SCHEMA'
      );
    }

    writeJsonAtomic(getGlobalPolicyPath(), nextPolicy);
    return this.getEffectiveGlobalPolicy();
  }

  assertProviderAllowed(providerId: ProviderId): {
    allowed: boolean;
    statusCode?: number;
    reason?: string;
  } {
    const effective = this.getEffectiveGlobalPolicy();

    if (providerId === 'direct-api') {
      return { allowed: true };
    }

    if (effective.runtime === 'web') {
      return {
        allowed: false,
        statusCode: 403,
        reason:
          'Modo Harness bloqueado no runtime Web. Utilize o modo API na Central de Controle Global.',
      };
    }

    if (providerId === 'claude-code') {
      if (!effective.locks.experimental_claude_enabled) {
        return {
          allowed: false,
          statusCode: 403,
          reason:
            'Provedor Claude Code desabilitado neste ciclo. O escopo atual do modo Harness suporta apenas Antigravity.',
        };
      }
      if (!effective.policy.harness.enabled || !effective.policy.harness.consent_accepted) {
        return {
          allowed: false,
          statusCode: 403,
          reason:
            'Modo Harness desabilitado nas Configurações Gerais. Habilite o protocolo na Central de Controle Global.',
        };
      }
      return { allowed: true };
    }

    if (providerId === 'antigravity') {
      if (!effective.policy.harness.enabled || !effective.policy.harness.consent_accepted) {
        return {
          allowed: false,
          statusCode: 403,
          reason:
            'Modo Harness (Antigravity) bloqueado pelas travas globais. Acesse a Central de Controle Global para ler os avisos e habilitar o uso.',
        };
      }
      return { allowed: true };
    }

    return {
      allowed: false,
      statusCode: 403,
      reason: `Provedor '${providerId}' não autorizado pela política global vigente.`,
    };
  }

  /**
   * Aplica os controles globais de API (`api_controls`) sobre configurações e ferramentas de uma chamada LLM.
   */
  applyApiControls<
    T extends {
      provider?: string;
      model?: string;
      api_key?: string;
      custom_endpoint?: string;
      allowed_tools?: string[];
    },
  >(
    rawSettings: T,
    callerAllowedTools?: string[]
  ): {
    aiSettings: T & { custom_endpoint: string; allowed_tools?: string[] };
    apiControls: GlobalSecurityPolicy['api_controls'];
  } {
    const apiControls = this.getEffectiveGlobalPolicy().policy.api_controls;
    const policyTools =
      Array.isArray(apiControls.enabled_tools) && apiControls.enabled_tools.length > 0
        ? apiControls.enabled_tools
        : null;

    let effectiveTools: string[] | undefined = callerAllowedTools ?? rawSettings.allowed_tools;
    if (policyTools) {
      if (Array.isArray(effectiveTools)) {
        const policySet = new Set(policyTools);
        effectiveTools = effectiveTools.filter((t) => policySet.has(t));
      } else {
        effectiveTools = [...policyTools];
      }
    }

    const aiSettings = {
      ...rawSettings,
      custom_endpoint: apiControls.allow_custom_endpoints ? rawSettings.custom_endpoint || '' : '',
      ...(effectiveTools !== undefined ? { allowed_tools: effectiveTools } : {}),
    };

    return { aiSettings, apiControls };
  }

  async getHarnessPreflight(): Promise<HarnessPreflightResponse> {
    const runtime = getContexosRuntime();
    if (runtime === 'web') {
      return {
        supported: false,
        runtime: 'web',
        reason: 'Modo Harness desabilitado no runtime Web.',
      };
    }

    let gitInstalled = false;
    let gitVersion = 'Não localizado';
    try {
      const gitRes = await executeGit(['--version'], process.cwd());
      if (gitRes.success) {
        gitInstalled = true;
        gitVersion = gitRes.stdout.trim();
      }
    } catch {
      gitInstalled = false;
    }

    const cliCheck = findAgyBinaryReadOnly();
    const home = process.env.HOME || os.homedir();
    const geminiDir = path.join(home, '.gemini');
    const cliAuthenticated = fs.existsSync(geminiDir);

    return {
      supported: true,
      runtime: 'desktop',
      os_platform: process.platform,
      checks: {
        git_installed: gitInstalled,
        git_version: gitVersion,
        cli_found: cliCheck.found,
        cli_path: cliCheck.realPath,
        cli_error: cliCheck.error,
        cli_authenticated: cliAuthenticated,
        auth_details: cliAuthenticated
          ? 'Diretório de sessão local (~/.gemini) detectado.'
          : 'Autenticação local não detectada (~/.gemini). Execute a CLI do Antigravity para autenticar.',
      },
      install_guides: {
        official_docs_url: 'https://antigravity.google/docs',
        macos: [
          {
            manager: 'homebrew',
            label: 'Homebrew (Recomendado no macOS)',
            recommended: true,
            command: 'brew install --cask antigravity',
            notes:
              'Após instalar, abra o terminal e execute "agy --version" ou "agy auth" conforme a documentação oficial.',
          },
        ],
        windows: [
          {
            manager: 'winget',
            label: 'winget (Nativo no Windows 10/11 — Recomendado)',
            recommended: true,
            command: 'winget install Google.Antigravity',
            notes:
              'Já vem instalado nativamente no Windows 10/11 sem exigir instalação prévia de gerenciador.',
          },
          {
            manager: 'chocolatey',
            label: 'Chocolatey (Alternativa)',
            recommended: false,
            command: 'choco install antigravity -y',
            notes:
              'Requer PowerShell executado como Administrador (UAC) e Chocolatey previamente instalado.',
          },
        ],
        linux: [
          {
            manager: 'official',
            label: 'Instalador / Pacote Oficial Linux',
            recommended: true,
            command: 'curl -fsSL https://antigravity.google/install.sh | sh',
            notes:
              'Revise o script oficial da documentação antes de executar no terminal e valide com "agy --version".',
          },
        ],
      },
    };
  }
}

export const globalPolicyService = new GlobalPolicyService();
