import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
function loadTs(path) {
  const exports = {};
  const code = ts.transpileModule(read(path), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  vm.runInNewContext(code, { exports, require: (n) => { throw new Error(`Unexpected import ${n}`); } });
  return exports;
}

const periodo = loadTs('src/lib/medicaoPeriodo.ts');

test('formatação de data YYYY-MM-DD não sofre desvio de fuso horário', () => {
  assert.equal(periodo.formatarDataBR('2026-05-01'), '01/05/2026');
  assert.equal(periodo.formatarDataBR('2026-10-31'), '31/10/2026');
  assert.equal(periodo.formatarDataBR('2026-02-30'), '');
  assert.equal(periodo.formatarPeriodoMedicao('2026-05-01', '2026-05-31'), '01/05/2026 a 31/05/2026');
});

test('próxima medição sugere dia seguinte ao periodo_fim da última medição', () => {
  const medicoes = [
    { id: 1, periodo_inicio: '2026-04-01', periodo_fim: '2026-04-30' },
    { id: 2, periodo_inicio: '2026-05-01', periodo_fim: '2026-05-31' },
  ];
  assert.equal(periodo.sugerirProximoPeriodoInicio(medicoes), '2026-06-01');
  assert.equal(periodo.sugerirProximoPeriodoInicio([{ id: 5, periodo_inicio: '2026-10-01', periodo_fim: '2026-10-31' }]), '2026-11-01');
  assert.equal(periodo.sugerirProximoPeriodoInicio([{ id: 12, periodo_inicio: '2026-12-01', periodo_fim: '2026-12-31' }]), '2027-01-01');
  assert.equal(periodo.sugerirProximoPeriodoInicio([{ id: 1, periodo_inicio: '2028-02-01', periodo_fim: '2028-02-28' }]), '2028-02-29');
  assert.equal(periodo.sugerirProximoPeriodoInicio([]), '');
});

test('sobreposição de períodos é detectada com mensagem clara e dia contíguo é permitido', () => {
  const medicoes = [
    { id: 1, periodo_inicio: '2026-05-01', periodo_fim: '2026-05-31' },
    { id: 2, periodo_inicio: '2026-06-01', periodo_fim: '2026-06-30' },
  ];

  const parcial = periodo.verificarSobreposicaoPeriodo('2026-05-20', '2026-06-05', medicoes);
  assert.ok(parcial);
  assert.equal(parcial.medicaoId, 1);
  assert.equal(
    parcial.mensagem,
    'Este período se sobrepõe à 1ª medição (01/05/2026 a 31/05/2026). Revise as datas.'
  );

  const fronteira = periodo.verificarSobreposicaoPeriodo('2026-06-30', '2026-07-31', medicoes);
  assert.ok(fronteira);
  assert.equal(fronteira.medicaoId, 2);

  const valido = periodo.verificarSobreposicaoPeriodo('2026-07-01', '2026-07-31', medicoes);
  assert.equal(valido, null);
});

test('vigência de aditivo trata sequência 0 e sequências positivas', () => {
  assert.equal(periodo.formatarVigenciaAditivo(0), 'Antes da 1ª medição');
  assert.equal(periodo.formatarVigenciaAditivo(4), 'a partir da 4ª medição');
  assert.equal(periodo.formatarVigenciaAditivo(undefined), '');
});

test('Medicao.tsx busca e preserva periodo_inicio, periodo_fim, data_vistoria e data_relatorio', () => {
  const src = read('src/pages/Medicao.tsx');
  assert.match(src, /periodo_inicio,\s*periodo_fim,\s*data_vistoria,\s*data_relatorio/);
  assert.match(src, /periodo_inicio:\s*newSession\.periodo_inicio\s*\?\?\s*datas\.periodo_inicio/);
  assert.match(src, /setMedicaoAtual\(novaMedicao\.id\)/);
});

test('aba Gestão foi removida e fluxo foi centralizado em Medição Atual + Análise Financeira', () => {
  const medicaoSrc = read('src/pages/Medicao.tsx');
  const cronogramaSrc = read('src/components/CronogramaView.tsx');
  const headerSrc = read('src/components/medicao/MedicaoHeaderBar.tsx');
  const listSrc = read('src/components/medicao/MedicoesRealizadasCard.tsx');
  const aditivosSrc = read('src/components/medicao/AditivosContratoCard.tsx');

  assert.doesNotMatch(medicaoSrc, /value="gestao"/);
  assert.match(medicaoSrc, /value="medicao-atual"/);
  assert.match(medicaoSrc, /value="analise-financeira"/);
  assert.match(medicaoSrc, /value="encerramento"/);

  assert.match(medicaoSrc, /<MedicaoHeaderBar/);
  assert.match(medicaoSrc, /<MedicoesRealizadasCard/);
  assert.match(medicaoSrc, /<AditivosContratoCard/);
  assert.match(medicaoSrc, /<ObraAuditLogs[\s\S]*collapsible/);
  assert.match(medicaoSrc, /<NovoAditivoModal/);

  // Importar Cronograma movido para CronogramaView (Análise Financeira)
  assert.doesNotMatch(medicaoSrc, /<ImportarCronograma/);
  assert.match(cronogramaSrc, /<ImportarCronograma/);

  // Permissões preservadas nos componentes operacionais
  assert.match(headerSrc, /podeReabrirMedicao/);
  assert.match(headerSrc, /isAdmin/);
  assert.match(headerSrc, /canEdit/);
  assert.match(listSrc, /podeReabrirMedicao/);
  assert.match(listSrc, /canEdit/);
  assert.match(aditivosSrc, /canEdit/);
});