import * as XLSX from 'xlsx';
import {
  BulkImportValidationSummary,
  DepartmentCountBreakdown,
  ExistingEmployeeMatch,
  HistoricalPayrollSnapshot,
  ParsedEmployeeRow,
} from '../types/bulkImport.ts';
import { computeProfileCompleteness } from './profileCompleteness.ts';

const BENGALI_TO_ENGLISH_DIGITS: Record<string, string> = {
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

export function normalizeDigits(input: string): string {
  return String(input || '').replace(/[০-৯]/g, (ch) => BENGALI_TO_ENGLISH_DIGITS[ch] ?? ch);
}

export function normalizeTextKey(input: string): string {
  return normalizeDigits(String(input || ''))
    .toLowerCase()
    .replace(/[\s\-_.,()[\]/]+/g, '')
    .trim();
}

function parseNumericValue(raw: string | number | undefined): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (!raw) return 0;
  const cleaned = normalizeDigits(String(raw)).replace(/[^\d.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function detectEmploymentTypeFromName(
  name: string,
  explicitType?: string
): 'Full Time' | 'Part Time' | 'Contract' | 'Temporary' {
  if (explicitType) {
    const t = explicitType.trim().toLowerCase();
    if (t.includes('part')) return 'Part Time';
    if (t.includes('contract')) return 'Contract';
    if (t.includes('temp')) return 'Temporary';
    if (t.includes('full')) return 'Full Time';
  }
  if (/\bp\.?\s*t\b/i.test(name)) {
    return 'Part Time';
  }
  return 'Full Time';
}

function normalizeStatusValue(
  raw?: string
): 'Active' | 'Inactive' | 'Resigned' | 'Terminated' {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'inactive' || s === 'নিষ্ক্রিয়') return 'Inactive';
  if (s === 'resigned' || s === 'পদত্যাগ') return 'Resigned';
  if (s === 'terminated' || s === 'চাকরিচ্যুত') return 'Terminated';
  return 'Active';
}

function buildParsedRow(
  partial: Partial<ParsedEmployeeRow> & {
    rowNumber: number;
    fullName: string;
    departmentRawName: string;
  }
): ParsedEmployeeRow {
  const officialEmployeeNumber = String(partial.officialEmployeeNumber || '').trim();
  const hasOfficialEmployeeNumber = Boolean(officialEmployeeNumber);
  const fullName = String(partial.fullName || '').trim();
  const departmentRawName = String(partial.departmentRawName || '').trim();
  const branchName = String(partial.branchName || '').trim();
  const mobile = String(partial.mobile || '').trim();
  const joiningDate = String(partial.joiningDate || '').trim();
  const currentAddress = String(partial.currentAddress || '').trim();
  const permanentAddress = String(partial.permanentAddress || '').trim();
  const dateOfBirth = String(partial.dateOfBirth || '').trim();
  const nid = String(partial.nid || '').trim();
  const emergencyContact = String(partial.emergencyContact || '').trim();
  const email = String(partial.email || '').trim();
  const basicSalary = Math.max(0, Number(partial.basicSalary || 0) || 0);

  const validationErrors: string[] = [];
  const validationWarnings: string[] = [];

  if (!fullName) {
    validationErrors.push('কর্মচারীর নাম খালি রাখা যাবে না।');
  }
  if (!departmentRawName) {
    validationErrors.push('বিভাগের নাম (Department) আবশ্যক।');
  }
  if (basicSalary < 0 || Number.isNaN(basicSalary)) {
    validationErrors.push('মূল বেতন বৈধ সংখ্যা হতে হবে।');
  }

  if (!hasOfficialEmployeeNumber) {
    validationWarnings.push('Employee Number (নং) নেই — ডাটাবেস আইডি স্বয়ংক্রিয়ভাবে তৈরি হবে');
  }
  if (!mobile) {
    validationWarnings.push('মোবাইল নম্বর দেওয়া হয়নি (পরে যুক্ত করা যাবে)');
  }
  if (!joiningDate) {
    validationWarnings.push('যোগদানের তারিখ নেই (পরে যুক্ত করা যাবে)');
  }

  const completeness = computeProfileCompleteness({
    fullName,
    mobile,
    currentAddress,
    permanentAddress,
    dateOfBirth,
    nid,
    emergencyContact,
    joiningDate,
    hasOfficialEmployeeNumber,
    officialEmployeeNumber,
  });

  return {
    rowId: partial.rowId || `row_${partial.rowNumber}_${Math.random().toString(36).slice(2, 7)}`,
    rowNumber: partial.rowNumber,
    sourceLine: partial.sourceLine,
    fullName,
    hasOfficialEmployeeNumber,
    officialEmployeeNumber,
    departmentRawName,
    branchName,
    designationRawName: String(partial.designationRawName || '').trim(),
    employmentType: partial.employmentType || detectEmploymentTypeFromName(fullName),
    employmentStatus: partial.employmentStatus || 'Active',
    salaryType: partial.salaryType || 'Monthly',
    basicSalary,
    joiningDate,
    mobile,
    emergencyContact,
    bloodGroup: String(partial.bloodGroup || '').trim(),
    email,
    nid,
    dateOfBirth,
    currentAddress,
    permanentAddress,
    historicalPayroll: partial.historicalPayroll,
    duplicateStatus: validationErrors.length > 0 ? 'INVALID' : 'NEW',
    duplicateReason: validationErrors.length > 0 ? validationErrors[0] : '',
    resolutionAction: validationErrors.length > 0 ? 'SKIP' : 'CREATE_NEW',
    validationErrors,
    validationWarnings,
    profileCompletionStatus: completeness.status,
    missingFields: completeness.missingFields,
  };
}

/**
 * Parses the uploaded November 2026 payroll sheet text format (or any department-grouped salary sheet text).
 */
export function parsePayrollSheetText(text: string): {
  rows: ParsedEmployeeRow[];
  expectedDeptCounts: Record<string, number>;
  detectedPeriod: { year: number; month: number; label: string };
} {
  const lines = String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n');

  let currentDepartment = '';
  const expectedDeptCounts: Record<string, number> = {};
  const rows: ParsedEmployeeRow[] = [];
  let rowCounter = 0;

  let periodLabel = 'নভেম্বর ২০২৬';
  let year = 2026;
  let month = 11;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const line = rawLine.trim();
    if (!line) continue;

    // Detect sheet header
    if (line.startsWith('বেতন শিট')) {
      periodLabel = line.replace(/^বেতন শিট\s*[-–:]?\s*/u, '').trim() || periodLabel;
      const normalizedHeader = normalizeDigits(line);
      const yearMatch = normalizedHeader.match(/(20\d{2})/);
      if (yearMatch) year = Number(yearMatch[1]);
      if (line.includes('নভেম্বর')) month = 11;
      else if (line.includes('ডিসেম্বর')) month = 12;
      else if (line.includes('অক্টোবর')) month = 10;
      continue;
    }

    // Ignore decorative separator / helper lines
    if (
      /^=+$/.test(line) ||
      line.startsWith('বিভাগের মোট') ||
      line.startsWith('(নতুন কর্মচারী')
    ) {
      continue;
    }

    // Department header line: "বিভাগ: দোকান (65 জন)"
    const deptMatch = line.match(/^বিভাগ:\s*(.+?)(?:\s*\(([০-৯\d]+)\s*জন\))?\s*$/u);
    if (deptMatch) {
      currentDepartment = deptMatch[1].trim();
      if (deptMatch[2]) {
        expectedDeptCounts[currentDepartment] = Number(normalizeDigits(deptMatch[2]));
      }
      continue;
    }

    // Employee item line: "1. মহশীন -১ (নং 3)" or "8. ফাহিম-৩" or "3. ঋষি- C (নং 3)"
    const empHeaderMatch = line.match(
      /^([০-৯\d]+)\.\s*(.+?)(?:\s*\(নং\s*([^)]+)\))?\s*$/u
    );
    if (empHeaderMatch && currentDepartment) {
      const fullName = empHeaderMatch[2].trim();
      const officialNumberRaw = empHeaderMatch[3]
        ? normalizeDigits(empHeaderMatch[3]).trim()
        : '';

      // Peek at next non-empty line for pipe-separated metrics
      let metricsLine = '';
      let lookaheadIdx = i + 1;
      while (lookaheadIdx < lines.length && !lines[lookaheadIdx].trim()) {
        lookaheadIdx++;
      }
      if (lookaheadIdx < lines.length) {
        const candidate = lines[lookaheadIdx].trim();
        if (
          candidate.includes('মূল বেতন:') ||
          candidate.includes('শাখা:') ||
          candidate.includes('পাওনা বেতন:')
        ) {
          metricsLine = candidate;
          i = lookaheadIdx; // consume metrics line
        }
      }

      let branchName = '';
      let basicSalary = 0;
      let oneDaySalary = 0;
      let totalDays = 0;
      let daysSalary = 0;
      let bonus = 0;
      let grossSalary = 0;
      let purchasedSnacks = 0;
      let snackDiscount15 = 0;
      let netSnackDeduction = 0;
      let advance = 0;
      let payableSalary = 0;

      if (metricsLine) {
        const parts = metricsLine.split('|').map((p) => p.trim());
        for (const part of parts) {
          const colonIdx = part.indexOf(':');
          if (colonIdx === -1) continue;
          const key = part.slice(0, colonIdx).trim();
          const val = part.slice(colonIdx + 1).trim();

          if (key === 'শাখা') {
            branchName = val;
          } else if (key === 'মূল বেতন') {
            basicSalary = parseNumericValue(val);
          } else if (key === '১ দিন') {
            oneDaySalary = parseNumericValue(val);
          } else if (key === 'মোট দিন') {
            totalDays = parseNumericValue(val);
          } else if (key === 'দিনের বেতন') {
            daysSalary = parseNumericValue(val);
          } else if (key === 'বোনাস') {
            bonus = parseNumericValue(val);
          } else if (key === 'মোট বেতন') {
            grossSalary = parseNumericValue(val);
          } else if (key === 'ক্রয়কৃত নাস্তা' || key === 'ক্রয়কৃত নাস্তা') {
            purchasedSnacks = parseNumericValue(val);
          } else if (key === '১৫% ছাড়' || key === '১৫% ছাড়') {
            snackDiscount15 = parseNumericValue(val);
          } else if (key === 'মোট নাস্তা') {
            netSnackDeduction = parseNumericValue(val);
          } else if (key === 'অগ্রিম') {
            advance = parseNumericValue(val);
          } else if (key === 'পাওনা বেতন') {
            payableSalary = parseNumericValue(val);
          }
        }
      }

      const historicalPayroll: HistoricalPayrollSnapshot = {
        year,
        month,
        monthLabel: periodLabel,
        departmentRawName: currentDepartment,
        branchName,
        basicSalary,
        oneDaySalary,
        totalDays,
        daysSalary,
        bonus,
        grossSalary,
        purchasedSnacks,
        snackDiscount15,
        netSnackDeduction,
        advance,
        payableSalary,
      };

      rowCounter++;
      rows.push(
        buildParsedRow({
          rowNumber: rowCounter,
          sourceLine: i + 1,
          fullName,
          officialEmployeeNumber: officialNumberRaw,
          departmentRawName: currentDepartment,
          branchName,
          basicSalary,
          employmentType: detectEmploymentTypeFromName(fullName),
          employmentStatus: 'Active',
          salaryType: 'Monthly',
          historicalPayroll,
        })
      );
    }
  }

  return {
    rows,
    expectedDeptCounts,
    detectedPeriod: { year, month, label: periodLabel },
  };
}

function mapSpreadsheetRecord(
  record: Record<string, any>,
  rowNumber: number
): ParsedEmployeeRow | null {
  const normalizedObj: Record<string, string> = {};
  for (const [k, v] of Object.entries(record)) {
    const cleanKey = String(k || '')
      .trim()
      .toLowerCase()
      .replace(/[\s_*()-]+/g, '');
    normalizedObj[cleanKey] = String(v ?? '').trim();
  }

  const pick = (...keys: string[]): string => {
    for (const key of keys) {
      if (normalizedObj[key] !== undefined && normalizedObj[key] !== '') {
        return normalizedObj[key];
      }
    }
    return '';
  };

  const fullName = pick(
    'fullname',
    'name',
    'employeename',
    'কর্মচারীরনাম',
    'নাম',
    'পূর্ণনাম'
  );
  const departmentRawName = pick('department', 'departmentname', 'dept', 'বিভাগ');

  if (!fullName && !departmentRawName) {
    return null;
  }

  const officialEmployeeNumber = normalizeDigits(
    pick(
      'employeenumber',
      'officialemployeenumber',
      'empno',
      'no',
      'employeecode',
      'নং',
      'কর্মচারীনং',
      'আইডিনং'
    )
  ).trim();

  const branchName = pick('branch', 'branchname', 'shop', 'শাখা');
  const designationRawName = pick('designation', 'position', 'পদবি');
  const basicSalary = parseNumericValue(
    pick('basicsalary', 'salary', 'মূলবেতন', 'বেতন')
  );
  const mobile = normalizeDigits(pick('mobile', 'phone', 'মোবাইল', 'মোবাইলনম্বর'));
  const joiningDate = normalizeDigits(
    pick('joiningdate', 'joindate', 'যোগদানেরতারিখ')
  );
  const currentAddress = pick('currentaddress', 'address', 'বর্তমানঠিকানা', 'ঠিকানা');
  const permanentAddress = pick('permanentaddress', 'স্থায়ীঠিকানা', 'স্থায়ীঠিকানা');
  const dateOfBirth = normalizeDigits(pick('dateofbirth', 'dob', 'জন্মতারিখ'));
  const nid = normalizeDigits(pick('nid', 'nationalid', 'এনআইডি', 'জাতীয়পরিচয়পত্র'));
  const emergencyContact = normalizeDigits(
    pick('emergencycontact', 'emergency', 'জরুরিযোগাযোগ', 'জরুরীযোগাযোগ')
  );
  const email = pick('email', 'ইমেইল');
  const bloodGroup = pick('bloodgroup', 'রক্তেরগ্রুপ');
  const empTypeRaw = pick('employmenttype', 'type', 'চাকরিরধরন');
  const statusRaw = pick('employmentstatus', 'status', 'অবস্থা', 'স্ট্যাটাস');
  const salaryTypeRaw = pick('salarytype', 'বেতনেরধরন');

  // Check if historical payroll columns are present
  const totalDaysVal = parseNumericValue(pick('totaldays', 'মোটদিন'));
  const payableVal = parseNumericValue(pick('payablesalary', 'পাওনাবেতন'));
  const grossVal = parseNumericValue(pick('grosssalary', 'মোটবেতন'));
  const bonusVal = parseNumericValue(pick('bonus', 'বোনাস'));
  const advanceVal = parseNumericValue(pick('advance', 'অগ্রিম'));
  const netSnackVal = parseNumericValue(pick('netsnack', 'মোটনাস্তা'));

  const historicalPayroll: HistoricalPayrollSnapshot | undefined =
    totalDaysVal > 0 || payableVal > 0 || grossVal > 0
      ? {
          year: 2026,
          month: 11,
          monthLabel: 'নভেম্বর ২০২৬',
          departmentRawName,
          branchName,
          basicSalary,
          oneDaySalary: parseNumericValue(pick('onedaysalary', '১দিন')),
          totalDays: totalDaysVal,
          daysSalary: parseNumericValue(pick('dayssalary', 'দিনেরবেতন')),
          bonus: bonusVal,
          grossSalary: grossVal,
          purchasedSnacks: parseNumericValue(
            pick('purchasedsnacks', 'ক্রয়কৃতনাস্তা', 'ক্রয়কৃতনাস্তা')
          ),
          snackDiscount15: parseNumericValue(pick('snackdiscount', '১৫%ছাড়', '১৫%ছাড়')),
          netSnackDeduction: netSnackVal,
          advance: advanceVal,
          payableSalary: payableVal,
        }
      : undefined;

  return buildParsedRow({
    rowNumber,
    fullName,
    officialEmployeeNumber,
    departmentRawName,
    branchName,
    designationRawName,
    employmentType: detectEmploymentTypeFromName(fullName, empTypeRaw),
    employmentStatus: normalizeStatusValue(statusRaw),
    salaryType: salaryTypeRaw.toLowerCase().includes('daily') ? 'Daily' : 'Monthly',
    basicSalary,
    joiningDate,
    mobile,
    emergencyContact,
    bloodGroup,
    email,
    nid,
    dateOfBirth,
    currentAddress,
    permanentAddress,
    historicalPayroll,
  });
}

/**
 * Parses uploaded .xlsx, .xls, .csv, or raw text files safely in browser.
 */
export async function parseBulkImportFile(file: File): Promise<{
  rows: ParsedEmployeeRow[];
  expectedDeptCounts: Record<string, number>;
  sourceLabel: string;
}> {
  const lowerName = file.name.toLowerCase();

  // Plain text / formatted payroll text
  if (lowerName.endsWith('.txt') || lowerName.endsWith('.log') || !file.name.includes('.')) {
    const text = await file.text();
    const parsed = parsePayrollSheetText(text);
    return {
      rows: parsed.rows,
      expectedDeptCounts: parsed.expectedDeptCounts,
      sourceLabel: `Text File (${file.name})`,
    };
  }

  // CSV file — check first if it is raw payroll text or standard CSV
  if (lowerName.endsWith('.csv')) {
    const text = await file.text();
    if (text.includes('বিভাগ:') && text.includes('মূল বেতন:')) {
      const parsed = parsePayrollSheetText(text);
      return {
        rows: parsed.rows,
        expectedDeptCounts: parsed.expectedDeptCounts,
        sourceLabel: `Text/CSV (${file.name})`,
      };
    }
    const workbook = XLSX.read(text, { type: 'string' });
    const rows = extractRowsFromWorkbook(workbook);
    return {
      rows,
      expectedDeptCounts: {},
      sourceLabel: `CSV (${file.name})`,
    };
  }

  // Excel (.xlsx / .xls)
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const rows = extractRowsFromWorkbook(workbook);

  // Fallback: if workbook has no mapped columns but contains text lines inside first column
  if (rows.length === 0 && workbook.SheetNames.length > 0) {
    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
    const rawLines = XLSX.utils
      .sheet_to_json<any[]>(firstSheet, { header: 1 })
      .map((arr) => arr.map((c) => String(c ?? '')).join(' ').trim())
      .filter(Boolean)
      .join('\n');
    if (rawLines.includes('বিভাগ:')) {
      const parsed = parsePayrollSheetText(rawLines);
      return {
        rows: parsed.rows,
        expectedDeptCounts: parsed.expectedDeptCounts,
        sourceLabel: `Excel Sheet (${file.name})`,
      };
    }
  }

  return {
    rows,
    expectedDeptCounts: {},
    sourceLabel: `Excel (${file.name})`,
  };
}

function extractRowsFromWorkbook(workbook: XLSX.WorkBook): ParsedEmployeeRow[] {
  const result: ParsedEmployeeRow[] = [];
  let rowNum = 0;

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const records = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: '' });
    for (const rec of records) {
      rowNum++;
      // Allow sheet tab name as fallback department if department column absent
      if (
        !rec['Department'] &&
        !rec['department'] &&
        !rec['বিভাগ'] &&
        sheetName !== 'Sheet1' &&
        sheetName !== 'Employees'
      ) {
        rec['বিভাগ'] = sheetName;
      }
      const mapped = mapSpreadsheetRecord(rec, result.length + 1);
      if (mapped) {
        result.push(mapped);
      }
    }
  }

  return result;
}

/**
 * Simple normalized character overlap ratio for fuzzy name warning.
 */
function calculateNameSimilarity(a: string, b: string): number {
  const na = normalizeTextKey(a);
  const nb = normalizeTextKey(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) {
    const ratio = Math.min(na.length, nb.length) / Math.max(na.length, nb.length);
    return ratio >= 0.72 ? ratio : 0;
  }
  // Bigram Dice coefficient
  if (na.length < 3 || nb.length < 3) return 0;
  const bigramsA = new Map<string, number>();
  for (let i = 0; i < na.length - 1; i++) {
    const bg = na.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) || 0) + 1);
  }
  let intersection = 0;
  for (let i = 0; i < nb.length - 1; i++) {
    const bg = nb.slice(i, i + 2);
    const cnt = bigramsA.get(bg) || 0;
    if (cnt > 0) {
      intersection++;
      bigramsA.set(bg, cnt - 1);
    }
  }
  return (2 * intersection) / (na.length - 1 + (nb.length - 1));
}

/**
 * Runs both validation and duplicate detection (against Firestore existing employees & intra-batch).
 * Crucially respects department-scoped official Employee Numbers (e.g. দোকান নং ৩ vs ক্লিনার নং ৩).
 */
export function validateAndDetectDuplicates(
  inputRows: ParsedEmployeeRow[],
  existingEmployees: any[],
  expectedDeptCounts: Record<string, number> = {}
): {
  rows: ParsedEmployeeRow[];
  summary: BulkImportValidationSummary;
} {
  // Build lookup indexes for existing Firestore employees (excluding deleted)
  const activeExisting = existingEmployees.filter((e) => e.employmentStatus !== 'Deleted');

  const existingByDeptAndOfficialNum = new Map<string, any>();
  const existingByGlobalCode = new Map<string, any>();
  const existingByDept = new Map<string, any[]>();

  for (const emp of activeExisting) {
    const deptKey = normalizeTextKey(emp.departmentRawName || emp.departmentName || '');
    const offNum = normalizeDigits(String(emp.officialEmployeeNumber || '')).trim();
    const empCode = normalizeDigits(String(emp.employeeCode || '')).trim();

    if (deptKey && offNum) {
      existingByDeptAndOfficialNum.set(`${deptKey}::${offNum}`, emp);
    }
    if (empCode && emp.hasOfficialEmployeeNumber !== false) {
      existingByGlobalCode.set(empCode.toLowerCase(), emp);
    }

    const list = existingByDept.get(deptKey) || [];
    list.push(emp);
    existingByDept.set(deptKey, list);
  }

  // Track intra-batch keys to catch duplicate rows inside the same import file
  const seenBatchDeptNum = new Map<string, ParsedEmployeeRow>();
  const seenBatchNameDeptBranch = new Map<string, ParsedEmployeeRow>();

  const evaluatedRows = inputRows.map((row) => {
    const refreshed = buildParsedRow(row);
    if (refreshed.validationErrors.length > 0) {
      return {
        ...refreshed,
        duplicateStatus: 'INVALID' as const,
        duplicateReason: refreshed.validationErrors[0],
        resolutionAction: 'SKIP' as const,
      };
    }

    const deptKey = normalizeTextKey(refreshed.departmentRawName);
    const branchKey = normalizeTextKey(refreshed.branchName);
    const nameKey = normalizeTextKey(refreshed.fullName);
    const offNum = normalizeDigits(refreshed.officialEmployeeNumber).trim();

    let match: ExistingEmployeeMatch | undefined;
    let duplicateStatus: ParsedEmployeeRow['duplicateStatus'] = 'NEW';
    let duplicateReason = '';

    // 1. Check exact match in Firestore by (department + officialEmployeeNumber)
    if (offNum && existingByDeptAndOfficialNum.has(`${deptKey}::${offNum}`)) {
      const e = existingByDeptAndOfficialNum.get(`${deptKey}::${offNum}`);
      duplicateStatus = 'EXACT_DUPLICATE';
      duplicateReason = `সিস্টেমে "${e.departmentName}" বিভাগে নং ${offNum} (${e.fullName}) ইতিমধ্যেই রয়েছে।`;
      match = toExistingMatch(e, duplicateReason, 1);
    } else if (offNum && existingByGlobalCode.has(offNum.toLowerCase())) {
      const e = existingByGlobalCode.get(offNum.toLowerCase());
      duplicateStatus = 'EXACT_DUPLICATE';
      duplicateReason = `সিস্টেমে Employee Code "${e.employeeCode}" (${e.fullName}) ইতিমধ্যেই রয়েছে।`;
      match = toExistingMatch(e, duplicateReason, 1);
    }

    // 2. Check exact or near-exact match in Firestore by (name + department [+ branch])
    if (duplicateStatus === 'NEW') {
      const deptEmployees = existingByDept.get(deptKey) || [];
      for (const e of deptEmployees) {
        const existingNameKey = normalizeTextKey(e.fullName);
        const existingBranchKey = normalizeTextKey(e.branchName || '');

        if (existingNameKey === nameKey && (!branchKey || !existingBranchKey || branchKey === existingBranchKey)) {
          duplicateStatus = 'EXACT_DUPLICATE';
          duplicateReason = `একই নাম ও বিভাগে বিদ্যমান কর্মচারী (${e.fullName}) পাওয়া গেছে।`;
          match = toExistingMatch(e, duplicateReason, 1);
          break;
        }

        const sim = calculateNameSimilarity(refreshed.fullName, e.fullName);
        if (sim >= 0.84) {
          duplicateStatus = 'SUSPICIOUS_DUPLICATE';
          duplicateReason = `একই বিভাগে অনুরূপ নামের কর্মচারী "${e.fullName}" (${Math.round(sim * 100)}% মিল) রয়েছে।`;
          match = toExistingMatch(e, duplicateReason, sim);
          break;
        }
      }
    }

    // 3. Check intra-batch duplicates (same file)
    if (duplicateStatus === 'NEW') {
      if (offNum && seenBatchDeptNum.has(`${deptKey}::${offNum}`)) {
        const prev = seenBatchDeptNum.get(`${deptKey}::${offNum}`)!;
        duplicateStatus = 'SUSPICIOUS_DUPLICATE';
        duplicateReason = `এই ফাইলেরই #${prev.rowNumber} সারিতে একই বিভাগ ও নং (${offNum}) রয়েছে।`;
      } else if (seenBatchNameDeptBranch.has(`${deptKey}::${branchKey}::${nameKey}`)) {
        const prev = seenBatchNameDeptBranch.get(`${deptKey}::${branchKey}::${nameKey}`)!;
        duplicateStatus = 'SUSPICIOUS_DUPLICATE';
        duplicateReason = `এই ফাইলেরই #${prev.rowNumber} সারিতে একই নাম ও বিভাগ (${prev.fullName}) রয়েছে।`;
      }
    }

    if (offNum && !seenBatchDeptNum.has(`${deptKey}::${offNum}`)) {
      seenBatchDeptNum.set(`${deptKey}::${offNum}`, refreshed);
    }
    const nameKeyComposite = `${deptKey}::${branchKey}::${nameKey}`;
    if (!seenBatchNameDeptBranch.has(nameKeyComposite)) {
      seenBatchNameDeptBranch.set(nameKeyComposite, refreshed);
    }

    // Preserve user's manual resolution choice if already changed, otherwise set safe default
    let resolutionAction = row.resolutionAction;
    if (duplicateStatus === 'EXACT_DUPLICATE') {
      if (resolutionAction === 'CREATE_NEW' || !resolutionAction) {
        resolutionAction = 'SKIP';
      }
    } else if (duplicateStatus === 'SUSPICIOUS_DUPLICATE') {
      if (!row.duplicateReason) {
        resolutionAction = 'SKIP';
      }
    } else {
      resolutionAction = 'CREATE_NEW';
    }

    return {
      ...refreshed,
      duplicateStatus,
      duplicateReason,
      existingMatch: match,
      resolutionAction,
    };
  });

  // Compute summary and department breakdown
  const deptMap = new Map<string, DepartmentCountBreakdown>();
  let validNewCount = 0;
  let exactDuplicateCount = 0;
  let suspiciousDuplicateCount = 0;
  let invalidCount = 0;
  let missingOptionalInfoCount = 0;

  for (const r of evaluatedRows) {
    const deptLabel = r.departmentRawName || 'অনির্ধারিত';
    if (!deptMap.has(deptLabel)) {
      deptMap.set(deptLabel, {
        departmentName: deptLabel,
        parsedCount: 0,
        expectedCount: expectedDeptCounts[deptLabel],
        newCount: 0,
        duplicateCount: 0,
        invalidCount: 0,
      });
    }
    const bucket = deptMap.get(deptLabel)!;
    bucket.parsedCount++;

    if (r.duplicateStatus === 'INVALID') {
      invalidCount++;
      bucket.invalidCount++;
    } else if (r.duplicateStatus === 'EXACT_DUPLICATE') {
      exactDuplicateCount++;
      bucket.duplicateCount++;
    } else if (r.duplicateStatus === 'SUSPICIOUS_DUPLICATE') {
      suspiciousDuplicateCount++;
      bucket.duplicateCount++;
    } else {
      validNewCount++;
      bucket.newCount++;
    }

    if (r.missingFields.length > 0) {
      missingOptionalInfoCount++;
    }
  }

  return {
    rows: evaluatedRows,
    summary: {
      totalRows: evaluatedRows.length,
      validNewCount,
      exactDuplicateCount,
      suspiciousDuplicateCount,
      invalidCount,
      missingOptionalInfoCount,
      departmentBreakdown: Array.from(deptMap.values()),
    },
  };
}

function toExistingMatch(
  e: any,
  matchReason: string,
  similarityScore: number
): ExistingEmployeeMatch {
  return {
    id: Number(e.id),
    docId: String(e.docId || ''),
    employeeCode: String(e.employeeCode || ''),
    officialEmployeeNumber: String(e.officialEmployeeNumber || ''),
    hasOfficialEmployeeNumber: e.hasOfficialEmployeeNumber !== false,
    fullName: String(e.fullName || ''),
    departmentId: Number(e.departmentId || 1),
    departmentName: String(e.departmentName || ''),
    branchName: String(e.branchName || ''),
    mobile: String(e.mobile || ''),
    matchReason,
    similarityScore,
  };
}

/**
 * Generates & downloads a clean Excel (.xlsx) Bulk Import template (optionally prefilled with rows).
 */
export function downloadBulkImportTemplateXlsx(rowsToExport?: ParsedEmployeeRow[], fileName = 'home_recipe_employee_import_template.xlsx') {
  const sampleRecords =
    rowsToExport && rowsToExport.length > 0
      ? rowsToExport.map((r) => ({
          'নাম (Full Name)': r.fullName,
          'নং (Employee Number)': r.officialEmployeeNumber,
          'বিভাগ (Department)': r.departmentRawName,
          'শাখা (Branch)': r.branchName,
          'পদবি (Designation)': r.designationRawName,
          'মূল বেতন (Basic Salary)': r.basicSalary,
          'চাকরির ধরন (Employment Type)': r.employmentType,
          'অবস্থা (Status)': r.employmentStatus,
          'মোবাইল (Mobile)': r.mobile,
          'যোগদানের তারিখ (Joining Date)': r.joiningDate,
          'বর্তমান ঠিকানা (Current Address)': r.currentAddress,
          'স্থায়ী ঠিকানা (Permanent Address)': r.permanentAddress,
          'জন্মতারিখ (DOB)': r.dateOfBirth,
          'NID': r.nid,
          'জরুরি যোগাযোগ (Emergency Contact)': r.emergencyContact,
        }))
      : [
          {
            'নাম (Full Name)': 'উদাহরণ: আব্দুর রহমান',
            'নং (Employee Number)': '101',
            'বিভাগ (Department)': 'দোকান',
            'শাখা (Branch)': '১',
            'পদবি (Designation)': 'Salesman',
            'মূল বেতন (Basic Salary)': 8500,
            'চাকরির ধরন (Employment Type)': 'Full Time',
            'অবস্থা (Status)': 'Active',
            'মোবাইল (Mobile)': '',
            'যোগদানের তারিখ (Joining Date)': '',
            'বর্তমান ঠিকানা (Current Address)': '',
            'স্থায়ী ঠিকানা (Permanent Address)': '',
            'জন্মতারিখ (DOB)': '',
            'NID': '',
            'জরুরি যোগাযোগ (Emergency Contact)': '',
          },
        ];

  const worksheet = XLSX.utils.json_to_sheet(sampleRecords);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Employees');
  XLSX.writeFile(workbook, fileName);
}

/**
 * Generates a CSV download of failed/report outcomes.
 */
export function downloadImportOutcomeCsv(
  outcomes: {
    rowNumber: number;
    fullName: string;
    departmentRawName: string;
    officialEmployeeNumber: string;
    status: string;
    systemEmployeeId?: string;
    errorMessage?: string;
  }[],
  fileName = 'bulk_import_report.csv'
) {
  const worksheet = XLSX.utils.json_to_sheet(
    outcomes.map((o) => ({
      Row: o.rowNumber,
      Name: o.fullName,
      Department: o.departmentRawName,
      OfficialNumber: o.officialEmployeeNumber || 'N/A',
      Status: o.status,
      SystemDBId: o.systemEmployeeId || '',
      Note: o.errorMessage || '',
    }))
  );
  const csv = XLSX.utils.sheet_to_csv(worksheet);
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}
