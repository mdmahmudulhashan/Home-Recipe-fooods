/**
 * Canonical 3×3 inch Employee Salary Slip geometry & pagination helpers
 * A4 Portrait: 210 mm × 297 mm
 * Slip Size:   76.2 mm × 76.2 mm (exact 3 × 3 inch)
 * Grid:        2 columns × 3 rows = 6 slips per A4 page
 *
 * Math verification:
 *   Grid width  = 2 × 76.2 + 1 × 14   = 166.4 mm  -> Side margin = (210 - 166.4) / 2 = 21.8 mm
 *   Grid height = 3 × 76.2 + 2 × 10   = 248.6 mm  -> Top/Bottom  = (297 - 248.6) / 2 = 24.2 mm
 * Both margins far exceed typical printer non-printable edges (5–6 mm).
 */

export const SLIP_LAYOUT = {
  slipWidthMm: 76.2,
  slipHeightMm: 76.2,
  a4WidthMm: 210,
  a4HeightMm: 297,
  columns: 2,
  rows: 3,
  slipsPerPage: 6,
  gapXMm: 14,
  gapYMm: 10,
  pagePadXMm: 21.8,
  pagePadYMm: 24.2,
} as const;

/**
 * Shared internal card dimensions (inside 76.2 mm × 76.2 mm outer box).
 * Vertical height budget verification (with 0.35mm border top/bottom = 0.7mm):
 *   Inner height = 76.2 - 0.7 - 2.2 - 2.2 = 71.1 mm
 *   Header (logo + company + month + padding/border) = ~9.8 mm (max 13.0 mm for 2 lines)
 *   Employee band (18 mm photo + 3.6 mm pad + 0.25 mm border) = 21.85 mm
 *   5 Salary rows (~4.9 mm each min) = 24.5 mm
 *   Net Payable box + margin = ~9.6 mm
 *   Total = ~65.75 mm (worst-case 2-line header = 68.95 mm) <= 71.1 mm inner height.
 */
export const SLIP_CARD_METRICS = {
  borderMm: 0.35,
  padTopMm: 2.2,
  padBottomMm: 2.2,
  padXMm: 2.8,
  logoMaxHeightMm: 6.5,
  logoMaxWidthMm: 13.5,
  photoSizeMm: 18,
  photoRadiusMm: 1.6,
  netBoxPadTopMm: 1.5,
  netBoxPadBottomMm: 2.0,
  netBoxPadXMm: 2.4,
} as const;

export function getCompanyNameFontPt(name: string): number {
  const len = (name || '').trim().length;
  if (len > 30) return 6.9;
  if (len > 22) return 7.6;
  return 8.3;
}

export function getEmployeeNameFontPt(name: string): number {
  const len = (name || '').trim().length;
  if (len > 38) return 6.8;
  if (len > 26) return 7.4;
  return 8.2;
}

export function getNetPayableValueFontPt(formattedAmount: string): number {
  const len = (formattedAmount || '').trim().length;
  if (len > 11) return 8.4;
  if (len > 9) return 9.1;
  return 9.8;
}

export const BENGALI_MONTH_NAMES: Record<number, string> = {
  1: 'জানুয়ারি',
  2: 'ফেব্রুয়ারি',
  3: 'মার্চ',
  4: 'এপ্রিল',
  5: 'মে',
  6: 'জুন',
  7: 'জুলাই',
  8: 'আগস্ট',
  9: 'সেপ্টেম্বর',
  10: 'অক্টোবর',
  11: 'নভেম্বর',
  12: 'ডিসেম্বর',
};

export interface SalarySlipItem {
  employeeId: number;
  employeeCode: string;
  officialEmployeeNumber?: string;
  fullName: string;
  photoUrl?: string;
  departmentId: number;
  departmentName?: string;
  designationName?: string;
  month: number;
  year: number;
  totalCalendarDays: number;
  totalFridaysInMonth: number;
  fridayWorkedDays?: number;
  fridayExtraPayableDays?: number;
  fridayBonusEligible?: boolean | null;
  regularPaidDays: number;
  totalDays: number;
  basicSalary: number;
  dailySalary: number;
  monthlyBonus: number;
  regularSalary: number;
  overtimePay: number;
  grossSalary: number;
  totalAdvance: number;
  totalSnack: number;
  totalSnackGross?: number;
  totalSnackDiscount?: number;
  payableSalary: number;
  isFinalizedSnapshot?: boolean;
  pendingAdvanceAmount?: number;
  pendingAdvanceCount?: number;
  finalizedAt?: string;
  employmentStatus?: string;
  isTerminated?: boolean;
}

export function formatSlipMonthYear(month: number, year: number): string {
  const mLabel = BENGALI_MONTH_NAMES[Number(month)] || String(month);
  return `${mLabel} ${year}`;
}

export function formatSlipTaka(amount: number | string | null | undefined): string {
  const parsed = Number(amount);
  const n = Number.isFinite(parsed) ? Math.round(parsed) : 0;
  return `৳${n.toLocaleString('en-IN')}`;
}

/**
 * Strictly deduplicates salary slips by employeeId so no employee can ever appear twice.
 */
export function deduplicateSalarySlips<T extends { employeeId: number }>(rows: T[]): T[] {
  const seen = new Set<number>();
  const unique: T[] = [];
  for (const row of rows) {
    const id = Number(row.employeeId);
    if (!Number.isFinite(id) || id <= 0 || seen.has(id)) continue;
    seen.add(id);
    unique.push(row);
  }
  return unique;
}

/**
 * Splits deduplicated slips into fixed pages of 6 slips (2 columns × 3 rows).
 * For 125 employees -> 21 pages (20 × 6 + 1 × 5).
 */
export function paginateSalarySlips<T extends { employeeId: number }>(
  rows: T[],
  perPage: number = SLIP_LAYOUT.slipsPerPage
): T[][] {
  const clean = deduplicateSalarySlips(rows);
  if (clean.length === 0) return [];
  const pages: T[][] = [];
  for (let i = 0; i < clean.length; i += perPage) {
    pages.push(clean.slice(i, i + perPage));
  }
  return pages;
}
