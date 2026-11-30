import React, { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Check, ChevronDown, ChevronUp, Eye, EyeOff, MoreVertical, Pencil, Plus, Save, Trash2, Upload } from 'lucide-react';
import { formatarVigenciaAditivo } from '@/lib/medicaoPeriodo';

export interface AditivoResumoItem {
  id: number;
  nome: string;
  sequencia?: number;
  bloqueada?: boolean;
}

interface AditivosContratoCardProps {
  aditivos: AditivoResumoItem[];
  mostrarAditivos: boolean;
  onToggleMostrarAditivos: () => void;
  canEdit: boolean;
  onNovoAditivo: () => void;
  onEditarAditivo: (aditivoId: number) => void;
  onReimportarPlanilha: (aditivoId: number) => void;
  onSalvarAditivo: (aditivoId: number) => void;
  onPublicarAditivo: (aditivoId: number) => void;
  onExcluirAditivo: (aditivoId: number) => void;
}

export const AditivosContratoCard: React.FC<AditivosContratoCardProps> = ({
  aditivos,
  mostrarAditivos,
  onToggleMostrarAditivos,
  canEdit,
  onNovoAditivo,
  onEditarAditivo,
  onReimportarPlanilha,
  onSalvarAditivo,
  onPublicarAditivo,
  onExcluirAditivo,
}) => {
  const [open, setOpen] = useState(false);

  return (
    <Card>
      <Collapsible open={open} onOpenChange={setOpen}>
        <CardHeader className="py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="flex items-center gap-2 text-left hover:opacity-80 transition-opacity"
              >
                <CardTitle className="text-base">
                  Aditivos do contrato ({aditivos.length})
                </CardTitle>
                {open ? <ChevronUp className="h-5 w-5 text-muted-foreground" /> : <ChevronDown className="h-5 w-5 text-muted-foreground" />}
              </button>
            </CollapsibleTrigger>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={onToggleMostrarAditivos}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                {mostrarAditivos ? <EyeOff className="h-3.5 w-3.5 mr-1.5" /> : <Eye className="h-3.5 w-3.5 mr-1.5" />}
                {mostrarAditivos ? 'Ocultar na planilha' : 'Mostrar na planilha'}
              </Button>
              {canEdit && (
                <Button size="sm" variant="outline" onClick={onNovoAditivo}>
                  <Plus className="h-4 w-4 mr-1" />
                  Novo Aditivo
                </Button>
              )}
            </div>
          </div>
        </CardHeader>
        <CollapsibleContent>
          <CardContent className="pt-0">
            {aditivos.length === 0 ? (
              <p className="text-sm text-muted-foreground py-2">Nenhum aditivo registrado para esta obra.</p>
            ) : (
              <div className="space-y-2">
                {aditivos.map((a) => {
                  const vigencia = formatarVigenciaAditivo(a.sequencia);
                  return (
                    <div
                      key={a.id}
                      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-card p-3.5 hover:bg-muted/30 transition-colors"
                    >
                      <span className="font-bold uppercase tracking-wide">{a.nome}</span>
                      {a.bloqueada ? (
                        <Badge className="bg-green-100 text-green-700 hover:bg-green-100">Publicado</Badge>
                      ) : (
                        <Badge variant="secondary">Rascunho</Badge>
                      )}
                      {vigencia && (
                        <span className="text-xs text-muted-foreground whitespace-nowrap">
                          Vigência: {vigencia}
                        </span>
                      )}

                      {canEdit && (
                        <div className="ml-auto">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Ações de ${a.nome}`}>
                                <MoreVertical className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="min-w-[210px]">
                              {a.bloqueada ? (
                                <>
                                  <DropdownMenuItem onSelect={() => onEditarAditivo(a.id)}>
                                    <Pencil className="h-4 w-4 mr-2" />
                                    Reabrir / Editar
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    className="text-destructive focus:text-destructive"
                                    onSelect={() => onExcluirAditivo(a.id)}
                                  >
                                    <Trash2 className="h-4 w-4 mr-2" />
                                    Excluir
                                  </DropdownMenuItem>
                                </>
                              ) : (
                                <>
                                  <DropdownMenuItem onSelect={() => onReimportarPlanilha(a.id)}>
                                    <Upload className="h-4 w-4 mr-2" />
                                    Importar / Reimportar planilha
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onSelect={() => onSalvarAditivo(a.id)}>
                                    <Save className="h-4 w-4 mr-2" />
                                    Salvar rascunho
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onSelect={() => onPublicarAditivo(a.id)}>
                                    <Check className="h-4 w-4 mr-2" />
                                    Publicar / Bloquear
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    className="text-destructive focus:text-destructive"
                                    onSelect={() => onExcluirAditivo(a.id)}
                                  >
                                    <Trash2 className="h-4 w-4 mr-2" />
                                    Excluir
                                  </DropdownMenuItem>
                                </>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      )}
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