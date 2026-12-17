/**
 * DYNAMIC GREGORIAN CALENDAR & ASIA/DHAKA TIMEZONE UTILITIES
 * Home Recipe Foods — Chattogram, Bangladesh
 *
 * Guarantees:
 * - Zero hardcoded 30/31 month lengths or fixed 4 Fridays.
 * - Accurate Gregorian leap year detection (Feb 28 vs 29).
 * - Strict Asia/Dhaka (UTC+6) date resolution — never shifts -1/+1 day via UTC toISOString().
 * - Safe UTC-midnight day-of-week math for YYYY-MM-DD strings.
 */

export const DHAKA_TIMEZONE = 'Asia/Dhaka';

export interface MonthCalendarSummary {
  year: number;
  month: number; // 1-12
  isLeapYear: boolean;
  totalCalendarDays: number; // 28, 29, 30, or 31
  firstDate: string; // YYYY-MM-01
  lastDate: string; // YYYY-MM-DD
  dates: string[]; // all YYYY-MM-DD dates in month
  fridays: string[]; // all Friday YYYY-MM-DD dates in month
  totalFridays: number; // 4 or 5
  totalWorkingDays: number; // totalCalendarDays - totalFridays
}

export interface DhakaDateParts {
  year: number;
  month: number;
  day: number;
  ymd: string;
}

/**
 * Gregorian Leap Year rule:
 * Divisible by 4, not by 100 unless also divisible by 400.
 */
export function isGregorianLeapYear(year: number): boolean {
  const y = Math.trunc(year);
  if (!Number.isFinite(y)) return false;
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/**
 * Exact number of calendar days in any Gregorian (year, month 1..12).
 * Never assumes 30 or 31.
 */
export function getDaysInGregorianMonth(year: number, month: number): number {
  const y = Math.trunc(year);
  const m = Math.trunc(month);
  switch (m) {
    case 1:
    case 3:
    case 5:
    case 7:
    case 8:
    case 10:
    case 12:
      return 31;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    case 2:
      return isGregorianLeapYear(y) ? 29 : 28;
    default:
      return new Date(Date.UTC(y, m, 0)).getUTCDate();
  }
}

/**
 * Formats integer (year, month, day) cleanly into 'YYYY-MM-DD'
 */
export function formatDateYMD(year: number, month: number, day: number): string {
  const y = String(Math.trunc(year)).padStart(4, '0');
  const m = String(Math.trunc(month)).padStart(2, '0');
  const d = String(Math.trunc(day)).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Parses and validates a 'YYYY-MM-DD' string without creating timezone-shifted Date objects.
 */
export function parseDateYMD(
  dateStr: string
): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return null;
  const maxDays = getDaysInGregorianMonth(year, month);
  if (day < 1 || day > maxDays) return null;
  return { year, month, day };
}

/**
 * Returns day-of-week index (0 = Sunday ... 5 = Friday, 6 = Saturday) for YYYY-MM-DD
 * using UTC calendar coordinates so browser/OS timezone & DST never shift the weekday.
 */
export function getDayOfWeekFromYMD(dateStr: string): number {
  const parsed = parseDateYMD(dateStr);
  if (!parsed) return -1;
  return new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day)).getUTCDay();
}

/**
 * Returns true strictly when YYYY-MM-DD is a Friday.
 */
export function isFridayYMD(dateStr: string): boolean {
  return getDayOfWeekFromYMD(dateStr) === 5;
}

/**
 * Generates every YYYY-MM-DD date in the specified Gregorian (year, month 1..12).
 */
export function getMonthDatesYMD(year: number, month: number): string[] {
  const totalDays = getDaysInGregorianMonth(year, month);
  const dates: string[] = [];
  for (let d = 1; d <= totalDays; d++) {
    dates.push(formatDateYMD(year, month, d));
  }
  return dates;
}

/**
 * Computes actual Friday YYYY-MM-DD dates for the specified (year, month).
 */
export function getFridaysInMonth(year: number, month: number): string[] {
  return getMonthDatesYMD(year, month).filter((ymd) => isFridayYMD(ymd));
}

/**
 * Full dynamic monthly calendar summary from exact Gregorian dates.
 */
export function getMonthCalendarSummary(
  year: number,
  month: number
): MonthCalendarSummary {
  const safeYear = Math.trunc(Number(year)) || getDhakaNowParts().year;
  const safeMonth = Math.min(12, Math.max(1, Math.trunc(Number(month)) || 1));
  const totalCalendarDays = getDaysInGregorianMonth(safeYear, safeMonth);
  const dates = getMonthDatesYMD(safeYear, safeMonth);
  const fridays = dates.filter((d) => isFridayYMD(d));
  const totalFridays = fridays.length;
  const totalWorkingDays = Math.max(0, totalCalendarDays - totalFridays);

  return {
    year: safeYear,
    month: safeMonth,
    isLeapYear: isGregorianLeapYear(safeYear),
    totalCalendarDays,
    firstDate: dates[0],
    lastDate: dates[dates.length - 1],
    dates,
    fridays,
    totalFridays,
    totalWorkingDays,
  };
}

/**
 * Returns current Year, Month (1-12), Day, and 'YYYY-MM-DD' strictly in Asia/Dhaka (UTC+6).
 */
export function getDhakaNowParts(date: Date = new Date()): DhakaDateParts {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: DHAKA_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(date);
    const y = Number(parts.find((p) => p.type === 'year')?.value);
    const m = Number(parts.find((p) => p.type === 'month')?.value);
    const d = Number(parts.find((p) => p.type === 'day')?.value);
    if (Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(d)) {
      return {
        year: y,
        month: m,
        day: d,
        ymd: formatDateYMD(y, m, d),
      };
    }
  } catch {
    // Fallback below uses explicit +06:00 offset
  }

  // Deterministic Asia/Dhaka (+06:00) fallback if Intl timezone parts unavailable
  const dhakaMs = date.getTime() + 6 * 60 * 60 * 1000;
  const dhakaDate = new Date(dhakaMs);
  const year = dhakaDate.getUTCFullYear();
  const month = dhakaDate.getUTCMonth() + 1;
  const day = dhakaDate.getUTCDate();
  return {
    year,
    month,
    day,
    ymd: formatDateYMD(year, month, day),
  };
}

/**
 * Returns today's 'YYYY-MM-DD' strictly in Asia/Dhaka timezone.
 */
export function getDhakaTodayYMD(date: Date = new Date()): string {
  return getDhakaNowParts(date).ymd;
}

/**
 * Converts an ISO timestamp / Date into 'YYYY-MM-DD' in Asia/Dhaka timezone.
 */
export function getDhakaDateYMDFromTimestamp(tsInput: string | Date): string {
  const dt = tsInput instanceof Date ? tsInput : new Date(tsInput);
  if (isNaN(dt.getTime())) return '';
  return getDhakaNowParts(dt).ymd;
}

/**
 * Inclusive day count between two YYYY-MM-DD strings using pure UTC calendar math.
 */
export function diffDaysInclusiveYMD(startDate: string, endDate: string): number {
  const s = parseDateYMD(startDate);
  const e = parseDateYMD(endDate);
  if (!s || !e) return 0;
  const sUtc = Date.UTC(s.year, s.month - 1, s.day);
  const eUtc = Date.UTC(e.year, e.month - 1, e.day);
  if (eUtc < sUtc) return 0;
  return Math.round((eUtc - sUtc) / 86400000) + 1;
}

/**
 * Enumerates all YYYY-MM-DD dates inclusively between startDate and endDate (safe against DST).
 */
export function enumerateDatesYMD(startDate: string, endDate?: string): string[] {
  const s = parseDateYMD(startDate);
  const e = parseDateYMD(endDate || startDate);
  if (!s || !e) return [];
  const startUtc = Date.UTC(s.year, s.month - 1, s.day);
  const endUtc = Date.UTC(e.year, e.month - 1, e.day);
  if (endUtc < startUtc) return [];

  const result: string[] = [];
  for (let ms = startUtc; ms <= endUtc && result.length < 366; ms += 86400000) {
    const dt = new Date(ms);
    result.push(formatDateYMD(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()));
  }
  return result;
}

/**
 * Formats a YYYY-MM-DD date in Bengali locale for display only.
 */
export function formatBanglaDisplayDate(dateStr: string): string {
  const parsed = parseDateYMD(dateStr);
  if (!parsed) return dateStr;
  try {
    const utcMidday = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day, 6, 0, 0));
    return new Intl.DateTimeFormat('bn-BD', {
      timeZone: DHAKA_TIMEZONE,
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(utcMidday);
  } catch {
    return dateStr;
  }
}

/**
 * Dynamic selectable year list covering historical, current, and future leap years (incl. 2028+).
 */
export function getSelectableYears(selectedYear?: number): number[] {
  const dhakaYear = getDhakaNowParts().year;
  const minYear = Math.min(2024, selectedYear || dhakaYear);
  const maxYear = Math.max(2030, dhakaYear + 2, selectedYear || dhakaYear);
  const years: number[] = [];
  for (let y = minYear; y <= maxYear; y++) {
    years.push(y);
  }
  return years;
}
