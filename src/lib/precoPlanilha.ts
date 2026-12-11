import { derivarUnitarioBruto, totalItem, truncar2, unitarioLiquido, arredondar2 } from './precisao';

export type ReferenciaPlanilha = {
  quantidade: number;
  unitarioComBdi?: number;
  unitarioSemBdi?: number;
  bruto?: number;
  liquido?: number;
  estimado: boolean;
};
export type BasePreco = { preco: number; estimado: boolean; qtdAnterior: number; totalAnterior: number };

export function precoContratual(item: {
  valorUnitarioBruto?: number;
  quantidade: number;
  valorTotalSemDesconto: number;
  referencia?: ReferenciaPlanilha;
}) {
  const original = item.valorUnitarioBruto;
  if (original && original > 0 && Number.isFinite(original)) {
    // Legados sem proveniência: sinalizar indício, nunca substituir o preço.
    const produto = original * item.quantidade;
    const indicio =
      item.quantidade !== 0 &&
      Math.abs(original - arredondar2(original)) > 1e-8 &&
      Math.abs(produto - arredondar2(produto)) < 1e-8;
    return { preco: original, estimado: item.referencia?.estimado ?? indicio };
  }
  return { preco: derivarUnitarioBruto(item.valorTotalSemDesconto, item.quantidade), estimado: true };
}

export function calcularPrecoLinha(qtd: number, desconto: number, preco: number, base?: BasePreco) {
  const supressao = base && base.qtdAnterior > 0 && Math.abs(qtd + base.qtdAnterior) < 1e-6;
  return {
    valor_unitario_bruto: preco,
    valor_unitario: unitarioLiquido(preco, desconto),
    total: supressao ? -arredondar2(base.totalAnterior) : totalItem(qtd, preco, desconto),
  };
}

function numero(v: unknown) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  let s = String(v ?? '').replace(/R\$|\s/gi, '');
  if (!s) return undefined;
  s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  return Number.isFinite(Number(s)) ? Number(s) : undefined;
}
const normalizar = (v: unknown) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/b\.d\.i\.?/g, 'bdi')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

function colunas(rows: unknown[][], aditivo: boolean) {
  const inicio = rows.findIndex(
    (row) => row.some((c) => normalizar(c) === 'item') && row.some((c) => /^(quant|qtd)/.test(normalizar(c))),
  );
  if (inicio < 0) {
    if (!aditivo || !rows.some((r) => r.length >= 9) || rows.some((r) => normalizar(r[0]) === 'item'))
      throw Error('Confira o cabeçalho e a coluna de quantidade.');
    return {
      inicio,
      item: 0,
      codigo: 1,
      banco: 2,
      descricao: 3,
      und: 4,
      qtd: 5,
      simples: 6,
      bdi: 7,
      bruto: 8,
      liquido: 9,
      semBdi: true,
    };
  }
  const h = rows[inicio].map(normalizar);
  const pos = (re: RegExp) => h.findIndex((c) => re.test(c));
  const liquido = (c: string) => /\bliq|\bdesc(?:onto|\b)/.test(c) && !/(sem|s) desc/.test(c);
  const unit = (c: string) => /\bunit|\bvu\b|\bv u\b/.test(c) && !liquido(c);
  const com = (c: string) => /\bbdi\b/.test(c) && !/(sem|s) bdi/.test(c);
  const simples = h.findIndex((c) => unit(c) && !com(c));
  const bdi = h.findIndex((c) => unit(c) && com(c));
  const explicito = h.findIndex((c) => /total/.test(c) && /bruto|sem desc|s desc/.test(c));
  const idx = {
    inicio,
    item: pos(/^item$/),
    codigo: pos(/^codigo/),
    banco: pos(/banco/),
    descricao: pos(/descricao/),
    und: pos(/^(und|un|unid|unidade)$/),
    qtd: pos(/^(quant|qtd)/),
    simples,
    bdi,
    bruto:
      explicito >= 0 ? explicito : h.findIndex((c) => /total/.test(c) && !/contrato/.test(c) && !liquido(c)),
    liquido: h.findIndex((c) => /total/.test(c) && liquido(c)),
    semBdi: bdi >= 0 || /(sem|s) bdi/.test(h[simples] ?? ''),
  };
  if ([idx.codigo, idx.descricao, idx.und].includes(-1))
    throw Error('Confira as colunas Código, Descrição e Unidade.');
  return idx;
}

export function prepararPlanilha(
  rows: unknown[][],
  desconto: number,
  percentualBdi = 0,
  bases?: Map<string, BasePreco>,
) {
  const idx = colunas(rows, !!bases);
  const avisos: string[] = [];
  const vistos = new Set<string>();
  const corpo = rows.slice(idx.inicio + 1).filter((r) => String(r[idx.item] ?? '').trim());
  const codigos = corpo.map((r) => String(r[idx.item]).trim());
  const itens = corpo.map((r, i) => {
    const item = codigos[i];
    if (vistos.has(item)) throw Error(`Item duplicado na planilha: ${item}.`);
    vistos.add(item);
    const quantidade = numero(r[idx.qtd]);
    if (quantidade == null && String(r[idx.qtd] ?? '').trim() && r[idx.qtd] !== '-')
      throw Error(`Item ${item}: quantidade inválida.`);
    const qtd = quantidade ?? 0;
    const folha = !codigos.some((outro) => outro.startsWith(item + '.'));
    const bruto = numero(r[idx.bruto]);
    const liquido = numero(r[idx.liquido]);
    const simples = numero(r[idx.simples]);
    const comBdi = numero(r[idx.bdi]);
    const base = bases?.get(item);
    const aplicado = percentualBdi > 0 && simples > 0 && !(comBdi > 0);
    const informado =
      comBdi > 0
        ? comBdi
        : aplicado
          ? truncar2(simples * (1 + percentualBdi / 100))
          : !bases && !idx.semBdi
            ? simples
            : undefined;
    const estimado = base ? base.estimado : !(informado > 0) && !!qtd && !!bruto;
    const preco = base
      ? base.preco
      : informado > 0
        ? informado
        : estimado
          ? derivarUnitarioBruto(bruto, qtd)
          : 0;
    const referencia: ReferenciaPlanilha = {
      quantidade: qtd,
      unitarioComBdi: comBdi,
      unitarioSemBdi: idx.semBdi || aplicado || bases ? simples : undefined,
      bruto,
      liquido,
      estimado,
    };
    const valores = calcularPrecoLinha(qtd, desconto, preco, base);
    const calculado = truncar2(qtd * preco);
    if (folha && qtd) {
      if (!(preco > 0) || !Number.isFinite(preco))
        throw Error(`Item ${item}: sem preço bruto válido. Confira o unitário com BDI e o total bruto.`);
      if (estimado)
        avisos.push(
          `${item}: unitário estimado ou possivelmente reconstruído (${preco}). Confira o original.`,
        );
      if (base && informado > 0 && Math.abs(informado - preco) > 1e-9)
        avisos.push(`${item}: unitário ${informado} na planilha. Será mantido o contratual ${preco}.`);
      if (bruto != null && Math.abs(bruto - calculado) > 1e-8)
        avisos.push(`${item}: bruto informado ${bruto}, calculado ${calculado}.`);
      if (liquido != null && Math.abs(liquido - valores.total) > 1e-8)
        avisos.push(`${item}: líquido informado ${liquido}, calculado ${valores.total}.`);
    }
    const texto = (col: number) => String(r[col] ?? '').trim();
    return {
      item,
      codigo: texto(idx.codigo),
      banco: texto(idx.banco),
      descricao: texto(idx.descricao),
      und: texto(idx.und),
      quantidade: qtd,
      folha,
      valorUnitario: valores.valor_unitario,
      valorUnitarioBruto: preco,
      valorTotal: valores.total,
      valorTotalSemDesconto: aplicado ? calculado : (bruto ?? calculado),
      referencia,
    };
  });
  if (!itens.length) throw Error('Nenhum item encontrado.');
  return { itens, avisos };
}

export function confirmarPrecos(avisos: string[]) {
  for (let i = 0; i < avisos.length; i += 8) {
    if (
      !window.confirm(
        `Conferência de preços (${i + 1}–${Math.min(i + 8, avisos.length)} de ${avisos.length})\n${avisos.slice(i, i + 8).join('\n')}\n\nConfirma as referências e os totais calculados pelo SiDIF? Cancelar interrompe a operação.`,
      )
    )
      return false;
  }
  return true;
}
