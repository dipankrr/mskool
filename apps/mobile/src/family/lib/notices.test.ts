import { arrange, isFresh, linkParts, noticeForHome, rowsOf } from "./notices";
import type { NoticeRow } from "./notices";

const row = (id: string, day: number, month = 12): NoticeRow => ({ id, tag: "general", title: id, excerpt: "", at: new Date(2026, month - 1, day, 10).toISOString(), authorName: "Office", fileCount: 0, answered: false });
const links = (text: string) => linkParts(text).flatMap((p) => (p.href ? [p.href] : []));

describe("the notice board", () => {
  it("pins the newest three and lists the rest by month, none twice", () => {
    const rows = [row("a", 28), row("b", 27), row("c", 20), row("d", 2), row("e", 30, 11), row("f", 1, 11)];
    const { board, months } = arrange(rows);
    expect(board.map((r) => r.id)).toEqual(["a", "b", "c"]);
    expect(months.map((m) => [m.month, m.rows.map((r) => r.id)])).toEqual([["2026-12", ["d"]], ["2026-11", ["e", "f"]]]);
    expect(arrange([]).months).toEqual([]);
  });

  it("shows a notice once when two pages both carry it", () => {
    const page = (rows: NoticeRow[]) => ({ rows, hasMore: true, tags: [] });
    expect(rowsOf([page([row("a", 28), row("b", 27)]), page([row("b", 27), row("c", 26)])]).map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("drops in only what came after the last visit", () => {
    const { at } = row("a", 28);
    expect(isFresh(at, null)).toBe(false);
    expect(isFresh(at, at)).toBe(false);
    expect(isFresh(at, row("b", 27).at)).toBe(true);
  });

  it("names a recent, unopened notice on Home", () => {
    const now = new Date(2026, 11, 28, 20);
    const nothing = { seen: null, opened: [] };
    expect(noticeForHome([row("a", 26)], nothing, now)?.id).toBe("a");
    expect(noticeForHome([row("a", 25)], nothing, now)).toBeNull();
    expect(noticeForHome([row("a", 28)], { seen: null, opened: ["a"] }, now)).toBeNull();
    expect(noticeForHome([row("a", 28)], { seen: row("a", 28).at, opened: [] }, now)).toBeNull();
    expect(noticeForHome([], nothing, now)).toBeNull();
  });
});

describe("links in a notice", () => {
  it("finds web addresses, emails and phone numbers", () => {
    expect(links("See https://school.in/fees. Or www.school.in, or office@school.in.")).toEqual(["https://school.in/fees", "https://www.school.in", "mailto:office@school.in"]);
    expect(links("Call 98300 12345, +91 98300-12345, 919830012345 or 033 2456 7890")).toEqual(["tel:9830012345", "tel:+919830012345", "tel:+919830012345", "tel:03324567890"]);
  });

  it("keeps two numbers apart and skips a longer one", () => {
    expect(links("98300 12345 98300 54321\n9830012346")).toEqual(["tel:9830012345", "tel:9830054321", "tel:9830012346"]);
    expect(links("Account 98300123456789")).toEqual([]);
  });

  it("leaves dates, times and amounts alone, and loses no text", () => {
    const text = "On 28-12-2026, 10:30 to 12:30, pay 1 20 000 for 2026-27.\nThank you.";
    expect(linkParts(text)).toEqual([{ text, href: null }]);
    const mixed = "Call 9830012345 (office). ফোন করুন 9830012345।";
    expect(linkParts(mixed).map((p) => p.text).join("")).toBe(mixed);
  });
});
