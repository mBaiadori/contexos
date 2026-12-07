import React, { useState } from 'react';
import { Cpu, Shield, Sliders, Terminal } from 'lucide-react';
import {
  AlertBanner,
  Badge,
  PageBody,
  PageContainer,
  PageHeader,
  Spinner,
  Tabs,
  type TabItem,
} from '../../components/ui';
import { useAI } from '../../context/AIContext';
import type { GlobalPolicyPatch } from '../../types';
import { SecurityGovernanceTab } from './control-center/SecurityGovernanceTab';
import { ApiControlsTab } from './control-center/ApiControlsTab';
import { HarnessAntigravityTab } from './control-center/HarnessAntigravityTab';

type ControlCenterTab = 'security' | 'api' | 'harness';

export const ControlCenterSubView: React.FC = () => {
  const { globalPolicy, updateGlobalPolicy, aiSettings, saveAISettings } = useAI();
  const [activeTab, setActiveTab] = useState<ControlCenterTab>('security');
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const handleUpdatePolicy = async (patch: GlobalPolicyPatch) => {
    setIsSaving(true);
    setFeedback(null);
    const res = await updateGlobalPolicy(patch);
    setIsSaving(false);
    if (res.ok) {
      setFeedback({ type: 'success', message: 'Política global atualizada com sucesso.' });
    } else {
      setFeedback({
        type: 'error',
        message: res.error || 'Erro ao atualizar a política global.',
      });
    }
  };

  if (!globalPolicy) {
    return (
      <PageContainer>
        <PageBody>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '10px',
              padding: '48px 0',
            }}
          >
            <Spinner size="md" />
            <span style={{ fontSize: '13.5px', color: 'var(--text-muted)' }}>
              Carregando Central de Controle Global...
            </span>
          </div>
        </PageBody>
      </PageContainer>
    );
  }

  const isWeb = globalPolicy.runtime === 'web';
  const effectiveTab: ControlCenterTab = isWeb && activeTab === 'harness' ? 'security' : activeTab;

  const tabs: TabItem<ControlCenterTab>[] = [
    {
      id: 'security',
      label: 'Segurança & Governança Global',
      icon: <Shield size={15} />,
    },
    {
      id: 'api',
      label: 'API & Controles',
      icon: <Cpu size={15} />,
    },
    ...(!isWeb
      ? [
          {
            id: 'harness' as ControlCenterTab,
            label: 'Harness (Antigravity)',
            icon: <Terminal size={15} />,
            badge: globalPolicy.policy.harness.enabled ? 'Ativo' : 'Bloqueado',
            badgeVariant: (globalPolicy.policy.harness.enabled ? 'warning' : 'neutral') as
              'warning' | 'neutral',
          },
        ]
      : []),
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Central de Controle Global"
        subtitle="Regras gerais de segurança, privacidade, modo API e protocolo Harness válidas para todo o programa."
        icon={<Sliders size={22} />}
        badge={
          <Badge variant={isWeb ? 'info' : 'purple'} size="sm">
            {isWeb ? 'Web Cloud' : 'Desktop Local'}
          </Badge>
        }
      >
        <Tabs tabs={tabs} activeTab={effectiveTab} onChange={setActiveTab} variant="underline" />
      </PageHeader>

      <PageBody>
        <div
          style={{
            maxWidth: '960px',
            width: '100%',
            margin: '0 auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '20px',
          }}
        >
          {feedback && (
            <AlertBanner
              type={feedback.type}
              title={feedback.message}
              onClose={() => setFeedback(null)}
            />
          )}

          {effectiveTab === 'security' && (
            <SecurityGovernanceTab
              effectivePolicy={globalPolicy}
              isSaving={isSaving}
              onUpdatePolicy={handleUpdatePolicy}
              onGoToHarnessTab={isWeb ? undefined : () => setActiveTab('harness')}
            />
          )}

          {effectiveTab === 'api' && (
            <ApiControlsTab
              effectivePolicy={globalPolicy}
              aiSettings={aiSettings}
              isSaving={isSaving}
              onUpdatePolicy={handleUpdatePolicy}
              onSaveAISettings={async (payload) =>
                saveAISettings(
                  payload.provider,
                  payload.model,
                  payload.api_key,
                  payload.custom_endpoint
                )
              }
            />
          )}

          {effectiveTab === 'harness' && !isWeb && (
            <HarnessAntigravityTab
              effectivePolicy={globalPolicy}
              aiSettings={aiSettings}
              onSaveCliPath={async (cliPath) =>
                saveAISettings(
                  aiSettings?.provider || 'gemini',
                  aiSettings?.model || 'gemini-2.5-flash',
                  undefined,
                  undefined,
                  { antigravity_cli_path: cliPath }
                )
              }
            />
          )}
        </div>
      </PageBody>
    </PageContainer>
  );
};

export default ControlCenterSubView;
