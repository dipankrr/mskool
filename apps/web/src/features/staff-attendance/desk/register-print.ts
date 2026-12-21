import { escapeHtml } from "@/features/attendance/desk/shared";

import { num, staffAttCopy as c } from "./copy";
import { GROUPS, jobLine, monthName, weekdayOf, type Register } from "./data";
import { letterOf, lettersOf } from "./logic";

const t = c.register;
const TOTALS = ["worked", "leave", "unpaid", "late"] as const;

/** The month's register on one landscape page, made in the browser from what is on screen. */
export function registerHtml(data: Register, school: string): string {
  const letters = lettersOf(data.types);
  const range = { from: data.dates[0]!, to: data.dates.at(-1)! };
  const body = GROUPS.map((group) => {
    const rows = data.rows.filter((r) => r.person.group === group);
    if (!rows.length) return "";
    return `<tr class="g"><td>${c.group[group]}</td><td colspan="${data.dates.length + TOTALS.length}">${t.working(data.off[group].filter((x) => !x).length)}</td></tr>${rows
      .map(
        ({ person, states, totals }) =>
          `<tr><td class="n"><b>${escapeHtml(person.name)}</b><small>${escapeHtml(jobLine(person, range))}</small></td>${states
            .map((s) => `<td class="${s.kind}${(s.kind === "leave" || s.kind === "half") && (s.paid ?? 0) < (s.days ?? 1) ? " no" : ""}">${letterOf(s, letters)}</td>`)
            .join("")}${TOTALS.map((k) => `<td class="t">${num(totals[k])}</td>`).join("")}</tr>`,
      )
      .join("")}`;
  }).join("");
  const key = [
    ["P", c.status.present],
    ["L", c.status.late],
    ["½", c.status.half],
    ["A", c.status.absent],
    ["D", c.status.on_duty],
    ["+", c.status.worked_off],
    ["?", c.status.unmarked],
    ...data.types.map((x) => [letters.get(x.id)!, c.leaveName(x.name)] as const),
  ]
    .map(([l, w]) => `<span><b>${l}</b> ${escapeHtml(w)}</span>`)
    .join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(`${t.title} ${monthName(data.month)}`)}</title><style>
@page{size:A4 landscape;margin:9mm}*{box-sizing:border-box}body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;font-size:10px;color:#101828;margin:0}
header{display:flex;align-items:flex-end;border-bottom:2px solid #101828;padding-bottom:6px;margin-bottom:8px}h1{margin:0;font-size:16px}header p{margin:0 0 0 auto;color:#5D6674}
table{width:100%;border-collapse:collapse;table-layout:fixed}thead{display:table-header-group}tr{break-inside:avoid}th,td{border:1px solid #D5D9E0;padding:2px 0;text-align:center}th small{display:block;font-weight:500;color:#5D6674}
td.n,th.n{text-align:left;padding:2px 6px;width:136px;overflow:hidden}td.n small{display:block;color:#5D6674;font-size:8.5px}tr.g td{background:#F2F4F7;font-weight:600;text-align:left;padding:3px 6px}
td.off{background:#E8EAEF}td.out{color:#98A2B3}td.absent,td.no{font-weight:700;color:#B42318}td.leave,td.half,td.late,td.worked_off,td.unmarked{font-weight:700}td.t{font-weight:600}th.t{width:38px}
footer{margin-top:8px;display:flex;flex-wrap:wrap;gap:4px 14px;color:#344054}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
</style></head><body><header><h1>${escapeHtml(t.title)}, ${escapeHtml(monthName(data.month))}</h1><p>${escapeHtml(school)}</p></header>
<table><thead><tr><th class="n">${t.name}</th>${data.dates.map((d) => `<th>${Number(d.slice(8))}<small>${c.weekdayLetters[weekdayOf(d)]}</small></th>`).join("")}${TOTALS.map((k) => `<th class="t">${t[k]}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table>
<footer>${key}</footer><p style="color:#5D6674">${t.foot}</p></body></html>`;
}

/** The same for Excel: a letter a day, then the totals as plain numbers. */
export function registerSheet(data: Register): { header: string[]; lines: string[][] } {
  const letters = lettersOf(data.types);
  return {
    header: [t.name, t.code, t.group, ...data.dates.map((d) => `${Number(d.slice(8))} ${c.weekdays[weekdayOf(d)]}`), ...TOTALS.map((k) => t[k])],
    lines: GROUPS.flatMap((g) => data.rows.filter((r) => r.person.group === g)).map(({ person, states, totals }) => [
      person.name,
      person.employeeCode,
      c.groupShort[person.group],
      ...states.map((s) => (s.kind === "out" ? "" : s.kind === "worked_off" ? "W" : s.kind === "half" ? "1/2" : letterOf(s, letters))),
      ...TOTALS.map((k) => String(totals[k])),
    ]),
  };
}
