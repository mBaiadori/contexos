import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import type {
  AISettingsState,
  ChatMessage,
  ChatMediaAttachment,
  RawTurnTelemetry,
  RawTurnMetrics,
  ToolCallRecord,
  TreeNode,
  EffectiveGlobalPolicyResponse,
  GlobalPolicyPatch,
} from '../types';
import { API } from '../services/api';
import { useWorkspace } from './WorkspaceContext';
import { useTemplateStore } from '../stores/templateStore';
import { useEditorStore } from '../stores/editorStore';
import {
  useCopilotStore,
  type DynamicContext,
  type CopilotTabSession,
} from '../stores/copilotStore';
import { estimateTokens, calculateTokenCost } from '../utils/token-costs';

export type { DynamicContext, CopilotTabSession };

interface AIContextType {
  aiSettings: AISettingsState | null;
  globalPolicy: EffectiveGlobalPolicyResponse | null;
  loadGlobalPolicy: () => Promise<void>;
  updateGlobalPolicy: (
    patch: GlobalPolicyPatch
  ) => Promise<{ ok: boolean; error?: string; code?: string }>;
  isSettingsModalOpen: boolean;
  messages: ChatMessage[];
  isThinking: boolean;
  dynamicContext: DynamicContext | null;
  setDynamicContext: (ctx: DynamicContext | null) => void;
  openSettingsModal: () => void;
  closeSettingsModal: () => void;
  loadAISettings: () => Promise<void>;
  saveAISettings: (
    provider: string,
    model: string,
    apiKey?: string,
    customEndpoint?: string,
    extraHarness?: {
      default_provider?: string;
      antigravity_cli_path?: string;
      claude_cli_path?: string;
      agent_effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
      agent_model?: string;
      claude_model?: string;
    }
  ) => Promise<boolean>;
  saveSettings: (payload: {
    active_provider: string;
    active_model: string;
    api_keys?: Record<string, string>;
    custom_endpoint?: string;
  }) => Promise<boolean>;
  quickSetModel: (provider: string, model: string) => Promise<boolean>;
  quickSetCliConfig: (payload: {
    default_provider?: string;
    agent_model?: string;
    claude_model?: string;
    agent_effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  }) => Promise<boolean>;
  sendMessage: (
    prompt: string,
    contextBadges?: string[],
    attachments?: ChatMediaAttachment[]
  ) => Promise<void>;
  stopGeneration: () => Promise<void>;
  clearMessages: () => void;
  newChatSession: () => string;
  restoreSession: (sessionId: string) => Promise<boolean>;
  resetMemory: (scope: string) => Promise<void>;

  // Session & Multi-Document References
  sessions: Record<string, CopilotTabSession>;
  openTabIds: string[];
  currentSessionId: string;
  switchSessionTab: (sessionId: string) => void;
  closeSessionTab: (sessionId: string) => void;
  referencedDocs: string[];
  isGlobalScope: boolean;
  setReferencedDocs: (docs: string[]) => void;
  addReferencedDoc: (path: string) => void;
  removeReferencedDoc: (path: string) => void;
  setIsGlobalScope: (isGlobal: boolean) => void;

  // Connected Providers & Approvals
  activeProviderId: string;
  setActiveProviderId: (id: string) => void;
  pendingApproval: {
    prompt: string;
    sessionId: string;
    providerId?: string;
  } | null;
  setPendingApproval: (
    approval: { prompt: string; sessionId: string; providerId?: string } | null
  ) => void;
  approveAction: (sessionId: string, customInput?: string) => Promise<void>;
  rejectAction: (sessionId: string) => Promise<void>;

  // Skills & RAW Mode
  activeSkillId: string | null;
  activeSkillIds: string[];
  templateSkills: string[];
  isRawMode: boolean;
  isSkillsModalOpen: boolean;
  setActiveSkillId: (id: string | null) => void;
  setActiveSkillIds: (ids: string[]) => void;
  toggleSkill: (id: string) => void;
  addActiveSkill: (id: string) => void;
  removeActiveSkill: (id: string) => void;
  setIsRawMode: (isRaw: boolean) => void;
  openSkillsModal: () => void;
  closeSkillsModal: () => void;

  // Template Prompt Context & Toggles
  templatePrompt: string | null;
  templateTitle: string | null;
  templateId: string | null;
  isTemplatePromptEnabled: boolean;
  toggleTemplatePrompt: () => void;

  // Document Prompt Context & Toggles
  docPrompt: string | null;
  isDocPromptEnabled: boolean;
  toggleDocPrompt: () => void;
}

const generateUniqueMessageId = (prefix: string): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
};

const generateTurnId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `turn-${crypto.randomUUID()}`;
  }
  return `turn-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
};

const getNowTimestamp = (): number => {
  return Date.now();
};

const AIContext = createContext<AIContextType | undefined>(undefined);

export const AIProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    activeRepo,
    activeFile,
    fileMetadata,
    tree,
    reloadActiveFile,
    loadTree,
    refreshPendingChanges,
    refreshGitStatus,
  } = useWorkspace();

  // Zustand Stores
  const resolveTemplate = useTemplateStore((s) => s.resolveTemplate);

  const messages = useCopilotStore((s) => s.messages);
  const isThinking = useCopilotStore((s) => s.isThinking);
  const aiSettings = useCopilotStore((s) => s.aiSettings);
  const setAiSettings = useCopilotStore((s) => s.setAiSettings);
  const isSettingsModalOpen = useCopilotStore((s) => s.isSettingsModalOpen);
  const openSettingsModal = useCopilotStore((s) => s.openSettingsModal);
  const closeSettingsModal = useCopilotStore((s) => s.closeSettingsModal);
  const dynamicContext = useCopilotStore((s) => s.dynamicContext);
  const setDynamicContext = useCopilotStore((s) => s.setDynamicContext);

  const sessions = useCopilotStore((s) => s.sessions);
  const openTabIds = useCopilotStore((s) => s.openTabIds);
  const currentSessionId = useCopilotStore((s) => s.currentSessionId);
  const newChatSession = useCopilotStore((s) => s.newChatSession);
  const switchSessionTab = useCopilotStore((s) => s.switchSessionTab);
  const closeSessionTab = useCopilotStore((s) => s.closeSessionTab);
  const referencedDocs = useCopilotStore((s) => s.referencedDocs);
  const isGlobalScope = useCopilotStore((s) => s.isGlobalScope);
  const setReferencedDocs = useCopilotStore((s) => s.setReferencedDocs);
  const addReferencedDoc = useCopilotStore((s) => s.addReferencedDoc);
  const removeReferencedDoc = useCopilotStore((s) => s.removeReferencedDoc);
  const setIsGlobalScope = useCopilotStore((s) => s.setIsGlobalScope);

  const activeSkillId = useCopilotStore((s) => s.activeSkillId);
  const activeSkillIds = useCopilotStore((s) => s.activeSkillIds);
  const isRawMode = useCopilotStore((s) => s.isRawMode);
  const isSkillsModalOpen = useCopilotStore((s) => s.isSkillsModalOpen);
  const setActiveSkillId = useCopilotStore((s) => s.setActiveSkillId);
  const setActiveSkillIds = useCopilotStore((s) => s.setActiveSkillIds);
  const setTemplateSkills = useCopilotStore((s) => s.setTemplateSkills);
  const toggleSkill = useCopilotStore((s) => s.toggleSkill);
  const addActiveSkill = useCopilotStore((s) => s.addActiveSkill);
  const removeActiveSkill = useCopilotStore((s) => s.removeActiveSkill);
  const setIsRawMode = useCopilotStore((s) => s.setIsRawMode);
  const openSkillsModal = useCopilotStore((s) => s.openSkillsModal);
  const closeSkillsModal = useCopilotStore((s) => s.closeSkillsModal);

  const isTemplatePromptEnabled = useCopilotStore((s) => s.isTemplatePromptEnabled);
  const toggleTemplatePrompt = useCopilotStore((s) => s.toggleTemplatePrompt);
  const isDocPromptEnabled = useCopilotStore((s) => s.isDocPromptEnabled);
  const toggleDocPrompt = useCopilotStore((s) => s.toggleDocPrompt);

  const [docTemplatePrompt, setDocTemplatePrompt] = useState<string | null>(null);
  const [docTemplateTitle, setDocTemplateTitle] = useState<string | null>(null);
  const docTemplateId = fileMetadata?.templateId || null;
  const [docTemplateSkills, setDocTemplateSkills] = useState<string[]>([]);

  const templatePrompt = docTemplatePrompt;
  const templateTitle = docTemplateTitle;
  const templateId = docTemplateId;
  const effectiveTemplateSkills = docTemplateSkills;

  // Document Prompt State
  const docPrompt = fileMetadata?.prompt || null;

  // Reactively resolve template when activeFile metadata has templateId
  useEffect(() => {
    let isCancelled = false;
    const currentTemplateId = fileMetadata?.templateId || null;
    if (currentTemplateId) {
      resolveTemplate(currentTemplateId).then((tpl) => {
        if (isCancelled) return;
        if (tpl) {
          setDocTemplatePrompt(tpl.prompt || tpl.systemPrompt || null);
          setDocTemplateTitle(tpl.title || tpl.templateName || tpl.id || null);
          const tplSkills = Array.isArray(tpl.skills)
            ? tpl.skills
            : Array.isArray(fileMetadata?.skills)
              ? fileMetadata.skills
              : [];
          setDocTemplateSkills(tplSkills);
          setTemplateSkills(tplSkills);
        } else {
          setDocTemplatePrompt(null);
          setDocTemplateTitle(null);
          setDocTemplateSkills([]);
          setTemplateSkills([]);
        }
      });
    } else {
      queueMicrotask(() => {
        if (isCancelled) return;
        setDocTemplatePrompt(null);
        setDocTemplateTitle(null);
        setDocTemplateSkills([]);
        setTemplateSkills([]);
      });
    }
    return () => {
      isCancelled = true;
    };
  }, [
    fileMetadata?.templateId,
    fileMetadata?.skills,
    activeRepo?.name,
    resolveTemplate,
    setTemplateSkills,
  ]);

  // Keep activeFile referenced when not in global scope and no custom references set yet
  useEffect(() => {
    if (activeFile && !isGlobalScope && referencedDocs.length === 0) {
      setReferencedDocs([activeFile]);
    }
  }, [activeFile, isGlobalScope, referencedDocs.length, setReferencedDocs]);

  const [globalPolicy, setGlobalPolicy] = useState<EffectiveGlobalPolicyResponse | null>(null);

  const loadGlobalPolicy = useCallback(async () => {
    try {
      const res = await API.getGlobalPolicy();
      if (res.ok && res.data) {
        setGlobalPolicy(res.data);
        if (
          !res.data.policy.harness.enabled &&
          useCopilotStore.getState().activeProviderId !== 'direct-api'
        ) {
          useCopilotStore.getState().setActiveProviderId('direct-api');
        }
      }
    } catch (err) {
      console.error('[AIContext] Erro ao carregar política global:', err);
    }
  }, []);

  const loadAISettings = useCallback(async () => {
    try {
      const res = await API.getAISettings();
      if (res.ok && res.data) {
        setAiSettings(res.data);
        if (res.data.default_provider) {
          useCopilotStore.getState().setActiveProviderId(res.data.default_provider);
        }
      }
    } catch (err) {
      console.error('[AIContext] Erro ao carregar configurações de IA:', err);
    }
  }, [setAiSettings]);

  const updateGlobalPolicy = useCallback(
    async (patch: GlobalPolicyPatch): Promise<{ ok: boolean; error?: string; code?: string }> => {
      try {
        const res = await API.updateGlobalPolicy(patch);
        if (res.ok && res.data) {
          setGlobalPolicy(res.data);
          if (!res.data.policy.harness.enabled) {
            useCopilotStore.getState().setActiveProviderId('direct-api');
          }
          await loadAISettings();
          return { ok: true };
        }
        return {
          ok: false,
          error: res.data?.error || 'Falha ao atualizar política global.',
          code: res.data?.code,
        };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao atualizar política global.',
        };
      }
    },
    [loadAISettings]
  );

  useEffect(() => {
    loadGlobalPolicy();
    loadAISettings();
  }, [loadGlobalPolicy, loadAISettings]);

  const saveAISettings = async (
    provider: string,
    model: string,
    apiKey?: string,
    customEndpoint?: string,
    extraHarness?: {
      default_provider?: string;
      antigravity_cli_path?: string;
      claude_cli_path?: string;
      agent_effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
      agent_model?: string;
      claude_model?: string;
    }
  ): Promise<boolean> => {
    try {
      const res = await API.saveAISettings({
        provider,
        model,
        api_key: apiKey,
        custom_endpoint: customEndpoint,
        ...extraHarness,
      });
      if (res.ok) {
        await loadAISettings();
        closeSettingsModal();
        return true;
      }
      return false;
    } catch (err) {
      console.error('[AIContext] Erro ao salvar configurações de IA:', err);
      return false;
    }
  };

  const quickSetModel = async (provider: string, model: string): Promise<boolean> => {
    try {
      const res = await API.saveAISettings({
        provider,
        model,
      });
      if (res.ok) {
        await loadAISettings();
        return true;
      }
      return false;
    } catch (err) {
      console.error('[AIContext] Erro ao trocar modelo rapidamente:', err);
      return false;
    }
  };

  const quickSetCliConfig = async (payload: {
    default_provider?: string;
    agent_model?: string;
    claude_model?: string;
    agent_effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  }): Promise<boolean> => {
    const previousProviderId = useCopilotStore.getState().activeProviderId;
    try {
      if (payload.default_provider) {
        useCopilotStore.getState().setActiveProviderId(payload.default_provider);
      }
      const res = await API.saveAISettings(payload);
      if (res.ok) {
        await loadAISettings();
        return true;
      }
      if (payload.default_provider) {
        useCopilotStore.getState().setActiveProviderId(previousProviderId);
      }
      return false;
    } catch (err) {
      if (payload.default_provider) {
        useCopilotStore.getState().setActiveProviderId(previousProviderId);
      }
      console.error('[AIContext] Erro ao atualizar conexão/modelo CLI:', err);
      return false;
    }
  };

  const restoreSession = async (sessionId: string): Promise<boolean> => {
    const storeState = useCopilotStore.getState();
    const existingTab = storeState.sessions[sessionId];
    if (
      storeState.openTabIds.includes(sessionId) &&
      existingTab &&
      existingTab.messages.length > 0
    ) {
      storeState.switchSessionTab(sessionId);
      return true;
    }

    try {
      const res = await API.getMemorySession({
        repo: activeRepo?.name || 'local',
        session_id: sessionId,
      });
      const sess = res.ok && res.data?.session ? res.data.session : null;
      if (sess && Array.isArray(sess.events)) {
        let telemetryTurns: RawTurnTelemetry[] =
          Array.isArray(sess.telemetry_turns) && sess.telemetry_turns.length > 0
            ? sess.telemetry_turns
            : [];

        if (telemetryTurns.length === 0) {
          // Reconstrói a telemetria com histórico cumulativo turno a turno para sessões legadas
          const reconstructed: RawTurnTelemetry[] = [];
          for (let i = 0; i < sess.events.length; i++) {
            const ev = sess.events[i];
            const isAssistant = ev.role === 'model' || ev.role === 'assistant';
            if (isAssistant) {
              const turnIdx = Math.floor(i / 2) + 1;
              const userEv = sess.events[i - 1];
              const priorEvents = sess.events.slice(0, i - 1);
              const histText = priorEvents
                .map(
                  (h: { role?: string; sender?: string; text?: string; content?: string }) =>
                    `${h.role || h.sender}: ${h.text || h.content || ''}`
                )
                .join('\n');
              const activeModel = aiSettings?.active_model || 'gemini-2.5-flash';
              const pTokens = estimateTokens(
                (userEv?.text || userEv?.content || '') +
                  (sess.path && sess.path !== 'Global' ? `\n${sess.path}` : '') +
                  (histText ? `\n${histText}` : '')
              );
              const cTokens = estimateTokens(ev.text || ev.content || '');
              const cost = calculateTokenCost(activeModel, pTokens, cTokens);

              reconstructed.push({
                turn_id: `restored-turn-${sessionId}-${turnIdx}`,
                turn_index: turnIdx,
                session_id: sessionId,
                timestamp: ev.timestamp || new Date().toISOString(),
                duration_ms: 1000,
                provider: 'direct-api',
                model: activeModel,
                raw_mode: false,
                request: {
                  prompt: userEv?.text || userEv?.content || '',
                  system_prompt: '',
                  context_files: sess.path && sess.path !== 'Global' ? [{ path: sess.path }] : [],
                  history_messages: priorEvents,
                  tools_schema: [],
                  full_payload: { prompt: userEv?.text, path: sess.path },
                },
                response: {
                  reply: ev.text || ev.content || '',
                  tool_calls: [],
                  finish_reason: 'stop',
                  raw_response: ev,
                },
                metrics: {
                  prompt_tokens: pTokens,
                  completion_tokens: cTokens,
                  total_tokens: pTokens + cTokens,
                  is_estimated: true,
                  cost_usd: cost.costUsd,
                  pricing_formula: cost.formula,
                  duration_ms: 1000,
                },
              });
            }
          }
          if (reconstructed.length > 0) {
            telemetryTurns = reconstructed;
          }
        }

        if (telemetryTurns.length > 0) {
          useCopilotStore.getState().setSessionTelemetry(sessionId, telemetryTurns);
        }

        const restoredMessages: ChatMessage[] = sess.events.map(
          (
            ev: {
              role?: string;
              text?: string;
              content?: string;
              timestamp?: string;
              tool_calls?: ToolCallRecord[];
            },
            idx: number
          ) => {
            const isAssistant = ev.role === 'model' || ev.role === 'assistant';
            let turnMetrics: RawTurnMetrics | undefined = undefined;
            let rawTurnId: string | undefined = undefined;
            let turnIdx: number | undefined = undefined;

            if (isAssistant && telemetryTurns.length > 0) {
              const roundNum = Math.floor(idx / 2);
              const matchedTurn =
                telemetryTurns[roundNum] ||
                telemetryTurns.find((t) => t.response?.reply === ev.text);
              if (matchedTurn) {
                turnMetrics = matchedTurn.metrics;
                rawTurnId = matchedTurn.turn_id;
                turnIdx = matchedTurn.turn_index;
              }
            }

            let msgContent = ev.text || '';
            if (msgContent.includes('Converting circular structure to JSON')) {
              msgContent =
                '⚠️ [Interrupção na persistência do histórico]: A resposta deste turno foi transmitida em tempo real via agente, mas a serialização de telemetria no servidor sofreu uma referência circular que foi corrigida.';
            }

            return {
              id: `restored-${sessionId}-${idx}`,
              sender: isAssistant ? 'assistant' : 'user',
              content: msgContent,
              timestamp: ev.timestamp
                ? new Date(ev.timestamp).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : undefined,
              metrics: turnMetrics,
              raw_turn_id: rawTurnId,
              turn_index: turnIdx,
            };
          }
        );

        const firstUserEvent = sess.events.find(
          (ev: { role?: string; text?: string; content?: string }) =>
            ev.role !== 'model' && ev.role !== 'assistant' && (ev.text || ev.content)
        );
        const derivedTitleRaw =
          (typeof sess.preview === 'string' && sess.preview.trim()) ||
          firstUserEvent?.text ||
          firstUserEvent?.content ||
          'Conversa';
        const derivedTitle = derivedTitleRaw.trim().slice(0, 32);

        const hasPath = Boolean(sess.path && sess.path !== 'Global');
        useCopilotStore.getState().openSessionTab({
          id: sessionId,
          title: derivedTitle,
          messages: restoredMessages,
          referencedDocs: hasPath ? [sess.path] : [],
          isGlobalScope: !hasPath,
        });
        return true;
      }
      return false;
    } catch (err) {
      console.error('[AIContext] Erro ao restaurar sessão:', err);
      return false;
    }
  };

  const sendMessage = async (
    prompt: string,
    contextBadges?: string[],
    attachments?: ChatMediaAttachment[]
  ) => {
    const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
    if (!prompt.trim() && !hasAttachments) return;

    const targetSessionId = currentSessionId;
    const store = useCopilotStore.getState();
    const currentTab = store.sessions[targetSessionId];
    if ((!currentTab || currentTab.title === 'Nova conversa') && prompt.trim()) {
      store.setSessionTitle(targetSessionId, prompt.trim().slice(0, 32));
    }

    let effectivePath = 'Global';
    let effectiveContent = '';
    let effectiveBadges = contextBadges || [];

    if (isGlobalScope || referencedDocs.length === 0) {
      effectivePath = 'O que vamos construir hoje?';
      effectiveContent = '';
      effectiveBadges = ['Modo Global'];
    } else {
      // 1 ou múltiplas referências (podendo ser arquivos ou pastas inteiras)
      const pathDescriptions: string[] = [];
      const contentsList: string[] = [];
      const computedBadges: string[] = [];
      const processedFiles = new Set<string>();

      // Helper to collect all files inside a folder node from tree
      const collectFilesFromTree = (targetPath: string): string[] => {
        const findNode = (nodes: TreeNode[]): TreeNode | null => {
          for (const n of nodes) {
            if (n.path === targetPath) return n;
            if (n.children && n.children.length > 0) {
              const found = findNode(n.children);
              if (found) return found;
            }
          }
          return null;
        };

        const collect = (node: TreeNode): string[] => {
          const isDir = node.type === 'dir' || node.type === 'directory' || node.is_directory;
          if (!isDir) return [node.path];
          let collected: string[] = [];
          if (Array.isArray(node.children)) {
            for (const child of node.children) {
              collected = collected.concat(collect(child));
            }
          }
          return collected;
        };

        const node = findNode(tree || []);
        if (!node) return [targetPath];
        return collect(node);
      };

      for (const refPath of referencedDocs) {
        const files = collectFilesFromTree(refPath);
        const isFolder = files.length > 1 || (files.length === 1 && files[0] !== refPath);
        const folderName = refPath.split('/').pop() || refPath;

        if (isFolder) {
          pathDescriptions.push(`${refPath}/ (${files.length} docs)`);
          computedBadges.push(`${folderName}/ (${files.length})`);

          const folderContents: string[] = [];
          for (const f of files) {
            if (processedFiles.has(f)) continue;
            processedFiles.add(f);
            if (f === activeFile) {
              folderContents.push(
                `--- Arquivo: ${f} ---\n${useEditorStore.getState().fileContent}`
              );
            } else {
              try {
                const docData = await API.getProjectFile(f);
                if (docData && docData.content) {
                  folderContents.push(`--- Arquivo: ${f} ---\n${docData.content}`);
                }
              } catch {}
            }
          }
          if (folderContents.length > 0) {
            contentsList.push(
              `=== [PASTA NO CONTEXTO: ${refPath}/ (${files.length} arquivos)] ===\n${folderContents.join('\n\n')}`
            );
          }
        } else {
          // Arquivo individual
          const f = files[0] || refPath;
          const fileName = f.split('/').pop() || f;
          pathDescriptions.push(f);
          computedBadges.push(fileName);

          if (!processedFiles.has(f)) {
            processedFiles.add(f);
            if (f === activeFile) {
              contentsList.push(
                `=== DOCUMENTO: ${f} ===\n${useEditorStore.getState().fileContent}`
              );
            } else {
              try {
                const docData = await API.getProjectFile(f);
                if (docData && docData.content) {
                  contentsList.push(`=== DOCUMENTO: ${f} ===\n${docData.content}`);
                }
              } catch {}
            }
          }
        }
      }

      effectivePath = pathDescriptions.join(', ');
      effectiveBadges = computedBadges;
      effectiveContent = contentsList.join('\n\n\n');
    }

    if (dynamicContext?.content) {
      effectiveContent = `${effectiveContent ? effectiveContent + '\n\n' : ''}=== CONTEXTO DINÂMICO SELECIONADO ===\n${dynamicContext.content}`;
      if (dynamicContext.badge) effectiveBadges.push(dynamicContext.badge);
    }

    const userMessage: ChatMessage = {
      id: generateUniqueMessageId('msg-user'),
      sender: 'user',
      content: prompt.trim() || (hasAttachments ? '📎 Mídia anexada' : ''),
      timestamp: new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
      attachments: hasAttachments ? attachments : undefined,
      contextBadges: effectiveBadges,
      skill_id: isRawMode ? undefined : activeSkillId || undefined,
    };

    const storeAtSend = useCopilotStore.getState();
    storeAtSend.addMessageToSession(targetSessionId, userMessage);
    storeAtSend.clearSessionThinkingLogs(targetSessionId);
    storeAtSend.setSessionThinkingStep(
      targetSessionId,
      activeProviderId === 'antigravity'
        ? 'Iniciando Antigravity Agent...'
        : 'Preparando requisição...'
    );
    storeAtSend.setSessionThinking(targetSessionId, true);

    const stepTimer1 = setTimeout(() => {
      useCopilotStore
        .getState()
        .setSessionThinkingStep(
          targetSessionId,
          activeProviderId === 'antigravity'
            ? 'Conectando ao Antigravity Agent local...'
            : 'Enviando prompt ao modelo...'
        );
    }, 2000);

    const stepTimer2 = setTimeout(() => {
      useCopilotStore
        .getState()
        .setSessionThinkingStep(targetSessionId, 'Explorando workspace e lendo arquivos...');
    }, 6000);

    const stepTimer3 = setTimeout(() => {
      useCopilotStore
        .getState()
        .setSessionThinkingStep(targetSessionId, 'Executando operações e estruturando dados...');
    }, 14000);

    const stepTimer4 = setTimeout(() => {
      useCopilotStore
        .getState()
        .setSessionThinkingStep(targetSessionId, 'Validando schema e finalizando resposta...');
    }, 26000);

    try {
      const targetMessages = useCopilotStore.getState().sessions[targetSessionId]?.messages || [];
      const historyPayload = targetMessages.map((m) => ({
        sender: m.sender,
        text: m.content,
      }));

      // Combine active prompts based on context and user toggles
      const promptInstructions: string[] = [];

      if (isTemplatePromptEnabled && templatePrompt && templatePrompt.trim()) {
        promptInstructions.push(
          `[Instruções do Template "${templateTitle || 'Template'}"]:\n${templatePrompt.trim()}`
        );
      }
      if (isDocPromptEnabled && docPrompt && docPrompt.trim()) {
        promptInstructions.push(`[Instruções Específicas deste Documento]:\n${docPrompt.trim()}`);
      }

      // Injeção de Fragmentos RAG Anexados pelo Usuário
      const activeRagRefs = useCopilotStore.getState().ragReferences;
      if (activeRagRefs.length > 0) {
        const ragBlock = activeRagRefs
          .map(
            (r) => `[FRAGMENTO REFERENCIADO: ${r.relativePath} (${r.sectionTitle})]\n${r.snippet}`
          )
          .join('\n\n');
        promptInstructions.push(`### FRAGMENTOS DO PROJETO ANEXADOS (RAG):\n${ragBlock}`);
      }

      const assistantPrompt =
        promptInstructions.length > 0 ? promptInstructions.join('\n\n---\n\n') : undefined;
      const turnStartTime = getNowTimestamp();
      const currentHistoryLength = targetMessages.length;
      const turnIndex = Math.floor(currentHistoryLength / 2) + 1;
      const turnId = generateTurnId();

      const activeSkillsList = useCopilotStore.getState().activeSkillIds;
      const primarySkillId = activeSkillsList[0] || activeSkillId || undefined;
      const isAutoRag = useCopilotStore.getState().isAutoRagEnabled;

      const chatPayload = {
        prompt,
        content: effectiveContent,
        path: effectivePath,
        history: historyPayload,
        session_id: targetSessionId,
        repo: activeRepo?.name || 'local',
        assistant_prompt: assistantPrompt,
        raw_mode: isRawMode,
        skill_id: isRawMode ? undefined : primarySkillId,
        skill_ids: isRawMode
          ? undefined
          : activeSkillsList.length > 0
            ? activeSkillsList
            : primarySkillId
              ? [primarySkillId]
              : undefined,
        provider_id: isRawMode ? 'direct-api' : activeProviderId || 'direct-api',
        auto_rag: isAutoRag,
        attachments: hasAttachments
          ? attachments!.map(({ id, name, mimeType, size, dataBase64 }) => ({
              id,
              name,
              mimeType,
              size,
              dataBase64,
            }))
          : undefined,
      };

      let accumulatedReply = '';
      const assistantMsgId = generateUniqueMessageId('msg-ai');
      let createdAssistantMsg = false;
      const streamEventsList: Array<Record<string, unknown>> = [];
      let receivedTelemetry: RawTurnTelemetry | null = null;
      const receivedToolCalls: ToolCallRecord[] = [];

      try {
        await API.streamChatMessage(chatPayload, (event) => {
          streamEventsList.push(event);

          if (event.type === 'token' && event.text) {
            accumulatedReply += event.text;
            if (!createdAssistantMsg) {
              createdAssistantMsg = true;
              useCopilotStore.getState().addMessageToSession(targetSessionId, {
                id: assistantMsgId,
                sender: 'assistant',
                content: accumulatedReply,
                timestamp: new Date().toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                }),
                skill_id: isRawMode ? undefined : primarySkillId,
                raw_turn_id: turnId,
                turn_index: turnIndex,
              });
            } else {
              useCopilotStore
                .getState()
                .setSessionMessages(targetSessionId, (prev) =>
                  prev.map((m) =>
                    m.id === assistantMsgId ? { ...m, content: accumulatedReply } : m
                  )
                );
            }
          } else if (event.type === 'tool_result' && event.toolName) {
            receivedToolCalls.push({
              tool: event.toolName,
              args: event.toolArgs || {},
              result: (event.data as ToolCallRecord['result']) || {
                success: true,
              },
              timestamp: new Date().toISOString(),
            });
          } else if (
            event.type === 'stream_telemetry' &&
            (event.data as Record<string, unknown> | undefined)?.telemetry
          ) {
            receivedTelemetry = (event.data as Record<string, unknown>)
              .telemetry as RawTurnTelemetry;
          } else if (event.type === 'approval_request') {
            useCopilotStore.getState().setSessionPendingApproval(targetSessionId, {
              prompt:
                typeof event.approvalPrompt === 'string'
                  ? event.approvalPrompt
                  : 'Aprovação necessária para prosseguir',
              sessionId: typeof event.sessionId === 'string' ? event.sessionId : targetSessionId,
              providerId: typeof event.provider === 'string' ? event.provider : undefined,
            });
          }
        });

        if (!createdAssistantMsg && accumulatedReply.trim()) {
          useCopilotStore.getState().addMessageToSession(targetSessionId, {
            id: assistantMsgId,
            sender: 'assistant',
            content: accumulatedReply,
            timestamp: new Date().toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            }),
            skill_id: isRawMode ? undefined : primarySkillId,
            raw_turn_id: turnId,
            turn_index: turnIndex,
          });
        }

        const durationMs = getNowTimestamp() - turnStartTime;
        const activeModelName = aiSettings?.active_model || 'gemini-2.5-flash';
        const historyText = historyPayload.map((h) => `${h.sender}: ${h.text}`).join('\n');
        const calculatedPromptTokens = estimateTokens(
          prompt +
            (effectiveContent ? `\n${effectiveContent}` : '') +
            (assistantPrompt ? `\n${assistantPrompt}` : '') +
            (historyText ? `\n${historyText}` : '')
        );
        const promptTokens =
          (receivedTelemetry as RawTurnTelemetry | null)?.metrics?.prompt_tokens ||
          calculatedPromptTokens;
        const completionTokens =
          (receivedTelemetry as RawTurnTelemetry | null)?.metrics?.completion_tokens ||
          estimateTokens(accumulatedReply);
        const costInfo = calculateTokenCost(activeModelName, promptTokens, completionTokens);

        const turnTelemetry: RawTurnTelemetry = receivedTelemetry
          ? {
              ...(receivedTelemetry as RawTurnTelemetry),
              response: {
                ...(receivedTelemetry as RawTurnTelemetry).response,
                stream_events: (receivedTelemetry as RawTurnTelemetry).response?.stream_events
                  ?.length
                  ? (receivedTelemetry as RawTurnTelemetry).response.stream_events
                  : streamEventsList,
              },
            }
          : {
              turn_id: turnId,
              turn_index: turnIndex,
              session_id: targetSessionId,
              timestamp: new Date().toISOString(),
              duration_ms: durationMs,
              provider: isRawMode ? 'direct-api' : activeProviderId || 'direct-api',
              model: activeModelName,
              raw_mode: isRawMode,
              skill_id: primarySkillId,
              request: {
                prompt,
                system_prompt: assistantPrompt,
                context_files: referencedDocs.map((p) => ({ path: p })),
                dynamic_context: dynamicContext?.content,
                history_messages: historyPayload,
                tools_schema: [],
                full_payload: chatPayload,
              },
              response: {
                reply: accumulatedReply,
                tool_calls: receivedToolCalls,
                stream_events: streamEventsList,
                finish_reason: 'stop',
              },
              metrics: {
                prompt_tokens: promptTokens,
                completion_tokens: completionTokens,
                total_tokens: promptTokens + completionTokens,
                is_estimated: true,
                cost_usd: costInfo.costUsd,
                pricing_formula: costInfo.formula,
                duration_ms: durationMs,
              },
            };

        useCopilotStore.getState().addSessionTelemetryTurn(targetSessionId, turnTelemetry);

        // Atualiza a mensagem da IA com as métricas do turno
        useCopilotStore.getState().setSessionMessages(targetSessionId, (prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  metrics: turnTelemetry.metrics,
                  raw_turn_id: turnTelemetry.turn_id,
                  turn_index: turnTelemetry.turn_index,
                }
              : m
          )
        );
      } catch {
        // Fallback síncrono em caso de indisponibilidade de streaming
        const res = await API.sendChatMessage(chatPayload);

        if (res.ok && res.data) {
          let proposedDiff = res.data.diff as ChatMessage['diff'];
          if (!proposedDiff && Array.isArray(res.data.tool_calls)) {
            const diffTool = res.data.tool_calls.find((tc) => tc.tool === 'docs_propose_diff');
            if (diffTool && diffTool.result?.data) {
              const diffData = diffTool.result.data as Record<string, unknown>;
              proposedDiff = {
                path: String(diffData.file_path || ''),
                old_content: String(diffData.original_content || ''),
                new_content: String(diffData.proposed_content || ''),
                rationale: typeof diffData.rationale === 'string' ? diffData.rationale : undefined,
              };
            }
          }

          const durationMs = getNowTimestamp() - turnStartTime;
          const activeModelName = res.data.model || aiSettings?.active_model || 'gemini-2.5-flash';
          const historyText = historyPayload.map((h) => `${h.sender}: ${h.text}`).join('\n');
          const calculatedPromptTokens = estimateTokens(
            prompt +
              (effectiveContent ? `\n${effectiveContent}` : '') +
              (assistantPrompt ? `\n${assistantPrompt}` : '') +
              (historyText ? `\n${historyText}` : '')
          );
          const promptTokens = res.data.usage?.prompt_tokens || calculatedPromptTokens;
          const completionTokens =
            res.data.usage?.completion_tokens || estimateTokens(res.data.reply || '');
          const costInfo = calculateTokenCost(activeModelName, promptTokens, completionTokens);

          const turnTelemetry: RawTurnTelemetry = res.data.telemetry_turn || {
            turn_id: turnId,
            turn_index: turnIndex,
            session_id: targetSessionId,
            timestamp: new Date().toISOString(),
            duration_ms: durationMs,
            provider:
              res.data.provider || (isRawMode ? 'direct-api' : activeProviderId || 'direct-api'),
            model: activeModelName,
            raw_mode: isRawMode,
            skill_id: primarySkillId,
            request: {
              prompt,
              system_prompt: assistantPrompt,
              context_files: referencedDocs.map((p) => ({ path: p })),
              dynamic_context: dynamicContext?.content,
              history_messages: historyPayload,
              tools_schema: [],
              full_payload: chatPayload,
            },
            response: {
              reply: res.data.reply || '',
              tool_calls: res.data.tool_calls || [],
              finish_reason: 'stop',
              raw_response: res.data,
            },
            metrics: res.data.usage || {
              prompt_tokens: promptTokens,
              completion_tokens: completionTokens,
              total_tokens: promptTokens + completionTokens,
              is_estimated: true,
              cost_usd: costInfo.costUsd,
              pricing_formula: costInfo.formula,
              duration_ms: durationMs,
            },
          };

          useCopilotStore.getState().addSessionTelemetryTurn(targetSessionId, turnTelemetry);

          const assistantMessage: ChatMessage = {
            id: generateUniqueMessageId('msg-ai'),
            sender: 'assistant',
            content: res.data.reply || 'Operação concluída com sucesso.',
            timestamp: new Date().toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            }),
            diff: proposedDiff,
            tool_calls: res.data.tool_calls,
            steps_count: res.data.steps_count,
            skill_id: isRawMode ? undefined : primarySkillId,
            raw_turn_id: turnTelemetry.turn_id,
            turn_index: turnTelemetry.turn_index,
            metrics: turnTelemetry.metrics,
          };
          useCopilotStore.getState().addMessageToSession(targetSessionId, assistantMessage);
        } else {
          const errorMessage: ChatMessage = {
            id: generateUniqueMessageId('msg-err'),
            sender: 'system',
            content:
              'Desculpe, ocorreu um erro ao se comunicar com o modelo de IA. Verifique as configurações de provedor.',
            timestamp: new Date().toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            }),
          };
          useCopilotStore.getState().addMessageToSession(targetSessionId, errorMessage);
        }
      }
    } catch (err) {
      console.error('[AIContext] Erro no envio de mensagem para IA:', err);
      const errorMessage: ChatMessage = {
        id: generateUniqueMessageId('msg-err'),
        sender: 'system',
        content: 'Falha na conexão com o servidor de IA.',
        timestamp: new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        }),
      };
      useCopilotStore.getState().addMessageToSession(targetSessionId, errorMessage);
    } finally {
      clearTimeout(stepTimer1);
      clearTimeout(stepTimer2);
      clearTimeout(stepTimer3);
      clearTimeout(stepTimer4);
      useCopilotStore.getState().setSessionThinking(targetSessionId, false);

      // Atualiza automaticamente o documento, árvore e histórico de sessões
      try {
        useCopilotStore.getState().incrementHistoryVersion();
        await reloadActiveFile?.(true);
        await loadTree?.();
        await refreshPendingChanges?.();
        await refreshGitStatus?.();
      } catch (refreshErr) {
        console.warn(
          '[AIContext] Erro ao sincronizar workspace após resposta do agente:',
          refreshErr
        );
      }
    }
  };

  const clearMessages = () => {
    useCopilotStore.getState().clearMessages();
  };

  const resetMemory = async (scope: string) => {
    if (!activeRepo) return;
    try {
      await API.resetMemoryScope({ repo: activeRepo.name, scope });
      clearMessages();
    } catch (err) {
      console.error('[AIContext] Erro ao resetar memória:', err);
    }
  };

  const activeProviderId = useCopilotStore((s) => s.activeProviderId);
  const setActiveProviderId = useCopilotStore((s) => s.setActiveProviderId);
  const pendingApproval = useCopilotStore((s) => s.pendingApproval);
  const setPendingApproval = useCopilotStore((s) => s.setPendingApproval);

  const approveAction = async (sessionId: string, customInput?: string) => {
    try {
      await API.sendSessionApproval({
        session_id: sessionId,
        approved: true,
        custom_input: customInput,
        provider_id: activeProviderId,
      });
      setPendingApproval(null);
    } catch (err) {
      console.error('[AIContext] Erro ao aprovar ação:', err);
    }
  };

  const rejectAction = async (sessionId: string) => {
    try {
      await API.sendSessionApproval({
        session_id: sessionId,
        approved: false,
        provider_id: activeProviderId,
      });
      setPendingApproval(null);
    } catch (err) {
      console.error('[AIContext] Erro ao rejeitar ação:', err);
    }
  };

  const stopGeneration = async () => {
    const targetSessionId = currentSessionId;
    try {
      useCopilotStore.getState().setSessionThinking(targetSessionId, false);
      await API.stopSession({
        session_id: targetSessionId,
        provider_id: activeProviderId,
      });
      const cancelMessage: ChatMessage = {
        id: generateUniqueMessageId('msg-cancel'),
        sender: 'system',
        content: '⏹️ Execução interrompida pelo usuário.',
        timestamp: new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        }),
      };
      useCopilotStore.getState().addMessageToSession(targetSessionId, cancelMessage);
    } catch (err) {
      console.error('[AIContext] Erro ao parar geração:', err);
    }
  };

  const saveSettings = async (payload: {
    active_provider: string;
    active_model: string;
    api_keys?: Record<string, string>;
    custom_endpoint?: string;
  }) => {
    const key = payload.api_keys ? payload.api_keys[payload.active_provider] : undefined;
    return saveAISettings(
      payload.active_provider,
      payload.active_model,
      key,
      payload.custom_endpoint
    );
  };

  // Hidrata abas abertas sob demanda a partir do SQLite do backend após reload
  const hydratedSessionsRef = React.useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!activeRepo?.name || !currentSessionId) return;
    if (hydratedSessionsRef.current.has(currentSessionId)) return;
    const st = useCopilotStore.getState();
    const activeTab = st.sessions[currentSessionId];
    if (activeTab && activeTab.messages.length === 0 && !activeTab.isThinking) {
      hydratedSessionsRef.current.add(currentSessionId);
      void restoreSession(currentSessionId);
    }
  }, [activeRepo?.name, currentSessionId]);

  return (
    <AIContext.Provider
      value={{
        aiSettings,
        globalPolicy,
        loadGlobalPolicy,
        updateGlobalPolicy,
        isSettingsModalOpen,
        messages,
        isThinking,
        dynamicContext,
        setDynamicContext,
        openSettingsModal,
        closeSettingsModal,
        loadAISettings,
        saveAISettings,
        saveSettings,
        quickSetModel,
        quickSetCliConfig,
        sendMessage,
        stopGeneration,
        clearMessages,
        newChatSession,
        restoreSession,
        resetMemory,

        activeProviderId,
        setActiveProviderId,
        pendingApproval,
        setPendingApproval,
        approveAction,
        rejectAction,

        sessions,
        openTabIds,
        currentSessionId,
        switchSessionTab,
        closeSessionTab,
        referencedDocs,
        isGlobalScope,
        setReferencedDocs,
        addReferencedDoc,
        removeReferencedDoc,
        setIsGlobalScope,

        activeSkillId,
        activeSkillIds,
        templateSkills: effectiveTemplateSkills,
        isRawMode,
        isSkillsModalOpen,
        setActiveSkillId,
        setActiveSkillIds,
        toggleSkill,
        addActiveSkill,
        removeActiveSkill,
        setIsRawMode,
        openSkillsModal,
        closeSkillsModal,

        templatePrompt,
        templateTitle,
        templateId,
        isTemplatePromptEnabled,
        toggleTemplatePrompt,

        docPrompt,
        isDocPromptEnabled,
        toggleDocPrompt,
      }}
    >
      {children}
    </AIContext.Provider>
  );
};

export const useAI = () => {
  const context = useContext(AIContext);
  if (!context) {
    throw new Error('useAI must be used within an AIProvider');
  }
  return context;
};
