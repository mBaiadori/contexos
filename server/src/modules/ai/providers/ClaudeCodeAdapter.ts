import { spawn, ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import {
  IAgentProvider,
  ProviderCapabilities,
  ProviderId,
  ProviderMessage,
  ProviderMode,
  ProviderModelOption,
  ProviderSessionConfig,
  ProviderStatus,
  ProviderStreamEvent,
  ChatMediaAttachment,
} from './provider.types.js';
import type { ToolCallExecutionRecord } from '../tools/tool.types.js';
import { materializeAttachmentsForCli } from './media-attachments.js';
import { buildCliPrompt } from './AntigravityAdapter.js';
import { resolveRepoDir } from '../../../config/constants.js';
import { loadConfig } from '../../../config/storage.js';
import { validateCliExecutable } from '../../../utils/cli-validate.js';

interface ActiveProcessSession {
  config: ProviderSessionConfig;
  process?: ChildProcess;
  outputBuffer: string;
  isWaitingApproval: boolean;
  approvalPrompt?: string;
  cliSessionId?: string;
  onEvent?: (event: ProviderStreamEvent) => void;
}

export interface ClaudeStreamParsedLine {
  sessionId?: string;
  text?: string;
  resultText?: string;
  isError?: boolean;
}

export function parseClaudeStreamLine(line: string): ClaudeStreamParsedLine | null {
  const trimmed = line.trim();
  if (!trimmed || !trimmed.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(trimmed) as {
      type?: string;
      subtype?: string;
      session_id?: string;
      is_error?: boolean;
      result?: string;
      message?: {
        content?: Array<{ type?: string; text?: string }>;
      };
    };

    if (parsed.type === 'system' && parsed.subtype === 'init') {
      return { sessionId: parsed.session_id || undefined };
    }

    if (parsed.type === 'assistant' && Array.isArray(parsed.message?.content)) {
      const text = parsed
        .message!.content.filter((c) => c.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text)
        .join('');
      return {
        sessionId: parsed.session_id || undefined,
        text: text || undefined,
      };
    }

    if (parsed.type === 'result') {
      return {
        sessionId: parsed.session_id || undefined,
        resultText: typeof parsed.result === 'string' ? parsed.result : undefined,
        isError: Boolean(parsed.is_error),
      };
    }

    return null;
  } catch {
    return null;
  }
}

const CLAUDE_CLI_MODELS: ProviderModelOption[] = [
  { id: 'sonnet', name: 'Claude Sonnet', badge: 'Padrão' },
  { id: 'opus', name: 'Claude Opus', badge: 'Avançado' },
  { id: 'haiku', name: 'Claude Haiku', badge: 'Rápido' },
];

export class ClaudeCodeAdapter implements IAgentProvider {
  readonly id: ProviderId = 'claude-code';
  readonly name = 'Claude Code CLI';
  readonly description = 'Execução de tarefas e agentes via Claude Code CLI instalado localmente';
  readonly mode: ProviderMode = 'connected';

  readonly capabilities: ProviderCapabilities = {
    supportsTools: true,
    supportsStreaming: true,
    supportsApprovals: true,
    supportsLocalFileSystem: true,
    supportsTerminalExecution: true,
  };

  private activeSessions = new Map<string, ActiveProcessSession>();

  private resolveCliPath(): string | null {
    const cfg = loadConfig();
    const customPath = cfg.settings?.claude_cli_path || process.env.CLAUDE_CLI_PATH;
    if (customPath) {
      const val = validateCliExecutable(customPath, ['claude']);
      if (val.valid && val.realPath) {
        return val.realPath;
      }
    }

    const possiblePaths = [
      path.join(process.env.HOME || '', '.local/bin/claude'),
      '/usr/local/bin/claude',
      '/opt/homebrew/bin/claude',
    ];

    for (const p of possiblePaths) {
      const val = validateCliExecutable(p, ['claude']);
      if (val.valid && val.realPath) {
        return val.realPath;
      }
    }
    return null;
  }

  async getStatus(): Promise<ProviderStatus> {
    const cliPath = this.resolveCliPath();
    const isAvailable = Boolean(cliPath);

    return {
      id: this.id,
      name: this.name,
      description: this.description,
      mode: this.mode,
      isAvailable,
      isAuthenticated: isAvailable,
      statusMessage: isAvailable
        ? `Claude CLI localizado em ${cliPath}`
        : 'Claude CLI não localizado em ~/.local/bin/claude',
      capabilities: this.capabilities,
      models: CLAUDE_CLI_MODELS,
    };
  }

  async startSession(config: ProviderSessionConfig): Promise<void> {
    this.activeSessions.set(config.sessionId, {
      config,
      outputBuffer: '',
      isWaitingApproval: false,
    });
  }

  async sendMessage(
    sessionId: string,
    message: string,
    onEvent: (event: ProviderStreamEvent) => void,
    options?: {
      history?: ProviderMessage[];
      briefing?: string;
      contextPointers?: string[];
      attachments?: ChatMediaAttachment[];
      cliSessionId?: string;
      onCliSessionId?: (cliSessionId: string) => void;
      onCliSessionInvalid?: () => void;
    }
  ): Promise<{ reply: string; toolCalls?: ToolCallExecutionRecord[] }> {
    const cliPath = this.resolveCliPath();
    if (!cliPath) {
      const errMsg = 'Claude CLI não está instalado ou não foi encontrado em ~/.local/bin/claude.';
      onEvent({
        type: 'error',
        provider: this.id,
        sessionId,
        data: errMsg,
        timestamp: Date.now(),
      });
      throw new Error(errMsg);
    }

    let session = this.activeSessions.get(sessionId);
    if (!session) {
      const targetPath = resolveRepoDir('local');
      session = {
        config: { sessionId, repoName: 'local', projectPath: targetPath },
        outputBuffer: '',
        isWaitingApproval: false,
      };
      this.activeSessions.set(sessionId, session);
    }

    session.onEvent = onEvent;
    session.outputBuffer = '';
    session.isWaitingApproval = false;

    const targetCwd =
      session.config.projectPath || resolveRepoDir(session.config.repoName || 'local');
    if (!fs.existsSync(targetCwd)) {
      fs.mkdirSync(targetCwd, { recursive: true });
    }

    const { promptBlock: mediaPromptBlock } = materializeAttachmentsForCli(
      sessionId,
      options?.attachments
    );

    const initialResumeId = options?.cliSessionId || session.cliSessionId || undefined;

    onEvent({
      type: 'start',
      provider: this.id,
      sessionId,
      data: { cwd: targetCwd, command: cliPath, resumedSessionId: initialResumeId },
      timestamp: Date.now(),
    });

    const runAttempt = (
      resumeId?: string,
      allowFallback = true
    ): Promise<{ reply: string; toolCalls?: ToolCallExecutionRecord[] }> => {
      const formattedPrompt = buildCliPrompt({
        message,
        isResuming: Boolean(resumeId),
        history: options?.history,
        briefing: options?.briefing,
        contextPointers: options?.contextPointers,
        mediaPromptBlock,
      });

      const targetClaudeSessionId = resumeId || crypto.randomUUID();

      return new Promise<{ reply: string; toolCalls?: ToolCallExecutionRecord[] }>(
        (resolve, reject) => {
          let finalReply = '';
          let emittedAnyToken = false;
          let sawJsonEvent = false;
          let resultIsError = false;
          let lineBuffer = '';
          let capturedId = resumeId;

          const handleLine = (rawLine: string) => {
            const parsed = parseClaudeStreamLine(rawLine);
            if (parsed) {
              sawJsonEvent = true;
              if (parsed.sessionId && parsed.sessionId !== capturedId) {
                capturedId = parsed.sessionId;
                session!.cliSessionId = parsed.sessionId;
                options?.onCliSessionId?.(parsed.sessionId);
              }
              if (parsed.text) {
                emittedAnyToken = true;
                finalReply += parsed.text;
                onEvent({
                  type: 'token',
                  provider: this.id,
                  sessionId,
                  text: parsed.text,
                  timestamp: Date.now(),
                });
              }
              if (parsed.isError) {
                resultIsError = true;
              }
              if (parsed.resultText && !emittedAnyToken) {
                emittedAnyToken = true;
                finalReply = parsed.resultText;
                onEvent({
                  type: 'token',
                  provider: this.id,
                  sessionId,
                  text: parsed.resultText,
                  timestamp: Date.now(),
                });
              }
              return;
            }

            const trimmed = rawLine.trim();
            if (!trimmed || sawJsonEvent) return;
            emittedAnyToken = true;
            finalReply += `${rawLine}\n`;
            onEvent({
              type: 'token',
              provider: this.id,
              sessionId,
              text: `${rawLine}\n`,
              timestamp: Date.now(),
            });
          };

          try {
            const cfg = loadConfig();
            const claudeModel = cfg.settings?.claude_model;
            const spawnArgs: string[] = ['--output-format', 'stream-json', '--verbose'];
            if (claudeModel) {
              spawnArgs.push('--model', claudeModel);
            }
            if (resumeId) {
              spawnArgs.push('--resume', resumeId);
            } else {
              spawnArgs.push('--session-id', targetClaudeSessionId);
            }
            // Usa -p (print/non-interactive prompt) para execução segura
            spawnArgs.push('-p', formattedPrompt);

            const child = spawn(cliPath, spawnArgs, {
              cwd: targetCwd,
              env: {
                ...process.env,
                PAGER: 'cat',
                FORCE_COLOR: '0',
              },
            });

            session!.process = child;

            child.stdout?.on('data', (chunk: Buffer) => {
              const text = chunk.toString('utf-8');
              session!.outputBuffer += text;
              lineBuffer += text;

              const lines = lineBuffer.split(/\r?\n/);
              lineBuffer = lines.pop() ?? '';
              for (const line of lines) {
                handleLine(line);
              }
            });

            child.stderr?.on('data', (chunk: Buffer) => {
              const errText = chunk.toString('utf-8');
              if (!resumeId || emittedAnyToken) {
                onEvent({
                  type: 'token',
                  provider: this.id,
                  sessionId,
                  text: `\n[Claude Log]: ${errText}`,
                  timestamp: Date.now(),
                });
              }
            });

            child.on('error', (err) => {
              onEvent({
                type: 'error',
                provider: this.id,
                sessionId,
                data: `Falha ao iniciar processo Claude Code: ${err.message}`,
                timestamp: Date.now(),
              });
              reject(err);
            });

            child.on('close', (code) => {
              if (lineBuffer.trim()) {
                handleLine(lineBuffer);
                lineBuffer = '';
              }

              session!.process = undefined;
              session!.isWaitingApproval = false;

              if (resumeId && allowFallback && !emittedAnyToken && (code !== 0 || resultIsError)) {
                session!.cliSessionId = undefined;
                options?.onCliSessionInvalid?.();
                void runAttempt(undefined, false).then(resolve, reject);
                return;
              }

              if (!capturedId && code === 0) {
                capturedId = targetClaudeSessionId;
                session!.cliSessionId = targetClaudeSessionId;
                options?.onCliSessionId?.(targetClaudeSessionId);
              }

              onEvent({
                type: 'done',
                provider: this.id,
                sessionId,
                data: { exitCode: code, fullOutput: session!.outputBuffer, sessionId: capturedId },
                timestamp: Date.now(),
              });

              resolve({
                reply: finalReply.trim() || `Processo finalizado com código ${code}`,
              });
            });
          } catch (err: unknown) {
            onEvent({
              type: 'error',
              provider: this.id,
              sessionId,
              data: err instanceof Error ? err.message : String(err),
              timestamp: Date.now(),
            });
            reject(err);
          }
        }
      );
    };

    return runAttempt(initialResumeId, true);
  }

  async sendApproval(sessionId: string, approved: boolean, customInput?: string): Promise<void> {
    const session = this.activeSessions.get(sessionId);
    if (!session || !session.process || !session.process.stdin) {
      throw new Error(`Nenhum processo ativo para a sessão ${sessionId}`);
    }
    const payload = customInput ? `${customInput}\n` : approved ? 'y\n' : 'n\n';
    session.process.stdin.write(payload);
    session.isWaitingApproval = false;
  }

  async stopSession(sessionId: string): Promise<void> {
    const session = this.activeSessions.get(sessionId);
    if (session) {
      if (session.process) {
        session.process.kill('SIGTERM');
      }
      this.activeSessions.delete(sessionId);
    }
  }
}
