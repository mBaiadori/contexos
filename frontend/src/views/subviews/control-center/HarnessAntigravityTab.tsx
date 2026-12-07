import React, { useState, useEffect, useCallback } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  RefreshCw,
  Terminal,
  XCircle,
} from 'lucide-react';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  FormField,
  Input,
  Spinner,
} from '../../../components/ui';
import { API } from '../../../services/api';
import type {
  AISettingsState,
  EffectiveGlobalPolicyResponse,
  HarnessInstallOption,
  HarnessPreflightResponse,
} from '../../../types';

interface HarnessAntigravityTabProps {
  effectivePolicy: EffectiveGlobalPolicyResponse;
  aiSettings: AISettingsState | null;
  onSaveCliPath: (cliPath: string) => Promise<boolean>;
}

type OsGuideKey = 'windows' | 'macos' | 'linux';

export const HarnessAntigravityTab: React.FC<HarnessAntigravityTabProps> = ({
  effectivePolicy,
  aiSettings,
  onSaveCliPath,
}) => {
  const [preflight, setPreflight] = useState<HarnessPreflightResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cliPath, setCliPath] = useState(aiSettings?.antigravity_cli_path || '');
  const [pathStatus, setPathStatus] = useState<string | null>(null);
  const [selectedOs, setSelectedOs] = useState<OsGuideKey>('windows');
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  useEffect(() => {
    setCliPath(aiSettings?.antigravity_cli_path || '');
  }, [aiSettings?.antigravity_cli_path]);

  const runPreflight = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await API.getHarnessPreflight();
      if (res.ok && res.data) {
        setPreflight(res.data);
        if (res.data.os_platform === 'darwin') setSelectedOs('macos');
        else if (res.data.os_platform === 'win32') setSelectedOs('windows');
        else if (res.data.os_platform === 'linux') setSelectedOs('linux');
      } else {
        setErrorMsg(res.data?.error || 'Não foi possível verificar as dependências do Harness.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao executar preflight.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (effectivePolicy.runtime === 'desktop') {
      runPreflight();
    }
  }, [effectivePolicy.runtime, runPreflight]);

  const handleCopyCommand = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(cmd);
      setTimeout(() => setCopiedCmd((prev) => (prev === cmd ? null : prev)), 2000);
    } catch {
      setCopiedCmd(null);
    }
  };

  const handleSaveCustomPath = async () => {
    setPathStatus(null);
    const ok = await onSaveCliPath(cliPath.trim());
    if (ok) {
      setPathStatus('Caminho da CLI salvo. Reexecutando verificação...');
      await runPreflight();
    } else {
      setPathStatus('Falha ao salvar o caminho da CLI.');
    }
  };

  const renderInstallOptions = (options: HarnessInstallOption[]) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      {options.map((opt) => (
        <div
          key={opt.manager}
          style={{
            padding: '12px 14px',
            borderRadius: '10px',
            border: '1px solid var(--border-subtle, rgba(148, 163, 184, 0.25))',
            background: 'var(--bg-subtle, rgba(148, 163, 184, 0.06))',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
            }}
          >
            <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
              {opt.label}
            </span>
            {opt.recommended && (
              <Badge variant="primary" size="sm">
                Recomendado
              </Badge>
            )}
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              padding: '8px 10px',
              borderRadius: '8px',
              background: 'var(--bg-surface, #ffffff)',
              border: '1px solid var(--border-subtle, rgba(148, 163, 184, 0.2))',
              fontFamily: 'var(--font-mono, monospace)',
              fontSize: '12px',
            }}
          >
            <code style={{ overflowX: 'auto', whiteSpace: 'nowrap' }}>{opt.command}</code>
            <Button
              size="xs"
              variant="secondary"
              leftIcon={copiedCmd === opt.command ? <Check size={12} /> : <Copy size={12} />}
              onClick={() => handleCopyCommand(opt.command)}
            >
              {copiedCmd === opt.command ? 'Copiado' : 'Copiar'}
            </Button>
          </div>
          {opt.notes && (
            <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.45 }}>
              {opt.notes}
            </div>
          )}
        </div>
      ))}
    </div>
  );

  if (effectivePolicy.runtime === 'web') {
    return (
      <AlertBanner
        type="info"
        title="Harness indisponível no Runtime Web"
        message="O modo Harness (Antigravity) opera apenas no aplicativo Desktop local."
      />
    );
  }

  const checks = preflight?.checks;
  const guides = preflight?.install_guides;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {!effectivePolicy.policy.harness.enabled && (
        <AlertBanner
          type="warning"
          title="Modo Harness bloqueado nas travas globais"
          message="Você já pode preparar e verificar as dependências abaixo, mas o uso no Copilot permanece bloqueado até você habilitar o protocolo na aba 'Segurança & Governança Global'."
        />
      )}

      {errorMsg && <AlertBanner type="error" title={errorMsg} onClose={() => setErrorMsg(null)} />}

      {/* Checklist Preflight Read-Only */}
      <Card>
        <CardHeader
          title="Diagnóstico de Dependências (Preflight Read-Only)"
          subtitle="Verifica se Git, binário oficial do Antigravity (agy) e autenticação local estão prontos sem executar instaladores."
          actions={
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<RefreshCw size={14} />}
              isLoading={isLoading}
              onClick={runPreflight}
            >
              Reverificar
            </Button>
          }
        />
        <CardContent>
          {isLoading && !checks ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '12px 0' }}>
              <Spinner size="sm" />
              <span style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                Inspecionando binários locais...
              </span>
            </div>
          ) : checks ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {[
                {
                  label: 'Git CLI',
                  ok: checks.git_installed,
                  detail: checks.git_installed
                    ? checks.git_version
                    : 'Git não encontrado no sistema.',
                },
                {
                  label: 'Antigravity CLI (agy)',
                  ok: checks.cli_found,
                  detail: checks.cli_found
                    ? `Validado em: ${checks.cli_path}`
                    : checks.cli_error || 'Binário agy não encontrado.',
                },
                {
                  label: 'Autenticação Local',
                  ok: checks.cli_authenticated,
                  detail: checks.auth_details,
                },
              ].map((item) => (
                <div
                  key={item.label}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '10px',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--border-subtle, rgba(148, 163, 184, 0.2))',
                  }}
                >
                  {item.ok ? (
                    <CheckCircle2
                      size={18}
                      style={{ color: '#188038', flexShrink: 0, marginTop: '2px' }}
                    />
                  ) : (
                    <XCircle
                      size={18}
                      style={{ color: '#d93025', flexShrink: 0, marginTop: '2px' }}
                    />
                  )}
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}
                    >
                      {item.label}
                    </div>
                    <div
                      style={{
                        fontSize: '12px',
                        color: 'var(--text-muted)',
                        wordBreak: 'break-word',
                        marginTop: '2px',
                      }}
                    >
                      {item.detail}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Caminho customizado do binário */}
      <Card>
        <CardHeader
          title="Caminho Manual do Executável (Opcional)"
          subtitle="Caso o binário oficial 'agy' esteja instalado em um diretório não padrão, informe o caminho completo."
          actions={<Terminal size={18} style={{ color: 'var(--text-muted)' }} />}
        />
        <CardContent>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-end' }}>
            <div style={{ flex: 1 }}>
              <FormField
                label="Caminho do binário agy / antigravity"
                helperText="Validado por allowlist e permissões seguras (sem caracteres de shell)."
              >
                <Input
                  value={cliPath}
                  onChange={(e) => setCliPath(e.target.value)}
                  placeholder="/opt/homebrew/bin/agy"
                />
              </FormField>
            </div>
            <Button variant="secondary" onClick={handleSaveCustomPath}>
              Salvar e Validar
            </Button>
          </div>
          {pathStatus && (
            <div style={{ marginTop: '8px', fontSize: '12px', color: 'var(--text-muted)' }}>
              {pathStatus}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Guia de Instalação Assistido (sem shell automático) */}
      {guides && (
        <Card>
          <CardHeader
            title="Guia de Instalação por Sistema Operacional"
            subtitle="Copie o comando oficial para executar no seu terminal. Por segurança (THREAT_MODEL), o Contexos nunca executa comandos de instalação silenciosos."
            actions={
              <a
                href={guides.official_docs_url}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  fontSize: '12px',
                  fontWeight: 500,
                  color: 'var(--color-primary, #1a73e8)',
                  textDecoration: 'none',
                }}
              >
                Documentação oficial <ExternalLink size={13} />
              </a>
            }
          />
          <CardContent>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'flex', gap: '8px' }}>
                {(
                  [
                    { id: 'windows', label: 'Windows' },
                    { id: 'macos', label: 'macOS' },
                    { id: 'linux', label: 'Linux' },
                  ] as Array<{ id: OsGuideKey; label: string }>
                ).map((osTab) => (
                  <Button
                    key={osTab.id}
                    size="sm"
                    variant={selectedOs === osTab.id ? 'primary' : 'secondary'}
                    onClick={() => setSelectedOs(osTab.id)}
                  >
                    {osTab.label}
                  </Button>
                ))}
              </div>

              {selectedOs === 'windows' && renderInstallOptions(guides.windows)}
              {selectedOs === 'macos' && renderInstallOptions(guides.macos)}
              {selectedOs === 'linux' && renderInstallOptions(guides.linux)}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
};
