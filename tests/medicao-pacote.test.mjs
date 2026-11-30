import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import JSZip from 'jszip';
const exports = {};
vm.runInNewContext(ts.transpileModule(readFileSync('src/lib/medicaoPacote.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText,
 { exports, require: () => JSZip, Blob, Error, Set, console: { warn() {} }, AbortSignal, fetch: (...a) => fetch(...a) });
const m = exports;
const word = { filename: 'Relatorio_Medicao_07_Nobres.docx', blob: new Blob(['word original']) };
const jpg = new Blob([new Uint8Array([255,216,255,1,2,3])], { type: 'image/jpeg' });
const png = new Blob([new Uint8Array([137,80,78,71,1,2,3])], { type: 'image/png' });
const foto = (id, url = '/original.jpg', data = '2026-10-01') => ({ id, url, data });
const preparar = fotos => m.prepararPacoteMedicao(7, 'Nobres', fotos, async () => word, async f => f.url.endsWith('.png') ? png : jpg);
test('nomes sanitizados e sequência 07', () => {
 const n = m.nomesPacoteMedicao(7, 'Nóbreş/..:MT');
 assert.equal(n.folderName, '7a_Medicao_Nobres_MT');
 assert.equal(n.filename, 'Relatorio_Medicao_07_Nobres_MT.docx');
});
test('zero fotos: pacote mantém exatamente o Blob Word e pasta Fotos vazia', async () => {
 const p = await preparar([]);
 assert.equal(p.files.length, 1); assert.equal(p.files[0].blob, word.blob);
 const zip = await JSZip.loadAsync(await (await m.gerarZipMedicao(p)).blob.arrayBuffer());
 assert.equal(zip.files['Fotos/'].dir, true);
 assert.equal(await zip.file(word.filename).async('string'), 'word original');
});
test('uma foto: original JPG preservado byte a byte', async () => {
 const p = await preparar([foto('rdo')]);
 assert.equal(p.files[1].filename, 'Fotos/Foto_01_2026-10-01.jpg');
 assert.deepEqual(await p.files[1].blob.arrayBuffer(), await jpg.arrayBuffer());
});
test('várias fotos: mesma ordem selecionada, RDO com data e manual sem data, JPG/PNG', async () => {
 const p = await preparar([foto('rdo-b'), { id: 'manual', url: 'data:image/png;base64,AA==', originalName: 'manual.png' }, foto('rdo-a', '/outra.png', '2026-10-08')]);
 assert.equal(p.files.map(f => f.filename).join('|'), `${word.filename}|Fotos/Foto_01_2026-10-01.jpg|Fotos/Foto_02.png|Fotos/Foto_03_2026-10-08.png`);
});
test('nomes originais duplicados não sobrescrevem fotos', async () => {
 const p = await preparar([foto('a'), foto('b')]);
 assert.notEqual(p.files[1].filename, p.files[2].filename);
 const used = new Set();
 assert.equal(m.nomeUnicoArquivo('Foto.jpg', used), 'Foto.jpg');
 assert.equal(m.nomeUnicoArquivo('Foto.jpg', used), 'Foto_02.jpg');
 assert.equal(m.nomeUnicoArquivo('Foto.jpg', used), 'Foto_03.jpg');
});
test('falha parcial continua e preserva a numeração do relatório', async () => {
 const p = await m.prepararPacoteMedicao(7, 'Nobres', [foto('a'), foto('falhou'), foto('c')], async () => word,
  async f => { if (f.id === 'falhou') throw Error('CORS'); return jpg; });
 assert.equal(p.totalFotos, 3); assert.equal(p.fotosSalvas, 2); assert.equal(p.falhas.join(','), 'falhou');
 assert.equal(p.files[2].filename, 'Fotos/Foto_03_2026-10-01.jpg');
});
test('ZIP mantém originais e não inclui manifesto/URLs nem fotos não selecionadas', async () => {
 const p = await preparar([foto('selecionada', '/original.png')]);
 const zip = await JSZip.loadAsync(await (await m.gerarZipMedicao(p)).blob.arrayBuffer());
 assert.deepEqual(Object.keys(zip.files).sort(), ['Fotos/', 'Fotos/Foto_01_2026-10-01.png', word.filename].sort());
 assert.deepEqual(await zip.file('Fotos/Foto_01_2026-10-01.png').async('uint8array'), new Uint8Array(await png.arrayBuffer()));
});
function diretorio(writes, path = '', fail = false) {
 return { async getDirectoryHandle(name, options) {
  if (!options?.create) throw Object.assign(new Error(), { name: 'NotFoundError' });
  return diretorio(writes, `${path}${name}/`, fail);
 }, async getFileHandle(name) { return { async createWritable() { return {
  async write(blob) { if (fail) throw Error('disco'); writes.push([`${path}${name}`, await blob.text()]); }, async close() {}, async abort() {}
 }; } }; } };
}
test('diretório: grava Word e fotos na subpasta correta', async () => {
 const writes = []; await m.salvarPacoteDiretorio(diretorio(writes), await preparar([foto('a')]));
 assert.equal(writes.length, 2); assert.equal(writes[0][0], `7a_Medicao_Nobres/${word.filename}`);
 assert.equal(writes[1][0], '7a_Medicao_Nobres/Fotos/Foto_01_2026-10-01.jpg');
});
test('picker chamado imediatamente e cancelamento sem erro', async () => {
 let called = false;
 const promise = m.escolherDiretorioPacote(async options => { called = true; assert.equal(options.mode, 'readwrite'); throw Object.assign(new Error(), { name: 'AbortError' }); });
 assert.equal(called, true); assert.equal(await promise, null);
});
test('falha de escrita permite reutilizar o mesmo pacote em ZIP sem gerar Word de novo', async () => {
 let calls = 0;
 const p = await m.prepararPacoteMedicao(7, 'Nobres', [], async () => { calls++; return word; });
 await assert.rejects(m.salvarPacoteDiretorio(diretorio([], '', true), p));
 const zip = await m.gerarZipMedicao(p); assert.ok(zip.blob.size > 0); assert.equal(calls, 1);
});
test('fetch original data URL preserva bytes e MIME', async () => {
 const b = await m.fetchFotoOriginal('data:image/png;base64,iVBORwECAw==');
 assert.equal(b.type, 'image/png'); assert.deepEqual(new Uint8Array(await b.arrayBuffer()), new Uint8Array([137,80,78,71,1,2,3]));
});
test('fetch privado usa resolver de acesso e remove transformação de imagem', async () => {
 let url;
 const b = await m.fetchFotoOriginal('https://storage/storage/v1/render/image/public/service-photos/photo.jpg', async u => { url = u; return 'data:image/jpeg;base64,/9j/AQID'; });
 assert.equal(url, 'https://storage/storage/v1/object/public/service-photos/photo.jpg'); assert.equal(b.size, 6);
});
test('fetch inválido/negado falha sem criar foto vazia', async () => {
 await assert.rejects(m.fetchFotoOriginal('data:text/html,erro'));
 await assert.rejects(m.fetchFotoOriginal('private', async () => null));
});
