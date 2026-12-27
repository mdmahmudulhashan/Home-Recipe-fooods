/**
 * Canonical Permanent Employee Official Number System (Home Recipe Foods)
 *
 * Format: HRF00100, HRF00101, ..., HRF00224, HRF00225, ...
 * - Existing 125 employees migrate to HRF00100 – HRF00224 in Registration/Creation Order.
 * - New employees auto-increment strictly via Firestore Transaction from system_counters/employee_official_number.
 * - Deleted employees never release or reuse their numbers (registry status becomes DELETED).
 * - All three conceptual fields (employeeId / employeeCode, employeeNumber, officialEmployeeNumber)
 *   carry the exact same canonical value once assigned.
 */

export const OFFICIAL_NUMBER_PREFIX = 'HRF';
export const OFFICIAL_NUMBER_PAD_LENGTH = 5;
export const OFFICIAL_NUMBER_START = 100;
export const OFFICIAL_NUMBER_REGEX = /^HRF\d{5,}$/;

export const EMPLOYEE_NUMBER_REGISTRY_COLLECTION = 'employee_number_registry';
export const SYSTEM_COUNTERS_COLLECTION = 'system_counters';
export const EMPLOYEE_NUMBER_COUNTER_DOC_ID = 'employee_official_number';

export type EmployeeNumberRegistryStatus = 'ACTIVE' | 'DELETED' | 'INACTIVE';

export interface EmployeeNumberRegistryEntry {
  officialNumber: string;
  serialNumber: number;
  employeeDocId: string;
  employeeName: string;
  previousEmployeeId: string;
  previousOfficialNumber: string;
  status: EmployeeNumberRegistryStatus;
  assignedAt: any;
  deletedAt: any;
  createdBy: string;
  updatedAt: any;
}

export interface SystemCounterDoc {
  prefix: string;
  padLength: number;
  startNumber: number;
  lastSerialNumber: number;
  updatedBy: string;
  updatedAt: any;
  migratedAt?: any;
}

export function formatOfficialNumber(serial: number): string {
  const safe = Math.max(0, Math.floor(Number(serial) || 0));
  return `${OFFICIAL_NUMBER_PREFIX}${String(safe).padStart(OFFICIAL_NUMBER_PAD_LENGTH, '0')}`;
}

export function parseOfficialNumberSerial(value?: string | null): number | null {
  const clean = String(value || '').trim().toUpperCase();
  const match = clean.match(/^HRF(\d{5,})$/);
  if (!match) return null;
  const num = Number.parseInt(match[1], 10);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

export function isCanonicalOfficialNumber(value?: string | null): boolean {
  if (!value) return false;
  return OFFICIAL_NUMBER_REGEX.test(String(value).trim());
}

/**
 * Returns the single canonical employee number for display/export/QR.
 * Prefers a canonical HRF00xxx value if present on either field, otherwise falls back cleanly.
 */
export function getCanonicalEmployeeNumber(emp?: {
  officialEmployeeNumber?: string | null;
  employeeCode?: string | null;
  employeeId?: string | number | null;
  employeeNumber?: string | null;
} | null): string {
  if (!emp) return '';
  const candidates = [
    emp.officialEmployeeNumber,
    emp.employeeCode,
    typeof emp.employeeId === 'string' ? emp.employeeId : '',
    emp.employeeNumber,
  ].map((v) => String(v || '').trim());

  const canonical = candidates.find((c) => isCanonicalOfficialNumber(c));
  if (canonical) return canonical;

  return candidates.find(Boolean) || '';
}

export function isSameEmployeeNumberImmutable(
  prev?: {
    employeeId?: string | null;
    officialEmployeeNumber?: string | null;
  } | null
): boolean {
  if (!prev) return false;
  return (
    isCanonicalOfficialNumber(prev.employeeId) ||
    isCanonicalOfficialNumber(prev.officialEmployeeNumber)
  );
}

/**
 * Extracts a reliable millisecond timestamp from a Firestore Timestamp, Date, ISO string, or number.
 * Returns null if missing or invalid.
 */
export function extractReliableTimestampMs(raw: any): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'object') {
    if (typeof raw.toMillis === 'function') {
      const ms = raw.toMillis();
      return Number.isFinite(ms) && ms > 0 ? ms : null;
    }
    if (typeof raw.seconds === 'number') {
      const ms = raw.seconds * 1000 + Math.floor((Number(raw.nanoseconds) || 0) / 1e6);
      return Number.isFinite(ms) && ms > 0 ? ms : null;
    }
    if (raw instanceof Date) {
      const ms = raw.getTime();
      return Number.isFinite(ms) && ms > 0 ? ms : null;
    }
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) && ms > 0 ? ms : null;
  }
  return null;
}

export interface OfficialNumberMigrationRow {
  serialIndex: number;
  docId: string;
  fullName: string;
  departmentName: string;
  joiningDate: string;
  createdAtDisplay: string;
  createdAtMs: number | null;
  orderSource: 'createdAt' | 'docId_fallback';
  hasTimestampTie: boolean;
  oldEmployeeId: string;
  oldOfficialEmployeeNumber: string;
  newCanonicalNumber: string;
  newSerialNumber: number;
  alreadyMigrated: boolean;
  conflictWarning: string;
}

export interface OfficialNumberMigrationPreview {
  totalEmployees: number;
  alreadyMigratedCount: number;
  toMigrateCount: number;
  missingCreatedAtCount: number;
  tiedTimestampCount: number;
  orderReliable: boolean;
  counterExists: boolean;
  currentLastSerial: number | null;
  proposedMaxSerial: number;
  proposedNextSerial: number;
  proposedRangeLabel: string;
  hasBlockingConflict: boolean;
  conflicts: string[];
  rows: OfficialNumberMigrationRow[];
  generatedAt: string;
}

export interface OfficialNumberIntegrityReport {
  totalEmployees: number;
  canonicalCount: number;
  nonCanonicalCount: number;
  duplicateCount: number;
  duplicates: string[];
  registryCount: number;
  activeRegistryCount: number;
  deletedRegistryCount: number;
  missingRegistryCount: number;
  missingRegistryNumbers: string[];
  counterExists: boolean;
  lastSerialNumber: number | null;
  nextSerialNumber: number | null;
  nextOfficialNumber: string | null;
  maxAssignedSerial: number | null;
  counterValid: boolean;
  allUnified: boolean;
  healthy: boolean;
}
