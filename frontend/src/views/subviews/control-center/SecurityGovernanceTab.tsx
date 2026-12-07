import React, { useState } from 'react';
import { Lock, Shield, ShieldAlert, Terminal, Eye } from 'lucide-react';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  Modal,
  Switch,
} from '../../../components/ui';
import type {
  AiPolicyFloor,
  EffectiveGlobalPolicyResponse,
  GlobalPolicyPatch,
  UiExperienceMode,
} from '../../../types';

interface SecurityGovernanceTabProps {
  effectivePolicy: EffectiveGlobalPolicyResponse;
  isSaving: boolean;
  onUpdatePolicy: (patch: GlobalPolicyPatch) => Promise<void>;
  onGoToHarnessTab?: () => void;
}

const PRIVACY_LEVEL_OPTIONS: Array<{
  value: AiPolicyFloor;
  title: string;
  description: string;
}> = [
  {
    value: 'allow_external',
    title: 'Permitir APIs externas (com travas por classificação)',
    description:
      'Documentos públicos/internos podem usar provedores em nuvem; documentos restritos ou confidenciais seguem bloqueados conforme as regras abaixo.',
  },
  {
    value: 'local_only',
    title: 'Somente modelos locais (Ollama / On-Premise)',
    description:
      'Bloqueia provedores externos em qualquer repositório do programa. Nenhum documento sai para nuvem de terceiros.',
  },
  {
    value: 'deny',
    title: 'Bloquear processamento por IA globalmente',
    description:
      'Impede o envio de conteúdo para qualquer provedor de IA até que o administrador flexibilize esta trava.',
  },
];

export const SecurityGovernanceTab: React.FC<SecurityGovernanceTabProps> = ({
  effectivePolicy,
  isSaving,
  onUpdatePolicy,
  onGoToHarnessTab,
}) => {
  const { runtime, policy, locks } = effectivePolicy;
  const [isConsentModalOpen, setIsConsentModalOpen] = useState(false);

  const handleToggleHarness = async (nextEnabled: boolean) => {
    if (locks.harness_blocked_by_runtime) return;
    if (nextEnabled) {
      setIsConsentModalOpen(true);
      return;
    }
    await onUpdatePolicy({
      default_mode: 'direct-api',
      harness: { enabled: false },
    });
  };

  const handleConfirmHarnessConsent = async () => {
    await onUpdatePolicy({
      harness: {
        enabled: true,
        consent_accepted: true,
      },
    });
    setIsConsentModalOpen(false);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Runtime & Escopo */}
      <Card>
        <CardHeader
          title="Perfil de Runtime & Precedência"
          subtitle="Configurações definidas aqui valem para todo o programa. Nenhum repositório (.project.config.json) pode enfraquecer estas travas."
          actions={
            <Badge variant={runtime === 'web' ? 'info' : 'purple'} hasDot>
              {runtime === 'web' ? 'Runtime: Web Cloud' : 'Runtime: Desktop Local'}
            </Badge>
          }
        />
        <CardContent>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '16px',
                padding: '12px 14px',
                borderRadius: '10px',
                background: 'var(--bg-subtle, rgba(148, 163, 184, 0.08))',
                border: '1px solid var(--border-subtle, rgba(148, 163, 184, 0.2))',
              }}
            >
              <div>
                <div style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--text-primary)' }}>
                  Modo de Experiência da Interface
                </div>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                  No modo Essencial, parâmetros técnicos de API ficam ocultos para times não
                  técnicos.
                </div>
              </div>
              <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                {(['simple', 'advanced'] as UiExperienceMode[]).map((mode) => {
                  const active = policy.ui_experience_mode === mode;
                  return (
                    <Button
                      key={mode}
                      size="sm"
                      variant={active ? 'primary' : 'secondary'}
                      disabled={isSaving}
                      onClick={() => onUpdatePolicy({ ui_experience_mode: mode })}
                    >
                      {mode === 'simple' ? 'Essencial' : 'Avançado'}
                    </Button>
                  );
                })}
              </div>
            </div>

            <Switch
              checked={Boolean(policy.docs_only_filter)}
              disabled={isSaving}
              onChange={(checked) => onUpdatePolicy({ docs_only_filter: checked })}
              label={
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <Eye size={14} /> Foco em Documentação (ocultar arquivos de código na árvore)
                </span>
              }
              description="Recomendado para times não técnicos quando o repositório ainda contém pastas de código-fonte."
            />
          </div>
        </CardContent>
      </Card>

      {/* Piso Mínimo de Privacidade */}
      <Card>
        <CardHeader
          title="Piso Mínimo de Privacidade & Dados (LGPD)"
          subtitle="Define o limite máximo permitido em qualquer repositório aberto no Contexos."
          actions={<Shield size={18} style={{ color: 'var(--color-primary)' }} />}
        />
        <CardContent>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {PRIVACY_LEVEL_OPTIONS.map((opt) => {
              const selected = policy.privacy.min_policy === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={isSaving}
                  onClick={() => onUpdatePolicy({ privacy: { min_policy: opt.value } })}
                  style={{
                    textAlign: 'left',
                    padding: '12px 14px',
                    borderRadius: '10px',
                    border: selected
                      ? '1.5px solid var(--color-primary, #1a73e8)'
                      : '1px solid var(--border-subtle, rgba(148, 163, 184, 0.25))',
                    background: selected
                      ? 'var(--color-primary-container, rgba(26, 115, 232, 0.08))'
                      : 'transparent',
                    cursor: isSaving ? 'wait' : 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                  }}
                >
                  <div
                    style={{
                      fontSize: '13px',
                      fontWeight: 600,
                      color: 'var(--text-primary)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span>{opt.title}</span>
                    {selected && (
                      <Badge variant="primary" size="sm">
                        Ativo
                      </Badge>
                    )}
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                    {opt.description}
                  </div>
                </button>
              );
            })}

            <div
              style={{
                borderTop: '1px solid var(--border-subtle, rgba(148, 163, 184, 0.2))',
                paddingTop: '12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <Switch
                checked={policy.privacy.block_external_for_confidential}
                disabled={isSaving}
                onChange={(checked) =>
                  onUpdatePolicy({ privacy: { block_external_for_confidential: checked } })
                }
                label="Bloquear IA para documentos Confidenciais"
                description="Impede envio de documentos classificados como 'confidential' mesmo se o .project.config.json tentar liberar."
              />
              <Switch
                checked={policy.privacy.block_external_for_restricted}
                disabled={isSaving}
                onChange={(checked) =>
                  onUpdatePolicy({ privacy: { block_external_for_restricted: checked } })
                }
                label="Restringir documentos Restritos apenas para provedores locais"
                description="Exige provedor local (Ollama / On-Premise) para documentos classificados como 'restricted'."
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Protocolo do Modo Harness */}
      <Card>
        <CardHeader
          title="Protocolo do Modo Harness (Antigravity CLI)"
          subtitle="O modo API é o padrão inicial. O modo Harness executa a CLI oficial do Antigravity localmente no Desktop."
          actions={
            <Badge
              variant={
                locks.harness_blocked_by_runtime
                  ? 'neutral'
                  : policy.harness.enabled
                    ? 'warning'
                    : 'subtle'
              }
              icon={
                locks.harness_blocked_by_runtime || !policy.harness.enabled ? (
                  <Lock size={12} />
                ) : (
                  <Terminal size={12} />
                )
              }
            >
              {locks.harness_blocked_by_runtime
                ? 'Bloqueado (Web)'
                : policy.harness.enabled
                  ? 'Harness Habilitado'
                  : 'Harness Bloqueado'}
            </Badge>
          }
        />
        <CardContent>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {locks.harness_blocked_by_runtime ? (
              <AlertBanner
                type="info"
                title="Indisponível no Runtime Web"
                message="Em ambiente Web/Nuvem, a execução de CLIs locais é fisicamente bloqueada pelo servidor (HTTP 403). Utilize o modo API na aba 'API & Controles'."
              />
            ) : (
              <>
                <AlertBanner
                  type="warning"
                  title="Aviso sobre a fronteira do modo Harness"
                  message="O modo Harness orquestra o binário oficial do Antigravity (agy) instalado na sua máquina, fora da sandbox de ferramentas nativas do Contexos, com acesso de leitura e escrita ao workspace local."
                />

                <Switch
                  checked={policy.harness.enabled}
                  disabled={isSaving}
                  onChange={handleToggleHarness}
                  label="Habilitar modo Harness (Antigravity)"
                  description={
                    policy.harness.enabled && policy.harness.consent_accepted_at
                      ? `Consentimento registrado em ${new Date(policy.harness.consent_accepted_at).toLocaleString()}.`
                      : 'Desabilitado por padrão. Exige leitura dos avisos e confirmação explícita.'
                  }
                />

                {policy.harness.enabled && onGoToHarnessTab && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<Terminal size={14} />}
                      onClick={onGoToHarnessTab}
                    >
                      Verificar dependências e preflight do Harness
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Modal de Aviso e Consentimento Explícito */}
      <Modal
        isOpen={isConsentModalOpen}
        onClose={() => setIsConsentModalOpen(false)}
        title="Habilitar modo Harness (Antigravity)"
        subtitle="Leia atentamente como o modo Harness opera antes de liberar a alternância no chat."
        icon={<ShieldAlert size={20} />}
        size="md"
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', width: '100%' }}>
            <Button variant="secondary" onClick={() => setIsConsentModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" isLoading={isSaving} onClick={handleConfirmHarnessConsent}>
              Li os avisos e habilito o Harness
            </Button>
          </div>
        }
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            fontSize: '13px',
            lineHeight: 1.55,
          }}
        >
          <p style={{ margin: 0, color: 'var(--text-primary)' }}>
            Ao habilitar o modo <strong>Harness</strong>, você passa a poder alternar entre os modos{' '}
            <strong>API</strong> e <strong>Harness</strong> diretamente no Copilot:
          </p>
          <ul
            style={{
              margin: 0,
              paddingLeft: '20px',
              color: 'var(--text-muted)',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            }}
          >
            <li>
              O agente roda através do executável local <code>agy</code> fora da sandbox isolada das
              ferramentas nativas do Contexos.
            </li>
            <li>
              Dependendo das ações aprovadas, a CLI pode ler e editar arquivos do workspace local.
            </li>
            <li>
              Exige ter o <strong>Antigravity CLI</strong> e o <strong>Git</strong> instalados e
              autenticados nesta máquina (verificável na aba <em>Harness (Antigravity)</em>).
            </li>
            <li>
              Escopo atual: apenas o harness <strong>Antigravity</strong> é suportado neste ciclo.
            </li>
          </ul>
        </div>
      </Modal>
    </div>
  );
};
