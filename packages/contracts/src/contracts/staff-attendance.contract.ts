import { checkInStateEnum, checkInWayEnum, dayOffChoiceEnum, leaveHalfEnum, leaveTypeKindEnum, staffGroupEnum, staffStartFromEnum } from "@repo/db/schema";
import { z } from "zod";

/** STAFF ATTENDANCE (ADR-089): marking, the register, leave and the staff calendar. */

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use an ISO date: YYYY-MM-DD.")
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, "That date does not exist.");
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use a month: YYYY-MM.");
const halves = (max: number) => z.number().min(0).max(max).multipleOf(0.5, "Use whole or half days.");
const week = z.array(z.boolean()).length(7);
const text = (max: number) => z.string().trim().max(max);

export const staffGroupSchema = z.enum(staffGroupEnum.enumValues);
export const dayOffChoiceSchema = z.enum(dayOffChoiceEnum.enumValues);
export const leaveHalfSchema = z.enum(leaveHalfEnum.enumValues);
export const leaveTypeKindSchema = z.enum(leaveTypeKindEnum.enumValues);

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------

export const attendancePersonSchema = z.object({
  staffId: z.uuid(),
  name: z.string(),
  employeeCode: z.string(),
  designation: z.string().nullable(),
  /** Their group on the day, or today for a list that isn't about one day. */
  group: staffGroupSchema,
  joinedOn: z.string().nullable(),
  leftOn: z.string().nullable(),
  isMe: z.boolean(),
});
export type AttendancePerson = z.infer<typeof attendancePersonSchema>;

export const staffDayStateSchema = z.object({
  kind: z.enum(["out", "off", "future", "unmarked", "present", "late", "absent", "on_duty", "worked_off", "half", "leave"]),
  minutes: z.number().int().nullish(),
  choice: dayOffChoiceSchema.optional(),
  typeId: z.uuid().optional(),
  leaveId: z.uuid().optional(),
  half: leaveHalfSchema.optional(),
  days: z.number().optional(),
  paid: z.number().optional(),
});
export type StaffDayState = z.infer<typeof staffDayStateSchema>;

export const staffLeaveTypeSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: leaveTypeKindSchema,
  daysPerYear: z.number().nullable(),
  halfDays: z.boolean(),
  everyDay: z.boolean(),
  carryLimit: z.number(),
  /** Removed, but still on leave that was recorded before. Never offered for new leave. */
  archived: z.boolean(),
});
export type StaffLeaveTypeRow = z.infer<typeof staffLeaveTypeSchema>;

export const leaveBalanceSchema = z.object({
  staffId: z.uuid(),
  typeId: z.uuid(),
  /** Days for the year. Null = no limit. */
  total: z.number().nullable(),
  used: z.number(),
  left: z.number().nullable(),
  unpaid: z.number(),
});

// ── Checking in on a phone (K1 to K20) ──────────────────────────────────────

/** When someone is due, and what says so: their own time, the timetable, or their group's (ADR-137). */
export const staffDueSchema = z.object({ at: z.string(), from: z.enum(staffStartFromEnum.enumValues) });
export type StaffDue = z.infer<typeof staffDueSchema>;

export const checkInWaySchema = z.enum(checkInWayEnum.enumValues);
export const checkInReasonSchema = z.enum(["far", "new_phone", "shared_phone", "fake_location", "sent_later", "day_off", "on_leave"]);
export const staffCheckInSchema = z.object({
  id: z.uuid(),
  at: z.string(),
  state: z.enum(checkInStateEnum.enumValues),
  /** Metres from the school. */
  distance: z.number().int(),
  phoneName: z.string().nullable(),
  /** Whose phone it is, for `shared_phone`. */
  phoneOwner: z.string().nullable(),
  /** Why the office has to look at it. Empty = it looks right. */
  reasons: z.array(checkInReasonSchema),
  note: z.string().nullable(),
  lateMinutes: z.number().int().nullable(),
  /** When they were due that day. Null on a day off, and on check-ins from before this was kept. */
  due: staffDueSchema.nullable(),
  refusal: z.string().nullable(),
});
export type StaffCheckIn = z.infer<typeof staffCheckInSchema>;

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 09:00.");
const groupClocksSchema = z.object({ teaching: clock, office: clock });
/** Start times by weekday, 0 = Sunday. Null = nothing of its own that day. */
const dayStartsSchema = z.array(clock.nullable()).length(7);
const groupDayStartsSchema = z.object({ teaching: dayStartsSchema, office: dayStartsSchema });
const placeSchema = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
export const checkInSettingsSchema = z.object({
  way: checkInWaySchema,
  place: placeSchema.nullable(),
  radius: z.number().int(),
  startsAt: groupClocksSchema,
  /** Weekdays that start at another time than `startsAt`. */
  dayStarts: groupDayStartsSchema,
  /** Teachers are due when the shift they teach in starts. Their group's time is for whoever the timetable can't place. */
  teachersFromTimetable: z.boolean(),
  spareMinutes: z.number().int(),
});
export type CheckInSettings = z.infer<typeof checkInSettingsSchema>;

const groupWeeksSchema = z.object({ teaching: week, office: week });

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export const staffAttendanceInfoSchema = z.object({
  today: z.string(),
  /** Null until staff attendance is started. */
  settings: z.object({ startsOn: z.string(), countDaysOffInLeave: z.boolean(), dayOffChoice: dayOffChoiceSchema }).nullable(),
  /** Past working days with someone not marked, in the last 60 days. For the menu. */
  unmarkedDays: z.number().int(),
  checkInWay: checkInWaySchema,
  /** Check-ins waiting for the office, any day. */
  toCheck: z.number().int(),
  groups: z.object({ teaching: z.number().int(), office: z.number().int() }),
  /** What the working week starts as: the students' week, or Monday to Saturday. */
  suggestedWeek: week,
  hasSchoolCalendar: z.boolean(),
});
export type StaffAttendanceInfo = z.infer<typeof staffAttendanceInfoSchema>;

export const staffDayInput = z.object({ date: isoDate });
export const staffDaySchema = z.object({
  date: z.string(),
  /** The month's pay is final, so nothing here can change any more. */
  closed: z.boolean(),
  today: z.string(),
  startsOn: z.string(),
  /** Why a group is off, when it is: the holiday's name, or null for a weekly day off. */
  groups: z.record(staffGroupSchema, z.object({ off: z.boolean(), name: z.string().nullable() })),
  people: z.array(
    attendancePersonSchema.extend({
      state: staffDayStateSchema,
      /** Sent back on Save, so two people marking at once can't overwrite each other unseen. */
      seen: z.string(),
      /** Days left of each limited type, not counting this day's own leave. */
      left: z.array(z.object({ typeId: z.uuid(), days: z.number().nullable() })),
      /** Their staff record says they are away. */
      recordSaysAway: z.boolean(),
      /** Their newest check-in for the day. */
      checkIn: staffCheckInSchema.nullable(),
    }),
  ),
  /** Staff were checking in on their phones that day, so nobody starts as present. */
  checkIn: z.object({ way: checkInWaySchema }).nullable(),
  /** Other days with check-ins still waiting, newest first. */
  waiting: z.array(z.object({ date: z.string(), count: z.number().int() })),
  types: z.array(staffLeaveTypeSchema),
  lastSaved: z.object({ by: z.string().nullable(), at: z.string() }).nullable(),
  /** Earlier working days with someone not marked, newest first. */
  gaps: z.array(z.object({ date: z.string(), names: z.array(z.string()) })),
});
export type StaffDay = z.infer<typeof staffDaySchema>;

export const staffMonthInput = z.object({ month });
export const staffRegisterSchema = z.object({
  month: z.string(),
  /** The month's pay is final, so nothing here can change any more. */
  closed: z.boolean(),
  today: z.string(),
  startsOn: z.string(),
  dates: z.array(z.string()),
  /** For each group, whether each date is a day off for it. */
  off: z.record(staffGroupSchema, z.array(z.boolean())),
  names: z.array(z.string().nullable()),
  types: z.array(staffLeaveTypeSchema),
  rows: z.array(
    z.object({
      person: attendancePersonSchema,
      states: z.array(staffDayStateSchema),
      totals: z.object({ worked: z.number(), leave: z.number(), unpaid: z.number(), late: z.number(), unmarked: z.number() }),
    }),
  ),
});
export type StaffRegister = z.infer<typeof staffRegisterSchema>;

export const staffCellInput = z.object({ staffId: z.uuid(), date: isoDate });
export const staffCellSchema = z.object({
  /** The month's pay is final, so nothing here can change any more. */
  closed: z.boolean(),
  state: staffDayStateSchema,
  seen: z.string(),
  off: z.object({ off: z.boolean(), name: z.string().nullable() }),
  left: z.array(z.object({ typeId: z.uuid(), days: z.number().nullable() })),
  checkIn: staffCheckInSchema.nullable(),
  history: z.array(
    z.object({
      at: z.string(),
      by: z.string().nullable(),
      /** The person marked or recorded it themselves (A16). */
      self: z.boolean(),
      entry: z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("mark"), status: z.enum(["present", "late", "absent", "on_duty", "worked_off"]).nullable(), minutes: z.number().nullable(), choice: dayOffChoiceSchema.nullable() }),
        z.object({ kind: z.literal("leave"), typeId: z.uuid(), from: z.string(), to: z.string(), half: leaveHalfSchema.nullable(), cancelled: z.boolean() }),
      ]),
    }),
  ),
});

export const staffLeaveSchema = z.object({
  id: z.uuid(),
  staffId: z.uuid(),
  typeId: z.uuid(),
  from: z.string(),
  to: z.string(),
  half: leaveHalfSchema.nullable(),
  note: z.string().nullable(),
  paid: z.number(),
  unpaid: z.number(),
});
export type StaffLeaveRow = z.infer<typeof staffLeaveSchema>;

export const staffLeavePageInput = z.object({ year: z.number().int().min(2000).max(2100).optional() });
export const staffLeavePageSchema = z.object({
  today: z.string(),
  startsOn: z.string(),
  /** The year April starts in. */
  year: z.number().int(),
  years: z.array(z.number().int()),
  people: z.array(attendancePersonSchema),
  types: z.array(staffLeaveTypeSchema),
  balances: z.array(leaveBalanceSchema),
  /** Figures typed for one person: days taken before mskool, or days of their own. */
  typed: z.array(z.object({ staffId: z.uuid(), typeId: z.uuid(), takenBefore: z.number(), allowance: z.number().nullable() })),
  leaves: z.array(staffLeaveSchema),
});
export type StaffLeavePage = z.infer<typeof staffLeavePageSchema>;

const leaveShape = z.object({
  staffId: z.uuid(),
  typeId: z.uuid(),
  from: isoDate,
  to: isoDate,
  half: leaveHalfSchema.nullable().default(null),
  /** Set when changing a leave that is already there. */
  leaveId: z.uuid().optional(),
});
export const staffLeavePreviewInput = leaveShape;
export const staffLeavePreviewSchema = z.object({
  /** Why it can't be saved, in words for the person typing. */
  problem: z.string().nullable(),
  /** The leave it runs into, when that is the problem. */
  clashId: z.uuid().nullable(),
  days: z.array(z.object({ date: z.string(), days: z.number(), paid: z.number() })),
  skipped: z.array(z.object({ date: z.string(), name: z.string().nullable() })),
  paid: z.number(),
  unpaid: z.number(),
  leftAfter: z.number().nullable(),
  /** Days already marked that this leave replaces. */
  replacesAbsent: z.number().int(),
  replacesPresent: z.number().int(),
});
export type StaffLeavePreview = z.infer<typeof staffLeavePreviewSchema>;

export const staffCalendarSchema = z.object({
  month: z.string(),
  today: z.string(),
  startsOn: z.string(),
  hasSchoolCalendar: z.boolean(),
  days: z.array(
    z.object({
      date: z.string(),
      students: z.enum(["in", "half", "off", "unset"]),
      name: z.string().nullable(),
      groups: z.record(staffGroupSchema, z.object({ in: z.boolean(), why: z.enum(["change", "holiday", "own_week", "group_week"]) })),
      changedBy: z.string().nullable(),
    }),
  ),
});
export type StaffCalendar = z.infer<typeof staffCalendarSchema>;

const groupsIn = z.object({ teaching: z.boolean(), office: z.boolean() });
export const staffCalendarPreviewInput = z.object({ from: isoDate, to: isoDate, groups: groupsIn.nullable() });
export const staffCalendarPreviewSchema = z.object({
  /** Marks that stop counting, leave days given back, and days somebody must now mark. */
  marksHidden: z.number().int(),
  leaveBack: z.number(),
  toMark: z.number().int(),
});

export const staffAttendanceSettingsPageSchema = z.object({
  startsOn: z.string(),
  canMoveStart: z.boolean(),
  countDaysOffInLeave: z.boolean(),
  dayOffChoice: dayOffChoiceSchema,
  weeks: groupWeeksSchema,
  people: z.array(
    attendancePersonSchema.extend({
      week: week.nullable(),
      groupChosen: z.boolean(),
      /** Their own start times, for the days that have one. */
      starts: dayStartsSchema.nullable(),
      /** When they are due over the next seven days, 0 = Sunday. Null = their day off. */
      due: z.array(staffDueSchema.nullable()).length(7),
    }),
  ),
  types: z.array(staffLeaveTypeSchema),
  checkIn: checkInSettingsSchema,
  /** A published timetable is running now or in the next seven days. */
  hasTimetable: z.boolean(),
});
export type StaffAttendanceSettingsPage = z.infer<typeof staffAttendanceSettingsPageSchema>;

/** One person's own day, for the card on their Home. */
export const myStaffDaySchema = z.object({
  today: z.string(),
  startsOn: z.string(),
  state: staffDayStateSchema,
  off: z.object({ off: z.boolean(), name: z.string().nullable() }),
  leaveName: z.string().nullable(),
  /** Null when the school marks everyone itself. */
  checkIn: z.object({ way: checkInWaySchema, startsAt: z.string(), startsFrom: z.enum(staffStartFromEnum.enumValues), spareMinutes: z.number().int() }).nullable(),
  latest: staffCheckInSchema.nullable(),
});
export type MyStaffDay = z.infer<typeof myStaffDaySchema>;

/** One person's own month and leave (W5). */
export const myStaffMonthSchema = z.object({
  month: z.string(),
  today: z.string(),
  startsOn: z.string(),
  joinedOn: z.string().nullable(),
  days: z.array(z.object({ date: z.string(), state: staffDayStateSchema, off: z.boolean(), name: z.string().nullable(), checkedInAt: z.string().nullable(), due: staffDueSchema.nullable() })),
  totals: z.object({ worked: z.number(), leave: z.number(), unpaid: z.number(), late: z.number(), unmarked: z.number() }),
  types: z.array(staffLeaveTypeSchema),
  balances: z.array(leaveBalanceSchema),
  /** Leave today and after. */
  ahead: z.array(staffLeaveSchema),
});
export type MyStaffMonth = z.infer<typeof myStaffMonthSchema>;

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

export const startStaffAttendanceInput = z.object({ startsOn: isoDate, weeks: groupWeeksSchema });

export const updateStaffAttendanceInput = z.object({
  startsOn: isoDate.optional(),
  countDaysOffInLeave: z.boolean().optional(),
  dayOffChoice: dayOffChoiceSchema.optional(),
});

/** What someone can be marked as. Half days and leave are saved as a leave. */
export const staffMarkSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("present") }),
  z.object({ kind: z.literal("absent") }),
  z.object({ kind: z.literal("on_duty") }),
  z.object({ kind: z.literal("late"), minutes: z.number().int().min(1).max(600).nullable() }),
  z.object({ kind: z.literal("leave"), typeId: z.uuid() }),
  z.object({ kind: z.literal("half"), typeId: z.uuid(), half: leaveHalfSchema }),
  z.object({ kind: z.literal("worked_off"), choice: dayOffChoiceSchema }),
  /** Take the mark back: the day is off again, or not marked. */
  z.object({ kind: z.literal("clear") }),
]);
export type StaffMarkInput = z.infer<typeof staffMarkSchema>;

export const saveStaffDayInput = z.object({
  date: isoDate,
  people: z.array(z.object({ staffId: z.uuid(), seen: z.string().max(120), mark: staffMarkSchema })).min(1).max(1000),
  /** Save over what someone else saved meanwhile. */
  replace: z.boolean().default(false),
});
export type SaveStaffDayInput = z.infer<typeof saveStaffDayInput>;
export const saveStaffDayResultSchema = z.object({
  saved: z.number().int(),
  /** Not saved: someone else changed these since the screen opened. */
  conflicts: z.array(z.object({ staffId: z.uuid(), name: z.string(), by: z.string().nullable(), state: staffDayStateSchema })),
});

/** Mark everyone who has no mark on these days present. */
export const fillStaffDaysInput = z.object({ dates: z.array(isoDate).min(1).max(92) });

export const saveStaffLeaveInput = leaveShape.extend({ note: text(255).optional() });
export type SaveStaffLeaveInput = z.infer<typeof saveStaffLeaveInput>;
export const cancelStaffLeaveInput = z.object({ leaveId: z.uuid() });

export const setStaffDaysInput = z.object({
  from: isoDate,
  to: isoDate,
  name: text(100).optional(),
  groups: groupsIn,
});
export type SetStaffDaysInput = z.infer<typeof setStaffDaysInput>;
export const clearStaffDaysInput = z.object({ from: isoDate, to: isoDate });

export const setGroupWeekInput = z.object({ group: staffGroupSchema, weekdays: week });
export const setStaffProfileInput = z.object({
  staffId: z.uuid(),
  /** Null = from "Teaches classes". */
  group: staffGroupSchema.nullable().optional(),
  /** Null = their group's week. */
  weekdays: week.nullable().optional(),
});

/** The same start times for many people at once. Null = back to what the school uses. */
export const setStaffStartsInput = z.object({ staffIds: z.array(z.uuid()).min(1).max(1000), starts: dayStartsSchema.nullable() });

export const saveLeaveTypeInput = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(2, "Type a name.").max(40),
  /** Only for a new type: paid leave with days, or unpaid. */
  paid: z.boolean().default(true),
  daysPerYear: halves(366).nullable(),
  halfDays: z.boolean(),
  everyDay: z.boolean(),
  carryLimit: halves(366),
});
export type SaveLeaveTypeInput = z.infer<typeof saveLeaveTypeInput>;
export const archiveLeaveTypeInput = z.object({ id: z.uuid() });

export const saveLeaveBalancesInput = z.object({
  year: z.number().int().min(2000).max(2100),
  rows: z
    .array(z.object({ staffId: z.uuid(), typeId: z.uuid(), takenBefore: halves(366), allowance: halves(366).nullable().optional() }))
    .min(1)
    .max(5000),
});
export type SaveLeaveBalancesInput = z.infer<typeof saveLeaveBalancesInput>;

export const updateCheckInInput = z.object({
  way: checkInWaySchema.optional(),
  place: placeSchema.optional(),
  radius: z.number().int().min(50).max(1000).optional(),
  startsAt: groupClocksSchema.optional(),
  dayStarts: groupDayStartsSchema.optional(),
  teachersFromTimetable: z.boolean().optional(),
  spareMinutes: z.number().int().min(0).max(120).optional(),
});
export type UpdateCheckInInput = z.infer<typeof updateCheckInInput>;

/** "I'm here". Where they are is used to work out the distance, and not kept. */
export const staffCheckInInput = z.object({
  organizationId: z.uuid(),
  /** Made once per tap, so sending it again is the same check-in. */
  tapId: z.uuid(),
  /** Only for a tap kept on the phone while there was no network. */
  tappedAt: z.iso.datetime().optional(),
  place: placeSchema,
  accuracy: z.number().min(0).max(1_000_000),
  fakeLocation: z.boolean().default(false),
  phoneId: z.string().trim().min(8).max(64),
  phoneName: text(80).optional(),
  note: text(255).optional(),
  /** They have seen that they are too far away, and send it to the office anyway (K4). */
  evenIfFar: z.boolean().default(false),
});
export type StaffCheckInInput = z.infer<typeof staffCheckInInput>;
export const staffCheckInResultSchema = z.object({
  /** Null = nothing is saved yet: they are too far away and haven't said to send it. */
  checkIn: staffCheckInSchema.nullable(),
  distance: z.number().int(),
});
export type StaffCheckInResult = z.infer<typeof staffCheckInResultSchema>;

export const approveCheckInsInput = z.object({
  ids: z.array(z.uuid()).min(1).max(500),
  /** For a day off. Left out: what the school picked in settings. */
  dayOffChoice: dayOffChoiceSchema.optional(),
});
export const refuseCheckInInput = z.object({ id: z.uuid(), reason: z.string().trim().min(2, "Type a short reason.").max(255) });
export const mySalarySlipInput = z.object({ organizationId: z.uuid(), slipId: z.uuid() });
