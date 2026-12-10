// Assistente do tópico do laudo: card lateral compacto + janela ampla em 3 etapas, reutilizando perguntas, conversa,
// propostas e histórico já existentes. Regras puras em src/lib/avaliacao/laudoAssistente.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cache = new Map();
function load(rel) {
  const file = resolve(ROOT, rel);
  if (cache.has(file)) return cache.get(file);
  const exports = {}; cache.set(file, exports);
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const req = (n) => { if (!n.startsWith('.')) throw new Error('import ' + n); return load(resolve(dirname(file), n).slice(ROOT.length + 1)); };
  new Function('exports', 'require', code)(exports, req);
  return exports;
}
const A = load('src/lib/avaliacao/laudoAssistente.ts');
const tela = readFileSync(resolve(ROOT, 'src/components/avaliacoes/blocks/laudo/LaudoAssistente.tsx'), 'utf8');
const bloco = readFileSync(resolve(ROOT, 'src/components/avaliacoes/blocks/LaudoBlock.tsx'), 'utf8');

const fatos = { 'imovel.tipo_imovel': 'Comercial', 'imovel.area_construida': '127,82', 'imovel.ambientes': '2 Banheiro' };
const perguntas = [
  { id: 'piso', pergunta: 'Qual o tipo de piso predominante?', obrigatoria: false },
  { id: 'padrao_construtivo', pergunta: 'Qual o padrão construtivo (baixo, normal, alto)?', obrigatoria: true, dado: 'imovel.padrao' },
  { id: 'ambientes', pergunta: 'Quais ambientes compõem o imóvel?', obrigatoria: true, dado: 'imovel.ambientes' },
  { id: 'estado', pergunta: 'Qual o estado de conservação aparente?', obrigatoria: true },
];
const secao = { codigo: 'CARACTERIZACAO_IMOVEL', classe: 'ASSISTIDO', status: 'RASCUNHO', conteudo: '', perguntas, respostas: {} };

test('2. título da janela traz o número e o nome do tópico', () => {
  assert.equal(A.tituloModal('5.4.3 Caracterização do Imóvel'), 'Assistente — 5.4.3 Caracterização do Imóvel');
  assert.equal(A.SUBTITULO_MODAL, 'Responda apenas o que estiver faltando. Os dados já existentes no SiDIF serão usados automaticamente.');
  assert.equal(A.DESCRICAO_CARD, 'Complete as informações deste tópico com apoio do assistente.');
});

test('3. dados conhecidos vêm do sistema; o que falta aponta a etapa de origem', () => {
  const c = A.fatosConhecidos('CARACTERIZACAO_IMOVEL', fatos);
  assert.deepEqual({ ...c.find((f) => f.chave === 'imovel.area_construida') }, { chave: 'imovel.area_construida', rotulo: 'Área construída (m²)', valor: '127,82', etapa: 'Imóvel' });
  const padrao = c.find((f) => f.chave === 'imovel.padrao');
  assert.equal(padrao.valor, null); assert.equal(padrao.etapa, 'Imóvel');
  assert.equal(A.fatosConhecidos('DIAGNOSTICO_MERCADO', {})[0].etapa, 'Mercado');
  assert.deepEqual(A.fatosConhecidos('CONCLUSAO', fatos), []);
});

test('4. só aparecem perguntas sem resposta; o que o sistema já sabe não é perguntado; obrigatórias primeiro', () => {
  const o = A.organizarPerguntas(perguntas, { piso: ' ' }, fatos);
  assert.deepEqual(o.pendentes.map((p) => p.id), ['padrao_construtivo', 'estado', 'piso']);
  assert.deepEqual(o.doSistema.map((p) => p.id), ['ambientes']);
  const depois = A.organizarPerguntas(perguntas, { padrao_construtivo: 'Médio', estado: 'Bem conservado' }, fatos);
  assert.deepEqual(depois.pendentes.map((p) => p.id), ['piso']);
  assert.deepEqual(depois.respondidas.map((p) => p.id), ['padrao_construtivo', 'estado']);
});

test('5. respostas: grava sem vazios e detecta alteração para salvar ao fechar', () => {
  assert.deepEqual(A.limparRespostas({ a: '  Sim ', b: '', c: null }), { a: 'Sim' });
  assert.equal(A.respostasAlteradas({ a: 'Sim' }, { a: 'Sim ', b: '' }), false);
  assert.equal(A.respostasAlteradas({ a: 'Sim' }, { a: 'Não' }), true);
  assert.equal(A.respostasAlteradas({ a: 'Sim' }, { a: '' }), true);
});

test('tipos de resposta vêm do cadastro da pergunta; sem tipo é texto livre', () => {
  assert.equal(A.tipoResposta({ id: 'a', pergunta: 'x' }), 'textarea');
  assert.equal(A.tipoResposta({ id: 'a', pergunta: 'x', tipo: 'sim_nao' }), 'sim_nao');
  assert.equal(A.tipoResposta({ id: 'a', pergunta: 'x', tipo: 'texto' }), 'texto');
  assert.equal(A.tipoResposta({ id: 'a', pergunta: 'x', tipo: 'select', opcoes: ['Baixo', 'Normal', 'Alto'] }), 'select');
  assert.equal(A.tipoResposta({ id: 'a', pergunta: 'x', tipo: 'multipla', opcoes: ['Água', 'Esgoto'] }), 'multipla');
  assert.equal(A.tipoResposta({ id: 'a', pergunta: 'x', tipo: 'select' }), 'textarea');
});

test('9 (card). situação do card: pendentes → pronto → sugestão → aplicado → aprovado', () => {
  const s = (sec, ctx = {}) => A.situacaoAssistente(sec, { fatos, ...ctx });
  assert.deepEqual({ ...s(secao) }, { situacao: 'PENDENTE', rotulo: '2 informações pendentes', botao: 'Abrir assistente', pendentes: 2 });
  assert.equal(s({ ...secao, respostas: { estado: 'Bom' } }).rotulo, '1 informação pendente');
  const respondida = { ...secao, respostas: { estado: 'Bom', padrao_construtivo: 'Médio' } };
  assert.deepEqual({ ...s(respondida) }, { situacao: 'PRONTO', rotulo: 'Pronto para gerar', botao: 'Abrir assistente', pendentes: 0 });
  assert.equal(s(respondida, { propostaPendente: true }).situacao, 'SUGESTAO');
  const aplicada = { ...respondida, conteudo: 'Trata-se de imóvel comercial.' };
  assert.equal(s(aplicada, { textoAplicado: true }).rotulo, 'Texto gerado — revisão necessária');
  assert.equal(s(aplicada).rotulo, 'Revisão necessária');
  assert.equal(s({ ...aplicada, stale: true }).rotulo, 'Revisão necessária');
  assert.deepEqual({ ...s({ ...aplicada, status: 'APROVADA' }, { textoAplicado: true }) }, { situacao: 'APROVADO', rotulo: 'Aprovado', botao: 'Reabrir assistente', pendentes: 0 });
  assert.equal(s({ ...aplicada, status: 'APROVADA', stale: true }).situacao, 'DESATUALIZADO');
  assert.equal(s({ classe: 'ESTRUTURADO' }).botao, null);
  assert.equal(s({ classe: 'FIXO', status: 'RASCUNHO', conteudo: 'Texto institucional' }).rotulo, 'Revisão necessária');
});

test('texto aplicado: reconhecido só enquanto o tópico mantém o texto que o assistente propôs', () => {
  const ps = [{ status: 'DESCARTADO', approved_text: null }, { status: 'APROVADO', approved_text: 'Trata-se de imóvel comercial. ' }];
  assert.equal(A.textoAplicadoPeloAssistente('Trata-se de imóvel comercial.', ps), true);
  assert.equal(A.textoAplicadoPeloAssistente('Texto reescrito à mão.', ps), false);
  assert.equal(A.textoAplicadoPeloAssistente('', ps), false);
});

test('9. dados protegidos: marcadores do texto com valor do sistema e conclusão estruturada, sem duplicar', () => {
  const descricoes = [{ codigo: 'VALOR_FINAL', descricao: 'Valor final adotado' }, { codigo: 'GRAU_FUNDAMENTACAO', descricao: 'Grau de fundamentação' }];
  const p = A.protegidosDoTopico({ codigo: 'CONCLUSAO', textos: ['Conclui-se por {{VALOR_FINAL}}, grau {{GRAU_FUNDAMENTACAO}}.', null, '{{VALOR_FINAL}} {{R2}}'], descricoes,
    valores: { VALOR_FINAL: 'R$ 6.629,29', GRAU_FUNDAMENTACAO: 'II', R2: null }, conclusao: [{ rotulo: 'Grau de fundamentação', valor: 'II' }, { rotulo: 'Situação', valor: 'Compatível' }] });
  assert.deepEqual(p.map((x) => ({ ...x })), [{ rotulo: 'Grau de fundamentação', valor: 'II' }, { rotulo: 'Situação', valor: 'Compatível' },
    { rotulo: 'Valor final adotado', valor: 'R$ 6.629,29' }, { rotulo: 'R2', valor: null }]);
  assert.deepEqual(A.protegidosDoTopico({ codigo: 'MELHORAMENTOS', textos: ['Via asfaltada.'], descricoes, valores: {}, conclusao: [{ rotulo: 'Situação', valor: 'x' }] }), []);
});

test('8. tentativa de mudar dado controlado pela conversa é barrada com a mensagem padrão', () => {
  assert.equal(A.MSG_DADO_PROTEGIDO, 'Este dado é controlado pelo sistema. Altere-o na etapa de origem da avaliação.');
  for (const m of ['Use R$ 7.000,00 como valor de mercado.', 'Altere o valor final para sete mil.', 'O grau de fundamentação é III.', 'Considere R² = 0,95.', 'Pode arredondar o intervalo de confiança?', 'Troque o coeficiente da área.'])
    assert.equal(A.tentaAlterarProtegido(m), true, m);
  for (const m of ['Piso cerâmico em todos os ambientes, forro de PVC.', 'A via é asfaltada e há iluminação pública.', 'Mude o tom para mais formal.', '', null])
    assert.equal(A.tentaAlterarProtegido(m), false, String(m));
  assert.ok(tela.includes('tentaAlterarProtegido(mensagem)') && tela.includes('MSG_DADO_PROTEGIDO'));
});

test('fontes do assistente: cadastro, pesquisa, modelo, texto-base e respostas, conforme o que existe', () => {
  assert.deepEqual(A.fontesDoAssistente({ codigo: 'CARACTERIZACAO_IMOVEL', fatos, temRespostas: true, temProtegidos: false, temTextoBase: true }),
    ['Cadastro do imóvel', 'Texto-base institucional da DIF', 'Respostas do avaliador']);
  assert.deepEqual(A.fontesDoAssistente({ codigo: 'SELECAO_DADOS', fatos: { 'pesquisa.total_coletado': '14' }, temRespostas: false, temProtegidos: true, temTextoBase: false }),
    ['Pesquisa de mercado', 'Modelo estatístico e resultado confirmado']);
});

test('1/7/8/11. tela: card compacto abre a janela; aplicar reutiliza o fluxo existente e não aprova o tópico', () => {
  assert.ok(tela.includes('<Dialog open={aberto}') && tela.includes('max-w-4xl'), 'janela ampla');
  assert.ok(tela.includes('{sit.botao}') && tela.includes('{DESCRICAO_CARD}'), 'card compacto');
  for (const t of ['Informações já disponíveis', 'Precisamos complementar', 'Texto sugerido', 'Gerar texto', 'Gerar novamente', 'Aplicar ao tópico', 'Cancelar', 'Melhorar redação', 'Ver versões anteriores', 'Dados utilizados pelo assistente'])
    assert.ok(tela.includes(t), t);
  assert.ok(!tela.includes('aval_laudo_section_approve'), 'a janela nunca aprova o tópico');
  assert.deepEqual([...new Set([...tela.matchAll(/action: '([a-z_]+)'/g)].map((m) => m[1]))], ['ai_secao'], 'mesma função de IA já existente');
  for (const t of ["rpc('aval_ai_decide'", "from('laudo_secoes').update({ conteudo: texto })", "from('laudo_secoes').update({ respostas:", "from('laudo_secao_mensagens')", "from('avaliacao_ai_conteudos')"])
    assert.ok(tela.includes(t), t);
  assert.ok(bloco.includes('Versões anteriores') && bloco.includes('Fontes do texto') && bloco.includes('ID_VERSOES_ANTERIORES'), 'lateral mantém versões e fontes');
  assert.ok(bloco.includes("rpc('aval_laudo_section_approve'"), 'aprovação continua na tela principal');
});
