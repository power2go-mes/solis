import * as XLSX from "xlsx";

/**
 * Clean helper to export tabular data directly to an Excel (.xlsx) file in browser
 */
export function exportToExcel(
  sheets: { sheetName: string; data: Record<string, any>[] }[],
  fileName: string,
  options?: { centered?: boolean; headerRows?: string[][] }
) {
  const wb = XLSX.utils.book_new();

  for (const { sheetName, data } of sheets) {
    const exportRows = data.map((row) =>
      Object.fromEntries(
        Object.entries(row).map(([key, value]) => {
          if (typeof value !== "number" || !Number.isFinite(value)) {
            return [key, value];
          }
          const roundedValue = Math.round(value);
          return [key, roundedValue === 0 ? 0 : roundedValue];
        })
      )
    );
    const ws = options?.headerRows
      ? XLSX.utils.aoa_to_sheet([
          ...options.headerRows,
          ...exportRows.map(row => Object.values(row)),
        ])
      : XLSX.utils.json_to_sheet(exportRows);
    if (options?.centered && exportRows.length) {
      const headers = options?.headerRows?.[0] ?? Object.keys(exportRows[0]);
      ws["!cols"] = headers.map((header, columnIndex) => ({
        wch: Math.max(
          header.length,
          ...(options?.headerRows?.map(row => String(row[columnIndex] ?? "").length) ?? []),
          ...exportRows.map(row => String(Object.values(row)[columnIndex] ?? "").length),
        ) + 6,
      }));
      ws["!rows"] = [
        ...(options?.headerRows ?? [[]]).map(() => ({ hpt: 20 })),
        ...exportRows.map(() => ({ hpt: 20 })),
      ];
    }
    XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  }

  const cleanFileName = fileName.endsWith(".xlsx") ? fileName : `${fileName}.xlsx`;
  if (options?.centered) {
    // SheetJS CSV and workbook utilities preserve widths but its XLSX writer does not emit alignment styles.
    const archive = XLSX.CFB.read(new Uint8Array(XLSX.write(wb, { bookType: "xlsx", type: "array" })), {type: "array"});
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    const replaceXml = (path: string, transform: (xml: string) => string) => {
      const entry = XLSX.CFB.find(archive, path);
      entry.content = encoder.encode(transform(decoder.decode(entry.content)));
      entry.size = entry.content.length;
    };
    replaceXml("/xl/styles.xml", xml => xml
      .replace('<fonts count="1">', '<fonts count="2">')
      .replace("</fonts>", '<font><b/><sz val="12"/><name val="Calibri"/></font></fonts>')
      .replace('<cellXfs count="1">', '<cellXfs count="3">')
      .replace("</cellXfs>", [0, 1].map(font =>
        `<xf numFmtId="0" fontId="${font}" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>`
      ).join("") + "</cellXfs>"));
      sheets.forEach((_, index) => {
        const headerRowCount = options?.headerRows?.length ?? 1;
      replaceXml(`/xl/worksheets/sheet${index + 1}.xml`, xml =>
        xml.replace(/<c r="([A-Z]+)(\d+)"/g, (cell, _column, row) => cell + (Number(row) <= headerRowCount ? ' s="2"' : ' s="1"')));
    });
    const bytes = Uint8Array.from(XLSX.CFB.write(archive, {fileType: "zip", type: "array", compression: true}) as ArrayLike<number>);
    const url = URL.createObjectURL(new Blob([bytes], {type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = cleanFileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }
  XLSX.writeFile(wb, cleanFileName);
}
