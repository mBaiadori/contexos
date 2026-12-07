import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { AISettingsModal } from './AISettingsModal';
import { useAI } from '../../context/AIContext';
import { API } from '../../services/api';
import type { EffectiveGlobalPolicyResponse } from '../../types';

vi.mock('../../context/AIContext', () => ({
  useAI: vi.fn(),
}));

vi.mock('../../services/api', () => ({
  API: {
    getAIProviders: vi.fn(),
    getAIModels: vi.fn(),
  },
}));

function makePolicy(
  runtime: 'desktop' | 'web',
  options?: {
    harnessEnabled?: boolean;
    allowCustomEndpoints?: boolean;
    experimentalClaude?: boolean;
  }
): EffectiveGlobalPolicyResponse {
  const harnessEnabled = options?.harnessEnabled ?? false;
  return {
    runtime,
    policy: {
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
        enabled: harnessEnabled,
        consent_accepted: harnessEnabled,
        consent_accepted_at: null,
        consent_version: null,
        allowed_provider: 'antigravity',
      },
      api_controls: {
        allow_custom_endpoints: options?.allowCustomEndpoints ?? true,
        max_context_tokens: 128000,
        request_timeout_ms: 60000,
        fallback_provider: null,
        enabled_tools: null,
      },
    },
    locks: {
      harness_blocked_by_runtime: runtime === 'web',
      experimental_claude_enabled: options?.experimentalClaude ?? false,
    },
  };
}

describe('AISettingsModal', () => {
  const closeSettingsModal = vi.fn();
  const saveAISettings = vi.fn();
  const setActiveProviderId = vi.fn();
  const onOpenControlCenter = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    saveAISettings.mockResolvedValue(true);
    vi.mocked(API.getAIProviders).mockResolvedValue({
      ok: true,
      data: { providers: [] },
    });
    vi.mocked(API.getAIModels).mockResolvedValue({
      ok: true,
      data: { models: ['gemini-2.5-flash'], isDynamic: false },
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('em runtime web oculta a aba CLI (Harness) e bloqueia endpoint customizado quando desabilitado', () => {
    vi.mocked(useAI).mockReturnValue({
      isSettingsModalOpen: true,
      closeSettingsModal,
      aiSettings: {
        provider: 'local',
        model: 'llama3.3',
        has_key: false,
        default_provider: 'direct-api',
      },
      globalPolicy: makePolicy('web', { allowCustomEndpoints: false }),
      saveAISettings,
      activeProviderId: 'direct-api',
      setActiveProviderId,
    } as unknown as ReturnType<typeof useAI>);

    render(<AISettingsModal onOpenControlCenter={onOpenControlCenter} />);

    expect(screen.queryByText('CLI Instalada (Harness)')).toBeNull();
    expect(screen.getByText('Google Gemini')).toBeTruthy();

    fireEvent.click(screen.getByText('Ollama Local'));
    expect(
      screen.getByText('Endpoints customizados estão desabilitados na Central de Controle Global.')
    ).toBeTruthy();
  });

  it('em desktop com Harness bloqueado exibe aviso, oculta Claude experimental e abre Central Global', () => {
    vi.mocked(useAI).mockReturnValue({
      isSettingsModalOpen: true,
      closeSettingsModal,
      aiSettings: {
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        has_key: true,
        default_provider: 'direct-api',
      },
      globalPolicy: makePolicy('desktop', { harnessEnabled: false, experimentalClaude: false }),
      saveAISettings,
      activeProviderId: 'direct-api',
      setActiveProviderId,
    } as unknown as ReturnType<typeof useAI>);

    render(<AISettingsModal onOpenControlCenter={onOpenControlCenter} />);

    const cliTabBtn = screen.getByText('CLI Instalada (Harness)');
    fireEvent.click(cliTabBtn);

    expect(screen.getByText('Modo Harness bloqueado pela Política Global')).toBeTruthy();
    expect(screen.queryByText('Claude Code CLI')).toBeNull();

    const saveBtn = screen.getByRole('button', { name: 'Salvar & Ativar' }) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Abrir Central Global' }));
    expect(closeSettingsModal).toHaveBeenCalledTimes(1);
    expect(onOpenControlCenter).toHaveBeenCalledTimes(1);
  });
});
