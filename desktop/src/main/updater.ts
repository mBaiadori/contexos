import { app, BrowserWindow, ipcMain } from 'electron';
import { spawn } from 'child_process';
import electronUpdater from 'electron-updater';

const { autoUpdater } = electronUpdater;

export interface UpdaterStatusPayload {
  status:
    | 'checking'
    | 'available'
    | 'available-manual'
    | 'up-to-date'
    | 'downloaded'
    | 'updating'
    | 'error';
  version?: string;
  releaseDate?: string;
  downloadUrl?: string;
  error?: string;
}

let lastUpdateStatus: UpdaterStatusPayload | null = null;

function broadcastStatus(getMainWindow: () => BrowserWindow | null, data: UpdaterStatusPayload) {
  lastUpdateStatus = data;
  getMainWindow()?.webContents.send('updater:status', data);
}

function isNewerVersion(latest: string, current: string): boolean {
  const l = latest.split('.').map((n) => parseInt(n, 10) || 0);
  const c = current.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const lPart = l[i] ?? 0;
    const cPart = c[i] ?? 0;
    if (lPart > cPart) return true;
    if (lPart < cPart) return false;
  }
  return false;
}

async function checkGitHubReleaseForMac(getMainWindow: () => BrowserWindow | null) {
  try {
    const currentVersion = app.getVersion();
    console.log(
      `[AutoUpdater Mac] Verificando versão mais recente no GitHub Releases (atual: ${currentVersion})...`
    );
    broadcastStatus(getMainWindow, { status: 'checking' });

    const response = await fetch(
      'https://api.github.com/repos/mBaiadori/contexos/releases/latest',
      {
        headers: {
          'User-Agent': 'Contexos-Desktop-Updater',
          Accept: 'application/vnd.github.v3+json',
        },
      }
    );

    if (!response.ok) {
      console.warn(`[AutoUpdater Mac] Resposta do GitHub Releases: HTTP ${response.status}`);
      broadcastStatus(getMainWindow, {
        status: 'error',
        error: `HTTP ${response.status} ao verificar atualizações`,
      });
      return;
    }

    const release = (await response.json()) as {
      tag_name?: string;
      html_url?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    };

    const rawTag = release.tag_name || '';
    const latestVersion = rawTag.replace(/^v/, '');

    if (isNewerVersion(latestVersion, currentVersion)) {
      console.log(
        `[AutoUpdater Mac] Nova versão encontrada: ${latestVersion} (atual: ${currentVersion})`
      );
      const arch = process.arch;
      const zipAsset =
        release.assets?.find((a) => a.name?.includes(arch) && a.name?.endsWith('.zip')) ||
        release.assets?.find((a) => a.name?.endsWith('.zip'));

      const dmgAsset =
        release.assets?.find((a) => a.name?.includes(arch) && a.name?.endsWith('.dmg')) ||
        release.assets?.find((a) => a.name?.endsWith('.dmg'));

      const asset = zipAsset || dmgAsset;
      const downloadUrl = asset?.browser_download_url || release.html_url || '';

      broadcastStatus(getMainWindow, {
        status: 'available-manual',
        version: latestVersion,
        downloadUrl,
      });
    } else {
      console.log(
        `[AutoUpdater Mac] O aplicativo já está na versão mais recente: ${currentVersion}`
      );
      broadcastStatus(getMainWindow, {
        status: 'up-to-date',
        version: currentVersion,
      });
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn('[AutoUpdater Mac] Falha ao verificar release no GitHub:', message);
    broadcastStatus(getMainWindow, {
      status: 'error',
      error: message,
    });
  }
}

/**
 * Configura o serviço de Auto-Update para o Electron Desktop
 * Monitora releases no GitHub e envia notificações de progresso ao frontend
 */
export function setupAutoUpdater(
  getMainWindow: () => BrowserWindow | null,
  validateIpcSender: (event: Electron.IpcMainInvokeEvent) => void
) {
  // Handlers IPC para controle pelo frontend registrados globalmente
  ipcMain.handle('updater:get-status', (event) => {
    validateIpcSender(event);
    return lastUpdateStatus;
  });

  ipcMain.handle('updater:check', async (event) => {
    validateIpcSender(event);
    if (!app.isPackaged) {
      return { status: 'dev-mode', message: 'Auto-updater inativo em modo dev.' };
    }
    if (process.platform === 'darwin') {
      await checkGitHubReleaseForMac(getMainWindow);
      return { status: 'checked', updateInfo: lastUpdateStatus };
    }
    try {
      const result = await autoUpdater.checkForUpdates();
      return { status: 'checked', updateInfo: lastUpdateStatus || result?.updateInfo };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return { status: 'error', error: message };
    }
  });

  ipcMain.handle('updater:quit-and-install', async (event) => {
    validateIpcSender(event);
    if (!app.isPackaged) return;

    broadcastStatus(getMainWindow, { status: 'updating' });

    if (process.platform === 'win32') {
      console.log('[AutoUpdater Windows] Reiniciando aplicativo para aplicar atualização...');
      autoUpdater.quitAndInstall();
    } else if (process.platform === 'darwin') {
      console.log(
        '[AutoUpdater Mac] Disparando script de atualização automática com reinicialização...'
      );

      // Script de atualização oficial que roda em background, substitui o .app e reabre
      const updaterScript = `
        sleep 1
        curl -sSL https://raw.githubusercontent.com/mBaiadori/contexos/main/scripts/install-mac.sh | bash -s -- --relaunch
      `;

      const child = spawn('/bin/bash', ['-c', updaterScript], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();

      setTimeout(() => {
        app.quit();
      }, 1000);
    }
  });

  if (!app.isPackaged) {
    console.log('[AutoUpdater] Modo desenvolvimento ativo: auto-updater em standby.');
    return;
  }

  if (process.platform === 'win32') {
    // Configurações do autoUpdater nativo do Electron com download automático em background para Windows
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;

    autoUpdater.on('checking-for-update', () => {
      console.log('[AutoUpdater] Verificando atualizações no GitHub Releases...');
      broadcastStatus(getMainWindow, { status: 'checking' });
    });

    autoUpdater.on('update-available', (info) => {
      console.log(`[AutoUpdater] Nova versão encontrada: ${info.version}`);
      broadcastStatus(getMainWindow, {
        status: 'available',
        version: info.version,
        releaseDate: info.releaseDate,
      });
    });

    autoUpdater.on('update-not-available', (info) => {
      console.log(`[AutoUpdater] O aplicativo já está na versão mais recente: ${info.version}`);
      broadcastStatus(getMainWindow, {
        status: 'up-to-date',
        version: info.version,
      });
    });

    autoUpdater.on('error', (err) => {
      console.warn('[AutoUpdater] Erro durante verificação de atualizações:', err?.message || err);
      broadcastStatus(getMainWindow, {
        status: 'error',
        error: err?.message || 'Erro ao checar atualizações',
      });
    });

    autoUpdater.on('download-progress', (progressObj) => {
      getMainWindow()?.webContents.send('updater:progress', {
        percent: Math.round(progressObj.percent),
        bytesPerSecond: progressObj.bytesPerSecond,
        transferred: progressObj.transferred,
        total: progressObj.total,
      });
    });

    autoUpdater.on('update-downloaded', (info) => {
      console.log(`[AutoUpdater] Versão ${info.version} baixada e pronta para instalação.`);
      broadcastStatus(getMainWindow, {
        status: 'downloaded',
        version: info.version,
      });
    });
  }

  const runUpdateCheck = () => {
    if (process.platform === 'darwin') {
      checkGitHubReleaseForMac(getMainWindow);
    } else {
      autoUpdater.checkForUpdatesAndNotify().catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        console.warn('[AutoUpdater] Falha no checkForUpdatesAndNotify:', message);
      });
    }
  };

  // Executa uma checagem automática 5 segundos após o boot da janela
  setTimeout(runUpdateCheck, 5000);

  // Re-verifica periodicamente a cada 12 horas para sessões de longa duração
  const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;
  const periodicCheckTimer = setInterval(runUpdateCheck, TWELVE_HOURS_MS);
  periodicCheckTimer.unref();
}
