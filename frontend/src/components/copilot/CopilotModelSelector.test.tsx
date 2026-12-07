import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { CopilotModelSelector } from './CopilotModelSelector';
import type { EffectiveGlobalPolicyResponse } from '../../types';

function makePolicy(
  runtime: 'desktop' | 'web',
  harnessEnabled: boolean,
  experimentalClaude = false
): EffectiveGlobalPolicyResponse {
  return {
    runtime,
    policy: {
      version: 1,
      default_mode: 'direct-api',
      ui_experience_mode: 'simple',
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
        allow_custom_endpoints: true,
        max_context_tokens: 128000,
        request_timeout_ms: 60000,
        fallback_provider: null,
        enabled_tools: null,
      },
    },
    locks: {
      harness_blocked_by_runtime: runtime === 'web',
      experimental_claude_enabled: experimentalClaude,
    },
  };
}

describe('CopilotModelSelector', () => {
  const onSelectModel = vi.fn();
  const onSelectProvider = vi.fn();
  const onSelectCliModel = vi.fn();
  const onOpenSettings = vi.fn();
  const onOpenControlCenter = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('exibe rótulos API e Harness e redireciona à Central Global quando Harness está bloqueado', () => {
    render(
      <CopilotModelSelector
        activeModel="gemini-2.5-flash"
        activeProvider="gemini"
        activeProviderId="direct-api"
        isApiConfigured={true}
        globalPolicy={makePolicy('desktop', false, false)}
        onSelectModel={onSelectModel}
        onSelectProvider={onSelectProvider}
        onSelectCliModel={onSelectCliModel}
        onOpenSettings={onOpenSettings}
        onOpenControlCenter={onOpenControlCenter}
      />
    );

    const trigger = screen.getByTitle(
      'Clique para trocar o modo (API / Harness) ou o modelo de IA'
    );
    fireEvent.click(trigger);

    expect(screen.getByTitle('Modo API (Backend + Tools Controladas)')).toBeTruthy();
    const harnessBtn = screen.getByTitle(
      'Modo Harness bloqueado — clique para habilitar na Central Global'
    );
    expect(harnessBtn).toBeTruthy();
    expect(screen.queryByText('Claude')).toBeNull();

    fireEvent.click(harnessBtn);

    expect(onOpenControlCenter).toHaveBeenCalledTimes(1);
    expect(onSelectProvider).not.toHaveBeenCalled();
  });

  it('em runtime web oculta a opção Harness completamente', () => {
    render(
      <CopilotModelSelector
        activeModel="gemini-2.5-flash"
        activeProvider="gemini"
        activeProviderId="direct-api"
        isApiConfigured={true}
        globalPolicy={makePolicy('web', false, true)}
        onSelectModel={onSelectModel}
        onSelectProvider={onSelectProvider}
        onSelectCliModel={onSelectCliModel}
        onOpenSettings={onOpenSettings}
        onOpenControlCenter={onOpenControlCenter}
      />
    );

    const trigger = screen.getByTitle(
      'Clique para trocar o modo (API / Harness) ou o modelo de IA'
    );
    fireEvent.click(trigger);

    expect(screen.getByTitle('Modo API (Backend + Tools Controladas)')).toBeTruthy();
    expect(screen.queryByText('Harness')).toBeNull();
    expect(screen.queryByText('Claude')).toBeNull();
  });
});
