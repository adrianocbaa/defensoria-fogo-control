export interface MedicaoPeriodoRef {
  id: number;
  periodo_inicio?: string | null;
  periodo_fim?: string | null;
}

export interface SobreposicaoPeriodo {
  medicaoId: number;
  periodoInicio: string;
  periodoFim: string;
  mensagem: string;
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseDateOnly(iso?: string | null): Date | null {
  if (!iso) return null;
  const match = ISO_DATE_RE.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return date;
}

export function formatDateOnly(date: Date): string {
  const y = String(date.getFullYear()).padStart(4, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatarDataBR(iso?: string | null): string {
  const date = parseDateOnly(iso);
  if (!date) return '';
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = String(date.getFullYear()).padStart(4, '0');
  return `${d}/${m}/${y}`;
}

export function formatarPeriodoMedicao(inicio?: string | null, fim?: string | null): string {
  const ini = formatarDataBR(inicio);
  const end = formatarDataBR(fim);
  if (ini && end) return `${ini} a ${end}`;
  if (ini) return `a partir de ${ini}`;
  if (end) return `até ${end}`;
  return '';
}

export function obterUltimaMedicao<T extends MedicaoPeriodoRef>(medicoes: T[]): T | null {
  if (!medicoes.length) return null;
  return medicoes.reduce((latest, curr) => (curr.id > latest.id ? curr : latest), medicoes[0]);
}

export function sugerirProximoPeriodoInicio(medicoes: MedicaoPeriodoRef[]): string {
  const ultima = obterUltimaMedicao(medicoes);
  const referencia = ultima?.periodo_fim
    ? ultima
    : [...medicoes].sort((a, b) => b.id - a.id).find((m) => Boolean(parseDateOnly(m.periodo_fim)));
  const fimDate = parseDateOnly(referencia?.periodo_fim);
  if (!fimDate) return '';
  const proximoDia = new Date(fimDate.getFullYear(), fimDate.getMonth(), fimDate.getDate() + 1);
  return formatDateOnly(proximoDia);
}

export function verificarSobreposicaoPeriodo(
  inicio: string,
  fim: string,
  medicoesExistentes: MedicaoPeriodoRef[],
  ignorarMedicaoId?: number
): SobreposicaoPeriodo | null {
  if (!parseDateOnly(inicio) || !parseDateOnly(fim) || fim < inicio) return null;

  const ordenadas = [...medicoesExistentes].sort((a, b) => a.id - b.id);
  for (const m of ordenadas) {
    if (ignorarMedicaoId != null && m.id === ignorarMedicaoId) continue;
    if (!m.periodo_inicio || !m.periodo_fim) continue;
    if (!parseDateOnly(m.periodo_inicio) || !parseDateOnly(m.periodo_fim)) continue;
    if (inicio <= m.periodo_fim && m.periodo_inicio <= fim) {
      const periodoFmt = formatarPeriodoMedicao(m.periodo_inicio, m.periodo_fim);
      return {
        medicaoId: m.id,
        periodoInicio: m.periodo_inicio,
        periodoFim: m.periodo_fim,
        mensagem: `Este período se sobrepõe à ${m.id}ª medição (${periodoFmt}). Revise as datas.`,
      };
    }
  }
  return null;
}

export function formatarVigenciaAditivo(sequencia?: number | null): string {
  if (sequencia == null) return '';
  if (sequencia === 0) return 'Antes da 1ª medição';
  return `a partir da ${sequencia}ª medição`;
}