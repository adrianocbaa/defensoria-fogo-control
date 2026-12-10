/**
 * Regra única de persistência dos lançamentos de uma medição.
 *
 * Lançamentos negativos (estornos/glosas de pagamento indevido em medição
 * anterior) são intencionais e devem ser gravados com seu sinal, para que a
 * soma da medição seja algébrica. Nunca filtrar por `> 0`, nunca usar abs()
 * nem condicionar o total a `totalContrato > 0` (itens suprimidos por aditivo
 * ficam com contrato ajustado zero e o estorno precisa continuar valendo).
 */

export interface LancamentoMedicao {
  qnt?: number | null;
  percentual?: number | null;
  total?: number | null;
}

export interface ItemMedicaoPersistido {
  qtd: number;
  pct: number;
  total: number;
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Converte o lançamento da tela no registro gravado em `medicao_items`.
 * - `total` informado (inclusive negativo ou zero) é preservado como está;
 * - sem total informado, deriva de qtd × contrato ajustado;
 * - `pct` é recalculado sobre o contrato ajustado quando ele é positivo;
 *   para item suprimido (contrato ajustado ≤ 0) mantém o percentual da tela.
 */
export function montarItemPersistido(
  dados: LancamentoMedicao | null | undefined,
  totalContratoAjustado: number,
  quantidadeItem: number,
): ItemMedicaoPersistido {
  const qtd = num(dados?.qnt);
  const tc = num(totalContratoAjustado);
  const totalInformado = dados?.total;
  let total: number;
  if (totalInformado !== undefined && totalInformado !== null && Number.isFinite(Number(totalInformado))) {
    total = Number(totalInformado);
  } else if (qtd !== 0 && tc !== 0) {
    total = (qtd / (num(quantidadeItem) || 1)) * tc;
  } else {
    total = 0;
  }
  const pct = tc > 0 ? (total / tc) * 100 : num(dados?.percentual);
  return { qtd, pct, total };
}

/** Registro sem nenhum efeito (qtd, pct e total zerados). */
export function itemPersistidoVazio(it: ItemMedicaoPersistido): boolean {
  return it.qtd === 0 && it.pct === 0 && it.total === 0;
}

/** Há algum lançamento (positivo OU negativo) na medição? */
export function medicaoTemLancamentos(
  dados: Record<string | number, LancamentoMedicao | undefined> | null | undefined,
): boolean {
  return Object.values(dados || {}).some(
    d => !!d && (num(d.qnt) !== 0 || num(d.percentual) !== 0 || num(d.total) !== 0),
  );
}

/** Lançamento é um estorno/glosa (quantidade ou valor negativo)? */
export function lancamentoEhEstorno(d: LancamentoMedicao | null | undefined): boolean {
  return !!d && (num(d.qnt) < 0 || num(d.total) < 0);
}

// ---------------------------------------------------------------------------
// Fluxo único de gravação da medição
// ---------------------------------------------------------------------------

export interface ItemMedicaoPayload extends ItemMedicaoPersistido {
  item_code: string;
}

export interface ItemParaPayload {
  id: number;
  /** Código hierárquico do item (ex.: "1.1"). */
  itemCode: string;
  totalContratoAjustado: number;
  quantidade: number;
  /** Item folha de Administração Local: sempre gravado, mesmo zerado. */
  alFolha: boolean;
}

/**
 * Monta o que será gravado em `medicao_items` a partir dos dados FINAIS
 * (Administração Local já recalculada). Itens de AL entram sempre, inclusive
 * com zero, para que um valor antigo nunca sobreviva no banco.
 */
export function montarPayloadMedicao(
  dadosFinais: Record<number, LancamentoMedicao | undefined> | null | undefined,
  itens: ItemParaPayload[],
): ItemMedicaoPayload[] {
  const payload = new Map<string, ItemMedicaoPayload>();
  for (const it of itens) {
    const code = (it.itemCode || '').trim();
    if (!code) continue;
    const dados = dadosFinais?.[it.id];
    if (!dados && !it.alFolha) continue;
    payload.set(code, { item_code: code, ...montarItemPersistido(dados, it.totalContratoAjustado, it.quantidade) });
  }
  return Array.from(payload.values());
}

export interface PersistenciaMedicaoIO {
  listarCodigos(): Promise<string[]>;
  excluir(codes: string[]): Promise<void>;
  gravar(payload: ItemMedicaoPayload[]): Promise<void>;
  lerGravados(): Promise<{ item_code: string; qtd: number | string | null; total: number | string | null }[]>;
  bloquear(): Promise<void>;
}

/**
 * Ordem obrigatória: remove o que saiu da tela → grava → confere a gravação →
 * só então bloqueia (o banco congela exatamente o que acabou de ser gravado).
 * Qualquer falha interrompe antes do bloqueio.
 */
export async function executarPersistenciaMedicao({
  payload,
  bloquear,
  io,
}: {
  payload: ItemMedicaoPayload[];
  bloquear: boolean;
  io: PersistenciaMedicaoIO;
}): Promise<void> {
  const codigos = new Set(payload.map(p => p.item_code.trim()));
  const existentes = (await io.listarCodigos()).map(c => (c || '').trim()).filter(Boolean);
  const excluir = Array.from(new Set(existentes)).filter(c => !codigos.has(c));
  if (excluir.length > 0) await io.excluir(excluir);

  if (payload.length > 0) await io.gravar(payload);

  const gravados = new Map<string, { qtd: number; total: number }>();
  for (const g of await io.lerGravados()) {
    gravados.set((g.item_code || '').trim(), { qtd: num(g.qtd), total: num(g.total) });
  }
  for (const p of payload) {
    const g = gravados.get(p.item_code.trim());
    if (!g || Math.abs(g.total - p.total) > 0.005 || Math.abs(g.qtd - p.qtd) > 1e-6) {
      throw new Error(`Gravação da medição não confirmada (item ${p.item_code}).`);
    }
  }

  if (bloquear) await io.bloquear();
}
