import { IAgentProvider, ProviderId, ProviderStatus } from './provider.types.js';
import { DirectApiProvider } from './DirectApiProvider.js';
import { AntigravityAdapter } from './AntigravityAdapter.js';
import { ClaudeCodeAdapter } from './ClaudeCodeAdapter.js';
import { isExperimentalClaudeCliEnabled } from '../../../config/constants.js';
import { globalPolicyService } from '../../settings/global-policy.service.js';

export class ProviderManager {
  private providers = new Map<ProviderId, IAgentProvider>();
  private defaultProviderId: ProviderId = 'direct-api';

  constructor() {
    this.registerProvider(new DirectApiProvider());
    this.registerProvider(new AntigravityAdapter());
    this.registerProvider(new ClaudeCodeAdapter());
  }

  registerProvider(provider: IAgentProvider): void {
    this.providers.set(provider.id, provider);
  }

  getProvider(id?: ProviderId): IAgentProvider {
    const targetId = id || this.defaultProviderId;
    const provider = this.providers.get(targetId);
    if (!provider) {
      // Fallback seguro para direct-api
      return this.providers.get('direct-api') || this.providers.values().next().value!;
    }
    return provider;
  }

  async listProviders(): Promise<ProviderStatus[]> {
    const statuses: ProviderStatus[] = [];
    const showClaude = isExperimentalClaudeCliEnabled();

    for (const provider of this.providers.values()) {
      if (provider.id === 'claude-code' && !showClaude) {
        continue;
      }

      const policyCheck = globalPolicyService.assertProviderAllowed(provider.id);

      try {
        const st = await provider.getStatus();
        if (!policyCheck.allowed) {
          statuses.push({
            ...st,
            isAvailable: false,
            blockedByPolicy: true,
            blockReason: policyCheck.reason,
            statusMessage: policyCheck.reason || st.statusMessage,
          });
        } else {
          statuses.push({
            ...st,
            blockedByPolicy: false,
          });
        }
      } catch {
        statuses.push({
          id: provider.id,
          name: provider.name,
          description: provider.description,
          mode: provider.mode,
          isAvailable: false,
          isAuthenticated: false,
          blockedByPolicy: !policyCheck.allowed,
          blockReason: policyCheck.reason,
          statusMessage: policyCheck.reason || 'Erro ao verificar disponibilidade',
          capabilities: provider.capabilities,
        });
      }
    }
    return statuses;
  }
}

export const providerManager = new ProviderManager();
