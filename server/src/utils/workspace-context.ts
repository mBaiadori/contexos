import fs from 'node:fs';
import path from 'node:path';
import {
  BASE_DIR,
  ContexosRuntime,
  getContexosRuntime,
  resolveRepoDir,
} from '../config/constants.js';
import { loadConfig } from '../config/storage.js';
import { executeGit } from './git-core.js';
import { assertBranchName } from './git-validate.js';
import { isPathInside, parseRepoRef, sanitizeRepoSegment, validateRepoName } from './repo-ref.js';

export interface WorkspaceContext {
  runtime: ContexosRuntime;
  userId: string;
  repoName: string;
  baseRepoDir: string;
  effectiveRepoDir: string;
  gitToken?: string;
  worktreeBranch?: string;
}

export function sanitizeUserId(userId: string): string {
  const clean = (userId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!clean || clean === '.' || clean === '..') {
    return 'anon';
  }
  return clean.slice(0, 64);
}

export function getWorktreesRootDir(): string {
  const customDir = process.env.CONTEXT_OS_USER_DATA;
  const root = customDir && fs.existsSync(customDir) ? customDir : BASE_DIR;
  return path.resolve(root, '.worktrees');
}

export async function resolveWorkspaceContext(params: {
  repoName?: string;
  ownerOrOrg?: string;
  userId?: string;
  gitToken?: string;
}): Promise<WorkspaceContext> {
  const runtime = getContexosRuntime();
  const cfg = loadConfig();
  const activeRepoName = (params.repoName || cfg.active_repo?.name || 'local').trim();
  const validatedName = validateRepoName(activeRepoName);
  const effectiveOwner =
    params.ownerOrOrg ||
    (cfg.active_repo?.name === validatedName ? cfg.active_repo?.owner : undefined);

  const baseRepoDir = resolveRepoDir(validatedName, effectiveOwner);

  if (runtime === 'desktop') {
    return {
      runtime: 'desktop',
      userId: params.userId || cfg.user?.login || 'local',
      repoName: validatedName,
      baseRepoDir,
      effectiveRepoDir: baseRepoDir,
      gitToken: params.gitToken,
    };
  }

  const safeUser = sanitizeUserId(params.userId || cfg.user?.login || 'anon');
  if (!fs.existsSync(path.join(baseRepoDir, '.git'))) {
    return {
      runtime: 'web',
      userId: safeUser,
      repoName: validatedName,
      baseRepoDir,
      effectiveRepoDir: baseRepoDir,
      gitToken: params.gitToken,
    };
  }

  const ref = parseRepoRef(validatedName, effectiveOwner || 'local');
  const safeOwner = sanitizeRepoSegment(ref?.owner || effectiveOwner || 'local') || 'local';
  const safeRepo = sanitizeRepoSegment(ref?.repo || validatedName) || 'local';

  const worktreesRoot = getWorktreesRootDir();
  const worktreeDir = path.resolve(worktreesRoot, safeUser, safeOwner, safeRepo);

  if (!isPathInside(worktreesRoot, worktreeDir)) {
    throw new Error('Caminho de worktree isolado fora dos limites permitidos.');
  }

  const worktreeBranch = `ws/${safeUser}/${safeRepo}`;
  assertBranchName(worktreeBranch);

  // Em modo Web, o clone base atua apenas como âncora/banco de objetos para os worktrees.
  // Desacoplar a branch do clone base (se limpo) libera 'main' para os worktrees de usuários.
  const baseSymRef = await executeGit(['symbolic-ref', '-q', '--short', 'HEAD'], baseRepoDir);
  if (baseSymRef.success && baseSymRef.stdout.trim()) {
    const baseStatus = await executeGit(['status', '--porcelain'], baseRepoDir);
    if (baseStatus.success && !baseStatus.stdout.trim()) {
      await executeGit(['checkout', '--detach'], baseRepoDir);
    }
  }

  if (!fs.existsSync(path.join(worktreeDir, '.git'))) {
    fs.mkdirSync(path.dirname(worktreeDir), { recursive: true });
    const branchCheck = await executeGit(
      ['show-ref', '--verify', '--quiet', `refs/heads/${worktreeBranch}`],
      baseRepoDir
    );
    const args = branchCheck.success
      ? ['worktree', 'add', worktreeDir, worktreeBranch]
      : ['worktree', 'add', '-b', worktreeBranch, worktreeDir];
    const addRes = await executeGit(args, baseRepoDir);
    if (!addRes.success) {
      throw new Error(
        `Falha ao criar worktree isolado para usuário '${safeUser}': ${addRes.stderr || addRes.stdout}`
      );
    }
  }

  return {
    runtime: 'web',
    userId: safeUser,
    repoName: validatedName,
    baseRepoDir,
    effectiveRepoDir: worktreeDir,
    gitToken: params.gitToken,
    worktreeBranch,
  };
}

export async function cleanupStaleWorktrees(
  maxAgeMs = 24 * 60 * 60 * 1000
): Promise<{ removed: string[] }> {
  const worktreesRoot = getWorktreesRootDir();
  const removed: string[] = [];
  if (!fs.existsSync(worktreesRoot)) {
    return { removed };
  }

  const cutoff = Date.now() - maxAgeMs;
  const userDirs = fs.readdirSync(worktreesRoot, { withFileTypes: true });
  for (const userDir of userDirs) {
    if (!userDir.isDirectory()) continue;
    const userPath = path.join(worktreesRoot, userDir.name);
    const ownerDirs = fs.readdirSync(userPath, { withFileTypes: true });
    for (const ownerDir of ownerDirs) {
      if (!ownerDir.isDirectory()) continue;
      const ownerPath = path.join(userPath, ownerDir.name);
      const repoDirs = fs.readdirSync(ownerPath, { withFileTypes: true });
      for (const repoDir of repoDirs) {
        if (!repoDir.isDirectory()) continue;
        const wtPath = path.join(ownerPath, repoDir.name);
        try {
          const stat = fs.statSync(wtPath);
          if (stat.mtimeMs < cutoff) {
            fs.rmSync(wtPath, { recursive: true, force: true });
            removed.push(wtPath);
          }
        } catch {}
      }
    }
  }

  return { removed };
}
