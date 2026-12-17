export type ProfileCompletionStatus = 'COMPLETE' | 'PARTIAL' | 'INCOMPLETE';

export type BiometricEnrollmentStatus = 'NOT_ENROLLED' | 'PENDING' | 'ENROLLED';

export interface BiometricReadinessFields {
  biometricUserId: string;
  deviceEmployeeId: string;
  assignedAttendanceLocation: string;
  faceEnrollmentStatus: BiometricEnrollmentStatus;
  fingerprintEnrollmentStatus: BiometricEnrollmentStatus;
}

export interface HistoricalPayrollSnapshot {
  year: number;
  month: number;
  monthLabel: string;
  departmentRawName: string;
  branchName: string;
  basicSalary: number;
  oneDaySalary: number;
  totalDays: number;
  daysSalary: number;
  bonus: number;
  grossSalary: number;
  purchasedSnacks: number;
  snackDiscount15: number;
  netSnackDeduction: number;
  advance: number;
  payableSalary: number;
}

export type DuplicateStatus =
  | 'NEW'
  | 'EXACT_DUPLICATE'
  | 'SUSPICIOUS_DUPLICATE'
  | 'INVALID';

export type DuplicateResolutionAction =
  | 'CREATE_NEW'
  | 'SKIP'
  | 'MERGE_MISSING_ONLY';

export interface ExistingEmployeeMatch {
  id: number;
  docId: string;
  employeeCode: string;
  officialEmployeeNumber: string;
  hasOfficialEmployeeNumber: boolean;
  fullName: string;
  departmentId: number;
  departmentName: string;
  branchName?: string;
  mobile?: string;
  matchReason: string;
  similarityScore: number;
}

export interface ParsedEmployeeRow {
  rowId: string;
  rowNumber: number;
  sourceLine?: number;
  fullName: string;
  hasOfficialEmployeeNumber: boolean;
  officialEmployeeNumber: string;
  departmentRawName: string;
  branchName: string;
  designationRawName: string;
  employmentType: 'Full Time' | 'Part Time' | 'Contract' | 'Temporary';
  employmentStatus: 'Active' | 'Inactive' | 'Resigned' | 'Terminated';
  salaryType: 'Monthly' | 'Daily';
  basicSalary: number;
  monthlyBonus?: number;
  joiningDate: string;
  mobile: string;
  emergencyContact: string;
  bloodGroup: string;
  email: string;
  nid: string;
  dateOfBirth: string;
  currentAddress: string;
  permanentAddress: string;
  historicalPayroll?: HistoricalPayrollSnapshot;
  duplicateStatus: DuplicateStatus;
  duplicateReason: string;
  existingMatch?: ExistingEmployeeMatch;
  resolutionAction: DuplicateResolutionAction;
  validationErrors: string[];
  validationWarnings: string[];
  profileCompletionStatus: ProfileCompletionStatus;
  missingFields: string[];
}

export interface DepartmentCountBreakdown {
  departmentName: string;
  parsedCount: number;
  expectedCount?: number;
  newCount: number;
  duplicateCount: number;
  invalidCount: number;
}

export interface BulkImportValidationSummary {
  totalRows: number;
  validNewCount: number;
  exactDuplicateCount: number;
  suspiciousDuplicateCount: number;
  invalidCount: number;
  missingOptionalInfoCount: number;
  departmentBreakdown: DepartmentCountBreakdown[];
}

export type SalaryImportMode = 'PROVISIONAL_REFERENCE' | 'UNSET_ZERO';

export interface BulkImportRequestPayload {
  rows: ParsedEmployeeRow[];
  saveHistoricalPayroll: boolean;
  salaryImportMode: SalaryImportMode;
  sourceLabel: string;
  fileName: string;
}

export interface BulkImportRowOutcome {
  rowId: string;
  rowNumber: number;
  fullName: string;
  departmentRawName: string;
  officialEmployeeNumber: string;
  status: 'CREATED' | 'MERGED' | 'SKIPPED' | 'FAILED';
  docId?: string;
  systemEmployeeId?: string;
  errorMessage?: string;
}

export interface BulkImportExecutionResult {
  batchId: string;
  totalProcessed: number;
  createdCount: number;
  mergedCount: number;
  skippedCount: number;
  failedCount: number;
  historicalPayrollSavedCount: number;
  preImportEmployeeCount: number;
  postImportEmployeeCount: number;
  createdDepartments: string[];
  outcomes: BulkImportRowOutcome[];
}
