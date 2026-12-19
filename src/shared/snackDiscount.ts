/**
 * Canonical Snack Purchase Discount Engine
 * Home Recipe Foods HR & Payroll
 *
 * Rules:
 * - Default discount for NEW snack purchase entries: 15%
 * - Legacy snack purchase records WITHOUT discount fields: strictly 0% (never assume 15%)
 * - Valid discount range: 0% to 100% inclusive
 * - Formula:
 *     discountAmount = grossAmount * discountPercent / 100
 *     netAmount = grossAmount - discountAmount
 * - Salary Sheet & Salary Slip ALWAYS deduct netAmount (never grossAmount, never double-discount).
 */

export const DEFAULT_SNACK_DISCOUNT_PERCENT = 15;
export const LEGACY_SNACK_DISCOUNT_PERCENT = 0;

export interface SnackDiscountCalculation {
  grossAmount: number;
  discountPercent: number;
  discountAmount: number;
  netAmount: number;
}

export interface ResolvedSnackAmounts extends SnackDiscountCalculation {
  hasDiscountInfo: boolean;
}

const BENGALI_DIGIT_MAP: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

export function toAsciiDigits(raw: unknown): string {
  return String(raw ?? '').replace(/[০-৯]/g, (d) => BENGALI_DIGIT_MAP[d] ?? d);
}

/**
 * Safely parses numbers from Firestore/API/Excel values including numeric strings
 * with commas, currency symbols (৳, BDT, Tk), % signs, or Bengali digits.
 * Returns null when empty or non-numeric.
 */
export function parseMoneyNumber(raw: unknown): number | null {
  if (raw === '' || raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const cleaned = toAsciiDigits(raw)
    .replace(/,/g, '')
    .replace(/[৳%]/g, '')
    .replace(/\b(bdt|tk|taka)\b/gi, '')
    .trim();
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Validates and parses a discount percentage input (0–100 inclusive).
 * Returns null if invalid (non-numeric, negative, or > 100).
 */
export function parseValidDiscountPercent(raw: unknown): number | null {
  const num = parseMoneyNumber(raw);
  if (num === null || num < 0 || num > 100) return null;
  return roundMoney(num);
}

/**
 * Calculates Discount Amount and Net Snack Amount from Gross Amount and Discount %.
 * Throws an Error on invalid Gross Amount (<= 0) or Discount % (< 0 or > 100).
 */
export function calculateSnackDiscount(
  grossAmountInput: unknown,
  discountPercentInput: unknown
): SnackDiscountCalculation {
  const gross = parseMoneyNumber(grossAmountInput);
  if (gross === null || gross <= 0) {
    throw new Error('নাস্তার মোট মূল্য অবশ্যই ০-এর বেশি হতে হবে।');
  }
  const discountPercent = parseValidDiscountPercent(discountPercentInput);
  if (discountPercent === null) {
    throw new Error('ডিসকাউন্ট অবশ্যই ০% থেকে ১০০%-এর মধ্যে হতে হবে।');
  }

  const roundedGross = roundMoney(gross);
  const discountAmount = roundMoney((roundedGross * discountPercent) / 100);
  const netAmount = Math.max(0, roundMoney(roundedGross - discountAmount));

  return {
    grossAmount: roundedGross,
    discountPercent,
    discountAmount,
    netAmount,
  };
}

/**
 * Safe live-preview calculator for forms (returns zeroes safely while typing).
 */
export function previewSnackDiscount(
  grossAmountInput: unknown,
  discountPercentInput: unknown
): SnackDiscountCalculation & { isValid: boolean; errorMessage: string } {
  const grossNum = parseMoneyNumber(grossAmountInput);
  const hasGross = grossNum !== null && grossNum > 0;
  const pct = parseValidDiscountPercent(discountPercentInput);

  if (String(grossAmountInput ?? '').trim() !== '' && (grossNum === null || grossNum <= 0)) {
    return {
      grossAmount: 0,
      discountPercent: pct ?? 0,
      discountAmount: 0,
      netAmount: 0,
      isValid: false,
      errorMessage: 'মোট মূল্য অবশ্যই ০-এর বেশি হতে হবে।',
    };
  }

  if (pct === null) {
    return {
      grossAmount: hasGross ? roundMoney(grossNum) : 0,
      discountPercent: 0,
      discountAmount: 0,
      netAmount: hasGross ? roundMoney(grossNum) : 0,
      isValid: false,
      errorMessage: 'ডিসকাউন্ট ০% থেকে ১০০%-এর মধ্যে হতে হবে।',
    };
  }

  const safeGross = hasGross ? roundMoney(grossNum) : 0;
  const discountAmount = roundMoney((safeGross * pct) / 100);
  const netAmount = Math.max(0, roundMoney(safeGross - discountAmount));

  return {
    grossAmount: safeGross,
    discountPercent: pct,
    discountAmount,
    netAmount,
    isValid: hasGross,
    errorMessage: '',
  };
}

/**
 * Normalizes a stored snack purchase record (Firestore or SQL) into canonical amounts.
 * Legacy records without explicit discount fields are strictly treated as 0% discount.
 * NEVER assumes 15% on old records and NEVER double-discounts.
 */
export function resolveSnackRecordAmounts(raw: {
  amount?: unknown;
  grossAmount?: unknown;
  discountPercent?: unknown;
  discountAmount?: unknown;
  netAmount?: unknown;
}): ResolvedSnackAmounts {
  const parsedGross = parseMoneyNumber(raw.grossAmount);
  const parsedPct = parseMoneyNumber(raw.discountPercent);
  const parsedDiscAmt = parseMoneyNumber(raw.discountAmount);
  const parsedNet = parseMoneyNumber(raw.netAmount);
  const parsedAmount = parseMoneyNumber(raw.amount);

  const hasExplicitGross = parsedGross !== null;
  const hasExplicitPct = parsedPct !== null;
  const hasExplicitDiscAmt = parsedDiscAmt !== null;
  const hasExplicitNet = parsedNet !== null;

  const fallbackAmount = parsedAmount !== null ? Math.max(0, roundMoney(parsedAmount)) : 0;

  // Legacy record with NO discount fields -> strictly 0% discount
  if (!hasExplicitGross && !hasExplicitPct && !hasExplicitDiscAmt && !hasExplicitNet) {
    return {
      grossAmount: fallbackAmount,
      discountPercent: LEGACY_SNACK_DISCOUNT_PERCENT,
      discountAmount: 0,
      netAmount: fallbackAmount,
      hasDiscountInfo: false,
    };
  }

  const grossAmount = hasExplicitGross
    ? Math.max(0, roundMoney(parsedGross))
    : hasExplicitNet && !hasExplicitPct && !hasExplicitDiscAmt
    ? Math.max(0, roundMoney(parsedNet))
    : fallbackAmount;

  const discountPercent =
    hasExplicitPct && parsedPct >= 0 && parsedPct <= 100 ? roundMoney(parsedPct) : 0;

  const discountAmount = hasExplicitDiscAmt
    ? Math.max(0, Math.min(grossAmount, roundMoney(parsedDiscAmt)))
    : roundMoney((grossAmount * discountPercent) / 100);

  const netAmount = hasExplicitNet
    ? Math.max(0, roundMoney(parsedNet))
    : Math.max(0, roundMoney(grossAmount - discountAmount));

  return {
    grossAmount,
    discountPercent,
    discountAmount,
    netAmount,
    hasDiscountInfo: true,
  };
}

function formatDateInDhakaYMD(dateObj: Date): string {
  try {
    if (Number.isNaN(dateObj.getTime())) return '';
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const out = formatter.format(dateObj);
    if (/^\d{4}-\d{2}-\d{2}$/.test(out)) return out;
  } catch {
    // Fallback to UTC parts below
  }
  const y = dateObj.getUTCFullYear();
  const m = String(dateObj.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Normalizes a date value to YYYY-MM-DD cleanly.
 * Supports:
 * - YYYY-M-D / YYYY-MM-DD / YYYY/MM/DD (including ISO timestamps and Bengali digits)
 * - DD/MM/YYYY / DD-MM-YYYY (common Bangladesh date entry format)
 * - Firestore Timestamp objects ({ toDate() } or { seconds })
 * - JavaScript Date objects
 */
export function normalizeLooseYMD(raw: unknown): string {
  if (!raw) return '';

  // Firestore Timestamp with toDate()
  if (typeof raw === 'object' && raw !== null) {
    const maybeTs = raw as { toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof maybeTs.toDate === 'function') {
      return formatDateInDhakaYMD(maybeTs.toDate());
    }
    if (raw instanceof Date) {
      return formatDateInDhakaYMD(raw);
    }
    if (typeof maybeTs.seconds === 'number' && Number.isFinite(maybeTs.seconds)) {
      return formatDateInDhakaYMD(new Date(maybeTs.seconds * 1000));
    }
    if (typeof maybeTs._seconds === 'number' && Number.isFinite(maybeTs._seconds)) {
      return formatDateInDhakaYMD(new Date(maybeTs._seconds * 1000));
    }
  }

  const s = toAsciiDigits(raw).trim();
  if (!s) return '';

  // YYYY-MM-DD or YYYY/MM/DD (optional time suffix)
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    const mn = Number(m);
    const dn = Number(d);
    if (mn >= 1 && mn <= 12 && dn >= 1 && dn <= 31) {
      return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY (standard BD format)
  const dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const [, d, m, y] = dmyMatch;
    const mn = Number(m);
    const dn = Number(d);
    if (mn >= 1 && mn <= 12 && dn >= 1 && dn <= 31) {
      return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
  }

  return s;
}
