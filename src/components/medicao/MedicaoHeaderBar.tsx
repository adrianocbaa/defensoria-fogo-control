import React from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Calendar, FileText, Lock, MoreVertical, Pencil, Plus, Save, Trash2, Unlock } from 'lucide-react';
import { formatarDataBR, formatarPeriodoMedicao } from '@/lib/medicaoPeriodo';

export interface MedicaoResumoItem {
  id: number;
  nome: string;
  bloqueada?: boolean;
  dataBloqueio?: string;
  usuarioBloqueio?: string;
  created_at?: string;
  periodo_inicio?: string | null;
  periodo_fim?: string | null;
  data_vistoria?: string | null;
  data_relatorio?: string | null;
}

interface MedicaoHeaderBarProps {
  medicoes: MedicaoResumoItem[];
  medicaoAtual: number | null;
  onSelectMedicao: (medicaoId: number) => void;
  canEdit: boolean;
  isAdmin: boolean;
  podeReabrirMedicao: boolean;
  onNovaMedicao: () => void;
  onNovoAditivo: () => void;
  onAbrirRelatorio: () => void;
  onReabrirMedicao: (medicaoId: number) => void;
  onExcluirMedicao: (medicaoId: number) => void;
  onAjustarValores: () => void;
  onSalvarMedicao: (medicaoId: number) => void;
  onBloquearMedicao: (medicaoId: number) => void;
  onSalvarEBloquearMedicao: (medicaoId: number) => void;
}

export const MedicaoHeaderBar: React.FC<MedicaoHeaderBarProps> = ({
  medicoes,
  medicaoAtual,
  onSelectMedicao,
  canEdit,
  isAdmin,
  podeReabrirMedicao,
  onNovaMedicao,
  onNovoAditivo,
  onAbrirRelatorio,
  onReabrirMedicao,
  onExcluirMedicao,
  onAjustarValores,
  onSalvarMedicao,
  onBloquearMedicao,
  onSalvarEBloquearMedicao,
}) => {
  const medObj = medicaoAtual != null ? medicoes.find((m) => m.id === medicaoAtual) ?? null : null;
  const bloqueadaEm = medObj?.dataBloqueio ? new Date(medObj.dataBloqueio).toLocaleDateString('pt-BR') : null;
  const periodoTexto = formatarPeriodoMedicao(medObj?.periodo_inicio, medObj?.periodo_fim);
  const dataVistoriaFmt = formatarDataBR(medObj?.data_vistoria);
  const dataRelatorioFmt = formatarDataBR(medObj?.data_relatorio);
  const temDetalhesDatas = Boolean(dataVistoriaFmt || dataRelatorioFmt);

  return (
    <div className="space-y-3">
      {medObj?.bloqueada && (
        <div className="flex items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900">
          <Lock className="h-4 w-4 text-amber-600 shrink-0" />
          <p className="text-sm font-medium">
            Esta medição está bloqueada. Os valores foram congelados
            {bloqueadaEm ? ` em ${bloqueadaEm}` : ''}
            {medObj.usuarioBloqueio ? ` por ${medObj.usuarioBloqueio}` : ''}.
          </p>
        </div>
      )}

      <div className="flex flex-col gap-3 rounded-lg border bg-card p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col gap-1.5 min-w-0">
          {medObj ? (
            <>
              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  aria-label="Selecionar medição"
                  className="text-lg font-bold bg-transparent border-0 focus:outline-none cursor-pointer pr-2"
                  value={medObj.id}
                  onChange={(e) => onSelectMedicao(Number(e.target.value))}
                >
                  {medicoes.map((m) => (
                    <option key={m.id} value={m.id}>{m.nome}</option>
                  ))}
                </select>
                {medObj.bloqueada ? (
                  <Badge className="bg-amber-100 text-amber-700 hover:bg-amber-100">
                    <Lock className="h-3 w-3 mr-1" /> Bloqueada
                  </Badge>
                ) : (
                  <Badge className="bg-green-100 text-green-700 hover:bg-green-100">Aberta</Badge>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                <TooltipProvider delayDuration={200}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap cursor-default">
                        <Calendar className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          Período medido:{' '}
                          <strong className="font-medium text-foreground">
                            {periodoTexto || 'Não informado'}
                          </strong>
                        </span>
                      </span>
                    </TooltipTrigger>
                    {temDetalhesDatas && (
                      <TooltipContent side="bottom" align="start" className="text-xs space-y-1">
                        {dataVistoriaFmt && <div>Data da vistoria: <strong>{dataVistoriaFmt}</strong></div>}
                        {dataRelatorioFmt && <div>Data do relatório: <strong>{dataRelatorioFmt}</strong></div>}
                      </TooltipContent>
                    )}
                  </Tooltip>
                </TooltipProvider>
                {temDetalhesDatas && (
                  <span className="hidden xl:inline text-xs text-muted-foreground whitespace-nowrap">
                    {[
                      dataVistoriaFmt ? `Vistoria: ${dataVistoriaFmt}` : null,
                      dataRelatorioFmt ? `Relatório: ${dataRelatorioFmt}` : null,
                    ].filter(Boolean).join(' · ')}
                  </span>
                )}
              </div>
            </>
          ) : (
            <div className="text-sm text-muted-foreground">
              Nenhuma medição criada ainda. Crie a 1ª medição para começar.
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
          {canEdit && (
            <>
              <Button
                size="sm"
                onClick={onNovaMedicao}
                className="bg-green-600 hover:bg-green-700 text-white"
              >
                <Plus className="h-4 w-4 mr-1" />
                Nova Medição
              </Button>
              <Button size="sm" variant="outline" onClick={onNovoAditivo}>
                <Plus className="h-4 w-4 mr-1" />
                Novo Aditivo
              </Button>
            </>
          )}

          {medObj && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" className="h-9 w-9" aria-label="Mais ações da medição">
                  <MoreVertical className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-[210px]">
                {!medObj.bloqueada && canEdit && (
                  <>
                    {isAdmin ? (
                      <DropdownMenuItem onSelect={() => onSalvarEBloquearMedicao(medObj.id)}>
                        <Lock className="h-4 w-4 mr-2" />
                        Salvar e Bloquear
                      </DropdownMenuItem>
                    ) : (
                      <>
                        <DropdownMenuItem onSelect={() => onSalvarMedicao(medObj.id)}>
                          <Save className="h-4 w-4 mr-2" />
                          Salvar medição
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => onBloquearMedicao(medObj.id)}>
                          <Lock className="h-4 w-4 mr-2" />
                          Bloquear medição
                        </DropdownMenuItem>
                      </>
                    )}
                    <DropdownMenuSeparator />
                  </>
                )}

                <DropdownMenuItem onSelect={onAbrirRelatorio}>
                  <FileText className="h-4 w-4 mr-2" />
                  Relatório da medição
                </DropdownMenuItem>

                {medObj.bloqueada && podeReabrirMedicao && (
                  <DropdownMenuItem onSelect={() => onReabrirMedicao(medObj.id)}>
                    <Unlock className="h-4 w-4 mr-2" />
                    Reabrir / Desbloquear
                  </DropdownMenuItem>
                )}

                {medObj.bloqueada && isAdmin && (
                  <DropdownMenuItem onSelect={onAjustarValores}>
                    <Pencil className="h-4 w-4 mr-2" />
                    Ajustar valores
                  </DropdownMenuItem>
                )}

                {canEdit && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="text-destructive focus:text-destructive"
                      onSelect={() => onExcluirMedicao(medObj.id)}
                    >
                      <Trash2 className="h-4 w-4 mr-2" />
                      Excluir medição
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
    </div>
  );
};