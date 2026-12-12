import { useState, useMemo, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Camera,
  Columns3,
  Download,
  FileSpreadsheet,
  Link2Off,
  Pencil,
  Plus,
  Search,
} from "lucide-react";
import type { Column, SortColumn } from "react-data-grid";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { db } from "@/lib/avaliacao/api";
import { avalErrorMessage } from "@/lib/avaliacao/errors";
import { exibicaoAmostra } from "@/lib/avaliacao/banco";
import { origemAposTrocaMunicipio } from "@/lib/avaliacao/municipioImovel";
import {
  valorParaFormulario,
  nomesFaltando,
  type VariaveisStatus,
} from "@/lib/avaliacao/variaveis";
import {
  camposPesquisa,
  erro,
  norm,
  valor,
  decimal,
  type Campo,
  type Linha,
} from "@/lib/avaliacao/pesquisa";
import { baixar } from "@/lib/avaliacao/pesquisaExcel";
import { ImpactDialog, type PendingChange } from "../ImpactDialog";
import { VariaveisBlock } from "../blocks/VariaveisBlock";
import { useAvalQuery, type AvaliacaoCtx } from "../useAvaliacao";
import { Grade, control, useProtecao } from "./Grade";
import { Galeria } from "./Galeria";
import { Importar, cidade, useCatalogo } from "./Importar";
const sim = (b: boolean) => (b ? "Sim" : "Não");
const unit = (r: Linha) => {
  const n = decimal(r.valor_utilizado || ""),
    a = decimal(r.area_construida || "");
  return n && a
    ? (n / a).toLocaleString("pt-BR", { maximumFractionDigits: 4 })
    : "—";
};
export function Planilha({
  ctx,
  amostras,
  st,
  fotos,
  edit,
  remove,
  dirty,
  onDirty,
}: {
  ctx: AvaliacaoCtx;
  amostras: any[];
  st: VariaveisStatus;
  fotos: Map<string, any>;
  edit: (a: any, i: number) => void;
  remove: (a: any, i: number) => void;
  dirty: boolean;
  onDirty: (d: boolean) => void;
}) {
  const av = ctx.avaliacao.data!,
    can = ctx.can("market.edit"),
    decide = ctx.can("market.select_samples");
  const [params, setParams] = useSearchParams(),
    filter = params.get("filtro") || "",
    search = params.get("busca") || "",
    order = params.get("ordem");
  const set = (key: string, v: string) =>
    setParams(
      (p) => {
        if (v) p.set(key, v);
        else p.delete(key);
        return p;
      },
      { replace: true },
    );
  const sort: SortColumn[] = order
    ? [
        {
          columnKey: order.slice(1),
          direction: order[0] === "+" ? "ASC" : "DESC",
        },
      ]
    : [];
  const [open, setOpen] = useState(""),
    [config, setConfig] = useState<Record<string, boolean>>({}),
    [selected, setSelected] = useState<string[]>([]),
    [patch, setPatch] = useState<Record<string, Linha>>({}),
    [review, setReview] = useState<PendingChange[]>([]),
    [all, setAll] = useState(true),
    [gallery, setGallery] = useState("");
  useProtecao(dirty);
  const catalog = useCatalogo(av.id);
  const media = useAvalQuery(av.id, "galeria", async () => {
    const { data, error } = await db
      .from("laudo_midias")
      .select("*")
      .eq("avaliacao_id", av.id)
      .eq("categoria", "AMOSTRA_MERCADO")
      .order("ordem")
      .order("created_at")
      .order("id")
      .limit(10000);
    if (error) throw error;
    return data as any[];
  });
  const cs = useMemo(
    () => camposPesquisa(st.variaveis, catalog.data || []),
    [st, catalog.data],
  );
  const cols: Campo[] = [
    ...cs,
    { key: "unit", name: "R$/m² construída", locked: true },
    { key: "status", name: "Completude", locked: true },
  ];
  const visible = cols.filter((c) => config[c.key] ?? !c.secondary);
  const base = useMemo(() => {
    const statuses = new Map(st.amostras.map((s) => [s.amostra_id, s]));
    return amostras.map((a, i) => {
      const snap = fotos.get(a.id)?.dados,
        ex = exibicaoAmostra(a, snap, !ctx.ativa),
        d: any = ex.dado || {},
        im: any = ex.imovel || {},
        src = d.dados_mercado_fontes?.find((f) => f.principal)?.fontes_mercado;
      const s = statuses.get(a.id);
      const r: Linha = {
        id: a.id,
        num: String(i + 1),
        status:
          s && !s.completa
            ? "Falta: " + nomesFaltando(st, s.faltando).join(", ")
            : "Completa",
        usar: sim(a.selecionada),
        modelo: sim(a.habilitada_modelo),
        alert: ex.alterados.join(", "),
        photos: String(
          media.data?.filter((m) => m.amostra_id === a.id && m.incluir)
            .length ?? 0,
        ),
      };
      for (const c of cs) {
        const v = st.variaveis.find((v) => v.id === c.key);
        const attr = im.imovel_atributos?.find((x) => x.atributo_id === c.attr);
        let val = d[c.key] ?? im[c.key];
        if (c.key === "contato") val = src?.nome;
        if (c.key === "telefone")
          val = src?.fonte_mercado_contatos?.[0]?.telefone;
        if (v)
          val = valorParaFormulario(
            v,
            ctx.ativa ? s?.valores[v.id] : snap?.variaveis?.[v.codigo],
          );
        else if (c.attr) val = attr?.valor_bool ?? attr?.valor_numeric;
        r[c.key] = String(val ?? "");
      }
      r.unit = unit(r);
      return r;
    });
  }, [amostras, st, media.data, cs, ctx.ativa, fotos]);
  const rows = base
    .filter(
      (r) =>
        (!search || norm(Object.values(r).join(" ")).includes(norm(search))) &&
        (!filter ||
          (filter === "falta" && r.status !== "Completa") ||
          (filter === "sem" && r.photos === "0") ||
          (filter === "modelo" && r.modelo === "Sim" && r.usar === "Sim")),
    )
    .sort((a, b) =>
      order
        ? (order[0] === "+" ? 1 : -1) *
          String(a[order.slice(1)]).localeCompare(
            String(b[order.slice(1)]),
            "pt-BR",
            { numeric: true },
          )
        : 0,
    )
    .map((r) => patch[r.id] ?? r);
  const originals = useRef(new Map<string, Linha>());
  const reset = () => {
    originals.current.clear();
    setPatch({});
    onDirty(false);
  };
  const change = (rs: Linha[]) => {
    const next = { ...patch };
    for (const [i, r] of rs.entries()) {
      if (r === rows[i]) continue;
      const old = base.find((b) => b.id === r.id)!;
      if (!originals.current.has(r.id)) originals.current.set(r.id, old);
      if (cs.some((c) => r[c.key] !== old[c.key]))
        next[r.id] = { ...r, unit: unit(r) };
      else {
        delete next[r.id];
        originals.current.delete(r.id);
      }
    }
    if (
      Object.keys(next).length > 0 &&
      Object.values(next).reduce(
        (sum, r) =>
          sum +
          cs.filter(
            (c) => r[c.key] !== base.find((b) => b.id === r.id)?.[c.key],
          ).length,
        0,
      ) > 55
    )
      return toast.error(
        "Cole em blocos de até 55 campos alterados e salve antes de continuar.",
      );
    setPatch(next);
    onDirty(!!Object.keys(next).length);
  };
  const issue = (c: Campo, r: Linha) => {
    if (!patch[r.id] || base[+r.num - 1]?.[c.key] === r[c.key]) return "";
    if (["uf", "municipio_nome"].includes(c.key) && !cidade(r))
      return "Confira município e UF";
    return erro(c, r[c.key]);
  };
  const save = () => {
    const changes: PendingChange[] = [];
    for (const r of Object.values(patch)) {
      const old = base.find((x) => x.id === r.id);
      const a = amostras.find((x) => x.id === r.id);
      if (!old || !a)
        return toast.error("Amostra indisponível. Recarregue a pesquisa.");
      if (cs.some((c) => old[c.key] !== originals.current.get(r.id)?.[c.key]))
        return toast.error(
          `Linha ${r.num} mudou desde a abertura. Confira os dados e cancele as alterações antes de editar de novo.`,
        );
      const im = a.dados_mercado.imovel_id;
      const push = (
        type: string,
        id: string,
        k: string,
        value: unknown,
        label: string,
        prev?: string,
      ) =>
        changes.push({
          entity_type: type,
          entity_id: id,
          campo: k,
          valor: value,
          rotulo: `${r.num} · ${label}`,
          de: prev,
          para: String(value ?? "—"),
          contexto: type.startsWith("imovel")
            ? { modo: "COMPARTILHADO", dado_id: a.dado_id }
            : type === "variavel_valor"
              ? { amostra_id: a.id }
              : undefined,
        });
      for (const c of cs) {
        const k = c.key;
        if (old[k] === r[k] || c.locked) continue;
        const msg = issue(c, r);
        if (msg) return toast.error(`Linha ${r.num} · ${c.name}: ${msg}`);
        const val = valor(c, r[k]);
        if (c.attr) push("imovel_atributo", im, c.code, val, c.name, old[k]);
        else if (c.variable)
          push("variavel_valor", k, "valor", val, c.name, old[k]);
        else if (k === "contato")
          push("fonte_principal", a.dado_id, "nome", val, c.name, old[k]);
        else if (
          [
            "natureza_dado",
            "valor_utilizado",
            "data_observacao",
            "url_anuncio",
            "anuncio_id",
          ].includes(k)
        )
          push("dado_mercado", a.dado_id, k, val, c.name, old[k]);
        else
          push(
            "imovel",
            im,
            k,
            k === "municipio_nome" ? cidade(r)?.nome : val,
            c.name,
            old[k],
          );
      }
      if (old.uf !== r.uf || old.municipio_nome !== r.municipio_nome) {
        const code = cidade(r)!.ibge;
        push("imovel", im, "municipio_ibge", code, "IBGE");
        const origin = origemAposTrocaMunicipio(
          a.origem_territorial,
          av.municipio_ibge,
          code,
        );
        if (origin !== a.origem_territorial)
          push("amostra", a.id, "origem_territorial", origin, "Origem");
      }
    }
    if (changes.length > 60)
      return toast.error("Salve até 60 alterações por vez.");
    const shared = new Map<string, unknown>();
    for (const c of changes.filter((c) => c.entity_type.startsWith("imovel"))) {
      const key = c.entity_id + ":" + c.campo;
      if (shared.has(key) && shared.get(key) !== c.valor)
        return toast.error(
          "O mesmo imóvel recebeu valores diferentes. Revise ou use a edição individual para separar o cadastro.",
        );
      shared.set(key, c.valor);
    }
    setReview(changes);
  };
  const select = async (k: string, b: boolean, ids: string[]) => {
    if (dirty || !decide || !ids.length) return;
    const { data, error } = await db
      .from("avaliacao_amostras")
      .update({ [k]: b })
      .eq("avaliacao_id", av.id)
      .in("id", ids)
      .select("id");
    if (error || data?.length !== ids.length)
      toast.error(avalErrorMessage(error));
    ctx.refresh();
  };
  const pick = (id: string) =>
    setSelected((s) =>
      s.includes(id) ? s.filter((k) => k !== id) : [...s, id],
    );
  const extras: Column<Linha>[] = [
    {
      key: "num",
      name: "Amostra",
      frozen: true,
      width: 92,
      renderCell: ({ row: r }) => (
        <span
          title={r.id + (r.alert ? " · Cadastro alterado: " + r.alert : "")}
          className="flex items-center gap-2"
        >
          {decide && (
            <input
              type="checkbox"
              aria-label={"Marcar linha " + r.num}
              checked={selected.includes(r.id)}
              onChange={() => pick(r.id)}
            />
          )}
          {r.num}
          {patch[r.id] ? " •" : r.alert ? " !" : ""}
        </span>
      ),
    },
    ...["usar", "modelo"].map((key, i): Column<Linha> => ({
      key,
      width: i ? 94 : 58,
      name: i ? "No modelo" : "Usar",
      frozen: !i || !window.matchMedia("(max-width: 600px)").matches,
      renderCell: ({ row: r }) => (
        <input
          type="checkbox"
          disabled={!decide || dirty}
          aria-label={`${i ? "No modelo" : "Usar"} ${r.num}`}
          checked={r[key] === "Sim"}
          onChange={(e) =>
            select(i ? "habilitada_modelo" : "selecionada", e.target.checked, [
              r.id,
            ])
          }
        />
      ),
    })),
    {
      key: "photos",
      name: "Fotos",
      width: 80,
      renderCell: ({ row: r }) => (
        <button
          aria-label={`Fotos ${r.num} · ${r.photos}`}
          className="flex h-full items-center gap-2 text-primary"
          onClick={() => setGallery(r.id)}
        >
          <Camera size={16} />
          {r.photos}
        </button>
      ),
    },
  ];
  if (can)
    extras.push({
      key: "actions",
      name: "Ações",
      width: 80,
      renderCell: ({ row: r }) => (
        <div className="flex gap-3 items-center h-full">
          <button
            disabled={dirty}
            title="Editar amostra"
            aria-label={"Editar " + r.num}
            onClick={() =>
              edit(
                amostras.find((a) => a.id === r.id),
                +r.num,
              )
            }
          >
            <Pencil size={15} />
          </button>
          <button
            disabled={dirty}
            title="Remover vínculo"
            aria-label={"Remover " + r.num}
            onClick={() =>
              remove(
                amostras.find((a) => a.id === r.id),
                +r.num,
              )
            }
          >
            <Link2Off size={15} />
          </button>
        </div>
      ),
    });
  const active = base.find((r) => r.id === gallery),
    current = amostras.find((a) => a.id === gallery);
  const related = amostras
    .filter(
      (a) =>
        a.dados_mercado?.imovel_id &&
        a.dados_mercado.imovel_id === current?.dados_mercado?.imovel_id,
    )
    .map((a) => a.id);
  const exportar = () =>
    baixar(
      "Pesquisa",
      [
        { key: "id", name: "ID amostra" },
        { key: "usar", name: "Usar" },
        { key: "modelo", name: "No modelo" },
        { key: "photos", name: "Fotos" },
        ...cols,
      ],
      base.filter((r) => all || r.usar === "Sim"),
    );
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 p-3">
        {can && (
          <>
            <Button
              size="sm"
              disabled={dirty}
              onClick={() => setOpen("avaliacao")}
            >
              <FileSpreadsheet size={16} className="mr-2" />
              Importar Excel
            </Button>
            <Button
              size="sm"
              disabled={dirty}
              variant="outline"
              onClick={() => setOpen("manual")}
            >
              <Plus size={15} /> Linha
            </Button>
          </>
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => baixar("Modelo de pesquisa", cs, [], true)}
        >
          <Download className="mr-1" size={15} />
          Baixar modelo
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setOpen("cols")}>
          <Columns3 className="mr-1" size={15} />
          Colunas
        </Button>
        {ctx.can("model.create") && (
          <Button
            size="sm"
            variant="ghost"
            disabled={dirty}
            onClick={() => setOpen("var")}
          >
            + Variável
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          disabled={dirty}
          onClick={() => setOpen("export")}
        >
          Exportar Excel
        </Button>
        <label className="relative sm:ml-auto">
          <Search
            className="absolute left-2 top-2.5 text-muted-foreground"
            size={15}
          />
          <input
            className={control + " pl-8 w-48"}
            aria-label="Buscar amostras"
            placeholder="Buscar na pesquisa"
            value={search}
            onChange={(e) => set("busca", e.target.value)}
          />
        </label>
        <select
          aria-label="Filtro"
          className={control}
          value={filter}
          onChange={(e) => set("filtro", e.target.value)}
        >
          <option value="">Todas ({base.length})</option>
          <option value="falta">Incompletas</option>
          <option value="sem">Sem fotos</option>
          <option value="modelo">No modelo</option>
        </select>
      </div>
      {!!selected.length && decide && (
        <div className="flex items-center gap-2 flex-wrap px-4 py-1 text-xs bg-muted">
          {selected.length} marcadas{" "}
          {["Usar", "Não usar", "No modelo", "Fora do modelo"].map((s, i) => (
            <Button
              key={s}
              size="sm"
              variant="ghost"
              disabled={dirty}
              onClick={() =>
                select(
                  i < 2 ? "selecionada" : "habilitada_modelo",
                  i % 2 === 0,
                  selected,
                )
              }
            >
              {s}
            </Button>
          ))}
          <Button variant="ghost" size="sm" onClick={() => setSelected([])}>
            Limpar seleção
          </Button>
        </div>
      )}
      {catalog.error || media.error ? (
        <Button variant="ghost" onClick={() => ctx.refresh()}>
          Falha ao carregar a pesquisa. Tentar novamente
        </Button>
      ) : !rows.length ? (
        <p className="text-sm text-muted-foreground border-t p-8 text-center">
          {base.length
            ? "Nenhum resultado para esta busca."
            : "Nenhuma amostra. Importe uma planilha, adicione uma linha ou busque imóveis existentes."}
        </p>
      ) : (
        <Grade
          extras={extras}
          rows={rows}
          campos={visible}
          change={change}
          can={(c) => can && !c.locked}
          issue={issue}
          sort={sort}
          onSort={(s) =>
            set(
              "ordem",
              s.length
                ? (s[0].direction === "ASC" ? "+" : "-") + s[0].columnKey
                : "",
            )
          }
        />
      )}
      <div
        className="px-4 py-3 text-xs flex items-center flex-wrap gap-2 text-muted-foreground"
        role="status"
      >
        {dirty ? (
          <>
            <b className="text-foreground">
              {Object.keys(patch).length} linha(s) pendente(s)
            </b>
            <Button size="sm" onClick={save}>
              Salvar em lote
            </Button>
            <Button size="sm" variant="ghost" onClick={reset}>
              Cancelar alterações
            </Button>
          </>
        ) : (
          <>
            {rows.length} de {base.length} ·{" "}
            {base.filter((r) => r.status !== "Completa").length} incompletas{" "}
            {can &&
              " · Duplo clique para editar • Tab e setas para navegar • Cole blocos do Excel"}{" "}
            {base.some((r) => r.alert) &&
              " · ! Cadastro alterado desde a inclusão ou congelamento"}
          </>
        )}
      </div>
      <ImpactDialog
        avaliacaoId={av.id}
        changes={review}
        onClose={() => setReview([])}
        onApplied={() => {
          reset();
          ctx.refresh();
        }}
      />
      {active && (
        <Galeria
          ctx={ctx}
          id={gallery}
          imovel={current?.dados_mercado?.imovel_id}
          titulo={`${active.num} · ${active.endereco} · ${active.municipio_nome}`}
          midias={(media.data || []).filter((m) => m.amostra_id === gallery)}
          anteriores={[
            ...(media.data || []).filter(
              (m) => m.amostra_id !== gallery && related.includes(m.amostra_id),
            ),
            ...(fotos.get(gallery)?.historico || []),
          ]}
          close={() => setGallery("")}
        />
      )}
      {(open === "avaliacao" || open === "manual") && (
        <Importar ctx={ctx} modo={open} close={() => setOpen("")} />
      )}
      {open === "var" && (
        <VariaveisBlock ctx={ctx} coleta={() => setOpen("")} />
      )}
      {["cols", "export"].includes(open) && (
        <Dialog open onOpenChange={() => setOpen("")}>
          <DialogContent className="max-h-[90vh] overflow-auto">
            <DialogTitle>
              {open === "cols" ? "Colunas" : "Exportar Excel"}
            </DialogTitle>
            <DialogDescription>
              {open === "cols"
                ? "Ocultar uma coluna não altera os valores nem a modelagem."
                : "Exporta o cadastro salvo com status, sem imagens."}
            </DialogDescription>
            {open === "cols" ? (
              <div className="grid grid-cols-2 gap-3 text-sm">
                <Button
                  className="col-span-2"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const show = !cols
                      .filter((c) => c.secondary)
                      .every((c) => config[c.key]);
                    setConfig({
                      ...config,
                      ...Object.fromEntries(
                        cols
                          .filter((c) => c.secondary)
                          .map((c) => [c.key, show]),
                      ),
                    });
                  }}
                >
                  Mostrar / ocultar dados secundários
                </Button>
                {cols.map((c) => (
                  <label key={c.key}>
                    <input
                      type="checkbox"
                      checked={visible.includes(c)}
                      onChange={(e) =>
                        setConfig({ ...config, [c.key]: e.target.checked })
                      }
                    />{" "}
                    {c.name}
                  </label>
                ))}
              </div>
            ) : (
              <>
                <label className="text-sm">
                  <input
                    type="checkbox"
                    checked={all}
                    onChange={(e) => setAll(e.target.checked)}
                  />{" "}
                  Incluir amostras não usadas
                </label>
                <Button onClick={exportar}>Baixar pesquisa</Button>
              </>
            )}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
