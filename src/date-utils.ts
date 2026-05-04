import { ValidationError } from "./errors.js";
import type { AvailableCampsite, DateOnly, SearchInput, SearchWindow } from "./models.js";

const DAY_MS = 24 * 60 * 60 * 1000;

const weekdayMap = new Map<string, number>([
  ["MON", 0],
  ["MONDAY", 0],
  ["TUE", 1],
  ["TUES", 1],
  ["TUESDAY", 1],
  ["WED", 2],
  ["WEDNESDAY", 2],
  ["THU", 3],
  ["THUR", 3],
  ["THURS", 3],
  ["THURSDAY", 3],
  ["FRI", 4],
  ["FRIDAY", 4],
  ["SAT", 5],
  ["SATURDAY", 5],
  ["SUN", 6],
  ["SUNDAY", 6],
]);

export function todayDateOnly(now = new Date()): DateOnly {
  return toDateOnly(now);
}

export function toDateOnly(date: Date): DateOnly {
  return date.toISOString().slice(0, 10) as DateOnly;
}

export function parseDateOnly(value: string, fieldName = "date"): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new ValidationError(`${fieldName} must be an ISO date string like YYYY-MM-DD`);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || toDateOnly(date) !== value) {
    throw new ValidationError(`${fieldName} is not a valid calendar date`);
  }
  return date;
}

export function addDays(dateOnly: string, days: number): DateOnly {
  const date = parseDateOnly(dateOnly);
  return toDateOnly(new Date(date.getTime() + days * DAY_MS));
}

export function compareDateOnly(a: string, b: string): number {
  return a.localeCompare(b);
}

export function buildSearchWindows(input: SearchInput, warnings: string[], now = new Date()): SearchWindow[] {
  const today = todayDateOnly(now);
  const rawWindows = input.dateWindows?.length
    ? input.dateWindows
    : input.startDate && input.endDate
      ? [{ startDate: input.startDate as DateOnly, endDate: input.endDate as DateOnly }]
      : [];

  if (rawWindows.length === 0) {
    throw new ValidationError("Provide startDate and endDate, or at least one dateWindows entry");
  }

  return rawWindows.map((window, index) => {
    const start = toDateOnly(parseDateOnly(window.startDate, `dateWindows[${index}].startDate`));
    const end = toDateOnly(parseDateOnly(window.endDate, `dateWindows[${index}].endDate`));
    if (compareDateOnly(end, today) < 0) {
      throw new ValidationError(`dateWindows[${index}].endDate is before today`);
    }
    if (compareDateOnly(end, start) <= 0) {
      throw new ValidationError(`dateWindows[${index}].endDate must be after startDate`);
    }
    if (compareDateOnly(start, today) < 0) {
      warnings.push(`Search start date ${start} was coerced to today (${today}).`);
      return { startDate: today, endDate: end };
    }
    return { startDate: start, endDate: end };
  });
}

export function getDateRange(window: SearchWindow): DateOnly[] {
  const dates: DateOnly[] = [];
  for (let current = window.startDate; compareDateOnly(current, window.endDate) < 0; current = addDays(current, 1)) {
    dates.push(current);
  }
  return dates;
}

export function parseWeekdays(weekdays?: string[] | null, weekendsOnly?: boolean | null): Set<number> | undefined {
  const selected = new Set<number>();
  if (weekendsOnly) {
    selected.add(4);
    selected.add(5);
  }
  for (const weekday of weekdays ?? []) {
    const parsed = weekdayMap.get(weekday.trim().toUpperCase());
    if (parsed === undefined) {
      throw new ValidationError(`Unknown weekday: ${weekday}`);
    }
    selected.add(parsed);
  }
  return selected.size > 0 ? selected : undefined;
}

export function weekdayNumber(dateOnly: string): number {
  const jsDay = parseDateOnly(dateOnly).getUTCDay();
  return (jsDay + 6) % 7;
}

export function buildSearchDays(windows: SearchWindow[], weekdays?: string[] | null, weekendsOnly?: boolean | null): DateOnly[] {
  const weekdayFilter = parseWeekdays(weekdays, weekendsOnly);
  const days = new Set<DateOnly>();
  for (const window of windows) {
    for (const day of getDateRange(window)) {
      if (!weekdayFilter || weekdayFilter.has(weekdayNumber(day))) {
        days.add(day);
      }
    }
  }
  return [...days].sort();
}

export function discoverMonths(days: string[]): DateOnly[] {
  return [...new Set(days.map((day) => `${day.slice(0, 7)}-01` as DateOnly))].sort();
}

export function overlapsWindows(result: AvailableCampsite, windows: SearchWindow[]): boolean {
  return windows.some(
    (window) =>
      compareDateOnly(result.bookingDate.slice(0, 10), window.startDate) >= 0 &&
      compareDateOnly(result.bookingEndDate.slice(0, 10), window.endDate) <= 0,
  );
}

export function consolidateConsecutiveNights(rows: AvailableCampsite[], nights: number): AvailableCampsite[] {
  if (nights === 1) return rows.map((row) => ({ ...row, bookingNights: 1, bookingEndDate: addDays(row.bookingDate.slice(0, 10), 1) }));

  const groups = new Map<string, AvailableCampsite[]>();
  for (const row of rows) {
    const key = `${row.provider}:${row.facilityId}:${row.campsiteId}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }

  const results: AvailableCampsite[] = [];
  for (const group of groups.values()) {
    const sorted = group.toSorted((a, b) => a.bookingDate.localeCompare(b.bookingDate));
    let run: AvailableCampsite[] = [];
    const flush = () => {
      if (run.length >= nights) {
        for (let index = 0; index <= run.length - nights; index += 1) {
          const first = run[index]!;
          results.push({
            ...first,
            bookingDate: first.bookingDate.slice(0, 10),
            bookingEndDate: addDays(first.bookingDate.slice(0, 10), nights),
            bookingNights: nights,
          });
        }
      }
      run = [];
    };

    for (const row of sorted) {
      const day = row.bookingDate.slice(0, 10);
      const previous = run.at(-1);
      if (!previous || day === addDays(previous.bookingDate.slice(0, 10), 1)) {
        run.push(row);
      } else {
        flush();
        run.push(row);
      }
    }
    flush();
  }
  return results;
}

export function filterAcrossSites(rows: AvailableCampsite[], selectedDays: DateOnly[], nights: number): AvailableCampsite[] {
  if (nights === 1) return rows;
  const availableDays = new Set(rows.map((row) => row.bookingDate.slice(0, 10)));
  const keepDays = new Set<string>();
  for (const start of selectedDays) {
    const required = Array.from({ length: nights }, (_, index) => addDays(start, index));
    if (required.every((day) => availableDays.has(day))) {
      required.forEach((day) => keepDays.add(day));
    }
  }
  return rows.filter((row) => keepDays.has(row.bookingDate.slice(0, 10)));
}
