export { Card, CardHead, DeskDialog, Face, Field, NoAccess, NoSession, PageHead, RowMenu, Seg, Skeleton, Switch, Tag, Tick, btn, fmtDate, fmtDay, inputClass } from "@/features/academics/desk/ui";

const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && (e.target.isContentEditable || (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && (e.target as HTMLInputElement).value !== ""));
/** Whether a key press belongs to a field with text in it, whose own undo it is. */
export const useIsTyping = () => typing;
