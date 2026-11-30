import React, { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Calendar, ChevronDown, ChevronUp, Eye, Lock, MoreVertical, Pencil, Save, Trash2, Unlock } from 'lucide-react';
import { formatarPeriodoMedicao } from '@/lib/medicaoPeriodo';
import type { MedicaoResumoItem } from './MedicaoHeaderBar';

interface MedicoesRealizadasCardProps {
  medicoes: MedicaoResumoItem[];
  medicaoAtual: number | null;
  valoresPorSequencia: Map<number, number>;
  formatCurrency: (val: number) => string;
  canEdit: boolean;
  isAdmin: boolean;
  podeReabrirMedicao: boolean;
  onVisualizar: (medicaoId: number) => void;
  onReabrir: (medicaoId: number) => void;
  onExcluir: (medicaoId: number) => void;
  onSalvar: (medicaoId: number) => void;
  onBloquear: (medicaoId: number) => void;
  onSalvarEBloquear: (medicaoId: number) => void;
}

export const MedicoesRealizadasCard: React.FC<MedicoesRealizadasCardProps> = ({
  medicoes,
  medicaoAtual,
  valoresPorSequencia,
  formatCurrency,
  canEdit,
  isAdmin,
  podeReabrirMedicao,
  onVisualizar,
  onReabrir,
  onExcluir,
  onSalvar,
  onBloquear,
  onSalvarEBloquear,
}) => {
  const [open, setOpen] = useState(false);

  return (
    <Card>
      <Collapsible open={open} onOpenChange={setOpen}>
        <CardHeader className="py-4">
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex w-full items-center justify-between text-left hover:opacity-80 transition-opacity"
            >
              <CardTitle className="text-base">
                Medições realizadas ({medicoes.length})
              </CardTitle>
              {open ? <ChevronUp className="h-5 w-5 text-muted-foreground" /> : <ChevronDown className="h-5 w-5 text-muted-foreground" />}
            </button>
          </CollapsibleTrigger>
        </CardHeader>
        <CollapsibleContent>
          <CardContent className="pt-0">
            {medicoes.length === 0 ? (
              <p className="text-sm text-muted-foreground py-2">Nenhuma medição registrada para esta obra.</p>
            ) : (
              <div className="space-y-2">
                {medicoes.map((m) => {
                  const valorMed = valoresPorSequencia.get(m.id) ?? 0;
                  const periodoFmt = formatarPeriodoMedicao(m.periodo_inicio, m.periodo_fim);
                  const dataRef = m.bloqueada ? m.dataBloqueio : m.created_at;
                  const dataStr = dataRef ? new Date(dataRef).toLocaleDateString('pt-BR') : null;
                  const ativa = m.id === medicaoAtual;

                  return (
                    <div
                      key={m.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => onVisualizar(m.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onVisualizar(m.id);
                        }
                      }}
                      className={`flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border p-3.5 transition-colors cursor-pointer ${
                        ativa ? 'border-primary/60 bg-primary/5' : 'bg-card hover:bg-muted/30'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-[160px]">
                        {m.bloqueada ? (
                          <Lock className="h-4 w-4 text-muted-foreground shrink-0" />
                        ) : (
                          <Pencil className="h-4 w-4 text-muted-foreground shrink-0" />
                        )}
                        <span className="font-semibold">{m.id}ª Medição</span>
                        {m.bloqueada ? (
                          <Badge className="bg-amber-100 text-amber-700 hover:bg-amber-100">Bloqueada</Badge>
                        ) : (
                          <Badge className="bg-green-100 text-green-700 hover:bg-green-100">Aberta</Badge>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground whitespace-nowrap">
                        <Calendar className="h-3.5 w-3.5 shrink-0" />
                        <span>Período: {periodoFmt || 'Não informado'}</span>
                      </div>

                      {dataStr && (
                        <div className="text-xs text-muted-foreground whitespace-nowrap">
                          {m.bloqueada ? 'Concluída' : 'Criada'} em {dataStr}
                        </div>
                      )}

                      <div className="ml-auto flex items-center gap-3">
                        <span className={`text-base font-bold whitespace-nowrap ${m.bloqueada ? 'text-green-700' : 'text-muted-foreground'}`}>
                          {formatCurrency(valorMed)}
                        </span>

                        <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Ações da ${m.id}ª medição`}>
                                <MoreVertical className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="min-w-[200px]">
                              <DropdownMenuItem onSelect={() => onVisualizar(m.id)}>
                                <Eye className="h-4 w-4 mr-2" />
                                Visualizar
                              </DropdownMenuItem>
                              {m.bloqueada ? (
                                <>
                                  {podeReabrirMedicao && (
                                    <DropdownMenuItem onSelect={() => onReabrir(m.id)}>
                                      <Unlock className="h-4 w-4 mr-2" />
                                      Reabrir
                                    </DropdownMenuItem>
                                  )}
                                  {canEdit && (
                                    <>
                                      <DropdownMenuSeparator />
                                      <DropdownMenuItem
                                        className="text-destructive focus:text-destructive"
                                        onSelect={() => onExcluir(m.id)}
                                      >
                                        <Trash2 className="h-4 w-4 mr-2" />
                                        Excluir
                                      </DropdownMenuItem>
                                    </>
                                  )}
                                </>
                              ) : (
                                canEdit && (
                                  <>
                                    {isAdmin ? (
                                      <DropdownMenuItem onSelect={() => onSalvarEBloquear(m.id)}>
                                        <Lock className="h-4 w-4 mr-2" />
                                        Salvar e Bloquear
                                      </DropdownMenuItem>
                                    ) : (
                                      <>
                                        <DropdownMenuItem onSelect={() => onSalvar(m.id)}>
                                          <Save className="h-4 w-4 mr-2" />
                                          Salvar
                                        </DropdownMenuItem>
                                        <DropdownMenuItem onSelect={() => onBloquear(m.id)}>
                                          <Lock className="h-4 w-4 mr-2" />
                                          Bloquear
                                        </DropdownMenuItem>
                                      </>
                                    )}
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      className="text-destructive focus:text-destructive"
                                      onSelect={() => onExcluir(m.id)}
                                    >
                                      <Trash2 className="h-4 w-4 mr-2" />
                                      Excluir
                                    </DropdownMenuItem>
                                  </>
                                )
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
};