/**
 * Regra única de TETO por item da medição (quantidade e valor).
 *
 * - saldo de quantidade = quantidade contratual ajustada (original + aditivos
 *   vigentes) − acumulado das medições anteriores;
 * - lançamento positivo acima do saldo é bloqueado (tolerância só de ponto
 *   flutuante, nunca percentual);
 * - o valor da parcela que FECHA o item é o saldo financeiro
 *   (total ajustado − acumulado anterior), e não unitário × quantidade
 *   arredondado de novo — assim o acumulado fecha exatamente no contrato;
 * - estornos (quantidade negativa) são permitidos e reabrem o saldo.
 *
 * Espelhada no banco pela trigger `medicao_items_validar_teto`.
 */

/** Tolerância técnica de quantidade (ponto flutuante). */
export const TOLERANCIA_QTD = 1e-6;
/** Meio centavo: abaixo disso não existe diferença financeira. */
export const TOLERANCIA_VALOR = 0.005;

export interface BaseSaldoItem {
  /** Quantidade contratual ajustada (original + aditivos vigentes na medição). */
  qtdAjustada: number;
  /** Valor total contratual ajustado do item. */
  totalAjustado: number;
  /** Quantidade acumulada nas medições anteriores (soma algébrica). */
  qtdAcumAnterior: number;
  /** Valor acumulado nas medições anteriores (soma algébrica, 2 casas por medição). */
  totalAcumAnterior: number;
}

export interface LancamentoCalculado {
  qnt: number;
  percentual: number;
  total: number;
  /** A parcela leva a quantidade acumulada ao teto do item. */
  fechaItem: boolean;
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Arredonda em 2 casas com aritmética em centavos (mesma regra de `precisao.ts`). */
export function arredondarCentavos(valor: number): number {
  const c = num(valor) * 100;
  return (c >= 0 ? Math.round(c + 1e-9) : -Math.round(-c + 1e-9)) / 100;
}

/** Saldo de quantidade disponível para a medição (pode ser negativo após supressão). */
export function saldoQuantidade(base: BaseSaldoItem): number {
  return num(base.qtdAjustada) - num(base.qtdAcumAnterior);
}

/** Saldo financeiro do item: total ajustado − acumulado anterior. */
export function saldoValor(base: BaseSaldoItem): number {
  return arredondarCentavos(num(base.totalAjustado) - arredondarCentavos(base.totalAcumAnterior));
}

/** Quantidade proposta ultrapassa o saldo disponível? Negativos (estornos) nunca excedem. */
export function excedeSaldo(qtd: number, base: BaseSaldoItem): boolean {
  const q = num(qtd);
  if (q <= 0) return false;
  return q > saldoQuantidade(base) + TOLERANCIA_QTD;
}

/** Formata o saldo sem esconder casas que fazem diferença (2 a 6 casas). */
export function formatarSaldo(valor: number): string {
  const v = Math.max(0, num(valor));
  const arred = Math.round(v * 1e6) / 1e6;
  return arred.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
}

export function mensagemExcessoSaldo(base: BaseSaldoItem, unidade?: string | null): string {
  const und = (unidade || '').trim();
  return `Quantidade informada excede o saldo disponível do item. Saldo: ${formatarSaldo(saldoQuantidade(base))}${und ? ` ${und}` : ''}.`;
}

/**
 * Calcula percentual e valor de um lançamento a partir da quantidade.
 * Não valida o saldo (use `excedeSaldo` antes); estornos passam direto.
 */
export function calcularLancamentoMedicao(qtd: number, base: BaseSaldoItem): LancamentoCalculado {
  const q = num(qtd);
  const qtdAjustada = num(base.qtdAjustada);
  const totalAjustado = num(base.totalAjustado);
  if (q === 0 || qtdAjustada <= 0) {
    return { qnt: q, percentual: 0, total: 0, fechaItem: false };
  }
  const percentual = (q / qtdAjustada) * 100;
  const proporcional = arredondarCentavos((q / qtdAjustada) * totalAjustado);
  if (q < 0) {
    // Estorno: devolve o proporcional, com sinal.
    return { qnt: q, percentual, total: proporcional, fechaItem: false };
  }
  const restante = Math.max(0, saldoValor(base));
  const fechaItem = num(base.qtdAcumAnterior) + q >= qtdAjustada - TOLERANCIA_QTD;
  // Última parcela: valor restante do item. Parcela intermediária: proporcional,
  // nunca acima do que ainda resta do contrato do item.
  const total = fechaItem ? restante : Math.min(proporcional, restante);
  return { qnt: q, percentual, total, fechaItem };
}

/** Percentual acumulado para EXIBIÇÃO (o excesso real é barrado na gravação). */
export function percentualAcumuladoExibicao(pct: number): number {
  const p = num(pct);
  return p > 100 ? 100 : p;
}

/** O acumulado do item está de fato acima do teto (dado histórico a revisar)? */
export function acumuladoExcedeTeto(
  qtdAcumulada: number,
  totalAcumulado: number,
  base: Pick<BaseSaldoItem, 'qtdAjustada' | 'totalAjustado'>,
): boolean {
  return (
    num(qtdAcumulada) > num(base.qtdAjustada) + TOLERANCIA_QTD ||
    arredondarCentavos(totalAcumulado) > arredondarCentavos(base.totalAjustado) + TOLERANCIA_VALOR
  );
}

export interface ItemExcessoRDO {
  item: string;
  descricao: string;
  unidade: string;
  qtdRDO: number;
  saldo: number;
  qtdImportada: number;
}

/**
 * Importação do RDO: nunca lança acima do saldo. O que couber é importado e o
 * excedente é devolvido para ser listado ao usuário (nada é cortado em silêncio).
 */
export function limitarImportacaoRDO(qtdRDO: number, base: BaseSaldoItem): { qtd: number; excedente: number } {
  const q = Math.max(0, num(qtdRDO));
  const saldo = Math.max(0, saldoQuantidade(base));
  if (q > saldo + TOLERANCIA_QTD) return { qtd: saldo, excedente: q - saldo };
  return { qtd: Math.min(q, saldo), excedente: 0 };
}
