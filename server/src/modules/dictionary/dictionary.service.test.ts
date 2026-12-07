import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PROJECTS_DIR } from '../../config/constants.js';
import { dictionaryService } from './dictionary.service.js';

describe('DictionaryService', () => {
  const testOrg = `dict-org-${Date.now()}`;
  const repoRef = `${testOrg}/dict-repo`;
  const repoDir = path.join(PROJECTS_DIR, testOrg, 'dict-repo');

  beforeEach(() => {
    fs.mkdirSync(repoDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(path.join(PROJECTS_DIR, testOrg), { recursive: true, force: true });
  });

  it('deve retornar estrutura vazia padrão quando não houver dicionário salvo', () => {
    const dict = dictionaryService.getDictionary(repoRef);
    assert.equal(dict.version, '1.0.0');
    assert.deepEqual(dict.terms, []);
  });

  it('deve salvar e ler dicionário válido de forma atômica em .dictionary.json', () => {
    const payload = {
      version: '1.0.0',
      terms: [
        {
          term: 'Estorno PIX',
          definition: 'Devolução integral de transferência PIX.',
          domain: 'Billing',
          category: 'Process',
        },
      ],
      domains: ['Billing'],
    };

    const res = dictionaryService.saveDictionary(payload, repoRef);
    assert.equal(res.success, true);
    assert.equal(fs.existsSync(path.join(repoDir, '.dictionary.json')), true);

    const loaded = dictionaryService.getDictionary(repoRef);
    assert.equal(loaded.terms.length, 1);
    assert.equal(loaded.terms[0].term, 'Estorno PIX');
  });

  it('deve rejeitar dicionário fora do schema JSON', () => {
    assert.throws(() => {
      dictionaryService.saveDictionary({ invalid: true }, repoRef);
    }, /Dados do dicionário inválidos/);
  });
});
