/**
 * Regra de elegibilidade para execução física no RDO — espelho de
 * public.orcamento_item_sob_administracao / orcamento_item_rdo_elegivel.
 * Item sob ADMINISTRAÇÃO (ele mesmo ou um ancestral com descrição exatamente
 * "administração", sem acento/caixa) não recebe execução e não compõe o avanço físico.
 */
export const normalizarDescricao = (s: string | null | undefined): string =>
  (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

export const isDescricaoAdministracao = (descricao: string | null | undefined): boolean =>
  normalizarDescricao(descricao) === 'administracao';

export function codigosAncestrais(item: string): string[] {
  const parts = item.split('.');
  return parts.map((_, i) => parts.slice(0, i + 1).join('.'));
}

export function isSobAdministracao(
  item: string,
  itens: ReadonlyArray<{ item: string; descricao: string | null }>,
): boolean {
  const codes = new Set(codigosAncestrais(item));
  return itens.some(o => codes.has(o.item) && isDescricaoAdministracao(o.descricao));
}

export function isElegivelRdo(
  item: { item: string; eh_administracao_local?: boolean | null },
  itens: ReadonlyArray<{ item: string; descricao: string | null }>,
): boolean {
  return !item.eh_administracao_local && !isSobAdministracao(item.item, itens);
}

/** Formata avanço físico com 2 casas, truncando: 99,996% nunca vira 100,00%. */
export function formatarAvancoFisico(valor: number | null | undefined): string {
  const v = Math.max(0, Math.min(100, Number(valor) || 0));
  const truncado = Math.floor(v * 100 + 1e-6) / 100;
  return truncado.toFixed(2).replace('.', ',');
}
