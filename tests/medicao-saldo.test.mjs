import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
function load(path) {
  const exports = {};
  const code = ts.transpileModule(read(path), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  vm.runInNewContext(code, { exports, require: n => { throw new Error(`Unexpected import ${n}`); } });
  return exports;
}
const s = load('src/lib/medicaoSaldo.ts');

// Alto Garças, item 12.4: 7 un (R$ 98,96) + aditivo de 1 un (R$ 14,13) = 8 un / R$ 113,09.
const altoGarcas = { qtdAjustada: 8, totalAjustado: 113.09, qtdAcumAnterior: 7, totalAcumAnterior: 98.96 };

test('1. digitação manual acima do saldo é bloqueada com o saldo na mensagem', () => {
  assert.equal(s.excedeSaldo(1.01, altoGarcas), true);
  assert.equal(s.mensagemExcessoSaldo(altoGarcas, 'UN'),
    'Quantidade informada excede o saldo disponível do item. Saldo: 1,00 UN.');
});

test('2. RDO acima do saldo não entra acima do teto e o excedente é devolvido para listagem', () => {
  const r = s.limitarImportacaoRDO(3, altoGarcas);
  assert.equal(r.qtd, 1);
  assert.equal(r.excedente, 2);
  assert.deepEqual({ ...s.limitarImportacaoRDO(1, altoGarcas) }, { qtd: 1, excedente: 0 });
  assert.deepEqual({ ...s.limitarImportacaoRDO(5, { ...altoGarcas, qtdAcumAnterior: 8 }) }, { qtd: 0, excedente: 5 });
});

test('3. reimportar o mesmo quantitativo substitui o lançamento, não soma', () => {
  const a = s.calcularLancamentoMedicao(s.limitarImportacaoRDO(1, altoGarcas).qtd, altoGarcas);
  const b = s.calcularLancamentoMedicao(s.limitarImportacaoRDO(1, altoGarcas).qtd, altoGarcas);
  assert.deepEqual({ ...a }, { ...b });
  assert.equal(altoGarcas.qtdAcumAnterior + b.qnt, 8);
});

test('4. quantidade exatamente igual ao saldo é aceita e fecha 100%', () => {
  assert.equal(s.excedeSaldo(1, altoGarcas), false);
  const l = s.calcularLancamentoMedicao(1, altoGarcas);
  assert.equal(l.fechaItem, true);
  assert.equal((altoGarcas.qtdAcumAnterior + l.qnt) / altoGarcas.qtdAjustada * 100, 100);
});

test('5 e 11. Alto Garças 12.4: última parcela vale o saldo (14,13) e o item fecha em 113,09 = 100,00%', () => {
  const l = s.calcularLancamentoMedicao(1, altoGarcas);
  assert.equal(l.total, 14.13); // antes: 1/8 × 113,09 = 14,13625 → 14,14
  const acumulado = s.arredondarCentavos(altoGarcas.totalAcumAnterior + l.total);
  assert.equal(acumulado, 113.09);
  assert.equal(((acumulado / 113.09) * 100).toFixed(2), '100.00');
  assert.equal(s.acumuladoExcedeTeto(8, acumulado, altoGarcas), false);
  assert.equal(s.acumuladoExcedeTeto(8, 113.1, altoGarcas), true);
});

test('5b. parcelas intermediárias arredondadas nunca somam acima do contrato do item', () => {
  // 3 un a R$ 10,00 no total: 3,33 + 3,33 + fechamento 3,34
  const base = { qtdAjustada: 3, totalAjustado: 10, qtdAcumAnterior: 0, totalAcumAnterior: 0 };
  const p1 = s.calcularLancamentoMedicao(1, base);
  const p2 = s.calcularLancamentoMedicao(1, { ...base, qtdAcumAnterior: 1, totalAcumAnterior: p1.total });
  const p3 = s.calcularLancamentoMedicao(1, { ...base, qtdAcumAnterior: 2, totalAcumAnterior: p1.total + p2.total });
  assert.deepEqual([p1.total, p2.total, p3.total], [3.33, 3.33, 3.34]);
  assert.equal(s.arredondarCentavos(p1.total + p2.total + p3.total), 10);
  // parcela quase final não pode passar do que resta
  const quase = s.calcularLancamentoMedicao(0.999, { qtdAjustada: 1, totalAjustado: 0.01, qtdAcumAnterior: 0, totalAcumAnterior: 0.01 });
  assert.equal(quase.total, 0);
});

test('6. estorno negativo é permitido e mantém o sinal', () => {
  const cheio = { ...altoGarcas, qtdAcumAnterior: 8, totalAcumAnterior: 113.09 };
  assert.equal(s.excedeSaldo(-2, cheio), false);
  const l = s.calcularLancamentoMedicao(-2, cheio);
  assert.equal(l.qnt, -2);
  assert.equal(l.total, -28.27);
  assert.ok(l.percentual < 0);
});

test('7. após estorno o saldo reabre e volta a fechar exatamente no contrato', () => {
  const aposEstorno = { ...altoGarcas, qtdAcumAnterior: 6, totalAcumAnterior: 113.09 - 28.27 };
  assert.equal(s.saldoQuantidade(aposEstorno), 2);
  assert.equal(s.excedeSaldo(2, aposEstorno), false);
  assert.equal(s.excedeSaldo(2.5, aposEstorno), true);
  assert.equal(s.calcularLancamentoMedicao(2, aposEstorno).total, 28.27);
});

test('8. aditivo de acréscimo aumenta o saldo', () => {
  const semAditivo = { qtdAjustada: 7, totalAjustado: 98.96, qtdAcumAnterior: 7, totalAcumAnterior: 98.96 };
  assert.equal(s.excedeSaldo(1, semAditivo), true);
  assert.equal(s.excedeSaldo(1, altoGarcas), false);
});

test('9. supressão reduz o saldo e não permite excedente', () => {
  const suprimido = { qtdAjustada: 5, totalAjustado: 70.69, qtdAcumAnterior: 4, totalAcumAnterior: 56.55 };
  assert.equal(s.saldoQuantidade(suprimido), 1);
  assert.equal(s.excedeSaldo(2, suprimido), true);
  // pago acima da supressão: nenhum positivo cabe, estorno cabe
  const pagoAMaior = { ...suprimido, qtdAcumAnterior: 7 };
  assert.equal(s.excedeSaldo(0.01, pagoAMaior), true);
  assert.equal(s.excedeSaldo(-2, pagoAMaior), false);
  assert.equal(s.limitarImportacaoRDO(3, pagoAMaior).qtd, 0);
});

test('tolerância é só de ponto flutuante (1e-6), nunca 0,005', () => {
  assert.equal(s.TOLERANCIA_QTD, 1e-6);
  const base = { qtdAjustada: 0.3, totalAjustado: 30, qtdAcumAnterior: 0.1 + 0.1, totalAcumAnterior: 20 };
  assert.equal(s.excedeSaldo(0.1, base), false); // 0.1+0.2 !== 0.3 em binário
  assert.equal(s.excedeSaldo(0.104, base), true);
  assert.equal(s.calcularLancamentoMedicao(0.1, base).total, 10);
});

test('percentual acumulado exibido não passa de 100 e preserva negativos', () => {
  assert.equal(s.percentualAcumuladoExibicao(100.0055), 100);
  assert.equal(s.percentualAcumuladoExibicao(99.5), 99.5);
  assert.equal(s.percentualAcumuladoExibicao(-12), -12);
});

test('saldo com casas além de 2 não é escondido', () => {
  assert.equal(s.formatarSaldo(39.0399462), '39,039946');
  assert.equal(s.formatarSaldo(1), '1,00');
});

test('10. a tela usa a regra única e o banco tem a trava', () => {
  const tela = read('src/pages/Medicao.tsx');
  assert.ok(!/disponivel \+ 0\.005/.test(tela));
  assert.ok(tela.includes('listarItensAcimaDoSaldo(medicaoId, medicao.dados)'));
  assert.equal(tela.split('calcularLancamentoMedicao(').length - 1 >= 4, true);
  const mig = readdirSync(new URL('../supabase/migrations', import.meta.url))
    .map(f => read(`supabase/migrations/${f}`)).find(c => c.includes('medicao_items_validar_teto'));
  assert.ok(mig);
  assert.ok(mig.includes('BEFORE INSERT OR UPDATE ON public.medicao_items'));
  assert.ok(mig.includes('medicao_rdo_imports_bloquear_sobreposicao'));
});

