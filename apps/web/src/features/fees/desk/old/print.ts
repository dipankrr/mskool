import { oldFeesCopy as t } from "./copy";
import type { Column } from "./columns";
import { rs, type Sheet } from "./use-old-fees";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Fees across one page: more than this and the boxes are too small to write in. */
const ACROSS = 9;

/** The same sheet on paper, for a clerk who fills it from the receipt book and types it later. */
export function blankSheetHtml(sheet: Sheet, columns: Column[], names: Map<string, string>): string {
  const shown = columns.filter((c) => !c.ahead);
  const parts = Array.from({ length: Math.max(1, Math.ceil(shown.length / ACROSS)) }, (_, i) => shown.slice(i * ACROSS, (i + 1) * ACROSS));
  const part = (cols: Column[], first: boolean) => {
    const rows = sheet.students
      .map((s) => {
        const fee = new Map(s.facts.dues.map((d) => [d.key, d]));
        const cells = cols.map((c) => `<td class="n">${fee.has(c.key) ? `<small>${rs(fee.get(c.key)!.net)}</small>` : "–"}</td>`).join("");
        return `<tr><td>${esc(s.rollNumber ?? "")}</td><td><b>${esc(s.name)}</b><br><small>${esc(s.admissionNumber)}</small></td>${first ? '<td class="n"></td>' : ""}${cells}<td class="r"></td></tr>`;
      })
      .join("");
    return `<section><h1>${esc(sheet.className)} · ${esc(t.title)}</h1><p>${esc(sheet.session.name)}. ${esc(t.print.note)}</p>
<table><thead><tr><th></th><th>${esc(t.grid.student)}</th>${first ? `<th>${esc(t.grid.oldDue)}</th>` : ""}${cols.map((c) => `<th>${esc(names.get(c.key) ?? "")}</th>`).join("")}<th>${esc(t.print.receipt)}</th></tr></thead><tbody>${rows}</tbody></table></section>`;
  };
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(sheet.className)}</title><style>
@page{size:A4 landscape;margin:10mm}body{font:12px system-ui,sans-serif;margin:0}h1{font-size:17px;margin:0}p{margin:2px 0 10px;color:#444}section+section{break-before:page}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #777;padding:4px 6px;text-align:left;vertical-align:top}td{height:32px}thead{display:table-header-group}tr{break-inside:avoid}small{color:#666}.n{min-width:52px}.r{min-width:110px}td:nth-child(2){min-width:130px}
</style></head><body>${parts.map((cols, i) => part(cols, i === 0)).join("")}</body></html>`;
}
