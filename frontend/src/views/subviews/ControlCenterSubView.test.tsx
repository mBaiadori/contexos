import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { ControlCenterSubView } from './ControlCenterSubView';
import { useAI } from '../../context/AIContext';
import { API } from '../../services/api';
import type { EffectiveGlobalPolicyResponse } from '../../types';

vi.mock('../../context/AIContext', () => ({
  useAI: vi.fn(),
}));

vi.mock('../../services/api', () => ({
  API: {
    getHarnessPreflight: vi.fn(),
  },
}));

function makeEffectivePolicy(
  runtime: 'desktop' | 'web',
  harnessEnabled = false
): EffectiveGlobalPolicyResponse {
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
        consent_accepted_at: harnessEnabled ? '2026-12-07T12:00:00.000Z' : null,
        consent_version: harnessEnabled ? '1.0' : null,
        allowed_provider: 'antigravity',
      },
      api_controls: {
        allow_custom_endpoints: true,
        max_context_tokens: 128000,
        request_timeout_ms: 60000,
        fallback_provider: null,
        enabled_tools: null,
      },
    },
    locks: {
      harness_blocked_by_runtime: runtime === 'web',
      experimental_claude_enabled: false,
    },
  };
}

describe('ControlCenterSubView', () => {
  const updateGlobalPolicy = vi.fn();
  const saveAISettings = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    updateGlobalPolicy.mockResolvedValue({ ok: true });
    saveAISettings.mockResolvedValue(true);
    vi.mocked(API.getHarnessPreflight).mockResolvedValue({
      ok: true,
      data: {
        supported: true,
        runtime: 'desktop',
        os_platform: 'darwin',
        checks: {
          git_installed: true,
          git_version: 'git version 2.45.0',
          cli_found: false,
          cli_path: null,
          cli_error: 'Não encontrado',
          cli_authenticated: false,
          auth_details: 'Não autenticado',
        },
        install_guides: {
          official_docs_url: 'https://antigravity.google/docs',
          macos: [
            {
              manager: 'homebrew',
              label: 'Homebrew',
              recommended: true,
              command: 'brew install --cask antigravity',
            },
          ],
          windows: [
            {
              manager: 'winget',
              label: 'winget',
              recommended: true,
              command: 'winget install Google.Antigravity',
            },
          ],
          linux: [
            {
              manager: 'official',
              label: 'Linux',
              recommended: true,
              command: 'curl -fsSL https://antigravity.google/install.sh | sh',
            },
          ],
        },
      },
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('em desktop exige modal de consentimento antes de habilitar o modo Harness', async () => {
    vi.mocked(useAI).mockReturnValue({
      globalPolicy: makeEffectivePolicy('desktop', false),
      updateGlobalPolicy,
      aiSettings: {
        active_provider: 'gemini',
        active_model: 'gemini-2.5-flash',
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        has_key: true,
      },
      saveAISettings,
    } as never);

    render(<ControlCenterSubView />);

    expect(screen.getByText('Central de Controle Global')).toBeTruthy();
    expect(screen.getByText('Segurança & Governança Global')).toBeTruthy();
    expect(screen.getByText('API & Controles')).toBeTruthy();
    expect(screen.getByText('Harness (Antigravity)')).toBeTruthy();
    expect(screen.getByText('Aviso sobre a fronteira do modo Harness')).toBeTruthy();

    const harnessCheckbox = screen.getByText('Habilitar modo Harness (Antigravity)');
    fireEvent.click(harnessCheckbox);

    expect(screen.getByText('Li os avisos e habilito o Harness')).toBeTruthy();
    expect(updateGlobalPolicy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('Li os avisos e habilito o Harness'));

    await waitFor(() => {
      expect(updateGlobalPolicy).toHaveBeenCalledWith({
        harness: {
          enabled: true,
          consent_accepted: true,
        },
      });
    });
  });

  it('em runtime web oculta aba Harness e exibe aviso na aba API & Controles', () => {
    vi.mocked(useAI).mockReturnValue({
      globalPolicy: makeEffectivePolicy('web', false),
      updateGlobalPolicy,
      aiSettings: {
        active_provider: 'gemini',
        active_model: 'gemini-2.5-flash',
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        has_key: true,
      },
      saveAISettings,
    } as never);

    render(<ControlCenterSubView />);

    expect(screen.queryByText('Harness (Antigravity)')).toBeNull();
    expect(screen.getByText('Indisponível no Runtime Web')).toBeTruthy();

    fireEvent.click(screen.getByText('API & Controles'));
    expect(screen.getByText('Aviso sobre a fronteira do modo API')).toBeTruthy();
  });
});
