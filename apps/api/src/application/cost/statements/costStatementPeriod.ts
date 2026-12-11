/**
 * Calendar months in Europe/Rome (MONTHLY_BILLING_SPEC.md B1): the bounds of a statement period,
 * its close instant and the local day of a row. Pure functions over Intl; no other time zone logic.
 *
 * A month starts at 00:00 local time on its first day. Daylight-saving changes in Italy happen on the
 * last Sunday of March and October at 01:00 UTC, never at a month boundary, so the offset at the
 * start of a month is always well defined.
 */
import { COST_STATEMENT_CLOSE_DAY, COST_STATEMENT_FIRST_PERIOD, COST_STATEMENT_TIME_ZONE, costStatementPeriodSchema } from "@andy-code-cat/contracts";

const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: COST_STATEMENT_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
});

function localFields(instant: Date): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
    const map: Record<string, number> = {};
    for (const part of parts.formatToParts(instant)) {
        if (part.type !== "literal") map[part.type] = Number(part.value);
    }
    return { year: map.year!, month: map.month!, day: map.day!, hour: map.hour! % 24, minute: map.minute!, second: map.second! };
}

/** Local time minus UTC at `instant`, in ms (+1 h in winter, +2 h in summer). */
function offsetMs(instant: Date): number {
    const f = localFields(instant);
    const wall = Date.UTC(f.year, f.month - 1, f.day, f.hour, f.minute, f.second);
    return wall - (instant.getTime() - instant.getUTCMilliseconds());
}

/** 00:00 Europe/Rome of the given date, as an instant. */
function localMidnight(year: number, month: number, day: number): Date {
    const wall = Date.UTC(year, month - 1, day);
    const first = offsetMs(new Date(wall));
    let instant = wall - first;
    const second = offsetMs(new Date(instant));
    if (second !== first) instant = wall - second;
    return new Date(instant);
}

function split(period: string): { year: number; month: number } {
    return { year: Number(period.slice(0, 4)), month: Number(period.slice(5, 7)) };
}

function format(year: number, month: number): string {
    return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

export function isValidPeriod(value: unknown): value is string {
    return costStatementPeriodSchema.safeParse(value).success;
}

/** `period` moved by `months` (negative goes back). */
export function addMonths(period: string, months: number): string {
    const { year, month } = split(period);
    const index = year * 12 + (month - 1) + months;
    return format(Math.floor(index / 12), (index % 12) + 1);
}

/** The month's bounds: `from` inclusive, `to` exclusive. */
export function periodRange(period: string): { from: Date; to: Date } {
    const { year, month } = split(period);
    const next = split(addMonths(period, 1));
    return { from: localMidnight(year, month, 1), to: localMidnight(next.year, next.month, 1) };
}

/** When the month closes: 00:00 Europe/Rome on day COST_STATEMENT_CLOSE_DAY of the next month. */
export function closesAt(period: string): Date {
    const next = split(addMonths(period, 1));
    return localMidnight(next.year, next.month, COST_STATEMENT_CLOSE_DAY);
}

/** The month an instant falls in, in Europe/Rome. */
export function periodOf(instant: Date): string {
    const f = localFields(instant);
    return format(f.year, f.month);
}

/** 00:00 Europe/Rome of the day an instant falls in: the start of a daily cap's window. */
export function dayStartOf(instant: Date): Date {
    const f = localFields(instant);
    return localMidnight(f.year, f.month, f.day);
}

/** The local day of an instant, "YYYY-MM-DD". */
export function localDay(instant: Date): string {
    const f = localFields(instant);
    return `${format(f.year, f.month)}-${String(f.day).padStart(2, "0")}`;
}

/** Every day of the month, "YYYY-MM-DD", in order. */
export function daysOfPeriod(period: string): string[] {
    const { year, month } = split(period);
    const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return Array.from({ length: count }, (_, index) => `${period}-${String(index + 1).padStart(2, "0")}`);
}

/** Months from `first` to `last` inclusive, newest first. Empty when `first` is after `last`. */
export function periodsBetween(first: string, last: string): string[] {
    const result: string[] = [];
    for (let period = last; period >= first; period = addMonths(period, -1)) result.push(period);
    return result;
}

/** Months whose close instant has passed at `now`, from the first statement month on, oldest first. */
export function duePeriods(now: Date, first: string = COST_STATEMENT_FIRST_PERIOD): string[] {
    const result: string[] = [];
    for (let period = first; closesAt(period).getTime() <= now.getTime(); period = addMonths(period, 1)) result.push(period);
    return result;
}
