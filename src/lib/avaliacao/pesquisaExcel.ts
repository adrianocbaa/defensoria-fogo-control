import ExcelJS from "exceljs";
import { valor, erro, type Campo, type Linha } from "./pesquisa";
export async function abrirExcel(buffer: ArrayBuffer) {
  if (buffer.byteLength > 12 * 1024 * 1024) throw Error();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  if (!wb.worksheets.length) throw Error();
  return wb.worksheets.map((ws) => {
    if (ws.rowCount > 5000 || ws.columnCount > 180) throw Error();
    const cells: string[][] = [];
    const ids: Record<string, string> = {};
    ws.eachRow((row, n) => {
      const r: string[] = [];
      row.eachCell((cell, j) => {
        const note = cell.note;
        const text =
          typeof note === "string"
            ? note
            : note?.texts?.map((t) => t.text).join("");
        if (text?.startsWith("SiDIF:")) ids[`${n}:${j}`] = text.slice(6);
        let v = cell.value;
        if (
          v &&
          typeof v === "object" &&
          ("formula" in v || "sharedFormula" in v)
        )
          v = v.result ?? "⚠ sem resultado";
        if (v instanceof Date) v = v.toISOString().slice(0, 10);
        else if (v && typeof v === "object")
          v =
            "richText" in v
              ? v.richText.map((t) => t.text).join("")
              : "hyperlink" in v
                ? v.hyperlink
                : "⚠ sem resultado";
        r[j - 1] =
          typeof v === "number" && /^0{2,}$/.test(cell.numFmt || "")
            ? String(v).padStart(cell.numFmt.length, "0")
            : String(v ?? "");
      });
      cells[n - 1] = r;
    });
    return { name: ws.name, cells, ids };
  });
}
export async function gerarExcel(
  cs: Campo[],
  rows: Linha[] = [],
  modelo = false,
) {
  const wb = new ExcelJS.Workbook(),
    ws = wb.addWorksheet("Pesquisa", {
      views: [{ state: "frozen", ySplit: 1, xSplit: 1 }],
    });
  ws.columns = cs.map((c) => ({
    header: c.name,
    key: c.key,
    width: Math.max(18, c.name.length + 5),
  }));
  cs.forEach((c, i) => {
    if (c.variable || c.attr) ws.getCell(1, i + 1).note = `SiDIF:${c.key}`;
  });
  for (const r of rows)
    ws.addRow(
      cs.map((c) => {
        const s = r[c.key] ?? "";
        return ["money", "area", "num"].includes(c.kind) && !erro(c, s)
          ? valor(c, s)
          : String(s);
      }),
    );
  ws.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: cs.length },
  };
  if (modelo) {
    const ins = wb.addWorksheet("Instruções");
    ins.columns = [
      { header: "Campo", width: 36 },
      { header: "Obrigatório", width: 18 },
      { header: "Formato ou opções", width: 74 },
    ];
    cs.forEach((c, i) => {
      ins.addRow([
        c.name,
        c.required ? "Sim" : "Não",
        c.options?.join(" / ") ||
          {
            area: "m², positivo",
            money: "R$ • positivo, até 2 casas",
            num: "Número ≥ 0",
            date: "DD/MM/AAAA",
            url: "http ou https",
          }[c.kind] ||
          "Texto",
      ]);
      const col = ws.getColumn(i + 1);
      if (["telefone", "cep", "anuncio_id"].includes(c.key)) col.numFmt = "@";
      if (
        c.options &&
        !c.options.some((x) => /[",]/.test(x)) &&
        c.options.join(",").length < 240
      )
        for (let j = 2; j <= 501; j++)
          ws.getCell(j, i + 1).dataValidation = {
            type: "list",
            allowBlank: true,
            formulae: [`"${c.options.join(",")}"`],
          };
    });
    ins.addRow([
      "Atenção",
      "",
      "Use o município real. Distâncias são específicas desta avaliação.",
    ]);
  }
  wb.eachSheet((s) => {
    const h = s.getRow(1);
    h.height = 24;
    h.font = { bold: true, color: { argb: "FFFFFFFF" } };
    h.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF174963" },
    };
  });
  return wb.xlsx.writeBuffer();
}
export async function baixar(
  nome: string,
  cs: Campo[],
  rows: Linha[] = [],
  modelo = false,
) {
  const url = URL.createObjectURL(
    new Blob([await gerarExcel(cs, rows, modelo)], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = nome + ".xlsx";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
