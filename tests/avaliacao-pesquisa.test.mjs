import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFileSync } from "node:fs";
import ExcelJS from "exceljs";
function load(n) {
  const obj = {};
  new Function(
    "exports",
    "require",
    ts.transpileModule(readFileSync(`src/lib/avaliacao/${n}.ts`, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
      },
    }).outputText,
  )(obj, (s) => (s === "exceljs" ? ExcelJS : P));
  return obj;
}
const P = load("pesquisa"),
  E = load("pesquisaExcel");
const attrs = [
  {
    codigo: "TEM_ESTACIONAMENTO",
    id: "bool",
    nome: "Estacionamento",
    data_type: "BOOL",
  },
  { codigo: "BANHEIROS", id: "b", nome: "Banheiros", data_type: "NUMERIC" },
];
const vars = [
  { id: "dist", nome: "Distância ao Fórum", unidade: "km", fonte: "MANUAL" },
];
const cs = P.camposPesquisa(vars, attrs);
test("Planilha2 A1:K17 • coluna mista, sem dados inventados", async () => {
  const w = new ExcelJS.Workbook();
  w.addWorksheet("Planilha1");
  const s = w.addWorksheet("Planilha2");
  s.addRow([
    "Imóvel",
    "Tipo",
    "Endereço",
    "Área",
    "Valor de Locação",
    "Vagas de Estacionamento",
    "Banheiros",
    "Distância do Forum (km)",
    "Maps",
    "Contato",
    "Telefone",
  ]);
  for (let i = 0; i < 16; i++)
    s.addRow([
      i + 1,
      i < 8 ? "Comercial" : "https://example.org/" + i,
      "Rua " + i,
      ...[
        [293.57, 1600, "Não", 2, 2.4],
        ["439,52", 9000, "Não", 2, "1,9"],
        [312.74, 7000, "Sim", 3, 2.4],
      ][i % 3],
      "https://maps.example.org/" + i,
      "Exemplo",
      "000000",
    ]);
  if (process.env.FIXTURE) await w.xlsx.writeFile(process.env.FIXTURE);
  const [, sheet] = await E.abrirExcel(await w.xlsx.writeBuffer());
  const [headers, ...data] = sheet.cells;
  const map = headers.map((h) => P.sugerir(h, cs, true));
  assert.deepEqual(map, [
    "",
    "misto",
    "endereco",
    "area",
    "valor_utilizado",
    "bool",
    "b",
    "dist",
    "maps_url",
    "contato",
    "telefone",
  ]);
  const rows = data.map((r, i) => P.mapear(r, map, "" + i));
  assert.equal(rows.length, 16);
  assert.equal(rows.filter((r) => !r.tipo_imovel && r.url_anuncio).length, 8);
  const p = P.payload(rows[0], cs, "5101803");
  assert.equal(p.atributos.bool, false);
  assert.equal(p.manuais.dist, 2.4);
  assert.equal(p.telefone, "000000");
  for (const k of [
    "natureza_dado",
    "data_observacao",
    "area_construida",
    "area_terreno",
  ])
    assert.equal(p[k], undefined);
  assert.equal(P.payload(rows[2], cs, "").atributos.bool, true);
  assert.equal(
    P.camposPesquisa(vars, attrs, true).some((c) => c.key === "dist"),
    false,
  );
});
test("TSV, zero, moeda, endereços por município e protocolos", () => {
  const rs = P.colar(
    [{ id: "1" }, { id: "2" }],
    ["b", "dist"],
    0,
    0,
    "0\t2,4\r\n\t1.234\r\n",
  );
  assert.equal(P.payload(rs[0], cs, "").atributos.b, 0);
  assert.equal(P.payload(rs[1], cs, "").atributos.b, undefined);
  assert.equal(P.decimal("1.234"), 1.234);
  assert.equal(P.decimal("R$ 1.600,00"), 1600);
  assert.ok(P.erro({ kind: "url" }, "javascript:alert(1)"));
  assert.ok(P.erro({ kind: "area" }, "0"));
  assert.ok(P.erro({ kind: "num" }, "Sim"));
  assert.notDeepEqual(
    P.chaves({ municipio_ibge: "1", endereco: "Rua" }),
    P.chaves({ municipio_ibge: "2", endereco: "Rua" }),
  );
});
test("exportação como texto e fórmula sem resultado", async () => {
  const w = new ExcelJS.Workbook();
  await w.xlsx.load(
    await E.gerarExcel([{ key: "x", name: "Teste" }], [{ x: "=1+1" }]),
  );
  const s = w.worksheets[0];
  assert.equal(s.getCell("A2").type, ExcelJS.ValueType.String);
  s.getCell("A3").value = { formula: "1+1" };
  s.getCell("A4").value = { formula: "2+2", result: 4 };
  const [a] = await E.abrirExcel(await w.xlsx.writeBuffer());
  assert.equal(a.cells[2][0], "⚠ sem resultado");
  assert.equal(a.cells[3][0], "4");
});
test("modelo identifica a variável pelo ID, com lista e instruções", async () => {
  const buffer = await E.gerarExcel(cs, [], true);
  const [sheet, guide] = await E.abrirExcel(buffer);
  const column = cs.findIndex((c) => c.key === "dist") + 1;
  assert.equal(sheet.ids[`1:${column}`], "dist");
  assert.equal(guide.cells[column][0], "Distância ao Fórum (km)");
  const w = new ExcelJS.Workbook();
  await w.xlsx.load(buffer);
  assert.equal(
    w.worksheets[0].getCell(2, cs.findIndex((c) => c.key === "bool") + 1)
      .dataValidation.type,
    "list",
  );
});

test("endereços abreviados sugerem conferência no mesmo município", () => {
  const endereco = {
    municipio_ibge: "5101803",
    endereco: "Av. das Palmeiras",
    numero: "12",
  };
  assert.equal(
    P.chaveAproximada(endereco),
    P.chaveAproximada({ ...endereco, endereco: "Avenida Palmeiras" }),
  );
  assert.notEqual(
    P.chaveAproximada(endereco),
    P.chaveAproximada({ ...endereco, municipio_ibge: "5103403" }),
  );
});
