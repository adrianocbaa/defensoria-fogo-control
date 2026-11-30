import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const src = readFileSync(new URL('../src/lib/rdoElegibilidade.ts', import.meta.url), 'utf8');
const exports = {};
vm.runInNewContext(ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports });
const { isSobAdministracao, isElegivelRdo, formatarAvancoFisico } = exports;

// Árvore de Alta Floresta (macro 1 ADMINISTRAÇÃO)
const itens = [
  { item: '1', descricao: 'ADMINISTRAÇÃO' },
  { item: '1.1', descricao: 'ENGENHEIRO CIVIL', eh_administracao_local: true },
  { item: '1.3', descricao: 'TAXA ART/RRT - CREA/CAU', eh_administracao_local: false },
  { item: '2', descricao: 'PINTURA' },
  { item: '2.1', descricao: 'PINTURA LÁTEX', eh_administracao_local: false },
  { item: '3', descricao: 'Administração de obra' },
  { item: '3.1', descricao: 'ITEM', eh_administracao_local: false },
];
const find = c => itens.find(i => i.item === c);

test('item filho de ADMINISTRAÇÃO sem flag (ART 1.3) fica fora', () => {
  assert.equal(isSobAdministracao('1.3', itens), true);
  assert.equal(isElegivelRdo(find('1.3'), itens), false);
});
test('item com eh_administracao_local continua fora', () => {
  assert.equal(isElegivelRdo(find('1.1'), itens), false);
});
test('item físico normal participa', () => {
  assert.equal(isElegivelRdo(find('2.1'), itens), true);
});
test('descrição só contendo "administração" não bloqueia (igual ao banco)', () => {
  assert.equal(isElegivelRdo(find('3.1'), itens), true);
});
test('10.1 não é confundido com filho de 1', () => {
  assert.equal(isSobAdministracao('10.1', itens), false);
});
test('Alta Floresta: antes 99,9593% exibia 100,0; agora 99,95 e depois 100,00', () => {
  assert.equal(formatarAvancoFisico(99.959276), '99,95');
  assert.equal(formatarAvancoFisico(99.996), '99,99');
  assert.equal(formatarAvancoFisico(100), '100,00');
  assert.equal(formatarAvancoFisico(99.99999999999999), '100,00');
});
