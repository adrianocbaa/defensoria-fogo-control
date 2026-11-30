import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { calcularFinanceiroMedicao } from '@/lib/medicaoCalculo';
import { resolveItensEfetivos, MEDICAO_SNAPSHOT_COLUMNS } from '@/lib/medicaoSnapshot';
import { fetchAllPaged } from '@/lib/supabasePaged';

interface ValorPagoItem {
  obraId: string;
  valorTotalOriginal: number;
  totalAditivo: number;
  valorAcumulado: number;
  totalContrato: number;
  percentual: number;
  temPlanilha: boolean;
  temMedicoes: boolean;
}

/**
 * Busca diretamente do banco todos os dados necessários para calcular o financeiro
 * de cada obra usando exatamente o mesmo `calcularFinanceiroMedicao` da tela de medições,
 * garantindo que o percentual exibido no mapa seja idêntico ao da tela.
 */
export function useObrasValorPagoMap(obraIds: string[]) {
  return useQuery({
    queryKey: ['obras-valor-pago-map', obraIds.slice().sort().join(',')],
    queryFn: async (): Promise<Record<string, ValorPagoItem>> => {
      if (!obraIds.length) return {};

      // Buscar todos os dados necessários em paralelo (paginado para evitar
      // truncamento silencioso no limite de linhas por requisição)
      const [sessions, orcItems, obrasResult, aditivoSessions] = await Promise.all([
        fetchAllPaged((from, to) =>
          supabase
            .from('medicao_sessions')
            .select('id, obra_id, sequencia, status')
            .in('obra_id', obraIds)
            .order('id', { ascending: true })
            .range(from, to)),
        fetchAllPaged((from, to) =>
          supabase
            .from('orcamento_items')
            .select('obra_id, item, total_contrato, origem, eh_administracao_local')
            .in('obra_id', obraIds)
            .order('id', { ascending: true })
            .range(from, to)),
        supabase
          .from('obras')
          .select('id, valor_total, valor_aditivado')
          .in('id', obraIds),
        fetchAllPaged((from, to) =>
          supabase
            .from('aditivo_sessions')
            .select('id, obra_id')
            .in('obra_id', obraIds)
            .eq('status', 'bloqueada')
            .order('id', { ascending: true })
            .range(from, to)),
      ]);

      const obrasData = obrasResult.data || [];

      const sessionIds = sessions.map(s => s.id);
      const aditivoSessionIds = aditivoSessions.map(s => s.id);

      // Buscar itens de medição e de aditivos em paralelo
      const [medicaoRows, allAditivoItems] = await Promise.all([
        sessionIds.length > 0
          ? fetchAllPaged((from, to) =>
              supabase
                .from('medicao_items')
                .select(`medicao_id, item_code, pct, total, ${MEDICAO_SNAPSHOT_COLUMNS}`)
                .in('medicao_id', sessionIds)
                .order('id', { ascending: true })
                .range(from, to))
          : Promise.resolve([] as any[]),
        aditivoSessionIds.length > 0
          ? fetchAllPaged((from, to) =>
              supabase
                .from('aditivo_items')
                .select('aditivo_id, total')
                .in('aditivo_id', aditivoSessionIds)
                .order('id', { ascending: true })
                .range(from, to))
          : Promise.resolve([] as { aditivo_id: string; total: number }[]),
      ]);

      const allMedicaoItems = resolveItensEfetivos(medicaoRows);

      // Calcular resultado por obra usando exatamente calcularFinanceiroMedicao
      const result: Record<string, ValorPagoItem> = {};

      obraIds.forEach(obraId => {
        const obraSessions = sessions.filter(s => s.obra_id === obraId);
        const obraOrcItems = orcItems.filter(oi => oi.obra_id === obraId);
        const obraAditivoSessionIds = new Set(
          aditivoSessions.filter(s => s.obra_id === obraId).map(s => s.id)
        );
        const obraAditivoItems = allAditivoItems.filter(i => obraAditivoSessionIds.has(i.aditivo_id));
        const obraSessionIds = new Set(obraSessions.map(s => s.id));
        const obraMedicaoItems = allMedicaoItems.filter(i => obraSessionIds.has(i.medicao_id));
        const obra = obrasData.find(o => o.id === obraId);

        const calc = calcularFinanceiroMedicao(
          obraOrcItems,
          obraAditivoItems,
          obraSessions,
          obraMedicaoItems,
          Number(obra?.valor_total || 0),
          Number(obra?.valor_aditivado || 0),
        );

        result[obraId] = {
          obraId,
          valorTotalOriginal: calc.totalContratoOrcamento,
          totalAditivo: calc.totalAditivo,
          valorAcumulado: calc.valorAcumulado,
          totalContrato: calc.totalContrato,
          percentual: calc.percentualExecutado,
          temPlanilha: calc.temPlanilha,
          temMedicoes: calc.marcos.length > 0,
        };
      });

      return result;
    },
    enabled: obraIds.length > 0,
    staleTime: 1000 * 60 * 5,
  });
}
