/**
 * CENTRALIZED ATTENDANCE, FRIDAY DUTY POLICY & SALARY CALCULATION ENGINE
 * Home Recipe Foods — Chattogram, Bangladesh
 *
 * All modules (Salary Sheet, Employee Profile, Reports, Dashboard, Print/PDF)
 * MUST use this single calculation engine to ensure 100% mathematical consistency.
 */

import {
  diffDaysInclusiveYMD,
  enumerateDatesYMD,
  formatDateYMD as dhakaFormatDateYMD,
  getMonthCalendarSummary,
  getMonthDatesYMD,
  isFridayYMD,
  isGregorianLeapYear,
} from './dhakaCalendar.ts';
import {
  normalizeLooseYMD,
  parseMoneyNumber,
  resolveSnackRecordAmounts,
} from './snackDiscount.ts';

export type FridayPolicyStatus = 'ELIGIBLE' | 'NOT_ELIGIBLE' | 'UNVERIFIED';

export interface LeaveRecordInput {
  id: number;
  employeeId: number;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  isPaid: boolean;
  status: string; // 'Approved' | 'Pending' | 'Rejected'
  leaveType: string;
}

export interface AbsenceRecordInput {
  id: number;
  employeeId: number;
  date: string; // YYYY-MM-DD
  reason: string;
}

export interface DailyAttendanceRecordInput {
  date: string; // YYYY-MM-DD
  status: 'PRESENT' | 'ABSENT' | 'LEAVE' | 'UNMARKED' | 'PENDING';
}

export interface AdvanceRecordInput {
  id: number;
  employeeId: number;
  date: string; // YYYY-MM-DD
  amount: number | string;
}

export interface SnackRecordInput {
  id: number;
  employeeId: number;
  date: string; // YYYY-MM-DD
  amount: number | string;
  grossAmount?: number | string;
  discountPercent?: number | string;
  discountAmount?: number | string;
  netAmount?: number | string;
}

export interface EmployeeCalculationInput {
  id: number;
  employeeCode: string;
  officialEmployeeNumber?: string;
  fullName: string;
  departmentId: number;
  departmentName?: string;
  designationId: number;
  designationName?: string;
  basicSalary: number | string;
  salaryType: string; // 'Monthly' | 'Daily'
  monthlyBonus: number | string;
  fridayBonusEligible?: boolean | null;
  fridayBonusPolicyVerified?: boolean;
  employmentStatus: string;
  joiningDate: string;
  terminationDate?: string | null;
  terminationType?: string | null;
  terminationReason?: string | null;
  finalSalarySettled?: boolean | null;
}

export interface FridayDayDetail {
  date: string;
  status:
    | 'WORKED_OVERTIME'
    | 'WORKED_NO_EXTRA_PAY'
    | 'ABSENT'
    | 'ON_LEAVE'
    | 'UNMARKED'
    | 'NOT_IN_SERVICE';
}

export interface MonthlyCalculationResult {
  employeeId: number;
  employeeCode: string;
  officialEmployeeNumber?: string;
  fullName: string;
  departmentId: number;
  departmentName: string;
  designationName: string;
  month: number;
  year: number;
  isLeapYearMonth: boolean;
  totalCalendarDays: number; // Actual days in Gregorian month (28/29/30/31)
  totalWorkingDaysInMonth: number; // Equal to totalCalendarDays (all 7 days including Friday are working days)
  fridayDatesInMonth: string[]; // Actual Friday YYYY-MM-DD dates in month
  basicSalary: number;
  dailySalary: number;
  standardRegularDays: number; // Actual calendar days in month (or scheduled calendar days in service for partial month)
  regularAbsenceDays: number; // Absences on Sat-Thu working days
  fridayAbsenceDays: number; // Absences on Fridays
  totalAbsenceDays: number; // All absences in the month (excluding approved leave)
  approvedPaidLeaveDays: number;
  approvedUnpaidLeaveDays: number;
  regularLeaveDays: number; // Approved leaves (paid + unpaid) on Sat-Thu working days
  regularUnpaidLeaveDays: number; // Unpaid leave on Sat-Thu working days
  regularPresentDays: number; // Sat-Thu working days actually present in service
  totalFridaysInMonth: number; // Actual count of Fridays (4 or 5)
  fridayLeaveDays: number; // Approved leaves falling on Fridays
  fridayNotInServiceDays: number; // Fridays before joining or after termination
  fridayWorkedDays: number; // Actual unique Fridays worked in service
  fridayNotWorkedDays: number; // Fridays not worked (absent + leave + unmarked + not in service)
  fridayExtraPayableDays: number; // Eligible Fridays (present + approved leave, excluding absent Fridays) when fridayBonusEligible === true, else 0
  fridayOvertimeDays: number; // Alias for fridayExtraPayableDays (backward-compatible)
  approvedAdditionalDutyDays: number; // Equals fridayExtraPayableDays
  fridayBonusEligible: boolean | null;
  fridayPolicyStatus: FridayPolicyStatus;
  needsFridayPolicyVerification: boolean;
  pendingLeaveDays: number;
  unmarkedAttendanceDays: number;
  hasPendingAttendance: boolean;
  pendingAttendanceReasons: string[];
  totalPresentDays: number; // Total physical attendance days in month (regularPresentDays + fridayWorkedDays)
  regularPaidDays: number; // Base calendar days - totalAbsenceDays (approved leave NEVER deducted)
  totalDays: number; // baseCalendarDays - totalAbsenceDays + fridayExtraPayableDays
  regularSalary: number; // dailySalary * regularPaidDays
  overtimePay: number; // dailySalary * fridayExtraPayableDays
  monthlyBonus: number;
  grossSalary: number; // regularSalary + overtimePay + monthlyBonus
  totalAdvance: number;
  pendingAdvanceAmount?: number;
  pendingAdvanceCount?: number;
  rejectedAdvanceCount?: number;
  totalSnack: number; // Net Snack Deduction (after discount)
  totalSnackGross?: number;
  totalSnackDiscount?: number;
  payableSalary: number; // grossSalary - totalAdvance - totalSnack
  fridaysDetail: FridayDayDetail[];
  // Termination & settlement metadata
  employmentStatus: string;
  isTerminated: boolean;
  terminationDate: string | null;
  terminationType?: string | null;
  terminationReason?: string | null;
  lastWorkingDay: string | null;
  isFinalSalaryPending: boolean;
  paymentStatus: 'PAID' | 'PENDING';
}

/**
 * Helper to format YYYY-MM-DD cleanly without timezone shifts
 */
export function formatDateYMD(year: number, month: number, day: number): string {
  return dhakaFormatDateYMD(year, month, day);
}

/**
 * Returns true if the given YYYY-MM-DD string is a Friday (timezone-safe UTC calendar math)
 */
export function isFridayDate(dateStr: string): boolean {
  return isFridayYMD(dateStr);
}

/**
 * Gets all dates in a given month (1-12) and year using exact Gregorian rules
 */
export function getDatesInMonth(year: number, month: number): string[] {
  return getMonthDatesYMD(year, month);
}

/**
 * Checks if a specific date (YYYY-MM-DD) falls inside an approved leave record.
 * Case-insensitive status and normalized YYYY-MM-DD dates guarantee reliable matching.
 */
export function findLeaveOnDate(
  dateStr: string,
  leaves: LeaveRecordInput[]
): LeaveRecordInput | undefined {
  const target = normalizeLooseYMD(dateStr);
  if (!target) return undefined;
  return leaves.find((l) => {
    const status = String(l.status || '').trim().toLowerCase();
    if (status !== 'approved') return false;
    const start = normalizeLooseYMD(l.startDate);
    const end = normalizeLooseYMD(l.endDate || l.startDate);
    return Boolean(start && end && target >= start && target <= end);
  });
}

/**
 * Checks if a specific date (YYYY-MM-DD) falls inside a pending leave record
 */
export function findPendingLeaveOnDate(
  dateStr: string,
  leaves: LeaveRecordInput[]
): LeaveRecordInput | undefined {
  const target = normalizeLooseYMD(dateStr);
  if (!target) return undefined;
  return leaves.find((l) => {
    const status = String(l.status || '').trim().toLowerCase();
    if (status !== 'pending') return false;
    const start = normalizeLooseYMD(l.startDate);
    const end = normalizeLooseYMD(l.endDate || l.startDate);
    return Boolean(start && end && target >= start && target <= end);
  });
}

/**
 * Determines daily attendance status for an employee on a specific date
 * - If terminated before/after date -> 'TERMINATED'
 * - If inactive -> 'INACTIVE'
 * - If approved leave exists -> 'LEAVE' (Approved leave is NEVER counted as absence)
 * - Else if absence exists -> 'ABSENT'
 * - Else -> 'PRESENT'
 */
export function getDailyAttendanceStatus(
  dateStr: string,
  employeeStatus: string,
  leaves: LeaveRecordInput[],
  absences: AbsenceRecordInput[],
  terminationDate?: string | null
): 'PRESENT' | 'ABSENT' | 'LEAVE' | 'INACTIVE' | 'TERMINATED' {
  const target = normalizeLooseYMD(dateStr);
  const term = terminationDate ? normalizeLooseYMD(terminationDate) : null;
  if (term && target > term) {
    return 'TERMINATED';
  }
  if (employeeStatus !== 'Active') {
    return 'INACTIVE';
  }
  const leave = findLeaveOnDate(target, leaves);
  if (leave) {
    return 'LEAVE';
  }
  const hasAbsence = absences.some((a) => normalizeLooseYMD(a.date) === target);
  if (hasAbsence) {
    return 'ABSENT';
  }
  return 'PRESENT';
}

function resolveFridayPolicy(employee: EmployeeCalculationInput): {
  fridayBonusEligible: boolean | null;
  fridayPolicyStatus: FridayPolicyStatus;
  needsFridayPolicyVerification: boolean;
} {
  if (employee.fridayBonusEligible === true) {
    return {
      fridayBonusEligible: true,
      fridayPolicyStatus: 'ELIGIBLE',
      needsFridayPolicyVerification: false,
    };
  }
  if (employee.fridayBonusEligible === false) {
    return {
      fridayBonusEligible: false,
      fridayPolicyStatus: 'NOT_ELIGIBLE',
      needsFridayPolicyVerification: false,
    };
  }
  return {
    fridayBonusEligible: null,
    fridayPolicyStatus: 'UNVERIFIED',
    needsFridayPolicyVerification: true,
  };
}

/**
 * Centralized Monthly Salary & Attendance Calculation Engine
 * Integrates:
 * - Dynamic Gregorian Monthly Calendar (28/29/30/31 + Leap Year)
 * - Dynamic Actual Friday counting (4 or 5 Fridays per month)
 * - Employee-wise Friday Bonus Policy (হ্যাঁ / না / যাচাই বাকি — never company-wide guessed)
 * - Strict Friday deduplication & explicit UNMARKED/PENDING validation
 * - Termination & Last Working Day cutoff
 */
export function calculateEmployeeMonthlySalary(
  employee: EmployeeCalculationInput,
  year: number,
  month: number,
  employeeLeaves: LeaveRecordInput[],
  employeeAbsences: AbsenceRecordInput[],
  employeeAdvances: AdvanceRecordInput[],
  employeeSnacks: SnackRecordInput[],
  standardMonthDays = 30,
  _fridayOvertimeEnabled = true,
  employeeDailyAttendance?: DailyAttendanceRecordInput[]
): MonthlyCalculationResult {
  const calendar = getMonthCalendarSummary(year, month);
  const datesInMonth = calendar.dates;
  const firstDayOfMonth = calendar.firstDate;
  const lastDayOfMonth = calendar.lastDate;
  const monthPrefix = `${calendar.year}-${String(calendar.month).padStart(2, '0')}`;
  const isLeapYearMonth = calendar.month === 2 && isGregorianLeapYear(calendar.year);

  const basicSalary = Number(employee.basicSalary) || 0;
  const rawMonthlyBonus = employee.monthlyBonus;
  const monthlyBonus =
    rawMonthlyBonus !== undefined &&
    rawMonthlyBonus !== null &&
    String(rawMonthlyBonus).trim() !== ''
      ? Math.max(0, Number(rawMonthlyBonus) || 0)
      : 150;
  const dailySalary =
    employee.salaryType === 'Daily'
      ? basicSalary
      : Number((basicSalary / standardMonthDays).toFixed(2));

  const {
    fridayBonusEligible,
    fridayPolicyStatus,
    needsFridayPolicyVerification,
  } = resolveFridayPolicy(employee);

  const isTerminated =
    String(employee.employmentStatus || '').toUpperCase() === 'TERMINATED' ||
    Boolean(employee.terminationDate);
  const terminationDate = employee.terminationDate ? String(employee.terminationDate).trim() : null;

  // Case 1: Employee was terminated before this month began
  if (isTerminated && terminationDate && terminationDate < firstDayOfMonth) {
    return {
      employeeId: employee.id,
      employeeCode: employee.employeeCode,
      officialEmployeeNumber: employee.officialEmployeeNumber,
      fullName: employee.fullName,
      departmentId: employee.departmentId,
      departmentName: employee.departmentName || '',
      designationName: employee.designationName || '',
      month: calendar.month,
      year: calendar.year,
      isLeapYearMonth,
      totalCalendarDays: calendar.totalCalendarDays,
      totalWorkingDaysInMonth: calendar.totalWorkingDays,
      fridayDatesInMonth: calendar.fridays,
      basicSalary: Math.round(basicSalary),
      dailySalary: Math.round(dailySalary * 100) / 100,
      standardRegularDays: 0,
      regularAbsenceDays: 0,
      fridayAbsenceDays: 0,
      totalAbsenceDays: 0,
      approvedPaidLeaveDays: 0,
      approvedUnpaidLeaveDays: 0,
      regularLeaveDays: 0,
      regularUnpaidLeaveDays: 0,
      regularPresentDays: 0,
      totalFridaysInMonth: calendar.totalFridays,
      fridayLeaveDays: 0,
      fridayNotInServiceDays: calendar.totalFridays,
      fridayWorkedDays: 0,
      fridayNotWorkedDays: calendar.totalFridays,
      fridayExtraPayableDays: 0,
      fridayOvertimeDays: 0,
      approvedAdditionalDutyDays: 0,
      fridayBonusEligible,
      fridayPolicyStatus,
      needsFridayPolicyVerification: false,
      pendingLeaveDays: 0,
      unmarkedAttendanceDays: 0,
      hasPendingAttendance: false,
      pendingAttendanceReasons: [],
      totalPresentDays: 0,
      regularPaidDays: 0,
      totalDays: 0,
      regularSalary: 0,
      overtimePay: 0,
      monthlyBonus: 0,
      grossSalary: 0,
      totalAdvance: 0,
      totalSnack: 0,
      payableSalary: 0,
      fridaysDetail: calendar.fridays.map((date) => ({
        date,
        status: 'NOT_IN_SERVICE' as const,
      })),
      employmentStatus: 'Terminated',
      isTerminated: true,
      terminationDate,
      terminationType: employee.terminationType || 'চাকরি থেকে অব্যাহতি',
      terminationReason: employee.terminationReason || '',
      lastWorkingDay: terminationDate,
      isFinalSalaryPending: false,
      paymentStatus: employee.finalSalarySettled ? 'PAID' : 'PENDING',
    };
  }

  // Case 2: Employee has not joined yet in this month
  const joiningDate = employee.joiningDate ? String(employee.joiningDate).trim() : '';
  const isBeforeServiceStart = Boolean(joiningDate && joiningDate > lastDayOfMonth);
  if (isBeforeServiceStart) {
    return {
      employeeId: employee.id,
      employeeCode: employee.employeeCode,
      officialEmployeeNumber: employee.officialEmployeeNumber,
      fullName: employee.fullName,
      departmentId: employee.departmentId,
      departmentName: employee.departmentName || '',
      designationName: employee.designationName || '',
      month: calendar.month,
      year: calendar.year,
      isLeapYearMonth,
      totalCalendarDays: calendar.totalCalendarDays,
      totalWorkingDaysInMonth: calendar.totalWorkingDays,
      fridayDatesInMonth: calendar.fridays,
      basicSalary: Math.round(basicSalary),
      dailySalary: Math.round(dailySalary * 100) / 100,
      standardRegularDays: 0,
      regularAbsenceDays: 0,
      fridayAbsenceDays: 0,
      totalAbsenceDays: 0,
      approvedPaidLeaveDays: 0,
      approvedUnpaidLeaveDays: 0,
      regularLeaveDays: 0,
      regularUnpaidLeaveDays: 0,
      regularPresentDays: 0,
      totalFridaysInMonth: calendar.totalFridays,
      fridayLeaveDays: 0,
      fridayNotInServiceDays: calendar.totalFridays,
      fridayWorkedDays: 0,
      fridayNotWorkedDays: calendar.totalFridays,
      fridayExtraPayableDays: 0,
      fridayOvertimeDays: 0,
      approvedAdditionalDutyDays: 0,
      fridayBonusEligible,
      fridayPolicyStatus,
      needsFridayPolicyVerification: false,
      pendingLeaveDays: 0,
      unmarkedAttendanceDays: 0,
      hasPendingAttendance: false,
      pendingAttendanceReasons: [],
      totalPresentDays: 0,
      regularPaidDays: 0,
      totalDays: 0,
      regularSalary: 0,
      overtimePay: 0,
      monthlyBonus: 0,
      grossSalary: 0,
      totalAdvance: 0,
      totalSnack: 0,
      payableSalary: 0,
      fridaysDetail: calendar.fridays.map((date) => ({
        date,
        status: 'NOT_IN_SERVICE' as const,
      })),
      employmentStatus: employee.employmentStatus || 'Active',
      isTerminated,
      terminationDate,
      terminationType: employee.terminationType || null,
      terminationReason: employee.terminationReason || '',
      lastWorkingDay: terminationDate,
      isFinalSalaryPending: isTerminated && !employee.finalSalarySettled,
      paymentStatus: isTerminated ? (employee.finalSalarySettled ? 'PAID' : 'PENDING') : 'PAID',
    };
  }

  // Check if termination happens during this current month
  const isTerminatedThisMonth =
    isTerminated &&
    Boolean(terminationDate && terminationDate >= firstDayOfMonth && terminationDate <= lastDayOfMonth);

  // Check if employee joined during this month
  const isJoinedThisMonth = Boolean(
    joiningDate && joiningDate > firstDayOfMonth && joiningDate <= lastDayOfMonth
  );

  // Check if employee status is Inactive / Resigned (non-Active & non-Terminated)
  const isInactiveEmployee =
    !isTerminated &&
    String(employee.employmentStatus || 'Active').toLowerCase() !== 'active';

  // Deduplicate absences and optional explicit daily attendance records by normalized YYYY-MM-DD date
  const absenceDateSet = new Set(
    employeeAbsences.map((a) => normalizeLooseYMD(a.date)).filter(Boolean)
  );
  const hasExplicitDailyAttendance = Array.isArray(employeeDailyAttendance);
  const explicitAttendanceMap = new Map<string, DailyAttendanceRecordInput['status']>();
  if (employeeDailyAttendance) {
    for (const rec of employeeDailyAttendance) {
      const cleanDate = normalizeLooseYMD(rec.date);
      if (!cleanDate) continue;
      // Deduplicate same date safely; if duplicate entry exists, never count twice
      if (!explicitAttendanceMap.has(cleanDate)) {
        explicitAttendanceMap.set(cleanDate, rec.status);
      }
    }
  }

  const seenFridayDates = new Set<string>();
  const actualAbsenceDateSet = new Set<string>();
  let regularAbsenceDays = 0;
  let fridayAbsenceDays = 0;
  let approvedPaidLeaveDays = 0;
  let approvedUnpaidLeaveDays = 0;
  let regularLeaveDays = 0;
  let regularUnpaidLeaveDays = 0;
  let regularPresentDays = 0;
  let totalFridaysInMonth = 0;
  let fridayLeaveDays = 0;
  let fridayNotInServiceDays = 0;
  let fridayWorkedDays = 0;
  let fridayExtraPayableDays = 0;
  let scheduledRegularDaysInService = 0;
  let scheduledFridaysInService = 0;
  let pendingLeaveDays = 0;
  let unmarkedAttendanceDays = 0;
  const pendingReasonSet = new Set<string>();

  const fridaysDetail: FridayDayDetail[] = [];

  for (const dateStr of datesInMonth) {
    const isFri = isFridayDate(dateStr);
    const isBeforeJoining = joiningDate ? dateStr < joiningDate : false;
    const isAfterTermination = terminationDate ? dateStr > terminationDate : false;
    const isInService = !isBeforeJoining && !isAfterTermination && !isInactiveEmployee;
    const explicitStatus = explicitAttendanceMap.get(dateStr);

    if (isFri) {
      if (seenFridayDates.has(dateStr)) {
        continue;
      }
      seenFridayDates.add(dateStr);
      totalFridaysInMonth++;

      if (!isInService) {
        fridayNotInServiceDays++;
        fridaysDetail.push({ date: dateStr, status: 'NOT_IN_SERVICE' });
        continue;
      }

      scheduledFridaysInService++;
      const approvedLeave = findLeaveOnDate(dateStr, employeeLeaves);
      const hasAbsence = absenceDateSet.has(dateStr) || explicitStatus === 'ABSENT';
      const pendingLeave = findPendingLeaveOnDate(dateStr, employeeLeaves);

      // Approved Leave ALWAYS takes priority over Absence and is ALWAYS fully payable
      // (including on Fridays and Saturdays — never deducted from salary or Friday policy days).
      if (approvedLeave || explicitStatus === 'LEAVE') {
        fridayLeaveDays++;
        approvedPaidLeaveDays++;
        if (fridayBonusEligible === true) {
          fridayExtraPayableDays++;
        }
        fridaysDetail.push({ date: dateStr, status: 'ON_LEAVE' });
      } else if (hasAbsence) {
        // Actual absence on Friday: deducted once from base calendar days AND
        // that Friday does NOT earn an extra Friday payable day.
        if (!actualAbsenceDateSet.has(dateStr)) {
          actualAbsenceDateSet.add(dateStr);
          fridayAbsenceDays++;
        }
        fridaysDetail.push({ date: dateStr, status: 'ABSENT' });
      } else if (
        pendingLeave ||
        explicitStatus === 'UNMARKED' ||
        explicitStatus === 'PENDING' ||
        (hasExplicitDailyAttendance && explicitStatus !== 'PRESENT')
      ) {
        // Never assume UNMARKED / PENDING attendance as PRESENT
        unmarkedAttendanceDays++;
        if (pendingLeave) {
          pendingLeaveDays++;
          pendingReasonSet.add(`শুক্রবার (${dateStr}) পেন্ডিং ছুটির আবেদন রয়েছে`);
        } else {
          pendingReasonSet.add(`শুক্রবার (${dateStr}) উপস্থিতি চিহ্নিত করা হয়নি`);
        }
        fridaysDetail.push({ date: dateStr, status: 'UNMARKED' });
      } else {
        fridayWorkedDays++;
        if (fridayBonusEligible === true) {
          fridayExtraPayableDays++;
          fridaysDetail.push({ date: dateStr, status: 'WORKED_OVERTIME' });
        } else {
          fridaysDetail.push({ date: dateStr, status: 'WORKED_NO_EXTRA_PAY' });
        }
      }
    } else {
      // Regular working day (Saturday - Thursday)
      if (!isInService) {
        continue;
      }

      scheduledRegularDaysInService++;
      const approvedLeave = findLeaveOnDate(dateStr, employeeLeaves);
      const hasAbsence = absenceDateSet.has(dateStr) || explicitStatus === 'ABSENT';
      const pendingLeave = findPendingLeaveOnDate(dateStr, employeeLeaves);

      // Approved Leave ALWAYS takes priority over Absence and is NEVER deducted from salary.
      if (approvedLeave || explicitStatus === 'LEAVE') {
        regularLeaveDays++;
        approvedPaidLeaveDays++;
      } else if (hasAbsence) {
        if (!actualAbsenceDateSet.has(dateStr)) {
          actualAbsenceDateSet.add(dateStr);
          regularAbsenceDays++;
        }
      } else if (
        pendingLeave ||
        explicitStatus === 'UNMARKED' ||
        explicitStatus === 'PENDING' ||
        (hasExplicitDailyAttendance && explicitStatus !== 'PRESENT')
      ) {
        unmarkedAttendanceDays++;
        if (pendingLeave) {
          pendingLeaveDays++;
          pendingReasonSet.add(`${dateStr} তারিখে পেন্ডিং ছুটির আবেদন রয়েছে`);
        } else {
          pendingReasonSet.add(`${dateStr} তারিখে উপস্থিতি চিহ্নিত করা হয়নি`);
        }
      } else {
        regularPresentDays++;
      }
    }
  }

  const totalAbsenceDays = actualAbsenceDateSet.size;
  const fridayNotWorkedDays = Math.max(0, totalFridaysInMonth - fridayWorkedDays);
  const totalPresentDays = regularPresentDays + fridayWorkedDays;
  const fridayOvertimeDays = fridayExtraPayableDays;
  const approvedAdditionalDutyDays = fridayExtraPayableDays;
  const hasPendingAttendance = pendingLeaveDays > 0 || unmarkedAttendanceDays > 0;
  const pendingAttendanceReasons = Array.from(pendingReasonSet);

  // Unified Canonical Payable Days Formula (Approved Leave is NEVER deducted):
  //   মাসের কার্যদিবস (calendar.totalCalendarDays) NEVER decreases due to absence.
  //   মোট বেতনযোগ্য দিন = baseCalendarDays - totalAbsenceDays + fridayExtraPayableDays
  //   (Friday absent => deducted from baseCalendarDays AND 0 extra Friday day added.)
  const scheduledCalendarDaysInService =
    scheduledRegularDaysInService + scheduledFridaysInService;

  const baseCalendarDays = isInactiveEmployee
    ? 0
    : isTerminatedThisMonth || isJoinedThisMonth
    ? scheduledCalendarDaysInService
    : calendar.totalCalendarDays;

  const regularPaidDays = Math.max(0, baseCalendarDays - totalAbsenceDays);
  const totalDays = regularPaidDays + fridayExtraPayableDays;

  const exactDaily =
    employee.salaryType === 'Daily' ? basicSalary : basicSalary / standardMonthDays;

  // Total Salary base = Daily Salary × Total Payable Days (computed once without split-rounding drift)
  const totalDaysPay = Math.round(exactDaily * totalDays);
  const overtimePay = Math.round(exactDaily * fridayExtraPayableDays);
  const regularSalary = Math.max(0, totalDaysPay - overtimePay);

  // Bonus: For active full-month employees, standard monthlyBonus; for terminated/inactive employees, 0
  const effectiveBonus = isTerminatedThisMonth || isInactiveEmployee ? 0 : Math.round(monthlyBonus);
  const grossSalary = totalDaysPay + effectiveBonus;

  // Sum Advances for the selected month (strictly up to lastDayOfMonth and terminationDate)
  const monthAdvances = employeeAdvances.filter((a) => {
    const advDate = normalizeLooseYMD(a.date);
    return (
      advDate.startsWith(monthPrefix) &&
      advDate >= firstDayOfMonth &&
      advDate <= lastDayOfMonth &&
      (!terminationDate || advDate <= terminationDate)
    );
  });

  let totalAdvance = 0;
  let pendingAdvanceAmount = 0;
  let pendingAdvanceCount = 0;
  let rejectedAdvanceCount = 0;

  for (const a of monthAdvances) {
    const parsedAmt = parseMoneyNumber(a.amount);
    const amt = parsedAmt !== null ? parsedAmt : 0;
    const status = String((a as any).approvalStatus ?? 'Approved').trim().toLowerCase();
    if (status === 'pending') {
      pendingAdvanceAmount += amt;
      pendingAdvanceCount += 1;
    } else if (status === 'rejected') {
      rejectedAdvanceCount += 1;
    } else {
      totalAdvance += amt;
    }
  }

  // Sum Snack Purchases for the selected month using strictly NET Amount (after discount).
  // Legacy records without discount fields automatically resolve as 0% discount.
  const monthSnacks = employeeSnacks.filter((s) => {
    const snackDate = normalizeLooseYMD(s.date);
    return (
      snackDate.startsWith(monthPrefix) &&
      snackDate >= firstDayOfMonth &&
      snackDate <= lastDayOfMonth &&
      (!terminationDate || snackDate <= terminationDate)
    );
  });
  let totalSnackGross = 0;
  let totalSnackDiscount = 0;
  let totalSnack = 0;
  for (const s of monthSnacks) {
    const resolved = resolveSnackRecordAmounts(s);
    totalSnackGross += resolved.grossAmount;
    totalSnackDiscount += resolved.discountAmount;
    totalSnack += resolved.netAmount;
  }

  const roundedAdvance = Math.round(totalAdvance);
  const roundedSnackNet = Math.round(totalSnack);
  const roundedSnackGross = Math.round(totalSnackGross);
  const roundedSnackDiscount = Math.round(totalSnackDiscount);

  // Final Payable Salary = Gross Salary - Total Advance - Net Snack Deduction
  const payableSalary = Math.max(0, Math.round(grossSalary - roundedAdvance - roundedSnackNet));

  const isFinalSalaryPending = isTerminated && !employee.finalSalarySettled;
  const paymentStatus: 'PAID' | 'PENDING' = isTerminated
    ? employee.finalSalarySettled
      ? 'PAID'
      : 'PENDING'
    : 'PAID';

  return {
    employeeId: employee.id,
    employeeCode: employee.employeeCode,
    officialEmployeeNumber: employee.officialEmployeeNumber,
    fullName: employee.fullName,
    departmentId: employee.departmentId,
    departmentName: employee.departmentName || '',
    designationName: employee.designationName || '',
    month: calendar.month,
    year: calendar.year,
    isLeapYearMonth,
    totalCalendarDays: calendar.totalCalendarDays,
    totalWorkingDaysInMonth: calendar.totalWorkingDays,
    fridayDatesInMonth: calendar.fridays,
    basicSalary: Math.round(basicSalary),
    dailySalary: Math.round(dailySalary * 100) / 100,
    standardRegularDays:
      isInactiveEmployee
        ? 0
        : isTerminatedThisMonth || isJoinedThisMonth
        ? scheduledCalendarDaysInService
        : calendar.totalCalendarDays,
    regularAbsenceDays,
    fridayAbsenceDays,
    totalAbsenceDays,
    approvedPaidLeaveDays,
    approvedUnpaidLeaveDays,
    regularLeaveDays,
    regularUnpaidLeaveDays,
    regularPresentDays,
    totalFridaysInMonth,
    fridayLeaveDays,
    fridayNotInServiceDays,
    fridayWorkedDays,
    fridayNotWorkedDays,
    fridayExtraPayableDays,
    fridayOvertimeDays,
    approvedAdditionalDutyDays,
    fridayBonusEligible,
    fridayPolicyStatus,
    needsFridayPolicyVerification,
    pendingLeaveDays,
    unmarkedAttendanceDays,
    hasPendingAttendance,
    pendingAttendanceReasons,
    totalPresentDays,
    regularPaidDays,
    totalDays,
    regularSalary,
    overtimePay,
    monthlyBonus: effectiveBonus,
    grossSalary,
    totalAdvance: roundedAdvance,
    pendingAdvanceAmount: Math.round(pendingAdvanceAmount),
    pendingAdvanceCount,
    rejectedAdvanceCount,
    totalSnack: roundedSnackNet,
    totalSnackGross: roundedSnackGross,
    totalSnackDiscount: roundedSnackDiscount,
    payableSalary,
    fridaysDetail,
    employmentStatus: employee.employmentStatus || (isTerminated ? 'Terminated' : 'Active'),
    isTerminated,
    terminationDate,
    terminationType: employee.terminationType || (isTerminated ? 'চাকরি থেকে অব্যাহতি' : null),
    terminationReason: employee.terminationReason || '',
    lastWorkingDay: terminationDate,
    isFinalSalaryPending,
    paymentStatus,
  };
}

/**
 * Calculates inclusive leave days between startDate and endDate (YYYY-MM-DD) safely via UTC math
 */
export function calculateLeaveDaysCount(startDate: string, endDate: string): number {
  return diffDaysInclusiveYMD(startDate, endDate);
}

/**
 * Returns all YYYY-MM-DD dates inclusively between startDate and endDate safely via UTC math
 */
export function getDatesBetween(startDate: string, endDate?: string): string[] {
  return enumerateDatesYMD(startDate, endDate);
}
