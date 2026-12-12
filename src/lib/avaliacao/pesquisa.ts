import type { Atributo, VarStatus } from "./variaveis";
export type Linha = Record<string, string> & { id: string };
export type Campo = {
  key: string;
  name: string;
  kind?: "num" | "money" | "date" | "url" | "bool" | "status" | "area";
  options?: string[];
  secondary?: boolean;
  attr?: string;
  code?: string;
  variable?: string;
  required?: boolean;
  locked?: boolean;
};
export const norm = (s: unknown) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
export const fixos: Campo[] = [
  { key: "tipo_imovel", name: "Tipo", required: true },
  { key: "endereco", name: "Endereço" },
  { key: "municipio_nome", name: "Município", required: true },
  { key: "uf", name: "UF", required: true },
  { key: "area_construida", name: "Área construída (m²)", kind: "area" },
  { key: "area_terreno", name: "Área terreno (m²)", kind: "area" },
  { key: "valor_utilizado", name: "Valor (R$)", kind: "money", required: true },
  {
    key: "natureza_dado",
    name: "Natureza",
    options: [
      "OFERTA",
      "NEGOCIACAO",
      "CONTRATO_PRIVADO",
      "CONTRATO_PUBLICO",
      "OUTRO",
    ],
    required: true,
  },
  {
    key: "tipo_negocio",
    name: "Negócio",
    options: ["LOCACAO", "VENDA"],
    required: true,
    locked: true,
  },
  { key: "data_observacao", name: "Data coleta", kind: "date" },
  ...[
    "numero",
    "complemento",
    "bairro",
    "cep",
    "contato",
    "telefone",
    "url_anuncio",
    "anuncio_id",
    "maps_url",
  ].map((key, i): Campo => ({
    key,
    name: [
      "Número",
      "Complemento",
      "Bairro",
      "CEP",
      "Contato",
      "Telefone",
      "Link anúncio",
      "ID anúncio",
      "Maps",
    ][i],
    secondary: true,
    locked: ["telefone", "maps_url"].includes(key),
    kind: key.includes("url") ? "url" : undefined,
  })),
];
export function camposPesquisa(
  vars: VarStatus[],
  attrs: Atributo[],
  banco = false,
) {
  const out = [...fixos];
  function add(
    key: string,
    name: string,
    dt: string,
    options?: string[],
    attr?: string,
    code?: string,
    variable?: string,
  ) {
    const kind: Campo["kind"] =
      dt === "BOOL"
        ? "bool"
        : dt === "STATUS"
          ? "status"
          : dt === "NUMERIC"
            ? "num"
            : undefined;
    out.push({
      key,
      name,
      kind,
      options:
        kind === "status"
          ? ["Sim", "Não", "Não verificado"]
          : kind === "bool"
            ? ["Sim", "Não"]
            : options,
      attr,
      code,
      variable,
    });
  }
  for (const v of vars) {
    if (
      (v.fonte !== "ATRIBUTO" && v.fonte !== "MANUAL") ||
      v.atributo_codigo === "DISTANCIA_POLO" ||
      (banco && !v.atributo_id)
    )
      continue;
    add(
      v.id,
      v.nome + (v.unidade ? ` (${v.unidade})` : ""),
      v.data_type || (v.tipo_variavel === "DICOTOMICA" ? "BOOL" : "NUMERIC"),
      v.opcoes ?? undefined,
      v.atributo_id ?? undefined,
      v.atributo_codigo ?? undefined,
      v.id,
    );
  }
  for (const a of attrs)
    if (
      !out.some((c) => c.attr === a.id) &&
      ["TEM_ESTACIONAMENTO", "BANHEIROS"].includes(a.codigo)
    )
      add(a.id, a.nome, a.data_type, a.opcoes ?? undefined, a.id, a.codigo);
  return out;
}
const aliases: Record<string, string> = {
  tipologia: "tipo_imovel",
  tipodeimovel: "tipo_imovel",
  tipoimovel: "tipo_imovel",
  logradouro: "endereco",
  cidade: "municipio_nome",
  estado: "uf",
  areaconstruida: "area_construida",
  areadoterreno: "area_terreno",
  areaterreno: "area_terreno",
  valor: "valor_utilizado",
  valordelocacao: "valor_utilizado",
  valordevenda: "valor_utilizado",
  aluguel: "valor_utilizado",
  locacao: "valor_utilizado",
  valorutilizado: "valor_utilizado",
  naturezadodado: "natureza_dado",
  datadecoleta: "data_observacao",
  data: "data_observacao",
  celular: "telefone",
  informante: "contato",
  googlemaps: "maps_url",
  link: "url_anuncio",
  anuncio: "url_anuncio",
  url: "url_anuncio",
};
export function sugerir(header: string, cs: Campo[], mixed = false) {
  const h = norm(header);
  if (!h) return "";
  if (h === "tipo" && mixed) return "misto";
  if (["area", "aream2"].includes(h)) return "area";
  if (["vagasdeestacionamento", "estacionamento"].includes(h))
    return cs.find((c) => c.code === "TEM_ESTACIONAMENTO")?.key || "";
  if (h.includes("distancia") && h.includes("forum"))
    return (
      cs.find(
        (c) =>
          c.variable &&
          !c.attr &&
          norm(c.name).includes("forum") &&
          norm(c.name).endsWith("km"),
      )?.key || ""
    );
  const matches = cs.filter(
    (c) =>
      norm(c.name) === h ||
      norm(c.name.replace(/\s*\([^)]*\)$/, "")) === h ||
      norm(c.key) === h,
  );
  return matches.length === 1 ? matches[0].key : aliases[h] || "";
}
export function mapear(cells: string[], map: string[], id: string) {
  const r: Linha = { id };
  map.forEach((k, j) => {
    const s = cells[j]?.trim() || "";
    if (k)
      r[
        k === "misto"
          ? /^(?:[a-z]+:|www\.)/i.test(s)
            ? "url_anuncio"
            : "tipo_imovel"
          : k
      ] = s;
  });
  return r;
}
export function decimal(raw: string) {
  let s = raw.trim().replace(/^R\$\s*/i, "");
  if (!s) return null;
  if (/^\d{1,3}(\.\d{3})+,\d+$/.test(s)) s = s.replace(/\./g, "");
  if (!/^\d+(?:[.,]\d+)?$/.test(s)) return NaN;
  return Number(s.replace(",", "."));
}
export function normal(c: Campo, s: string) {
  s = String(s ?? "").trim();
  if (!s) return "";
  if (c.kind === "bool" || c.kind === "status") {
    if (["sim", "true", "1", "possui"].includes(norm(s))) return "Sim";
    if (["nao", "false", "0", "naopossui"].includes(norm(s))) return "Não";
  }
  if (c.options) return c.options.find((x) => norm(x) === norm(s)) ?? s;
  if (c.kind === "date")
    return s.replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, "$3-$2-$1");
  if (c.key === "uf") return s.toUpperCase();
  return s;
}
export function erro(c: Campo, s: string, strict = true) {
  s = normal(c, s);
  if (!s) return strict && c.required ? "obrigatório" : "";
  if (s === "⚠ sem resultado") return "fórmula sem resultado";
  if (c.options && !c.options.includes(s))
    return `use ${c.options.join(" / ")}`;
  if (["area", "money", "num"].includes(c.kind)) {
    const n = decimal(s);
    if (
      n === null ||
      !Number.isFinite(n) ||
      n < 0 ||
      (c.kind !== "num" && n === 0)
    )
      return "número inválido";
    if (c.kind !== "num" && Number(n.toFixed(2)) !== n)
      return "máximo de duas casas";
    if (["BANHEIROS", "VAGAS"].includes(c.code) && !Number.isInteger(n))
      return "use um inteiro";
  }
  if (c.kind === "url") {
    try {
      if (!/^https?:\/\/\S+$/i.test(s) || !new URL(s).hostname)
        return "use http ou https";
    } catch {
      return "link inválido";
    }
  }
  if (c.kind === "date") {
    const [y, m, d] = s.split("-").map(Number),
      dt = new Date(y, m - 1, d);
    if (
      !/^\d{4}-\d\d-\d\d$/.test(s) ||
      dt.getFullYear() !== y ||
      dt.getMonth() + 1 !== m ||
      dt.getDate() !== d
    )
      return "use DD/MM/AAAA";
  }
  if (c.key === "cep" && !/^\d{5}-?\d{3}$/.test(s)) return "CEP inválido";
  if (c.key === "tipo_imovel" && /^(?:[a-z]+:|www\.)/i.test(s))
    return "confirme a tipologia";
  return "";
}
export function valor(c: Campo, s: string) {
  s = normal(c, s);
  if (!s) return null;
  if (c.kind === "bool") return c.attr ? s === "Sim" : Number(s === "Sim");
  if (c.kind === "status")
    return s === "Sim"
      ? "POSSUI"
      : s === "Não verificado"
        ? "NAO_VERIFICADO"
        : "NAO_POSSUI";
  return ["area", "money", "num"].includes(c.kind) ? decimal(s) : s;
}
export function payload(r: Linha, cs: Campo[], ibge: string) {
  const atributos = {},
    manuais = {};
  const p: Record<string, unknown> = {
    municipio_ibge: ibge,
    atributos,
    manuais,
  };
  for (const c of cs) {
    const v = valor(c, r[c.key]);
    if (v == null) continue;
    if (c.attr) atributos[c.attr] = v;
    else if (c.variable) manuais[c.variable] = v;
    else p[c.key] = v;
  }
  return p;
}
// Sugestão conservadora, apenas dentro do mesmo município. Nunca escolhe o cadastro.
export function chaveAproximada(r: Record<string, any>) {
  if (!r.municipio_ibge || !r.endereco) return "";
  const rua = norm(
    r.endereco
      .toLowerCase()
      .replace(/^(rua|r|avenida|av|travessa|tv)\.?\s+/, "")
      .replace(/\b(dos|das|de|da|do)\b/g, " "),
  );
  return rua.length >= 5
    ? `s:${r.municipio_ibge}:${rua}:${norm(r.numero)}`
    : "";
}
export function chaves(r: Record<string, any>) {
  return [
    r.endereco && r.municipio_ibge
      ? "e:" +
        r.municipio_ibge +
        ":" +
        norm([r.endereco, r.numero, r.complemento].join(" "))
      : "",
    chaveAproximada(r),
    r.anuncio_id ? "i:" + norm(r.anuncio_id) : "",
    r.url_anuncio ? "l:" + r.url_anuncio.trim().replace(/\/$/, "") : "",
  ].filter(Boolean);
}
export function colar(
  rows: Linha[],
  keys: string[],
  start: number,
  col: number,
  text: string,
) {
  const next = rows.slice();
  text
    .replace(/\r/g, "")
    .replace(/\n$/, "")
    .split("\n")
    .forEach((line, i) => {
      if (!next[start + i]) return;
      const r = { ...next[start + i] };
      line.split("\t").forEach((v, j) => {
        if (keys[col + j]) r[keys[col + j]] = v.trim();
      });
      next[start + i] = r;
    });
  return next;
}
