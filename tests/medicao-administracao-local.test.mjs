import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
function load(path) {
  const exports = {};
  const code = ts.transpileModule(read(path), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  vm.runInNewContext(code, { exports, Math, Number, Map, Set, Array, Object, Error, Promise, require: n => { throw new Error(`Unexpected import ${n}`); } });
  return exports;
}
const al = load('src/lib/medicaoAdministracaoLocal.ts');
const pers = load('src/lib/medicaoPersistencia.ts');
const pagina = read('src/pages/Medicao.tsx');

// Planilha: 2 serviços (R$ 600 + R$ 400) e 1 item de AL (R$ 100, 10 un).
const folhas = [
  { id: 1, ehAdministracaoLocal: true, totalContratoAjustado: 100, quantidadeAjustada: 10 },
  { id: 2, ehAdministracaoLocal: false, totalContratoAjustado: 600, quantidadeAjustada: 6 },
  { id: 3, ehAdministracaoLocal: false, totalContratoAjustado: 400, quantidadeAjustada: 4 },
];
const itensPayload = [
  { id: 1, itemCode: '1.1', totalContratoAjustado: 100, quantidade: 10, alFolha: true },
  { id: 2, itemCode: '2.1', totalContratoAjustado: 600, quantidade: 6, alFolha: false },
  { id: 3, itemCode: '2.2', totalContratoAjustado: 400, quantidade: 4, alFolha: false },
];

/** Banco em memória que imita medicao_items + congelamento no bloqueio + limpeza na reabertura. */
function bancoFake(inicial = []) {
  const linhas = new Map(inicial.map(l => [l.item_code, { ...l }]));
  const eventos = [];
  let status = 'aberta';
  return {
    linhas, eventos,
    get status() { return status; },
    reabrir() {
      status = 'aberta';
      for (const l of linhas.values()) { l.qtd_congelado = null; l.total_congelado = null; }
    },
    io: {
      listarCodigos: async () => [...linhas.keys()],
      excluir: async codes => { eventos.push('excluir'); codes.forEach(c => linhas.delete(c)); },
      gravar: async payload => {
        eventos.push('gravar');
        payload.forEach(p => linhas.set(p.item_code, { ...(linhas.get(p.item_code) || {}), ...p }));
      },
      lerGravados: async () => { eventos.push('conferir'); return [...linhas.values()]; },
      bloquear: async () => {
        eventos.push('bloquear');
        status = 'bloqueada';
        for (const l of linhas.values()) { l.qtd_congelado = l.qtd; l.total_congelado = l.total; }
      },
    },
  };
}

/** Fluxo central, como a tela faz: recalcula AL → monta payload → grava → (bloqueia). */
async function persistir(banco, dadosTela, anteriores, bloquear) {
  const { dados } = al.calcularDistribuicaoAL({ itensFolha: folhas, dadosBase: dadosTela, dadosAnteriores: anteriores });
  const payload = pers.montarPayloadMedicao(dados, itensPayload);
  await pers.executarPersistenciaMedicao({ payload, bloquear, io: banco.io });
  return dados;
}

// Estado da tela com a AL desatualizada (zerada), como no defeito original.
const telaComALZerada = () => ({
  1: { qnt: 0, percentual: 0, total: 0 },
  2: { qnt: 3, percentual: 50, total: 300 },
});

test('1. digitar serviço → AL recalculada na hora → salvar grava a AL', async () => {
  const banco = bancoFake();
  const dados = await persistir(banco, telaComALZerada(), [], false);
  assert.equal(dados[1].total, 30); // 300/1000 de R$ 100
  assert.equal(banco.linhas.get('1.1').total, 30);
  assert.equal(banco.linhas.get('1.1').qtd, 3);
  assert.equal(banco.status, 'aberta');
});

test('2. salvar e bloquear congela a AL calculada, e o bloqueio vem depois da gravação conferida', async () => {
  const banco = bancoFake([{ item_code: '1.1', qtd: 0, pct: 0, total: 0 }]);
  await persistir(banco, telaComALZerada(), [], true);
  assert.equal(banco.linhas.get('1.1').total_congelado, 30);
  assert.deepEqual(banco.eventos, ['gravar', 'conferir', 'bloquear']);
});

test('3 e 4. bloquear (editor/fiscal) e salvar e bloquear (admin) usam o mesmo fluxo na tela', () => {
  assert.match(pagina, /const bloquearMedicao = \(medicaoId: number\) => salvarEBloquearInterno\(/);
  assert.match(pagina, /const salvarEBloquearMedicao = \(medicaoId: number\) => salvarEBloquearInterno\(/);
  // Só existe um ponto que bloqueia a medição, e ele fica dentro do fluxo de gravação.
  assert.equal((pagina.match(/blockSession\(/g) || []).length, 1);
  assert.match(pagina, /bloquear: \(\) => blockSession\(sessionId\)/);
  // E um único ponto que grava itens de medição.
  assert.equal((pagina.match(/upsertItems\(/g) || []).length, 1);
});

test('3b. falha na gravação impede o bloqueio', async () => {
  const banco = bancoFake();
  banco.io.gravar = async () => { throw new Error('falha de rede'); };
  await assert.rejects(() => persistir(banco, telaComALZerada(), [], true), /falha de rede/);
  assert.equal(banco.status, 'aberta');
  const banco2 = bancoFake();
  banco2.io.gravar = async () => {}; // gravação que não chega ao banco
  await assert.rejects(() => persistir(banco2, telaComALZerada(), [], true), /não confirmada/);
  assert.equal(banco2.status, 'aberta');
});

test('5. reabrir → AL recalculada sobre os valores atuais (zero congelado não sobrevive)', async () => {
  const banco = bancoFake([
    { item_code: '1.1', qtd: 0, pct: 0, total: 0, qtd_congelado: 0, total_congelado: 0 },
    { item_code: '2.1', qtd: 3, pct: 50, total: 300, qtd_congelado: 3, total_congelado: 300 },
  ]);
  banco.reabrir();
  const dados = await persistir(banco, telaComALZerada(), [], true);
  assert.equal(dados[1].total, 30);
  assert.equal(banco.linhas.get('1.1').total_congelado, 30);
  assert.match(pagina, /const dadosRecalculados = prepararDadosMedicaoParaPersistencia\(medicaoId, medicoesReabertas\)/);
});

test('6 e 7. importação do RDO e última medição gravam pelo fluxo central, com AL recalculada', async () => {
  // Medição anterior: 300 de serviços e 30 de AL. Importação/última medição lança o restante.
  const anterior = { 1: { qnt: 3, percentual: 30, total: 30 }, 2: { qnt: 3, percentual: 50, total: 300 } };
  const banco = bancoFake();
  const dados = await persistir(banco, { 2: { qnt: 3, percentual: 50, total: 300 }, 3: { qnt: 4, percentual: 100, total: 400 } }, [anterior], false);
  assert.equal(dados[1].total, 70); // fecha a AL em 100%
  assert.equal(banco.linhas.get('1.1').total, 70);
  assert.equal(banco.linhas.get('1.1').qtd, 7);
  const chamadas = pagina.match(/await persistirMedicao\(medicaoAtual, \{\s*bloquear: false,\s*medicoesFonte: medicoesAtualizadas,/g) || [];
  assert.equal(chamadas.length, 2);
});

test('8. AL realmente zero é gravada como zero e limpa o valor antigo', async () => {
  const anterior = { 1: { qnt: 3, percentual: 30, total: 30 }, 2: { qnt: 3, percentual: 50, total: 300 } };
  const banco = bancoFake([{ item_code: '1.1', qtd: 5, pct: 50, total: 50 }, { item_code: '9.9', qtd: 1, pct: 1, total: 1 }]);
  // Lançamento e estorno que se anulam: execução acumulada não muda → AL da medição = 0.
  const dados = await persistir(banco, { 1: { qnt: 5, percentual: 50, total: 50 }, 2: { qnt: 1, percentual: 16.67, total: 100 }, 3: { qnt: -1, percentual: -25, total: -100 } }, [anterior], true);
  assert.equal(dados[1].total, 0);
  assert.equal(banco.linhas.get('1.1').total, 0);
  assert.equal(banco.linhas.get('1.1').total_congelado, 0);
  assert.equal(banco.linhas.has('9.9'), false); // item que saiu da tela é removido
  // AL sem lançamento nenhum na tela também entra no payload.
  const p = pers.montarPayloadMedicao({ 2: { qnt: 1, percentual: 1, total: 1 } }, itensPayload);
  assert.deepEqual(p.map(x => x.item_code), ['1.1', '2.1']);
  assert.equal(p[0].total, 0);
});

test('9. Alto Garças, 4ª medição: com os dados reais a AL não zera', async () => {
  const fx = JSON.parse(read('tests/fixtures/alto-garcas-medicao4-al.json'));
  const idPorCodigo = new Map(fx.folhas.map((f, i) => [f.item, i + 1]));
  const itensFolha = fx.folhas.map(f => ({ id: idPorCodigo.get(f.item), ehAdministracaoLocal: f.al, totalContratoAjustado: f.tc, quantidadeAjustada: f.qa }));
  const dadosDe = seq => Object.fromEntries(
    fx.medicoes.find(m => m.seq === seq).itens
      .filter(i => idPorCodigo.has(i.item))
      .map(i => [idPorCodigo.get(i.item), { qnt: i.qnt, percentual: 0, total: i.total }]),
  );
  const base = dadosDe(4);
  assert.equal(base[idPorCodigo.get('1.1')].total, 0); // como estava congelado
  const r = al.calcularDistribuicaoAL({ itensFolha, dadosBase: base, dadosAnteriores: [1, 2, 3].map(dadosDe) });
  assert.equal(r.recalculado, true);
  const a11 = r.dados[idPorCodigo.get('1.1')], a12 = r.dados[idPorCodigo.get('1.2')];
  assert.equal(a11.total, 2863.82);
  assert.equal(a12.total, 3383.16);
  assert.equal(Math.round((a11.total + a12.total) * 100) / 100, 6246.98);
  const payload = pers.montarPayloadMedicao(r.dados, fx.folhas.map(f => ({ id: idPorCodigo.get(f.item), itemCode: f.item, totalContratoAjustado: f.tc, quantidade: f.qa, alFolha: f.al })));
  const banco = bancoFake([{ item_code: '1.1', qtd: 0, pct: 0, total: 0 }, { item_code: '1.2', qtd: 0, pct: 0, total: 0 }]);
  await pers.executarPersistenciaMedicao({ payload, bloquear: true, io: banco.io });
  assert.equal(banco.linhas.get('1.1').total_congelado, 2863.82);
  assert.equal(banco.linhas.get('1.2').total_congelado, 3383.16);
});

test('sem item de AL ou sem serviço medido, os dados não são alterados', () => {
  const d = { 2: { qnt: 1, percentual: 1, total: 100 } };
  assert.equal(al.calcularDistribuicaoAL({ itensFolha: folhas.slice(1), dadosBase: d, dadosAnteriores: [] }).dados, d);
  const vazio = al.calcularDistribuicaoAL({ itensFolha: folhas, dadosBase: {}, dadosAnteriores: [] });
  assert.equal(vazio.recalculado, false);
});
