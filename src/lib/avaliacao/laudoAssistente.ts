// Regras puras do assistente do tópico (card lateral + janela): situação do tópico, perguntas a mostrar,
// dados já conhecidos, dados protegidos e origem das informações. Não chama servidor nem decide conteúdo técnico.
import { FATOS_POR_TOPICO, FATO_LABEL, perguntasPendentes, type Pergunta } from '../../../supabase/functions/_shared/avaliacao/laudoSecoes.ts';

export const MSG_DADO_PROTEGIDO = 'Este dado é controlado pelo sistema. Altere-o na etapa de origem da avaliação.';
export const DESCRICAO_CARD = 'Complete as informações deste tópico com apoio do assistente.';
export const SUBTITULO_MODAL = 'Responda apenas o que estiver faltando. Os dados já existentes no SiDIF serão usados automaticamente.';

export type TipoResposta = 'texto' | 'textarea' | 'select' | 'sim_nao' | 'multipla';
export interface PerguntaAssistente extends Pergunta { tipo?: string | null; opcoes?: string[] | null }

const vazio = (v: unknown) => v === null || v === undefined || String(v).trim() === '';

/** Tipo do campo de resposta. Vem do cadastro da pergunta; sem tipo (ou sem opções), é texto livre. */
export function tipoResposta(p: PerguntaAssistente): TipoResposta {
  const t = String(p.tipo ?? '').toLowerCase();
  const temOpcoes = Array.isArray(p.opcoes) && p.opcoes.length > 0;
  if (t === 'sim_nao') return 'sim_nao';
  if (t === 'texto') return 'texto';
  if (t === 'select' && temOpcoes) return 'select';
  if (t === 'multipla' && temOpcoes) return 'multipla';
  return 'textarea';
}

export const tituloModal = (rotulo: string) => `Assistente — ${rotulo}`;

/** Respostas prontas para gravar: sem espaços nas pontas e sem chaves vazias. */
export function limparRespostas(r: Record<string, unknown> | null | undefined): Record<string, string> {
  return Object.fromEntries(Object.entries(r ?? {}).map(([k, v]) => [k, String(v ?? '').trim()] as [string, string]).filter(([, v]) => v));
}

export function respostasAlteradas(salvas: Record<string, unknown> | null | undefined, atuais: Record<string, unknown> | null | undefined): boolean {
  const a = limparRespostas(salvas); const b = limparRespostas(atuais);
  const chaves = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...chaves].some((k) => a[k] !== b[k]);
}

/** Separa as perguntas do tópico: a complementar (sem resposta e sem dado no sistema), já respondidas e já atendidas pelo sistema. */
export function organizarPerguntas(perguntas: PerguntaAssistente[] | null | undefined, salvas: Record<string, unknown> | null | undefined, fatos: Record<string, unknown>) {
  const pendentes: PerguntaAssistente[] = []; const respondidas: PerguntaAssistente[] = []; const doSistema: PerguntaAssistente[] = [];
  for (const p of perguntas ?? []) {
    if (!vazio(salvas?.[p.id])) respondidas.push(p);
    else if (p.dado && !vazio(fatos[p.dado])) doSistema.push(p);
    else pendentes.push(p);
  }
  pendentes.sort((a, b) => Number(!!b.obrigatoria) - Number(!!a.obrigatoria));
  return { pendentes, respondidas, doSistema };
}

export type SituacaoAssistente = 'AUTOMATICO' | 'APROVADO' | 'PENDENTE' | 'SUGESTAO' | 'DESATUALIZADO' | 'APLICADO' | 'REVISAO' | 'PRONTO';
export interface SecaoAssistente {
  classe?: string | null; status?: string | null; stale?: boolean | null; conteudo?: string | null;
  perguntas?: PerguntaAssistente[] | null; respostas?: Record<string, unknown> | null;
}
export interface ContextoSituacao { fatos: Record<string, unknown>; propostaPendente?: boolean; textoAplicado?: boolean }

/** Situação mostrada no card lateral e rótulo do botão. */
export function situacaoAssistente(s: SecaoAssistente, ctx: ContextoSituacao): { situacao: SituacaoAssistente; rotulo: string; botao: string | null; pendentes: number } {
  if (s.classe === 'ESTRUTURADO') return { situacao: 'AUTOMATICO', rotulo: 'Montado pelo sistema', botao: null, pendentes: 0 };
  const pendentes = s.classe === 'ASSISTIDO' ? perguntasPendentes(s.perguntas, s.respostas, ctx.fatos).length : 0;
  const r = (situacao: SituacaoAssistente, rotulo: string, botao = 'Abrir assistente') => ({ situacao, rotulo, botao, pendentes });
  if (s.status === 'APROVADA' && !s.stale) return r('APROVADO', 'Aprovado', 'Reabrir assistente');
  if (pendentes > 0) return r('PENDENTE', pendentes === 1 ? '1 informação pendente' : `${pendentes} informações pendentes`);
  if (ctx.propostaPendente) return r('SUGESTAO', 'Texto sugerido aguardando aplicação');
  if (s.stale) return r('DESATUALIZADO', 'Revisão necessária');
  const temTexto = !vazio(s.conteudo);
  if (temTexto && ctx.textoAplicado) return r('APLICADO', 'Texto gerado — revisão necessária');
  if (temTexto || s.classe !== 'ASSISTIDO') return r('REVISAO', 'Revisão necessária');
  return r('PRONTO', 'Pronto para gerar');
}

/** O texto atual do tópico é o que o assistente propôs e o usuário aplicou? */
export function textoAplicadoPeloAssistente(conteudo: string | null | undefined, propostas: { status?: string | null; approved_text?: string | null }[]): boolean {
  const atual = String(conteudo ?? '').trim();
  return !!atual && propostas.some((c) => c.status === 'APROVADO' && String(c.approved_text ?? '').trim() === atual);
}

// ---------------------------------------------------------------- dados conhecidos e origem
const ORIGEM: Record<string, { fonte: string; etapa: string }> = {
  imovel: { fonte: 'Cadastro do imóvel', etapa: 'Imóvel' },
  pesquisa: { fonte: 'Pesquisa de mercado', etapa: 'Mercado' },
  avaliacao: { fonte: 'Dados da avaliação', etapa: 'Resumo' },
  capa: { fonte: 'Página inicial do laudo', etapa: 'Laudo › Página inicial e assinatura' },
  midias: { fonte: 'Fotos e figuras do laudo', etapa: 'Laudo › Fotos e figuras' },
  documentos: { fonte: 'Documentos registrados', etapa: 'Documentos' },
};
const origemDe = (chave: string) => ORIGEM[chave.split('.')[0]] ?? { fonte: 'Dados do sistema', etapa: 'etapa de origem' };

export interface FatoConhecido { chave: string; rotulo: string; valor: string | null; etapa: string }

/** Dados do sistema usados pelo tópico (somente leitura), com a etapa onde são corrigidos. */
export function fatosConhecidos(codigo: string, fatos: Record<string, unknown>): FatoConhecido[] {
  return (FATOS_POR_TOPICO[codigo] ?? []).map((chave) => ({
    chave, rotulo: FATO_LABEL[chave] ?? chave, valor: vazio(fatos[chave]) ? null : String(fatos[chave]), etapa: origemDe(chave).etapa,
  }));
}

export interface DadoProtegido { rotulo: string; valor: string | null }

/** Dados protegidos do tópico: marcadores presentes no texto e, na compatibilidade/conclusão, a conclusão estruturada. */
export function protegidosDoTopico(i: {
  codigo: string; textos: (string | null | undefined)[]; descricoes: { codigo: string; descricao: string }[];
  valores: Record<string, string | null | undefined>; conclusao?: { rotulo: string; valor: string }[];
}): DadoProtegido[] {
  const out: DadoProtegido[] = []; const vistos = new Set<string>();
  const add = (rotulo: string, valor: string | null) => { if (!vistos.has(rotulo)) { vistos.add(rotulo); out.push({ rotulo, valor }); } };
  if (['COMPATIBILIDADE', 'CONCLUSAO'].includes(i.codigo)) for (const l of i.conclusao ?? []) add(l.rotulo, l.valor);
  const desc = new Map(i.descricoes.map((d) => [d.codigo, d.descricao]));
  for (const t of i.textos) {
    for (const m of String(t ?? '').matchAll(/\{\{([A-Z0-9_]+)\}\}/g)) {
      const v = i.valores[m[1]];
      add(desc.get(m[1]) ?? m[1], vazio(v) ? null : String(v));
    }
  }
  return out;
}

/** De onde vêm as informações que o assistente usa neste tópico. */
export function fontesDoAssistente(i: { codigo: string; fatos: Record<string, unknown>; temRespostas: boolean; temProtegidos: boolean; temTextoBase: boolean }): string[] {
  const out: string[] = [];
  for (const k of FATOS_POR_TOPICO[i.codigo] ?? []) {
    if (vazio(i.fatos[k])) continue;
    const f = origemDe(k).fonte;
    if (!out.includes(f)) out.push(f);
  }
  if (i.temProtegidos) out.push('Modelo estatístico e resultado confirmado');
  if (i.temTextoBase) out.push('Texto-base institucional da DIF');
  if (i.temRespostas) out.push('Respostas do avaliador');
  return out;
}

const VERBO_ALTERAR = /\b(alter|mud|troc|troq|corrij|corrig|ajust|substitu|aument|diminu|reduz|arredond|atualiz)\w*/i;
const DADO_CONTROLADO = /\b(valor|valores|grau|graus|coeficientes?|intervalo|arb[ií]trio|fundamenta[cç][aã]o|precis[aã]o)\b|\br\s*[²2]/i;

/** A mensagem tenta informar ou mudar um dado controlado pelo sistema (valores, graus, estatísticas)? */
export function tentaAlterarProtegido(mensagem: string | null | undefined): boolean {
  const t = String(mensagem ?? '');
  if (!t.trim()) return false;
  if (/R\$\s*\d/.test(t)) return true;
  if (/\bgraus?\b[^.;\n]{0,40}\b(iii|ii|i)\b/i.test(t)) return true;
  if (/\br\s*[²2]\s*(=|:|de|para|em)?\s*\d/i.test(t)) return true;
  return t.split(/[.;\n]/).some((frase) => VERBO_ALTERAR.test(frase) && DADO_CONTROLADO.test(frase));
}
