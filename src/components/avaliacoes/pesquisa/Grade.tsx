import { useRef, useEffect, type CSSProperties } from "react";
import Grid, {
  textEditor,
  type Column,
  type SortColumn,
} from "react-data-grid";
import "react-data-grid/lib/styles.css";
import { toast } from "sonner";
import {
  colar,
  decimal,
  normal,
  type Linha,
  type Campo,
} from "@/lib/avaliacao/pesquisa";
export const control =
  "h-9 max-w-full min-w-0 rounded-md border bg-background px-2 text-sm text-foreground";
export function useProtecao(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const exit = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    const nav = (e: MouseEvent) => {
      if (
        (e.target as Element)?.closest("a[href]") &&
        !confirm("Descartar as alterações pendentes?")
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const path = location.pathname;
    const historyIndex = history.state?.idx;
    const back = (e: PopStateEvent) => {
      if (
        location.pathname === path ||
        !Number.isInteger(historyIndex) ||
        !Number.isInteger(history.state?.idx)
      )
        return;
      if (!confirm("Descartar as alterações pendentes?")) {
        e.stopImmediatePropagation();
        window.history.go(historyIndex - history.state.idx);
      }
    };
    window.addEventListener("beforeunload", exit);
    document.addEventListener("click", nav, true);
    window.addEventListener("popstate", back, true);
    return () => {
      window.removeEventListener("beforeunload", exit);
      document.removeEventListener("click", nav, true);
      window.removeEventListener("popstate", back, true);
    };
  }, [dirty]);
}
export function Grade({
  rows,
  campos,
  extras = [],
  change,
  can,
  issue,
  sort,
  onSort,
  append,
}: {
  rows: Linha[];
  campos: Campo[];
  extras?: Column<Linha>[];
  change: (rs: Linha[]) => void;
  can: (c: Campo, r: Linha) => boolean;
  issue?: (c: Campo, r: Linha) => string;
  sort?: SortColumn[];
  onSort?: (s: SortColumn[]) => void;
  append?: (i: number) => Linha;
}) {
  const focus = useRef({ idx: -1, row: -1 });
  const cols: Column<Linha>[] = [
    ...extras,
    ...campos.map((c): Column<Linha> => ({
      key: c.key,
      name: c.name,
      width: c.key === "endereco" ? 248 : Math.max(100, c.name.length * 8 + 42),
      sortable: !!onSort,
      resizable: true,
      editable: (r) => can(c, r),
      renderEditCell: c.options
        ? ({ row, onRowChange }) => (
            <select
              autoFocus
              aria-label={c.name}
              className="h-full w-full bg-background"
              value={normal(c, row[c.key])}
              onChange={(e) =>
                onRowChange({ ...row, [c.key]: e.target.value }, true)
              }
            >
              <option value="">—</option>
              {c.options.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          )
        : textEditor,
      renderCell: ({ row }) => {
        const error = issue?.(c, row);
        const raw = normal(c, row[c.key]);
        const num = ["num", "area", "money"].includes(c.kind)
          ? decimal(raw)
          : null;
        const v =
          num != null && Number.isFinite(num)
            ? num.toLocaleString("pt-BR", {
                minimumFractionDigits: c.kind === "money" ? 2 : 0,
                maximumFractionDigits: 16,
              })
            : raw;
        return (
          <div
            title={error || v}
            className={
              "truncate " +
              (error
                ? "bg-destructive/10 text-destructive "
                : !can(c, row)
                  ? "text-muted-foreground "
                  : "") +
              (["num", "area", "money"].includes(c.kind)
                ? "text-right tabular-nums"
                : "")
            }
          >
            {error ? "! " : ""}
            {v || "—"}
          </div>
        );
      },
    })),
  ];
  return (
    <div
      className="min-w-0 overflow-hidden"
      onPaste={(e) => {
        if (e.target instanceof HTMLInputElement) return;
        const { idx, row } = focus.current;
        if (row < 0 || idx < extras.length) return;
        const text = e.clipboardData.getData("text/plain");
        if (!text) return;
        e.preventDefault();
        const lines = text.replace(/\r/g, "").replace(/\n$/, "").split("\n");
        const n = row + lines.length;
        const all = [...rows];
        if (append && n <= 5000)
          while (all.length < n) all.push(append(all.length));
        if (
          n > all.length ||
          lines.some((line, i) =>
            line.split("\t").some((_, j) => {
              const c = campos[idx + j - extras.length];
              return !c || !can(c, all[row + i]);
            }),
          )
        )
          return toast.error(
            "O bloco ultrapassa a grade ou inclui células protegidas.",
          );
        change(
          colar(
            all,
            cols.map((c) => c.key),
            row,
            idx,
            text,
          ),
        );
      }}
    >
      <Grid
        aria-label="Pesquisa de mercado"
        columns={cols}
        rows={rows}
        rowKeyGetter={(r) => r.id}
        onRowsChange={change}
        sortColumns={sort}
        onSortColumnsChange={onSort}
        onSelectedCellChange={({ column, rowIdx }) =>
          (focus.current = { idx: column.idx, row: rowIdx })
        }
        rowHeight={38}
        headerRowHeight={40}
        style={
          {
            height: `min(57vh, ${Math.max(202, rows.length * 38 + 60)}px)`,
            width: "100%",
            borderInline: 0,
            "--rdg-color": "hsl(var(--foreground))",
            "--rdg-background-color": "hsl(var(--background))",
            "--rdg-border-color": "hsl(var(--border) / .6)",
            "--rdg-header-background-color": "hsl(var(--muted))",
            "--rdg-row-hover-background-color": "hsl(var(--muted))",
            "--rdg-row-selected-background-color": "hsl(var(--primary) / .08)",
            "--rdg-selection-color": "hsl(var(--primary))",
            "--rdg-font-size": "13px",
          } as CSSProperties
        }
      />
    </div>
  );
}
