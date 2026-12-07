import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PROJECTS_DIR } from '../../config/constants.js';
import { wikiService } from './wiki.service.js';

describe('WikiService', () => {
  const testOrg = `wiki-org-${Date.now()}`;
  const repoRef = `${testOrg}/wiki-repo`;
  const repoDir = path.join(PROJECTS_DIR, testOrg, 'wiki-repo');

  beforeEach(() => {
    fs.mkdirSync(repoDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(path.join(PROJECTS_DIR, testOrg), { recursive: true, force: true });
  });

  it('deve salvar, recuperar e filtrar páginas Wiki por categoria e busca', () => {
    const saveRes = wikiService.saveWikiPage(
      'decisions',
      'adr-pix',
      'ADR PIX',
      '# ADR PIX\nRegra de estorno em 24 horas.',
      repoRef
    );
    assert.equal(saveRes.success, true);

    const page = wikiService.getWikiPage('decisions', 'adr-pix', repoRef);
    assert.ok(page);
    assert.equal(page?.title, 'ADR PIX');
    assert.equal(page?.category, 'decisions');

    const search = wikiService.getWikiPages(repoRef, 'decisions', 'estorno');
    assert.equal(search.length, 1);
    assert.equal(search[0]?.slug, 'adr-pix');
  });

  it('deve bloquear tentativa de path traversal em categoria ou leitura/exclusão de slug', () => {
    assert.throws(() => {
      wikiService.saveWikiPage('../../etc', 'passwd', 'Evil', '# Evil', repoRef);
    });

    assert.throws(() => {
      wikiService.getWikiPage('decisions', '../../secret', repoRef);
    });

    assert.throws(() => {
      wikiService.deleteWikiPage('decisions', '../../secret', repoRef);
    });

    const sanitizedSave = wikiService.saveWikiPage(
      'decisions',
      '../../secret',
      'Sanitized',
      '# Sanitized',
      repoRef
    );
    assert.equal(sanitizedSave.page.slug, 'secret');
    assert.equal(sanitizedSave.page.path, 'decisions/secret.md');
  });
});
