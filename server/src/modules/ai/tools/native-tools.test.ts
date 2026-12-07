import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { getSafeRepoPath, nativeTools } from './native-tools.js';
import { PROJECTS_DIR, resolveRepoDir } from '../../../config/constants.js';

describe('Phase 02: Native AI Tools Safe Path Resolution & Canonical Repo Support', () => {
  let tmpOrgDir: string;
  let tmpRepoDir: string;

  beforeEach(() => {
    tmpOrgDir = path.join(PROJECTS_DIR, 'test-org');
    tmpRepoDir = path.join(tmpOrgDir, 'test-repo');
    fs.mkdirSync(tmpRepoDir, { recursive: true });
    fs.writeFileSync(path.join(tmpRepoDir, 'sample.md'), '# Hello Org Repo');
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpOrgDir, { recursive: true, force: true });
    } catch {}
  });

  test('getSafeRepoPath deve resolver corretamente repositórios com owner/repo (BUG-02)', () => {
    const resolved = getSafeRepoPath('test-org/test-repo', 'sample.md');
    assert.ok(resolved, 'Caminho não deve ser nulo');
    assert.strictEqual(
      resolved,
      path.resolve(tmpRepoDir, 'sample.md'),
      'Caminho canônico deve apontar para projects/test-org/test-repo/sample.md'
    );
  });

  test('getSafeRepoPath deve rejeitar path traversal com ..', () => {
    const resolved = getSafeRepoPath('test-org/test-repo', '../../secrets.txt');
    assert.strictEqual(resolved, null, 'Path traversal deve retornar null');
  });

  test('docs_read_file deve ler com sucesso arquivos de repositório organizacional test-org/test-repo', async () => {
    const readFileTool = nativeTools.find((t) => t.name === 'docs_read_file');
    assert.ok(readFileTool, 'Ferramenta docs_read_file deve existir');

    const result = await readFileTool.execute(
      { file_path: 'sample.md' },
      { repoName: 'test-org/test-repo' }
    );

    assert.strictEqual(result.success, true, `Leitura falhou: ${result.error}`);
    assert.ok(
      typeof result.data === 'object' && result.data.content?.includes('Hello Org Repo'),
      'Conteúdo retornado deve corresponder ao arquivo do repositório organizacional'
    );
  });

  test('docs_search_content deve encontrar trechos e bloquear path traversal', async () => {
    const searchTool = nativeTools.find((t) => t.name === 'docs_search_content');
    assert.ok(searchTool);

    fs.mkdirSync(path.join(tmpRepoDir, 'domains', 'billing'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpRepoDir, 'domains', 'billing', 'pix.md'),
      '# Regra PIX\nEstorno automático em 24 horas.'
    );

    const okRes = await searchTool.execute(
      { query: 'estorno', folder: 'domains/billing' },
      { repoName: 'test-org/test-repo' }
    );
    assert.strictEqual(okRes.success, true);
    const data = okRes.data as { total_matches: number; results: Array<{ file_path: string }> };
    assert.strictEqual(data.total_matches, 1);
    assert.strictEqual(data.results[0].file_path, 'domains/billing/pix.md');

    const badRes = await searchTool.execute(
      { query: 'estorno', folder: '../../etc' },
      { repoName: 'test-org/test-repo' }
    );
    assert.strictEqual(badRes.success, false);
  });

  test('docs_validate_spec_gates deve validar paternidade, frontmatter e bloquear path traversal', async () => {
    const gateTool = nativeTools.find((t) => t.name === 'docs_validate_spec_gates');
    assert.ok(gateTool);

    fs.writeFileSync(
      path.join(tmpRepoDir, 'index.md'),
      '---\ntitle: Root\n---\n\n# Raiz\nVisão geral do projeto.'
    );
    fs.mkdirSync(path.join(tmpRepoDir, 'domains'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpRepoDir, 'domains', 'valid.md'),
      '---\ntitle: Valid\nparent: index.md\n---\n\n# Regra Válida\nDescrição completa com mais de quarenta caracteres.'
    );
    fs.writeFileSync(
      path.join(tmpRepoDir, 'domains', 'orphan.md'),
      '---\ntitle: Orphan\n---\n\n# Órfão\nSem parent definido no frontmatter.'
    );

    const validRes = await gateTool.execute(
      { file_path: 'domains/valid.md' },
      { repoName: 'test-org/test-repo' }
    );
    assert.strictEqual(validRes.success, true);
    assert.strictEqual((validRes.data as { passed: boolean }).passed, true);

    const orphanRes = await gateTool.execute(
      { file_path: 'domains/orphan.md' },
      { repoName: 'test-org/test-repo' }
    );
    assert.strictEqual(orphanRes.success, true);
    assert.strictEqual((orphanRes.data as { passed: boolean }).passed, false);

    const traversalRes = await gateTool.execute(
      { file_path: '../../outside.md' },
      { repoName: 'test-org/test-repo' }
    );
    assert.strictEqual(traversalRes.success, false);
  });

  test('docs_impact_analysis deve identificar dependentes diretos e indiretos (depth 2) e bloquear path traversal', async () => {
    const impactTool = nativeTools.find((t) => t.name === 'docs_impact_analysis');
    assert.ok(impactTool);

    fs.writeFileSync(path.join(tmpRepoDir, 'index.md'), '---\ntitle: Root\n---\n# Root');
    fs.mkdirSync(path.join(tmpRepoDir, 'domains'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpRepoDir, 'domains', 'billing.md'),
      '---\ntitle: Billing\nparent: index.md\n---\n# Billing'
    );
    fs.writeFileSync(
      path.join(tmpRepoDir, 'domains', 'pix.md'),
      '---\ntitle: PIX\nparent: domains/billing.md\n---\n# PIX'
    );

    const res = await impactTool.execute(
      { target_path: 'index.md' },
      { repoName: 'test-org/test-repo' }
    );
    assert.strictEqual(res.success, true);
    const impactData = res.data as {
      direct_dependents: string[];
      indirect_dependents: string[];
      total_impacted: number;
    };
    assert.deepStrictEqual(impactData.direct_dependents, ['domains/billing.md']);
    assert.deepStrictEqual(impactData.indirect_dependents, ['domains/pix.md']);
    assert.strictEqual(impactData.total_impacted, 2);

    const badRes = await impactTool.execute(
      { target_path: '../secret.md' },
      { repoName: 'test-org/test-repo' }
    );
    assert.strictEqual(badRes.success, false);
  });
});
