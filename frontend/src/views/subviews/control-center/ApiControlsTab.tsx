import React, { useState, useEffect } from 'react';
import { Cpu, SlidersHorizontal, CheckCircle2, AlertTriangle } from 'lucide-react';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  FormField,
  Input,
  Switch,
} from '../../../components/ui';
import type {
  AISettingsState,
  EffectiveGlobalPolicyResponse,
  GlobalPolicyPatch,
} from '../../../types';

interface ApiControlsTabProps {
  effectivePolicy: EffectiveGlobalPolicyResponse;
  aiSettings: AISettingsState | null;
  isSaving: boolean;
  onUpdatePolicy: (patch: GlobalPolicyPatch) => Promise<void>;
  onSaveAISettings: (payload: {
    provider: string;
    model: string;
    api_key?: string;
    custom_endpoint?: string;
  }) => Promise<boolean>;
}

const PROVIDER_OPTIONS = [
  { id: 'gemini', label: 'Google Gemini', defaultModel: 'gemini-2.5-flash' },
  { id: 'openai', label: 'OpenAI', defaultModel: 'gpt-4o-mini' },
  { id: 'anthropic', label: 'Anthropic Claude', defaultModel: 'claude-3-7-sonnet' },
  { id: 'ollama', label: 'Ollama / Endpoint Local', defaultModel: 'llama3.3' },
];

export const ApiControlsTab: React.FC<ApiControlsTabProps> = ({
  effectivePolicy,
  aiSettings,
  isSaving,
  onUpdatePolicy,
  onSaveAISettings,
}) => {
  const { policy } = effectivePolicy;
  const isAdvanced = policy.ui_experience_mode === 'advanced';

  const [provider, setProvider] = useState(aiSettings?.provider || 'gemini');
  const [model, setModel] = useState(aiSettings?.model || 'gemini-2.5-flash');
  const [apiKey, setApiKey] = useState('');
  const [customEndpoint, setCustomEndpoint] = useState(
    aiSettings?.custom_endpoint || 'http://localhost:11434/v1'
  );

  const [maxTokens, setMaxTokens] = useState(String(policy.api_controls.max_context_tokens));
  const [timeoutMs, setTimeoutMs] = useState(String(policy.api_controls.request_timeout_ms));
  const [fallbackProvider, setFallbackProvider] = useState(
    policy.api_controls.fallback_provider || ''
  );
  const [allowCustomEndpoints, setAllowCustomEndpoints] = useState(
    policy.api_controls.allow_custom_endpoints
  );
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSaved, setLocalSaved] = useState<string | null>(null);

  useEffect(() => {
    if (aiSettings) {
      setProvider(aiSettings.provider || 'gemini');
      setModel(aiSettings.model || 'gemini-2.5-flash');
      if (aiSettings.custom_endpoint) {
        setCustomEndpoint(aiSettings.custom_endpoint);
      }
    }
  }, [aiSettings]);

  useEffect(() => {
    setMaxTokens(String(policy.api_controls.max_context_tokens));
    setTimeoutMs(String(policy.api_controls.request_timeout_ms));
    setFallbackProvider(policy.api_controls.fallback_provider || '');
    setAllowCustomEndpoints(policy.api_controls.allow_custom_endpoints);
  }, [policy.api_controls]);

  const handleSaveApiProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setLocalSaved(null);

    const ok = await onSaveAISettings({
      provider,
      model: model.trim() || 'gemini-2.5-flash',
      ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
      ...(allowCustomEndpoints && customEndpoint.trim()
        ? { custom_endpoint: customEndpoint.trim() }
        : {}),
    });

    if (ok) {
      setApiKey('');
      setLocalSaved('Configuração do modo API salva com sucesso.');
    } else {
      setLocalError('Não foi possível salvar as credenciais/modelo do modo API.');
    }
  };

  const handleSaveAdvancedControls = async () => {
    setLocalError(null);
    setLocalSaved(null);
    const parsedTokens = Number.parseInt(maxTokens, 10);
    const parsedTimeout = Number.parseInt(timeoutMs, 10);

    if (!Number.isInteger(parsedTokens) || parsedTokens < 1024 || parsedTokens > 2000000) {
      setLocalError('Limite de tokens deve estar entre 1024 e 2000000.');
      return;
    }
    if (!Number.isInteger(parsedTimeout) || parsedTimeout < 5000 || parsedTimeout > 600000) {
      setLocalError('Timeout deve estar entre 5000 ms e 600000 ms.');
      return;
    }

    await onUpdatePolicy({
      api_controls: {
        allow_custom_endpoints: allowCustomEndpoints,
        max_context_tokens: parsedTokens,
        request_timeout_ms: parsedTimeout,
        fallback_provider: fallbackProvider.trim() || null,
      },
    });
    setLocalSaved('Controles avançados de API atualizados.');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <AlertBanner
        type="info"
        title="Aviso sobre a fronteira do modo API"
        message="No modo API, o assistente opera via servidor usando ferramentas controladas de documentação (sem acesso livre ao terminal). Verifique o provedor ativo: provedores em nuvem recebem o texto permitido pela política LGPD e geram custo por uso na chave configurada; endpoints locais (Ollama) mantêm os dados na infraestrutura local."
      />

      {localError && (
        <AlertBanner type="error" title={localError} onClose={() => setLocalError(null)} />
      )}
      {localSaved && (
        <AlertBanner type="success" title={localSaved} onClose={() => setLocalSaved(null)} />
      )}

      {/* Visão Essencial (sempre visível, limpa para não-técnicos) */}
      <Card>
        <CardHeader
          title="Conexão & Perfil do Modo API"
          subtitle="Configuração pronta para uso em Desktop e Web."
          actions={
            <Badge
              variant={aiSettings?.has_key || provider === 'ollama' ? 'success' : 'warning'}
              icon={
                aiSettings?.has_key || provider === 'ollama' ? (
                  <CheckCircle2 size={12} />
                ) : (
                  <AlertTriangle size={12} />
                )
              }
            >
              {aiSettings?.has_key
                ? 'Chave configurada'
                : provider === 'ollama'
                  ? 'Endpoint local'
                  : 'Chave pendente'}
            </Badge>
          }
        />
        <CardContent>
          <form
            onSubmit={handleSaveApiProfile}
            style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
          >
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <FormField label="Provedor de IA">
                <select
                  className="ui-input"
                  value={provider}
                  onChange={(e) => {
                    const nextProv = e.target.value;
                    setProvider(nextProv);
                    const found = PROVIDER_OPTIONS.find((p) => p.id === nextProv);
                    if (found) setModel(found.defaultModel);
                  }}
                >
                  {PROVIDER_OPTIONS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </FormField>

              <FormField label="Modelo Padrão">
                <Input
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="ex: gemini-2.5-flash"
                />
              </FormField>
            </div>

            {provider !== 'ollama' && (
              <FormField
                label="Chave de API"
                helperText={
                  aiSettings?.has_key
                    ? 'Já existe uma chave salva. Preencha apenas se desejar substituí-la.'
                    : 'Armazenada localmente no cofre/configuração do servidor; nunca exposta no navegador.'
                }
              >
                <Input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={aiSettings?.has_key ? '•••••••••••• (mantida)' : 'Cole a API Key'}
                />
              </FormField>
            )}

            {(provider === 'ollama' || isAdvanced) && allowCustomEndpoints && (
              <FormField
                label="Endpoint Customizado (OpenAI-Compatible / Ollama)"
                helperText="Validado contra SSRF no servidor."
              >
                <Input
                  value={customEndpoint}
                  onChange={(e) => setCustomEndpoint(e.target.value)}
                  placeholder="http://localhost:11434/v1"
                />
              </FormField>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <Button type="submit" variant="primary" leftIcon={<Cpu size={14} />}>
                Salvar Perfil API
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Visão Avançada */}
      <Card>
        <CardHeader
          title="Controles Avançados de API"
          subtitle={
            isAdvanced
              ? 'Ajustes finos de contexto, timeout, endpoints e fallback para administradores e devs.'
              : 'Ative o modo Avançado na aba Segurança & Governança (ou abaixo) para ajustar limites operacionais.'
          }
          actions={
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<SlidersHorizontal size={14} />}
              disabled={isSaving}
              onClick={() =>
                onUpdatePolicy({ ui_experience_mode: isAdvanced ? 'simple' : 'advanced' })
              }
            >
              {isAdvanced ? 'Voltar para Essencial' : 'Mostrar Controles Avançados'}
            </Button>
          }
        />
        {isAdvanced && (
          <CardContent>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <Switch
                checked={allowCustomEndpoints}
                disabled={isSaving}
                onChange={setAllowCustomEndpoints}
                label="Permitir endpoints customizados (Ollama / Proxy Corporativo)"
                description="Quando desabilitado, bloqueia o uso de URLs customizadas na configuração do provedor."
              />

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
                <FormField label="Limite de Tokens de Contexto" helperText="1024 a 2.000.000">
                  <Input
                    type="number"
                    min={1024}
                    max={2000000}
                    value={maxTokens}
                    onChange={(e) => setMaxTokens(e.target.value)}
                  />
                </FormField>

                <FormField label="Timeout da Chamada (ms)" helperText="5000 a 600000">
                  <Input
                    type="number"
                    min={5000}
                    max={600000}
                    value={timeoutMs}
                    onChange={(e) => setTimeoutMs(e.target.value)}
                  />
                </FormField>

                <FormField
                  label="Provedor de Fallback (opcional)"
                  helperText="ex: ollama ou openai"
                >
                  <Input
                    value={fallbackProvider}
                    onChange={(e) => setFallbackProvider(e.target.value)}
                    placeholder="nenhum"
                  />
                </FormField>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Button variant="primary" isLoading={isSaving} onClick={handleSaveAdvancedControls}>
                  Salvar Controles Avançados
                </Button>
              </div>
            </div>
          </CardContent>
        )}
      </Card>
    </div>
  );
};
