import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { FileText, Download, Loader2, Upload, Image, X, GripVertical, Camera, FileIcon, ZoomIn, CheckCircle2, AlertTriangle } from 'lucide-react';
import { exportarWord, buildRelatorioWordBlob, type ExportWordParams } from './RelatorioWordExport';
import { saveAs } from 'file-saver';
import { resolveStorageUrl } from '@/lib/privateStorage';
import { escolherDiretorioPacote, fetchFotoOriginal, gerarZipMedicao, prepararPacoteMedicao, salvarPacoteDiretorio, type ArquivoPacote, type DirectoryPicker, type PacoteMedicao } from '@/lib/medicaoPacote';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { generatePdfFromElement } from '@/lib/pdfExport';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { resolveItensEfetivos, MEDICAO_SNAPSHOT_COLUMNS } from '@/lib/medicaoSnapshot';
import { useCronogramaFinanceiro } from '@/hooks/useCronogramaFinanceiro';
import { useProfile } from '@/hooks/useProfile';
import { Chart, registerables } from 'chart.js';
import ChartDataLabels from 'chartjs-plugin-datalabels';

// Register Chart.js components
Chart.register(...registerables, ChartDataLabels);

interface Obra {
  id: string;
  nome: string;
  municipio: string;
  valor_total: number;
  valor_aditivado?: number;
  n_contrato?: string;
  empresa_responsavel?: string;
  data_inicio?: string;
  tempo_obra?: number;
  aditivo_prazo?: number;
}

interface Item {
  id: number;
  item: string;
  codigo: string;
  descricao: string;
  und: string;
  quantidade: number;
  valorUnitario: number;
  valorTotal: number;
  totalContrato: number;
  nivel: number;
  ehAdministracaoLocal: boolean;
  origem?: string;
}

interface Aditivo {
  id: number;
  nome: string;
  dados: { [itemId: number]: { qnt: number; percentual: number; total: number } };
  sessionId?: string;
  sequencia?: number;
  bloqueada?: boolean;
}

interface Medicao {
  id: number;
  sessionId?: string;
  nome: string;
  dados: { [itemId: number]: { qnt: number; percentual: number; total: number } };
  bloqueada?: boolean;
}

interface GrupoMedicao {
  item: string;
  descricao: string;
  executado: number;
  executadoAcum: number;
}

interface FotoRelatorio {
  id: string;
  url: string;
  originalName?: string;
  legenda: string;
  data?: string;
  fromRdo: boolean;
}

interface RdoMedia {
  id: string;
  file_url: string;
  descricao: string | null;
  data: string;
  report_id: string;
}

interface RelatorioMedicaoModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  obra: Obra;
  medicaoAtual: number;
  items: Item[];
  medicoes: Medicao[];
  aditivos: Aditivo[];
  calcularValorAcumuladoItem: (itemId: number) => number;
  calcularTotalContratoComAditivos: (item: Item, medicaoId: number) => number;
  dadosHierarquicos: { [medicaoId: number]: { [itemId: number]: { qnt: number; percentual: number; total: number } } };
  valoresTela?: {
    contrato: number;
    executado: number;
    acumulado: number;
  };
}

export function RelatorioMedicaoModal({
  open,
  onOpenChange,
  obra,
  medicaoAtual,
  items,
  medicoes,
  aditivos,
  calcularValorAcumuladoItem,
  calcularTotalContratoComAditivos,
  dadosHierarquicos,
  valoresTela = { contrato: 0, executado: 0, acumulado: 0 }
}: RelatorioMedicaoModalProps) {
  const [servicosExecutados, setServicosExecutados] = useState('');
  const [periodoInicio, setPeriodoInicio] = useState('');
  const [periodoFim, setPeriodoFim] = useState('');
  const [dataRelatorio, setDataRelatorio] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [fiscalNome, setFiscalNome] = useState('');
  const [fiscalCargo, setFiscalCargo] = useState('');
  const [gerando, setGerando] = useState(false);
  const [etapaPacote, setEtapaPacote] = useState('');
  const [escolhaPacote, setEscolhaPacote] = useState(false);
  const [zipPronto, setZipPronto] = useState<{ arquivo: ArquivoPacote; pacote: PacoteMedicao } | null>(null);
  const directoryPicker = (window as Window & { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker;
  
  // Estado para fotos
  const [fotosRelatorio, setFotosRelatorio] = useState<FotoRelatorio[]>([]);
  const [rdoMedias, setRdoMedias] = useState<RdoMedia[]>([]);
  const [selectedRdoIds, setSelectedRdoIds] = useState<Set<string>>(new Set());
  const [loadingRdoMedias, setLoadingRdoMedias] = useState(false);
  const [dataVistoria, setDataVistoria] = useState('');
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);
  
  // Dados do cronograma financeiro para comparativo
  const { fetchCronograma } = useCronogramaFinanceiro();
  const { profile } = useProfile();

  // Pré-preenche datas (a partir da medicao_session) e dados do fiscal (a partir do perfil) quando o modal abre
  useEffect(() => {
    if (!open || !obra?.id || !medicaoAtual) return;

    (async () => {
      try {
        const { data: session } = await supabase
          .from('medicao_sessions')
          .select('periodo_inicio, periodo_fim, data_vistoria, data_relatorio')
          .eq('obra_id', obra.id)
          .eq('sequencia', medicaoAtual)
          .maybeSingle();

        const s = session as any;
        if (s?.periodo_inicio) setPeriodoInicio(s.periodo_inicio);
        if (s?.periodo_fim) setPeriodoFim(s.periodo_fim);
        if (s?.data_vistoria) setDataVistoria(s.data_vistoria);
        if (s?.data_relatorio) setDataRelatorio(s.data_relatorio);
      } catch (err) {
        console.error('Erro ao carregar datas da medição:', err);
      }
    })();
  }, [open, obra?.id, medicaoAtual]);

  useEffect(() => {
    if (!open) return;
    if (profile?.display_name) setFiscalNome((prev) => prev || profile.display_name || '');
    if (profile?.position) setFiscalCargo((prev) => prev || profile.position || '');
  }, [open, profile?.display_name, profile?.position]);

  const [dadosComparativo, setDadosComparativo] = useState<{
    itemNumero: number;
    descricao: string;
    previsto: number;
    previstoAcum: number;
    executado: number;
    executadoAcum: number;
    executadoAcumPct: number;
    previstoAcumPct: number;
    desvioPct: number;
    desvioAcumPct: number;
  }[]>([]);
  // Dados históricos por medição para gráfico de linha
  const [dadosHistoricoPorMedicao, setDadosHistoricoPorMedicao] = useState<{
    sequencia: number;
    diasReais: number;
    previstoAcum: number;
    executadoAcum: number;
    pctPrevisto: number;
    pctExecutado: number;
  }[]>([]);

  // Função para converter número da medição em ordinal por extenso
  const numeroMedicaoExtenso = (num: number): string => {
    const ordinais: { [key: number]: string } = {
      1: 'primeira', 2: 'segunda', 3: 'terceira', 4: 'quarta', 5: 'quinta',
      6: 'sexta', 7: 'sétima', 8: 'oitava', 9: 'nona', 10: 'décima',
      11: 'décima primeira', 12: 'décima segunda', 13: 'décima terceira', 
      14: 'décima quarta', 15: 'décima quinta', 16: 'décima sexta',
      17: 'décima sétima', 18: 'décima oitava', 19: 'décima nona', 20: 'vigésima'
    };
    return ordinais[num] || `${num}ª`;
  };

  // Buscar fotos do RDO quando período mudar
  useEffect(() => {
    const fetchRdoMedias = async () => {
      if (!obra.id || !periodoInicio || !periodoFim) {
        setRdoMedias([]);
        return;
      }

      setLoadingRdoMedias(true);
      try {
        const { data, error } = await supabase
          .from('rdo_media')
          .select(`
            id,
            file_url,
            descricao,
            report_id,
            rdo_reports!inner(data, obra_id)
          `)
          .eq('rdo_reports.obra_id', obra.id)
          .gte('rdo_reports.data', periodoInicio)
          .lte('rdo_reports.data', periodoFim)
          .eq('tipo', 'foto')
          .order('created_at', { ascending: true });

        if (error) throw error;

        const medias: RdoMedia[] = (data || []).map((item: any) => ({
          id: item.id,
          file_url: item.file_url,
          descricao: item.descricao,
          data: item.rdo_reports?.data,
          report_id: item.report_id
        }));

        setRdoMedias(medias);
      } catch (error) {
        console.error('Erro ao buscar fotos do RDO:', error);
      } finally {
        setLoadingRdoMedias(false);
      }
    };

    fetchRdoMedias();
  }, [obra.id, periodoInicio, periodoFim]);

  // Carregar dados de comparativo do cronograma financeiro
  useEffect(() => {
    const carregarDadosComparativo = async () => {
      if (!obra.id || !open) return;
      
      try {
        const cronograma = await fetchCronograma(obra.id);
        if (!cronograma || cronograma.items.length === 0) {
          setDadosComparativo([]);
          return;
        }

        // Buscar todas as medições bloqueadas
        const { data: medicaoSessions, error: sessionsError } = await supabase
          .from('medicao_sessions')
          .select('id, sequencia')
          .eq('obra_id', obra.id)
          .eq('status', 'bloqueada')
          .order('sequencia', { ascending: true });

        if (sessionsError || !medicaoSessions?.length) {
          setDadosComparativo([]);
          return;
        }

        // Buscar itens do orçamento para mapear códigos e calcular total_contrato por macro (igual ao CronogramaComparativo)
        const { data: orcamentoItems, error: orcError } = await supabase
          .from('orcamento_items')
          .select('codigo, item, descricao, total_contrato')
          .eq('obra_id', obra.id);

        if (orcError) throw orcError;

        // Identificar itens folha (sem filhos) — mesma lógica do CronogramaComparativo
        const prefixosComFilhos = new Set<string>();
        orcamentoItems?.forEach(item => {
          const partes = item.item.split('.');
          for (let i = 1; i < partes.length; i++) {
            prefixosComFilhos.add(partes.slice(0, i).join('.'));
          }
        });

        const codigoParaMacro = new Map<string, { macro: string; descricao: string }>();
        const codigoParaItemHierarquico = new Map<string, string>();
        const totalContratoPorMacro = new Map<number, number>();

        orcamentoItems?.forEach(item => {
          const macro = item.item.split('.')[0];
          if (!codigoParaMacro.has(macro)) {
            const isMacro = item.item.split('.').length === 1;
            if (isMacro) codigoParaMacro.set(macro, { macro, descricao: item.descricao });
          }
          codigoParaMacro.set(item.codigo, { macro, descricao: item.descricao });
          codigoParaMacro.set(item.item, { macro, descricao: item.descricao });
          codigoParaItemHierarquico.set(item.codigo, item.item);
          codigoParaItemHierarquico.set(item.item, item.item);

          // Acumular total_contrato apenas de itens FOLHA — mesma base da tabela de medição
          const ehFolha = !prefixosComFilhos.has(item.item);
          if (ehFolha) {
            const macroNum = parseInt(macro);
            if (!isNaN(macroNum)) {
              totalContratoPorMacro.set(macroNum, (totalContratoPorMacro.get(macroNum) || 0) + (item.total_contrato || 0));
            }
          }
        });

        // Base para Curva S: mesma base usada no gráfico do sistema (CronogramaComparativo):
        // para cada macro do cronograma, usa o total do orçamento quando existir,
        // caindo para total_etapa apenas em macros extracontratuais.
        const totalCronograma = cronograma.items.reduce((sum, item) => {
          const totalOrc = totalContratoPorMacro.get(item.item_numero) || 0;
          return sum + (totalOrc > 0 ? totalOrc : (item.total_etapa ?? 0));
        }, 0);
        const totalOrcamento = Array.from(totalContratoPorMacro.values()).reduce((s, v) => s + v, 0);
        const valorTotalContrato = totalCronograma > 0 ? totalCronograma : (totalOrcamento > 0 ? totalOrcamento : 1);


        // Calcular dados acumulados até a medição atual
        const medicaoAtualSession = medicaoSessions.find(s => s.sequencia === medicaoAtual);
        if (!medicaoAtualSession) {
          setDadosComparativo([]);
          return;
        }

        const sessionsAteMedicaoAtual = medicaoSessions.filter(s => s.sequencia <= medicaoAtual);
        
        // Calcular executado por medição (com deduplicação igual ao CronogramaComparativo)
        const executadoPorMacroPorMedicao = new Map<number, Map<number, number>>();
        
        for (const session of sessionsAteMedicaoAtual) {
          const { data: medicaoItemsRaw } = await supabase
            .from('medicao_items')
            .select(`item_code, total, ${MEDICAO_SNAPSHOT_COLUMNS}`)
            .eq('medicao_id', session.id);
          const medicaoItems = resolveItensEfetivos(medicaoItemsRaw || []);

          const executadoMacro = new Map<number, number>();
          const itensJaProcessados = new Set<string>();
          medicaoItems?.forEach(item => {
            const itemHierarquico = codigoParaItemHierarquico.get(item.item_code) || item.item_code;
            if (itensJaProcessados.has(itemHierarquico)) return;
            itensJaProcessados.add(itemHierarquico);

            const macroInfo = codigoParaMacro.get(item.item_code);
            if (macroInfo) {
              const macroNum = parseInt(macroInfo.macro);
              if (!isNaN(macroNum)) {
                const current = executadoMacro.get(macroNum) || 0;
                executadoMacro.set(macroNum, current + (item.total || 0));
              }
            }
          });
          executadoPorMacroPorMedicao.set(session.sequencia, executadoMacro);
        }

        // Descobrir todos os períodos únicos do cronograma ordenados — igual ao CronogramaComparativo
        const periodosUnicos = new Set<number>();
        cronograma.items.forEach(item => {
          item.periodos.forEach(p => periodosUnicos.add(p.periodo));
        });
        const todosPeriodosOrdenados = Array.from(periodosUnicos).sort((a, b) => a - b);

        // Gerar dados de comparativo para a medição atual usando mapeamento ordinal
        const comparativos = cronograma.items.map(itemCronograma => {
          // Mapeamento ordinal: medição N → N-ésimo período (igual ao CronogramaComparativo)
          const periodosOrdenados = [...itemCronograma.periodos].sort((a, b) => a.periodo - b.periodo);
          const periodoIndex = medicaoAtual - 1;
          const periodoAtualData = periodoIndex < periodosOrdenados.length ? periodosOrdenados[periodoIndex] : null;
          const previsto = periodoAtualData?.valor || 0;
          
          // Previsto acumulado: soma dos N primeiros períodos
          const previstoAcum = periodosOrdenados
            .slice(0, medicaoAtual)
            .reduce((sum, p) => sum + p.valor, 0);

          // Executado desta medição
          const executadoMedicaoAtual = executadoPorMacroPorMedicao.get(medicaoAtual)?.get(itemCronograma.item_numero) || 0;
          
          // Executado acumulado
          let executadoAcum = 0;
          sessionsAteMedicaoAtual.forEach(session => {
            executadoAcum += executadoPorMacroPorMedicao.get(session.sequencia)?.get(itemCronograma.item_numero) || 0;
          });

          const desvioPct = previsto > 0 ? ((executadoMedicaoAtual - previsto) / previsto) * 100 : 0;
          const desvioAcumPct = previstoAcum > 0 ? ((executadoAcum - previstoAcum) / previstoAcum) * 100 : 0;

          const totalOrcMacro = totalContratoPorMacro.get(itemCronograma.item_numero) || 0;
          // Se orçamento for zero (itens extracontratuais), usa total_etapa do cronograma como base
          const totalMacro = totalOrcMacro > 0 ? totalOrcMacro : (itemCronograma.total_etapa ?? 0);
          const executadoAcumPct = totalMacro > 0 ? Math.min((executadoAcum / totalMacro) * 100, 200) : 0;
          const previstoAcumPct = totalMacro > 0 ? Math.min((previstoAcum / totalMacro) * 100, 100) : 0;

          return {
            itemNumero: itemCronograma.item_numero,
            descricao: itemCronograma.descricao,
            previsto,
            previstoAcum,
            executado: executadoMedicaoAtual,
            executadoAcum,
            executadoAcumPct,
            previstoAcumPct,
            desvioPct,
            desvioAcumPct
          };
        });

        setDadosComparativo(comparativos);

        // Calcular histórico acumulado por medição para o gráfico de linha
        // Usar os dias reais dos períodos do cronograma (igual ao CronogramaComparativo)
        const historico: { sequencia: number; diasReais: number; previstoAcum: number; executadoAcum: number; pctPrevisto: number; pctExecutado: number }[] = [];
        
        for (let seq = 1; seq <= medicaoAtual; seq++) {
          // Dias reais do N-ésimo período (mapeamento ordinal)
          const diasReais = todosPeriodosOrdenados[seq - 1] ?? seq * 30;

          // Previsto acumulado: soma dos períodos com dias <= dias do período atual
          // (mesma regra do gráfico do sistema — CronogramaComparativo)
          let previstoAcumMed = 0;
          cronograma.items.forEach(item => {
            previstoAcumMed += item.periodos
              .filter(p => p.periodo <= diasReais)
              .reduce((sum, p) => sum + p.valor, 0);
          });

          // Executado acumulado até esta medição — apenas macros presentes no
          // cronograma, garantindo paridade entre numerador e denominador
          let executadoAcumMed = 0;
          for (let s = 1; s <= seq; s++) {
            const execMap = executadoPorMacroPorMedicao.get(s);
            if (!execMap) continue;
            cronograma.items.forEach(item => {
              executadoAcumMed += execMap.get(item.item_numero) || 0;
            });
          }
          
          historico.push({
            sequencia: seq,
            diasReais,
            previstoAcum: previstoAcumMed,
            executadoAcum: executadoAcumMed,
            pctPrevisto: valorTotalContrato > 0 ? Math.min((previstoAcumMed / valorTotalContrato) * 100, 100) : 0,
            pctExecutado: valorTotalContrato > 0 ? Math.min((executadoAcumMed / valorTotalContrato) * 100, 100) : 0
          });
        }
        
        setDadosHistoricoPorMedicao(historico);
      } catch (error) {
        console.error('Erro ao carregar dados de comparativo:', error);
        setDadosComparativo([]);
        setDadosHistoricoPorMedicao([]);
      }
    };

    carregarDadosComparativo();
  }, [obra.id, medicaoAtual, open, fetchCronograma]);

  // Agrupar fotos RDO por data
  const rdoMediasByDate = useMemo(() => {
    const grouped: { [date: string]: RdoMedia[] } = {};
    rdoMedias.forEach(media => {
      const date = media.data || 'Sem data';
      if (!grouped[date]) grouped[date] = [];
      grouped[date].push(media);
    });
    return grouped;
  }, [rdoMedias]);

  // Selecionar/desselecionar foto do RDO
  const toggleRdoPhoto = (media: RdoMedia) => {
    const newSelected = new Set(selectedRdoIds);
    if (newSelected.has(media.id)) {
      newSelected.delete(media.id);
      setFotosRelatorio(prev => prev.filter(f => f.id !== media.id));
    } else {
      newSelected.add(media.id);
      setFotosRelatorio(prev => [...prev, {
        id: media.id,
        url: media.file_url,
        legenda: media.descricao || '',
        data: media.data,
        fromRdo: true
      }]);
    }
    setSelectedRdoIds(newSelected);
  };

  // Selecionar todas as fotos de uma data
  const selectAllFromDate = (date: string, select: boolean) => {
    const mediasDate = rdoMediasByDate[date] || [];
    const newSelected = new Set(selectedRdoIds);
    
    if (select) {
      mediasDate.forEach(media => {
        if (!newSelected.has(media.id)) {
          newSelected.add(media.id);
          setFotosRelatorio(prev => [...prev, {
            id: media.id,
            url: media.file_url,
            legenda: media.descricao || '',
            data: media.data,
            fromRdo: true
          }]);
        }
      });
    } else {
      mediasDate.forEach(media => {
        newSelected.delete(media.id);
      });
      setFotosRelatorio(prev => prev.filter(f => !mediasDate.some(m => m.id === f.id)));
    }
    
    setSelectedRdoIds(newSelected);
  };

  // Upload de fotos do computador
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const reader = new FileReader();
      reader.onload = (event) => {
        const dataUrl = event.target?.result as string;
        setFotosRelatorio(prev => [...prev, {
          id: `upload-${Date.now()}-${i}`,
          url: dataUrl,
          originalName: file.name,
          legenda: '',
          fromRdo: false
        }]);
      };
      reader.readAsDataURL(file);
    }
    e.target.value = '';
  };

  // Remover foto
  const removeFoto = (fotoId: string) => {
    setFotosRelatorio(prev => prev.filter(f => f.id !== fotoId));
    setSelectedRdoIds(prev => {
      const newSet = new Set(prev);
      newSet.delete(fotoId);
      return newSet;
    });
  };

  // Atualizar legenda
  const updateLegenda = (fotoId: string, legenda: string) => {
    setFotosRelatorio(prev => prev.map(f => 
      f.id === fotoId ? { ...f, legenda } : f
    ));
  };

  // Mover foto para cima/baixo
  const moveFoto = (index: number, direction: 'up' | 'down') => {
    const newFotos = [...fotosRelatorio];
    const newIndex = direction === 'up' ? index - 1 : index + 1;
    if (newIndex < 0 || newIndex >= newFotos.length) return;
    [newFotos[index], newFotos[newIndex]] = [newFotos[newIndex], newFotos[index]];
    setFotosRelatorio(newFotos);
  };

  // Arredondamento monetário usado em todo o relatório (mesma regra da tela)
  const round2Rel = (v: number) => Math.round((Number(v) || 0) * 100) / 100;

  // Calcular grupos de primeiro nível (MACROs) - usando dados específicos da medição selecionada
  const gruposMedicao = useMemo(() => {
    const medicaoAtualObj = medicoes.find(m => m.id === medicaoAtual);
    if (!medicaoAtualObj) return [];

    const gruposPrincipais = items.filter(item => {
      const parts = item.item.split('.');
      return parts.length === 1 && !isNaN(parseInt(parts[0]));
    });

    return gruposPrincipais.map(grupo => {
      const itemsDoGrupo = items.filter(item => 
        item.item.startsWith(grupo.item + '.') || item.item === grupo.item
      );

      let executado = 0;
      let executadoAcum = 0;
      
      // Executado desta medição específica
      // Arredonda cada item antes de somar (mesma regra do card "Executado" na tela)
      itemsDoGrupo.forEach(item => {
        const dadosMedicao = medicaoAtualObj.dados?.[item.id];
        if (dadosMedicao) {
          executado += round2Rel(dadosMedicao.total || 0);
        }
      });
      
      // Executado acumulado: soma de todas as medições até a atual (inclusive)
      medicoes.filter(m => m.id <= medicaoAtual).forEach(med => {
        itemsDoGrupo.forEach(item => {
          const dadosMed = med.dados?.[item.id];
          if (dadosMed) {
            executadoAcum += round2Rel(dadosMed.total || 0);
          }
        });
      });

      return {
        item: grupo.item,
        descricao: grupo.descricao,
        executado: round2Rel(executado),
        executadoAcum: round2Rel(executadoAcum)
      } as GrupoMedicao;
    }).filter(g => g.executado > 0 || g.executadoAcum > 0);
  }, [items, medicoes, medicaoAtual]);

  // Calcular totais
  const totais = useMemo(() => {
    const medicaoAtualObj = medicoes.find(m => m.id === medicaoAtual);
    if (!medicaoAtualObj) return { 
      executado: 0, executadoAcum: 0, contrato: 0, percentual: 0, 
      valorInicial: 0, totalAditivo: 0, aditivosPorSessao: [] as { numero: number; valor: number }[]
    };

    const ehItemFolha = (itemCode: string) => {
      return !items.some(other => 
        other.item !== itemCode && 
        other.item.startsWith(itemCode + '.')
      );
    };

    let totalContrato = 0;
    let valorInicial = 0;
    let totalExecutado = 0;
    let totalExecutadoAcum = 0;

    // Calcular valor inicial (apenas itens contratuais originais)
    items.filter(item => ehItemFolha(item.item) && item.origem !== 'extracontratual').forEach(item => {
      valorInicial += item.valorTotal || 0;
    });

    // Calcular contrato total
    items.filter(item => ehItemFolha(item.item)).forEach(item => {
      totalContrato += calcularTotalContratoComAditivos(item, medicaoAtual);
      
      const dadosMedicao = dadosHierarquicos[medicaoAtual]?.[item.id];
      if (dadosMedicao) {
        totalExecutado += round2Rel(dadosMedicao.total);
      }
      totalExecutadoAcum += round2Rel(calcularValorAcumuladoItem(item.id));
    });

    // Calcular valor de cada sessão de aditivo separadamente
    const aditivosBloqueados = aditivos.filter(a => a.bloqueada).sort((a, b) => a.id - b.id);
    const aditivosPorSessao: { numero: number; valor: number }[] = [];

    aditivosBloqueados.forEach((aditivo) => {
      // Somar o valor total do aditivo (contratual + extracontratual)
      let valorAditivo = 0;
      items.forEach(item => {
        const dadosAditivo = aditivo.dados[item.id];
        if (dadosAditivo && dadosAditivo.total) {
          valorAditivo += dadosAditivo.total;
        }
      });
      
      if (valorAditivo !== 0) {
        aditivosPorSessao.push({
          numero: aditivo.id,
          valor: valorAditivo
        });
      }
    });

    // Os totais do documento devem reproduzir os cartões da tela, sem uma
    // recomposição paralela que possa gerar diferenças de centavos.
    const contratoFinal = round2Rel(valoresTela.contrato);
    const valorInicialFinal = round2Rel(valorInicial);
    const executadoFinal = round2Rel(valoresTela.executado);
    const executadoAcumFinal = round2Rel(valoresTela.acumulado);
    const totalAditivo = round2Rel(contratoFinal - valorInicialFinal);

    return {
      executado: executadoFinal,
      executadoAcum: executadoAcumFinal,
      contrato: contratoFinal,
      percentual: contratoFinal > 0 ? (executadoAcumFinal / contratoFinal) * 100 : 0,
      valorInicial: valorInicialFinal,
      totalAditivo,
      aditivosPorSessao
    };
  }, [items, medicoes, medicaoAtual, dadosHierarquicos, calcularValorAcumuladoItem, calcularTotalContratoComAditivos, aditivos, valoresTela]);

  const dadosMinimosPacote = Boolean(obra.id && obra.nome && medicaoAtual &&
    medicoes.some(m => m.id === medicaoAtual) && dataRelatorio);
  const wordParams = (): ExportWordParams => ({
    obra, medicaoAtual, totais, gruposParaRelatorio: gruposMedicao,
    servicosExecutados, periodoInicio, periodoFim, dataRelatorio, fiscalNome,
    fiscalCargo, fotosRelatorio: fotosRelatorio.map(f => ({ ...f })), dataVistoria,
    dadosComparativo, dadosHistoricoPorMedicao,
  });
  useEffect(() => {
    setZipPronto(null);
    setEscolhaPacote(false);
  }, [open, obra.id, medicaoAtual, fotosRelatorio, servicosExecutados, periodoInicio,
    periodoFim, dataRelatorio, fiscalNome, fiscalCargo, dataVistoria, totais, dadosComparativo, dadosHistoricoPorMedicao]);

  const avisarPacote = (pacote: PacoteMedicao, destino: 'salvo' | 'baixado') => {
    if (pacote.falhas.length) {
      toast.warning(`Pacote gerado com ${pacote.fotosSalvas} de ${pacote.totalFotos} fotos. ${pacote.falhas.length} foto(s) não pôde/puderam ser baixada(s).`);
    } else {
      toast.success(`Pacote ${destino} com sucesso: ${pacote.fotosSalvas} fotos + relatório.`);
    }
  };
  const exportarPacote = async (modo: 'pasta' | 'zip') => {
    if (gerando || !dadosMinimosPacote) return;
    setGerando(true);
    setZipPronto(null);
    setEscolhaPacote(false);
    // Freeze the selection at the click; never include later/unselected RDO photos.
    const params = wordParams();
    const fotos = fotosRelatorio.map(f => ({ ...f }));
    try {
      let dir = null;
      if (modo === 'pasta' && directoryPicker) {
        // This calls the native picker before any asynchronous preparation.
        let pickerFalhou = false;
        try { dir = await escolherDiretorioPacote(options => directoryPicker.call(window, options)); }
        catch {
          pickerFalhou = true;
          toast.warning('Não foi possível escolher a pasta. O pacote será preparado em ZIP.');
        }
        if (!dir && !pickerFalhou) return;
      }
      const pacote = await prepararPacoteMedicao(medicaoAtual, obra.nome, fotos,
        () => buildRelatorioWordBlob(params),
        foto => fetchFotoOriginal(foto.url, resolveStorageUrl), setEtapaPacote);
      if (dir) {
        setEtapaPacote('Salvando');
        try {
          await salvarPacoteDiretorio(dir, pacote);
          avisarPacote(pacote, 'salvo');
          return;
        } catch {
          toast.warning('A gravação na pasta não foi concluída; alguns arquivos podem ter sido salvos. Use Baixar ZIP.');
        }
      }
      setEtapaPacote('Montando pacote');
      const arquivo = await gerarZipMedicao(pacote);
      setZipPronto({ arquivo, pacote });
      toast.info('Pacote pronto. Clique em Baixar ZIP para salvar.');
    } catch {
      toast.error('Não foi possível preparar o pacote. Tente novamente.');
    } finally {
      setGerando(false);
      setEtapaPacote('');
    }
  };

  const formatMoney = (valor: number) => {
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL'
    }).format(valor);
  };

  const formatMoneyExtenso = (valor: number) => {
    const formatarExtenso = (num: number): string => {
      if (num === 0) return 'zero reais';
      
      const unidades = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove'];
      const especiais = ['dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
      const dezenas = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
      const centenas = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];

      const inteiro = Math.floor(num);
      const centavos = Math.round((num - inteiro) * 100);

      let resultado = '';
      
      if (inteiro >= 1000) {
        const milhares = Math.floor(inteiro / 1000);
        if (milhares === 1) {
          resultado += 'mil ';
        } else {
          resultado += formatarExtenso(milhares).replace(' reais', '') + ' mil ';
        }
      }

      const resto = inteiro % 1000;
      if (resto >= 100) {
        if (resto === 100) {
          resultado += 'cem ';
        } else {
          resultado += centenas[Math.floor(resto / 100)] + ' ';
        }
      }

      const dezena = resto % 100;
      if (dezena >= 10 && dezena < 20) {
        if (resultado && dezena > 0) resultado += 'e ';
        resultado += especiais[dezena - 10] + ' ';
      } else {
        if (Math.floor(dezena / 10) > 0) {
          if (resultado) resultado += 'e ';
          resultado += dezenas[Math.floor(dezena / 10)] + ' ';
        }
        if (dezena % 10 > 0) {
          if (resultado && Math.floor(dezena / 10) > 0) resultado += 'e ';
          else if (resultado) resultado += 'e ';
          resultado += unidades[dezena % 10] + ' ';
        }
      }

      if (inteiro === 1) {
        resultado += 'real';
      } else if (inteiro > 0) {
        resultado += 'reais';
      }

      if (centavos > 0) {
        if (inteiro > 0) resultado += ' e ';
        if (centavos < 10) {
          resultado += unidades[centavos] + ' centavo' + (centavos === 1 ? '' : 's');
        } else if (centavos < 20) {
          resultado += especiais[centavos - 10] + ' centavos';
        } else {
          resultado += dezenas[Math.floor(centavos / 10)];
          if (centavos % 10 > 0) resultado += ' e ' + unidades[centavos % 10];
          resultado += ' centavos';
        }
      }

      return resultado.trim();
    };

    return formatarExtenso(valor);
  };

  // Gerar páginas do Anexo 01 (2 fotos na primeira página, 3 nas demais - 1 por linha)
  const gerarPaginasAnexo = (logoSrc: string) => {
    if (fotosRelatorio.length === 0) return '';

    const fotosFirstPage = 2; // Primeira página tem cabeçalho, cabe 2 fotos
    const fotosPerPage = 3;   // Demais páginas cabem 3 fotos (1 por linha)
    const pages: string[] = [];
    const dataVistoriaFormatada = dataVistoria 
      ? format(new Date(dataVistoria + 'T12:00:00'), 'dd/MM/yyyy')
      : format(new Date(dataRelatorio), 'dd/MM/yyyy');

    let fotoIndex = 0;
    let isFirstPage = true;
    let fotosOnCurrentPage = 0;
    let currentPage = '';

    const startNewPage = (withHeader: boolean) => {
      if (withHeader) {
        return `
          <div class="page page-break">
            <div class="header">
              <div class="header-inner">
                <img class="header-logo" src="${logoSrc}" alt="DPE-MT" />
                <div class="header-title">DIRETORIA DE INFRAESTRUTURA FÍSICA</div>
              </div>
            </div>
            <div class="page-content">
              <div class="anexo-title">ANEXO 01</div>

              <div class="photo-info">
                <strong>Obra:</strong> ${obra.nome}
              </div>
              <div class="photo-info">
                <strong>Local:</strong> ${obra.municipio} - MT
              </div>
              <div class="photo-info">
                <strong>Data da vistoria:</strong> ${dataVistoriaFormatada}
              </div>
              <div class="photo-info">
                <strong>Objeto:</strong> As fotos abaixo elencadas apresentam o relatório fotográfico da vistoria realizada pelo ${fiscalCargo || 'Fiscal'} ${fiscalNome || '[Nome do Fiscal]'}. O relatório fotográfico tem como propósito a fiscalização dos serviços executados pela empresa ${obra.empresa_responsavel || '[Empresa]'} ${periodoInicio && periodoFim ? `no período de ${format(new Date(periodoInicio + 'T12:00:00'), 'dd/MM/yyyy')} até ${format(new Date(periodoFim + 'T12:00:00'), 'dd/MM/yyyy')}` : ''}, dando como finalizada a ${medicaoAtual}ª Medição.
              </div>

              <div class="anexo-subtitle">RELATÓRIO FOTOGRÁFICO</div>

              <div class="photo-grid-first">
        `;
      } else {
        return `
          <div class="page page-break">
            <div class="header">
              <div class="header-inner">
                <img class="header-logo" src="${logoSrc}" alt="DPE-MT" />
                <div class="header-title">DIRETORIA DE INFRAESTRUTURA FÍSICA</div>
              </div>
            </div>
            <div class="page-content">
              <div class="photo-grid">
        `;
      }
    };

    const closePage = () => {
      return `
              </div>
            </div>
          </div>`;
    };

    const renderPhoto = (foto: FotoRelatorio, index: number, useSmallContainer: boolean) => {
      const containerClass = useSmallContainer ? 'photo-img-container-large' : 'photo-img-container';
      return `
        <div class="photo-item">
          <div class="${containerClass}">
            <img src="${foto.url}" alt="Foto ${index}" class="photo-img" crossorigin="anonymous" />
          </div>
          <div class="photo-caption">Foto ${index} – ${foto.legenda || 'Sem descrição'}</div>
        </div>
      `;
    };

    // Iniciar primeira página
    currentPage = startNewPage(true);

    fotosRelatorio.forEach((foto) => {
      const maxFotos = isFirstPage ? fotosFirstPage : fotosPerPage;
      
      if (fotosOnCurrentPage === maxFotos) {
        // Fechar página atual e iniciar nova
        currentPage += closePage();
        pages.push(currentPage);
        
        isFirstPage = false;
        currentPage = startNewPage(false);
        fotosOnCurrentPage = 0;
      }

      fotoIndex++;
      currentPage += renderPhoto(foto, fotoIndex, isFirstPage);
      fotosOnCurrentPage++;
    });

    // Fechar última página
    currentPage += closePage();
    pages.push(currentPage);

    return pages.join('');
  };

  // Função para gerar gráfico como imagem base64
  const generateChartImage = async (
    type: 'bar' | 'line',
    labels: string[],
    datasets: { label: string; data: number[]; backgroundColor?: string; borderColor?: string; fill?: boolean }[],
    options: {
      title?: string;
      yAxisLabel?: string;
      yAxisSuffix?: string;
      stacked?: boolean;
    } = {}
  ): Promise<string> => {
    return new Promise((resolve, reject) => {
      const canvas = document.createElement('canvas');
      canvas.width = 800;
      canvas.height = 400;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject('Canvas context not available');
        return;
      }

      const chart = new Chart(ctx, {
        type,
        data: {
          labels,
          datasets: datasets.map(ds => ({
            ...ds,
            borderWidth: type === 'bar' ? 1 : 2,
            tension: type === 'line' ? 0.4 : undefined,
          })),
        },
        options: {
          responsive: false,
          maintainAspectRatio: false,
          animation: false,
          plugins: {
            title: options.title ? {
              display: true,
              text: options.title,
              font: { size: 14, weight: 'bold' },
            } : undefined,
            legend: {
              display: true,
              position: 'bottom',
            },
            datalabels: {
              display: false,
            },
          },
          scales: {
            x: {
              stacked: options.stacked,
              grid: { display: false },
            },
            y: {
              stacked: options.stacked,
              beginAtZero: true,
              max: options.yAxisSuffix === '%' ? 100 : undefined,
              title: options.yAxisLabel ? {
                display: true,
                text: options.yAxisLabel,
              } : undefined,
              ticks: {
                callback: (value) => options.yAxisSuffix 
                  ? `${value}${options.yAxisSuffix}` 
                  : `R$ ${Number(value).toLocaleString('pt-BR')}`,
              },
            },
          },
        },
        plugins: [ChartDataLabels],
      });

      // Wait for chart to render
      setTimeout(() => {
        const imageData = canvas.toDataURL('image/png', 1.0);
        chart.destroy();
        resolve(imageData);
      }, 100);
    });
  };

  // Converter imagem para base64
  const imageToBase64 = async (url: string): Promise<string> => {
    return new Promise((resolve, reject) => {
      const img = document.createElement('img') as HTMLImageElement;
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          resolve(canvas.toDataURL('image/png'));
        } else {
          reject('Canvas context not available');
        }
      };
      img.onerror = () => reject('Failed to load image');
      img.src = url;
    });
  };

  const gerarPDF = async () => {
    setGerando(true);
    
    try {
      const mesAno = format(new Date(dataRelatorio), "MMMM/yyyy", { locale: ptBR });
      const percentualAtual = totais.contrato > 0 ? (totais.executado / totais.contrato) * 100 : 0;

      // Converter logo para base64
      let logoBase64 = '';
      try {
        logoBase64 = await imageToBase64('/images/logo-dpe-mt.png');
      } catch (error) {
        console.error('Erro ao carregar logo:', error);
      }

      // Gerar gráficos se houver dados de comparativo
      let chartPrevistoExecutado = '';
      let chartAcumulado = '';

      if (dadosComparativo.length > 0) {
        try {
          // Gráfico de barras: Previsto vs Executado
          const labelsBar = dadosComparativo.map(d => `${d.itemNumero}`);
          chartPrevistoExecutado = await generateChartImage(
            'bar',
            labelsBar,
            [
              {
                label: 'Previsto Acumulado (%)',
                data: dadosComparativo.map(d => d.previstoAcumPct),
                backgroundColor: 'rgba(59, 130, 246, 0.7)',
                borderColor: 'rgb(59, 130, 246)',
              },
              {
                label: 'Executado Acumulado (%)',
                data: dadosComparativo.map(d => d.executadoAcumPct),
                backgroundColor: 'rgba(34, 197, 94, 0.7)',
                borderColor: 'rgb(34, 197, 94)',
              },
            ],
            { title: `Previsto x Executado - ${medicaoAtual}ª Medição`, yAxisSuffix: '%' }
          );

          // Gráfico de linha: Acumulado (Previsto x Executado por período)
          // Usar dados históricos reais por medição
          const labelsLine = ['0 dias'];
          const dataPrevisto = [0];
          const dataExecutado = [0];
          
          dadosHistoricoPorMedicao.forEach(h => {
            labelsLine.push(`${h.diasReais} dias`);
            dataPrevisto.push(h.pctPrevisto);
            dataExecutado.push(h.pctExecutado);
          });

          chartAcumulado = await generateChartImage(
            'line',
            labelsLine,
            [
              {
                label: 'Previsto (%)',
                data: dataPrevisto,
                backgroundColor: 'rgba(59, 130, 246, 0.2)',
                borderColor: 'rgb(59, 130, 246)',
                fill: true,
              },
              {
                label: 'Executado (%)',
                data: dataExecutado,
                backgroundColor: 'rgba(239, 68, 68, 0.2)',
                borderColor: 'rgb(239, 68, 68)',
                fill: true,
              },
            ],
            { 
              title: `Medição ${medicaoAtual} - Comparativo Previsto x Executado`,
              yAxisSuffix: '%',
              yAxisLabel: 'Percentual (%)'
            }
          );
        } catch (chartError) {
          console.error('Erro ao gerar gráficos:', chartError);
        }
      }
      
      const htmlContent = `
        <!DOCTYPE html>
        <html>
          <head>
            <meta charset="UTF-8">
            <style>
              @page { 
                size: A4; 
                margin: 0; 
              }
              * { margin: 0; padding: 0; box-sizing: border-box; }
              body { 
                font-family: 'Inter', Arial, sans-serif; 
                font-size: 12pt; 
                line-height: 1.5;
                color: #000;
              }
              
              /* Page structure with ABNT margins - top includes space for running header */
              .page { 
                display: block;
                box-sizing: border-box;
                width: 210mm;
                min-height: 297mm;
                padding: 2.8cm 2cm 2cm 3cm; /* top accounts for running header, right, bottom, left - ABNT */
                padding-top: 2.8cm; /* Space for running header (0.5cm + 1.8cm + gap) */
              }
              
              /* Content area */
              .page-content {
                text-align: justify;
              }
              
              /* Running header - repeats on each page */
              .running-header {
                position: fixed;
                top: 0.5cm;
                left: 3cm;
                right: 2cm;
                height: 1.8cm;
                background: white;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                border-bottom: 1px solid #D0D0D0;
                padding-bottom: 4px;
                z-index: 1000;
              }
              .running-header-inner {
                display: flex;
                flex-direction: column;
                align-items: center;
              }
              .running-header-logo {
                height: 1cm;
                width: auto;
                object-fit: contain;
              }
              .running-header-title {
                font-family: Inter, Arial, sans-serif;
                font-size: 9pt;
                font-weight: bold;
                color: #000000;
                text-align: center;
                line-height: 1.2;
                margin-top: 2px;
              }
              
              /* Regular header for pages that have it inline */
              .header {
                width: 100%;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: flex-start;
                border-bottom: 1px solid #D0D0D0;
                margin-bottom: 8px;
                padding: 0;
                padding-bottom: 8px;
              }
              .header-inner {
                display: flex;
                flex-direction: column;
                align-items: center;
                width: auto;
              }
              .header-logo {
                height: 1.5cm;
                width: auto;
                object-fit: contain;
              }
              .header-title {
                font-family: Inter, Arial, sans-serif;
                font-size: 10pt;
                font-weight: bold;
                color: #000000;
                text-align: center;
                line-height: 1.2;
                margin-top: 2px;
              }
              
              /* Pages with running header need extra top margin */
              .page-with-running-header {
                padding-top: 5cm !important; /* 3cm ABNT + 2cm running header */
              }
              
              /* Cover Page */
              .cover-content {
                height: 24cm;
                display: flex;
                flex-direction: column;
                justify-content: center;
                align-items: center;
                text-align: center;
              }
              
              /* Page break class */
              .page-break {
                break-before: page;
              }
              .cover-title {
                font-size: 18pt;
                font-weight: bold;
                color: #1e40af;
                margin-bottom: 30px;
                text-transform: uppercase;
              }
              .cover-medicao {
                font-size: 16pt;
                font-weight: bold;
                margin-bottom: 20px;
              }
              .cover-periodo {
                font-size: 14pt;
                margin-bottom: 10px;
              }
              .cover-contrato {
                font-size: 14pt;
                margin-bottom: 30px;
              }
              .cover-obra {
                font-size: 16pt;
                font-weight: bold;
                max-width: 80%;
                margin-bottom: 50px;
              }
              
              /* Sections */
              .section-title {
                font-size: 14pt;
                font-weight: bold;
                margin: 20px 0 10px 0;
                text-align: left;
              }
              .section-content {
                text-align: justify;
                margin-bottom: 15px;
                font-size: 12pt;
                text-indent: 1.25cm;
              }
              
              /* Tables */
              .info-table {
                width: 100%;
                border-collapse: collapse;
                margin: 12px 0;
              }
              .info-table th, .info-table td {
                border: 1px solid #000;
                padding: 8px 10px;
                text-align: left;
                vertical-align: middle;
              }
              .info-table th {
                background: #F2F2F2;
                font-weight: bold;
                width: 30%;
              }
              
              .medicao-table {
                width: 100%;
                border-collapse: collapse;
                margin: 12px 0;
                font-size: 11pt;
              }
              .medicao-table th, .medicao-table td {
                border: 1px solid #000;
                padding: 6px 8px;
                vertical-align: middle;
              }
              .medicao-table th {
                background: #F2F2F2;
                font-weight: bold;
                text-align: center;
              }
              .medicao-table td.text-right {
                text-align: right;
              }
              .medicao-table tr.total-row {
                font-weight: bold;
                background: #F2F2F2;
              }
              
              .table-caption {
                text-align: center !important;
                font-size: 10pt;
                margin-top: 5px;
                margin-bottom: 12px;
                white-space: nowrap;
                width: 100%;
                display: block;
              }
              
              /* Signature */
              .signature-section {
                margin-top: 60px;
                text-align: center;
              }
              .signature-line {
                width: 300px;
                border-top: 1px solid #000;
                margin: 0 auto 5px auto;
              }
              .signature-name {
                font-weight: bold;
              }
              .signature-cargo {
                font-size: 11pt;
              }
              
              /* Charts */
              .chart-container {
                text-align: center;
                margin: 12px auto;
                max-width: 85%;
              }
              .chart-title {
                font-size: 12pt;
                text-align: center;
                margin-bottom: 10px;
              }
              
              /* Photo Annex */
              .anexo-title {
                text-align: center;
                font-size: 14pt;
                font-weight: bold;
                margin: 20px 0 15px 0;
              }
              .anexo-subtitle {
                text-align: center;
                font-size: 14pt;
                margin: 10px 0;
              }
              .photo-grid {
                display: flex;
                flex-direction: column;
                gap: 16px;
                margin-top: 10px;
              }
              .photo-grid-first {
                display: flex;
                flex-direction: column;
                gap: 16px;
                margin-top: 10px;
              }
              .photo-item {
                text-align: center;
              }
              .photo-img-container {
                width: 100%;
                height: 250px;
                display: flex;
                align-items: center;
                justify-content: center;
                border: 1px solid #ccc;
                background: #f9f9f9;
                overflow: hidden;
              }
              .photo-img-container-large {
                width: 100%;
                height: 220px;
                display: flex;
                align-items: center;
                justify-content: center;
                border: 1px solid #ccc;
                background: #f9f9f9;
                overflow: hidden;
              }
              .photo-img {
                max-width: 100%;
                max-height: 100%;
                object-fit: contain;
              }
              .photo-caption {
                font-size: 11pt;
                margin-top: 5px;
                text-align: center;
              }
              .photo-info {
                font-size: 11pt;
                margin-bottom: 8px;
                text-align: justify;
              }
            </style>
          </head>
          <body>
            <!-- Running header that repeats on all pages -->
            <div class="running-header">
              <div class="running-header-inner">
                <img class="running-header-logo" src="${logoBase64 || '/images/logo-dpe-mt.png'}" alt="DPE-MT" />
                <div class="running-header-title">DIRETORIA DE INFRAESTRUTURA FÍSICA</div>
              </div>
            </div>
            
            <!-- CAPA -->
            <div class="page">
              <div class="header">
                <div class="header-inner">
                  <img class="header-logo" src="${logoBase64 || '/images/logo-dpe-mt.png'}" alt="DPE-MT" />
                  <div class="header-title">DIRETORIA DE INFRAESTRUTURA FÍSICA</div>
                </div>
              </div>
              <div class="cover-content">
                <div class="cover-title">RELATÓRIO TÉCNICO DE ACOMPANHAMENTO DE REFORMA PREDIAL</div>
                <div class="cover-medicao">${medicaoAtual}ª MEDIÇÃO</div>
                ${periodoInicio && periodoFim ? `
                <div class="cover-periodo">PERÍODO DE EXECUÇÃO DE ${format(new Date(periodoInicio + 'T12:00:00'), "dd/MM/yyyy")} À ${format(new Date(periodoFim + 'T12:00:00'), "dd/MM/yyyy")}</div>
                ` : ''}
                ${obra.n_contrato ? `<div class="cover-contrato">CONTRATO Nº ${obra.n_contrato}</div>` : ''}
                <div class="cover-obra">${obra.nome.toUpperCase()}</div>
              </div>
            </div>

            <!-- PÁGINA 2: INTRODUÇÃO -->
            <div class="page page-break">
              <div class="header">
                <div class="header-inner">
                  <img class="header-logo" src="${logoBase64 || '/images/logo-dpe-mt.png'}" alt="DPE-MT" />
                  <div class="header-title">DIRETORIA DE INFRAESTRUTURA FÍSICA</div>
                </div>
              </div>
              <div class="page-content">
                <div style="text-align: center; font-weight: bold; margin: 20px 0; font-size: 14pt;">
                  ${mesAno.charAt(0).toUpperCase() + mesAno.slice(1)}
                </div>
                <div style="text-align: center; font-weight: bold; margin: 10px 0; font-size: 16pt;">
                  Relatório Técnico de Acompanhamento de obra
                </div>
                <div style="text-align: center; font-weight: bold; margin: 10px 0 30px 0;">
                  ${medicaoAtual}ª Medição Mensal
                </div>

                <div class="section-title">1. DO PERÍODO DA MEDIÇÃO:</div>
                <div class="section-content">
                  ${periodoInicio && periodoFim ? `
                  O período da medição refere-se à execução de reforma predial entre os dias ${format(new Date(periodoInicio + 'T12:00:00'), "dd/MM/yyyy")} ao dia ${format(new Date(periodoFim + 'T12:00:00'), "dd/MM/yyyy")}.
                  ` : 'Período não informado.'}
                </div>

                <div class="section-title">2. DO OBJETO:</div>
                <div class="section-content">
                  O objeto da medição é ${obra.nome}${obra.n_contrato ? ` (contrato nº ${obra.n_contrato})` : ''}, situado em ${obra.municipio} - MT.
                </div>

                <div class="section-title">3. OBSERVAÇÕES INICIAIS:</div>
                <table class="info-table">
                  <tr>
                    <th>Objeto</th>
                    <td>${obra.nome}</td>
                  </tr>
                  <tr>
                    <th>Empresa Executora</th>
                    <td>${obra.empresa_responsavel || '-'}</td>
                  </tr>
                  <tr>
                    <th>Valor inicial</th>
                    <td>${formatMoney(totais.valorInicial)} (${formatMoneyExtenso(totais.valorInicial)})</td>
                  </tr>
                  <tr>
                    <th>Prazo inicial</th>
                    <td>${obra.tempo_obra ? `${obra.tempo_obra} dias` : '-'}</td>
                  </tr>
                  <tr>
                    <th>Data da medição</th>
                    <td>${format(new Date(dataRelatorio), "dd/MM/yyyy")}</td>
                  </tr>
                  ${(() => {
                    // Gerar linhas para cada aditivo de valor
                    let aditivoHtml = '';
                    const numerosOrdinais: { [key: number]: string } = {
                      1: '1º', 2: '2º', 3: '3º', 4: '4º', 5: '5º',
                      6: '6º', 7: '7º', 8: '8º', 9: '9º', 10: '10º'
                    };
                    let valorAcumulado = totais.valorInicial;
                    
                    totais.aditivosPorSessao.forEach((aditivo, index) => {
                      valorAcumulado += aditivo.valor;
                      const ordinal = numerosOrdinais[aditivo.numero] || `${aditivo.numero}º`;
                      
                      aditivoHtml += `
                        <tr>
                          <th>${ordinal} Aditivo de valor</th>
                          <td>${formatMoney(aditivo.valor)} (${formatMoneyExtenso(aditivo.valor)})</td>
                        </tr>
                        <tr>
                          <th>Valor do contrato após ${ordinal} Aditivo</th>
                          <td>${formatMoney(valorAcumulado)} (${formatMoneyExtenso(valorAcumulado)})</td>
                        </tr>
                      `;
                    });
                    
                    return aditivoHtml;
                  })()}
                  ${obra.aditivo_prazo && obra.aditivo_prazo > 0 ? `
                  <tr>
                    <th>1º Aditivo de prazo</th>
                    <td>${obra.aditivo_prazo} dias</td>
                  </tr>
                  <tr>
                    <th>Prazo final após 1º Aditivo de prazo</th>
                    <td>${(obra.tempo_obra || 0) + obra.aditivo_prazo} dias</td>
                  </tr>
                  ` : ''}
                </table>
                <div class="table-caption">Tabela 1 - Informações gerais</div>

                <div class="section-content" style="margin-top: 20px;">
                  O presente relatório tem por objetivo apresentar o resultado da ${medicaoAtual}ª medição. Esta verificação ocorre através da medição analisada no canteiro de obra por servidor desta Instituição.
                </div>
              </div>
            </div>

            <!-- PÁGINA 3: MEDIÇÃO -->
            <div class="page page-break">
              <div class="header">
                <div class="header-inner">
                  <img class="header-logo" src="${logoBase64 || '/images/logo-dpe-mt.png'}" alt="DPE-MT" />
                  <div class="header-title">DIRETORIA DE INFRAESTRUTURA FÍSICA</div>
                </div>
              </div>
              <div class="page-content">
                <div class="section-title">4. DA MEDIÇÃO:</div>
                <div class="section-content">
                  O presente relatório tem por objetivo apresentar a ${medicaoAtual}ª medição do referido contrato. Ao longo do período de referência, foram realizadas visitas técnicas à obra pelo Fiscal do Contrato, a fim de acompanhar a execução dos serviços.
                </div>
                <div class="section-content">
                  Todos os serviços executados são apresentados na planilha de medição, que indica as quantidades realizadas de cada item.
                </div>
                <div class="section-content">
                  ${periodoInicio && periodoFim ? `
                  O valor que se chega desta ${medicaoAtual}ª medição, referente ao período de ${format(new Date(periodoInicio + 'T12:00:00'), "dd/MM/yyyy")} a ${format(new Date(periodoFim + 'T12:00:00'), "dd/MM/yyyy")}, é de <strong>${formatMoney(totais.executado)}</strong> (${formatMoneyExtenso(totais.executado)}), que representa <strong>${percentualAtual.toFixed(2)}%</strong> do valor do contrato.
                  ` : `
                  O valor desta ${medicaoAtual}ª medição é de <strong>${formatMoney(totais.executado)}</strong> (${formatMoneyExtenso(totais.executado)}), que representa <strong>${percentualAtual.toFixed(2)}%</strong> do valor do contrato.
                  `}
                </div>

                <div class="section-title" style="font-size: 12pt;">MEDIÇÃO ATUAL</div>
                <table class="medicao-table">
                  <thead>
                    <tr style="background: #4a7c59; color: white;">
                      <th style="background: #4a7c59; color: white;">Item</th>
                      <th style="background: #4a7c59; color: white;">Descrição</th>
                      <th style="background: #4a7c59; color: white;">Executado</th>
                      <th style="background: #4a7c59; color: white;">Executado Acum.</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${gruposMedicao.map(g => `
                      <tr>
                        <td style="text-align: center;">${g.item}</td>
                        <td>${g.descricao}</td>
                        <td class="text-right">${formatMoney(g.executado)}</td>
                        <td class="text-right">${formatMoney(g.executadoAcum)}</td>
                      </tr>
                    `).join('')}
                    <tr class="total-row" style="background: #d4edda;">
                      <td colspan="2" style="text-align: right; font-weight: bold;">VALOR TOTAL:</td>
                      <td class="text-right" style="font-weight: bold;">${formatMoney(totais.executado)}</td>
                      <td class="text-right" style="font-weight: bold;">${formatMoney(totais.executadoAcum)}</td>
                    </tr>
                    <tr class="total-row" style="background: #d4edda;">
                      <td colspan="2" style="text-align: right; font-weight: bold;">PERCENTUAL:</td>
                      <td class="text-right" style="font-weight: bold;">${percentualAtual.toFixed(2)}%</td>
                      <td class="text-right" style="font-weight: bold;">${totais.percentual.toFixed(2)}%</td>
                    </tr>
                  </tbody>
                </table>
                <div class="table-caption">Tabela 2 – Medição Atual</div>
              </div>
            </div>

            ${(chartPrevistoExecutado || chartAcumulado) ? `
            <!-- PÁGINA: GRÁFICOS COMPARATIVOS -->
            <div class="page page-break">
              <div class="header">
                <div class="header-inner">
                  <img class="header-logo" src="${logoBase64 || '/images/logo-dpe-mt.png'}" alt="DPE-MT" />
                  <div class="header-title">DIRETORIA DE INFRAESTRUTURA FÍSICA</div>
                </div>
              </div>
              <div class="page-content">
                <div class="section-title">COMPARATIVO: PREVISTO × EXECUTADO</div>
                ${chartPrevistoExecutado ? `
                <div style="margin-bottom: 30px;">
                  <div class="chart-title">Gráfico 1 – Previsto vs Executado por MACRO</div>
                  <img src="${chartPrevistoExecutado}" alt="Gráfico Previsto vs Executado" style="width: 100%; max-width: 600px; height: auto; margin: 0 auto; display: block;" />
                </div>
                ` : ''}
                ${chartAcumulado ? `
                <div style="margin-bottom: 30px;">
                  <div class="chart-title">Gráfico 2 – Comparativo Acumulado por MACRO</div>
                  <img src="${chartAcumulado}" alt="Gráfico Acumulado" style="width: 100%; max-width: 600px; height: auto; margin: 0 auto; display: block;" />
                </div>
                ` : ''}
              </div>
            </div>
            ` : ''}

            <!-- PÁGINA 4: SERVIÇOS EXECUTADOS -->
            <div class="page page-break">
              <div class="header">
                <div class="header-inner">
                  <img class="header-logo" src="${logoBase64 || '/images/logo-dpe-mt.png'}" alt="DPE-MT" />
                  <div class="header-title">DIRETORIA DE INFRAESTRUTURA FÍSICA</div>
                </div>
              </div>
              <div class="page-content">
                <div class="section-title">5. DOS SERVIÇOS EXECUTADOS:</div>
                <div class="section-content">
                  Durante o período da medição, a empresa responsável pela obra executou serviços dos seguintes grupos:
                </div>
                ${servicosExecutados ? servicosExecutados.split(/\n\s*\n/).map(paragraph => 
                  `<div class="section-content" style="text-indent: 1.5cm;">${paragraph.trim()}</div>`
                ).join('') : '<div class="section-content" style="color: #666; font-style: italic;">Nenhum serviço descrito.</div>'}
                
                <div class="section-content" style="margin-top: 20px;">
                  Todos os serviços executados, assim como aqueles parcialmente executados, foram verificados pelo fiscal da obra. É válido informar que cada um destes serviços está em conformidade com os projetos apresentados e também de acordo com os padrões e especificações requeridos. O fiscal da obra atestou a qualidade e a precisão dos trabalhos realizados, garantindo que cada etapa do projeto atenda às expectativas de qualidade e segurança. No entanto, o atesto da qualidade durante inspeção realizada pelo fiscal não exime a responsabilidade da empresa na ocorrência de vícios ocultos ou não identificados.
                </div>
              </div>
            </div>

            <!-- PÁGINA 5: CONCLUSÃO -->
            <div class="page page-break">
              <div class="header">
                <div class="header-inner">
                  <img class="header-logo" src="${logoBase64 || '/images/logo-dpe-mt.png'}" alt="DPE-MT" />
                  <div class="header-title">DIRETORIA DE INFRAESTRUTURA FÍSICA</div>
                </div>
              </div>
              <div class="page-content">
                <div class="section-title">6. CONCLUSÃO:</div>
                <div class="section-content">
                  Sendo assim, e conforme as informações expostas na tabela 2, a ${numeroMedicaoExtenso(medicaoAtual)} medição contratual resultou no valor de <strong>${formatMoney(totais.executado)}</strong> (${formatMoneyExtenso(totais.executado)}) a ser pago à empresa ${obra.empresa_responsavel || '[Empresa]'}.
                </div>

                <div style="margin-top: 40px; text-align: right;">
                  ${obra.municipio || 'Cuiabá'}/MT, ${format(new Date(), "dd 'de' MMMM 'de' yyyy", { locale: ptBR })}.
                </div>

                ${fiscalNome ? `
                <div class="signature-section">
                  <div class="signature-line"></div>
                  <div class="signature-name">${fiscalNome}</div>
                  <div class="signature-cargo">${fiscalCargo || 'Fiscal do Contrato'}</div>
                </div>
                ` : ''}
              </div>
            </div>

            <!-- ANEXO 01: RELATÓRIO FOTOGRÁFICO -->
            ${gerarPaginasAnexo(logoBase64 || '/images/logo-dpe-mt.png')}
          </body>
        </html>
      `;

      const tempDiv = document.createElement('div');
      tempDiv.innerHTML = htmlContent;
      tempDiv.style.width = '210mm';
      tempDiv.style.background = 'white';
      document.body.appendChild(tempDiv);

      const opt = {
        margin: 0,
        filename: `Relatorio_Medicao_${medicaoAtual}_${obra.nome.replace(/[^a-z0-9]/gi, '_')}.pdf`,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { 
          scale: 2,
          useCORS: true,
          letterRendering: true,
          allowTaint: true,
          width: 794,
          windowWidth: 794
        },
        jsPDF: { 
          unit: 'mm', 
          format: 'a4', 
          orientation: 'portrait' as const
        },
        pagebreak: { mode: 'css', before: '.page-break', avoid: ['table', 'tr', '.avoid-break'] }
      };

      await generatePdfFromElement(tempDiv, opt);
      document.body.removeChild(tempDiv);
      toast.success('Relatório gerado com sucesso!');
      onOpenChange(false);
    } catch (error) {
      console.error('Erro ao gerar relatório:', error);
      toast.error('Erro ao gerar relatório');
    } finally {
      setGerando(false);
    }
  };

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5" />
            Relatório Técnico de Acompanhamento - {medicaoAtual}ª Medição
          </DialogTitle>
        </DialogHeader>

        <Tabs defaultValue="dados" className="w-full">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="dados">Dados do Relatório</TabsTrigger>
            <TabsTrigger value="fotos" className="flex items-center gap-2">
              <Camera className="h-4 w-4" />
              Anexo Fotográfico
              {fotosRelatorio.length > 0 && (
                <span className="ml-1 inline-flex items-center justify-center rounded-full bg-primary/10 text-primary text-xs font-semibold h-5 min-w-5 px-1.5">
                  {fotosRelatorio.length}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="revisao">Revisão</TabsTrigger>
          </TabsList>


          <TabsContent value="dados" className="space-y-4 mt-4">
            {/* Período + Data */}
            <div className="grid grid-cols-3 gap-4">
              <div>
                <Label htmlFor="periodoInicio">Período Início</Label>
                <Input
                  id="periodoInicio"
                  type="date"
                  value={periodoInicio}
                  onChange={(e) => setPeriodoInicio(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="periodoFim">Período Fim</Label>
                <Input
                  id="periodoFim"
                  type="date"
                  value={periodoFim}
                  onChange={(e) => setPeriodoFim(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="dataRelatorio">Data do Relatório</Label>
                <Input
                  id="dataRelatorio"
                  type="date"
                  value={dataRelatorio}
                  onChange={(e) => setDataRelatorio(e.target.value)}
                />
              </div>
            </div>

            {/* Serviços Executados */}
            <div>
              <Label htmlFor="servicosExecutados" className="text-sm font-semibold">
                5. DOS SERVIÇOS EXECUTADOS <span className="font-normal text-muted-foreground">(Preenchimento do Fiscal)</span>
              </Label>
              <Textarea
                id="servicosExecutados"
                placeholder="Descreva os serviços executados durante o período da medição..."
                value={servicosExecutados}
                onChange={(e) => setServicosExecutados(e.target.value)}
                rows={5}
                className="mt-2"
              />
              <p className="text-xs text-muted-foreground mt-1">
                Exemplo: Execução de fundações profundas, montagem de cimbramento e concretagem da laje L02...
              </p>
            </div>

            {/* Conclusão - Preview */}
            <div className="bg-muted/50 p-4 rounded-lg border">
              <div className="flex items-center gap-2 mb-2">
                <Label className="text-sm font-semibold">6. CONCLUSÃO <span className="font-normal text-muted-foreground">(gerada automaticamente)</span></Label>
                <span className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
                  <FileText className="h-3 w-3" />
                  Gerado automaticamente
                </span>
              </div>
              <p className="text-sm text-muted-foreground">
                Sendo assim, e conforme as informações expostas na tabela 3, a <strong className="text-foreground">{numeroMedicaoExtenso(medicaoAtual)}</strong> medição contratual resultou no valor de <strong className="text-foreground">{formatMoney(totais.executado)}</strong> ({formatMoneyExtenso(totais.executado)}) a ser pago à empresa <strong className="text-foreground">{obra.empresa_responsavel || '[Empresa]'}</strong>.
              </p>
            </div>

            {/* Fiscal */}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="fiscalNome">Nome do Fiscal</Label>
                <Input
                  id="fiscalNome"
                  placeholder="Ex: João da Silva"
                  value={fiscalNome}
                  onChange={(e) => setFiscalNome(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="fiscalCargo">Cargo do Fiscal</Label>
                <Input
                  id="fiscalCargo"
                  placeholder="Ex: Engenheiro Civil"
                  value={fiscalCargo}
                  onChange={(e) => setFiscalCargo(e.target.value)}
                />
              </div>
            </div>

            {/* Resumo - 4 colunas */}
            <div className="bg-muted/40 border rounded-lg p-4">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-3">Resumo da Medição</h4>
              <div className="grid grid-cols-4 gap-4">
                <div>
                  <div className="text-xs text-muted-foreground mb-1">Valor do Contrato</div>
                  <div className="font-semibold text-sm">{formatMoney(totais.contrato)}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground mb-1">Esta Medição</div>
                  <div className="font-semibold text-sm">{formatMoney(totais.executado)}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground mb-1">Acumulado</div>
                  <div className="font-semibold text-sm">{formatMoney(totais.executadoAcum)}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground mb-1">% Executado</div>
                  <div className="font-semibold text-sm text-green-700">{totais.percentual.toFixed(2)}%</div>
                </div>
              </div>
            </div>

          </TabsContent>

          <TabsContent value="fotos" className="space-y-4 mt-4">
            {/* Data da Vistoria */}
            <div className="max-w-xs">
              <Label htmlFor="dataVistoria">Data da Vistoria (Anexo 01)</Label>
              <Input
                id="dataVistoria"
                type="date"
                value={dataVistoria}
                onChange={(e) => setDataVistoria(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-6">
              {/* Coluna Esquerda */}
              <div className="space-y-4">
                {/* Upload dropzone */}
                <div className="border-2 border-dashed border-muted-foreground/25 rounded-lg p-8 text-center bg-muted/30">
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleFileUpload}
                    className="hidden"
                    id="photo-upload"
                  />
                  <label htmlFor="photo-upload" className="cursor-pointer block">
                    <Upload className="h-8 w-8 mx-auto text-muted-foreground mb-3" />
                    <p className="text-sm font-medium">
                      Arraste fotos aqui ou clique para selecionar
                    </p>
                    <p className="text-xs text-muted-foreground mt-2">
                      Formatos aceitos: JPG, PNG
                    </p>
                  </label>
                </div>

                {/* Fotos do RDO */}
                {periodoInicio && periodoFim && (
                  <div className="space-y-2">
                    <h4 className="font-semibold text-sm">
                      Fotos do RDO ({format(new Date(periodoInicio + 'T12:00:00'), 'dd/MM')} a {format(new Date(periodoFim + 'T12:00:00'), 'dd/MM')})
                    </h4>
                    {loadingRdoMedias ? (
                      <div className="flex items-center justify-center py-4">
                        <Loader2 className="h-5 w-5 animate-spin" />
                        <span className="ml-2 text-sm">Carregando fotos do RDO...</span>
                      </div>
                    ) : Object.keys(rdoMediasByDate).length === 0 ? (
                      <p className="text-sm text-muted-foreground text-center py-6">
                        Nenhuma foto encontrada
                      </p>
                    ) : (
                      <ScrollArea className="h-56 border rounded-lg p-2">
                        {Object.entries(rdoMediasByDate).map(([date, medias]) => {
                          const allSelected = medias.every(m => selectedRdoIds.has(m.id));
                          return (
                            <div key={date} className="mb-3">
                              <div className="flex items-center gap-2 mb-2">
                                <Checkbox
                                  checked={allSelected}
                                  onCheckedChange={(checked) => selectAllFromDate(date, !!checked)}
                                />
                                <span className="font-medium text-sm">
                                  {format(new Date(date + 'T12:00:00'), 'dd/MM/yyyy')} ({medias.length} fotos)
                                </span>
                              </div>
                              <div className="grid grid-cols-4 gap-2 ml-6">
                                {medias.map(media => (
                                  <div
                                    key={media.id}
                                    className={`relative cursor-pointer rounded border-2 overflow-hidden ${
                                      selectedRdoIds.has(media.id) ? 'border-primary' : 'border-transparent'
                                    }`}
                                    onClick={() => toggleRdoPhoto(media)}
                                  >
                                    <img src={media.file_url} alt="" className="w-full h-14 object-cover" />
                                    {selectedRdoIds.has(media.id) && (
                                      <div className="absolute inset-0 bg-primary/20 flex items-center justify-center">
                                        <div className="bg-primary text-primary-foreground rounded-full w-4 h-4 flex items-center justify-center text-xs">
                                          ✓
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </ScrollArea>
                    )}
                  </div>
                )}
              </div>

              {/* Coluna Direita - Fotos Selecionadas */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-semibold text-sm">
                    Fotos Selecionadas ({fotosRelatorio.length})
                  </h4>
                  {fotosRelatorio.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        fotosRelatorio.forEach(f => removeFoto(f.id));
                      }}
                      className="text-xs font-medium text-destructive hover:underline"
                    >
                      Remover todas
                    </button>
                  )}
                </div>

                {fotosRelatorio.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-8 border rounded-lg">
                    Nenhuma foto selecionada. O ANEXO 01 não será incluído no relatório.
                  </p>
                ) : (
                  <ScrollArea className="h-[420px] pr-2">
                    <div className="grid grid-cols-3 gap-3">
                      {fotosRelatorio.map((foto, index) => (
                        <div key={foto.id} className="border rounded-lg overflow-hidden bg-card">
                          <div className="relative group aspect-video bg-muted">
                            <img
                              src={foto.url}
                              alt=""
                              className="w-full h-full object-cover cursor-pointer"
                              onClick={() => setZoomImageUrl(foto.url)}
                            />
                            <button
                              type="button"
                              onClick={() => removeFoto(foto.id)}
                              className="absolute top-1 right-1 h-5 w-5 rounded-full bg-white shadow flex items-center justify-center text-destructive hover:bg-destructive hover:text-white transition"
                              title="Remover"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                          <div className="p-2 space-y-1">
                            <div className="text-xs font-semibold">{index + 1}</div>
                            <Input
                              placeholder="Sem legenda"
                              value={foto.legenda}
                              onChange={(e) => updateLegenda(foto.id, e.target.value)}
                              className="h-7 text-xs"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </ScrollArea>
                )}
              </div>
            </div>

            {/* Alerta de fotos sem legenda */}
            {fotosRelatorio.filter(f => !f.legenda?.trim()).length > 0 && (
              <div className="flex justify-center">
                <div className="inline-flex items-center gap-2 rounded-md bg-yellow-50 border border-yellow-200 px-3 py-2 text-sm text-yellow-800">
                  <span className="text-yellow-600">⚠</span>
                  {fotosRelatorio.filter(f => !f.legenda?.trim()).length} fotos sem legenda
                </div>
              </div>
            )}
          </TabsContent>

          <TabsContent value="revisao" className="space-y-6 mt-4">
            {/* Bloco Dados do Relatório */}
            {(() => {
              const dadosOk = !!(periodoInicio && periodoFim && dataRelatorio && servicosExecutados.trim() && fiscalNome.trim());
              const formatBR = (d: string) => d ? format(new Date(d + 'T12:00:00'), 'dd/MM/yyyy') : '—';
              const kFmt = (v: number) => {
                if (Math.abs(v) >= 1000) return `${(v/1000).toFixed(1)}k`;
                return v.toFixed(0);
              };
              return (
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    {dadosOk ? (
                      <CheckCircle2 className="h-5 w-5 text-green-600" />
                    ) : (
                      <AlertTriangle className="h-5 w-5 text-yellow-600" />
                    )}
                    <h3 className="font-semibold text-base">Dados do Relatório</h3>
                  </div>
                  <div className="grid grid-cols-3 gap-4 pl-7">
                    <div>
                      <div className="text-xs text-muted-foreground">Período</div>
                      <div className="font-semibold text-sm">{formatBR(periodoInicio)} a {formatBR(periodoFim)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">Data</div>
                      <div className="font-semibold text-sm">{formatBR(dataRelatorio)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">Fiscal</div>
                      <div className="font-semibold text-sm">{fiscalNome || '—'}</div>
                    </div>
                  </div>

                  <div className="pl-7 space-y-2">
                    <div className="text-sm font-semibold">Serviços Executados</div>
                    <div className="bg-muted/40 rounded-lg p-3 text-sm text-muted-foreground min-h-[52px]">
                      {servicosExecutados || <span className="italic">Não preenchido</span>}
                    </div>
                  </div>

                  <div className="pl-7 space-y-2">
                    <div className="text-sm font-semibold">Resumo Financeiro</div>
                    <div className="grid grid-cols-4 gap-3">
                      <div className="border rounded-lg p-3">
                        <div className="text-xs text-muted-foreground">Contrato</div>
                        <div className="font-bold text-lg">{kFmt(totais.contrato)}</div>
                      </div>
                      <div className="border rounded-lg p-3">
                        <div className="text-xs text-muted-foreground">Medição</div>
                        <div className="font-bold text-lg">{kFmt(totais.executado)}</div>
                      </div>
                      <div className="border rounded-lg p-3">
                        <div className="text-xs text-muted-foreground">Acumulado</div>
                        <div className="font-bold text-lg">{kFmt(totais.executadoAcum)}</div>
                      </div>
                      <div className="border rounded-lg p-3">
                        <div className="text-xs text-muted-foreground">Exec</div>
                        <div className="font-bold text-lg text-green-700">{totais.percentual.toFixed(0)}%</div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Bloco Anexo Fotográfico */}
            {(() => {
              const semLegenda = fotosRelatorio.filter(f => !f.legenda?.trim()).length;
              const anexoOk = fotosRelatorio.length > 0 && semLegenda === 0;
              return (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {anexoOk ? (
                        <CheckCircle2 className="h-5 w-5 text-green-600" />
                      ) : (
                        <AlertTriangle className="h-5 w-5 text-yellow-600" />
                      )}
                      <h3 className="font-semibold text-base">Anexo Fotográfico</h3>
                    </div>
                    {semLegenda > 0 && (
                      <span className="rounded-md bg-yellow-50 border border-yellow-200 px-2 py-1 text-xs font-medium text-yellow-800">
                        {semLegenda} Pendência{semLegenda === 1 ? '' : 's'}
                      </span>
                    )}
                  </div>
                  <div className="pl-7 flex items-center gap-3">
                    <div className="text-sm text-muted-foreground">
                      {fotosRelatorio.length} foto{fotosRelatorio.length === 1 ? '' : 's'} selecionada{fotosRelatorio.length === 1 ? '' : 's'}
                    </div>
                    <div className="flex gap-1">
                      {fotosRelatorio.slice(0, 4).map(foto => (
                        <div key={foto.id} className="w-10 h-10 rounded border overflow-hidden bg-muted">
                          <img src={foto.url} alt="" className="w-full h-full object-cover" />
                        </div>
                      ))}
                      {fotosRelatorio.length > 4 && (
                        <div className="w-10 h-10 rounded border bg-muted flex items-center justify-center text-xs font-semibold text-muted-foreground">
                          +{fotosRelatorio.length - 4}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}
          </TabsContent>
        </Tabs>



        {fotosRelatorio.length === 0 && (
          <p className="text-sm text-muted-foreground">Nenhuma foto selecionada; o pacote conterá apenas o relatório.</p>
        )}
        {etapaPacote && <p role="status" aria-live="polite" className="text-sm text-muted-foreground">Preparando pacote... {etapaPacote}</p>}
        {escolhaPacote && !gerando && (
          <div className="flex flex-wrap gap-2">
            {directoryPicker && <Button variant="outline" onClick={() => void exportarPacote('pasta')}>Escolher pasta</Button>}
            <Button variant="outline" onClick={() => void exportarPacote('zip')}>Preparar ZIP</Button>
          </div>
        )}
        {zipPronto && !gerando && (
          <Button onClick={() => {
            saveAs(zipPronto.arquivo.blob, zipPronto.arquivo.filename);
            avisarPacote(zipPronto.pacote, 'baixado');
          }}><Download className="mr-2 h-4 w-4" />Baixar ZIP</Button>
        )}
        <DialogFooter className="flex flex-wrap gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button 
            variant="secondary"
            onClick={async () => {
              setGerando(true);
              try {
                await exportarWord(wordParams());
                toast.success('Relatório Word gerado com sucesso!');
              } catch (error) {
                console.error('Erro ao gerar Word:', error);
                toast.error('Erro ao gerar relatório Word');
              } finally {
                setGerando(false);
              }
            }} 
            disabled={gerando}
          >
            {gerando ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Gerando...
              </>
            ) : (
              <>
                <FileIcon className="h-4 w-4 mr-2" />
                Exportar Word
              </>
            )}
          </Button>
          <Button
            disabled={gerando || !dadosMinimosPacote}
            title={`Relatório Word + ${fotosRelatorio.length} fotos selecionadas`}
            onClick={() => {
              setZipPronto(null);
              if (directoryPicker) setEscolhaPacote(true);
              else void exportarPacote('zip');
            }}
          >
            {gerando && etapaPacote ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
            Exportar pacote completo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    {/* Modal de Zoom da Imagem */}
    <Dialog open={!!zoomImageUrl} onOpenChange={(open) => !open && setZoomImageUrl(null)}>
      <DialogContent className="max-w-4xl max-h-[90vh]">
        <DialogHeader>
          <DialogTitle>Visualizar Foto</DialogTitle>
        </DialogHeader>
        <div className="flex items-center justify-center p-4">
          {zoomImageUrl && (
            <img
              src={zoomImageUrl}
              alt="Foto ampliada"
              className="max-w-full max-h-[70vh] object-contain rounded-lg"
            />
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setZoomImageUrl(null)}>
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}
