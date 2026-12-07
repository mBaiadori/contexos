import React, { useState, useRef, useEffect, useCallback } from 'react';
import { TopHeader } from '../components/layout/TopHeader';
import { SidebarNav, type SubViewType } from '../components/layout/SidebarNav';
import { AICopilotPanel } from '../components/copilot/AICopilotPanel';
import { PromptSidebar } from '../components/copilot/PromptSidebar';
import { HistorySidebar } from '../components/copilot/HistorySidebar';
import { RawInspectorSidebar } from '../components/copilot/RawInspectorSidebar';
import { ContextSidebar } from '../components/copilot/ContextSidebar';
import { SkillsSidebar } from '../components/copilot/SkillsSidebar';
import { RagSearchModal } from '../components/copilot/RagSearchModal';
import { useCopilotStore } from '../stores/copilotStore';
import { ScaffoldModal } from '../components/modals/ScaffoldModal';
import { AISettingsModal } from '../components/modals/AISettingsModal';
import { SelectOrgModal } from '../components/modals/SelectOrgModal';
import { AlertBanner } from '../components/ui/AlertBanner';
import { useWorkspace } from '../context/WorkspaceContext';
import { useAI } from '../context/AIContext';
import { useAuth } from '../context/AuthContext';
import { useRepoStore } from '../stores/repoStore';
import { useEditorStore } from '../stores/editorStore';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { LoadingPane } from '../components/layout/LoadingPane';
import { EditorSubView } from './subviews/EditorSubView';
import { VersionsCanvasSubView } from './subviews/VersionsCanvasSubView';
import { WikiSubView } from './subviews/WikiSubView';
import { DictionarySubView } from './subviews/DictionarySubView';
import { PRsSubView } from './subviews/PRsSubView';
import { TemplatesSubView } from './subviews/TemplatesSubView';
import { GovernanceMembersSubView } from './subviews/GovernanceMembersSubView';

const AICenterSubView = React.lazy(() =>
  import('./subviews/AICenterSubView').then((m) => ({
    default: m.AICenterSubView,
  }))
);
const SettingsSubView = React.lazy(() =>
  import('./subviews/SettingsSubView').then((m) => ({
    default: m.SettingsSubView,
  }))
);
const ControlCenterSubView = React.lazy(() =>
  import('./subviews/ControlCenterSubView').then((m) => ({
    default: m.ControlCenterSubView,
  }))
);

interface DashboardViewProps {}

const AI_WIDTH_STORAGE_KEY = 'spec_ai_pane_width';
const DEFAULT_AI_WIDTH = 360;

const VALID_SUBVIEWS: SubViewType[] = [
  'editor',
  'versions',
  'dictionary',
  'wiki',
  'templates',
  'skills',
  'aicenter',
  'prs',
  'governance',
  'settings',
  'control-center',
];

export const DashboardView: React.FC<DashboardViewProps> = () => {
  const { org, repoName, subview } = useParams<{
    org?: string;
    repoName: string;
    subview?: string;
  }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const activeSubView: SubViewType =
    subview && VALID_SUBVIEWS.includes(subview as SubViewType)
      ? (subview as SubViewType)
      : 'editor';

  const [isCopilotOpen, setIsCopilotOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('contexos_copilot_open') === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('contexos_copilot_open', String(isCopilotOpen));
    } catch {
      // ignore storage errors
    }
  }, [isCopilotOpen]);
  const [activeCopilotSidebar, setActiveCopilotSidebar] = useState<
    'prompt' | 'history' | 'raw' | 'context' | 'skills' | null
  >(null);
  const isRagModalOpen = useCopilotStore((s) => s.isRagModalOpen);
  const closeRagModal = useCopilotStore((s) => s.closeRagModal);

  useEffect(() => {
    if (isRagModalOpen) {
      setActiveCopilotSidebar(null);
    }
  }, [isRagModalOpen]);

  const toggleCopilotSidebar = useCallback(
    (name: 'prompt' | 'history' | 'raw' | 'context' | 'skills') => {
      closeRagModal();
      setActiveCopilotSidebar((prev) => (prev === name ? null : name));
    },
    [closeRagModal]
  );
  const [isScaffoldModalOpen, setIsScaffoldModalOpen] = useState(false);
  const [isSelectOrgModalOpen, setIsSelectOrgModalOpen] = useState(false);

  const {
    activeFile,
    activeRepo,
    treesByRepo,
    selectRepoByName,
    loadFile,
    activeOrg,
    orgs,
    selectOrg,
    authError,
    setAuthError,
  } = useWorkspace();
  const { logout } = useAuth();
  const { messages, aiSettings, openSettingsModal } = useAI();
  const [systemPrompt, setSystemPrompt] = useState('');
  const fileParam = searchParams.get('file');

  useEffect(() => {
    if (!activeOrg && orgs && orgs.length > 0) {
      setIsSelectOrgModalOpen(true);
    } else {
      setIsSelectOrgModalOpen(false);
    }
  }, [activeOrg, orgs]);

  // Sync Org from URL parameter if present with protection against circular reverts
  const lastSyncedOrgRef = useRef<string | null>(null);

  useEffect(() => {
    if (!org) {
      lastSyncedOrgRef.current = null;
      return;
    }
    const targetOrg = org.toLowerCase().trim();
    if (lastSyncedOrgRef.current === targetOrg) {
      return;
    }
    lastSyncedOrgRef.current = targetOrg;

    const currentOrgLogin = useRepoStore.getState().activeOrg?.login?.toLowerCase().trim();
    if (currentOrgLogin !== targetOrg) {
      selectOrg(org).catch(() => {});
    }
  }, [org, selectOrg]);

  // Clear file param from URL if file load failed (prevent loop / lingering error)
  useEffect(() => {
    const handleFileLoadError = () => {
      if (searchParams.has('file')) {
        const newParams = new URLSearchParams(searchParams);
        newParams.delete('file');
        setSearchParams(newParams, { replace: true });
      }
    };
    window.addEventListener('workspace:file-load-error', handleFileLoadError);
    return () => window.removeEventListener('workspace:file-load-error', handleFileLoadError);
  }, [searchParams, setSearchParams]);

  // Sync Repo from URL parameter with double-invocation protection
  const lastSyncedRepoRef = useRef<string | null>(null);

  useEffect(() => {
    if (!repoName) return;
    if (org && activeOrg?.login?.toLowerCase().trim() !== org.toLowerCase().trim()) {
      return;
    }

    const currentActive = activeRepo?.name?.toLowerCase();
    const target = repoName.toLowerCase();
    const hasTreeLoaded =
      !activeRepo?.is_cloned_locally ||
      Object.keys(treesByRepo).some((k) => k.toLowerCase() === target);

    if (currentActive === target && hasTreeLoaded) {
      lastSyncedRepoRef.current = target;
      return;
    }

    if (lastSyncedRepoRef.current === target) {
      return;
    }

    const isRepoSwitch = lastSyncedRepoRef.current !== null && lastSyncedRepoRef.current !== target;
    lastSyncedRepoRef.current = target;

    // Se trocou de repositório, o fileParam da URL pertencia ao repositório anterior; limpa da URL
    if (isRepoSwitch && fileParam) {
      const newParams = new URLSearchParams(searchParams);
      newParams.delete('file');
      setSearchParams(newParams, { replace: true });
    }

    const effectiveInitialFile = isRepoSwitch ? undefined : fileParam || undefined;
    selectRepoByName(repoName, effectiveInitialFile).then((ok) => {
      if (!ok) {
        console.warn(`[DashboardView] Repositório "${repoName}" não encontrado ou não clonado.`);
      }
    });
  }, [
    org,
    activeOrg?.login,
    repoName,
    activeRepo?.name,
    activeRepo?.is_cloned_locally,
    treesByRepo,
    selectRepoByName,
    fileParam,
    navigate,
    searchParams,
    setSearchParams,
  ]);

  // Sync File from search parameter ?file=...
  useEffect(() => {
    if (
      fileParam &&
      fileParam !== activeFile &&
      activeRepo &&
      repoName &&
      activeRepo.name.toLowerCase() === repoName.toLowerCase()
    ) {
      const currentHash = window.location.hash || '';
      loadFile(`${fileParam}${currentHash}`, activeRepo.name);
    }
  }, [fileParam, activeFile, activeRepo?.name, repoName, loadFile]);

  const [aiWidth, setAiWidth] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(AI_WIDTH_STORAGE_KEY);
      if (saved) {
        const parsed = parseInt(saved, 10);
        if (!isNaN(parsed) && parsed >= 240 && parsed <= 1400) {
          return parsed;
        }
      }
    } catch (e) {}
    return DEFAULT_AI_WIDTH;
  });

  useEffect(() => {
    try {
      localStorage.setItem(AI_WIDTH_STORAGE_KEY, String(Math.round(aiWidth)));
    } catch {
      // ignore storage errors
    }
  }, [aiWidth]);

  const isAiDraggingRef = useRef(false);
  const startAiXRef = useRef(0);
  const startAiWidthRef = useRef(DEFAULT_AI_WIDTH);

  const handleAiResizeStart = (e: React.MouseEvent) => {
    e.preventDefault();
    isAiDraggingRef.current = true;
    startAiXRef.current = e.clientX;

    const aiPane = document.getElementById('global-ai-pane');
    const layoutEl = aiPane?.parentElement;
    const sidebarEl = layoutEl?.querySelector('.dash-sidebar-nav') as HTMLElement | null;
    const sidebarWidth = sidebarEl ? sidebarEl.getBoundingClientRect().width : 0;
    const maxAiWidth = layoutEl
      ? Math.max(240, layoutEl.clientWidth - sidebarWidth - 320 - 8)
      : window.innerWidth - 320;

    startAiWidthRef.current = aiPane ? aiPane.getBoundingClientRect().width : aiWidth;

    document.body.classList.add('is-resizing');

    const clampWidth = (raw: number) => Math.max(240, Math.min(maxAiWidth, raw));

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (!isAiDraggingRef.current) return;
      const deltaX = moveEvent.clientX - startAiXRef.current;
      setAiWidth(clampWidth(startAiWidthRef.current - deltaX));
    };

    const handleMouseUp = (upEvent: MouseEvent) => {
      if (!isAiDraggingRef.current) return;
      isAiDraggingRef.current = false;
      document.body.classList.remove('is-resizing');

      const deltaX = upEvent.clientX - startAiXRef.current;
      const finalWidth = clampWidth(startAiWidthRef.current - deltaX);
      setAiWidth(finalWidth);
      try {
        localStorage.setItem(AI_WIDTH_STORAGE_KEY, String(finalWidth));
      } catch (e) {}

      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  const toggleCopilot = useCallback(() => {
    setIsCopilotOpen((prev) => {
      if (prev) {
        setActiveCopilotSidebar(null);
        return false;
      }
      return true;
    });
  }, []);

  const buildRepoBaseUrl = useCallback(
    (view: SubViewType) => {
      const currentRepoName = repoName || activeRepo?.name;
      const effectiveOrg =
        org ||
        (activeRepo?.owner && activeRepo.owner !== 'local' && !activeRepo.is_local
          ? activeRepo.owner
          : activeOrg?.login && activeOrg.login !== 'local' && !activeRepo?.is_local
            ? activeOrg.login
            : null);
      if (currentRepoName) {
        if (effectiveOrg) {
          return `/org/${encodeURIComponent(effectiveOrg)}/repo/${encodeURIComponent(currentRepoName)}/${view}`;
        }
        return `/repo/${encodeURIComponent(currentRepoName)}/${view}`;
      }

      if (effectiveOrg) {
        return `/org/${encodeURIComponent(effectiveOrg)}/${view}`;
      }
      return `/${view}`;
    },
    [org, repoName, activeRepo, activeOrg?.login]
  );

  const handleSelectView = (view: SubViewType) => {
    const base = buildRepoBaseUrl(view);
    if (view === 'editor' && activeFile) {
      navigate(`${base}?file=${encodeURIComponent(activeFile)}`);
    } else {
      navigate(base);
    }
  };

  const handleNavigateToEdits = useCallback(() => {
    navigate(buildRepoBaseUrl('versions'));
  }, [buildRepoBaseUrl, navigate]);

  const handleOpenDiffModal = useCallback(() => {
    navigate(buildRepoBaseUrl('versions'));
  }, [buildRepoBaseUrl, navigate]);

  const handleOpenGitModal = useCallback(() => {
    navigate(buildRepoBaseUrl('versions'));
  }, [buildRepoBaseUrl, navigate]);

  const handleOpenFile = (rawPath: string) => {
    const base = buildRepoBaseUrl('editor');
    if (!rawPath) {
      navigate(base);
      loadFile('', repoName || activeRepo?.name);
      return;
    }
    const hashIndex = rawPath.indexOf('#');
    const cleanPath = hashIndex !== -1 ? rawPath.slice(0, hashIndex) : rawPath;
    const hash = hashIndex !== -1 ? rawPath.slice(hashIndex) : '';

    navigate(`${base}?file=${encodeURIComponent(cleanPath)}${hash}`);
  };

  return (
    <div id="view-dashboard" className="screen-view" style={{ display: 'flex' }}>
      {/* Top Global Header */}
      <TopHeader
        onOpenDiffModal={handleOpenDiffModal}
        onToggleCopilot={toggleCopilot}
        onOpenGitModal={handleOpenGitModal}
        onOpenVersionGraph={() => handleSelectView('versions')}
        onNavigateToEdits={handleNavigateToEdits}
      />

      {/* Main Workspace Layout */}
      <div className="dashboard-layout">
        {/* Primary Global Left Sidebar */}
        <SidebarNav activeView={activeSubView} onSelectView={handleSelectView} />

        {/* Main Views Container */}
        <main className="dash-views-container">
          {authError && (
            <div
              style={{
                padding: '8px 16px',
                background: 'var(--bg-surface)',
                borderBottom: '1px solid var(--border)',
              }}
            >
              <AlertBanner
                type="error"
                title="Autenticação com GitHub Necessária"
                message={authError}
                onClose={() => setAuthError(null)}
                action={
                  <div
                    style={{
                      display: 'flex',
                      gap: '8px',
                      alignItems: 'center',
                    }}
                  >
                    <button
                      type="button"
                      className="btn btn--primary btn--sm"
                      onClick={() => navigate('/login')}
                      style={{
                        fontSize: '12px',
                        padding: '4px 10px',
                        height: '28px',
                      }}
                    >
                      Reconectar Conta
                    </button>
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={async () => {
                        await logout();
                        navigate('/login');
                      }}
                      style={{
                        fontSize: '12px',
                        padding: '4px 10px',
                        height: '28px',
                      }}
                    >
                      Desconectar
                    </button>
                  </div>
                }
              />
            </div>
          )}

          {activeSubView === 'editor' && (
            <EditorSubView
              onOpenScaffoldWizard={() => setIsScaffoldModalOpen(true)}
              onOpenDiffModal={() => handleSelectView('versions')}
              onToggleCopilot={toggleCopilot}
              onOpenFile={handleOpenFile}
            />
          )}

          <React.Suspense fallback={<LoadingPane />}>
            {activeSubView === 'versions' && (
              <VersionsCanvasSubView
                onNavigateToProposal={(prId) => {
                  const base = buildRepoBaseUrl('prs');
                  navigate(prId ? `${base}?pr=${encodeURIComponent(prId)}` : base);
                }}
                onOpenDiffModal={() => handleSelectView('versions')}
              />
            )}

            {activeSubView === 'dictionary' && <DictionarySubView />}

            {activeSubView === 'wiki' && <WikiSubView />}

            {activeSubView === 'templates' && (
              <TemplatesSubView
                onApplyTemplate={(tplPath) =>
                  tplPath ? handleOpenFile(tplPath) : handleSelectView('editor')
                }
              />
            )}

            {(activeSubView === 'aicenter' || activeSubView === 'skills') && <AICenterSubView />}

            {activeSubView === 'prs' && (
              <PRsSubView onOpenDiffModal={() => handleSelectView('versions')} />
            )}

            {activeSubView === 'governance' && <GovernanceMembersSubView />}

            {activeSubView === 'settings' && <SettingsSubView />}

            {activeSubView === 'control-center' && <ControlCenterSubView />}
          </React.Suspense>
        </main>

        {/* Dedicated Full-Height Sidebars Docked to the LEFT of the AI Chat Pane */}
        {isCopilotOpen && activeCopilotSidebar === 'prompt' && (
          <PromptSidebar
            isOpen={true}
            onClose={() => setActiveCopilotSidebar(null)}
            systemPrompt={systemPrompt}
            defaultPrompt="Você é o Arquiteto de Software & Assistente do Contexos."
            onSavePrompt={(p) => setSystemPrompt(p)}
            onResetPrompt={() => setSystemPrompt('')}
            onOpenAIModal={openSettingsModal}
            modelName={aiSettings?.active_model || 'gemini-3.5-flash'}
          />
        )}

        {isCopilotOpen && activeCopilotSidebar === 'history' && (
          <HistorySidebar
            isOpen={true}
            onClose={() => setActiveCopilotSidebar(null)}
            repo={activeRepo?.name || 'default'}
            docPath={activeFile || 'index.md'}
            onRestoreSession={() => {}}
          />
        )}

        {isCopilotOpen && activeCopilotSidebar === 'raw' && (
          <RawInspectorSidebar
            isOpen={true}
            onClose={() => setActiveCopilotSidebar(null)}
            docPath={activeFile || 'index.md'}
            rawPayload={{
              repo: activeRepo?.name,
              docPath: activeFile,
              contentLength: useEditorStore.getState().fileContent?.length || 0,
              model: aiSettings?.active_model,
            }}
            rawResponse={messages[messages.length - 1] || null}
          />
        )}

        {isCopilotOpen && activeCopilotSidebar === 'context' && (
          <ContextSidebar isOpen={true} onClose={() => setActiveCopilotSidebar(null)} />
        )}

        {isCopilotOpen && activeCopilotSidebar === 'skills' && (
          <SkillsSidebar isOpen={true} onClose={() => setActiveCopilotSidebar(null)} />
        )}

        {isCopilotOpen && isRagModalOpen && <RagSearchModal />}

        {/* Vertical Resizer: Workspace Content <-> Global AI Copilot */}
        {isCopilotOpen && (
          <div
            id="resizer-global-ai"
            className="pane-resizer"
            title="Arrastar para redimensionar chat de IA"
            onMouseDown={handleAiResizeStart}
          />
        )}

        {/* Docked Right Global Context-Aware AI Copilot Sidebar */}
        <aside
          id="global-ai-pane"
          className="workbench-ai-pane"
          style={{
            display: isCopilotOpen ? 'flex' : 'none',
            width: `${aiWidth}px`,
          }}
        >
          <AICopilotPanel
            isOpen={isCopilotOpen}
            onClose={() => {
              setIsCopilotOpen(false);
              setActiveCopilotSidebar(null);
              closeRagModal();
            }}
            onOpenPrompt={() => toggleCopilotSidebar('prompt')}
            onOpenHistory={() => toggleCopilotSidebar('history')}
            onOpenRaw={() => toggleCopilotSidebar('raw')}
            onOpenContext={() => toggleCopilotSidebar('context')}
            onOpenSkills={() => toggleCopilotSidebar('skills')}
            onOpenControlCenter={() => handleSelectView('control-center')}
          />
        </aside>
      </div>

      {/* Global Modals */}
      <AISettingsModal onOpenControlCenter={() => handleSelectView('control-center')} />

      <ScaffoldModal
        isOpen={isScaffoldModalOpen}
        onClose={() => setIsScaffoldModalOpen(false)}
        onCreated={(createdPath) => {
          if (createdPath) {
            handleOpenFile(createdPath);
          } else {
            handleSelectView('editor');
          }
        }}
      />

      <SelectOrgModal
        isOpen={isSelectOrgModalOpen}
        onClose={() => setIsSelectOrgModalOpen(false)}
      />
    </div>
  );
};
