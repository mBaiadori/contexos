export interface ModelPricing {
  promptPerMillion: number;
  completionPerMillion: number;
  isLocal?: boolean;
}

export const MODEL_PRICING_TABLE: Record<string, ModelPricing> = {
  // Google Gemini
  'gemini-2.5-flash': { promptPerMillion: 0.075, completionPerMillion: 0.3 },
  'gemini-2.0-flash': { promptPerMillion: 0.075, completionPerMillion: 0.3 },
  'gemini-1.5-flash': { promptPerMillion: 0.075, completionPerMillion: 0.3 },
  'gemini-2.5-pro': { promptPerMillion: 1.25, completionPerMillion: 5.0 },
  'gemini-1.5-pro': { promptPerMillion: 1.25, completionPerMillion: 5.0 },
  'gemini-pro': { promptPerMillion: 1.25, completionPerMillion: 5.0 },

  // OpenAI
  'gpt-4o': { promptPerMillion: 2.5, completionPerMillion: 10.0 },
  'gpt-4o-mini': { promptPerMillion: 0.15, completionPerMillion: 0.6 },
  'gpt-4-turbo': { promptPerMillion: 10.0, completionPerMillion: 30.0 },
  'gpt-3.5-turbo': { promptPerMillion: 0.5, completionPerMillion: 1.5 },

  // Anthropic Claude
  'claude-3-5-sonnet-20241022': { promptPerMillion: 3.0, completionPerMillion: 15.0 },
  'claude-3-5-sonnet': { promptPerMillion: 3.0, completionPerMillion: 15.0 },
  'claude-3-7-sonnet': { promptPerMillion: 3.0, completionPerMillion: 15.0 },
  'claude-3-5-haiku': { promptPerMillion: 0.8, completionPerMillion: 4.0 },
  'claude-3-opus': { promptPerMillion: 15.0, completionPerMillion: 75.0 },

  // Connected Agents & Local Models
  antigravity: { promptPerMillion: 0.0, completionPerMillion: 0.0, isLocal: true },
  'claude-code': { promptPerMillion: 3.0, completionPerMillion: 15.0 },
  ollama: { promptPerMillion: 0.0, completionPerMillion: 0.0, isLocal: true },
  local: { promptPerMillion: 0.0, completionPerMillion: 0.0, isLocal: true },
};

/**
 * Estima tokens com base no comprimento do texto (aprox. 3.8 caracteres por token para código e texto pt/en)
 */
export function estimateTokens(text: string | undefined | null): number {
  if (!text) return 0;
  return Math.ceil(text.length / 3.8);
}

/**
 * Resolve a tabela de preços para um modelo específico
 */
export function getPricingForModel(modelName: string): ModelPricing {
  const normalized = (modelName || '').toLowerCase().trim();

  if (
    normalized.includes('ollama') ||
    normalized.includes('local') ||
    normalized.includes('llama')
  ) {
    return { promptPerMillion: 0.0, completionPerMillion: 0.0, isLocal: true };
  }
  if (normalized.includes('antigravity') || normalized.includes('agy')) {
    return { promptPerMillion: 0.0, completionPerMillion: 0.0, isLocal: true };
  }
  if (normalized.includes('claude-3-5-haiku') || normalized.includes('claude-haiku')) {
    return MODEL_PRICING_TABLE['claude-3-5-haiku'];
  }
  if (
    normalized.includes('claude-3-5-sonnet') ||
    normalized.includes('claude-3-7-sonnet') ||
    normalized.includes('claude-code') ||
    normalized.includes('sonnet')
  ) {
    return MODEL_PRICING_TABLE['claude-3-5-sonnet'];
  }
  if (normalized.includes('gpt-4o-mini')) {
    return MODEL_PRICING_TABLE['gpt-4o-mini'];
  }
  if (normalized.includes('gpt-4o') || normalized.includes('gpt-4')) {
    return MODEL_PRICING_TABLE['gpt-4o'];
  }
  if (
    normalized.includes('gemini-2.5-pro') ||
    normalized.includes('gemini-1.5-pro') ||
    normalized.includes('gemini-pro')
  ) {
    return MODEL_PRICING_TABLE['gemini-2.5-pro'];
  }
  if (normalized.includes('gemini')) {
    return MODEL_PRICING_TABLE['gemini-2.5-flash'];
  }

  // Padrão (Flash tier)
  return MODEL_PRICING_TABLE['gemini-2.5-flash'];
}

export interface TokenCostResult {
  costUsd: number;
  formula: string;
  isLocal: boolean;
  promptRate: number;
  completionRate: number;
}

/**
 * Calcula o custo estimado em dólares USD com base no modelo e quantidade de tokens
 */
export function calculateTokenCost(
  modelName: string,
  promptTokens: number,
  completionTokens: number
): TokenCostResult {
  const pricing = getPricingForModel(modelName);

  if (pricing.isLocal) {
    return {
      costUsd: 0,
      formula: 'Execução Local / CLI Harness (Custo: $0.00)',
      isLocal: true,
      promptRate: 0,
      completionRate: 0,
    };
  }

  const promptCost = (promptTokens / 1_000_000) * pricing.promptPerMillion;
  const completionCost = (completionTokens / 1_000_000) * pricing.completionPerMillion;
  const totalCost = promptCost + completionCost;

  const formula = `(${promptTokens.toLocaleString()} in × $${pricing.promptPerMillion}/1M) + (${completionTokens.toLocaleString()} out × $${pricing.completionPerMillion}/1M) = $${totalCost.toFixed(6)}`;

  return {
    costUsd: totalCost,
    formula,
    isLocal: false,
    promptRate: pricing.promptPerMillion,
    completionRate: pricing.completionPerMillion,
  };
}
