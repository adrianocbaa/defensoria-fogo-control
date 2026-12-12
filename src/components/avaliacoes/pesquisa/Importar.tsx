import { useState, useMemo } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { db, rpc } from "@/lib/avaliacao/api";
import { avalErrorMessage } from "@/lib/avaliacao/errors";
import { municipiosDaUf } from "@/lib/municipios";
import { fetchAllPaged } from "@/lib/supabasePaged";
import {
  camposPesquisa,
  mapear,
  sugerir,
  norm,
  erro,
  chaves,
  payload,
  type Linha,
  type Campo,
} from "@/lib/avaliacao/pesquisa";
import { abrirExcel, baixar } from "@/lib/avaliacao/pesquisaExcel";
import type {
  NovaVariavel,
  VarStatus,
  Atributo,
} from "@/lib/avaliacao/variaveis";
import { useAvalQuery, type AvaliacaoCtx } from "../useAvaliacao";
import { useVariaveisStatus } from "../VariaveisShared";
import { VariaveisBlock } from "../blocks/VariaveisBlock";
import { Grade, control, useProtecao } from "./Grade";
export function useCatalogo(id: string) {
  return useAvalQuery(id, "campos-coleta", async () => {
    const { data, error } = await db
      .from("atributos_imobiliarios")
      .select("*")
      .eq("ativo", true)
      .limit(10000);
    if (error) throw error;
    return data as Atributo[];
  });
}
export const cidade = (r: Linha) =>
  municipiosDaUf(r.uf).find((m) => norm(m.nome) === norm(r.municipio_nome));
const blank = (i: number): Linha => ({
  id: String(i + 1),
  tipo_negocio: "LOCACAO",
});
type Nova = { id: string; inativa?: string; config: NovaVariavel };
export function Importar({
  ctx,
  modo,
  close,
}: {
  ctx: AvaliacaoCtx;
  modo: "banco" | "avaliacao" | "manual";
  close: () => void;
}) {
  const av = ctx.avaliacao.data!,
    manual = modo === "manual";
  const [bank, setBank] = useState(modo === "banco"),
    [stage, setStage] = useState(manual ? 2 : 0),
    [busy, setBusy] = useState(false),
    [add, setAdd] = useState(false);
  const [books, setBooks] = useState<Awaited<ReturnType<typeof abrirExcel>>>(
      [],
    ),
    [sheet, setSheet] = useState(0),
    [head, setHead] = useState(1),
    [custom, setCustom] = useState<Record<number, string>>({}),
    [defaults, setDefaults] = useState<Linha>({ id: "" }),
    [rows, setRows] = useState<Linha[]>(manual ? [blank(0)] : []),
    [news, setNews] = useState<Nova[]>([]),
    [result, setResult] = useState<Record<string, string>>({});
  const attrs = useCatalogo(av.id),
    st = useVariaveisStatus(av.id);
  const started = Object.keys(result).length > 0;
  useProtecao(stage !== 4 && (!!rows.length || !!books.length));
  const cs = useMemo(
    () =>
      camposPesquisa(
        [
          ...(st.data?.variaveis || []),
          ...news
            .filter((n) => !st.data?.variaveis.some((v) => v.id === n.id))
            .map((n) => {
              const a = attrs.data?.find((a) => a.id === n.config.atributo_id);
              return {
                ...n.config,
                id: n.id,
                fonte: a ? "ATRIBUTO" : "MANUAL",
                atributo_codigo: a?.codigo,
                data_type: a?.data_type,
                opcoes: a?.opcoes,
              } as VarStatus;
            }),
        ],
        attrs.data || [],
        bank,
      ),
    [st.data, attrs.data, news, bank],
  );
  const catalog = useAvalQuery(
    av.id,
    "duplicatas-planilha",
    async () =>
      fetchAllPaged((from, to) =>
        db
          .from("imoveis")
          .select(
            "id,endereco,numero,complemento,municipio_ibge,municipio_nome,anuncio_url,anuncio_id,dados_mercado(id,anuncio_id,url_anuncio,valor_utilizado,data_observacao)",
          )
          .eq("organization_id", av.organization_id)
          .order("id")
          .range(from, to),
      ),
    stage >= 2,
  );
  const cells = books[sheet]?.cells || [],
    headers = Array.from(cells[head - 1] || [], (x) => x || "");
  const mapping = headers.map(
    (h, j) =>
      custom[j] ??
      cs.find(
        (c) =>
          c.key === books[sheet]?.ids[`${head}:${j + 1}`] &&
          !norm(h).includes("forum"),
      )?.key ??
      sugerir(
        h,
        cs,
        cells.some((r) => /^https?:/i.test(r?.[j]?.trim())),
      ),
  );
  const mixed = mapping.includes("area");
  const abrir = async (file: File) => {
    setBusy(true);
    setBooks([]);
    setNews([]);
    setRows([]);
    setDefaults({ id: "" });
    try {
      const wb = await abrirExcel(await file.arrayBuffer());
      setBooks(wb);
      setSheet(0);
      setHead(1);
      setCustom({});
    } catch {
      toast.error(
        "Não foi possível ler. Use XLSX com até 12 MB, 5.000 linhas e 180 colunas por aba.",
      );
    } finally {
      setBusy(false);
    }
  };
  const preview = () => {
    const used = mapping
      .filter(Boolean)
      .flatMap((k) => (k === "misto" ? ["url_anuncio", "tipo_imovel"] : [k]));
    if (
      used.some(
        (k) =>
          !["area", "tipo_imovel", "url_anuncio"].includes(k) &&
          !cs.some((c) => c.key === k),
      )
    )
      return toast.error("Revise as colunas após mudar o destino.");
    if (!used.length || used.length !== new Set(used).size)
      return toast.error("Escolha destinos sem repetir campos.");
    const ignored = headers.filter((h, j) => h && !mapping[j]);
    if (
      ignored.length &&
      !confirm(`Continuar sem importar estas colunas? ${ignored.join(", ")}`)
    )
      return;
    const rs: Linha[] = [];
    cells.forEach((r, i) => {
      if (i < head || !r.some((t) => t?.trim())) return;
      const item = mapear(r, mapping, String(i + 1));
      if (!mapping.includes("tipo_negocio"))
        item.tipo_negocio = headers.some(
          (h, j) =>
            mapping[j] === "valor_utilizado" && norm(h).includes("venda"),
        )
          ? "VENDA"
          : "LOCACAO";
      rs.push(item);
    });
    if (!rs.length) return toast.error("Nenhuma linha encontrada.");
    setRows(rs);
    setStage(2);
  };
  const campos: Campo[] = mixed
    ? [
        ...cs,
        { key: "area", name: "Área (m²)", kind: "area" },
        {
          key: "especie",
          name: "Tipo de área",
          options: ["Construída", "Terreno"],
        },
      ]
    : cs;
  const index = useMemo(() => {
    const m = new Map<string, any[]>();
    for (const im of catalog.data || []) {
      const ds = im.dados_mercado.length ? im.dados_mercado : [{}];
      for (const d of ds)
        for (const k of new Set([
          ...chaves({ ...im, url_anuncio: im.anuncio_url }),
          ...chaves(d),
        ])) {
          if (!m.has(k)) m.set(k, []);
          m.get(k)!.push({ im, d });
        }
    }
    return m;
  }, [catalog.data]);
  const info = useMemo(() => {
    const list = rows.map((r) => {
      const mun = cidade(r),
        data = {
          ...r,
          municipio_nome: mun?.nome || "",
          municipio_ibge: mun?.ibge || "",
        };
      const issues: Record<string, string> = {};
      const warn: string[] = [];
      if (!mun) issues.municipio_nome = "confira município e UF";
      if (r.area) {
        if (!r.especie) issues.especie = "confirme a espécie da área";
        else {
          const k =
            r.especie === "Terreno" ? "area_terreno" : "area_construida";
          if (r[k]) issues.area = "área já preenchida";
          else data[k] = r.area;
        }
      }
      for (const c of campos) {
        const msg = erro(c, r[c.key]);
        if (msg) issues[c.key] = msg;
      }
      if (norm(r.tipo_imovel) !== norm(av.tipo_imovel) && !bank)
        warn.push(`tipo difere de ${av.tipo_imovel}`);
      if (!bank && mun && mun.ibge !== av.municipio_ibge)
        warn.push("outro município • requer análise do RT");
      if (!r.data_observacao) warn.push("sem data");
      if (!r.endereco) warn.push("sem endereço");
      if (!r.area && !r.area_construida && !r.area_terreno)
        warn.push("sem área");
      if (r.tipo_negocio === "VENDA" && !bank)
        warn.push("venda em avaliação de locação");
      const keys = chaves(data),
        matches = [
          ...new Map(
            keys
              .flatMap((k) => index.get(k) || [])
              .map((x) => [x.d.id || x.im.id, x]),
          ).values(),
        ];
      return { r, data, issues, warn, keys, matches };
    });
    const seen = new Map<string, number>();
    for (const x of list)
      if (x.r.choice !== "skip")
        for (const k of x.keys) seen.set(k, (seen.get(k) || 0) + 1);
    return list.map((x) => {
      const { r, keys, matches, warn, issues } = x;
      const dup = keys.some((k) => seen.get(k)! > 1);
      if (dup) warn.push("possível repetição no arquivo");
      if (matches.length) warn.push("possível duplicata no banco");
      const choice = r.choice || "";
      if ((matches.length || dup) && !choice)
        issues.choice = "decida a duplicata";
      if (
        choice.includes(":") &&
        !matches.some(
          ({ im, d }) => choice === "im:" + im.id || choice === "dm:" + d.id,
        )
      )
        issues.choice = "revise o vínculo";
      const skip = choice === "skip";
      const msg = Object.entries(issues)
        .map(
          ([k, m]) =>
            `${campos.find((c) => c.key === k)?.name || "Decisão"}: ${m}`,
        )
        .join(" · ");
      return { ...x, skip, msg: skip ? "" : msg, choice };
    });
  }, [rows, index, cs, bank, head, sheet, custom]);
  const infoById = new Map(info.map((x) => [x.r.id, x]));
  const active = info.filter((x) => !x.skip),
    errors = active.filter((x) => x.msg),
    novos = active.filter((x) => !x.choice.includes(":")).length,
    observacoes = active.filter((x) => !x.choice.startsWith("dm:")).length;
  const update = (rs: Linha[]) =>
    setRows(
      rs.map((r, i) =>
        rows[i] && r !== rows[i] && rows[i].choice === r.choice
          ? { ...r, choice: "" }
          : r,
      ),
    );
  const finish = async () => {
    if (busy || errors.length || !active.length) return;
    setBusy(true);
    const res = { ...result };
    try {
      for (const n of bank ? [] : news) {
        const { data, error } = await db
          .from("avaliacao_variaveis")
          .select("id,ativo")
          .eq("avaliacao_id", av.id)
          .eq("id", n.id)
          .maybeSingle();
        if (error) throw error;
        if (data?.ativo) continue;
        const q = n.inativa
          ? await db
              .from("avaliacao_variaveis")
              .update({ ...n.config, ativo: true })
              .eq("id", n.id)
              .eq("avaliacao_id", av.id)
              .select("id")
              .single()
          : await db
              .from("avaliacao_variaveis")
              .insert({ ...n.config, id: n.id, avaliacao_id: av.id });
        if (q.error) throw q.error;
      }
      for (const { data, r, choice } of active) {
        if (res[r.id]?.startsWith("✓")) continue;
        try {
          const p = payload(data, cs, data.municipio_ibge);
          if (choice.startsWith("im:")) p.imovel = choice.slice(3);
          if (choice.startsWith("dm:")) p.dado = choice.slice(3);
          const ret = await rpc<any>("aval_pesquisa_linha", {
            p_av: bank ? null : av.id,
            p_linha: p,
          });
          res[r.id] =
            "✓ " +
            (ret.repetida
              ? "Já existente"
              : ret.novo
                ? "Cadastrado"
                : "Reutilizado") +
            " · " +
            (ret.amostra || ret.dado).slice(0, 8);
        } catch (e) {
          res[r.id] = avalErrorMessage(e);
        }
        setResult({ ...res });
      }
      setStage(4);
      ctx.refresh();
    } catch (e) {
      toast.error(avalErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const failed = active.filter(
    (x) => result[x.r.id] && !result[x.r.id].startsWith("✓"),
  );
  const downloadErrors = () =>
    baixar(
      "Pendências",
      [{ key: "id", name: "Linha" }, ...campos, { key: "erro", name: "Erro" }],
      (stage === 4 ? failed : errors).map((x) => ({
        ...x.r,
        erro: result[x.r.id] || x.msg,
      })),
    );
  const back = () => {
    if (
      !busy &&
      (stage === 4 || !rows.length || confirm("Descartar esta prévia?"))
    )
      close();
  };
  return (
    <Dialog open onOpenChange={(v) => !v && back()}>
      <DialogContent className="max-w-[min(96vw,1280px)] max-h-[95dvh] overflow-y-auto grid-cols-[minmax(0,1fr)] p-4 sm:p-6">
        <DialogHeader className="text-left">
          <DialogTitle>
            {manual ? "Adicionar linhas" : "Importar Excel"} ·{" "}
            {
              [
                "Destino e arquivo",
                "Relacionar colunas",
                "Conferir dados",
                "Confirmar",
                "Resultado",
              ][stage]
            }
          </DialogTitle>
          <DialogDescription>
            {bank
              ? "Banco de imóveis · sem vínculo"
              : `Avaliação ${av.codigo} · novas amostras desmarcadas`}{" "}
            {stage < 3 && " • Nada é salvo nesta prévia."}
          </DialogDescription>
        </DialogHeader>
        {stage === 0 && (
          <>
            <div className="grid sm:grid-cols-2 gap-3">
              {[false, true].map((b) => (
                <button
                  key={String(b)}
                  aria-pressed={bank === b}
                  className={
                    "rounded-lg border p-5 text-left text-sm " +
                    (bank === b ? "border-primary bg-primary/5" : "")
                  }
                  onClick={() => {
                    setBank(b);
                    setNews([]);
                    setCustom({});
                  }}
                >
                  {b
                    ? "Banco da organização • somente cadastro"
                    : "Avaliação atual • cadastro e vínculo"}
                </button>
              ))}
            </div>
            <label className="rounded-lg border border-dashed p-6 text-sm">
              Pasta de trabalho (.xlsx){" "}
              <input
                className="block mt-3 max-w-full"
                type="file"
                accept=".xlsx"
                disabled={busy}
                onChange={(e) =>
                  e.target.files?.[0] && abrir(e.target.files[0])
                }
              />
            </label>
            <p className="text-xs text-muted-foreground">
              Para .xls, salve como .xlsx primeiro. Apenas resultados
              armazenados serão lidos. Links não serão abertos.
            </p>
          </>
        )}
        {stage === 1 && (
          <>
            <div className="flex flex-wrap gap-3 items-center text-sm">
              <label>
                Aba{" "}
                <select
                  className={control}
                  value={sheet}
                  onChange={(e) => {
                    setSheet(+e.target.value);
                    setCustom({});
                  }}
                >
                  {books.map((b, i) => (
                    <option key={i} value={i}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Cabeçalho{" "}
                <input
                  className={control + " w-20"}
                  type="number"
                  min={1}
                  value={head}
                  onChange={(e) => {
                    setHead(Math.max(1, +e.target.value));
                    setCustom({});
                  }}
                />
              </label>
              {!bank && ctx.can("model.create") && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setAdd(true)}
                >
                  + Variável
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Revise os destinos. Distância ao Fórum exige variável
              personalizada em km nesta avaliação. Estacionamento Sim/Não não é
              quantidade de vagas. Colunas ignoradas não serão salvas.
            </p>
            <div className="divide-y max-h-[52vh] overflow-auto">
              {headers.map((h, j) => (
                <div
                  key={j}
                  className="grid sm:grid-cols-2 items-center gap-2 py-2 text-sm"
                >
                  <div className="truncate">
                    <b>{h || `Coluna ${j + 1}`}</b> · {cells[head]?.[j]}
                  </div>
                  <select
                    className={control}
                    aria-label={`Destino ${h}`}
                    value={mapping[j]}
                    onChange={(e) =>
                      setCustom({ ...custom, [j]: e.target.value })
                    }
                  >
                    <option value="">Ignorar</option>
                    <option value="misto">
                      Separar tipo / link do anúncio
                    </option>
                    <option value="area">Área · confirmar espécie</option>
                    {cs
                      .filter(
                        (c) =>
                          !norm(h).includes("forum") ||
                          (!c.attr &&
                            c.variable &&
                            norm(c.name).endsWith("km")),
                      )
                      .map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </div>
              ))}
            </div>
          </>
        )}
        {stage === 2 && (
          <>
            <div className="flex flex-wrap items-end gap-2 text-xs">
              {[
                "municipio_nome",
                "uf",
                "natureza_dado",
                "data_observacao",
                "tipo_imovel",
                ...(mixed ? ["especie"] : []),
              ].map((k) => {
                const c = campos.find((c) => c.key === k)!;
                return (
                  <label key={k} className="grid gap-1">
                    {c.name}
                    {c.options ? (
                      <select
                        className={control}
                        value={defaults[k] || ""}
                        onChange={(e) =>
                          setDefaults({ ...defaults, [k]: e.target.value })
                        }
                      >
                        <option value="">—</option>
                        {c.options.map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        className={control + (k === "uf" ? " w-16" : " w-40")}
                        placeholder={av[k]}
                        type={c.kind === "date" ? "date" : "text"}
                        value={defaults[k] || ""}
                        onChange={(e) =>
                          setDefaults({ ...defaults, [k]: e.target.value })
                        }
                      />
                    )}
                  </label>
                );
              })}
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if (
                    confirm(
                      "Preencher somente campos vazios com os valores digitados?",
                    )
                  )
                    update(
                      rows.map((r) => {
                        const a = { ...r };
                        for (const k in defaults)
                          if (!a[k] && defaults[k]) a[k] = defaults[k];
                        return a;
                      }),
                    );
                }}
              >
                Preencher vazios
              </Button>
            </div>
            <p className="text-xs">
              {rows.length} linhas · {errors.length} com erros ·{" "}
              {active.filter((x) => x.warn.length).length} com avisos. Duplo
              clique para editar. Cole blocos na ordem das colunas.{" "}
              {catalog.isLoading
                ? "Buscando duplicatas…"
                : catalog.error
                  ? "Falha ao conferir banco."
                  : ""}
            </p>
            {errors.length > 0 && (
              <details className="text-xs">
                <summary className="cursor-pointer font-medium text-destructive">
                  Ver pendências por linha
                </summary>
                <div className="max-h-36 overflow-auto">
                  {errors.map((x) => (
                    <p className="py-1" key={x.r.id}>
                      {x.r.id} · {x.msg}
                    </p>
                  ))}
                </div>
              </details>
            )}
            <Grade
              rows={rows}
              change={update}
              campos={campos}
              append={(i) =>
                blank(Math.max(0, ...rows.map((r) => +r.id)) + i - rows.length)
              }
              can={(_, r) => r.choice !== "skip"}
              issue={(c, r) => infoById.get(r.id)?.issues[c.key]}
              extras={[
                { key: "id", name: "#", width: 50, frozen: true },
                {
                  key: "choice",
                  name: "Decisão",
                  width: 165,
                  frozen: !window.matchMedia("(max-width: 600px)").matches,
                  renderCell: ({ rowIdx, row }) => (
                    <select
                      aria-label={"Decisão " + row.id}
                      className="w-full bg-background"
                      value={row.choice || ""}
                      onChange={(e) =>
                        setRows(
                          rows.map((x) =>
                            x === row ? { ...x, choice: e.target.value } : x,
                          ),
                        )
                      }
                    >
                      <option value="">
                        {info[rowIdx].issues.choice
                          ? "Escolha…"
                          : "Novo imóvel"}
                      </option>
                      <option value="new">Novo imóvel</option>
                      <option value="skip">Ignorar</option>
                      {info[rowIdx].matches.flatMap(({ im, d }) => [
                        <option
                          key={"i" + (d.id || im.id)}
                          value={"im:" + im.id}
                        >
                          Nova observação · {im.endereco} {im.numero} ·{" "}
                          {im.municipio_nome} · {im.id.slice(0, 6)}
                        </option>,
                        d.id && (
                          <option key={d.id} value={"dm:" + d.id}>
                            Reutilizar · {im.endereco} · R$ {d.valor_utilizado}{" "}
                            · {d.data_observacao} · {d.id.slice(0, 6)}
                          </option>
                        ),
                      ])}
                    </select>
                  ),
                },
                {
                  key: "check",
                  name: "Conferência",
                  width: 260,
                  resizable: true,
                  renderCell: ({ rowIdx }) => {
                    const x = info[rowIdx];
                    const msg = x.skip
                      ? "Ignorada"
                      : x.msg || x.warn.join(" · ") || "Pronta";
                    return (
                      <span
                        className={x.msg ? "text-destructive" : ""}
                        title={msg}
                      >
                        {msg}
                      </span>
                    );
                  },
                },
              ]}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setRows([
                    ...rows,
                    blank(Math.max(0, ...rows.map((r) => +r.id))),
                  ])
                }
              >
                + Linha
              </Button>
              {errors.length > 0 && (
                <Button variant="outline" size="sm" onClick={downloadErrors}>
                  Baixar erros
                </Button>
              )}
              {catalog.error && (
                <Button onClick={() => catalog.refetch()}>
                  Tentar novamente
                </Button>
              )}
            </div>
          </>
        )}
        {stage === 3 && (
          <>
            <p className="text-sm">
              {novos} novos imóveis · {active.length - novos} reutilizados ·{" "}
              {observacoes} novas observações · {bank ? 0 : active.length}{" "}
              vínculos previstos · {rows.length - active.length} ignorados ·{" "}
              {errors.length} erros
            </p>
            <p className="text-xs text-muted-foreground">
              Reutilizar mantém os dados existentes. Nova observação não
              modifica o imóvel. Repetições idênticas são reaproveitadas.{" "}
              {news.length > 0 &&
                `Variáveis disponíveis a cadastrar: ${news.map((n) => n.config.nome).join(", ")}.`}{" "}
              Variáveis são cadastradas antes das linhas e permanecem mesmo se
              houver falhas. Dados técnicos podem exigir revisão e novo
              congelamento. Cada linha é salva por inteiro. Confira os avisos
              antes de confirmar.
            </p>
          </>
        )}
        {(stage === 3 || stage === 4) && (
          <div className="divide-y max-h-[45vh] overflow-auto text-sm">
            {active.map((x) => (
              <p key={x.r.id} className="py-2">
                {x.r.id} · {x.r.endereco} · {x.r.tipo_imovel} ·{" "}
                {result[x.r.id] || x.warn.join(" · ") || "OK"}
              </p>
            ))}
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={back}>
            {stage === 4 ? "Concluir" : "Cancelar"}
          </Button>
          {stage > 0 && stage < 4 && !(manual && stage === 2) && !started && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                if (
                  stage === 2 &&
                  !confirm("Refazer a prévia e descartar edições?")
                )
                  return;
                setStage(stage - 1);
              }}
            >
              Voltar
            </Button>
          )}
          {stage < 4 && (
            <Button
              disabled={
                busy ||
                attrs.isLoading ||
                !!attrs.error ||
                (stage === 0 && !books.length) ||
                (stage === 2 &&
                  (!!errors.length || !active.length || !catalog.isSuccess))
              }
              onClick={() =>
                stage === 1
                  ? preview()
                  : stage === 3
                    ? finish()
                    : setStage(stage + 1)
              }
            >
              {busy
                ? `Processando ${Object.keys(result).length}/${active.length}`
                : [
                    "Relacionar colunas",
                    "Ver prévia",
                    "Revisar resumo",
                    "Confirmar importação",
                  ][stage]}
            </Button>
          )}
          {stage === 4 && !!failed.length && (
            <>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setRows(failed.map((x) => x.r));
                  setResult({});
                  setStage(2);
                }}
              >
                Corrigir falhas
              </Button>
              <Button variant="outline" onClick={downloadErrors}>
                Baixar erros
              </Button>
              <Button disabled={busy} onClick={finish}>
                Repetir {failed.length} falhas
              </Button>
            </>
          )}
        </div>
        {add && (
          <VariaveisBlock
            ctx={ctx}
            coleta={() => setAdd(false)}
            preparar={(config, inativa) => {
              if (news.some((x) => x.config.codigo === config.codigo))
                return toast.error("Código já usado.");
              setNews([
                ...news,
                { config, id: inativa || crypto.randomUUID(), inativa },
              ]);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
