import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
function load(path) {
  const exports = {};
  const code = ts.transpileModule(read(path), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  vm.runInNewContext(code, { exports, require: n => { throw new Error(`Unexpected import ${n}`); } });
  return exports;
}

const calc = load('src/lib/medicaoCalculo.ts');
const snap = load('src/lib/medicaoSnapshot.ts');

test('1) orçamento sem extracontratual mantém resultado idêntico (origem contratual, null ou undefined)', () => {
  const orcItems = [
    { item: '1', total_contrato: 3000, origem: 'contratual' },
    { item: '1.1', total_contrato: 1000, origem: 'contratual' },
    { item: '1.2', total_contrato: 1200, origem: null },
    { item: '1.3', total_contrato: 800 },
  ];
  const aditivos = [{ total: 500 }];
  const sessions = [{ id: 's1', sequencia: 1, status: 'bloqueada' }];
  const medItems = [
    { medicao_id: 's1', item_code: '1.1', pct: 100, total: 1000 },
    { medicao_id: 's1', item_code: '1.2', pct: 50, total: 600 },
  ];

  const r = calc.calcularFinanceiroMedicao(orcItems, aditivos, sessions, medItems, 0, 0);
  assert.equal(r.temPlanilha, true);
  assert.equal(r.totalContratoOrcamento, 3000);
  assert.equal(r.totalAditivo, 500);
  assert.equal(r.totalContrato, 3500);
  assert.equal(r.valorAcumulado, 1600);
  assert.equal(Number(r.percentualExecutado.toFixed(2)), 45.71);
});

test('2) extracontratual com total_contrato preenchido e presente no aditivo não duplica', () => {
  const orcItems = [
    { item: '1', total_contrato: 10000, origem: 'contratual' },
    { item: '1.1', total_contrato: 10000, origem: 'contratual' },
    { item: '2', total_contrato: 1500, origem: 'extracontratual' },
    { item: '2.1', total_contrato: 1500, origem: 'extracontratual' },
  ];
  const aditivos = [{ total: 1500 }];
  const sessions = [{ id: 's1', sequencia: 1, status: 'bloqueada' }];
  const medItems = [
    { medicao_id: 's1', item_code: '1.1', pct: 100, total: 10000 },
    { medicao_id: 's1', item_code: '2.1', pct: 100, total: 1500 },
  ];

  const r = calc.calcularFinanceiroMedicao(orcItems, aditivos, sessions, medItems, 0, 0);
  assert.equal(r.totalContratoOrcamento, 10000);
  assert.equal(r.totalAditivo, 1500);
  assert.equal(r.totalContrato, 11500);
  assert.equal(r.valorAcumulado, 11500);
  assert.equal(r.percentualExecutado, 100);
  assert.equal(calc.buildTotalContratoPorItem(orcItems).has('2.1'), false);
});

test('3) extracontratual com total_contrato = 0 não gera impacto', () => {
  const orcItems = [
    { item: '1.1', total_contrato: 5000, origem: 'contratual' },
    { item: '2.1', total_contrato: 0, origem: 'extracontratual' },
  ];
  const aditivos = [{ total: 800 }];
  const sessions = [{ id: 's1', sequencia: 1, status: 'bloqueada' }];
  const medItems = [{ medicao_id: 's1', item_code: '1.1', pct: 50, total: 2500 }];

  const r = calc.calcularFinanceiroMedicao(orcItems, aditivos, sessions, medItems, 0, 0);
  assert.equal(r.totalContratoOrcamento, 5000);
  assert.equal(r.totalAditivo, 800);
  assert.equal(r.totalContrato, 5800);
  assert.equal(r.valorAcumulado, 2500);
});

test('4) caso de aceite Nobres (Contrato 175/2025): 579.938,76 + 100.078,32 = 680.017,08 / 100,00%', () => {
  const orcItems = [
    { item: '1', total_contrato: 579938.76, origem: 'contratual' },
    { item: '1.1', total_contrato: 579938.76, origem: 'contratual' },
    { item: '27', total_contrato: 365.18, origem: 'extracontratual' },
    { item: '27.1', total_contrato: 365.18, origem: 'extracontratual' },
    { item: '28', total_contrato: 0, origem: 'extracontratual' },
    { item: '28.1', total_contrato: 0, origem: 'extracontratual' },
  ];
  // Aditivo 4º termo (10.771,50, inclui 27.1 de 365,18) + 7º termo (89.306,81726) = 100.078,31726 -> 100.078,32
  const aditivos = [{ total: 10771.5 }, { total: 89306.81726044121 }];
  const sessions = [1, 2, 3, 4, 5, 6, 7].map(seq => ({ id: `m${seq}`, sequencia: seq, status: 'bloqueada' }));
  const medItems = [
    { medicao_id: 'm1', item_code: '1.1', pct: 0, total: 22515.81 },
    { medicao_id: 'm2', item_code: '1.1', pct: 0, total: 43656.87 },
    { medicao_id: 'm3', item_code: '1.1', pct: 0, total: 71497.49 },
    { medicao_id: 'm4', item_code: '1.1', pct: 0, total: 86020.62 },
    { medicao_id: 'm4', item_code: '27.1', pct: 200, total: 730.36 },
    { medicao_id: 'm5', item_code: '1.1', pct: 0, total: 160866.06 },
    { medicao_id: 'm5', item_code: '27.1', pct: -100, total: -365.18 }, // estorno negativo
    { medicao_id: 'm6', item_code: '1.1', pct: 0, total: 161274.21 },
    { medicao_id: 'm7', item_code: '1.1', pct: 0, total: 136642.04 },
    { medicao_id: 'm7', item_code: '28.1', pct: 0, total: -2821.2 }, // estornos 7ª medição
  ];

  const r = calc.calcularFinanceiroMedicao(orcItems, aditivos, sessions, medItems, 579938.76, 0);
  assert.equal(r.totalContratoOrcamento, 579938.76);
  assert.equal(r.totalAditivo, 100078.32);
  assert.equal(r.totalContrato, 680017.08);
  assert.equal(r.valorAcumulado, 680017.08);
  assert.equal(r.percentualExecutado, 100);
  assert.equal(r.marcos[4].valorMedicao, 160500.88);
  assert.equal(r.marcos[6].valorMedicao, 133820.84);
});

test('4b) caso real São Félix do Araguaia (Contrato 057/2026): remove R$ 25.674,20 de dupla contagem', () => {
  const orcItems = [
    { item: '1', total_contrato: 233493.84, origem: 'contratual' },
    { item: '1.1', total_contrato: 233493.84, origem: 'contratual' },
    { item: '17', total_contrato: 25367.81, origem: 'extracontratual' },
    { item: '17.1', total_contrato: 25674.2, origem: 'extracontratual' },
  ];
  const aditivos = [{ total: 26904.52 }];
  const sessions = [1, 2, 3].map(seq => ({ id: `sf${seq}`, sequencia: seq, status: 'bloqueada' }));
  const medItems = [
    { medicao_id: 'sf1', item_code: '1.1', pct: 0, total: 10879.15 },
    { medicao_id: 'sf2', item_code: '1.1', pct: 0, total: 58958.16 },
    { medicao_id: 'sf3', item_code: '1.1', pct: 0, total: 169181.31 },
  ];

  const r = calc.calcularFinanceiroMedicao(orcItems, aditivos, sessions, medItems, 233493.84, 0);
  assert.equal(r.totalContratoOrcamento, 233493.84);
  assert.equal(r.totalAditivo, 26904.52);
  assert.equal(r.totalContrato, 260398.36);
  assert.equal(r.valorAcumulado, 239018.62);
  assert.equal(Number(r.percentualExecutado.toFixed(2)), 91.79);
});

test('5) estornos negativos continuam compondo acumulado líquido', () => {
  const orcItems = [
    { item: '1.1', total_contrato: 2000, origem: 'contratual' },
    { item: '2.1', total_contrato: 500, origem: 'extracontratual' },
  ];
  const aditivos = [{ total: 500 }];
  const sessions = [
    { id: 's1', sequencia: 1, status: 'bloqueada' },
    { id: 's2', sequencia: 2, status: 'bloqueada' },
  ];
  const medItems = [
    { medicao_id: 's1', item_code: '1.1', pct: 50, total: 1000 },
    { medicao_id: 's1', item_code: '2.1', pct: 100, total: 500 },
    { medicao_id: 's2', item_code: '2.1', pct: -50, total: -250 },
  ];

  const r = calc.calcularFinanceiroMedicao(orcItems, aditivos, sessions, medItems, 0, 0);
  assert.equal(r.totalContrato, 2500);
  assert.equal(r.marcos[0].valorMedicao, 1500);
  assert.equal(r.marcos[1].valorMedicao, -250);
  assert.equal(r.valorAcumulado, 1250);
  assert.equal(r.percentualExecutado, 50);
});

test('6) snapshots congelados (total_congelado) continuam respeitados', () => {
  const orcItems = [
    { item: '1.1', total_contrato: 1000, origem: 'contratual' },
    { item: '2.1', total_contrato: 200, origem: 'extracontratual' },
  ];
  const aditivos = [{ total: 200 }];
  const sessions = [{ id: 's1', sequencia: 1, status: 'bloqueada' }];
  const medItemsRaw = [
    { medicao_id: 's1', item_code: '1.1', pct: 50, total: 550, pct_congelado: 50, total_congelado: 500 },
    { medicao_id: 's1', item_code: '2.1', pct: 100, total: 250, pct_congelado: 100, total_congelado: 200 },
  ];
  const medItems = snap.resolveItensEfetivos(medItemsRaw);

  const r = calc.calcularFinanceiroMedicao(orcItems, aditivos, sessions, medItems, 0, 0);
  assert.equal(r.totalContrato, 1200);
  assert.equal(r.valorAcumulado, 700);
});

test('7) macros (itens pai) nunca entram na soma do orçamento-base', () => {
  const orcItems = [
    { item: '1', total_contrato: 999999, origem: 'contratual' },
    { item: '1.1', total_contrato: 999999, origem: 'contratual' },
    { item: '1.1.1', total_contrato: 400, origem: 'contratual' },
    { item: '1.1.2', total_contrato: 600, origem: 'contratual' },
    { item: '2', total_contrato: 50000, origem: 'extracontratual' },
    { item: '2.1', total_contrato: 50000, origem: 'extracontratual' },
  ];
  const r = calc.calcularFinanceiroMedicao(orcItems, [{ total: 500 }], [], [], 0, 0);
  assert.equal(r.totalContratoOrcamento, 1000);
  assert.equal(r.totalContrato, 1500);
});

test('8) todos os consumidores batch de calcularFinanceiroMedicao selecionam origem e status', () => {
  const consumidores = [
    'src/hooks/useMedicoesFinanceiro.ts',
    'src/hooks/useObrasValorPagoMap.ts',
    'src/pages/AdminObras.tsx',
    'src/pages/AdminObrasEstatisticas.tsx',
  ];
  for (const file of consumidores) {
    const src = read(file);
    const orcMatch = src.match(/from\('orcamento_items'\)[\s\S]*?\.select\(([^)]+)\)/);
    assert.ok(orcMatch, `${file} deve consultar orcamento_items`);
    assert.ok(orcMatch[1].includes('origem'), `${file} deve selecionar origem em orcamento_items`);

    const sessMatch = src.match(/from\('medicao_sessions'\)[\s\S]*?\.select\(([^)]+)\)/);
    assert.ok(sessMatch, `${file} deve consultar medicao_sessions`);
    assert.ok(sessMatch[1].includes('status'), `${file} deve selecionar status em medicao_sessions`);
  }
});