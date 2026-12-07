import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PROJECTS_DIR } from '../../config/constants.js';
import { templatesService } from './templates.service.js';

describe('TemplatesService', () => {
  const testOrg = `tpl-org-${Date.now()}`;
  const repoRef = `${testOrg}/tpl-repo`;
  const repoDir = path.join(PROJECTS_DIR, testOrg, 'tpl-repo');

  beforeEach(() => {
    fs.mkdirSync(repoDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(path.join(PROJECTS_DIR, testOrg), { recursive: true, force: true });
  });

  it('deve criar e listar template do projeto', () => {
    const created = templatesService.createProjectTemplate(repoRef, {
      id: 'regra-negocio',
      title: 'Regra de Negócio',
      category: 'negocio',
      content: '# Regra de Negócio\n\n## Cenários BDD\n',
      prompt: 'Entreviste o PO sobre pré-condições e exceções.',
    });

    assert.equal(created.success, true);
    assert.equal(created.template.id, 'regra-negocio');

    const fetched = templatesService.getProjectTemplate('regra-negocio', repoRef);
    assert.ok(fetched);
    assert.equal(fetched?.title, 'Regra de Negócio');
  });

  it('resolveTemplate deve priorizar template do projeto sobre template da comunidade', () => {
    const communityList = templatesService.getCommunityTemplates();
    if (communityList.length === 0) {
      // Sem templates comunitários disponíveis neste ambiente: valida criação e resolução local
      templatesService.createProjectTemplate(repoRef, {
        id: 'custom-spec',
        title: 'Spec Custom',
        content: '# Local',
      });
      const resolved = templatesService.resolveTemplate('custom-spec', repoRef);
      assert.equal(resolved?.title, 'Spec Custom');
      return;
    }

    const firstCommunity = communityList[0];
    templatesService.createProjectTemplate(repoRef, {
      id: firstCommunity.id,
      title: 'Override do Projeto',
      content: '# Override Local',
    });

    const resolved = templatesService.resolveTemplate(firstCommunity.id, repoRef);
    assert.equal(resolved?.title, 'Override do Projeto');
  });
});
