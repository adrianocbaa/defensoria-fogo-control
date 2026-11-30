import { useState, useEffect, useMemo } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AlertTriangle, Calendar } from 'lucide-react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import {
  formatarPeriodoMedicao,
  obterUltimaMedicao,
  sugerirProximoPeriodoInicio,
  verificarSobreposicaoPeriodo,
  type MedicaoPeriodoRef,
} from '@/lib/medicaoPeriodo';

export interface NovaMedicaoData {
  periodo_inicio: string;
  periodo_fim: string;
  data_vistoria: string;
  data_relatorio: string;
}

interface NovaMedicaoDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  proximaSequencia: number;
  medicoesExistentes?: MedicaoPeriodoRef[];
  onConfirm: (data: NovaMedicaoData) => Promise<void> | void;
}

export function NovaMedicaoDialog({
  open,
  onOpenChange,
  proximaSequencia,
  medicoesExistentes = [],
  onConfirm,
}: NovaMedicaoDialogProps) {
  const [periodoInicio, setPeriodoInicio] = useState('');
  const [periodoFim, setPeriodoFim] = useState('');
  const [dataVistoria, setDataVistoria] = useState('');
  const [dataRelatorio, setDataRelatorio] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [saving, setSaving] = useState(false);

  const ultimaMedicao = useMemo(() => obterUltimaMedicao(medicoesExistentes), [medicoesExistentes]);
  const ultimoPeriodoTexto = useMemo(
    () => formatarPeriodoMedicao(ultimaMedicao?.periodo_inicio, ultimaMedicao?.periodo_fim),
    [ultimaMedicao]
  );

  useEffect(() => {
    if (open) {
      setPeriodoInicio(sugerirProximoPeriodoInicio(medicoesExistentes));
      setPeriodoFim('');
      setDataVistoria('');
      setDataRelatorio(format(new Date(), 'yyyy-MM-dd'));
    }
  }, [open, medicoesExistentes]);

  const sobreposicao = useMemo(
    () => verificarSobreposicaoPeriodo(periodoInicio, periodoFim, medicoesExistentes),
    [periodoInicio, periodoFim, medicoesExistentes]
  );

  const handleConfirm = async () => {
    if (!periodoInicio || !periodoFim || !dataVistoria || !dataRelatorio) {
      toast.error('Preencha todas as datas para criar a medição.');
      return;
    }
    if (periodoFim < periodoInicio) {
      toast.error('A data final do período deve ser igual ou posterior à data inicial.');
      return;
    }
    const conflito = verificarSobreposicaoPeriodo(periodoInicio, periodoFim, medicoesExistentes);
    if (conflito) {
      toast.error(conflito.mensagem);
      return;
    }
    setSaving(true);
    try {
      await onConfirm({
        periodo_inicio: periodoInicio,
        periodo_fim: periodoFim,
        data_vistoria: dataVistoria,
        data_relatorio: dataRelatorio,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Nova Medição ({proximaSequencia}ª)</DialogTitle>
          <DialogDescription>
            Informe as datas referentes a esta medição. Esses valores serão usados automaticamente ao gerar o relatório técnico.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {ultimaMedicao && ultimoPeriodoTexto && (
            <div className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              <Calendar className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span>
                Última medição ({ultimaMedicao.id}ª): período{' '}
                <strong className="font-medium text-foreground">{ultimoPeriodoTexto}</strong>
              </span>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="nova-medicao-inicio">Período Início *</Label>
              <Input
                id="nova-medicao-inicio"
                type="date"
                value={periodoInicio}
                onChange={(e) => setPeriodoInicio(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nova-medicao-fim">Período Fim *</Label>
              <Input
                id="nova-medicao-fim"
                type="date"
                value={periodoFim}
                onChange={(e) => setPeriodoFim(e.target.value)}
              />
            </div>
          </div>
          {sobreposicao && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{sobreposicao.mensagem}</span>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="nova-medicao-vistoria">Data da Vistoria *</Label>
            <Input
              id="nova-medicao-vistoria"
              type="date"
              value={dataVistoria}
              onChange={(e) => setDataVistoria(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="nova-medicao-relatorio">Data do Relatório *</Label>
            <Input
              id="nova-medicao-relatorio"
              type="date"
              value={dataRelatorio}
              onChange={(e) => setDataRelatorio(e.target.value)}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={handleConfirm} disabled={saving || Boolean(sobreposicao)}>
            {saving ? 'Criando...' : 'Criar Medição'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
