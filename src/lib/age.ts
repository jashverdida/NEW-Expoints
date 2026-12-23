/**
 * Age gate maths.
 *
 * Deliberately dependency-free and free of `Date` string parsing so the same
 * functions run in the browser (live feedback while picking) and in the server
 * action (the check that actually counts). `new Date("2007-03-01")` parses as
 * UTC midnight while `new Date(2007, 2, 1)` parses as local — mixing the two is
 * how off-by-one-day age bugs happen, so neither appears here.
 *
 * ── ON NOT STORING ANY OF THIS ──
 * A birthdate is collected, checked, and thrown away. Under the Data Privacy
 * Act of 2012, age is sensitive personal information (Sec. 3(l)), and storing a
 * date of birth would upgrade our obligations and push us toward NPC
 * registration for no product benefit — we never need to know a user's birthday,
 * only that they cleared the bar once. So the birthdate reaches the server
 * action, gets converted to a yes/no, and is never written anywhere.
 */

/**
 * Minimum signup age.
 *
 * Owned here rather than alongside the Terms copy because the server action
 * needs it too, and `terms-copy.tsx` pulls in lucide icons that have no place
 * in a server bundle.
 */
export const MINIMUM_AGE = 18;

export type BirthdateParts = {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
};

/**
 * True when the parts describe a real calendar date.
 *
 * Round-tripping through UTC catches the cases a range check misses: 31
 * February, 31 April, and 29 February in a non-leap year all normalise to a
 * different date, so comparing the components back out rejects them.
 */
export function isRealDate({ year, month, day }: BirthdateParts): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;

  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

/** How many days long a given month is, so the day picker can't offer the 31st of June. */
export function daysInMonth(year: number, month: number): number {
  if (month < 1 || month > 12) return 31;
  // Day 0 of the next month is the last day of this one.
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Completed years between the birthdate and `today`.
 *
 * Counts whether this year's birthday has already passed rather than dividing
 * elapsed milliseconds, which drifts across leap years.
 */
export function ageFrom(birth: BirthdateParts, today: Date = new Date()): number {
  const age = today.getFullYear() - birth.year;
  const monthNow = today.getMonth() + 1;

  const birthdayPassed =
    monthNow > birth.month || (monthNow === birth.month && today.getDate() >= birth.day);

  return birthdayPassed ? age : age - 1;
}

/** `YYYY-MM-DD`, zero-padded. The only shape that crosses the network. */
export function toISODate({ year, month, day }: BirthdateParts): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Parses `YYYY-MM-DD`. Returns null on anything malformed or not a real date. */
export function parseISODate(value: string): BirthdateParts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;

  const parts = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
  return isRealDate(parts) ? parts : null;
}

export type AgeCheck =
  | { status: "incomplete" }
  | { status: "invalid" }
  | { status: "impossible" } // in the future, or implausibly distant past
  | { status: "underage"; age: number }
  | { status: "ok"; age: number };

/** The one place the gate's verdict is decided. Client and server both call it. */
export function checkAge(
  birth: Partial<BirthdateParts>,
  today: Date = new Date(),
): AgeCheck {
  const { year, month, day } = birth;
  if (!year || !month || !day) return { status: "incomplete" };
  if (!isRealDate({ year, month, day })) return { status: "invalid" };

  const age = ageFrom({ year, month, day }, today);
  if (age < 0 || age > 120) return { status: "impossible" };

  return age < MINIMUM_AGE ? { status: "underage", age } : { status: "ok", age };
}
