/**
 * Regra única da Administração Local (AL) de uma medição.
 *
 * AL da medição = AL teórica acumulada (proporcional à execução acumulada dos
 * demais serviços) − AL já lançada nas medições anteriores.
 *
 * Função pura e síncrona: é a fonte usada tanto na exibição quanto na
 * gravação (salvar, bloquear, reabrir, importar do RDO e última medição).
 * Nunca depender de um setState/effect para obter o valor que será gravado.
 */

export interface DadosItemMedicao {
  qnt: number;
  percentual: number;
  total: number;
}

export type DadosMedicao = { [itemId: number]: DadosItemMedicao };

/** Item FOLHA da planilha, já com contrato ajustado pelos aditivos vigentes na medição. */
export interface ItemFolhaAL {
  id: number;
  ehAdministracaoLocal: boolean;
  totalContratoAjustado: number;
  /** Quantidade ajustada (planilha + aditivos vigentes); usada só nos itens de AL. */
  quantidadeAjustada: number;
}

export interface ResultadoDistribuicaoAL {
  dados: DadosMedicao;
  porcentagemExecucaoAcumulada: number;
  totalServicosExecutados: number;
  recalculado: boolean;
  mensagemErro: string | null;
}

const round2 = (value: number) => Math.round((Number(value) || 0) * 100) / 100;

export function calcularDistribuicaoAL({
  itensFolha,
  dadosBase,
  dadosAnteriores,
}: {
  itensFolha: ItemFolhaAL[];
  /** Lançamentos da medição em questão (a AL existente aqui é substituída). */
  dadosBase: DadosMedicao;
  /** Lançamentos de cada medição anterior. */
  dadosAnteriores: DadosMedicao[];
}): ResultadoDistribuicaoAL {
  const itensAL = itensFolha.filter(i => i.ehAdministracaoLocal);
  if (itensAL.length === 0) {
    return { dados: dadosBase, porcentagemExecucaoAcumulada: 0, totalServicosExecutados: 0, recalculado: false, mensagemErro: null };
  }

  let totalServicosExecutados = 0;
  dadosAnteriores.forEach(anterior => {
    itensFolha.forEach(item => {
      if (!item.ehAdministracaoLocal) totalServicosExecutados += anterior?.[item.id]?.total ?? 0;
    });
  });
  itensFolha.forEach(item => {
    if (!item.ehAdministracaoLocal) totalServicosExecutados += dadosBase[item.id]?.total || 0;
  });

  const totalDoContrato = itensFolha.reduce((sum, item) => sum + item.totalContratoAjustado, 0);
  const totalAdministracaoLocal = itensAL.reduce((sum, item) => sum + item.totalContratoAjustado, 0);

  if (totalServicosExecutados <= 0) {
    return {
      dados: dadosBase,
      porcentagemExecucaoAcumulada: 0,
      totalServicosExecutados,
      recalculado: false,
      mensagemErro: 'Nenhum serviço foi medido ainda. Insira valores de medição antes de calcular a administração local.',
    };
  }

  const divisor = totalDoContrato - totalAdministracaoLocal;
  if (divisor <= 0) {
    return {
      dados: dadosBase,
      porcentagemExecucaoAcumulada: 0,
      totalServicosExecutados,
      recalculado: false,
      mensagemErro: 'Erro no cálculo: Total do Contrato - Total Administração Local deve ser maior que zero.',
    };
  }

  let porcentagemExecucaoAcumulada = Math.min(totalServicosExecutados / divisor, 1);
  if (porcentagemExecucaoAcumulada >= 0.999) porcentagemExecucaoAcumulada = 1;

  const novosDados: DadosMedicao = { ...dadosBase };
  itensAL.forEach(item => {
    const anteriorTotal = dadosAnteriores.reduce((sum, a) => sum + (a?.[item.id]?.total ?? 0), 0);
    const anteriorQnt = dadosAnteriores.reduce((sum, a) => sum + (a?.[item.id]?.qnt ?? 0), 0);
    novosDados[item.id] = {
      qnt: porcentagemExecucaoAcumulada * item.quantidadeAjustada - anteriorQnt,
      percentual: porcentagemExecucaoAcumulada * 100,
      total: round2(porcentagemExecucaoAcumulada * item.totalContratoAjustado - anteriorTotal),
    };
  });

  return { dados: novosDados, porcentagemExecucaoAcumulada, totalServicosExecutados, recalculado: true, mensagemErro: null };
}
