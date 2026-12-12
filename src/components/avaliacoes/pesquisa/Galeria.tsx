import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { db, sha256Hex } from "@/lib/avaliacao/api";
import {
  enviarMidia,
  prepararImagem,
  MIDIA_MAX_BYTES,
} from "@/lib/avaliacao/laudoMidia";
import { avalErrorMessage } from "@/lib/avaliacao/errors";
import { toast } from "sonner";
import { useAvalQuery, type AvaliacaoCtx } from "../useAvaliacao";
import { control, useProtecao } from "./Grade";
export function Galeria({
  ctx,
  id,
  imovel,
  titulo,
  midias,
  anteriores,
  close,
}: {
  ctx: AvaliacaoCtx;
  id: string;
  imovel: string;
  titulo: string;
  midias: any[];
  anteriores: any[];
  close: () => void;
}) {
  const av = ctx.avaliacao.data!,
    can = ctx.can("report.edit");
  const atuais = midias.filter((m) => m.amostra_id === id && m.incluir);
  const anterioresBanco = useAvalQuery(
    av.id,
    "fotos-imovel:" + imovel,
    async () => {
      const { data, error } = await db
        .from("laudo_midias")
        .select("*, avaliacao_amostras!inner(dados_mercado!inner(imovel_id))")
        .eq("avaliacao_amostras.dados_mercado.imovel_id", imovel)
        .eq("organization_id", av.organization_id)
        .neq("avaliacao_id", av.id)
        .eq("categoria", "AMOSTRA_MERCADO")
        .eq("incluir", true)
        .order("created_at", { ascending: false })
        .limit(10000);
      if (error) throw error;
      return data
        .filter(
          (m) =>
            m.avaliacao_amostras?.dados_mercado?.imovel_id === imovel &&
            m.storage_path.startsWith(
              `${av.organization_id}/avaliacao/${m.avaliacao_id}/`,
            ),
        )
        .map(({ avaliacao_amostras, ...m }) => m);
    },
    can && !!imovel,
  );
  const outras = !can
    ? []
    : [
        ...new Map(
          [
            ...midias.filter((m) => !m.incluir),
            ...anteriores,
            ...(anterioresBanco.data || []),
          ]
            .filter((m) => !atuais.some((a) => a.sha256 === m.sha256))
            .map((m) => [m.storage_path, m]),
        ).values(),
      ];
  const paths = [...atuais, ...outras].map((m) => m.storage_path);
  const urls = useAvalQuery(
    av.id,
    "fotos:" + id + ":" + paths.join("|"),
    async () => {
      if (!paths.length) return {};
      const { data, error } = await db.storage
        .from("documents")
        .createSignedUrls(paths, 900);
      if (error) throw error;
      return Object.fromEntries(
        data.map((s: any, i: number) => [paths[i], s.signedUrl]),
      );
    },
  );
  const [zoom, setZoom] = useState(""),
    [busy, setBusy] = useState(false),
    [progress, setProgress] = useState(""),
    [falhas, setFalhas] = useState<File[]>([]),
    [draft, setDraft] = useState<Record<string, any>>({});
  useProtecao(busy || !!Object.keys(draft).length);
  const upload = async (files: File[]) => {
    if (!can || busy || !files.length) return;
    setBusy(true);
    const retry: File[] = [];
    const known = new Set(atuais.map((m) => m.sha256));
    let ordem = Math.max(0, ...atuais.map((m) => m.ordem));
    for (const [i, file] of files.entries()) {
      setProgress(`${i + 1} / ${files.length}`);
      try {
        if (file.size > MIDIA_MAX_BYTES) throw Error();
        const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
        const sig = String.fromCharCode(...bytes);
        const type =
          bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
            ? "image/jpeg"
            : sig.startsWith("\x89PNG\r\n\x1a\n")
              ? "image/png"
              : sig.startsWith("RIFF") && sig.endsWith("WEBP")
                ? "image/webp"
                : "";
        if (!type || type !== file.type) throw Error();
        const blob = await prepararImagem(file);
        const hash = await sha256Hex(await blob.arrayBuffer());
        if (known.has(hash)) {
          toast.info("Foto já vinculada.");
          continue;
        }
        await enviarMidia(av.id, blob, {
          categoria: "AMOSTRA_MERCADO",
          amostra_id: id,
          ordem: ++ordem,
          nome: file.name,
          original: file,
        });
        known.add(hash);
      } catch {
        retry.push(file);
      }
    }
    setFalhas(retry);
    setProgress("");
    await ctx.refresh();
    setBusy(false);
  };
  const save = async (m: any, patch: any, reuse = false) => {
    if (!can || busy) return;
    setBusy(true);
    try {
      let q;
      if (reuse) {
        const {
          id: old,
          created_at,
          updated_at,
          created_by,
          organization_id,
          ...fields
        } = m;
        q = db.from("laudo_midias").insert({
          ...fields,
          avaliacao_id: av.id,
          amostra_id: id,
          incluir: true,
          ordem: Math.max(0, ...atuais.map((m) => m.ordem)) + 1,
        });
      } else
        q = db
          .from("laudo_midias")
          .update(patch)
          .eq("id", m.id)
          .eq("amostra_id", id)
          .eq("avaliacao_id", av.id);
      const { error } = await q.select("id").single();
      if (error) throw error;
      setDraft((prev) => {
        const d = { ...prev };
        delete d[m.id];
        return d;
      });
      await ctx.refresh();
    } catch (e) {
      toast.error(avalErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (
          !o &&
          !busy &&
          (!Object.keys(draft).length ||
            confirm("Descartar edições das fotos?"))
        )
          close();
      }}
    >
      <DialogContent className="max-w-[min(96vw,1040px)] grid-cols-[minmax(0,1fr)] max-h-[94dvh] overflow-auto">
        <DialogHeader className="text-left">
          <DialogTitle>Fotos da amostra · {titulo}</DialogTitle>
          <DialogDescription className="break-all">
            Avaliação {av.codigo} · {id} · {atuais.length} foto(s) no Anexo II
          </DialogDescription>
        </DialogHeader>
        {can ? (
          <label
            className="grid gap-2 rounded-lg border border-dashed bg-muted/30 p-5 text-center text-sm cursor-pointer"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              upload(Array.from(e.dataTransfer.files));
            }}
          >
            Arraste ou selecione fotos · JPG, PNG ou WebP até 15 MB
            <input
              className="mx-auto max-w-full"
              type="file"
              multiple
              disabled={busy}
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                upload(Array.from(e.target.files || []));
                e.target.value = "";
              }}
            />
            {progress}
          </label>
        ) : (
          <p className="text-sm">
            Somente leitura. Alterações de fotos exigem permissão para editar o
            laudo.
          </p>
        )}
        {!!falhas.length && (
          <div className="text-destructive text-sm">
            Confira formato e tamanho: {falhas.map((f) => f.name).join(", ")}{" "}
            <Button disabled={busy} onClick={() => upload(falhas)}>
              Tentar novamente
            </Button>
          </div>
        )}
        {anterioresBanco.error && (
          <Button variant="ghost" onClick={() => anterioresBanco.refetch()}>
            Recarregar fotos anteriores
          </Button>
        )}
        {!atuais.length && (
          <p className="text-sm text-muted-foreground">
            Nenhuma foto vinculada. A coleta pode continuar sem fotos.
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[...atuais, ...outras].map((m, i) => {
            const url = urls.data?.[m.storage_path],
              prior = i >= atuais.length,
              d = draft[m.id] || {};
            return (
              <div
                className="rounded-lg border p-3 space-y-2 min-w-0"
                key={m.storage_path + i}
              >
                <p className="text-xs font-medium">
                  {prior
                    ? `Disponível para reutilizar · ${m.avaliacao_id.slice(0, 8)} · ${m.legenda || m.nome_arquivo || "Foto"}`
                    : i === 0
                      ? "Principal"
                      : `Foto ${i + 1}`}
                </p>
                {url ? (
                  <button className="w-full" onClick={() => setZoom(url)}>
                    <img
                      className="w-full h-40 bg-muted object-contain rounded"
                      alt={m.legenda || m.nome_arquivo || "Foto da amostra"}
                      src={url}
                    />
                  </button>
                ) : (
                  <Button variant="ghost" onClick={() => urls.refetch()}>
                    {urls.isFetching ? "Carregando…" : "Recarregar foto"}
                  </Button>
                )}
                {prior ? (
                  can && (
                    <Button disabled={busy} onClick={() => save(m, {}, true)}>
                      Reutilizar foto
                    </Button>
                  )
                ) : (
                  <>
                    <fieldset
                      disabled={!can || busy}
                      className="grid gap-2 text-xs"
                    >
                      {["legenda", "fonte", "data_foto", "ordem"].map(
                        (k, j) => (
                          <label key={k} className="grid gap-1">
                            {["Legenda", "Fonte", "Data", "Ordem"][j]}
                            <input
                              type={["text", "text", "date", "number"][j]}
                              className={control}
                              maxLength={j === 1 ? 200 : 300}
                              value={d[k] ?? m[k] ?? ""}
                              onChange={(e) =>
                                setDraft({
                                  ...draft,
                                  [m.id]: { ...d, [k]: e.target.value },
                                })
                              }
                            />
                          </label>
                        ),
                      )}
                    </fieldset>
                    {can && (
                      <div className="flex flex-wrap gap-1">
                        <Button
                          size="sm"
                          disabled={busy || !draft[m.id]}
                          onClick={() =>
                            save(m, {
                              ...d,
                              ...("data_foto" in d
                                ? {
                                    data_foto: d.data_foto || null,
                                    ano: d.data_foto
                                      ? +d.data_foto.slice(0, 4)
                                      : null,
                                  }
                                : {}),
                            })
                          }
                        >
                          Salvar foto
                        </Button>
                        {i > 0 && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy || !!draft[m.id]}
                            onClick={() =>
                              save(m, { ordem: atuais[0].ordem - 1 })
                            }
                          >
                            Principal
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() =>
                            confirm(
                              "Retirar do Anexo II atual sem apagar o arquivo ou as versões anteriores?",
                            ) && save(m, { incluir: false })
                          }
                        >
                          Desvincular
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
        {zoom && (
          <Dialog open onOpenChange={() => setZoom("")}>
            <DialogContent className="max-w-[95vw] max-h-[95dvh] overflow-auto">
              <DialogTitle>Foto ampliada</DialogTitle>
              <img className="max-w-none" src={zoom} alt={titulo} />
            </DialogContent>
          </Dialog>
        )}
      </DialogContent>
    </Dialog>
  );
}
