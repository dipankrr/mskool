import { num, staffDaysCopy as c } from "./copy";
import { GROUPS, jobOf, weekdayOf } from "./data";
import type { LeaveType, Register } from "./data";
import { letterOf } from "./logic";

const escape = (text: string) => text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** One letter per kind of leave that no other mark or kind uses, so a printed month can tell them apart. */
export function lettersOf(types: readonly LeaveType[]): Map<string, string> {
  const used = new Set(["P", "L", "A", "D"]);
  const out = new Map<string, string>();
  for (const t of types) {
    const wanted = t.kind === "earned" ? ["E"] : [];
    const letter = [...wanted, ...t.name.toUpperCase().replace(/[^A-Z]/g, ""), ..."VWXYZQRTNMHKG"].find((x) => !used.has(x)) ?? "V";
    used.add(letter);
    out.set(t.id, letter);
  }
  return out;
}

/** The month's register on one landscape page, the same sheet the web prints. */
export function registerHtml(data: Register, school: string, month: string): string {
  const letters = lettersOf(data.types);
  const totals = ["worked", "leave", "unpaid", "late"] as const;
  const heads = { worked: "In", leave: "Leave", unpaid: "Unpaid", late: "Late" };
  const body = GROUPS.map((group) => {
    const rows = data.rows.filter((r) => r.person.group === group);
    if (!rows.length) return "";
    const working = data.off[group].filter((x) => !x).length;
    return `<tr class="g"><td>${c.groupLong[group]}</td><td colspan="${data.dates.length + totals.length}">${working} working ${working === 1 ? "day" : "days"}</td></tr>${rows
      .map(
        (r) =>
          `<tr><td class="n"><b>${escape(r.person.name)}</b><small>${escape(jobOf(r.person))}</small></td>${r.states
            .map((s) => `<td class="${s.kind}${(s.kind === "leave" || s.kind === "half") && (s.paid ?? 0) < (s.days ?? 1) ? " no" : ""}">${s.kind === "leave" ? (letters.get(s.typeId ?? "") ?? "V") : s.kind === "out" ? "·" : letterOf(s)}</td>`)
            .join("")}${totals.map((k) => `<td class="t">${num(r.totals[k])}</td>`).join("")}</tr>`,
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
    ...data.types.map((t): [string, string] => [letters.get(t.id)!, c.leaveName(t.name)]),
  ]
    .map(([letter, word]) => `<span><b>${letter}</b> ${escape(word!)}</span>`)
    .join("");
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@page{size:A4 landscape;margin:9mm}*{box-sizing:border-box}body{font-family:system-ui,sans-serif;font-size:10px;color:#101828;margin:0}
header{display:flex;align-items:flex-end;border-bottom:2px solid #101828;padding-bottom:6px;margin-bottom:8px}h1{margin:0;font-size:16px}header p{margin:0 0 0 auto;color:#5D6674}
table{width:100%;border-collapse:collapse;table-layout:fixed}thead{display:table-header-group}tr{break-inside:avoid}th,td{border:1px solid #D5D9E0;padding:2px 0;text-align:center}th small{display:block;font-weight:500;color:#5D6674}
td.n,th.n{text-align:left;padding:2px 6px;width:136px;overflow:hidden}td.n small{display:block;color:#5D6674;font-size:8.5px}tr.g td{background:#F2F4F7;font-weight:600;text-align:left;padding:3px 6px}
td.off{background:#E8EAEF}td.out{color:#98A2B3}td.absent,td.no{font-weight:700;color:#B42318}td.leave,td.half,td.late,td.worked_off,td.unmarked{font-weight:700}td.t{font-weight:600}th.t{width:38px}
footer{margin-top:8px;display:flex;flex-wrap:wrap;gap:4px 14px;color:#344054}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
</style></head><body><header><h1>${c.month.shareTitle}, ${escape(month)}</h1><p>${escape(school)}</p></header>
<table><thead><tr><th class="n">Name</th>${data.dates.map((d) => `<th>${Number(d.slice(8))}<small>${c.letters[weekdayOf(d)]}</small></th>`).join("")}${totals.map((k) => `<th class="t">${heads[k]}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table>
<footer>${key}</footer></body></html>`;
}
