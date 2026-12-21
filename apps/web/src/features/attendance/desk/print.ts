import { attendancePrintCopy } from "./copy";
import { escapeHtml, sectionLabel, type DayListRow } from "./shared";

// Printed on paper: English whatever the desk language (see attendancePrintCopy).
const p = attendancePrintCopy;
const DAY_LONG = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const dayLong = (iso: string) => DAY_LONG.format(new Date(`${iso}T00:00:00Z`));
const LABELS: Record<DayListRow["status"], string> = { present: p.status.present, late: p.status.late, absent: p.status.absent, on_leave: p.status.onLeave, half_day: p.status.halfDay };

const STAMP = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

/**
 * The day's printed lists, made in the browser from `attendance.dayList`.
 * `full` prints every student with their mark, a page per section; otherwise
 * only who was away, sections running on one after another.
 */
export function dayListHtml({ rows, full, school, date, session }: { rows: DayListRow[]; full: boolean; school: string; date: string; session: string }): string {
  const bySection = new Map<string, DayListRow[]>();
  for (const r of rows) {
    const list = bySection.get(r.sectionId) ?? [];
    list.push(r);
    bySection.set(r.sectionId, list);
  }
  const mark = (s: DayListRow["status"]) => LABELS[s] ?? s;
  const blocks = [...bySection.values()].map((list) => {
    const first = list[0]!;
    const here = list.filter((r) => r.status === "present" || r.status === "late").length;
    const body = list
      .map(
        (r) => `<tr class="${r.status}"><td class="n">${escapeHtml(r.rollNumber ?? "")}</td><td>${escapeHtml(r.name)}</td><td class="m">${escapeHtml(r.admissionNumber)}</td><td><b>${mark(r.status)}</b></td>${full ? "" : `<td class="n">${r.absentRun && r.absentRun > 1 ? r.absentRun : ""}</td>`}</tr>`,
      )
      .join("");
    return `<section class="${full ? "page" : ""}"><h2>${escapeHtml(sectionLabel(first.className, first.sectionName))}<small>${full ? p.summary(here, list.length) : ""}</small></h2>
<table><thead><tr><th class="n">${p.roll}</th><th>${p.student}</th><th>${p.admission}</th><th>${p.mark}</th>${full ? "" : `<th class="n">${p.run}</th>`}</tr></thead><tbody>${body}</tbody></table></section>`;
  });
  const title = full ? p.fullTitle : p.absenteesTitle;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)} · ${date}</title><style>
*{box-sizing:border-box}body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;font-size:12px;color:#101828;margin:24px}
header{display:flex;align-items:flex-end;border-bottom:2px solid #101828;padding-bottom:8px;margin-bottom:14px}
header h1{margin:0;font-size:18px}header p{margin:2px 0 0;color:#5D6674}header .r{margin-left:auto;text-align:right;color:#5D6674;font-size:11px}
h2{font-size:14px;margin:16px 0 6px;display:flex;gap:10px;align-items:baseline}h2 small{font-weight:500;color:#5D6674;font-size:11px}
table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:4px 8px;border-bottom:1px solid #E4E7EC}th{font-size:11px;color:#5D6674}
td.n,th.n{width:56px}td.m{color:#5D6674}tr.absent b{color:#B42318}tr.late b{color:#B54708}tr.present b{color:#0B6B3A;font-weight:500}
.page{break-after:page}.page:last-child{break-after:auto}section{break-inside:avoid}
</style></head><body><header><div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(school)} · ${escapeHtml(dayLong(date))} · ${escapeHtml(session)}</p></div><div class="r">${p.printed(STAMP.format(new Date()))}</div></header>
${blocks.join("") || `<p>${p.nobody}</p>`}</body></html>`;
}
