import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import ExcelJS from 'exceljs';
function carregar(nome) {
  const src = readFileSync(new URL(`../src/lib/${nome}.ts`, import.meta.url), 'utf8');
  const js = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const exp = {};
  new Function('exports', 'require', js)(exp, (dep) =>
    dep === 'exceljs' ? ExcelJS : carregar(dep.slice(2)),
  );
  return exp;
}
const { prepararPlanilha, precoContratual, calcularPrecoLinha } = carregar('precoPlanilha');
const { readExcelFile, readCsvAsExcel } = carregar('excelUtils');
const header = [
  'Item',
  'Código',
  'Banco',
  'Descrição',
  'Und',
  'Quant.',
  'Valor Unit',
  'Valor Unit com BDI',
  'Total sem Desconto',
  'Total com Desconto',
];
const linha = ['21.4.2', '98689', 'SINAPI', 'Soleira', 'M', 2.22, 130.22, 166.08, 368.69, 304.64];
const acrescimo = [...linha.slice(0, 5), 1.02, 130.22, 166.08, 169.4, 139.97];
const importar = (r, bases = new Map()) => prepararPlanilha([header, r], 17.37, 0, bases);
const base = Object.freeze({ preco: 166.08, estimado: false, qtdAnterior: 2.22, totalAnterior: 304.64 });
const anteriores = new Map([['21.4.2', base]]);
test('novo extracontratual guarda a célula H, não 368,69 / 2,22', () => {
  const {
    itens: [i],
    avisos,
  } = importar(linha);
  assert.equal(avisos.length, 0);
  assert.equal(i.valorUnitarioBruto, 166.08);
  assert.equal(i.valorTotal, 304.64);
  assert.equal(i.referencia.unitarioSemBdi, 130.22);
  assert.equal(i.valorTotalSemDesconto, 368.69);
  assert.ok(Math.abs(i.valorUnitario - 137.231904) < 1e-12);
});
test('acréscimo manual com a referência reidratada e truncamento em duas etapas', () => {
  const { preco } = precoContratual(importar(linha).itens[0]);
  assert.equal(calcularPrecoLinha(1.02, 17.37, preco, base).total, 139.97);
  assert.equal(calcularPrecoLinha(1.02, 17.37, 368.69 / 2.22).total, 139.96);
});
test('importação e reimportação reproduzem o mesmo acréscimo sem tocar no histórico', () => {
  for (let n = 0; n < 2; n++) {
    const {
      itens: [i],
      avisos,
    } = importar(acrescimo, anteriores);
    assert.equal(i.valorTotal, 139.97);
    assert.equal(i.referencia.bruto, 169.4);
    assert.equal(avisos.length, 0);
    assert.equal(base.totalAnterior, 304.64);
  }
});
test('XLSX de orçamento: mantém precisão efetiva, ignora formatação e não reaplica BDI', async () => {
  const w = new ExcelJS.Workbook();
  const sheet = w.addWorksheet('teste');
  sheet.addRow(['Título']);
  sheet.addRow([
    ...header.slice(0, 6),
    'Preço unitário c/ BDI',
    'Valor Unitário sem BDI',
    'Total líquido',
    'Total bruto',
  ]);
  sheet.addRow([...linha.slice(0, 6), 166.081234, 130.22, 304.64, 368.69]);
  sheet.getCell('G3').numFmt = '0.00';
  const rows = await readExcelFile(await w.xlsx.writeBuffer());
  const i = prepararPlanilha(rows, 17.37, 27).itens[0];
  assert.equal(i.valorUnitarioBruto, 166.081234);
  assert.equal(i.referencia.liquido, 304.64);
  assert.equal(i.referencia.bruto, 368.69);
});
test('preço ausente: sinaliza estimativa no ingresso e na reutilização', () => {
  const r = [...linha];
  r[7] = null;
  const {
    itens: [i],
    avisos,
  } = importar(r);
  assert.equal(i.valorUnitarioBruto, 368.69 / 2.22);
  assert.equal(precoContratual(i).estimado, true);
  assert.ok(avisos.length);
  r[8] = null;
  assert.throws(() => importar(r), /sem preço bruto/);
});
test('preço diferente exige revisão e nunca substitui a base', () => {
  const r = [...acrescimo];
  r[7] = 170;
  r[8] = 173.4;
  r[9] = 143.28;
  const {
    itens: [i],
    avisos,
  } = importar(r, anteriores);
  assert.equal(i.valorUnitarioBruto, 166.08);
  assert.equal(i.valorTotal, 139.97);
  assert.equal(avisos.length, 3);
});
test('não substitui preço original válido pelo quociente mesmo com divergência no orçamento', () => {
  const r = [...linha];
  r[7] = 166.076;
  r[8] = 368.7;
  const {
    itens: [i],
    avisos,
  } = prepararPlanilha([header, r], 17.37);
  assert.equal(i.valorUnitarioBruto, 166.076);
  assert.ok(avisos.length);
});
test('1.2 contratual: 30 × 47,67', () => assert.equal(calcularPrecoLinha(30, 17.37, 47.67).total, 1181.69));
test('4.2 supressão integral respeita o saldo, inclusive com resíduo', () => {
  assert.equal(
    calcularPrecoLinha(-124.89, 17.37, 2.8, { qtdAnterior: 124.89, totalAnterior: 288.94 }).total,
    -288.94,
  );
  assert.equal(
    calcularPrecoLinha(-124.89, 17.37, 2.8, { qtdAnterior: 124.89, totalAnterior: 288.93 }).total,
    -288.93,
  );
});
test('CSV com vírgula decimal não desloca as colunas', async () => {
  const rows = await readCsvAsExcel(
    header.join(';') + '\n' + linha.join(';').replace(/(\d+)\.(\d+)(?=;|$)/g, '$1,$2'),
  );
  assert.equal(prepararPlanilha(rows, 17.37, 0, new Map()).itens[0].valorTotal, 304.64);
});
test('duplicidade é recusada antes de substituir linhas', () =>
  assert.throws(() => prepararPlanilha([header, linha, linha], 17.37, 0, new Map()), /duplicado/));
