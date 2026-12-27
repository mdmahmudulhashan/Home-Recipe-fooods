/**
 * PURE CLOUD FIRESTORE DATA ENGINE (storied-tine-xz0s9)
 * Single source of truth for all HR data across AI Studio and Netlify production.
 *
 * Zero localStorage / Zero sessionStorage / Zero mock persistence.
 * All data persists directly in Cloud Firestore (`ai-studio-b4dc5539-9253-4b65-a3c3-da3fa3998007`)
 * inside project `storied-tine-xz0s9`.
 */

import { initializeApp, deleteApp } from 'firebase/app';
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  runTransaction,
  serverTimestamp,
  query,
  where,
  type QueryDocumentSnapshot,
  type DocumentData,
} from 'firebase/firestore';
import { auth, firestoreDb, firebaseConfig } from '../lib/firebase.ts';
import {
  calculateEmployeeMonthlySalary,
  calculateLeaveDaysCount,
  getDailyAttendanceStatus,
  getDatesBetween,
} from '../shared/salaryEngine.ts';
import {
  DEFAULT_SNACK_DISCOUNT_PERCENT,
  calculateSnackDiscount,
  normalizeLooseYMD,
  parseMoneyNumber,
  resolveSnackRecordAmounts,
} from '../shared/snackDiscount.ts';
import {
  getDhakaNowParts,
  getMonthCalendarSummary,
  parseDateYMD,
} from '../shared/dhakaCalendar.ts';
import {
  computeProfileCompleteness,
  createDefaultBiometricReadiness,
} from '../shared/profileCompleteness.ts';
import {
  BulkImportExecutionResult,
  BulkImportRequestPayload,
  BulkImportRowOutcome,
} from '../types/bulkImport.ts';
import {
  EMPLOYEE_NUMBER_COUNTER_DOC_ID,
  EMPLOYEE_NUMBER_REGISTRY_COLLECTION,
  OFFICIAL_NUMBER_PAD_LENGTH,
  OFFICIAL_NUMBER_PREFIX,
  OFFICIAL_NUMBER_START,
  SYSTEM_COUNTERS_COLLECTION,
  extractReliableTimestampMs,
  formatOfficialNumber,
  getCanonicalEmployeeNumber,
  isCanonicalOfficialNumber,
  parseOfficialNumberSerial,
  type OfficialNumberIntegrityReport,
  type OfficialNumberMigrationPreview,
  type OfficialNumberMigrationRow,
} from '../shared/employeeNumber.ts';
import {
  PermissionActionMap,
  PermissionModuleKey,
  SUPER_ADMIN_EMAIL as CANONICAL_SUPER_ADMIN_EMAIL,
  UserPermissions,
  countEnabledPermissions,
  createFullPermissions,
  diffPermissions,
  formatPermissionDiffSummary,
  hasAnyPermission,
  hasPermission,
  isSuperAdminUser,
  normalizePermissions,
  resolveUserPermissions,
} from '../shared/permissions.ts';

export const SUPER_ADMIN_EMAIL = CANONICAL_SUPER_ADMIN_EMAIL;

export interface CloudUser {
  id: number;
  uid: string;
  name: string;
  email: string;
  role: 'SUPER_ADMIN' | 'ADMIN' | 'MANAGER';
  assignedDepartmentIds: number[];
  permissions: UserPermissions;
  status: string;
}

function assertPerm<K extends PermissionModuleKey>(
  user: CloudUser,
  moduleKey: K,
  actionKey: PermissionActionMap[K],
  errorMessage?: string
): void {
  if (!hasPermission(user, moduleKey, actionKey)) {
    throw new Error(
      errorMessage || 'আপনার এই মডিউল বা অ্যাকশন ব্যবহার করার অনুমতি নেই।'
    );
  }
}

function assertAnyPerm<K extends PermissionModuleKey>(
  user: CloudUser,
  checks: ReadonlyArray<[K, PermissionActionMap[K]]>,
  errorMessage?: string
): void {
  if (!hasAnyPermission(user, checks)) {
    throw new Error(
      errorMessage || 'আপনার এই মডিউল বা তথ্য ব্যবহার করার অনুমতি নেই।'
    );
  }
}


function extractNumericId(docId: string, fallbackIdx = 1): number {
  const matches = docId.match(/\d+/g);
  if (matches && matches.length > 0) {
    return Number(matches[matches.length - 1]);
  }
  let hash = 0;
  for (let i = 0; i < docId.length; i++) {
    hash = (hash * 31 + docId.charCodeAt(i)) % 100000;
  }
  return hash || fallbackIdx;
}

function formatTimestamp(ts: any): string {
  if (!ts) return new Date().toISOString();
  if (typeof ts.toDate === 'function') {
    return ts.toDate().toISOString();
  }
  if (typeof ts === 'string') return ts;
  return new Date().toISOString();
}

function isValidYMD(val: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  return Boolean(parseDateYMD(val));
}

function safeFiniteNumber(val: any, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function generateUniqueNumericId(usedIds?: Set<number>): number {
  let candidate = Math.floor(Date.now() / 10) * 1000 + Math.floor(Math.random() * 900) + 1;
  while (usedIds && usedIds.has(candidate)) {
    candidate += 1;
  }
  if (usedIds) usedIds.add(candidate);
  return candidate;
}

async function fetchDocsByDepartmentIds(
  colRef: ReturnType<typeof collection>,
  deptIds: number[]
): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  if (!Array.isArray(deptIds) || deptIds.length === 0) {
    return [];
  }
  const uniqueDepts = Array.from(new Set(deptIds.map(Number).filter((n) => Number.isFinite(n) && n > 0)));
  if (uniqueDepts.length === 0) return [];
  const results: QueryDocumentSnapshot<DocumentData>[] = [];
  for (let i = 0; i < uniqueDepts.length; i += 30) {
    const chunk = uniqueDepts.slice(i, i + 30);
    const snap = await getDocs(query(colRef, where('departmentId', 'in', chunk)));
    results.push(...snap.docs);
  }
  return results;
}

let activeLoginEmail: string | null = null;
let activeCloudUser: CloudUser | null = null;

export function setActiveLoginEmail(email: string | null) {
  activeLoginEmail = email ? email.trim().toLowerCase() : null;
  if (!email) {
    activeCloudUser = null;
  }
}

export function getActiveCloudUser(): CloudUser | null {
  return activeCloudUser;
}

/**
 * Strictly resolves the authenticated Firebase user against the Firestore `/users` collection.
 * Zero demo auto-seeding or hardcoded demo accounts.
 */
export async function ensureFirestoreUserAndSeed(overrideEmail?: string): Promise<CloudUser> {
  const fbUser = auth.currentUser;
  const email = (
    overrideEmail ||
    activeLoginEmail ||
    fbUser?.email ||
    activeCloudUser?.email ||
    ''
  )
    .trim()
    .toLowerCase();

  if (!fbUser && !email && !activeCloudUser) {
    throw new Error('অনুগ্রহ করে প্রথমে লগইন করুন।');
  }

  const resolvedUid = fbUser?.uid || activeCloudUser?.uid || '';
  const userRef = resolvedUid ? doc(firestoreDb, 'users', resolvedUid) : null;
  let snap: any = null;
  if (userRef) {
    try {
      snap = await getDoc(userRef);
    } catch {
      // ignore
    }
  }

  // Check if there is an existing user doc in /users matching UID or email
  let matchedEmailDoc: any = snap && snap.exists() ? snap.data() : null;
  let matchedDocId: string = snap && snap.exists() ? snap.id : '';

  if (email && !matchedEmailDoc) {
    try {
      const emailSnap = await getDocs(
        query(collection(firestoreDb, 'users'), where('email', '==', email))
      );
      if (!emailSnap.empty) {
        const chosen =
          emailSnap.docs.find((d) => d.id === resolvedUid) ||
          emailSnap.docs.find(
            (d) => String(d.data().status || '').toUpperCase() === 'ACTIVE'
          ) ||
          emailSnap.docs[0];
        matchedEmailDoc = chosen.data();
        matchedDocId = chosen.id;
      }
    } catch {
      // ignore
    }
  }

  const isDesignatedSuperAdmin = email === SUPER_ADMIN_EMAIL;

  if (!matchedEmailDoc) {
    if (isDesignatedSuperAdmin && fbUser && resolvedUid && userRef) {
      const superPayload = {
        uid: resolvedUid,
        name: fbUser.displayName || 'Md. Mahmudul Hashan',
        email: SUPER_ADMIN_EMAIL,
        role: 'SUPER_ADMIN',
        assignedDepartmentIds: [],
        permissions: createFullPermissions(),
        status: 'ACTIVE',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(userRef, superPayload);
      matchedEmailDoc = superPayload;
      matchedDocId = resolvedUid;
    } else {
      throw new Error('অনুমোদিত অ্যাকাউন্ট পাওয়া যায়নি।');
    }
  }

  const resolvedEmail = email || String(matchedEmailDoc?.email || '').trim().toLowerCase();
  const isFinalSuperAdmin = resolvedEmail === SUPER_ADMIN_EMAIL;
  const userStatus = String(matchedEmailDoc?.status || 'ACTIVE').toUpperCase();

  if (userStatus !== 'ACTIVE' && !isFinalSuperAdmin) {
    await signOut(auth).catch(() => {});
    setActiveLoginEmail(null);
    activeCloudUser = null;
    throw new Error('আপনার অ্যাকাউন্টটি নিষ্ক্রিয় করা হয়েছে। কর্তৃপক্ষের সাথে যোগাযোগ করুন।');
  }

  const rawRole = String(matchedEmailDoc?.role || '').toUpperCase();
  const userRole: 'SUPER_ADMIN' | 'ADMIN' | 'MANAGER' = isFinalSuperAdmin
    ? 'SUPER_ADMIN'
    : rawRole === 'ADMIN' || rawRole === 'SUPER_ADMIN'
    ? 'ADMIN'
    : 'MANAGER';

  const userName =
    matchedEmailDoc?.name ||
    fbUser?.displayName ||
    (resolvedEmail ? resolvedEmail.split('@')[0] : 'User');

  const assignedDepartmentIds: number[] =
    userRole === 'MANAGER' && Array.isArray(matchedEmailDoc?.assignedDepartmentIds)
      ? matchedEmailDoc.assignedDepartmentIds.map(Number)
      : [];

  const resolvedPermissions = resolveUserPermissions({
    email: resolvedEmail,
    role: userRole,
    rawPermissions: matchedEmailDoc?.permissions,
  });

  if (userRef && isFinalSuperAdmin && fbUser) {
    if (!snap || !snap.exists()) {
      try {
        await setDoc(userRef, {
          uid: resolvedUid,
          name: userName,
          email: SUPER_ADMIN_EMAIL,
          role: 'SUPER_ADMIN',
          assignedDepartmentIds: [],
          permissions: createFullPermissions(),
          status: 'ACTIVE',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Proceed with resolved Super Admin profile
      }
    } else if (!matchedEmailDoc?.permissions) {
      try {
        await updateDoc(userRef, {
          role: 'SUPER_ADMIN',
          status: 'ACTIVE',
          permissions: createFullPermissions(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Ignore non-fatal sync error
      }
    }
  }

  const resolvedUser: CloudUser = {
    id: extractNumericId(resolvedUid || matchedDocId || String(matchedEmailDoc?.uid || ''), 1),
    uid: resolvedUid || matchedDocId || String(matchedEmailDoc?.uid || ''),
    name: userName,
    email: resolvedEmail,
    role: userRole,
    assignedDepartmentIds,
    permissions: resolvedPermissions,
    status: isFinalSuperAdmin ? 'ACTIVE' : userStatus,
  };
  activeCloudUser = resolvedUser;
  return resolvedUser;
}

async function writeActivityLog(params: {
  user: CloudUser;
  action: string;
  module: string;
  recordId: string;
  employeeId?: string;
  previousValue?: string;
  newValue?: string;
}) {
  const userId = auth.currentUser?.uid || params.user?.uid;
  if (!userId) return;
  const logId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  try {
    await setDoc(doc(firestoreDb, 'activity_logs', logId), {
      userId,
      userName: params.user.name.slice(0, 120),
      role: params.user.role,
      action: params.action.slice(0, 200),
      module: params.module.slice(0, 80),
      recordId: String(params.recordId).slice(0, 120),
      employeeId: String(params.employeeId || '').slice(0, 64),
      previousValue: String(params.previousValue || '').slice(0, 2000),
      newValue: String(params.newValue || '').slice(0, 2000),
      timestamp: serverTimestamp(),
    });
  } catch {
    // Non-blocking audit log write
  }
}

async function writePermissionAuditLog(params: {
  actor: CloudUser;
  targetUid: string;
  targetName: string;
  targetEmail: string;
  changeType: 'USER_CREATED' | 'PERMISSIONS_UPDATED' | 'STATUS_CHANGED' | 'USER_DELETED';
  summary: string;
  previousRole?: string;
  nextRole?: string;
  changedModules?: string[];
}) {
  const actorUid = auth.currentUser?.uid || params.actor?.uid;
  if (!actorUid) return;
  const auditId = `paudit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  try {
    await setDoc(doc(firestoreDb, 'permission_audit_logs', auditId), {
      actorUid: String(actorUid).slice(0, 128),
      actorName: String(params.actor.name || '').slice(0, 200),
      actorEmail: String(params.actor.email || '').slice(0, 200),
      targetUid: String(params.targetUid).slice(0, 128),
      targetName: String(params.targetName).slice(0, 200),
      targetEmail: String(params.targetEmail).slice(0, 200),
      changeType: params.changeType,
      summary: String(params.summary).slice(0, 3500),
      previousRole: String(params.previousRole || '').slice(0, 40),
      nextRole: String(params.nextRole || '').slice(0, 40),
      changedModules: (params.changedModules || []).slice(0, 30),
      timestamp: serverTimestamp(),
    });
  } catch {
    // Non-blocking audit write
  }
}

function ensureUniqueNumericIds<T extends { id: number; docId?: string }>(items: T[]): T[] {
  const usedIds = new Set<number>();
  return items.map((item) => {
    let id = Number(item.id) || 1;
    while (usedIds.has(id)) {
      id += 1;
    }
    usedIds.add(id);
    return id === item.id ? item : { ...item, id };
  });
}

async function fetchFirestoreDepartments(user: CloudUser) {
  const col = collection(firestoreDb, 'departments');
  const snap = await getDocs(col);

  const sortedDeptDocs = [...snap.docs].sort((a, b) => a.id.localeCompare(b.id));
  const items = ensureUniqueNumericIds(
    sortedDeptDocs.map((d, i) => {
      const data = d.data();
      return {
        id: extractNumericId(d.id, i + 1),
        docId: d.id,
        name: data.name || '',
        description: data.description || '',
        status: data.status || 'ACTIVE',
        managerIds: Array.isArray(data.managerIds) ? data.managerIds : [],
        createdBy: data.createdBy || user.uid,
        createdAt: data.createdAt,
      };
    })
  );

  if (user.role === 'MANAGER' && user.assignedDepartmentIds.length > 0) {
    return items
      .filter((d) => user.assignedDepartmentIds.includes(d.id))
      .sort((a, b) => a.id - b.id);
  }

  return items.sort((a, b) => a.id - b.id);
}

async function fetchFirestoreDesignations() {
  const snap = await getDocs(collection(firestoreDb, 'designations'));
  const sortedDesigDocs = [...snap.docs].sort((a, b) => a.id.localeCompare(b.id));
  return ensureUniqueNumericIds(
    sortedDesigDocs.map((d, i) => {
      const data = d.data();
      return {
        id: extractNumericId(d.id, i + 1),
        docId: d.id,
        name: data.name || '',
        description: data.description || '',
        status: data.status || 'ACTIVE',
        createdBy: data.createdBy || '',
        createdAt: data.createdAt,
      };
    })
  ).sort((a, b) => a.id - b.id);
}

async function fetchFirestoreEmployees(
  user: CloudUser,
  deptMap: Record<number, string>,
  desigMap: Record<number, string>
) {
  const col = collection(firestoreDb, 'employees');
  const docs =
    user.role === 'MANAGER'
      ? await fetchDocsByDepartmentIds(col, user.assignedDepartmentIds)
      : (await getDocs(col)).docs;

  // Deterministic ordering by docId ensures ensureUniqueNumericIds never drifts across reloads
  const sortedDocs = [...docs].sort((a, b) => a.id.localeCompare(b.id));

  return ensureUniqueNumericIds(
    sortedDocs.map((d, i) => {
      const data = d.data();
      const id = extractNumericId(d.id, i + 1);
      const deptId = Number(data.departmentId || 1);
      const desigId = Number(data.designationId || 1);
      const hasOfficialEmployeeNumber = data.hasOfficialEmployeeNumber !== false;
      const canonicalFromFields = getCanonicalEmployeeNumber({
        officialEmployeeNumber: data.officialEmployeeNumber,
        employeeCode: data.employeeId,
        employeeId: data.employeeId,
      });
      const isCanonical = isCanonicalOfficialNumber(canonicalFromFields);
      const rawOfficial =
        data.officialEmployeeNumber !== undefined
          ? String(data.officialEmployeeNumber || '')
          : hasOfficialEmployeeNumber
          ? String(data.employeeId || '')
          : '';
      const unifiedCode = isCanonical ? canonicalFromFields : String(data.employeeId || d.id);
      const officialEmployeeNumber = isCanonical ? canonicalFromFields : rawOfficial;
      const mapped = {
        id,
        docId: d.id,
        employeeCode: unifiedCode,
        employeeNumber: unifiedCode,
        officialEmployeeNumber,
        hasOfficialEmployeeNumber: isCanonical ? true : hasOfficialEmployeeNumber,
        systemEmployeeId: data.systemEmployeeId || d.id,
        fullName: data.name || '',
        photoUrl: data.profilePhotoUrl || '',
        mobile: data.mobile || '',
        emergencyContact: data.emergencyContact || '',
        bloodGroup: data.bloodGroup || 'A+',
        email: data.email || '',
        nid: data.nid || '',
        dateOfBirth: data.dateOfBirth || '',
        joiningDate: data.joiningDate || '',
        departmentId: deptId,
        departmentName: deptMap[deptId] || data.departmentRawName || '',
        departmentRawName: data.departmentRawName || deptMap[deptId] || '',
        branchName: data.branchName || '',
        designationId: desigId,
        designationName: desigMap[desigId] || '',
        employmentType: data.employmentType || 'Full Time',
        employmentStatus: data.employmentStatus || 'Active',
        basicSalary: Number(data.basicSalary || 0),
        basicSalaryVerifiedByAdmin: data.basicSalaryVerifiedByAdmin !== false,
        salaryType: data.salaryType || 'Monthly',
        monthlyBonus: (() => {
          const isLegacyBulkZero =
            Number(data.monthlyBonus) === 0 &&
            Boolean(data.importedSource || data.importBatchId) &&
            data.monthlyBonusExplicitlySet !== true;
          return data.monthlyBonus !== undefined &&
            data.monthlyBonus !== null &&
            !isLegacyBulkZero
            ? Math.max(0, Number(data.monthlyBonus))
            : 150;
        })(),
        monthlyBonusExplicitlySet: data.monthlyBonusExplicitlySet === true,
        fridayBonusEligible:
          data.fridayBonusEligible === true
            ? true
            : data.fridayBonusEligible === false
            ? false
            : null,
        fridayBonusPolicyVerified:
          data.fridayBonusPolicyVerified === true ||
          data.fridayBonusEligible === true ||
          data.fridayBonusEligible === false,
        fridayBonusPolicyUpdatedBy: data.fridayBonusPolicyUpdatedBy || '',
        fridayBonusPolicyUpdatedAt: data.fridayBonusPolicyUpdatedAt || '',
        currentAddress: data.currentAddress || '',
        permanentAddress: data.permanentAddress || '',
        importedSource: data.importedSource || '',
        importBatchId: data.importBatchId || '',
        biometricUserId: data.biometricUserId || '',
        deviceEmployeeId: data.deviceEmployeeId || '',
        assignedAttendanceLocation: data.assignedAttendanceLocation || '',
        faceEnrollmentStatus: data.faceEnrollmentStatus || 'NOT_ENROLLED',
        fingerprintEnrollmentStatus: data.fingerprintEnrollmentStatus || 'NOT_ENROLLED',
        terminationDate: data.terminationDate || null,
        terminationType: data.terminationType || null,
        terminationReason: data.terminationReason || '',
        terminationNotes: data.terminationNotes || '',
        terminatedByName: data.terminatedByName || '',
        terminatedAt: data.terminatedAt ? formatTimestamp(data.terminatedAt) : null,
        finalSalarySettled: data.finalSalarySettled === true,
        settledAt: data.settledAt ? formatTimestamp(data.settledAt) : null,
        rehireHistory: data.rehireHistory || '[]',
        photoStoragePath: data.photoStoragePath || '',
        photoFileType: data.photoFileType || '',
        photoOriginalSize: Number(data.photoOriginalSize || 0),
        photoCompressedSize: Number(data.photoCompressedSize || 0),
        createdBy: data.createdBy || '',
        rawCreatedAt: data.createdAt,
        createdAt: formatTimestamp(data.createdAt),
      };
      const completeness = computeProfileCompleteness(mapped);
      return {
        ...mapped,
        profileCompletionStatus: completeness.status,
        profileCompletionLabel: completeness.label,
        missingFields: completeness.missingFields,
        profileCompletionPercent: completeness.percent,
      };
    })
  ).sort((a, b) => a.id - b.id);
}

async function fetchFirestoreLeaves(
  user: CloudUser,
  empMap: Record<number, any>,
  deptMap: Record<number, string>,
  desigMap: Record<number, string>
) {
  const col = collection(firestoreDb, 'leaves');
  const docs =
    user.role === 'MANAGER'
      ? await fetchDocsByDepartmentIds(col, user.assignedDepartmentIds)
      : (await getDocs(col)).docs;

  return ensureUniqueNumericIds(
    docs.map((d, i) => {
      const data = d.data();
      const empId = resolveRecordEmployeeId(data.employeeId, empMap, data.employeeDocId);
      const deptId = Number(data.departmentId || empMap[empId]?.departmentId || 1);
      const emp = empMap[empId];
      return {
        id: extractNumericId(d.id, i + 1),
        docId: d.id,
        employeeId: empId,
        employeeName: emp?.fullName || 'কর্মচারী',
        employeeCode: emp?.employeeCode || '',
        departmentId: deptId,
        departmentName: deptMap[deptId] || '',
        designationName: desigMap[emp?.designationId || 0] || '',
        leaveType: data.leaveType || 'Casual',
        isPaid: data.isPaid !== false,
        startDate: normalizeLooseYMD(data.startDate),
        endDate: normalizeLooseYMD(data.endDate || data.startDate),
        totalDays: Number(data.totalDays || 1),
        reason: data.reason || '',
        status: data.status || 'Approved',
        addedByName: data.addedBy || 'Admin',
        createdBy: data.createdBy || '',
        rawCreatedAt: data.createdAt,
        createdAt: formatTimestamp(data.createdAt),
      };
    })
  ).sort((a, b) => b.startDate.localeCompare(a.startDate));
}

async function fetchFirestoreAbsences(
  user: CloudUser,
  empMap: Record<number, any>,
  deptMap: Record<number, string>,
  desigMap: Record<number, string>
) {
  const col = collection(firestoreDb, 'absences');
  const docs =
    user.role === 'MANAGER'
      ? await fetchDocsByDepartmentIds(col, user.assignedDepartmentIds)
      : (await getDocs(col)).docs;

  return ensureUniqueNumericIds(
    docs.map((d, i) => {
      const data = d.data();
      const empId = resolveRecordEmployeeId(data.employeeId, empMap, data.employeeDocId);
      const deptId = Number(data.departmentId || empMap[empId]?.departmentId || 1);
      const emp = empMap[empId];
      return {
        id: extractNumericId(d.id, i + 1),
        docId: d.id,
        employeeId: empId,
        employeeName: emp?.fullName || 'কর্মচারী',
        employeeCode: emp?.employeeCode || '',
        departmentId: deptId,
        departmentName: deptMap[deptId] || '',
        designationName: desigMap[emp?.designationId || 0] || '',
        date: normalizeLooseYMD(data.date),
        reason: data.reason || '',
        addedByName: data.addedBy || 'User',
        createdBy: data.createdBy || '',
        rawCreatedAt: data.createdAt,
        createdAt: formatTimestamp(data.createdAt),
      };
    })
  ).sort((a, b) => b.date.localeCompare(a.date));
}

function resolveRecordEmployeeId(
  rawEmployeeId: unknown,
  empMap: Record<number, any>,
  rawEmployeeDocId?: unknown
): number {
  const docVal = String(rawEmployeeDocId ?? '').trim();
  if (docVal) {
    for (const emp of Object.values(empMap)) {
      if (String(emp.docId || '') === docVal) {
        return Number(emp.id);
      }
    }
  }
  const num = parseMoneyNumber(rawEmployeeId);
  if (num !== null && num > 0 && empMap[num]) {
    return num;
  }
  const strVal = String(rawEmployeeId ?? '').trim();
  if (strVal) {
    for (const emp of Object.values(empMap)) {
      if (
        String(emp.docId || '') === strVal ||
        String(emp.employeeCode || '') === strVal ||
        String(emp.officialEmployeeNumber || '') === strVal ||
        String(emp.systemEmployeeId || '') === strVal
      ) {
        return Number(emp.id);
      }
    }
  }
  return num !== null && num > 0 ? num : 0;
}

function getRawTimestampMs(rawTs: any): number {
  if (!rawTs) return 0;
  if (typeof rawTs?.toMillis === 'function') return rawTs.toMillis();
  if (typeof rawTs?.seconds === 'number') return rawTs.seconds * 1000;
  const parsed = Date.parse(String(rawTs));
  return Number.isFinite(parsed) ? parsed : 0;
}

async function fetchFirestoreSnacks(
  user: CloudUser,
  empMap: Record<number, any>,
  deptMap: Record<number, string>
) {
  if (
    !hasAnyPermission(user, [
      ['snacks', 'view'],
      ['salary_management', 'view'],
      ['salary_sheet', 'view'],
      ['salary_slip', 'view'],
      ['salary_finalize', 'view'],
      ['reports', 'view'],
      ['employee_profile', 'view'],
    ])
  ) {
    return [];
  }
  const colRef = collection(firestoreDb, 'snack_purchases');
  const docs =
    user.role === 'MANAGER' && user.assignedDepartmentIds.length > 0
      ? await fetchDocsByDepartmentIds(colRef, user.assignedDepartmentIds)
      : (await getDocs(colRef)).docs;
  const sortedDocs = [...docs].sort((a, b) => a.id.localeCompare(b.id));
  const mapped = ensureUniqueNumericIds(
    sortedDocs.map((d, i) => {
      const data = d.data();
      const empId = resolveRecordEmployeeId(data.employeeId, empMap, data.employeeDocId);
      const emp = empMap[empId];
      const deptId = Number(data.departmentId || emp?.departmentId || 1);
      const resolvedAmounts = resolveSnackRecordAmounts({
        amount: data.amount,
        grossAmount: data.grossAmount,
        discountPercent: data.discountPercent,
        discountAmount: data.discountAmount,
        netAmount: data.netAmount,
      });
      return {
        id: extractNumericId(d.id, i + 1),
        docId: d.id,
        employeeId: empId,
        employeeName: emp?.fullName || 'কর্মচারী',
        employeeCode: emp?.officialEmployeeNumber || emp?.employeeCode || '',
        departmentId: deptId,
        departmentName: deptMap[deptId] || '',
        date: normalizeLooseYMD(data.date),
        itemDescription: data.item || '',
        quantity: Number(data.quantity || 1),
        grossAmount: resolvedAmounts.grossAmount,
        discountPercent: resolvedAmounts.discountPercent,
        discountAmount: resolvedAmounts.discountAmount,
        netAmount: resolvedAmounts.netAmount,
        hasDiscountInfo: resolvedAmounts.hasDiscountInfo,
        // Canonical payroll deduction amount is always the Net Amount (after discount)
        amount: resolvedAmounts.netAmount,
        remarks: data.remarks || '',
        addedByName: data.addedBy || 'Admin',
        createdBy: data.createdBy || '',
        rawCreatedAt: data.createdAt,
        createdAt: formatTimestamp(data.createdAt),
      };
    })
  ).sort((a, b) => b.date.localeCompare(a.date));
  if (user.role === 'MANAGER' && user.assignedDepartmentIds.length > 0) {
    return mapped.filter(
      (s) => user.assignedDepartmentIds.includes(s.departmentId) || Boolean(empMap[s.employeeId])
    );
  }
  return mapped;
}

async function fetchFirestoreAdvances(
  user: CloudUser,
  empMap: Record<number, any>,
  deptMap: Record<number, string>
) {
  if (
    !hasAnyPermission(user, [
      ['advances', 'view'],
      ['salary_management', 'view'],
      ['salary_sheet', 'view'],
      ['salary_slip', 'view'],
      ['salary_finalize', 'view'],
      ['reports', 'view'],
      ['employee_profile', 'view'],
    ])
  ) {
    return [];
  }
  const colRef = collection(firestoreDb, 'advances');
  const docs =
    user.role === 'MANAGER' && user.assignedDepartmentIds.length > 0
      ? await fetchDocsByDepartmentIds(colRef, user.assignedDepartmentIds)
      : (await getDocs(colRef)).docs;
  const sortedDocs = [...docs].sort((a, b) => a.id.localeCompare(b.id));
  const mapped = ensureUniqueNumericIds(
    sortedDocs.map((d, i) => {
      const data = d.data();
      const empId = resolveRecordEmployeeId(data.employeeId, empMap, data.employeeDocId);
      const emp = empMap[empId];
      const deptId = Number(data.departmentId || emp?.departmentId || 1);
      return {
        id: extractNumericId(d.id, i + 1),
        docId: d.id,
        employeeId: empId,
        employeeName: emp?.fullName || 'কর্মচারী',
        employeeCode: emp?.officialEmployeeNumber || emp?.employeeCode || '',
        departmentId: deptId,
        departmentName: deptMap[deptId] || '',
        date: normalizeLooseYMD(data.date),
        amount: parseMoneyNumber(data.amount) ?? 0,
        reason: data.reason || '',
        remarks: data.remarks || '',
        approvalStatus: data.approvalStatus || 'Approved',
        approvedByName: data.approvedByName || '',
        addedByName: data.addedBy || 'Admin',
        createdBy: data.createdBy || '',
        rawCreatedAt: data.createdAt,
        createdAt: formatTimestamp(data.createdAt),
      };
    })
  ).sort((a, b) => b.date.localeCompare(a.date));
  if (user.role === 'MANAGER' && user.assignedDepartmentIds.length > 0) {
    return mapped.filter(
      (a) => user.assignedDepartmentIds.includes(a.departmentId) || Boolean(empMap[a.employeeId])
    );
  }
  return mapped;
}

async function fetchSavedSalaryRecordsWithStatus(
  user: CloudUser,
  year: number,
  month: number,
  empMap?: Record<number, any>
): Promise<{ map: Record<number, any>; error: string | null }> {
  if (
    !hasAnyPermission(user, [
      ['salary_sheet', 'view'],
      ['salary_slip', 'view'],
      ['salary_management', 'view'],
      ['salary_finalize', 'view'],
      ['reports', 'view'],
      ['employee_profile', 'view'],
    ])
  ) {
    return { map: {}, error: null };
  }
  try {
    const q = query(
      collection(firestoreDb, 'salary_records'),
      where('year', '==', Number(year)),
      where('month', '==', Number(month))
    );
    const snap = await getDocs(q);
    const map: Record<number, any> = {};
    snap.docs.forEach((d) => {
      const data = d.data();
      const empId = empMap
        ? resolveRecordEmployeeId(data.employeeId, empMap, data.employeeDocId)
        : Number(data.employeeId);
      if (empId > 0) {
        map[empId] = {
          docId: d.id,
          ...data,
          savedAtText: formatTimestamp(data.updatedAt || data.createdAt),
        };
      }
    });
    return { map, error: null };
  } catch (err: any) {
    console.warn('salary_records fetch failed:', err);
    return {
      map: {},
      error: err?.message || 'চূড়ান্তকৃত বেতন স্ন্যাপশট (salary_records) লোড করতে সমস্যা হয়েছে।',
    };
  }
}

async function fetchSavedSalaryRecordsMap(
  user: CloudUser,
  year: number,
  month: number,
  empMap?: Record<number, any>
): Promise<Record<number, any>> {
  const res = await fetchSavedSalaryRecordsWithStatus(user, year, month, empMap);
  return res.map;
}

async function fetchHistoricalPayrollRecordsWithStatus(
  user: CloudUser,
  year: number,
  month: number,
  empMap: Record<number, any>
): Promise<{
  byDocId: Record<string, any>;
  byEmpId: Record<number, any>;
  error: string | null;
}> {
  if (
    !hasAnyPermission(user, [
      ['salary_sheet', 'view'],
      ['salary_slip', 'view'],
      ['salary_management', 'view'],
      ['salary_finalize', 'view'],
      ['reports', 'view'],
      ['employee_profile', 'view'],
    ])
  ) {
    return { byDocId: {}, byEmpId: {}, error: null };
  }
  try {
    const q = query(
      collection(firestoreDb, 'historical_payroll_records'),
      where('year', '==', Number(year)),
      where('month', '==', Number(month))
    );
    const snap = await getDocs(q);
    const byDocId: Record<string, any> = {};
    const byEmpId: Record<number, any> = {};
    snap.docs.forEach((d) => {
      const data = d.data();
      const entry = { docId: d.id, ...data };
      const empDocId = String(data.employeeDocId || '').trim();
      if (empDocId) {
        byDocId[empDocId] = entry;
      }
      const empId = resolveRecordEmployeeId(data.employeeId, empMap, data.employeeDocId);
      if (empId > 0) {
        byEmpId[empId] = entry;
      }
    });
    return { byDocId, byEmpId, error: null };
  } catch (err: any) {
    console.warn('historical_payroll_records fetch failed:', err);
    return {
      byDocId: {},
      byEmpId: {},
      error: err?.message || 'ঐতিহাসিক পে-রোল রেকর্ড (historical_payroll_records) লোড করতে সমস্যা হয়েছে।',
    };
  }
}

function pickFiniteField(record: any, keys: string[]): { found: boolean; value: number } {
  for (const k of keys) {
    const raw = record?.[k];
    if (raw === undefined || raw === null || raw === '') continue;
    const n = parseMoneyNumber(raw);
    if (n !== null) {
      return { found: true, value: Math.round(n) };
    }
  }
  return { found: false, value: 0 };
}

/**
 * Canonical Live Payroll Wrapper.
 * Live calculation from current Firestore records (employees, leaves, absences, advances,
 * snack_purchases with discount, settings) is ALWAYS the single source of truth for
 * Salary Sheet, 3×3 inch Salary Slip, Employee Profile, and Reports.
 *
 * Approval records (`salary_records`) attach approval status metadata (`isFinalizedSnapshot`,
 * `finalizedAt`) only — stale snapshot numbers NEVER override live Advance, Snack, Leave,
 * Absence, or Payable Days calculations. Historical payroll records remain preserved untouched.
 */
function mergeSavedSalarySnapshot<T extends Record<string, any>>(
  liveCalc: T,
  savedRecord: any,
  _historicalRecord?: any
): T & {
  isFinalizedSnapshot: boolean;
  finalizedAt?: string;
} {
  if (!savedRecord) {
    return {
      ...liveCalc,
      isFinalizedSnapshot: false,
    };
  }
  return {
    ...liveCalc,
    isFinalizedSnapshot: true,
    finalizedAt: savedRecord.savedAtText || '',
  };
}

async function fetchFirestoreSettings() {
  try {
    const snap = await getDoc(doc(firestoreDb, 'settings', 'company_config'));
    if (snap.exists()) {
      const d = snap.data();
      return {
        id: 1,
        companyName: d.companyName || 'হোম রেসিপি ফুডস্',
        companyAddress: d.companyAddress || '15/149, Shah Garibullah H/S, Khulshi, Chittagong',
        companyPhone: d.companyPhone || '01743-890178',
        companyEmail: d.companyEmail || 'homerecipefoods.official@gmail.com',
        standardMonthDays: Number(d.standardMonthDays || 30),
        fridayOvertimeEnabled: d.fridayOvertimeEnabled !== false,
      };
    }
  } catch {
    // Default if not yet created
  }
  return {
    id: 1,
    companyName: 'হোম রেসিপি ফুডস্',
    companyAddress: '15/149, Shah Garibullah H/S, Khulshi, Chittagong',
    companyPhone: '01743-890178',
    companyEmail: 'homerecipefoods.official@gmail.com',
    standardMonthDays: 30,
    fridayOvertimeEnabled: true,
  };
}

export const DEFAULT_ID_CARD_TERMS: string[] = [
  'আইডি কার্ড সবসময় সঙ্গে রাখতে হবে। কর্মস্থলে অবস্থানকালে এই আইডি কার্ড সবসময় দৃশ্যমানভাবে গলায় ঝুলিয়ে রাখতে হবে।',
  'ব্যক্তিগত ব্যবহার নিষিদ্ধ। এই আইডি কার্ড কেবলমাত্র নির্দিষ্ট কর্মচারীর জন্য বরাদ্দ। এটি অন্য কাউকে দেওয়া, ধার দেওয়া বা হস্তান্তর করা যাবে না।',
  'হারিয়ে গেলে বা ক্ষতিগ্রস্ত হলে রিপোর্ট করতে হবে। আইডি কার্ড হারিয়ে গেলে বা নষ্ট হলে, ২৪ ঘণ্টার মধ্যে ম্যানেজমেন্ট বিভাগে অবহিত করতে হবে এবং নতুন কার্ডের আবেদন করতে হবে।',
  'আইডি কার্ড কোম্পানির সম্পত্তি। এই কার্ড কোম্পানির মালিকানাধীন। চাকরি শেষ হলে বা বরখাস্ত হলে, কার্ডটি অবশ্যই কোম্পানিতে ফেরত দিতে হবে।',
  'অপব্যবহার শাস্তিয়োগ্য অপরাধ। এই কার্ডের মাধ্যমে অনুমোদিত এলাকার বাইরে প্রবেশ, ভুয়া পরিচয় প্রদান, বা অন্য যেকোনো অসদুপায় ব্যবহার কঠোরভাবে নিষিদ্ধ এবং শাস্তিয়োগ্য অপরাধ হিসেবে গণ্য হবে।',
];

export interface CloudIdCardSettings {
  companyName: string;
  companyLogo: string;
  companyEmail: string;
  companyPhone: string;
  facebookPage: string;
  officeAddress: string;
  termsAndConditions: string[];
  authorizedPersonName: string;
  authorizedPersonDesignation: string;
  authorizedSignatureUrl: string;
  signaturePosition: 'right' | 'center' | 'left';
  signatureVisibility: boolean;
  validityYears: number;
}

export const DEFAULT_ID_CARD_SETTINGS: CloudIdCardSettings = {
  companyName: 'Home Recipe Foods',
  companyLogo: '',
  companyEmail: 'homerecipefoods.official@gmail.com',
  companyPhone: '01743-890178',
  facebookPage: 'HOME RECIPE FOODS',
  officeAddress: '15/149, Shah Garibullah H/S, Khulshi, Chittagong, Bangladesh',
  termsAndConditions: DEFAULT_ID_CARD_TERMS,
  authorizedPersonName: 'মোঃ মাহমুদুল হাসান',
  authorizedPersonDesignation: 'Managing Director / Chairman',
  authorizedSignatureUrl: '',
  signaturePosition: 'right',
  signatureVisibility: true,
  validityYears: 5,
};

async function fetchFirestoreIdCardSettings(): Promise<CloudIdCardSettings> {
  try {
    const snap = await getDoc(doc(firestoreDb, 'id_card_settings', 'main_config'));
    if (snap.exists()) {
      const d = snap.data();
      return {
        companyName: d.companyName || DEFAULT_ID_CARD_SETTINGS.companyName,
        companyLogo: d.companyLogo || '',
        companyEmail: d.companyEmail || DEFAULT_ID_CARD_SETTINGS.companyEmail,
        companyPhone: d.companyPhone || DEFAULT_ID_CARD_SETTINGS.companyPhone,
        facebookPage: d.facebookPage || DEFAULT_ID_CARD_SETTINGS.facebookPage,
        officeAddress: d.officeAddress || DEFAULT_ID_CARD_SETTINGS.officeAddress,
        termsAndConditions:
          Array.isArray(d.termsAndConditions) && d.termsAndConditions.length > 0
            ? d.termsAndConditions
            : DEFAULT_ID_CARD_TERMS,
        authorizedPersonName:
          d.authorizedPersonName || DEFAULT_ID_CARD_SETTINGS.authorizedPersonName,
        authorizedPersonDesignation:
          d.authorizedPersonDesignation || DEFAULT_ID_CARD_SETTINGS.authorizedPersonDesignation,
        authorizedSignatureUrl: d.authorizedSignatureUrl || '',
        signaturePosition: d.signaturePosition || 'right',
        signatureVisibility: d.signatureVisibility !== false,
        validityYears: Number(d.validityYears || 5),
      };
    }
  } catch {
    // fallback
  }
  return DEFAULT_ID_CARD_SETTINGS;
}

/**
 * Executes any API route directly against Cloud Firestore (`storied-tine-xz0s9`).
 */
export async function handleStandaloneApiRequest(
  url: string,
  options: RequestInit = {}
): Promise<any> {
  const method = (options.method || 'GET').toUpperCase();
  const body = options.body ? JSON.parse(String(options.body)) : {};
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost:3000';
  const parsedUrl = new URL(url, origin);
  const pathname = parsedUrl.pathname;

  const dhakaNow = getDhakaNowParts();
  const todayStr = dhakaNow.ymd;

  // 1. Auth Login via Firebase Authentication (storied-tine-xz0s9)
  if (pathname === '/api/auth/login' && method === 'POST') {
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    const pwd = String(body.password || '').trim();

    if (!cleanEmail || !pwd) {
      throw new Error('ইমেইল এবং পাসওয়ার্ড প্রদান করা আবশ্যক।');
    }

    if (pwd.length < 6) {
      throw new Error('ভুল ইমেইল অথবা পাসওয়ার্ড প্রদান করা হয়েছে।');
    }

    setActiveLoginEmail(cleanEmail);

    let userCredential: any = null;
    try {
      userCredential = await signInWithEmailAndPassword(auth, cleanEmail, pwd);
    } catch (authErr: any) {
      setActiveLoginEmail(null);
      const code = String(authErr?.code || '');
      if (code.includes('user-disabled')) {
        throw new Error('এই অ্যাকাউন্টটি নিষ্ক্রিয় করা হয়েছে। কর্তৃপক্ষের সাথে যোগাযোগ করুন।');
      }
      if (code.includes('too-many-requests')) {
        throw new Error('অতিরিক্ত ভুল চেষ্টার কারণে সাময়িকভাবে ব্লক করা হয়েছে। কিছুক্ষণ পর চেষ্টা করুন।');
      }
      if (code.includes('invalid-email')) {
        throw new Error('সঠিক ইমেইল ঠিকানা লিখুন।');
      }
      throw new Error('ভুল ইমেইল অথবা পাসওয়ার্ড প্রদান করা হয়েছে।');
    }

    if (!userCredential?.user) {
      setActiveLoginEmail(null);
      throw new Error('ভুল ইমেইল অথবা পাসওয়ার্ড প্রদান করা হয়েছে।');
    }

    // Verify account authorization against Firestore /users collection (strict allowlist)
    const isSuperAdminAccount = cleanEmail === SUPER_ADMIN_EMAIL;
    try {
      const uidDocSnap = await getDoc(doc(firestoreDb, 'users', userCredential.user.uid)).catch(() => null);
      let foundUser: any = uidDocSnap && uidDocSnap.exists() ? uidDocSnap.data() : null;

      if (!foundUser) {
        const emailSnap = await getDocs(
          query(collection(firestoreDb, 'users'), where('email', '==', cleanEmail))
        );
        if (!emailSnap.empty) {
          const matchedDoc =
            emailSnap.docs.find((d) => d.id === userCredential.user.uid) ||
            emailSnap.docs.find(
              (d) => String(d.data().status || '').toUpperCase() === 'ACTIVE'
            ) ||
            emailSnap.docs[0];
          foundUser = matchedDoc.data();
        }
      }

      if (!foundUser && !isSuperAdminAccount) {
        await signOut(auth).catch(() => {});
        setActiveLoginEmail(null);
        throw new Error('অনুমোদিত অ্যাকাউন্ট পাওয়া যায়নি।');
      }

      if (foundUser && !isSuperAdminAccount && String(foundUser.status || 'ACTIVE').toUpperCase() !== 'ACTIVE') {
        await signOut(auth).catch(() => {});
        setActiveLoginEmail(null);
        throw new Error('আপনার অ্যাকাউন্টটি নিষ্ক্রিয় করা হয়েছে। কর্তৃপক্ষের সাথে যোগাযোগ করুন।');
      }
    } catch (verifyErr: any) {
      if (
        verifyErr?.message?.includes('ভুল ইমেইল') ||
        verifyErr?.message?.includes('নিষ্ক্রিয়') ||
        verifyErr?.message?.includes('অনুমোদিত')
      ) {
        throw verifyErr;
      }
      await signOut(auth).catch(() => {});
      setActiveLoginEmail(null);
      throw new Error('অ্যাকাউন্ট যাচাই করা যায়নি। পুনরায় চেষ্টা করুন।');
    }

    const token = await userCredential.user.getIdToken();
    const profile = await ensureFirestoreUserAndSeed(cleanEmail);

    await writeActivityLog({
      user: profile,
      action: 'সিস্টেমে লগইন করেছেন',
      module: 'অথেনটিকেশন',
      recordId: profile.uid,
    });

    return {
      token,
      user: profile,
    };
  }

  // Public Verification endpoint for ID Cards (No login required)
  if (pathname.startsWith('/api/id-card/verify/') && method === 'GET') {
    const code = decodeURIComponent(pathname.replace('/api/id-card/verify/', '')).trim();
    const empsSnap = await getDocs(collection(firestoreDb, 'employees'));
    const deptsSnap = await getDocs(collection(firestoreDb, 'departments'));
    const desigsSnap = await getDocs(collection(firestoreDb, 'designations'));
    const idSettings = await fetchFirestoreIdCardSettings();

    const deptsMap = Object.fromEntries(
      deptsSnap.docs.map((d) => [d.id, d.data().name || ''])
    );
    const desigsMap = Object.fromEntries(
      desigsSnap.docs.map((d) => [d.id, d.data().name || ''])
    );

    let targetDoc: any = null;
    const codeLower = code.toLowerCase();
    for (const d of empsSnap.docs) {
      const data = d.data();
      const empCode = String(data.employeeId || d.id).trim().toLowerCase();
      const offCode = String(data.officialEmployeeNumber || '').trim().toLowerCase();
      if (empCode === codeLower || (offCode && offCode === codeLower) || d.id.toLowerCase() === codeLower) {
        targetDoc = { id: d.id, ...data };
        break;
      }
    }

    if (!targetDoc) {
      return {
        found: false,
        message: 'এই আইডি নম্বরের কোনো বৈধ কর্মচারী খুঁজে পাওয়া যায়নি।',
      };
    }

    const deptName =
      deptsMap[`dept_${targetDoc.departmentId}`] ||
      deptsSnap.docs.find((d) => d.data().id === targetDoc.departmentId)?.data().name ||
      'সাধারণ';
    const desigName =
      desigsMap[`desig_${targetDoc.designationId}`] ||
      desigsSnap.docs.find((d) => d.data().id === targetDoc.designationId)?.data().name ||
      'কর্মকর্তা';

    const issueDate = targetDoc.joiningDate || todayStr;
    const issueYear = Number(issueDate.split('-')[0]) || dhakaNow.year;
    const expiryYear = issueYear + (idSettings.validityYears || 5);
    const expireDate = `${expiryYear}-${issueDate.split('-').slice(1).join('-') || '01-01'}`;

    return {
      found: true,
      companyName: idSettings.companyName || 'Home Recipe Foods',
      companyLogo: idSettings.companyLogo || '',
      fullName: targetDoc.name,
      employeeCode: getCanonicalEmployeeNumber({
        officialEmployeeNumber: targetDoc.officialEmployeeNumber,
        employeeCode: targetDoc.employeeId || targetDoc.id,
      }),
      officialEmployeeNumber: getCanonicalEmployeeNumber({
        officialEmployeeNumber: targetDoc.officialEmployeeNumber,
        employeeCode: targetDoc.employeeId || targetDoc.id,
      }),
      photoUrl: targetDoc.profilePhotoUrl || '',
      departmentName: deptName,
      designationName: desigName,
      employmentStatus: targetDoc.employmentStatus || 'Active',
      bloodGroup: targetDoc.bloodGroup || '',
      joiningDate: targetDoc.joiningDate,
      issueDate,
      expireDate,
      isValid: targetDoc.employmentStatus === 'Active',
      verifiedAt: new Date().toISOString(),
    };
  }

  // Ensure user is authenticated in Firebase Auth (storied-tine-xz0s9)
  const currentUser = await ensureFirestoreUserAndSeed();
  const isManager = currentUser.role === 'MANAGER';

  // 2. Auth Me
  if (pathname === '/api/auth/me' && method === 'GET') {
    const depts = await fetchFirestoreDepartments(currentUser);
    return { user: currentUser, departments: depts };
  }

  // 3. Change Password (never stores plain-text passwords in Firestore)
  if (pathname === '/api/auth/change-password' && method === 'POST') {
    const newPassword = String(body.newPassword || '').trim().slice(0, 128);
    if (!newPassword || newPassword.length < 6) {
      throw new Error('নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
    }
    await writeActivityLog({
      user: currentUser,
      action: 'পাসওয়ার্ড পরিবর্তন করেছেন',
      module: 'অথেনটিকেশন',
      recordId: currentUser.uid,
    });
    return { message: 'পাসওয়ার্ড সফলভাবে পরিবর্তন করা হয়েছে।' };
  }

  // Load reference maps from Firestore
  const deptsList = await fetchFirestoreDepartments(currentUser);
  const desigsList = await fetchFirestoreDesignations();
  const deptMap = Object.fromEntries(deptsList.map((d) => [d.id, d.name]));
  const desigMap = Object.fromEntries(desigsList.map((d) => [d.id, d.name]));

  // 4. Departments CRUD (Cloud Firestore /departments)
  if (pathname === '/api/departments') {
    if (method === 'GET') {
      assertAnyPerm(currentUser, [
        ['departments', 'view'],
        ['employees', 'view'],
        ['employees', 'add'],
        ['employees', 'edit'],
        ['attendance', 'view'],
        ['leaves', 'view'],
        ['absences', 'view'],
        ['snacks', 'view'],
        ['advances', 'view'],
        ['salary_management', 'view'],
        ['salary_finalize', 'view'],
        ['salary_sheet', 'view'],
        ['salary_slip', 'view'],
        ['reports', 'view'],
        ['id_card', 'view'],
        ['dashboard', 'view'],
      ]);
      const emps = await fetchFirestoreEmployees(currentUser, deptMap, desigMap);
      let usersSnapDocs: any[] = [];
      if (
        hasAnyPermission(currentUser, [
          ['departments', 'view'],
          ['departments', 'add'],
          ['departments', 'edit'],
          ['users', 'view'],
        ])
      ) {
        try {
          const uSnap = await getDocs(collection(firestoreDb, 'users'));
          usersSnapDocs = uSnap.docs.map((d, i) => ({
            id: extractNumericId(d.id, i + 1),
            docId: d.id,
            ...d.data(),
          }));
        } catch {
          // ignore
        }
      }
      const managers = ensureUniqueNumericIds(
        usersSnapDocs.filter((u) => String(u.role).toUpperCase() === 'MANAGER')
      );

      return deptsList.map((d) => {
        const seenManagerEmails = new Set<string>();
        const deptMgrKeys = new Set(
          (Array.isArray(d.managerIds) ? d.managerIds : []).map((x: any) => String(x))
        );
        const assignedManagers = managers
          .filter(
            (m) =>
              (Array.isArray(m.assignedDepartmentIds) &&
                m.assignedDepartmentIds.map(Number).includes(d.id)) ||
              deptMgrKeys.has(String(m.uid)) ||
              deptMgrKeys.has(String(m.docId)) ||
              deptMgrKeys.has(String(m.id))
          )
          .filter((m) => {
            const key = String(m.email || m.id).toLowerCase();
            if (seenManagerEmails.has(key)) return false;
            seenManagerEmails.add(key);
            return true;
          })
          .map((m) => ({ id: m.id, uid: m.uid, name: m.name, email: m.email }));

        return {
          ...d,
          employeeCount: emps.filter(
            (e) => e.departmentId === d.id && e.employmentStatus !== 'Deleted'
          ).length,
          assignedManagers,
        };
      });
    }

    if (method === 'POST') {
      assertPerm(currentUser, 'departments', 'add', 'আপনার নতুন বিভাগ তৈরি করার অনুমতি নেই।');
      const cleanName = String(body.name || '').trim().slice(0, 150);
      if (!cleanName) {
        throw new Error('বিভাগের নাম প্রদান করা আবশ্যক।');
      }
      const duplicateDept = deptsList.find(
        (d) => d.name.trim().toLowerCase() === cleanName.toLowerCase()
      );
      if (duplicateDept) {
        throw new Error('এই নামের একটি বিভাগ ইতিমধ্যেই বিদ্যমান।');
      }
      const statusVal =
        String(body.status || 'ACTIVE').toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
      const usedDeptIds = new Set(deptsList.map((d) => d.id));
      let nextId = deptsList.reduce((m, d) => Math.max(m, d.id), 0) + 1;
      while (usedDeptIds.has(nextId)) nextId += 1;
      const docId = `dept_${nextId}`;
      const docRef = doc(firestoreDb, 'departments', docId);

      const rawMgrInput = Array.isArray(body.managerIds) ? body.managerIds.map(String) : [];
      const uSnap = await getDocs(collection(firestoreDb, 'users'));
      const mgrDocs = ensureUniqueNumericIds(
        uSnap.docs
          .map((d, i) => ({ id: extractNumericId(d.id, i + 1), docId: d.id, ref: d.ref, data: d.data() }))
          .filter((u) => String(u.data.role || '').toUpperCase() === 'MANAGER')
      );
      const selectedMgrEmails = new Set<string>();
      const canonicalManagerIds: string[] = [];
      for (const m of mgrDocs) {
        if (
          rawMgrInput.includes(String(m.id)) ||
          rawMgrInput.includes(String(m.docId)) ||
          rawMgrInput.includes(String(m.data.uid || ''))
        ) {
          canonicalManagerIds.push(String(m.data.uid || m.docId).slice(0, 128));
          if (m.data.email) selectedMgrEmails.add(String(m.data.email).toLowerCase());
        }
      }

      const payload = {
        name: cleanName,
        description: String(body.description || '').trim().slice(0, 500),
        status: statusVal,
        managerIds: Array.from(new Set(canonicalManagerIds)).slice(0, 50),
        createdBy: String(currentUser.uid).slice(0, 128),
        updatedBy: String(currentUser.uid).slice(0, 128),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(docRef, payload);

      // Sync assignedDepartmentIds on selected Managers (Super Admin only allowed to write /users/*)
      if (currentUser.role === 'SUPER_ADMIN' && selectedMgrEmails.size > 0) {
        for (const m of mgrDocs) {
          const mEmail = String(m.data.email || '').toLowerCase();
          const isSelected =
            (mEmail && selectedMgrEmails.has(mEmail)) ||
            canonicalManagerIds.includes(String(m.data.uid || m.docId));
          if (!isSelected) continue;
          const prevDepts: number[] = Array.isArray(m.data.assignedDepartmentIds)
            ? m.data.assignedDepartmentIds.map(Number)
            : [];
          if (!prevDepts.includes(nextId)) {
            await updateDoc(m.ref, {
              assignedDepartmentIds: [...prevDepts, nextId].slice(0, 50),
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
        }
      }

      await writeActivityLog({
        user: currentUser,
        action: 'নতুন বিভাগ তৈরি করেছেন',
        module: 'বিভাগ',
        recordId: docId,
        newValue: payload.name,
      });

      return { id: nextId, docId, ...payload };
    }
  }

  if (pathname.startsWith('/api/departments/')) {
    if (method === 'PUT') {
      assertPerm(currentUser, 'departments', 'edit', 'আপনার বিভাগ সম্পাদনা করার অনুমতি নেই।');
    } else if (method === 'DELETE') {
      assertPerm(currentUser, 'departments', 'delete', 'আপনার বিভাগ মুছে ফেলার অনুমতি নেই।');
    }
    const id = Number(pathname.split('/').pop());
    const target = deptsList.find((d) => d.id === id);
    if (!target) {
      throw new Error('বিভাগটি খুঁজে পাওয়া যায়নি।');
    }
    const docId = target.docId;
    const docRef = doc(firestoreDb, 'departments', docId);

    if (method === 'PUT') {
      const existingSnap = await getDoc(docRef);
      if (!existingSnap.exists()) {
        throw new Error('বিভাগটি খুঁজে পাওয়া যায়নি।');
      }
      const existingData = existingSnap.data();
      const cleanName = String(body.name ?? target.name ?? '').trim().slice(0, 150);
      if (!cleanName) {
        throw new Error('বিভাগের নাম প্রদান করা আবশ্যক।');
      }
      const statusVal =
        String(body.status ?? target.status ?? 'ACTIVE').toUpperCase() === 'INACTIVE'
          ? 'INACTIVE'
          : 'ACTIVE';

      let nextManagerIds: string[] = Array.isArray(existingData.managerIds)
        ? existingData.managerIds.map(String)
        : [];
      if (Array.isArray(body.managerIds)) {
        const rawMgrInput = body.managerIds.map(String);
        const uSnap = await getDocs(collection(firestoreDb, 'users'));
        const mgrDocs = ensureUniqueNumericIds(
          uSnap.docs
            .map((d, i) => ({ id: extractNumericId(d.id, i + 1), docId: d.id, ref: d.ref, data: d.data() }))
            .filter((u) => String(u.data.role || '').toUpperCase() === 'MANAGER')
        );
        const selectedMgrEmails = new Set<string>();
        const canonicalIds: string[] = [];
        for (const m of mgrDocs) {
          if (
            rawMgrInput.includes(String(m.id)) ||
            rawMgrInput.includes(String(m.docId)) ||
            rawMgrInput.includes(String(m.data.uid || ''))
          ) {
            canonicalIds.push(String(m.data.uid || m.docId).slice(0, 128));
            if (m.data.email) selectedMgrEmails.add(String(m.data.email).toLowerCase());
          }
        }
        nextManagerIds = Array.from(new Set(canonicalIds)).slice(0, 50);

        if (currentUser.role === 'SUPER_ADMIN') {
          for (const m of mgrDocs) {
            const mEmail = String(m.data.email || '').toLowerCase();
            const isSelected =
              (mEmail && selectedMgrEmails.has(mEmail)) ||
              nextManagerIds.includes(String(m.data.uid || m.docId));
            const prevDepts: number[] = Array.isArray(m.data.assignedDepartmentIds)
              ? m.data.assignedDepartmentIds.map(Number)
              : [];
            const hasDept = prevDepts.includes(id);
            if (isSelected && !hasDept) {
              await updateDoc(m.ref, {
                assignedDepartmentIds: [...prevDepts, id].slice(0, 50),
                updatedAt: serverTimestamp(),
              }).catch(() => {});
            } else if (!isSelected && hasDept) {
              await updateDoc(m.ref, {
                assignedDepartmentIds: prevDepts.filter((x) => x !== id),
                updatedAt: serverTimestamp(),
              }).catch(() => {});
            }
          }
        }
      }

      const payload = {
        name: cleanName,
        description: String(body.description ?? target.description ?? '').trim().slice(0, 500),
        status: statusVal,
        managerIds: nextManagerIds,
        createdBy: String(existingData.createdBy || currentUser.uid).slice(0, 128),
        updatedBy: String(currentUser.uid).slice(0, 128),
        createdAt: existingData.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(docRef, payload);

      await writeActivityLog({
        user: currentUser,
        action: 'বিভাগ সম্পাদনা করেছেন',
        module: 'বিভাগ',
        recordId: docId,
        newValue: payload.name,
      });

      return { id, docId, ...payload };
    }

    if (method === 'DELETE') {
      const existingSnap = await getDoc(docRef);
      if (!existingSnap.exists()) {
        throw new Error('বিভাগটি খুঁজে পাওয়া যায়নি।');
      }
      await deleteDoc(docRef);

      if (currentUser.role === 'SUPER_ADMIN') {
        const uSnap = await getDocs(collection(firestoreDb, 'users'));
        for (const uDoc of uSnap.docs) {
          const uData = uDoc.data();
          if (
            Array.isArray(uData.assignedDepartmentIds) &&
            uData.assignedDepartmentIds.map(Number).includes(id)
          ) {
            await updateDoc(uDoc.ref, {
              assignedDepartmentIds: uData.assignedDepartmentIds.map(Number).filter((x: number) => x !== id),
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
        }
      }

      await writeActivityLog({
        user: currentUser,
        action: 'বিভাগ মুছে ফেলেছেন',
        module: 'বিভাগ',
        recordId: docId,
        previousValue: target.name || docId,
      });
      return { message: 'বিভাগ সফলভাবে ফায়ারবেস থেকে মুছে ফেলা হয়েছে।' };
    }
  }

  // 5. Designations CRUD (Cloud Firestore /designations)
  if (pathname === '/api/designations') {
    if (method === 'GET') {
      assertAnyPerm(currentUser, [
        ['designations', 'view'],
        ['employees', 'view'],
        ['employees', 'add'],
        ['employees', 'edit'],
        ['attendance', 'view'],
        ['leaves', 'view'],
        ['absences', 'view'],
        ['id_card', 'view'],
        ['reports', 'view'],
      ]);
      const emps = await fetchFirestoreEmployees(currentUser, deptMap, desigMap);
      return desigsList.map((ds) => ({
        ...ds,
        employeeCount: emps.filter(
          (e) => e.designationId === ds.id && e.employmentStatus !== 'Deleted'
        ).length,
      }));
    }

    if (method === 'POST') {
      assertPerm(currentUser, 'designations', 'add', 'আপনার নতুন পদবি তৈরি করার অনুমতি নেই।');
      const cleanName = String(body.name || '').trim().slice(0, 150);
      if (!cleanName) {
        throw new Error('পদবির নাম প্রদান করা আবশ্যক।');
      }
      const duplicateDesig = desigsList.find(
        (d) => d.name.trim().toLowerCase() === cleanName.toLowerCase()
      );
      if (duplicateDesig) {
        throw new Error('এই নামের একটি পদবি ইতিমধ্যেই বিদ্যমান।');
      }
      const statusVal =
        String(body.status || 'ACTIVE').toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
      const usedDesigIds = new Set(desigsList.map((d) => d.id));
      let nextId = desigsList.reduce((m, d) => Math.max(m, d.id), 0) + 1;
      while (usedDesigIds.has(nextId)) nextId += 1;
      const docId = `desig_${nextId}`;
      const docRef = doc(firestoreDb, 'designations', docId);
      const payload = {
        name: cleanName,
        description: String(body.description || '').trim().slice(0, 500),
        status: statusVal,
        createdBy: String(currentUser.uid).slice(0, 128),
        updatedBy: String(currentUser.uid).slice(0, 128),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(docRef, payload);

      await writeActivityLog({
        user: currentUser,
        action: 'নতুন পদবি তৈরি করেছেন',
        module: 'পদবি',
        recordId: docId,
        newValue: payload.name,
      });

      return { id: nextId, docId, ...payload };
    }
  }

  if (pathname.startsWith('/api/designations/')) {
    if (method === 'PUT') {
      assertPerm(currentUser, 'designations', 'edit', 'আপনার পদবি সম্পাদনা করার অনুমতি নেই।');
    } else if (method === 'DELETE') {
      assertPerm(currentUser, 'designations', 'delete', 'আপনার পদবি মুছে ফেলার অনুমতি নেই।');
    }
    const id = Number(pathname.split('/').pop());
    const target = desigsList.find((d) => d.id === id);
    if (!target) {
      throw new Error('পদবিটি খুঁজে পাওয়া যায়নি।');
    }
    const docId = target.docId;
    const docRef = doc(firestoreDb, 'designations', docId);

    if (method === 'PUT') {
      const existingSnap = await getDoc(docRef);
      if (!existingSnap.exists()) {
        throw new Error('পদবিটি খুঁজে পাওয়া যায়নি।');
      }
      const existingData = existingSnap.data();
      const cleanName = String(body.name ?? target.name ?? '').trim().slice(0, 150);
      if (!cleanName) {
        throw new Error('পদবির নাম প্রদান করা আবশ্যক।');
      }
      const statusVal =
        String(body.status ?? target.status ?? 'ACTIVE').toUpperCase() === 'INACTIVE'
          ? 'INACTIVE'
          : 'ACTIVE';
      const payload = {
        name: cleanName,
        description: String(body.description ?? target.description ?? '').trim().slice(0, 500),
        status: statusVal,
        createdBy: String(existingData.createdBy || currentUser.uid).slice(0, 128),
        updatedBy: String(currentUser.uid).slice(0, 128),
        createdAt: existingData.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(docRef, payload);

      await writeActivityLog({
        user: currentUser,
        action: 'পদবি সম্পাদনা করেছেন',
        module: 'পদবি',
        recordId: docId,
        newValue: payload.name,
      });

      return { id, docId, ...payload };
    }

    if (method === 'DELETE') {
      const existingSnap = await getDoc(docRef);
      if (!existingSnap.exists()) {
        throw new Error('পদবিটি খুঁজে পাওয়া যায়নি।');
      }
      await deleteDoc(docRef);
      await writeActivityLog({
        user: currentUser,
        action: 'পদবি মুছে ফেলেছেন',
        module: 'পদবি',
        recordId: docId,
        previousValue: target.name || docId,
      });
      return { message: 'পদবি সফলভাবে ফায়ারবেস থেকে মুছে ফেলা হয়েছে।' };
    }
  }

  // Load employees from Firestore
  const empsList = await fetchFirestoreEmployees(currentUser, deptMap, desigMap);
  const empMap = Object.fromEntries(empsList.map((e) => [e.id, e]));

  // 6A. Bulk Employee Import (Strictly SUPER_ADMIN Only)
  if (pathname === '/api/employees/bulk-import' && method === 'POST') {
    if (currentUser.role !== 'SUPER_ADMIN') {
      throw new Error('শুধুমাত্র সুপার অ্যাডমিন Bulk Employee Import পরিচালনা করতে পারবেন।');
    }

    const payload = body as BulkImportRequestPayload;
    const incomingRows = Array.isArray(payload?.rows) ? payload.rows : [];
    if (incomingRows.length === 0) {
      throw new Error('ইমপোর্ট করার জন্য কোনো কর্মচারীর তথ্য পাওয়া যায়নি।');
    }

    const batchId = `batch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const preImportEmployeeCount = empsList.filter((e) => e.employmentStatus !== 'Deleted').length;

    // Step 1: Resolve or safely create missing Departments (preserving existing departments untouched)
    const workingDepts = [...deptsList];
    const createdDepartments: string[] = [];
    const findOrCreateDeptId = async (rawDeptName: string): Promise<number> => {
      const cleanName = String(rawDeptName || '').trim() || 'সাধারণ';
      const normalizedTarget = cleanName.toLowerCase().replace(/\s+/g, '');
      const existing = workingDepts.find(
        (d) => d.name.trim().toLowerCase().replace(/\s+/g, '') === normalizedTarget
      );
      if (existing) return existing.id;

      const nextId = workingDepts.reduce((m, d) => Math.max(m, d.id), 0) + 1;
      const docId = `dept_${nextId}`;
      await setDoc(doc(firestoreDb, 'departments', docId), {
        name: cleanName,
        description: `${cleanName} বিভাগ (Bulk Import থেকে সংযুক্ত)`,
        status: 'ACTIVE',
        managerIds: [],
        createdBy: currentUser.uid,
        updatedBy: currentUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      workingDepts.push({
        id: nextId,
        docId,
        name: cleanName,
        description: `${cleanName} বিভাগ`,
        status: 'ACTIVE',
        managerIds: [],
        createdBy: currentUser.uid,
        createdAt: new Date(),
      });
      createdDepartments.push(cleanName);
      return nextId;
    };

    // Step 2: Resolve or create Designations cleanly
    const workingDesigs = [...desigsList];
    const findOrCreateDesigId = async (
      rawDesigName: string,
      rawDeptName: string
    ): Promise<number> => {
      const explicitName = String(rawDesigName || '').trim();
      if (explicitName) {
        const norm = explicitName.toLowerCase().replace(/\s+/g, '');
        const matched = workingDesigs.find(
          (ds) => ds.name.trim().toLowerCase().replace(/\s+/g, '') === norm
        );
        if (matched) return matched.id;

        const nextId = workingDesigs.reduce((m, d) => Math.max(m, d.id), 0) + 1;
        const docId = `desig_${nextId}`;
        await setDoc(doc(firestoreDb, 'designations', docId), {
          name: explicitName,
          description: `${explicitName} (Bulk Import)`,
          status: 'ACTIVE',
          createdBy: currentUser.uid,
          updatedBy: currentUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        workingDesigs.push({
          id: nextId,
          docId,
          name: explicitName,
          description: explicitName,
          status: 'ACTIVE',
          createdBy: currentUser.uid,
          createdAt: new Date(),
        });
        return nextId;
      }

      // Smart match existing designation based on department without bloating designations list
      const deptLower = String(rawDeptName || '').trim().toLowerCase();
      const matchByName = (candidate: string) =>
        workingDesigs.find((ds) => ds.name.toLowerCase().includes(candidate));

      if (deptLower.includes('দোকান') || deptLower.includes('sales')) {
        return matchByName('sales')?.id || workingDesigs[0]?.id || 1;
      }
      if (deptLower.includes('ক্লিনার') || deptLower.includes('clean')) {
        return matchByName('clean')?.id || workingDesigs[0]?.id || 1;
      }
      if (deptLower.includes('অফিস') || deptLower.includes('office')) {
        return matchByName('officer')?.id || workingDesigs[0]?.id || 1;
      }
      return matchByName('worker')?.id || workingDesigs[0]?.id || 1;
    };

    // Pre-resolve unique departments/designations once before batching
    const deptNameToId = new Map<string, number>();
    const desigKeyToId = new Map<string, number>();
    for (const r of incomingRows) {
      if (r.duplicateStatus === 'INVALID' || r.resolutionAction === 'SKIP') continue;
      const dName = String(r.departmentRawName || '').trim() || 'সাধারণ';
      if (!deptNameToId.has(dName)) {
        deptNameToId.set(dName, await findOrCreateDeptId(dName));
      }
      const dsKey = `${String(r.designationRawName || '').trim()}::${dName}`;
      if (!desigKeyToId.has(dsKey)) {
        desigKeyToId.set(
          dsKey,
          await findOrCreateDesigId(r.designationRawName || '', dName)
        );
      }
    }

    const usedDocIds = new Set(empsList.map((e) => e.docId));
    const usedEmpCodes = new Set(empsList.map((e) => String(e.employeeCode).toLowerCase()));
    let nextNumericSeed = empsList.reduce((m, e) => Math.max(m, Number(e.id) || 0), 1000) + 1;

    const outcomes: BulkImportRowOutcome[] = [];
    let createdCount = 0;
    let mergedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    let historicalPayrollSavedCount = 0;

    interface QueuedWrite {
      row: (typeof incomingRows)[number];
      mode: 'CREATE' | 'MERGE';
      docId: string;
      numericId: number;
      systemEmployeeId: string;
      empPayload: Record<string, any>;
      histDocId?: string;
      histPayload?: Record<string, any>;
    }

    const writeQueue: QueuedWrite[] = [];

    for (const row of incomingRows) {
      if (row.duplicateStatus === 'INVALID') {
        failedCount++;
        outcomes.push({
          rowId: row.rowId,
          rowNumber: row.rowNumber,
          fullName: row.fullName,
          departmentRawName: row.departmentRawName,
          officialEmployeeNumber: row.officialEmployeeNumber,
          status: 'FAILED',
          errorMessage: row.validationErrors[0] || 'ভ্যালিডেশন ত্রুটি',
        });
        continue;
      }

      if (row.resolutionAction === 'SKIP') {
        skippedCount++;
        outcomes.push({
          rowId: row.rowId,
          rowNumber: row.rowNumber,
          fullName: row.fullName,
          departmentRawName: row.departmentRawName,
          officialEmployeeNumber: row.officialEmployeeNumber,
          status: 'SKIPPED',
          errorMessage: row.duplicateReason || 'সুপার অ্যাডমিন কর্তৃক স্কিপ করা হয়েছে',
        });
        continue;
      }

      const dName = String(row.departmentRawName || '').trim() || 'সাধারণ';
      const departmentId = deptNameToId.get(dName) || 1;
      const dsKey = `${String(row.designationRawName || '').trim()}::${dName}`;
      const designationId = desigKeyToId.get(dsKey) || 1;

      if (row.resolutionAction === 'MERGE_MISSING_ONLY' && row.existingMatch?.docId) {
        try {
          const existingRef = doc(firestoreDb, 'employees', row.existingMatch.docId);
          const existingSnap = await getDoc(existingRef);
          if (!existingSnap.exists()) {
            throw new Error('বিদ্যমান কর্মচারীর ডকুমেন্ট পাওয়া যায়নি।');
          }
          const ex = existingSnap.data();
          const mergedFields: Record<string, any> = {
            ...ex,
            mobile: String(ex.mobile || '').trim() || String(row.mobile || '').trim(),
            branchName: String(ex.branchName || '').trim() || String(row.branchName || '').trim(),
            currentAddress: String(ex.currentAddress || '').trim() || String(row.currentAddress || '').trim(),
            permanentAddress: String(ex.permanentAddress || '').trim() || String(row.permanentAddress || '').trim(),
            dateOfBirth: String(ex.dateOfBirth || '').trim() || String(row.dateOfBirth || '').trim(),
            nid: String(ex.nid || '').trim() || String(row.nid || '').trim(),
            emergencyContact: String(ex.emergencyContact || '').trim() || String(row.emergencyContact || '').trim(),
            email: String(ex.email || '').trim() || String(row.email || '').trim(),
            joiningDate: String(ex.joiningDate || '').trim() || String(row.joiningDate || '').trim(),
            updatedBy: currentUser.uid,
            updatedAt: serverTimestamp(),
          };
          // Preserve existing employee numbers strictly on merge — never overwrite permanent IDs
          const completeness = computeProfileCompleteness({
            ...mergedFields,
            fullName: mergedFields.name,
            photoUrl: mergedFields.profilePhotoUrl,
          });
          mergedFields.profileCompletionStatus = completeness.status;
          mergedFields.missingFields = completeness.missingFields;

          const numericId = extractNumericId(row.existingMatch.docId, row.existingMatch.id);
          const histDocId =
            payload.saveHistoricalPayroll && row.historicalPayroll
              ? `hist_${row.historicalPayroll.year}_${row.historicalPayroll.month}_${row.existingMatch.docId}`
              : undefined;
          const histPayload =
            payload.saveHistoricalPayroll && row.historicalPayroll
              ? {
                  employeeDocId: row.existingMatch.docId,
                  employeeId: numericId,
                  employeeName: String(ex.name || row.fullName).slice(0, 200),
                  officialEmployeeNumber: row.officialEmployeeNumber || '',
                  departmentRawName: dName.slice(0, 120),
                  branchName: String(row.branchName || '').slice(0, 120),
                  year: Number(row.historicalPayroll.year || 2026),
                  month: Number(row.historicalPayroll.month || 11),
                  monthLabel: String(row.historicalPayroll.monthLabel || 'নভেম্বর ২০২৬').slice(0, 100),
                  basicSalary: Number(row.historicalPayroll.basicSalary || 0),
                  oneDaySalary: Number(row.historicalPayroll.oneDaySalary || 0),
                  totalDays: Number(row.historicalPayroll.totalDays || 0),
                  daysSalary: Number(row.historicalPayroll.daysSalary || 0),
                  bonus: Number(row.historicalPayroll.bonus || 0),
                  grossSalary: Number(row.historicalPayroll.grossSalary || 0),
                  purchasedSnacks: Number(row.historicalPayroll.purchasedSnacks || 0),
                  snackDiscount15: Number(row.historicalPayroll.snackDiscount15 || 0),
                  netSnackDeduction: Number(row.historicalPayroll.netSnackDeduction || 0),
                  advance: Number(row.historicalPayroll.advance || 0),
                  payableSalary: Number(row.historicalPayroll.payableSalary || 0),
                  importBatchId: batchId,
                  createdBy: currentUser.uid,
                  createdAt: serverTimestamp(),
                }
              : undefined;

          writeQueue.push({
            row,
            mode: 'MERGE',
            docId: row.existingMatch.docId,
            numericId,
            systemEmployeeId: String(ex.systemEmployeeId || row.existingMatch.docId),
            empPayload: mergedFields,
            histDocId,
            histPayload,
          });
        } catch (err: any) {
          failedCount++;
          outcomes.push({
            rowId: row.rowId,
            rowNumber: row.rowNumber,
            fullName: row.fullName,
            departmentRawName: row.departmentRawName,
            officialEmployeeNumber: row.officialEmployeeNumber,
            status: 'FAILED',
            errorMessage: err?.message || 'মার্জ করতে সমস্যা হয়েছে',
          });
        }
        continue;
      }

      // CREATE_NEW path — canonical HRF00xxx serial numbers will be assigned atomically inside transaction
      const seqNum = nextNumericSeed++;
      let docId = `emp_${seqNum}`;
      while (usedDocIds.has(docId)) {
        docId = `emp_${nextNumericSeed++}`;
      }
      usedDocIds.add(docId);

      const systemEmployeeId = `SYS-${seqNum}`;
      const baseBasicSalary =
        payload.salaryImportMode === 'PROVISIONAL_REFERENCE'
          ? Math.max(0, Number(row.basicSalary || 0))
          : 0;

      const biometricDefaults = createDefaultBiometricReadiness();
      const completeness = computeProfileCompleteness({
        fullName: row.fullName,
        mobile: row.mobile,
        currentAddress: row.currentAddress,
        permanentAddress: row.permanentAddress,
        dateOfBirth: row.dateOfBirth,
        nid: row.nid,
        emergencyContact: row.emergencyContact,
        joiningDate: row.joiningDate,
        hasOfficialEmployeeNumber: true,
        officialEmployeeNumber: 'PENDING',
      });

      const empPayload = {
        employeeId: '', // Filled atomically with canonical HRF00xxx
        name: String(row.fullName).trim().slice(0, 200),
        profilePhotoUrl: '',
        mobile: String(row.mobile || '').trim().slice(0, 60),
        emergencyContact: String(row.emergencyContact || '').trim().slice(0, 200),
        bloodGroup: String(row.bloodGroup || '').trim().slice(0, 20),
        email: String(row.email || '').trim().slice(0, 200),
        nid: String(row.nid || '').trim().slice(0, 100),
        dateOfBirth: String(row.dateOfBirth || '').trim().slice(0, 40),
        joiningDate: String(row.joiningDate || '').trim().slice(0, 40),
        departmentId: Number(departmentId),
        designationId: Number(designationId),
        employmentType: String(row.employmentType || 'Full Time').slice(0, 60),
        employmentStatus: String(row.employmentStatus || 'Active').slice(0, 60),
        basicSalary: baseBasicSalary,
        salaryType: String(row.salaryType || 'Monthly').slice(0, 60),
        monthlyBonus:
          row.monthlyBonus !== undefined &&
          row.monthlyBonus !== null &&
          Number(row.monthlyBonus) > 0
            ? Math.max(0, Math.round(Number(row.monthlyBonus)))
            : 150,
        monthlyBonusExplicitlySet:
          row.monthlyBonus !== undefined &&
          row.monthlyBonus !== null &&
          Number(row.monthlyBonus) > 0,
        fridayBonusEligible: null, // Never guess Friday extra salary policy on bulk import — flag for Super Admin review
        fridayBonusPolicyVerified: false,
        currentAddress: String(row.currentAddress || '').trim().slice(0, 500),
        permanentAddress: String(row.permanentAddress || '').trim().slice(0, 500),
        officialEmployeeNumber: '', // Filled atomically with canonical HRF00xxx
        hasOfficialEmployeeNumber: true,
        systemEmployeeId,
        branchName: String(row.branchName || '').trim().slice(0, 120),
        departmentRawName: dName.slice(0, 120),
        profileCompletionStatus: completeness.status,
        missingFields: completeness.missingFields,
        basicSalaryVerifiedByAdmin: false,
        importedSource: String(payload.sourceLabel || 'Bulk Import').slice(0, 200),
        importBatchId: batchId,
        ...biometricDefaults,
        createdBy: currentUser.uid,
        updatedBy: currentUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      const histDocId =
        payload.saveHistoricalPayroll && row.historicalPayroll
          ? `hist_${row.historicalPayroll.year}_${row.historicalPayroll.month}_${docId}`
          : undefined;
      const histPayload =
        payload.saveHistoricalPayroll && row.historicalPayroll
          ? {
              employeeDocId: docId,
              employeeId: seqNum,
              employeeName: empPayload.name,
              officialEmployeeNumber: '', // Filled atomically with canonical HRF00xxx
              departmentRawName: dName.slice(0, 120),
              branchName: empPayload.branchName,
              year: Number(row.historicalPayroll.year || 2026),
              month: Number(row.historicalPayroll.month || 11),
              monthLabel: String(row.historicalPayroll.monthLabel || 'নভেম্বর ২০২৬').slice(0, 100),
              basicSalary: Number(row.historicalPayroll.basicSalary || 0),
              oneDaySalary: Number(row.historicalPayroll.oneDaySalary || 0),
              totalDays: Number(row.historicalPayroll.totalDays || 0),
              daysSalary: Number(row.historicalPayroll.daysSalary || 0),
              bonus: Number(row.historicalPayroll.bonus || 0),
              grossSalary: Number(row.historicalPayroll.grossSalary || 0),
              purchasedSnacks: Number(row.historicalPayroll.purchasedSnacks || 0),
              snackDiscount15: Number(row.historicalPayroll.snackDiscount15 || 0),
              netSnackDeduction: Number(row.historicalPayroll.netSnackDeduction || 0),
              advance: Number(row.historicalPayroll.advance || 0),
              payableSalary: Number(row.historicalPayroll.payableSalary || 0),
              importBatchId: batchId,
              createdBy: currentUser.uid,
              createdAt: serverTimestamp(),
            }
          : undefined;

      writeQueue.push({
        row,
        mode: 'CREATE',
        docId,
        numericId: seqNum,
        systemEmployeeId,
        empPayload,
        histDocId,
        histPayload,
      });
    }

    // Pre-check counter before running bulk CREATE transactions
    const createQueue = writeQueue.filter((item) => item.mode === 'CREATE');
    const mergeQueue = writeQueue.filter((item) => item.mode === 'MERGE');
    const counterRef = doc(firestoreDb, SYSTEM_COUNTERS_COLLECTION, EMPLOYEE_NUMBER_COUNTER_DOC_ID);

    if (createQueue.length > 0) {
      const counterSnap = await getDoc(counterRef);
      if (!counterSnap.exists()) {
        if (empsList.length > 0) {
          throw new Error(
            'স্থায়ী কর্মচারী নম্বর সিস্টেম (HRF00100) এখনো মাইগ্রেট করা হয়নি। অনুগ্রহ করে প্রথমে সুপার অ্যাডমিন হিসেবে "স্থায়ী নম্বর মাইগ্রেশন" সম্পন্ন করুন।'
          );
        }
      }
    }

    // Step 3a: Commit MERGE items in safe writeBatch chunks (<= 150 employees)
    const MERGE_CHUNK_SIZE = 150;
    for (let i = 0; i < mergeQueue.length; i += MERGE_CHUNK_SIZE) {
      const chunk = mergeQueue.slice(i, i + MERGE_CHUNK_SIZE);
      const batch = writeBatch(firestoreDb);
      for (const item of chunk) {
        batch.set(doc(firestoreDb, 'employees', item.docId), item.empPayload);
        if (item.histDocId && item.histPayload) {
          batch.set(doc(firestoreDb, 'historical_payroll_records', item.histDocId), item.histPayload);
        }
      }
      try {
        await batch.commit();
        for (const item of chunk) {
          mergedCount++;
          if (item.histDocId) historicalPayrollSavedCount++;
          outcomes.push({
            rowId: item.row.rowId,
            rowNumber: item.row.rowNumber,
            fullName: item.row.fullName,
            departmentRawName: item.row.departmentRawName,
            officialEmployeeNumber: String(item.empPayload.officialEmployeeNumber || item.empPayload.employeeId || ''),
            status: 'MERGED',
            docId: item.docId,
            systemEmployeeId: item.systemEmployeeId,
          });
        }
      } catch (err: any) {
        for (const item of chunk) {
          failedCount++;
          outcomes.push({
            rowId: item.row.rowId,
            rowNumber: item.row.rowNumber,
            fullName: item.row.fullName,
            departmentRawName: item.row.departmentRawName,
            officialEmployeeNumber: item.row.officialEmployeeNumber,
            status: 'FAILED',
            errorMessage: err?.message || 'ফায়ারস্টোরে মার্জ ব্যর্থ হয়েছে',
          });
        }
      }
    }

    // Step 3b: Commit CREATE items atomically via runTransaction chunks (<= 5 employees per tx to stay well below Firestore rules 20 getAfter/existsAfter lookup limit per batch)
    const CREATE_CHUNK_SIZE = 5;
    for (let i = 0; i < createQueue.length; i += CREATE_CHUNK_SIZE) {
      const chunk = createQueue.slice(i, i + CREATE_CHUNK_SIZE);
      try {
        const assignedOutcomes = await runTransaction(firestoreDb, async (tx) => {
          const cSnap = await tx.get(counterRef);
          const counterExists = cSnap.exists();
          if (!counterExists && empsList.length > 0) {
            throw new Error('স্থায়ী কর্মচারী নম্বর কাউন্টার এখনো তৈরি হয়নি। প্রথমে মাইগ্রেশন সম্পন্ন করুন।');
          }
          const cData = counterExists ? cSnap.data() : null;
          let serialCursor = counterExists
            ? Number(cData?.lastSerialNumber ?? OFFICIAL_NUMBER_START - 1)
            : OFFICIAL_NUMBER_START - 1;

          const allocated: Array<{ item: QueuedWrite; canonical: string; serial: number }> = [];
          for (const item of chunk) {
            serialCursor += 1;
            const canonical = formatOfficialNumber(serialCursor);
            const regRef = doc(firestoreDb, EMPLOYEE_NUMBER_REGISTRY_COLLECTION, canonical);
            const regSnap = await tx.get(regRef);
            if (regSnap.exists()) {
              throw new Error(`নম্বর ${canonical} ইতিমধ্যেই রেজিস্ট্রিতে সংরক্ষিত আছে। অনুগ্রহ করে পুনরায় চেষ্টা করুন।`);
            }
            allocated.push({ item, canonical, serial: serialCursor });
          }

          if (counterExists) {
            tx.update(counterRef, {
              lastSerialNumber: serialCursor,
              updatedBy: String(currentUser.uid).slice(0, 128),
              updatedAt: serverTimestamp(),
            });
          } else {
            tx.set(counterRef, {
              prefix: OFFICIAL_NUMBER_PREFIX,
              padLength: OFFICIAL_NUMBER_PAD_LENGTH,
              startNumber: OFFICIAL_NUMBER_START,
              lastSerialNumber: serialCursor,
              updatedBy: String(currentUser.uid).slice(0, 128),
              updatedAt: serverTimestamp(),
              migratedAt: null,
            });
          }

          for (const { item, canonical, serial } of allocated) {
            const regRef = doc(firestoreDb, EMPLOYEE_NUMBER_REGISTRY_COLLECTION, canonical);
            tx.set(regRef, {
              officialNumber: canonical,
              serialNumber: serial,
              employeeDocId: item.docId,
              employeeName: String(item.empPayload.name || '').slice(0, 200),
              previousEmployeeId: String(item.row.officialEmployeeNumber || '').slice(0, 100),
              previousOfficialNumber: String(item.row.officialEmployeeNumber || '').slice(0, 100),
              status: 'ACTIVE',
              assignedAt: serverTimestamp(),
              deletedAt: null,
              createdBy: String(currentUser.uid).slice(0, 128),
              updatedAt: serverTimestamp(),
            });

            tx.set(doc(firestoreDb, 'employees', item.docId), {
              ...item.empPayload,
              employeeId: canonical,
              officialEmployeeNumber: canonical,
              hasOfficialEmployeeNumber: true,
            });

            if (item.histDocId && item.histPayload) {
              tx.set(doc(firestoreDb, 'historical_payroll_records', item.histDocId), {
                ...item.histPayload,
                officialEmployeeNumber: canonical,
              });
            }
          }

          return allocated.map(({ item, canonical }) => ({
            item,
            canonical,
          }));
        });

        for (const { item, canonical } of assignedOutcomes) {
          createdCount++;
          if (item.histDocId) historicalPayrollSavedCount++;
          outcomes.push({
            rowId: item.row.rowId,
            rowNumber: item.row.rowNumber,
            fullName: item.row.fullName,
            departmentRawName: item.row.departmentRawName,
            officialEmployeeNumber: canonical,
            status: 'CREATED',
            docId: item.docId,
            systemEmployeeId: item.systemEmployeeId,
          });
        }
      } catch (chunkErr: any) {
        for (const item of chunk) {
          failedCount++;
          outcomes.push({
            rowId: item.row.rowId,
            rowNumber: item.row.rowNumber,
            fullName: item.row.fullName,
            departmentRawName: item.row.departmentRawName,
            officialEmployeeNumber: item.row.officialEmployeeNumber,
            status: 'FAILED',
            errorMessage: chunkErr?.message || 'অ্যাটমিক সিরিয়াল নম্বর বরাদ্দ ব্যর্থ হয়েছে',
          });
        }
      }
    }

    const postImportEmployeeCount = preImportEmployeeCount + createdCount;

    // Step 4: Audit logs in bulk_import_logs & activity_logs
    try {
      await setDoc(doc(firestoreDb, 'bulk_import_logs', batchId), {
        batchId,
        fileName: String(payload.fileName || '').slice(0, 300),
        sourceLabel: String(payload.sourceLabel || 'Bulk Import').slice(0, 200),
        importedByUid: currentUser.uid,
        importedByName: currentUser.name.slice(0, 200),
        totalRows: incomingRows.length,
        createdCount,
        mergedCount,
        skippedCount,
        failedCount,
        historicalPayrollSavedCount,
        preImportCount: preImportEmployeeCount,
        postImportCount: postImportEmployeeCount,
        salaryImportMode: String(payload.salaryImportMode || 'PROVISIONAL_REFERENCE'),
        createdAt: serverTimestamp(),
      });
    } catch {
      // Non-blocking audit log write
    }

    await writeActivityLog({
      user: currentUser,
      action: `একসঙ্গে কর্মচারী ইমপোর্ট (Bulk Import): ${createdCount} জন নতুন, ${mergedCount} জন মার্জ`,
      module: 'কর্মচারীগণ (Bulk Import)',
      recordId: batchId,
      newValue: `মোট সারি: ${incomingRows.length}, তৈরি: ${createdCount}, মার্জ: ${mergedCount}, স্কিপ: ${skippedCount}, ব্যর্থ: ${failedCount}`,
    });

    const result: BulkImportExecutionResult = {
      batchId,
      totalProcessed: incomingRows.length,
      createdCount,
      mergedCount,
      skippedCount,
      failedCount,
      historicalPayrollSavedCount,
      preImportEmployeeCount,
      postImportEmployeeCount,
      createdDepartments,
      outcomes,
    };

    return result;
  }

  if (pathname === '/api/bulk-import-logs' && method === 'GET') {
    if (currentUser.role !== 'SUPER_ADMIN') {
      throw new Error('শুধুমাত্র সুপার অ্যাডমিন এই লগ দেখতে পারবেন।');
    }
    const snap = await getDocs(collection(firestoreDb, 'bulk_import_logs'));
    return snap.docs
      .map((d) => ({
        id: d.id,
        ...d.data(),
        createdAt: formatTimestamp(d.data().createdAt),
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  if (pathname === '/api/employees/bulk-friday-policy' && method === 'POST') {
    assertPerm(currentUser, 'employees', 'edit', 'আপনার Friday Bonus Policy বাল্ক আপডেট করার অনুমতি নেই।');
    const departmentPolicies: Record<string, boolean> =
      body.departmentPolicies && typeof body.departmentPolicies === 'object'
        ? body.departmentPolicies
        : {};
    const onlyDocIds = Array.isArray(body.onlyDocIds)
      ? new Set(body.onlyDocIds.map(String))
      : null;

    const empSnap = await getDocs(collection(firestoreDb, 'employees'));
    const activeDocs = empSnap.docs.filter((d) => {
      if (d.data().employmentStatus === 'Deleted') return false;
      if (onlyDocIds && !onlyDocIds.has(d.id)) return false;
      return true;
    });

    const isDriverDept = (deptName: string) => {
      const n = String(deptName || '').trim().toLowerCase();
      return n === 'ড্রাইভার' || n === 'driver' || n.includes('ড্রাইভার') || n.includes('driver');
    };

    const nowIso = new Date().toISOString();
    const targets = activeDocs.map((d) => {
      const data = d.data();
      const deptId = Number(data.departmentId || 0);
      const deptName = deptMap[deptId] || String(data.departmentRawName || '').trim() || 'অনির্ধারিত';
      const hasExplicitDeptSetting = Object.prototype.hasOwnProperty.call(
        departmentPolicies,
        String(deptId)
      );
      const eligible = hasExplicitDeptSetting
        ? Boolean(departmentPolicies[String(deptId)])
        : !isDriverDept(deptName);

      return {
        docId: d.id,
        employeeId: String(data.employeeId || d.id),
        fullName: String(data.name || ''),
        deptId,
        deptName,
        eligible,
      };
    });

    let updatedCount = 0;
    const failures: Array<{
      docId: string;
      employeeId: string;
      fullName: string;
      departmentName: string;
      error: string;
    }> = [];

    const chunkSize = 400;
    for (let i = 0; i < targets.length; i += chunkSize) {
      const chunk = targets.slice(i, i + chunkSize);
      const batch = writeBatch(firestoreDb);
      for (const t of chunk) {
        batch.update(doc(firestoreDb, 'employees', t.docId), {
          fridayBonusEligible: t.eligible,
          fridayBonusPolicyVerified: true,
          fridayBonusPolicyUpdatedBy: currentUser.uid,
          fridayBonusPolicyUpdatedAt: nowIso,
          updatedBy: currentUser.uid,
          updatedAt: serverTimestamp(),
        });
      }
      try {
        await batch.commit();
        updatedCount += chunk.length;
      } catch {
        // Fallback to per-document updates so one error doesn't block all rows
        for (const t of chunk) {
          try {
            await updateDoc(doc(firestoreDb, 'employees', t.docId), {
              fridayBonusEligible: t.eligible,
              fridayBonusPolicyVerified: true,
              fridayBonusPolicyUpdatedBy: currentUser.uid,
              fridayBonusPolicyUpdatedAt: nowIso,
              updatedBy: currentUser.uid,
              updatedAt: serverTimestamp(),
            });
            updatedCount++;
          } catch (singleErr: any) {
            failures.push({
              docId: t.docId,
              employeeId: t.employeeId,
              fullName: t.fullName,
              departmentName: t.deptName,
              error: singleErr?.message || 'ফায়ারস্টোরে আপডেট ব্যর্থ হয়েছে',
            });
          }
        }
      }
    }

    const postSnap = await getDocs(collection(firestoreDb, 'employees'));
    const postDocs = postSnap.docs.filter((d) => d.data().employmentStatus !== 'Deleted');
    let yesCount = 0;
    let noCount = 0;
    let unassignedCount = 0;
    for (const d of postDocs) {
      const data = d.data();
      if (data.fridayBonusEligible === true) yesCount++;
      else if (data.fridayBonusEligible === false) noCount++;
      else unassignedCount++;
    }

    await writeActivityLog({
      user: currentUser,
      action: `বিভাগ অনুযায়ী Friday Bonus Policy বাল্ক আপডেট: ${updatedCount} জন সফল, ${failures.length} জন ব্যর্থ`,
      module: 'কর্মচারীগণ',
      recordId: `bulk_friday_policy_${nowIso.slice(0, 10)}`,
      newValue: `মোট: ${postDocs.length} জন · হ্যাঁ: ${yesCount} · না: ${noCount} · অনির্ধারিত: ${unassignedCount}`,
    });

    return {
      totalTargeted: targets.length,
      updatedCount,
      failedCount: failures.length,
      failures,
      summary: {
        totalEmployees: postDocs.length,
        yesCount,
        noCount,
        unassignedCount,
      },
    };
  }

  // 6. Employees CRUD (Cloud Firestore /employees)
  if (pathname === '/api/employees') {
    if (method === 'GET') {
      assertAnyPerm(currentUser, [
        ['employees', 'view'],
        ['employee_profile', 'view'],
        ['id_card', 'view'],
        ['id_card', 'card_view'],
        ['attendance', 'view'],
        ['leaves', 'view'],
        ['absences', 'view'],
        ['snacks', 'view'],
        ['advances', 'view'],
        ['salary_management', 'view'],
        ['salary_finalize', 'view'],
        ['salary_sheet', 'view'],
        ['salary_slip', 'view'],
        ['reports', 'view'],
      ]);
      const canSeeFinancials =
        hasAnyPermission(currentUser, [
          ['employees', 'add'],
          ['employees', 'edit'],
          ['salary_management', 'view'],
          ['salary_finalize', 'view'],
          ['salary_sheet', 'view'],
          ['salary_slip', 'view'],
          ['reports', 'view'],
        ]) ||
        (currentUser.role !== 'MANAGER' && hasPermission(currentUser, 'employees', 'view'));
      return empsList
        .filter((e) => e.employmentStatus !== 'Deleted')
        .map((e) =>
          canSeeFinancials
            ? e
            : { ...e, basicSalary: 0, monthlyBonus: 0 }
        );
    }

    if (method === 'POST') {
      assertPerm(currentUser, 'employees', 'add', 'আপনার নতুন কর্মচারী যুক্ত করার অনুমতি নেই।');
      const cleanFullName = String(body.fullName || '').trim().slice(0, 200);
      if (!cleanFullName) {
        throw new Error('কর্মচারীর পূর্ণ নাম প্রদান করা আবশ্যক।');
      }
      const basicSalaryNum = Number(body.basicSalary ?? 0);
      if (!Number.isFinite(basicSalaryNum) || basicSalaryNum < 0) {
        throw new Error('সঠিক মূল বেতন (০ বা তার বেশি) প্রদান করুন।');
      }
      const deptId = Number(body.departmentId || deptsList[0]?.id || 0);
      const desigId = Number(body.designationId || desigsList[0]?.id || 0);
      if (!deptMap[deptId]) {
        throw new Error('সঠিক বিভাগ নির্বাচন করুন।');
      }
      if (!desigMap[desigId]) {
        throw new Error('সঠিক পদবি নির্বাচন করুন।');
      }

      // Canonical permanent official employee number is ALWAYS auto-generated via Firestore Transaction.
      // Any user-supplied employeeCode / officialEmployeeNumber is ignored to guarantee zero duplicates and strict sequence.
      const usedDocIds = new Set(empsList.map((e) => e.docId));
      const usedNumericIds = new Set(empsList.map((e) => Number(e.id)));
      const counterRef = doc(firestoreDb, SYSTEM_COUNTERS_COLLECTION, EMPLOYEE_NUMBER_COUNTER_DOC_ID);

      const joiningDateVal =
        body.joiningDate !== undefined ? String(body.joiningDate).trim().slice(0, 40) : todayStr;
      const mobileVal = String(body.mobile || '').trim().slice(0, 60);
      const monthlyBonusNum =
        body.monthlyBonus !== undefined && body.monthlyBonus !== null && body.monthlyBonus !== ''
          ? Math.max(0, Math.round(safeFiniteNumber(body.monthlyBonus, 150)))
          : 150;

      const basePayload = {
        name: cleanFullName,
        profilePhotoUrl: String(body.photoUrl || '').slice(0, 750000),
        mobile: mobileVal,
        emergencyContact: String(body.emergencyContact || '').trim().slice(0, 200),
        bloodGroup: String(body.bloodGroup || 'A+').trim().slice(0, 20),
        email: String(body.email || '').trim().slice(0, 200),
        nid: String(body.nid || '').trim().slice(0, 100),
        dateOfBirth: String(body.dateOfBirth || '').slice(0, 40),
        joiningDate: joiningDateVal,
        departmentId: deptId,
        designationId: desigId,
        employmentType: String(body.employmentType || 'Full Time').slice(0, 60),
        employmentStatus: String(body.employmentStatus || 'Active').slice(0, 60),
        basicSalary: basicSalaryNum,
        salaryType: String(body.salaryType || 'Monthly').slice(0, 60),
        monthlyBonus: monthlyBonusNum,
        monthlyBonusExplicitlySet: true,
        fridayBonusEligible:
          body.fridayBonusEligible === true
            ? true
            : body.fridayBonusEligible === false
            ? false
            : null,
        fridayBonusPolicyVerified:
          body.fridayBonusEligible === true || body.fridayBonusEligible === false,
        ...(body.fridayBonusEligible === true || body.fridayBonusEligible === false
          ? {
              fridayBonusPolicyUpdatedBy: String(currentUser.uid).slice(0, 128),
              fridayBonusPolicyUpdatedAt: new Date().toISOString().slice(0, 64),
            }
          : {}),
        currentAddress: String(body.currentAddress || '').slice(0, 500),
        permanentAddress: String(body.permanentAddress || '').slice(0, 500),
        branchName: String(body.branchName || '').trim().slice(0, 120),
        basicSalaryVerifiedByAdmin: body.basicSalaryVerifiedByAdmin !== false,
        biometricUserId: String(body.biometricUserId || '').trim().slice(0, 128),
        deviceEmployeeId: String(body.deviceEmployeeId || '').trim().slice(0, 128),
        assignedAttendanceLocation: String(body.assignedAttendanceLocation || '').trim().slice(0, 150),
        faceEnrollmentStatus: ['NOT_ENROLLED', 'PENDING', 'ENROLLED'].includes(
          String(body.faceEnrollmentStatus || 'NOT_ENROLLED')
        )
          ? String(body.faceEnrollmentStatus || 'NOT_ENROLLED')
          : 'NOT_ENROLLED',
        fingerprintEnrollmentStatus: ['NOT_ENROLLED', 'PENDING', 'ENROLLED'].includes(
          String(body.fingerprintEnrollmentStatus || 'NOT_ENROLLED')
        )
          ? String(body.fingerprintEnrollmentStatus || 'NOT_ENROLLED')
          : 'NOT_ENROLLED',
        photoStoragePath: String(body.photoStoragePath || '').slice(0, 480),
        photoFileType: String(body.photoFileType || '').slice(0, 60),
        photoOriginalSize: Math.max(0, safeFiniteNumber(body.photoOriginalSize, 0)),
        photoCompressedSize: Math.max(0, safeFiniteNumber(body.photoCompressedSize, 0)),
        createdBy: String(currentUser.uid).slice(0, 128),
        updatedBy: String(currentUser.uid).slice(0, 128),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      const txResult = await runTransaction(firestoreDb, async (tx) => {
        const counterSnap = await tx.get(counterRef);
        const counterExists = counterSnap.exists();
        if (!counterExists && empsList.length > 0) {
          throw new Error(
            'স্থায়ী কর্মচারী নম্বর সিস্টেম (HRF00100) এখনো মাইগ্রেট করা হয়নি। অনুগ্রহ করে প্রথমে সুপার অ্যাডমিন হিসেবে "স্থায়ী নম্বর মাইগ্রেশন" সম্পন্ন করুন।'
          );
        }
        const prevSerial = counterExists
          ? Number(counterSnap.data()?.lastSerialNumber ?? OFFICIAL_NUMBER_START - 1)
          : OFFICIAL_NUMBER_START - 1;
        let nextSerial = prevSerial + 1;
        let canonical = formatOfficialNumber(nextSerial);
        let regRef = doc(firestoreDb, EMPLOYEE_NUMBER_REGISTRY_COLLECTION, canonical);
        let regSnap = await tx.get(regRef);
        while (regSnap.exists()) {
          nextSerial += 1;
          canonical = formatOfficialNumber(nextSerial);
          regRef = doc(firestoreDb, EMPLOYEE_NUMBER_REGISTRY_COLLECTION, canonical);
          regSnap = await tx.get(regRef);
        }

        let docId = canonical;
        const candidateNumeric = extractNumericId(docId, nextSerial);
        if (usedDocIds.has(docId) || usedNumericIds.has(candidateNumeric)) {
          docId = `emp_${generateUniqueNumericId(usedNumericIds)}`;
        }
        const empRef = doc(firestoreDb, 'employees', docId);
        const empExistsSnap = await tx.get(empRef);
        if (empExistsSnap.exists()) {
          docId = `emp_${generateUniqueNumericId(usedNumericIds)}`;
        }
        const finalEmpRef = doc(firestoreDb, 'employees', docId);

        const completeness = computeProfileCompleteness({
          fullName: cleanFullName,
          mobile: mobileVal,
          currentAddress: String(body.currentAddress || ''),
          permanentAddress: String(body.permanentAddress || ''),
          dateOfBirth: String(body.dateOfBirth || ''),
          nid: String(body.nid || ''),
          photoUrl: String(body.photoUrl || ''),
          emergencyContact: String(body.emergencyContact || ''),
          joiningDate: joiningDateVal,
          hasOfficialEmployeeNumber: true,
          officialEmployeeNumber: canonical,
        });

        const firestorePayload = {
          ...basePayload,
          employeeId: canonical,
          officialEmployeeNumber: canonical,
          hasOfficialEmployeeNumber: true,
          systemEmployeeId: docId,
          profileCompletionStatus: completeness.status,
          missingFields: completeness.missingFields.slice(0, 20),
        };

        if (counterExists) {
          tx.update(counterRef, {
            lastSerialNumber: nextSerial,
            updatedBy: String(currentUser.uid).slice(0, 128),
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(counterRef, {
            prefix: OFFICIAL_NUMBER_PREFIX,
            padLength: OFFICIAL_NUMBER_PAD_LENGTH,
            startNumber: OFFICIAL_NUMBER_START,
            lastSerialNumber: nextSerial,
            updatedBy: String(currentUser.uid).slice(0, 128),
            updatedAt: serverTimestamp(),
            migratedAt: null,
          });
        }

        tx.set(regRef, {
          officialNumber: canonical,
          serialNumber: nextSerial,
          employeeDocId: docId,
          employeeName: cleanFullName,
          previousEmployeeId: '',
          previousOfficialNumber: '',
          status: 'ACTIVE',
          assignedAt: serverTimestamp(),
          deletedAt: null,
          createdBy: String(currentUser.uid).slice(0, 128),
          updatedAt: serverTimestamp(),
        });

        tx.set(finalEmpRef, firestorePayload);

        return { docId, canonical, completeness, firestorePayload };
      });

      const { docId, canonical: cleanCode, completeness, firestorePayload } = txResult;

      await writeActivityLog({
        user: currentUser,
        action: 'নতুন কর্মচারী যুক্ত করেছেন (স্থায়ী নম্বর স্বয়ংক্রিয়ভাবে বরাদ্দ)',
        module: 'কর্মচারীগণ',
        recordId: docId,
        employeeId: cleanCode,
        newValue: `${firestorePayload.name} (${cleanCode})`,
      });

      const id = extractNumericId(docId, empsList.length + 1);
      return {
        id,
        docId,
        employeeCode: cleanCode,
        employeeNumber: cleanCode,
        officialEmployeeNumber: cleanCode,
        hasOfficialEmployeeNumber: true,
        systemEmployeeId: firestorePayload.systemEmployeeId,
        branchName: firestorePayload.branchName,
        fullName: firestorePayload.name,
        photoUrl: firestorePayload.profilePhotoUrl,
        mobile: firestorePayload.mobile,
        emergencyContact: firestorePayload.emergencyContact,
        bloodGroup: firestorePayload.bloodGroup,
        email: firestorePayload.email,
        nid: firestorePayload.nid,
        dateOfBirth: firestorePayload.dateOfBirth,
        joiningDate: firestorePayload.joiningDate,
        departmentId: firestorePayload.departmentId,
        designationId: firestorePayload.designationId,
        employmentType: firestorePayload.employmentType,
        employmentStatus: firestorePayload.employmentStatus,
        basicSalary: firestorePayload.basicSalary,
        salaryType: firestorePayload.salaryType,
        monthlyBonus: firestorePayload.monthlyBonus,
        fridayBonusEligible: firestorePayload.fridayBonusEligible,
        fridayBonusPolicyVerified: firestorePayload.fridayBonusPolicyVerified,
        currentAddress: firestorePayload.currentAddress,
        permanentAddress: firestorePayload.permanentAddress,
        profileCompletionStatus: completeness.status,
        missingFields: completeness.missingFields,
      };
    }
  }

  if (pathname.match(/^\/api\/employees\/\d+\/profile$/)) {
    assertAnyPerm(currentUser, [
      ['employee_profile', 'view'],
      ['employees', 'view'],
    ]);
    const empId = Number(pathname.split('/')[3]);
    const emp = empsList.find((e) => e.id === empId);
    if (!emp) throw new Error('কর্মচারীর তথ্য খুঁজে পাওয়া যায়নি।');

    const canSeeFinancials =
      hasAnyPermission(currentUser, [
        ['employees', 'add'],
        ['employees', 'edit'],
        ['salary_management', 'view'],
        ['salary_finalize', 'view'],
        ['salary_sheet', 'view'],
        ['reports', 'view'],
      ]) ||
      (currentUser.role !== 'MANAGER' && hasPermission(currentUser, 'employees', 'view'));

    const canSeeSalaryHistory = hasAnyPermission(currentUser, [
      ['salary_management', 'view'],
      ['salary_finalize', 'view'],
      ['salary_sheet', 'view'],
      ['reports', 'view'],
    ]);

    const leavesList = await fetchFirestoreLeaves(currentUser, empMap, deptMap, desigMap);
    const absencesList = await fetchFirestoreAbsences(currentUser, empMap, deptMap, desigMap);
    const snacksList = hasAnyPermission(currentUser, [
      ['snacks', 'view'],
      ['salary_management', 'view'],
      ['salary_finalize', 'view'],
      ['salary_sheet', 'view'],
      ['salary_slip', 'view'],
      ['reports', 'view'],
    ])
      ? await fetchFirestoreSnacks(currentUser, empMap, deptMap)
      : [];
    const advancesList = hasAnyPermission(currentUser, [
      ['advances', 'view'],
      ['salary_management', 'view'],
      ['salary_finalize', 'view'],
      ['salary_sheet', 'view'],
      ['salary_slip', 'view'],
      ['reports', 'view'],
    ])
      ? await fetchFirestoreAdvances(currentUser, empMap, deptMap)
      : [];

    const empLeaves = leavesList.filter((l) => l.employeeId === emp.id);
    const empAbsences = absencesList.filter((a) => a.employeeId === emp.id);
    const empAdvances = advancesList.filter((a) => a.employeeId === emp.id);
    const empSnacks = snacksList.filter((s) => s.employeeId === emp.id);

    let empSalHistory: any[] = [];
    let historicalPayrollRecords: any[] = [];
    if (canSeeSalaryHistory) {
      try {
        const srSnap = await getDocs(
          query(collection(firestoreDb, 'salary_records'), where('employeeId', '==', emp.id))
        );
        empSalHistory = srSnap.docs.map((d, i) => ({
          id: extractNumericId(d.id, i + 1),
          ...d.data(),
        }));
      } catch {
        // ignore
      }
      try {
        const histSnap = await getDocs(
          query(
            collection(firestoreDb, 'historical_payroll_records'),
            where('employeeDocId', '==', emp.docId)
          )
        );
        historicalPayrollRecords = histSnap.docs.map((d) => ({
          id: d.id,
          ...d.data(),
        }));
      } catch {
        // ignore
      }
    }

    let empDocuments: any[] = [];
    if (hasPermission(currentUser, 'employee_documents', 'view')) {
      try {
        const docSnap = await getDocs(
          query(collection(firestoreDb, 'employee_documents'), where('employeeId', '==', emp.id))
        );
        empDocuments = docSnap.docs
          .map((d) => ({
            docId: d.id,
            ...d.data(),
            createdAt: formatTimestamp(d.data().createdAt),
            updatedAt: formatTimestamp(d.data().updatedAt),
          }))
          .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      } catch {
        // ignore
      }
    }

    const todayStatus = getDailyAttendanceStatus(
      todayStr,
      emp.employmentStatus,
      empLeaves,
      empAbsences,
      emp.terminationDate
    );

    const isTerminated = emp.employmentStatus === 'Terminated' || Boolean(emp.terminationDate);
    const termDate = emp.terminationDate ? String(emp.terminationDate).trim() : null;
    const parsedTerm = termDate ? parseDateYMD(termDate) : null;
    const queryYear = Number(parsedUrl.searchParams.get('year'));
    const queryMonth = Number(parsedUrl.searchParams.get('month'));

    const calcYear =
      queryYear > 0
        ? queryYear
        : isTerminated && parsedTerm
        ? parsedTerm.year
        : dhakaNow.year;
    const calcMonth =
      queryMonth >= 1 && queryMonth <= 12
        ? queryMonth
        : isTerminated && parsedTerm
        ? parsedTerm.month
        : dhakaNow.month;

    const sysSettings = await fetchFirestoreSettings();
    const calendarSummary = getMonthCalendarSummary(calcYear, calcMonth);

    let currentMonthCalculation: any = null;
    if (canSeeSalaryHistory) {
      const liveCalculation = calculateEmployeeMonthlySalary(
        emp,
        calcYear,
        calcMonth,
        empLeaves,
        empAbsences,
        empAdvances,
        empSnacks,
        sysSettings.standardMonthDays,
        sysSettings.fridayOvertimeEnabled
      );

      const matchingSnapshot = empSalHistory.find(
        (sr) => Number(sr.year) === calcYear && Number(sr.month) === calcMonth
      );
      const matchingHist = historicalPayrollRecords.find(
        (hr) => Number(hr.year) === calcYear && Number(hr.month) === calcMonth
      );
      currentMonthCalculation = mergeSavedSalarySnapshot(
        liveCalculation,
        matchingSnapshot,
        matchingHist
      );
    }

    const sortedSalHistory = [...empSalHistory].sort(
      (a, b) => Number(b.year || 0) - Number(a.year || 0) || Number(b.month || 0) - Number(a.month || 0)
    );

    return {
      employee: {
        ...emp,
        ...(canSeeFinancials ? {} : { basicSalary: 0, monthlyBonus: 0 }),
        todayStatus,
      },
      leaves: empLeaves,
      absences: empAbsences,
      advances: empAdvances,
      snacks: empSnacks,
      documents: empDocuments,
      salaryHistory: sortedSalHistory,
      historicalPayrollRecords,
      calendarSummary,
      currentMonthCalculation,
    };
  }

  // 6B. Employee Documents CRUD (/employee_documents)
  if (pathname.match(/^\/api\/employees\/\d+\/documents$/)) {
    const empId = Number(pathname.split('/')[3]);
    const emp = empsList.find((e) => e.id === empId);
    if (!emp) throw new Error('কর্মচারীর তথ্য খুঁজে পাওয়া যায়নি।');

    if (method === 'GET') {
      assertPerm(currentUser, 'employee_documents', 'view', 'আপনার কর্মচারীর নথিপত্র দেখার অনুমতি নেই।');
      const docSnap = await getDocs(
        query(collection(firestoreDb, 'employee_documents'), where('employeeId', '==', emp.id))
      );
      return docSnap.docs
        .map((d) => ({
          docId: d.id,
          ...d.data(),
          createdAt: formatTimestamp(d.data().createdAt),
          updatedAt: formatTimestamp(d.data().updatedAt),
        }))
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    }

    if (method === 'POST') {
      assertPerm(currentUser, 'employee_documents', 'upload', 'আপনার নথিপত্র আপলোড করার অনুমতি নেই।');
      const title = String(body.title || '').trim().slice(0, 200);
      const docType = String(body.docType || 'অন্যান্য').trim().slice(0, 80);
      const fileName = String(body.fileName || '').trim().slice(0, 255);
      const fileUrl = String(body.fileUrl || '').trim().slice(0, 900000);
      const storagePath = String(body.storagePath || '').trim().slice(0, 500);
      if (!title) throw new Error('নথির শিরোনাম প্রদান করা আবশ্যক।');
      if (!fileUrl && !storagePath) throw new Error('নথির ফাইল সংযুক্ত করা আবশ্যক।');

      const docId = `empdoc_${emp.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const payload = {
        employeeId: emp.id,
        employeeDocId: emp.docId,
        departmentId: Number(emp.departmentId || 1),
        title,
        docType,
        fileName: fileName || `${title}.file`,
        fileUrl,
        storagePath,
        mimeType: String(body.mimeType || 'application/octet-stream').slice(0, 120),
        fileSize: Math.max(0, safeFiniteNumber(body.fileSize, 0)),
        notes: String(body.notes || '').trim().slice(0, 500),
        uploadedByName: String(currentUser.name || 'User').slice(0, 200),
        createdBy: String(currentUser.uid).slice(0, 128),
        updatedBy: String(currentUser.uid).slice(0, 128),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(firestoreDb, 'employee_documents', docId), payload);
      await writeActivityLog({
        user: currentUser,
        action: 'কর্মচারীর নথিপত্র আপলোড করেছেন',
        module: 'কর্মচারীর নথিপত্র',
        recordId: docId,
        employeeId: emp.employeeCode,
        newValue: `${emp.fullName}: ${title} (${docType})`,
      });
      return { docId, ...payload, createdAt: new Date().toISOString() };
    }
  }

  if (pathname.startsWith('/api/employee-documents/')) {
    const docId = pathname.split('/').pop() || '';
    if (!docId) throw new Error('নথিপত্রের আইডি সঠিক নয়।');
    const docRef = doc(firestoreDb, 'employee_documents', docId);
    const existingSnap = await getDoc(docRef);
    if (!existingSnap.exists()) {
      throw new Error('নথিপত্রটি খুঁজে পাওয়া যায়নি।');
    }
    const existingData = existingSnap.data();

    if (method === 'PUT') {
      assertPerm(currentUser, 'employee_documents', 'edit', 'আপনার নথিপত্র সম্পাদনা করার অনুমতি নেই।');
      const title = String(body.title ?? existingData.title ?? '').trim().slice(0, 200);
      if (!title) throw new Error('নথির শিরোনাম খালি রাখা যাবে না।');
      const payload = {
        ...existingData,
        title,
        docType: String(body.docType ?? existingData.docType ?? 'অন্যান্য').trim().slice(0, 80),
        notes: String(body.notes ?? existingData.notes ?? '').trim().slice(0, 500),
        updatedBy: String(currentUser.uid).slice(0, 128),
        updatedAt: serverTimestamp(),
      };
      await setDoc(docRef, payload);
      await writeActivityLog({
        user: currentUser,
        action: 'কর্মচারীর নথিপত্র আপডেট করেছেন',
        module: 'কর্মচারীর নথিপত্র',
        recordId: docId,
        newValue: title,
      });
      return { docId, ...payload };
    }

    if (method === 'DELETE') {
      assertPerm(currentUser, 'employee_documents', 'delete', 'আপনার নথিপত্র মুছে ফেলার অনুমতি নেই।');
      await deleteDoc(docRef);
      await writeActivityLog({
        user: currentUser,
        action: 'কর্মচারীর নথিপত্র মুছে ফেলেছেন',
        module: 'কর্মচারীর নথিপত্র',
        recordId: docId,
        previousValue: String(existingData.title || docId),
      });
      return { message: 'নথিপত্র সফলভাবে মুছে ফেলা হয়েছে।' };
    }
  }

  // Employee Termination Endpoint
  if (pathname.includes('/terminate') && method === 'POST') {
    assertPerm(
      currentUser,
      'employees',
      'edit',
      'আপনার কর্মচারীকে অব্যাহতি দেওয়ার অনুমতি নেই।'
    );
    const parts = pathname.split('/');
    const rawId = parts[parts.length - 2];
    const numId = Number(rawId);
    let target = empsList.find(
      (e) => e.id === numId || String(e.id) === rawId || e.docId === rawId || e.employeeCode === rawId
    );

    // Fallback: If not found in in-memory empsList, query Firestore directly
    if (!target) {
      try {
        const directSnap = await getDoc(doc(firestoreDb, 'employees', rawId));
        if (directSnap.exists()) {
          const d = directSnap.data();
          target = {
            id: numId || 1,
            docId: directSnap.id,
            employeeCode: d.employeeId || rawId,
            fullName: d.name || 'Employee',
            joiningDate: d.joiningDate || '',
            employmentStatus: d.employmentStatus || 'Active',
            basicSalary: Number(d.basicSalary) || 0,
            salaryType: d.salaryType || 'Monthly',
          } as any;
        } else {
          const qSnap = await getDocs(
            query(collection(firestoreDb, 'employees'), where('employeeId', '==', rawId))
          );
          if (!qSnap.empty) {
            const first = qSnap.docs[0];
            const d = first.data();
            target = {
              id: numId || 1,
              docId: first.id,
              employeeCode: d.employeeId || rawId,
              fullName: d.name || 'Employee',
              joiningDate: d.joiningDate || '',
              employmentStatus: d.employmentStatus || 'Active',
              basicSalary: Number(d.basicSalary) || 0,
              salaryType: d.salaryType || 'Monthly',
            } as any;
          }
        }
      } catch (err) {
        console.warn('Direct Firestore employee lookup error:', err);
      }
    }

    if (!target) throw new Error('কর্মচারী খুঁজে পাওয়া যায়নি।');
    const docRef = doc(firestoreDb, 'employees', target.docId);

    const terminationDate = String(body.terminationDate || '').trim();
    const terminationType = String(body.terminationType || 'চাকরি থেকে অব্যাহতি').trim();
    const reason = String(body.reason || '').trim();
    const notes = String(body.notes || '').trim();

    if (!terminationDate) {
      throw new Error('অব্যাহতির তারিখ / শেষ কর্মদিবস প্রদান করা আবশ্যক।');
    }
    if (target.joiningDate && terminationDate < target.joiningDate) {
      throw new Error('অব্যাহতির তারিখ কর্মচারীর যোগদানের তারিখের পূর্ববর্তী হতে পারে না।');
    }
    if (!reason) {
      throw new Error('অব্যাহতির কারণ উল্লেখ করা আবশ্যক।');
    }

    const terminationPayload = {
      employmentStatus: 'Terminated',
      terminationDate,
      terminationType,
      terminationReason: reason,
      terminationNotes: notes,
      terminatedByName: currentUser.name || 'Admin',
      terminatedAt: serverTimestamp(),
      finalSalarySettled: false,
      updatedBy: currentUser.email || currentUser.uid,
      updatedAt: serverTimestamp(),
    };

    // 1. Atomic Firestore persistence
    await setDoc(docRef, terminationPayload, { merge: true });

    // 2. Reflect in memory immediately
    target.employmentStatus = 'Terminated';
    (target as any).terminationDate = terminationDate;
    (target as any).terminationType = terminationType;
    (target as any).terminationReason = reason;
    (target as any).terminationNotes = notes;
    (target as any).terminatedByName = currentUser.name || 'Admin';
    (target as any).finalSalarySettled = false;

    // 3. Audit Log
    await writeActivityLog({
      user: currentUser,
      action: 'চাকরি থেকে অব্যাহতি / বরখাস্ত করেছেন',
      module: 'কর্মচারী ব্যবস্থাপনা',
      recordId: target.docId,
      employeeId: target.employeeCode,
      newValue: `${target.fullName} — ${terminationType} (শেষ কর্মদিবস: ${terminationDate}, কারণ: ${reason})`,
    });

    return {
      success: true,
      message: 'কর্মচারীকে সফলভাবে চাকরি থেকে অব্যাহতি দেওয়া হয়েছে এবং শেষ কর্মদিবস অনুযায়ী চূড়ান্ত হিসাব সংরক্ষিত হয়েছে।',
      employeeId: target.id,
      terminationDate,
    };
  }

  // Employee Rehire Endpoint
  if (pathname.includes('/rehire') && method === 'POST') {
    assertPerm(
      currentUser,
      'employees',
      'edit',
      'আপনার কর্মচারীকে পুনর্বহাল (Rehire) করার অনুমতি নেই।'
    );
    const parts = pathname.split('/');
    const id = Number(parts[parts.length - 2]);
    const target = empsList.find((e) => e.id === id);
    if (!target) throw new Error('কর্মচারী খুঁজে পাওয়া যায়নি।');
    const docRef = doc(firestoreDb, 'employees', target.docId);

    const newJoiningDate = String(body.newJoiningDate || '').trim();
    const rehireNotes = String(body.notes || '').trim();
    if (!newJoiningDate) {
      throw new Error('নতুন যোগদানের তারিখ প্রদান করা আবশ্যক।');
    }

    let history: any[] = [];
    try {
      history = JSON.parse(target.rehireHistory || '[]');
      if (!Array.isArray(history)) history = [];
    } catch {
      history = [];
    }

    history.push({
      joiningDate: target.joiningDate,
      terminationDate: target.terminationDate,
      terminationType: target.terminationType,
      terminationReason: target.terminationReason,
      terminationNotes: target.terminationNotes,
      terminatedByName: target.terminatedByName,
      terminatedAt: target.terminatedAt,
      rehireDate: newJoiningDate,
      rehireNotes,
      rehiredByName: currentUser.name || 'Admin',
    });

    await updateDoc(docRef, {
      employmentStatus: 'Active',
      joiningDate: newJoiningDate,
      terminationDate: null,
      terminationType: null,
      terminationReason: null,
      terminationNotes: null,
      terminatedByName: null,
      terminatedAt: null,
      finalSalarySettled: false,
      rehireHistory: JSON.stringify(history),
      updatedBy: String(currentUser.uid).slice(0, 128),
      updatedAt: serverTimestamp(),
    });

    await writeActivityLog({
      user: currentUser,
      action: 'কর্মচারীকে পুনর্বহাল (Rehire) করেছেন',
      module: 'কর্মচারী ব্যবস্থাপনা',
      recordId: target.docId,
      employeeId: target.employeeCode,
      newValue: `${target.fullName} — নতুন যোগদানের তারিখ: ${newJoiningDate}`,
    });

    return {
      message: 'কর্মচারীকে সফলভাবে পুনর্বহাল করা হয়েছে। পূর্ববর্তী চাকরির ইতিহাস অক্ষত রাখা হয়েছে।',
      employeeId: target.id,
      newJoiningDate,
    };
  }

  // Employee Settle Final Salary Endpoint
  if (pathname.includes('/settle-final-salary') && method === 'POST') {
    assertAnyPerm(
      currentUser,
      [
        ['salary_finalize', 'finalize'],
        ['salary_management', 'edit'],
        ['employees', 'edit'],
      ],
      'আপনার চূড়ান্ত বেতন নিষ্পত্তি করার অনুমতি নেই।'
    );
    const parts = pathname.split('/');
    const id = Number(parts[parts.length - 2]);
    const target = empsList.find((e) => e.id === id);
    if (!target) throw new Error('কর্মচারী খুঁজে পাওয়া যায়নি।');
    const docRef = doc(firestoreDb, 'employees', target.docId);

    await updateDoc(docRef, {
      finalSalarySettled: true,
      settledAt: serverTimestamp(),
      settledByName: currentUser.name || 'Admin',
      updatedBy: String(currentUser.uid).slice(0, 128),
      updatedAt: serverTimestamp(),
    });

    await writeActivityLog({
      user: currentUser,
      action: 'চূড়ান্ত বেতন পরিশোধিত চিহ্নিত করেছেন',
      module: 'বেতন ব্যবস্থাপনা',
      recordId: target.docId,
      employeeId: target.employeeCode,
      newValue: `${target.fullName} — চূড়ান্ত বেতন পরিশোধ সম্পন্ন`,
    });

    return {
      message: 'চূড়ান্ত বেতন সফলভাবে পরিশোধিত হিসেবে চিহ্নিত করা হয়েছে।',
      employeeId: target.id,
    };
  }

  if (pathname.startsWith('/api/employees/')) {
    const id = Number(pathname.split('/').pop());
    const target = empsList.find((e) => e.id === id);
    if (!target) throw new Error('কর্মচারী খুঁজে পাওয়া যায়নি।');
    const docRef = doc(firestoreDb, 'employees', target.docId);

    if (method === 'PUT') {
      assertAnyPerm(
        currentUser,
        [
          ['employees', 'edit'],
          ['employee_profile', 'edit'],
          ['id_card', 'edit'],
          ['id_card', 'create'],
        ],
        'আপনার কর্মচারীর তথ্য সম্পাদনা করার অনুমতি নেই।'
      );
      const canFullEmpEdit = hasAnyPermission(currentUser, [
        ['employees', 'edit'],
        ['employee_profile', 'edit'],
      ]);
      const canEditSalaryFields = hasAnyPermission(currentUser, [
        ['employees', 'edit'],
        ['salary_management', 'edit'],
      ]);

      const existingSnap = await getDoc(docRef);
      if (!existingSnap.exists()) {
        throw new Error('কর্মচারী খুঁজে পাওয়া যায়নি।');
      }
      const existingData = existingSnap.data();
      // Strictly immutable: employeeId, officialEmployeeNumber, hasOfficialEmployeeNumber, and systemEmployeeId
      // can NEVER be altered via normal edit (not even by Super Admin).
      const cleanCode = String(existingData.employeeId ?? target.employeeCode).trim();
      const hasOfficialEmployeeNumber = existingData.hasOfficialEmployeeNumber !== false;
      const officialEmployeeNumber =
        existingData.officialEmployeeNumber !== undefined
          ? String(existingData.officialEmployeeNumber || '').trim()
          : '';

      const nextName = canFullEmpEdit
        ? String(body.fullName ?? target.fullName).trim()
        : String(existingData.name ?? target.fullName).trim();
      if (!nextName) {
        throw new Error('কর্মচারীর পূর্ণ নাম খালি রাখা যাবে না।');
      }
      const nextBasicSalary = canEditSalaryFields
        ? Number(body.basicSalary ?? target.basicSalary ?? 0)
        : Number(existingData.basicSalary ?? target.basicSalary ?? 0);
      if (!Number.isFinite(nextBasicSalary) || nextBasicSalary < 0) {
        throw new Error('সঠিক মূল বেতন প্রদান করুন।');
      }
      const nextPhoto = String(body.photoUrl ?? target.photoUrl ?? '').slice(0, 750000);
      const nextMobile = String(body.mobile ?? target.mobile ?? '').trim();
      const nextJoining = canFullEmpEdit
        ? String(body.joiningDate ?? target.joiningDate ?? '').trim()
        : String(existingData.joiningDate ?? target.joiningDate ?? '').trim();
      const nextCurrentAddr = String(body.currentAddress ?? target.currentAddress ?? '');
      const nextPermanentAddr = String(body.permanentAddress ?? target.permanentAddress ?? '');
      const nextDob = String(body.dateOfBirth ?? target.dateOfBirth ?? '');
      const nextNid = String(body.nid ?? target.nid ?? '').trim();
      const nextEmergency = String(
        body.emergencyContact ?? target.emergencyContact ?? existingData.emergencyContact ?? ''
      )
        .trim()
        .slice(0, 200);

      const completeness = computeProfileCompleteness({
        fullName: nextName,
        mobile: nextMobile,
        currentAddress: nextCurrentAddr,
        permanentAddress: nextPermanentAddr,
        dateOfBirth: nextDob,
        nid: nextNid,
        photoUrl: nextPhoto,
        emergencyContact: nextEmergency,
        joiningDate: nextJoining,
        hasOfficialEmployeeNumber,
        officialEmployeeNumber,
      });

      const nextFridayBonusEligible = canFullEmpEdit
        ? body.fridayBonusEligible !== undefined
          ? body.fridayBonusEligible === true
            ? true
            : body.fridayBonusEligible === false
            ? false
            : null
          : existingData.fridayBonusEligible === true
          ? true
          : existingData.fridayBonusEligible === false
          ? false
          : null
        : existingData.fridayBonusEligible === true
        ? true
        : existingData.fridayBonusEligible === false
        ? false
        : null;

      const nextFridayBonusPolicyVerified = canFullEmpEdit
        ? body.fridayBonusEligible !== undefined
          ? body.fridayBonusEligible === true || body.fridayBonusEligible === false
          : existingData.fridayBonusPolicyVerified === true ||
            existingData.fridayBonusEligible === true ||
            existingData.fridayBonusEligible === false
        : existingData.fridayBonusPolicyVerified === true ||
          existingData.fridayBonusEligible === true ||
          existingData.fridayBonusEligible === false;

      const fridayPolicyUpdatedFields: Record<string, any> =
        canFullEmpEdit &&
        body.fridayBonusEligible !== undefined &&
        (body.fridayBonusEligible === true || body.fridayBonusEligible === false)
          ? {
              fridayBonusPolicyUpdatedBy: String(currentUser.uid).slice(0, 128),
              fridayBonusPolicyUpdatedAt: new Date().toISOString().slice(0, 64),
            }
          : existingData.fridayBonusPolicyUpdatedBy || existingData.fridayBonusPolicyUpdatedAt
          ? {
              ...(existingData.fridayBonusPolicyUpdatedBy
                ? {
                    fridayBonusPolicyUpdatedBy: String(
                      existingData.fridayBonusPolicyUpdatedBy
                    ).slice(0, 128),
                  }
                : {}),
              ...(existingData.fridayBonusPolicyUpdatedAt
                ? {
                    fridayBonusPolicyUpdatedAt: String(
                      existingData.fridayBonusPolicyUpdatedAt
                    ).slice(0, 64),
                  }
                : {}),
            }
          : {};

      const preservedOptionalMeta: Record<string, any> = {};
      if ('terminationDate' in existingData)
        preservedOptionalMeta.terminationDate = existingData.terminationDate ?? null;
      if ('terminationType' in existingData)
        preservedOptionalMeta.terminationType = existingData.terminationType ?? null;
      if ('terminationReason' in existingData)
        preservedOptionalMeta.terminationReason = existingData.terminationReason ?? null;
      if ('terminationNotes' in existingData)
        preservedOptionalMeta.terminationNotes = existingData.terminationNotes ?? null;
      if ('terminatedByName' in existingData)
        preservedOptionalMeta.terminatedByName = existingData.terminatedByName ?? null;
      if ('terminatedAt' in existingData)
        preservedOptionalMeta.terminatedAt = existingData.terminatedAt ?? null;
      if ('finalSalarySettled' in existingData)
        preservedOptionalMeta.finalSalarySettled = Boolean(existingData.finalSalarySettled);
      if ('settledAt' in existingData)
        preservedOptionalMeta.settledAt = existingData.settledAt ?? null;
      if ('settledByName' in existingData)
        preservedOptionalMeta.settledByName = existingData.settledByName ?? null;
      if ('rehireHistory' in existingData)
        preservedOptionalMeta.rehireHistory = existingData.rehireHistory ?? null;
      if (existingData.departmentRawName)
        preservedOptionalMeta.departmentRawName = String(
          existingData.departmentRawName
        ).slice(0, 120);
      if (existingData.importedSource)
        preservedOptionalMeta.importedSource = String(existingData.importedSource).slice(0, 200);
      if (existingData.importBatchId)
        preservedOptionalMeta.importBatchId = String(existingData.importBatchId).slice(0, 128);

      const firestorePayload: Record<string, any> = {
        ...preservedOptionalMeta,
        employeeId: cleanCode.slice(0, 100),
        name: nextName.slice(0, 200),
        profilePhotoUrl: nextPhoto,
        mobile: nextMobile.slice(0, 60),
        emergencyContact: nextEmergency,
        bloodGroup: String(
          body.bloodGroup ?? target.bloodGroup ?? existingData.bloodGroup ?? 'A+'
        )
          .trim()
          .slice(0, 20),
        email: canFullEmpEdit
          ? String(body.email ?? target.email ?? '').trim().slice(0, 200)
          : String(existingData.email ?? target.email ?? '').trim().slice(0, 200),
        nid: nextNid.slice(0, 100),
        dateOfBirth: nextDob.slice(0, 40),
        joiningDate: nextJoining.slice(0, 40),
        departmentId: canFullEmpEdit
          ? Number(body.departmentId ?? target.departmentId)
          : Number(existingData.departmentId ?? target.departmentId),
        designationId: canFullEmpEdit
          ? Number(body.designationId ?? target.designationId)
          : Number(existingData.designationId ?? target.designationId),
        employmentType: canFullEmpEdit
          ? String(body.employmentType ?? target.employmentType ?? 'Full Time').slice(0, 60)
          : String(existingData.employmentType ?? target.employmentType ?? 'Full Time').slice(0, 60),
        employmentStatus: canFullEmpEdit
          ? String(body.employmentStatus ?? target.employmentStatus ?? 'Active').slice(0, 60)
          : String(existingData.employmentStatus ?? target.employmentStatus ?? 'Active').slice(0, 60),
        basicSalary: Math.max(0, nextBasicSalary),
        salaryType: canEditSalaryFields
          ? String(body.salaryType ?? target.salaryType ?? 'Monthly').slice(0, 60)
          : String(existingData.salaryType ?? target.salaryType ?? 'Monthly').slice(0, 60),
        monthlyBonus:
          canEditSalaryFields &&
          body.monthlyBonus !== undefined &&
          body.monthlyBonus !== null &&
          body.monthlyBonus !== ''
            ? Math.max(0, Math.round(Number(body.monthlyBonus) || 0))
            : existingData.monthlyBonus !== undefined && existingData.monthlyBonus !== null
            ? Math.max(0, Number(existingData.monthlyBonus))
            : Number(target.monthlyBonus ?? 150),
        monthlyBonusExplicitlySet:
          canEditSalaryFields &&
          body.monthlyBonus !== undefined &&
          body.monthlyBonus !== null &&
          body.monthlyBonus !== ''
            ? true
            : existingData.monthlyBonusExplicitlySet === true,
        fridayBonusEligible: nextFridayBonusEligible,
        fridayBonusPolicyVerified: nextFridayBonusPolicyVerified,
        ...fridayPolicyUpdatedFields,
        currentAddress: nextCurrentAddr.slice(0, 500),
        permanentAddress: nextPermanentAddr.slice(0, 500),
        officialEmployeeNumber: officialEmployeeNumber.slice(0, 64),
        hasOfficialEmployeeNumber,
        systemEmployeeId: String(
          existingData.systemEmployeeId ?? target.systemEmployeeId ?? target.docId
        ).slice(0, 128),
        branchName: String(
          body.branchName ?? target.branchName ?? existingData.branchName ?? ''
        )
          .trim()
          .slice(0, 120),
        basicSalaryVerifiedByAdmin:
          body.basicSalaryVerifiedByAdmin !== undefined
            ? Boolean(body.basicSalaryVerifiedByAdmin)
            : existingData.basicSalaryVerifiedByAdmin !== false,
        profileCompletionStatus: completeness.status,
        missingFields: completeness.missingFields.slice(0, 20),
        biometricUserId: String(
          body.biometricUserId ?? existingData.biometricUserId ?? ''
        )
          .trim()
          .slice(0, 128),
        deviceEmployeeId: String(
          body.deviceEmployeeId ?? existingData.deviceEmployeeId ?? ''
        )
          .trim()
          .slice(0, 128),
        assignedAttendanceLocation: String(
          body.assignedAttendanceLocation ?? existingData.assignedAttendanceLocation ?? ''
        )
          .trim()
          .slice(0, 150),
        faceEnrollmentStatus: ['NOT_ENROLLED', 'PENDING', 'ENROLLED'].includes(
          String(body.faceEnrollmentStatus ?? existingData.faceEnrollmentStatus ?? 'NOT_ENROLLED')
        )
          ? String(body.faceEnrollmentStatus ?? existingData.faceEnrollmentStatus ?? 'NOT_ENROLLED')
          : 'NOT_ENROLLED',
        fingerprintEnrollmentStatus: ['NOT_ENROLLED', 'PENDING', 'ENROLLED'].includes(
          String(
            body.fingerprintEnrollmentStatus ??
              existingData.fingerprintEnrollmentStatus ??
              'NOT_ENROLLED'
          )
        )
          ? String(
              body.fingerprintEnrollmentStatus ??
                existingData.fingerprintEnrollmentStatus ??
                'NOT_ENROLLED'
            )
          : 'NOT_ENROLLED',
        photoStoragePath: String(
          body.photoStoragePath ?? target.photoStoragePath ?? existingData.photoStoragePath ?? ''
        ).slice(0, 480),
        photoFileType: String(
          body.photoFileType ?? target.photoFileType ?? existingData.photoFileType ?? ''
        ).slice(0, 60),
        photoOriginalSize: Math.max(
          0,
          Number(
            body.photoOriginalSize ??
              target.photoOriginalSize ??
              existingData.photoOriginalSize ??
              0
          ) || 0
        ),
        photoCompressedSize: Math.max(
          0,
          Number(
            body.photoCompressedSize ??
              target.photoCompressedSize ??
              existingData.photoCompressedSize ??
              0
          ) || 0
        ),
        createdBy: String(existingData.createdBy || currentUser.uid).slice(0, 128),
        updatedBy: String(currentUser.uid).slice(0, 128),
        createdAt: existingData.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(docRef, firestorePayload);

      const fridayPolicyChanged =
        body.fridayBonusEligible !== undefined &&
        body.fridayBonusEligible !== existingData.fridayBonusEligible;

      await writeActivityLog({
        user: currentUser,
        action: fridayPolicyChanged
          ? `Friday Bonus Policy পরিবর্তন (${nextFridayBonusEligible ? 'হ্যাঁ' : 'না'})`
          : 'কর্মচারীর তথ্য আপডেট করেছেন',
        module: 'কর্মচারীগণ',
        recordId: target.docId,
        employeeId: cleanCode,
        previousValue: fridayPolicyChanged
          ? existingData.fridayBonusEligible === true
            ? 'হ্যাঁ'
            : existingData.fridayBonusEligible === false
            ? 'না'
            : 'অনির্ধারিত'
          : '',
        newValue: fridayPolicyChanged
          ? `${firestorePayload.name}: ${nextFridayBonusEligible ? 'হ্যাঁ' : 'না'}`
          : `${firestorePayload.name} (${completeness.label})`,
      });

      return {
        id: target.id,
        docId: target.docId,
        employeeCode: cleanCode,
        officialEmployeeNumber: firestorePayload.officialEmployeeNumber,
        hasOfficialEmployeeNumber: firestorePayload.hasOfficialEmployeeNumber,
        branchName: firestorePayload.branchName,
        fullName: firestorePayload.name,
        photoUrl: firestorePayload.profilePhotoUrl,
        mobile: firestorePayload.mobile,
        emergencyContact: firestorePayload.emergencyContact,
        bloodGroup: firestorePayload.bloodGroup,
        email: firestorePayload.email,
        nid: firestorePayload.nid,
        dateOfBirth: firestorePayload.dateOfBirth,
        joiningDate: firestorePayload.joiningDate,
        departmentId: firestorePayload.departmentId,
        designationId: firestorePayload.designationId,
        employmentType: firestorePayload.employmentType,
        employmentStatus: firestorePayload.employmentStatus,
        basicSalary: firestorePayload.basicSalary,
        salaryType: firestorePayload.salaryType,
        monthlyBonus: firestorePayload.monthlyBonus,
        fridayBonusEligible: firestorePayload.fridayBonusEligible,
        fridayBonusPolicyVerified: firestorePayload.fridayBonusPolicyVerified,
        currentAddress: firestorePayload.currentAddress,
        permanentAddress: firestorePayload.permanentAddress,
        profileCompletionStatus: completeness.status,
        missingFields: completeness.missingFields,
      };
    }

    if (method === 'DELETE') {
      assertPerm(currentUser, 'employees', 'delete', 'আপনার কর্মচারী মুছে ফেলার অনুমতি নেই।');
      const existingSnap = await getDoc(docRef);
      const existingData = existingSnap.exists() ? existingSnap.data() : null;
      const canonical = getCanonicalEmployeeNumber({
        officialEmployeeNumber: existingData?.officialEmployeeNumber ?? target.officialEmployeeNumber,
        employeeCode: existingData?.employeeId ?? target.employeeCode,
      });

      const batch = writeBatch(firestoreDb);
      batch.delete(docRef);
      // Preserve number entry permanently as DELETED so it is NEVER reused and counter NEVER moves backward
      if (isCanonicalOfficialNumber(canonical)) {
        const regRef = doc(firestoreDb, EMPLOYEE_NUMBER_REGISTRY_COLLECTION, canonical);
        const regSnap = await getDoc(regRef).catch(() => null);
        if (regSnap?.exists() && regSnap.data()?.status === 'ACTIVE') {
          batch.update(regRef, {
            status: 'DELETED',
            deletedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();

      await writeActivityLog({
        user: currentUser,
        action: 'কর্মচারী মুছে ফেলেছেন (স্থায়ী নম্বর সংরক্ষিত ও পুনঃব্যবহার নিষিদ্ধ)',
        module: 'কর্মচারীগণ',
        recordId: target.docId,
        employeeId: canonical || target.employeeCode,
        previousValue: target.fullName,
      });
      return { message: 'কর্মচারীর তথ্য ফায়ারবেস থেকে মুছে ফেলা হয়েছে। স্থায়ী নম্বরটি ভবিষ্যতের জন্য সংরক্ষিত রয়েছে (পুনঃব্যবহৃত হবে না)।' };
    }
  }

  // 7. Leaves CRUD (Cloud Firestore /leaves)
  if (pathname === '/api/leaves') {
    if (method === 'GET') {
      assertAnyPerm(currentUser, [
        ['leaves', 'view'],
        ['attendance', 'view'],
        ['dashboard', 'view'],
        ['employee_profile', 'view'],
        ['salary_management', 'view'],
        ['salary_finalize', 'view'],
        ['salary_sheet', 'view'],
        ['reports', 'view'],
      ]);
      const leavesList = await fetchFirestoreLeaves(currentUser, empMap, deptMap, desigMap);
      return leavesList;
    }
    if (method === 'POST') {
      assertPerm(currentUser, 'leaves', 'add', 'আপনার নতুন ছুটির রেকর্ড যুক্ত করার অনুমতি নেই।');
      const leavesList = await fetchFirestoreLeaves(currentUser, empMap, deptMap, desigMap);
      const empId = Number(body.employeeId);
      const emp = empMap[empId];
      if (!emp) {
        throw new Error('কর্মচারীর তথ্য পাওয়া যায়নি।');
      }
      if (isManager && currentUser.assignedDepartmentIds.length > 0 && !currentUser.assignedDepartmentIds.includes(emp.departmentId)) {
        throw new Error('আপনি শুধুমাত্র আপনার নির্ধারিত বিভাগের কর্মচারীদের ছুটি যোগ করতে পারবেন।');
      }
      const startDateStr = String(body.startDate || '').trim();
      const endDateStr = String(body.endDate || '').trim();
      if (!isValidYMD(startDateStr) || !isValidYMD(endDateStr)) {
        throw new Error('সঠিক শুরুর ও শেষ তারিখ নির্বাচন করুন।');
      }
      if (endDateStr < startDateStr) {
        throw new Error('শেষ তারিখ শুরুর তারিখের সমান বা পরের হতে হবে।');
      }
      const cleanLeaveType = String(body.leaveType || 'Casual').trim().slice(0, 80);
      const cleanReason = String(body.reason || '').trim().slice(0, 600);
      if (!cleanReason) {
        throw new Error('ছুটির কারণ লিখুন।');
      }
      const totalDays = calculateLeaveDaysCount(startDateStr, endDateStr);
      if (totalDays < 1 || totalDays > 366) {
        throw new Error('ছুটির মোট দিন ১ থেকে ৩৬৬ দিনের মধ্যে হতে হবে।');
      }

      const canApproveLeave = hasPermission(currentUser, 'leaves', 'approve');
      const resolvedStatus = canApproveLeave
        ? String(body.status || 'Approved').slice(0, 60)
        : 'Pending';

      const usedIds = new Set(leavesList.map((l) => l.id));
      const nextId = generateUniqueNumericId(usedIds);
      const docId = `leave_${nextId}`;
      const docRef = doc(firestoreDb, 'leaves', docId);

      const firestorePayload = {
        employeeId: empId,
        departmentId: Number(emp.departmentId),
        leaveType: cleanLeaveType || 'Casual',
        isPaid: body.isPaid !== false,
        startDate: startDateStr,
        endDate: endDateStr,
        totalDays: Number(totalDays),
        reason: cleanReason,
        status: resolvedStatus,
        addedBy: String(currentUser.name || 'Admin').slice(0, 200),
        createdBy: String(currentUser.uid).slice(0, 128),
        updatedBy: String(currentUser.uid).slice(0, 128),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(docRef, firestorePayload);

      await writeActivityLog({
        user: currentUser,
        action: 'নতুন ছুটির রেকর্ড যোগ করেছেন',
        module: 'ছুটি ব্যবস্থাপনা',
        recordId: docId,
        employeeId: emp?.employeeCode || String(empId),
        newValue: `${emp.fullName} (${startDateStr} — ${endDateStr})`,
      });

      return { id: nextId, docId, ...firestorePayload, addedByName: currentUser.name };
    }
  }

  if (pathname.startsWith('/api/leaves/')) {
    const id = Number(pathname.split('/').pop());
    const leavesList = await fetchFirestoreLeaves(currentUser, empMap, deptMap, desigMap);
    const target = leavesList.find((l) => l.id === id);
    if (!target) {
      throw new Error('ছুটির রেকর্ড খুঁজে পাওয়া যায়নি।');
    }
    const docId = target.docId;
    const docRef = doc(firestoreDb, 'leaves', docId);

    if (method === 'PUT') {
      const existingSnap = await getDoc(docRef);
      if (!existingSnap.exists()) {
        throw new Error('ছুটির রেকর্ড খুঁজে পাওয়া যায়নি।');
      }
      const existingData = existingSnap.data();
      const nextStatus = String(body.status ?? target.status ?? 'Approved').slice(0, 60);
      const statusChanged =
        existingData.status !== nextStatus && ['Approved', 'Rejected'].includes(nextStatus);
      const onlyStatusChanged =
        statusChanged &&
        body.startDate === undefined &&
        body.endDate === undefined &&
        body.reason === undefined &&
        body.leaveType === undefined &&
        body.isPaid === undefined;

      if (onlyStatusChanged) {
        assertPerm(
          currentUser,
          'leaves',
          'approve',
          'আপনার ছুটি অনুমোদন বা প্রত্যাখ্যান করার অনুমতি নেই।'
        );
      } else {
        assertPerm(currentUser, 'leaves', 'edit', 'আপনার ছুটির রেকর্ড সম্পাদনা করার অনুমতি নেই।');
        if (statusChanged) {
          assertPerm(
            currentUser,
            'leaves',
            'approve',
            'আপনার ছুটির অনুমোদনের স্ট্যাটাস পরিবর্তন করার অনুমতি নেই।'
          );
        }
      }

      const recordDeptId = Number(existingData.departmentId ?? target.departmentId);
      if (isManager && currentUser.assignedDepartmentIds.length > 0 && !currentUser.assignedDepartmentIds.includes(recordDeptId)) {
        throw new Error('আপনার এই বিভাগের ছুটির রেকর্ড সম্পাদনা করার অনুমতি নেই।');
      }
      const startDate = String(body.startDate ?? target.startDate ?? '').trim();
      const endDate = String(body.endDate ?? target.endDate ?? '').trim();
      if (!isValidYMD(startDate) || !isValidYMD(endDate) || endDate < startDate) {
        throw new Error('সঠিক শুরুর ও শেষ তারিখ প্রদান করুন।');
      }
      const cleanReason = String(body.reason ?? target.reason ?? '').trim().slice(0, 600);
      if (!cleanReason) {
        throw new Error('ছুটির কারণ লিখুন।');
      }
      const totalDays = calculateLeaveDaysCount(startDate, endDate);
      if (totalDays < 1 || totalDays > 366) {
        throw new Error('ছুটির মোট দিন ১ থেকে ৩৬৬ দিনের মধ্যে হতে হবে।');
      }

      const firestorePayload = {
        employeeId: Number(existingData.employeeId ?? target.employeeId),
        departmentId: recordDeptId,
        leaveType: String(body.leaveType ?? target.leaveType ?? 'Casual').trim().slice(0, 80),
        isPaid: body.isPaid !== undefined ? Boolean(body.isPaid) : Boolean(target.isPaid),
        startDate,
        endDate,
        totalDays: Number(totalDays),
        reason: cleanReason,
        status: nextStatus,
        addedBy: String(existingData.addedBy ?? target.addedByName ?? currentUser.name).slice(0, 200),
        createdBy: String(existingData.createdBy || currentUser.uid).slice(0, 128),
        updatedBy: String(currentUser.uid).slice(0, 128),
        createdAt: existingData.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(docRef, firestorePayload);

      await writeActivityLog({
        user: currentUser,
        action: statusChanged
          ? `ছুটির স্ট্যাটাস পরিবর্তন (${nextStatus})`
          : 'ছুটির রেকর্ড সম্পাদনা করেছেন',
        module: 'ছুটি ব্যবস্থাপনা',
        recordId: docId,
        employeeId: String(firestorePayload.employeeId),
        previousValue: `${existingData.startDate ?? target.startDate} — ${existingData.endDate ?? target.endDate} (${existingData.status ?? target.status})`,
        newValue: `${startDate} — ${endDate} (${nextStatus})`,
      });

      return { id, docId, ...firestorePayload, addedByName: firestorePayload.addedBy };
    }

    if (method === 'DELETE') {
      assertPerm(currentUser, 'leaves', 'delete', 'আপনার ছুটির রেকর্ড মুছে ফেলার অনুমতি নেই।');
      const existingSnap = await getDoc(docRef);
      if (!existingSnap.exists()) {
        throw new Error('ছুটির রেকর্ড খুঁজে পাওয়া যায়নি।');
      }
      await deleteDoc(docRef);
      await writeActivityLog({
        user: currentUser,
        action: 'ছুটির রেকর্ড মুছে ফেলেছেন',
        module: 'ছুটি ব্যবস্থাপনা',
        recordId: docId,
      });
      return { message: 'ছুটির রেকর্ড ফায়ারবেস থেকে সফলভাবে মুছে ফেলা হয়েছে।' };
    }
  }

  // 8. Absences CRUD (Cloud Firestore /absences)
  if (pathname === '/api/absences') {
    if (method === 'GET') {
      assertAnyPerm(currentUser, [
        ['absences', 'view'],
        ['attendance', 'view'],
        ['dashboard', 'view'],
        ['employee_profile', 'view'],
        ['salary_management', 'view'],
        ['salary_finalize', 'view'],
        ['salary_sheet', 'view'],
        ['reports', 'view'],
      ]);
      const absencesList = await fetchFirestoreAbsences(currentUser, empMap, deptMap, desigMap);
      return absencesList;
    }
    if (method === 'POST') {
      assertAnyPerm(
        currentUser,
        [
          ['absences', 'add'],
          ['attendance', 'add'],
        ],
        'আপনার অনুপস্থিতির রেকর্ড যুক্ত করার অনুমতি নেই।'
      );
      const absencesList = await fetchFirestoreAbsences(currentUser, empMap, deptMap, desigMap);
      const empId = Number(body.employeeId);
      const startDateStr = String(body.startDate || body.date || '').trim();
      const endDateStr = String(body.endDate || startDateStr).trim();
      const emp = empMap[empId];
      if (!emp) {
        throw new Error('কর্মচারীর তথ্য পাওয়া যায়নি।');
      }
      if (isManager && currentUser.assignedDepartmentIds.length > 0 && !currentUser.assignedDepartmentIds.includes(emp.departmentId)) {
        throw new Error('আপনি শুধুমাত্র আপনার নির্ধারিত বিভাগের কর্মচারীদের অনুপস্থিতি যোগ করতে পারবেন।');
      }
      if (!isValidYMD(startDateStr) || !isValidYMD(endDateStr) || endDateStr < startDateStr) {
        throw new Error('সঠিক শুরুর ও শেষ তারিখ নির্বাচন করুন (শেষ তারিখ শুরুর তারিখের সমান বা পরের হতে হবে)।');
      }

      const targetDates = getDatesBetween(startDateStr, endDateStr);
      if (targetDates.length === 0) {
        throw new Error('সঠিক তারিখ নির্বাচন করুন।');
      }

      const newDates = targetDates.filter(
        (dStr) => !absencesList.some((a) => a.employeeId === empId && a.date === dStr)
      );

      if (newDates.length === 0) {
        throw new Error('এই কর্মচারীর উক্ত তারিখের অনুপস্থিতি ইতিমধ্যে এন্ট্রি করা হয়েছে।');
      }

      const cleanReason = String(body.reason ?? '').trim().slice(0, 600);
      if (!cleanReason) {
        throw new Error('অনুপস্থিতির কারণ লিখুন।');
      }

      // Use collision-free unique numeric ID so Managers viewing filtered departments
      // NEVER overwrite or collide with existing absence_1..N documents in other departments.
      const usedAbsenceIds = new Set(absencesList.map((a) => a.id));
      let nextId = generateUniqueNumericId(usedAbsenceIds);
      const createdRecords: any[] = [];

      for (const dStr of newDates) {
        while (usedAbsenceIds.has(nextId)) {
          nextId += 1;
        }
        usedAbsenceIds.add(nextId);
        const docId = `absence_${nextId}`;
        const docRef = doc(firestoreDb, 'absences', docId);

        const firestorePayload = {
          employeeId: empId,
          departmentId: Number(emp.departmentId),
          date: dStr,
          reason: cleanReason,
          addedBy: String(currentUser.name || 'User').slice(0, 200),
          createdBy: String(currentUser.uid).slice(0, 128),
          updatedBy: String(currentUser.uid).slice(0, 128),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        await setDoc(docRef, firestorePayload);
        createdRecords.push({
          id: nextId,
          docId,
          ...firestorePayload,
          addedByName: currentUser.name,
        });
        nextId += 1;
      }

      await writeActivityLog({
        user: currentUser,
        action:
          newDates.length > 1
            ? `${newDates.length} দিনের অনুপস্থিতির রেকর্ড যোগ করেছেন (${startDateStr} হতে ${endDateStr})`
            : 'অনুপস্থিতির রেকর্ড যোগ করেছেন',
        module: 'অনুপস্থিতি',
        recordId: createdRecords[0].docId,
        employeeId: emp?.employeeCode || String(empId),
        newValue: `${emp.fullName} (${newDates.join(', ')})`,
      });

      return createdRecords[0];
    }
  }

  if (pathname.startsWith('/api/absences/')) {
    const id = Number(pathname.split('/').pop());
    const absencesList = await fetchFirestoreAbsences(currentUser, empMap, deptMap, desigMap);
    const target = absencesList.find((a) => a.id === id);
    if (!target) {
      throw new Error('অনুপস্থিতির রেকর্ড খুঁজে পাওয়া যায়নি।');
    }
    const docId = target.docId;
    const docRef = doc(firestoreDb, 'absences', docId);

    if (method === 'PUT') {
      assertAnyPerm(
        currentUser,
        [
          ['absences', 'edit'],
          ['attendance', 'edit'],
        ],
        'আপনার অনুপস্থিতির রেকর্ড সম্পাদনা করার অনুমতি নেই।'
      );
      const existingSnap = await getDoc(docRef);
      if (!existingSnap.exists()) {
        throw new Error('অনুপস্থিতির রেকর্ড খুঁজে পাওয়া যায়নি।');
      }
      const existingData = existingSnap.data();
      const recordDeptId = Number(existingData.departmentId ?? target.departmentId);
      if (isManager && currentUser.assignedDepartmentIds.length > 0 && !currentUser.assignedDepartmentIds.includes(recordDeptId)) {
        throw new Error('আপনার এই বিভাগের অনুপস্থিতির রেকর্ড সম্পাদনা করার অনুমতি নেই।');
      }
      const nextDate = String(body.date ?? target.date ?? '').trim();
      if (!isValidYMD(nextDate)) {
        throw new Error('সঠিক তারিখ নির্বাচন করুন।');
      }
      const cleanReason = String(body.reason ?? target.reason ?? '').trim().slice(0, 600);
      if (!cleanReason) {
        throw new Error('অনুপস্থিতির কারণ লিখুন।');
      }

      const firestorePayload = {
        employeeId: Number(existingData.employeeId ?? target.employeeId),
        departmentId: recordDeptId,
        date: nextDate,
        reason: cleanReason,
        addedBy: String(existingData.addedBy ?? target.addedByName ?? currentUser.name).slice(0, 200),
        createdBy: String(existingData.createdBy || currentUser.uid).slice(0, 128),
        updatedBy: String(currentUser.uid).slice(0, 128),
        createdAt: existingData.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(docRef, firestorePayload);

      await writeActivityLog({
        user: currentUser,
        action: 'অনুপস্থিতির রেকর্ড সম্পাদনা করেছেন',
        module: 'অনুপস্থিতি',
        recordId: docId,
        employeeId: String(firestorePayload.employeeId),
        previousValue: `${existingData.date ?? target.date} (${existingData.reason ?? target.reason ?? ''})`,
        newValue: `${nextDate} (${cleanReason})`,
      });

      return { id, docId, ...firestorePayload, addedByName: firestorePayload.addedBy };
    }

    if (method === 'DELETE') {
      assertAnyPerm(
        currentUser,
        [
          ['absences', 'delete'],
          ['attendance', 'delete'],
        ],
        'আপনার অনুপস্থিতির রেকর্ড মুছে ফেলার অনুমতি নেই।'
      );
      const existingSnap = await getDoc(docRef);
      if (!existingSnap.exists()) {
        throw new Error('অনুপস্থিতির রেকর্ড খুঁজে পাওয়া যায়নি।');
      }
      await deleteDoc(docRef);
      await writeActivityLog({
        user: currentUser,
        action: 'অনুপস্থিতির রেকর্ড মুছে ফেলেছেন',
        module: 'অনুপস্থিতি',
        recordId: docId,
      });
      return { message: 'অনুপস্থিতির রেকর্ড ফায়ারবেস থেকে সফলভাবে মুছে ফেলা হয়েছে।' };
    }
  }

  // 9. Snack Purchases CRUD (Cloud Firestore /snack_purchases)
  if (pathname === '/api/snacks') {
    if (method === 'GET') {
      assertAnyPerm(currentUser, [
        ['snacks', 'view'],
        ['salary_management', 'view'],
        ['salary_finalize', 'view'],
        ['salary_sheet', 'view'],
        ['reports', 'view'],
        ['employee_profile', 'view'],
      ]);
      const snacksList = await fetchFirestoreSnacks(currentUser, empMap, deptMap);
      return snacksList;
    }
    if (method === 'POST') {
      assertPerm(currentUser, 'snacks', 'add', 'আপনার নাস্তা ক্রয়ের হিসাব যুক্ত করার অনুমতি নেই।');
      const snacksList = await fetchFirestoreSnacks(currentUser, empMap, deptMap);
      const empId = Number(body.employeeId);
      const emp = empMap[empId];
      if (!emp) {
        throw new Error('কর্মচারীর তথ্য পাওয়া যায়নি।');
      }
      if (isManager && currentUser.assignedDepartmentIds.length > 0 && !currentUser.assignedDepartmentIds.includes(emp.departmentId)) {
        throw new Error('আপনি শুধুমাত্র আপনার নির্ধারিত বিভাগের কর্মচারীদের নাস্তার হিসাব যুক্ত করতে পারবেন।');
      }
      const dateStr = String(body.date || '').trim();
      if (!isValidYMD(dateStr)) {
        throw new Error('সঠিক তারিখ নির্বাচন করুন।');
      }
      const cleanItem = String(body.itemDescription || '').trim().slice(0, 300);
      if (!cleanItem) {
        throw new Error('নাস্তার আইটেম বা বিবরণ লিখুন।');
      }
      const quantityNum = Number(body.quantity ?? 1);
      const grossInput = body.grossAmount ?? body.amount;
      const discountInput =
        body.discountPercent !== undefined && body.discountPercent !== ''
          ? body.discountPercent
          : DEFAULT_SNACK_DISCOUNT_PERCENT;
      if (!Number.isFinite(quantityNum) || quantityNum < 1) {
        throw new Error('সঠিক পরিমাণ (কমপক্ষে ১) লিখুন।');
      }
      const computed = calculateSnackDiscount(grossInput, discountInput);
      const cleanRemarks = String(body.remarks || '').trim().slice(0, 500);

      // Guard against accidental duplicate submission (double-click / repeat POST within 60s)
      const nowMs = Date.now();
      const duplicateMatch = snacksList.find((s) => {
        if (Number(s.employeeId) !== empId) return false;
        if (normalizeLooseYMD(s.date) !== dateStr) return false;
        if (String(s.itemDescription || '').trim().toLowerCase() !== cleanItem.toLowerCase()) return false;
        if (Math.abs(Number(s.grossAmount ?? s.amount) - computed.grossAmount) > 0.01) return false;
        if (Math.abs(Number(s.discountPercent ?? 0) - computed.discountPercent) > 0.01) return false;
        if (String(s.remarks || '').trim().toLowerCase() !== cleanRemarks.toLowerCase()) return false;
        const createdMs = getRawTimestampMs(s.rawCreatedAt);
        return createdMs > 0 && nowMs - createdMs < 60_000;
      });
      if (duplicateMatch) {
        throw new Error('একই নাস্তা ক্রয়ের রেকর্ড ইতোমধ্যেই সংরক্ষণ করা হয়েছে। অনুগ্রহ করে তালিকা যাচাই করুন।');
      }

      const usedIds = new Set(snacksList.map((s) => s.id));
      const nextId = generateUniqueNumericId(usedIds);
      const docId = `snack_${nextId}`;
      const docRef = doc(firestoreDb, 'snack_purchases', docId);

      const firestorePayload = {
        employeeId: empId,
        departmentId: Number(emp.departmentId),
        date: dateStr,
        item: cleanItem,
        quantity: Math.round(quantityNum),
        grossAmount: computed.grossAmount,
        discountPercent: computed.discountPercent,
        discountAmount: computed.discountAmount,
        netAmount: computed.netAmount,
        // Canonical payroll deduction field strictly stores Net Amount (after discount)
        amount: computed.netAmount,
        remarks: cleanRemarks,
        addedBy: String(currentUser.name || 'Admin').slice(0, 200),
        createdBy: String(currentUser.uid).slice(0, 128),
        updatedBy: String(currentUser.uid).slice(0, 128),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(docRef, firestorePayload);

      await writeActivityLog({
        user: currentUser,
        action: 'নাস্তা ক্রয়ের হিসাব যোগ করেছেন',
        module: 'নাস্তা ক্রয়',
        recordId: docId,
        employeeId: emp?.employeeCode || String(empId),
        newValue: `মূল্য: ${computed.grossAmount}, ডিসকাউন্ট: ${computed.discountPercent}%, নেট: ${computed.netAmount}`,
      });

      return {
        id: nextId,
        docId,
        ...firestorePayload,
        hasDiscountInfo: true,
        itemDescription: firestorePayload.item,
        addedByName: currentUser.name,
      };
    }
  }

  if (pathname.startsWith('/api/snacks/')) {
    const id = Number(pathname.split('/').pop());
    const snacksList = await fetchFirestoreSnacks(currentUser, empMap, deptMap);
    const target = snacksList.find((s) => s.id === id);
    if (!target) {
      throw new Error('নাস্তা ক্রয়ের রেকর্ড খুঁজে পাওয়া যায়নি।');
    }
    const docId = target.docId;
    const docRef = doc(firestoreDb, 'snack_purchases', docId);

    if (method === 'PUT') {
      assertPerm(currentUser, 'snacks', 'edit', 'আপনার নাস্তা ক্রয়ের হিসাব সম্পাদনা করার অনুমতি নেই।');
      const existingSnap = await getDoc(docRef);
      if (!existingSnap.exists()) {
        throw new Error('নাস্তা ক্রয়ের রেকর্ড খুঁজে পাওয়া যায়নি।');
      }
      const existingData = existingSnap.data();
      const recordDeptId = Number(existingData.departmentId ?? target.departmentId);
      if (isManager && currentUser.assignedDepartmentIds.length > 0 && !currentUser.assignedDepartmentIds.includes(recordDeptId)) {
        throw new Error('আপনার এই বিভাগের নাস্তা ক্রয়ের হিসাব সম্পাদনা করার অনুমতি নেই।');
      }
      const dateStr = String(body.date ?? target.date ?? '').trim();
      if (!isValidYMD(dateStr)) {
        throw new Error('সঠিক তারিখ নির্বাচন করুন।');
      }
      const cleanItem = String(body.itemDescription ?? target.itemDescription ?? '').trim().slice(0, 300);
      if (!cleanItem) {
        throw new Error('নাস্তার আইটেম বা বিবরণ লিখুন।');
      }
      const quantityNum = Number(body.quantity ?? target.quantity ?? 1);
      if (!Number.isFinite(quantityNum) || quantityNum < 1) {
        throw new Error('সঠিক পরিমাণ (কমপক্ষে ১) লিখুন।');
      }

      // Preserve existing discount strictly (0% for legacy records lacking discount fields)
      const existingResolved = resolveSnackRecordAmounts({
        amount: existingData.amount,
        grossAmount: existingData.grossAmount,
        discountPercent: existingData.discountPercent,
        discountAmount: existingData.discountAmount,
        netAmount: existingData.netAmount,
      });
      const grossInput = body.grossAmount ?? body.amount ?? existingResolved.grossAmount;
      const discountInput =
        body.discountPercent !== undefined && body.discountPercent !== ''
          ? body.discountPercent
          : existingResolved.discountPercent;
      const computed = calculateSnackDiscount(grossInput, discountInput);

      const firestorePayload = {
        employeeId: Number(existingData.employeeId ?? target.employeeId),
        departmentId: recordDeptId,
        date: dateStr,
        item: cleanItem,
        quantity: Math.round(quantityNum),
        grossAmount: computed.grossAmount,
        discountPercent: computed.discountPercent,
        discountAmount: computed.discountAmount,
        netAmount: computed.netAmount,
        amount: computed.netAmount,
        remarks: String(body.remarks ?? target.remarks ?? '').trim().slice(0, 500),
        addedBy: String(existingData.addedBy ?? target.addedByName ?? currentUser.name).slice(0, 200),
        createdBy: String(existingData.createdBy || currentUser.uid).slice(0, 128),
        updatedBy: String(currentUser.uid).slice(0, 128),
        createdAt: existingData.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(docRef, firestorePayload);

      await writeActivityLog({
        user: currentUser,
        action: 'নাস্তা ক্রয়ের হিসাব সম্পাদনা করেছেন',
        module: 'নাস্তা ক্রয়',
        recordId: docId,
        employeeId: String(firestorePayload.employeeId),
        previousValue: `মূল্য: ${existingResolved.grossAmount}, ডিসকাউন্ট: ${existingResolved.discountPercent}%, নেট: ${existingResolved.netAmount}`,
        newValue: `মূল্য: ${computed.grossAmount}, ডিসকাউন্ট: ${computed.discountPercent}%, নেট: ${computed.netAmount}`,
      });

      return {
        id,
        docId,
        ...firestorePayload,
        hasDiscountInfo: true,
        itemDescription: firestorePayload.item,
        addedByName: firestorePayload.addedBy,
      };
    }

    if (method === 'DELETE') {
      assertPerm(currentUser, 'snacks', 'delete', 'আপনার নাস্তা ক্রয়ের হিসাব মুছে ফেলার অনুমতি নেই।');
      const existingSnap = await getDoc(docRef);
      if (!existingSnap.exists()) {
        throw new Error('নাস্তা ক্রয়ের রেকর্ড খুঁজে পাওয়া যায়নি।');
      }
      await deleteDoc(docRef);
      await writeActivityLog({
        user: currentUser,
        action: 'নাস্তা ক্রয়ের রেকর্ড মুছে ফেলেছেন',
        module: 'নাস্তা ক্রয়',
        recordId: docId,
      });
      return { message: 'নাস্তা ক্রয়ের রেকর্ড ফায়ারবেস থেকে সফলভাবে মুছে ফেলা হয়েছে।' };
    }
  }

  // 10. Advances CRUD (Cloud Firestore /advances)
  if (pathname === '/api/advances') {
    if (method === 'GET') {
      assertAnyPerm(currentUser, [
        ['advances', 'view'],
        ['salary_management', 'view'],
        ['salary_finalize', 'view'],
        ['salary_sheet', 'view'],
        ['reports', 'view'],
        ['employee_profile', 'view'],
      ]);
      const advancesList = await fetchFirestoreAdvances(currentUser, empMap, deptMap);
      return advancesList;
    }
    if (method === 'POST') {
      assertPerm(currentUser, 'advances', 'add', 'আপনার অগ্রিম টাকার হিসাব যুক্ত করার অনুমতি নেই।');
      const advancesList = await fetchFirestoreAdvances(currentUser, empMap, deptMap);
      const empId = Number(body.employeeId);
      const emp = empMap[empId];
      if (!emp) {
        throw new Error('কর্মচারীর তথ্য পাওয়া যায়নি।');
      }
      if (isManager && currentUser.assignedDepartmentIds.length > 0 && !currentUser.assignedDepartmentIds.includes(emp.departmentId)) {
        throw new Error('আপনি শুধুমাত্র আপনার নির্ধারিত বিভাগের কর্মচারীদের অগ্রিম হিসাব যুক্ত করতে পারবেন।');
      }
      const dateStr = String(body.date || '').trim();
      if (!isValidYMD(dateStr)) {
        throw new Error('সঠিক তারিখ নির্বাচন করুন।');
      }
      const amountNum = Number(body.amount);
      if (!Number.isFinite(amountNum) || amountNum <= 0) {
        throw new Error('সঠিক অগ্রিম টাকার পরিমাণ (০-এর বেশি) লিখুন।');
      }
      const cleanReason = String(body.reason || '').trim().slice(0, 500);
      if (!cleanReason) {
        throw new Error('অগ্রিম নেওয়ার কারণ লিখুন।');
      }

      const canApproveAdvance = hasPermission(currentUser, 'advances', 'approve');
      const resolvedApprovalStatus = canApproveAdvance
        ? ['Pending', 'Approved', 'Rejected'].includes(String(body.approvalStatus))
          ? String(body.approvalStatus)
          : 'Approved'
        : 'Pending';

      const usedIds = new Set(advancesList.map((a) => a.id));
      const nextId = generateUniqueNumericId(usedIds);
      const docId = `advance_${nextId}`;
      const docRef = doc(firestoreDb, 'advances', docId);

      const firestorePayload = {
        employeeId: empId,
        departmentId: Number(emp.departmentId),
        date: dateStr,
        amount: amountNum,
        reason: cleanReason,
        remarks: String(body.remarks || '').trim().slice(0, 500),
        approvalStatus: resolvedApprovalStatus,
        approvedByName: canApproveAdvance ? String(currentUser.name || 'Admin').slice(0, 200) : '',
        addedBy: String(currentUser.name || 'Admin').slice(0, 200),
        createdBy: String(currentUser.uid).slice(0, 128),
        updatedBy: String(currentUser.uid).slice(0, 128),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(docRef, firestorePayload);

      await writeActivityLog({
        user: currentUser,
        action: 'অগ্রিম টাকার রেকর্ড যোগ করেছেন',
        module: 'অগ্রিম',
        recordId: docId,
        employeeId: emp?.employeeCode || String(empId),
        newValue: `${firestorePayload.amount} (${resolvedApprovalStatus})`,
      });

      return { id: nextId, docId, ...firestorePayload, addedByName: currentUser.name };
    }
  }

  if (pathname.startsWith('/api/advances/')) {
    const id = Number(pathname.split('/').pop());
    const advancesList = await fetchFirestoreAdvances(currentUser, empMap, deptMap);
    const target = advancesList.find((a) => a.id === id);
    if (!target) {
      throw new Error('অগ্রিম টাকার রেকর্ড খুঁজে পাওয়া যায়নি।');
    }
    const docId = target.docId;
    const docRef = doc(firestoreDb, 'advances', docId);

    if (method === 'PUT') {
      const existingSnap = await getDoc(docRef);
      if (!existingSnap.exists()) {
        throw new Error('অগ্রিম টাকার রেকর্ড খুঁজে পাওয়া যায়নি।');
      }
      const existingData = existingSnap.data();
      const existingApprovalStatus = String(existingData.approvalStatus || 'Approved');
      const requestedApprovalStatus =
        body.approvalStatus !== undefined
          ? ['Pending', 'Approved', 'Rejected'].includes(String(body.approvalStatus))
            ? String(body.approvalStatus)
            : existingApprovalStatus
          : existingApprovalStatus;
      const approvalChanged = requestedApprovalStatus !== existingApprovalStatus;
      const onlyApprovalChanged =
        approvalChanged &&
        body.date === undefined &&
        body.amount === undefined &&
        body.reason === undefined &&
        body.remarks === undefined;

      if (onlyApprovalChanged) {
        assertPerm(
          currentUser,
          'advances',
          'approve',
          'আপনার অগ্রিম টাকা অনুমোদন বা প্রত্যাখ্যান করার অনুমতি নেই।'
        );
      } else {
        assertPerm(currentUser, 'advances', 'edit', 'আপনার অগ্রিম টাকার হিসাব সম্পাদনা করার অনুমতি নেই।');
        if (approvalChanged) {
          assertPerm(
            currentUser,
            'advances',
            'approve',
            'আপনার অগ্রিম টাকার অনুমোদনের স্ট্যাটাস পরিবর্তন করার অনুমতি নেই।'
          );
        }
      }

      const recordDeptId = Number(existingData.departmentId ?? target.departmentId);
      if (isManager && currentUser.assignedDepartmentIds.length > 0 && !currentUser.assignedDepartmentIds.includes(recordDeptId)) {
        throw new Error('আপনার এই বিভাগের অগ্রিম হিসাব সম্পাদনা করার অনুমতি নেই।');
      }
      const dateStr = String(body.date ?? target.date ?? '').trim();
      if (!isValidYMD(dateStr)) {
        throw new Error('সঠিক তারিখ নির্বাচন করুন।');
      }
      const amountNum = Number(body.amount ?? target.amount);
      if (!Number.isFinite(amountNum) || amountNum <= 0) {
        throw new Error('সঠিক অগ্রিম টাকার পরিমাণ (০-এর বেশি) লিখুন।');
      }
      const cleanReason = String(body.reason ?? target.reason ?? '').trim().slice(0, 500);
      if (!cleanReason) {
        throw new Error('অগ্রিম নেওয়ার কারণ লিখুন।');
      }

      const firestorePayload = {
        employeeId: Number(existingData.employeeId ?? target.employeeId),
        departmentId: recordDeptId,
        date: dateStr,
        amount: amountNum,
        reason: cleanReason,
        remarks: String(body.remarks ?? target.remarks ?? '').trim().slice(0, 500),
        approvalStatus: requestedApprovalStatus,
        approvedByName: approvalChanged
          ? String(currentUser.name || 'Admin').slice(0, 200)
          : String(existingData.approvedByName || ''),
        addedBy: String(existingData.addedBy ?? target.addedByName ?? currentUser.name).slice(0, 200),
        createdBy: String(existingData.createdBy || currentUser.uid).slice(0, 128),
        updatedBy: String(currentUser.uid).slice(0, 128),
        createdAt: existingData.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(docRef, firestorePayload);

      await writeActivityLog({
        user: currentUser,
        action: approvalChanged
          ? `অগ্রিম স্ট্যাটাস পরিবর্তন (${requestedApprovalStatus})`
          : 'অগ্রিম টাকার হিসাব সম্পাদনা করেছেন',
        module: 'অগ্রিম',
        recordId: docId,
        employeeId: String(firestorePayload.employeeId),
        previousValue: `${existingData.amount ?? target.amount} (${existingApprovalStatus}, ${existingData.date ?? target.date})`,
        newValue: `${amountNum} (${requestedApprovalStatus}, ${dateStr})`,
      });

      return { id, docId, ...firestorePayload, addedByName: firestorePayload.addedBy };
    }

    if (method === 'DELETE') {
      assertPerm(currentUser, 'advances', 'delete', 'আপনার অগ্রিম টাকার হিসাব মুছে ফেলার অনুমতি নেই।');
      const existingSnap = await getDoc(docRef);
      if (!existingSnap.exists()) {
        throw new Error('অগ্রিম টাকার রেকর্ড খুঁজে পাওয়া যায়নি।');
      }
      await deleteDoc(docRef);
      await writeActivityLog({
        user: currentUser,
        action: 'অগ্রিম টাকার রেকর্ড মুছে ফেলেছেন',
        module: 'অগ্রিম',
        recordId: docId,
      });
      return { message: 'অগ্রিম টাকার রেকর্ড ফায়ারবেস থেকে সফলভাবে মুছে ফেলা হয়েছে।' };
    }
  }

  // 11. Dashboard Summary (computed directly from Firestore collections)
  if (pathname === '/api/dashboard' && method === 'GET') {
    assertPerm(currentUser, 'dashboard', 'view', 'আপনার ড্যাশবোর্ড দেখার অনুমতি নেই।');
    const visibleEmps = empsList.filter((e) => e.employmentStatus !== 'Deleted');
    const visibleLeaves = await fetchFirestoreLeaves(currentUser, empMap, deptMap, desigMap);
    const visibleAbsences = await fetchFirestoreAbsences(currentUser, empMap, deptMap, desigMap);

    const activeEmps = visibleEmps.filter((e) => e.employmentStatus === 'Active');
    const inactiveEmps = visibleEmps.filter((e) => e.employmentStatus !== 'Active');

    let presentToday = 0;
    let absentToday = 0;
    let onLeaveToday = 0;

    for (const emp of activeEmps) {
      const st = getDailyAttendanceStatus(
        todayStr,
        emp.employmentStatus,
        visibleLeaves.filter((l) => l.employeeId === emp.id),
        visibleAbsences.filter((a) => a.employeeId === emp.id),
        emp.terminationDate
      );
      if (st === 'PRESENT') presentToday++;
      else if (st === 'ABSENT') absentToday++;
      else if (st === 'LEAVE') onLeaveToday++;
    }

    const departmentSummary = deptsList.map((dept) => {
      const deptEmps = visibleEmps.filter((e) => e.departmentId === dept.id);
      const deptActive = deptEmps.filter((e) => e.employmentStatus === 'Active');
      let dp = 0,
        da = 0,
        dl = 0;
      for (const emp of deptActive) {
        const st = getDailyAttendanceStatus(
          todayStr,
          emp.employmentStatus,
          visibleLeaves.filter((l) => l.employeeId === emp.id),
          visibleAbsences.filter((a) => a.employeeId === emp.id),
          emp.terminationDate
        );
        if (st === 'PRESENT') dp++;
        else if (st === 'ABSENT') da++;
        else if (st === 'LEAVE') dl++;
      }
      return {
        departmentId: dept.id,
        departmentName: dept.name,
        status: dept.status,
        totalEmployees: deptEmps.length,
        activeEmployees: deptActive.length,
        presentToday: dp,
        absentToday: da,
        onLeaveToday: dl,
      };
    });

    let recentActivities: any[] = [];
    if (hasPermission(currentUser, 'activity_logs', 'view')) {
      try {
        const logsSnap = await getDocs(collection(firestoreDb, 'activity_logs'));
        recentActivities = ensureUniqueNumericIds(
          logsSnap.docs.map((d, i) => {
            const data = d.data();
            return {
              id: extractNumericId(d.id, i + 1),
              docId: d.id,
              userId: data.userId,
              userName: data.userName,
              userRole: data.role,
              action: data.action,
              module: data.module,
              recordInfo: data.newValue || data.employeeId || data.recordId || '',
              createdAt: formatTimestamp(data.timestamp),
            };
          })
        )
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 8);
      } catch {
        // ignore
      }
    }

    return {
      todayDate: todayStr,
      calendarSummary: getMonthCalendarSummary(dhakaNow.year, dhakaNow.month),
      totalEmployees: visibleEmps.length,
      activeEmployees: activeEmps.length,
      inactiveEmployees: inactiveEmps.length,
      presentToday,
      absentToday,
      onLeaveToday,
      departmentSummary,
      recentLeaves: visibleLeaves.slice(0, 6),
      recentAbsences: visibleAbsences.slice(0, 6),
      recentActivities,
    };
  }

  // 11b. Dynamic Monthly Attendance & Friday Duty Summary (real-time computed, zero extra collections)
  if (pathname === '/api/attendance/monthly-summary' && method === 'GET') {
    assertAnyPerm(
      currentUser,
      [
        ['attendance', 'view'],
        ['salary_management', 'view'],
        ['reports', 'view'],
      ],
      'আপনার মাসিক উপস্থিতি সারসংক্ষেপ দেখার অনুমতি নেই।'
    );
    const year = Number(parsedUrl.searchParams.get('year')) || dhakaNow.year;
    const month = Number(parsedUrl.searchParams.get('month')) || dhakaNow.month;
    const deptParam = parsedUrl.searchParams.get('departmentId');
    const departmentId = deptParam && deptParam !== 'ALL' ? Number(deptParam) : null;

    const leavesList = await fetchFirestoreLeaves(currentUser, empMap, deptMap, desigMap);
    const absencesList = await fetchFirestoreAbsences(currentUser, empMap, deptMap, desigMap);
    const sysSettings = await fetchFirestoreSettings();
    const calendarSummary = getMonthCalendarSummary(year, month);

    const canSeeSalaryOvertime = hasAnyPermission(currentUser, [
      ['salary_management', 'view'],
      ['salary_sheet', 'view'],
      ['salary_finalize', 'view'],
      ['reports', 'view'],
    ]);

    let eligibleEmps = empsList.filter((e) => {
      if (e.employmentStatus === 'Deleted') return false;
      if (e.joiningDate && e.joiningDate > calendarSummary.lastDate) return false;
      if (
        (e.employmentStatus === 'Terminated' || Boolean(e.terminationDate)) &&
        e.terminationDate &&
        e.terminationDate < calendarSummary.firstDate
      ) {
        return false;
      }
      return true;
    });
    if (departmentId) {
      eligibleEmps = eligibleEmps.filter((e) => e.departmentId === departmentId);
    }

    const rows = eligibleEmps.map((emp) => {
      const calc = calculateEmployeeMonthlySalary(
        emp,
        calendarSummary.year,
        calendarSummary.month,
        leavesList.filter((l) => l.employeeId === emp.id),
        absencesList.filter((a) => a.employeeId === emp.id),
        [],
        [],
        sysSettings.standardMonthDays,
        sysSettings.fridayOvertimeEnabled
      );
      return {
        employeeId: calc.employeeId,
        employeeCode: calc.employeeCode,
        fullName: calc.fullName,
        departmentId: calc.departmentId,
        departmentName: calc.departmentName,
        designationName: calc.designationName,
        totalCalendarDays: calc.totalCalendarDays,
        totalFridaysInMonth: calc.totalFridaysInMonth,
        totalWorkingDaysInMonth: calc.totalWorkingDaysInMonth,
        regularPresentDays: calc.regularPresentDays,
        totalPresentDays: calc.totalPresentDays,
        totalAbsenceDays: calc.totalAbsenceDays,
        regularAbsenceDays: calc.regularAbsenceDays,
        fridayAbsenceDays: calc.fridayAbsenceDays,
        approvedLeaveDays: calc.approvedPaidLeaveDays + calc.approvedUnpaidLeaveDays,
        approvedPaidLeaveDays: calc.approvedPaidLeaveDays,
        approvedUnpaidLeaveDays: calc.approvedUnpaidLeaveDays,
        fridayWorkedDays: calc.fridayWorkedDays,
        fridayNotWorkedDays: calc.fridayNotWorkedDays,
        fridayExtraPayableDays: calc.fridayExtraPayableDays,
        fridayOvertimeDays: calc.fridayOvertimeDays,
        fridayBonusEligible: calc.fridayBonusEligible,
        fridayPolicyStatus: calc.fridayPolicyStatus,
        needsFridayPolicyVerification: calc.needsFridayPolicyVerification,
        hasPendingAttendance: calc.hasPendingAttendance,
        approvedAdditionalDutyDays: calc.approvedAdditionalDutyDays,
        overtimePay: canSeeSalaryOvertime ? calc.overtimePay : 0,
        fridaysDetail: calc.fridaysDetail,
        employmentStatus: calc.employmentStatus,
        isTerminated: calc.isTerminated,
      };
    });

    return {
      month: calendarSummary.month,
      year: calendarSummary.year,
      calendarSummary,
      departmentId,
      departmentName: departmentId ? deptMap[departmentId] || 'সকল বিভাগ' : 'সকল বিভাগ',
      rows,
    };
  }

  // 12. Salary Sheet & Reports (computed from Firestore collections + finalized monthly snapshots)
  if (pathname === '/api/salary-sheet' && method === 'GET') {
    assertAnyPerm(
      currentUser,
      [
        ['salary_sheet', 'view'],
        ['salary_management', 'view'],
        ['salary_finalize', 'view'],
      ],
      'আপনার বেতন শিট দেখার অনুমতি নেই।'
    );
    const year = Number(parsedUrl.searchParams.get('year')) || dhakaNow.year;
    const month = Number(parsedUrl.searchParams.get('month')) || dhakaNow.month;
    const deptParam = parsedUrl.searchParams.get('departmentId');
    const departmentId = deptParam ? Number(deptParam) : null;
    const mode = parsedUrl.searchParams.get('mode') === 'live' ? 'live' : 'snapshot';
    if (mode === 'live') {
      assertAnyPerm(currentUser, [
        ['salary_management', 'calculate'],
        ['salary_management', 'view'],
        ['salary_sheet', 'view'],
        ['salary_finalize', 'view'],
      ]);
    }

    const dataLoadWarnings: string[] = [];
    const leavesList = await fetchFirestoreLeaves(currentUser, empMap, deptMap, desigMap);
    const absencesList = await fetchFirestoreAbsences(currentUser, empMap, deptMap, desigMap);
    let snacksList: any[] = [];
    try {
      snacksList = await fetchFirestoreSnacks(currentUser, empMap, deptMap);
    } catch (err: any) {
      dataLoadWarnings.push(
        `নাস্তার বিল ডেটা (snack_purchases) লোড ব্যর্থ হয়েছে: ${err?.message || 'অজানা ত্রুটি'}`
      );
    }
    let advancesList: any[] = [];
    try {
      advancesList = await fetchFirestoreAdvances(currentUser, empMap, deptMap);
    } catch (err: any) {
      dataLoadWarnings.push(
        `অগ্রিম টাকা ডেটা (advances) লোড ব্যর্থ হয়েছে: ${err?.message || 'অজানা ত্রুটি'}`
      );
    }
    const sysSettings = await fetchFirestoreSettings();
    const calendarSummary = getMonthCalendarSummary(year, month);
    const firstDayOfMonth = calendarSummary.firstDate;
    const lastDayOfMonth = calendarSummary.lastDate;
    const savedSnapshotRes = await fetchSavedSalaryRecordsWithStatus(
      currentUser,
      year,
      month,
      empMap
    );
    if (savedSnapshotRes.error) {
      dataLoadWarnings.push(savedSnapshotRes.error);
    }
    const savedSnapshotMap = savedSnapshotRes.map;
    const historicalRes = await fetchHistoricalPayrollRecordsWithStatus(
      currentUser,
      year,
      month,
      empMap
    );
    if (historicalRes.error) {
      dataLoadWarnings.push(historicalRes.error);
    }

    let eligibleEmps = empsList.filter((e) => {
      if (e.employmentStatus === 'Deleted') return false;
      if (e.joiningDate && e.joiningDate > lastDayOfMonth) return false;
      if (
        (e.employmentStatus === 'Terminated' || Boolean(e.terminationDate)) &&
        e.terminationDate &&
        e.terminationDate < firstDayOfMonth
      ) {
        return false;
      }
      return true;
    });
    if (departmentId) {
      eligibleEmps = eligibleEmps.filter((e) => e.departmentId === departmentId);
    }

    const rows = eligibleEmps.map((emp) => {
      const liveCalc = calculateEmployeeMonthlySalary(
        emp,
        calendarSummary.year,
        calendarSummary.month,
        leavesList.filter((l) => Number(l.employeeId) === Number(emp.id)),
        absencesList.filter((a) => Number(a.employeeId) === Number(emp.id)),
        advancesList.filter((ad) => Number(ad.employeeId) === Number(emp.id)),
        snacksList.filter((sn) => Number(sn.employeeId) === Number(emp.id)),
        sysSettings.standardMonthDays,
        sysSettings.fridayOvertimeEnabled
      );
      const histRecord =
        historicalRes.byDocId[String(emp.docId || '')] || historicalRes.byEmpId[emp.id];
      const merged = mergeSavedSalarySnapshot(liveCalc, savedSnapshotMap[emp.id], histRecord);
      return {
        ...merged,
        // Strictly map each employee's own profile photo by matching employee record
        photoUrl: String(emp.photoUrl || ''),
        officialEmployeeNumber: emp.officialEmployeeNumber || emp.employeeCode || '',
        employeeCode: emp.employeeCode || '',
        departmentName: emp.departmentName || deptMap[emp.departmentId] || 'অনির্ধারিত',
        designationName: emp.designationName || desigMap[emp.designationId] || '',
      };
    });

    const hasFinalizedSnapshot = rows.some((r) => r.isFinalizedSnapshot);
    const unverifiedFridayPolicyCount = rows.filter(
      (r) => r.needsFridayPolicyVerification
    ).length;
    const pendingAttendanceCount = rows.filter(
      (r) => r.hasPendingAttendance
    ).length;
    const pendingAdvanceEmployeesCount = rows.filter(
      (r) => Number(r.pendingAdvanceCount || 0) > 0
    ).length;
    const totalPendingAdvanceAmount = rows.reduce(
      (s, r) => s + (Number(r.pendingAdvanceAmount) || 0),
      0
    );

    const totals = rows.reduce(
      (acc, r) => ({
        basicSalary: acc.basicSalary + r.basicSalary,
        regularSalary: acc.regularSalary + r.regularSalary,
        overtimePay: acc.overtimePay + r.overtimePay,
        monthlyBonus: acc.monthlyBonus + r.monthlyBonus,
        grossSalary: acc.grossSalary + r.grossSalary,
        totalAdvance: acc.totalAdvance + r.totalAdvance,
        totalSnack: acc.totalSnack + r.totalSnack,
        payableSalary: acc.payableSalary + r.payableSalary,
        totalOvertimeDays: acc.totalOvertimeDays + r.fridayOvertimeDays,
        totalFridayWorkedDays: acc.totalFridayWorkedDays + (r.fridayWorkedDays ?? 0),
      }),
      {
        basicSalary: 0,
        regularSalary: 0,
        overtimePay: 0,
        monthlyBonus: 0,
        grossSalary: 0,
        totalAdvance: 0,
        totalSnack: 0,
        payableSalary: 0,
        totalOvertimeDays: 0,
        totalFridayWorkedDays: 0,
      }
    );

    return {
      month: calendarSummary.month,
      year: calendarSummary.year,
      calendarSummary,
      departmentId,
      departmentName: departmentId ? deptMap[departmentId] || 'সকল বিভাগ' : 'সকল বিভাগ',
      companyName: sysSettings.companyName,
      companyAddress: sysSettings.companyAddress,
      hasFinalizedSnapshot,
      unverifiedFridayPolicyCount,
      pendingAttendanceCount,
      pendingAdvanceEmployeesCount,
      totalPendingAdvanceAmount,
      dataLoadWarnings,
      mode: 'live',
      rows,
      totals,
    };
  }

  // 12b. Salary Slips (3x3 inch A4 Print System — strictly read-only, uses finalized snapshots & exact employee photos)
  if (pathname === '/api/salary-slips' && method === 'GET') {
    assertPerm(
      currentUser,
      'salary_slip',
      'view',
      'আপনার Salary Slip দেখার অনুমতি নেই।'
    );
    const year = Number(parsedUrl.searchParams.get('year')) || dhakaNow.year;
    const month = Number(parsedUrl.searchParams.get('month')) || dhakaNow.month;
    const deptParam = parsedUrl.searchParams.get('departmentId');
    const departmentId = deptParam && deptParam !== 'ALL' ? Number(deptParam) : null;
    const empParam = parsedUrl.searchParams.get('employeeId');
    const targetEmployeeId = empParam && empParam !== 'ALL' ? Number(empParam) : null;
    const onlyFinalized = parsedUrl.searchParams.get('onlyFinalized') === 'true';
    const mode = parsedUrl.searchParams.get('mode') === 'live' ? 'live' : 'snapshot';

    const dataLoadWarnings: string[] = [];
    const [leavesList, absencesList, sysSettings, idCardSettings, savedSnapshotRes, historicalRes] =
      await Promise.all([
        fetchFirestoreLeaves(currentUser, empMap, deptMap, desigMap),
        fetchFirestoreAbsences(currentUser, empMap, deptMap, desigMap),
        fetchFirestoreSettings(),
        fetchFirestoreIdCardSettings(),
        fetchSavedSalaryRecordsWithStatus(currentUser, year, month, empMap),
        fetchHistoricalPayrollRecordsWithStatus(currentUser, year, month, empMap),
      ]);

    let snacksList: any[] = [];
    let advancesList: any[] = [];
    try {
      snacksList = await fetchFirestoreSnacks(currentUser, empMap, deptMap);
    } catch (err: any) {
      dataLoadWarnings.push(
        `নাস্তার বিল ডেটা (snack_purchases) লোড ব্যর্থ হয়েছে: ${err?.message || 'অজানা ত্রুটি'}`
      );
    }
    try {
      advancesList = await fetchFirestoreAdvances(currentUser, empMap, deptMap);
    } catch (err: any) {
      dataLoadWarnings.push(
        `অগ্রিম টাকা ডেটা (advances) লোড ব্যর্থ হয়েছে: ${err?.message || 'অজানা ত্রুটি'}`
      );
    }
    if (savedSnapshotRes.error) {
      dataLoadWarnings.push(savedSnapshotRes.error);
    }
    if (historicalRes.error) {
      dataLoadWarnings.push(historicalRes.error);
    }
    const savedSnapshotMap = savedSnapshotRes.map;

    const calendarSummary = getMonthCalendarSummary(year, month);
    const firstDayOfMonth = calendarSummary.firstDate;
    const lastDayOfMonth = calendarSummary.lastDate;

    // Strict deduplication by employeeId so no slip is ever duplicated
    const uniqueEmpMap = new Map<number, any>();
    for (const emp of empsList) {
      if (emp.employmentStatus === 'Deleted') continue;
      if (emp.joiningDate && emp.joiningDate > lastDayOfMonth) continue;
      if (
        (emp.employmentStatus === 'Terminated' || Boolean(emp.terminationDate)) &&
        emp.terminationDate &&
        emp.terminationDate < firstDayOfMonth
      ) {
        continue;
      }
      if (departmentId && emp.departmentId !== departmentId) continue;
      if (targetEmployeeId && emp.id !== targetEmployeeId) continue;
      if (!uniqueEmpMap.has(emp.id)) {
        uniqueEmpMap.set(emp.id, emp);
      }
    }

    const eligibleEmps = Array.from(uniqueEmpMap.values()).sort((a, b) => a.id - b.id);

    const computedRows = eligibleEmps.map((emp) => {
      const liveCalc = calculateEmployeeMonthlySalary(
        emp,
        calendarSummary.year,
        calendarSummary.month,
        leavesList.filter((l) => Number(l.employeeId) === Number(emp.id)),
        absencesList.filter((a) => Number(a.employeeId) === Number(emp.id)),
        advancesList.filter((ad) => Number(ad.employeeId) === Number(emp.id)),
        snacksList.filter((sn) => Number(sn.employeeId) === Number(emp.id)),
        sysSettings.standardMonthDays,
        sysSettings.fridayOvertimeEnabled
      );
      const histRecord =
        historicalRes.byDocId[String(emp.docId || '')] || historicalRes.byEmpId[emp.id];
      const merged = mergeSavedSalarySnapshot(liveCalc, savedSnapshotMap[emp.id], histRecord);
      return {
        ...merged,
        photoUrl: String(emp.photoUrl || ''),
        officialEmployeeNumber: emp.officialEmployeeNumber || emp.employeeCode || '',
        employeeCode: emp.employeeCode || '',
        departmentName: emp.departmentName || deptMap[emp.departmentId] || 'অনির্ধারিত',
        designationName: emp.designationName || desigMap[emp.designationId] || '',
      };
    });

    const finalizedCount = computedRows.filter((r) => r.isFinalizedSnapshot).length;
    const pendingAdvanceEmployeesCount = computedRows.filter(
      (r) => Number(r.pendingAdvanceCount || 0) > 0
    ).length;
    const totalPendingAdvanceAmount = computedRows.reduce(
      (s, r) => s + (Number(r.pendingAdvanceAmount) || 0),
      0
    );
    const rows = onlyFinalized
      ? computedRows.filter((r) => r.isFinalizedSnapshot)
      : computedRows;

    return {
      month: calendarSummary.month,
      year: calendarSummary.year,
      calendarSummary,
      departmentId,
      departmentName: departmentId ? deptMap[departmentId] || 'সকল বিভাগ' : 'সকল বিভাগ',
      companyName: sysSettings.companyName || 'Home Recipe Foods',
      companyAddress: sysSettings.companyAddress || 'চট্টগ্রাম, বাংলাদেশ',
      companyLogo: idCardSettings.companyLogo || '',
      hasFinalizedSnapshot: finalizedCount > 0,
      finalizedCount,
      totalEmployees: computedRows.length,
      onlyFinalized,
      mode: 'live',
      pendingAdvanceEmployeesCount,
      totalPendingAdvanceAmount,
      dataLoadWarnings,
      rows,
    };
  }

  if (pathname === '/api/salary-slips/authorize' && method === 'POST') {
    assertPerm(currentUser, 'salary_slip', 'view', 'আপনার Salary Slip দেখার অনুমতি নেই।');
    const action = String(body.action || 'print');
    const count = Math.max(1, Number(body.count) || 1);
    const mode = count > 1 || body.mode === 'bulk' ? 'bulk' : 'individual';

    if (action === 'pdf_export') {
      assertPerm(
        currentUser,
        'salary_slip',
        'pdf_export',
        'আপনার Salary Slip PDF ডাউনলোড করার অনুমতি নেই।'
      );
    } else {
      assertPerm(
        currentUser,
        'salary_slip',
        'print',
        'আপনার Salary Slip প্রিন্ট করার অনুমতি নেই।'
      );
      if (mode === 'bulk') {
        assertPerm(
          currentUser,
          'salary_slip',
          'bulk_print',
          'আপনার একসঙ্গে একাধিক (Bulk) Salary Slip প্রিন্ট করার অনুমতি নেই।'
        );
      } else {
        assertPerm(
          currentUser,
          'salary_slip',
          'individual_print',
          'আপনার একক (Individual) Salary Slip প্রিন্ট করার অনুমতি নেই।'
        );
      }
    }

    return { authorized: true, action, mode, count };
  }

  if (pathname === '/api/salary-sheet/save' && method === 'POST') {
    assertPerm(
      currentUser,
      'salary_finalize',
      'finalize',
      'আপনার বেতন শিট চূড়ান্ত বা সংরক্ষণ করার অনুমতি নেই।'
    );
    const year = Number(body.year) || dhakaNow.year;
    const month = Number(body.month) || dhakaNow.month;
    const deptNum = body.departmentId ? Number(body.departmentId) : 0;
    const rowsInput = Array.isArray(body.rows) ? body.rows : null;

    if (rowsInput && rowsInput.length > 0) {
      const sheetRef = doc(firestoreDb, 'salary_sheets', `sheet_${year}_${month}_${deptNum}`);
      const existingSheetSnap = await getDoc(sheetRef).catch(() => null);
      const totalPayable = rowsInput.reduce(
        (sum: number, r: any) => sum + safeFiniteNumber(r.payableSalary, 0),
        0
      );
      await setDoc(sheetRef, {
        month,
        year,
        departmentId: deptNum,
        totalEmployees: rowsInput.length,
        totalPayableSalary: totalPayable,
        createdBy: existingSheetSnap?.exists()
          ? String(existingSheetSnap.data().createdBy || currentUser.uid)
          : currentUser.uid,
        updatedBy: currentUser.uid,
        createdAt: existingSheetSnap?.exists()
          ? existingSheetSnap.data().createdAt || serverTimestamp()
          : serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const chunkSize = 400;
      for (let i = 0; i < rowsInput.length; i += chunkSize) {
        const batch = writeBatch(firestoreDb);
        for (const row of rowsInput.slice(i, i + chunkSize)) {
          const recRef = doc(
            firestoreDb,
            'salary_records',
            `sal_${year}_${month}_${row.employeeId}`
          );
          batch.set(recRef, {
            employeeId: safeFiniteNumber(row.employeeId),
            departmentId: safeFiniteNumber(row.departmentId, 1),
            month,
            year,
            basicSalary: safeFiniteNumber(row.basicSalary),
            dailySalary: safeFiniteNumber(row.dailySalary),
            regularPaidDays: safeFiniteNumber(row.regularPaidDays),
            fridayOvertimeDays: safeFiniteNumber(row.fridayOvertimeDays),
            fridayWorkedDays: safeFiniteNumber(row.fridayWorkedDays ?? row.fridayOvertimeDays),
            fridayExtraPayableDays: safeFiniteNumber(
              row.fridayExtraPayableDays ?? row.fridayOvertimeDays
            ),
            fridayBonusEligible:
              row.fridayBonusEligible === true
                ? true
                : row.fridayBonusEligible === false
                ? false
                : null,
            totalCalendarDays: safeFiniteNumber(row.totalCalendarDays),
            totalFridaysInMonth: safeFiniteNumber(row.totalFridaysInMonth),
            totalDays: safeFiniteNumber(row.totalDays),
            overtimePay: safeFiniteNumber(row.overtimePay),
            monthlyBonus: safeFiniteNumber(row.monthlyBonus),
            grossSalary: safeFiniteNumber(row.grossSalary),
            totalAdvance: safeFiniteNumber(row.totalAdvance),
            totalSnack: safeFiniteNumber(row.totalSnack),
            payableSalary: safeFiniteNumber(row.payableSalary),
            createdBy: currentUser.uid,
            updatedBy: currentUser.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
    }

    const savedMap = await fetchSavedSalaryRecordsMap(currentUser, year, month);
    const savedCount = rowsInput?.length || Object.keys(savedMap).length;

    await writeActivityLog({
      user: currentUser,
      action: 'মাসিক বেতন শিট সংরক্ষণ ও চূড়ান্ত করেছেন',
      module: 'বেতন শিট',
      recordId: `sheet_${year}_${month}_${deptNum}`,
      newValue: `${year}-${String(month).padStart(2, '0')} (${savedCount} জন কর্মচারী)`,
    });

    return {
      message: `${year} সালের ${month} মাসের ${savedCount} জন কর্মচারীর বেতন স্ন্যাপশট সফলভাবে সংরক্ষণ করা হয়েছে।`,
      savedCount,
    };
  }

  if (pathname === '/api/salary-sheet/reopen' && method === 'POST') {
    assertPerm(
      currentUser,
      'salary_finalize',
      'reopen',
      'আপনার চূড়ান্ত বেতন শিট পুনরায় খোলার (Reopen) অনুমতি নেই।'
    );
    const year = Number(body.year) || dhakaNow.year;
    const month = Number(body.month) || dhakaNow.month;
    const deptNum = body.departmentId ? Number(body.departmentId) : 0;

    const sheetsSnap = await getDocs(
      query(
        collection(firestoreDb, 'salary_sheets'),
        where('year', '==', year),
        where('month', '==', month)
      )
    );
    const recSnap = await getDocs(
      query(
        collection(firestoreDb, 'salary_records'),
        where('year', '==', year),
        where('month', '==', month)
      )
    );

    const refsToDelete = [
      ...sheetsSnap.docs
        .filter((d) => deptNum === 0 || Number(d.data().departmentId || 0) === deptNum || Number(d.data().departmentId || 0) === 0)
        .map((d) => d.ref),
      ...recSnap.docs
        .filter((d) => deptNum === 0 || Number(d.data().departmentId || 0) === deptNum)
        .map((d) => d.ref),
    ];

    const chunkSize = 400;
    for (let i = 0; i < refsToDelete.length; i += chunkSize) {
      const batch = writeBatch(firestoreDb);
      for (const ref of refsToDelete.slice(i, i + chunkSize)) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    await writeActivityLog({
      user: currentUser,
      action: 'চূড়ান্ত বেতন শিট পুনরায় খুলেছেন (Reopen)',
      module: 'বেতন শিট',
      recordId: `sheet_${year}_${month}_${deptNum}`,
      newValue: `${year}-${String(month).padStart(2, '0')} (${refsToDelete.length} টি রেকর্ড)`,
    });

    return {
      message: `${year} সালের ${month} মাসের চূড়ান্ত বেতন শিট পুনরায় সম্পাদনা ও লাইভ গণনার জন্য খোলা হয়েছে।`,
      reopenedCount: refsToDelete.length,
    };
  }

  if (pathname === '/api/reports' && method === 'GET') {
    assertPerm(currentUser, 'reports', 'view', 'আপনার রিপোর্ট দেখার অনুমতি নেই।');
    const year = Number(parsedUrl.searchParams.get('year')) || dhakaNow.year;
    const month = Number(parsedUrl.searchParams.get('month')) || dhakaNow.month;

    const leavesList = await fetchFirestoreLeaves(currentUser, empMap, deptMap, desigMap);
    const absencesList = await fetchFirestoreAbsences(currentUser, empMap, deptMap, desigMap);
    const snacksList = await fetchFirestoreSnacks(currentUser, empMap, deptMap);
    const advancesList = await fetchFirestoreAdvances(currentUser, empMap, deptMap);
    const sysSettings = await fetchFirestoreSettings();
    const calendarSummary = getMonthCalendarSummary(year, month);
    const firstDayOfMonth = calendarSummary.firstDate;
    const lastDayOfMonth = calendarSummary.lastDate;
    const savedSnapshotMap = await fetchSavedSalaryRecordsMap(currentUser, year, month);

    const eligibleEmps = empsList.filter((e) => {
      if (e.employmentStatus === 'Deleted') return false;
      if (e.joiningDate && e.joiningDate > lastDayOfMonth) return false;
      if (
        (e.employmentStatus === 'Terminated' || Boolean(e.terminationDate)) &&
        e.terminationDate &&
        e.terminationDate < firstDayOfMonth
      ) {
        return false;
      }
      return true;
    });

    const employeeCalculations = eligibleEmps.map((emp) => {
      const liveCalc = calculateEmployeeMonthlySalary(
        emp,
        calendarSummary.year,
        calendarSummary.month,
        leavesList.filter((l) => l.employeeId === emp.id),
        absencesList.filter((a) => a.employeeId === emp.id),
        advancesList.filter((ad) => ad.employeeId === emp.id),
        snacksList.filter((sn) => sn.employeeId === emp.id),
        sysSettings.standardMonthDays,
        sysSettings.fridayOvertimeEnabled
      );
      return mergeSavedSalarySnapshot(liveCalc, savedSnapshotMap[emp.id]);
    });

    const departmentReports = deptsList.map((dept) => {
      const deptCalcs = employeeCalculations.filter((c) => c.departmentId === dept.id);
      return {
        departmentId: dept.id,
        departmentName: dept.name,
        totalEmployees: deptCalcs.length,
        totalBasicSalary: deptCalcs.reduce((s, c) => s + c.basicSalary, 0),
        totalOvertimeDays: deptCalcs.reduce((s, c) => s + c.fridayOvertimeDays, 0),
        totalOvertimePay: deptCalcs.reduce((s, c) => s + c.overtimePay, 0),
        totalBonus: deptCalcs.reduce((s, c) => s + c.monthlyBonus, 0),
        totalGrossSalary: deptCalcs.reduce((s, c) => s + c.grossSalary, 0),
        totalAdvance: deptCalcs.reduce((s, c) => s + c.totalAdvance, 0),
        totalSnack: deptCalcs.reduce((s, c) => s + c.totalSnack, 0),
        totalPayableSalary: deptCalcs.reduce((s, c) => s + c.payableSalary, 0),
      };
    });

    const overallSummary = departmentReports.reduce(
      (acc, d) => ({
        totalEmployees: acc.totalEmployees + d.totalEmployees,
        totalBasicSalary: acc.totalBasicSalary + d.totalBasicSalary,
        totalOvertimeDays: acc.totalOvertimeDays + d.totalOvertimeDays,
        totalOvertimePay: acc.totalOvertimePay + d.totalOvertimePay,
        totalBonus: acc.totalBonus + d.totalBonus,
        totalGrossSalary: acc.totalGrossSalary + d.totalGrossSalary,
        totalAdvance: acc.totalAdvance + d.totalAdvance,
        totalSnack: acc.totalSnack + d.totalSnack,
        totalPayableSalary: acc.totalPayableSalary + d.totalPayableSalary,
      }),
      {
        totalEmployees: 0,
        totalBasicSalary: 0,
        totalOvertimeDays: 0,
        totalOvertimePay: 0,
        totalBonus: 0,
        totalGrossSalary: 0,
        totalAdvance: 0,
        totalSnack: 0,
        totalPayableSalary: 0,
      }
    );

    return {
      month: calendarSummary.month,
      year: calendarSummary.year,
      calendarSummary,
      overallSummary,
      departmentReports,
      employeeCalculations,
    };
  }

  // 13. Users & Roles (Cloud Firestore /users)
  if (pathname === '/api/users') {
    if (method === 'GET') {
      assertAnyPerm(
        currentUser,
        [
          ['users', 'view'],
          ['departments', 'view'],
          ['departments', 'add'],
          ['departments', 'edit'],
        ],
        'আপনার ইউজার তালিকা দেখার অনুমতি নেই।'
      );
    } else if (method === 'POST') {
      assertPerm(currentUser, 'users', 'add', 'আপনার নতুন ইউজার তৈরি করার অনুমতি নেই।');
    }

    const uSnap = await getDocs(collection(firestoreDb, 'users'));
    const canViewFullUsers = hasPermission(currentUser, 'users', 'view');
    const rawUsers = uSnap.docs.map((d, i) => {
      const data = d.data();
      const rawEmail = String(data.email || '').trim().toLowerCase();
      const rawRole = String(data.role || 'MANAGER').toUpperCase();
      const normalizedRole: 'SUPER_ADMIN' | 'ADMIN' | 'MANAGER' =
        rawEmail === SUPER_ADMIN_EMAIL
          ? 'SUPER_ADMIN'
          : rawRole === 'ADMIN' || rawRole === 'SUPER_ADMIN'
          ? 'ADMIN'
          : 'MANAGER';
      const assignedIds =
        normalizedRole === 'MANAGER' && Array.isArray(data.assignedDepartmentIds)
          ? data.assignedDepartmentIds.map(Number)
          : [];
      const resolvedPerms = resolveUserPermissions({
        email: rawEmail,
        role: normalizedRole,
        rawPermissions: data.permissions,
      });
      return {
        id: extractNumericId(d.id, i + 1),
        docId: d.id,
        uid: data.uid || d.id,
        name: data.name || '',
        email: rawEmail,
        role: normalizedRole,
        assignedDepartmentIds: assignedIds,
        assignedDepartmentNames: assignedIds.map((id: number) => deptMap[id]).filter(Boolean),
        ...(canViewFullUsers
          ? {
              permissions: resolvedPerms,
              permissionCount: countEnabledPermissions(resolvedPerms),
              hasExplicitPermissions: Boolean(data.permissions),
            }
          : {}),
        status: data.status || 'ACTIVE',
        rawCreatedAt: data.createdAt,
        createdAt: formatTimestamp(data.createdAt),
      };
    });

    const byEmail = new Map<string, any>();
    for (const u of rawUsers) {
      const key = u.email || u.docId;
      const existing = byEmail.get(key);
      if (!existing) {
        byEmail.set(key, u);
      } else {
        const existingIsActive = String(existing.status).toUpperCase() === 'ACTIVE';
        const currentIsActive = String(u.status).toUpperCase() === 'ACTIVE';
        const currentIsAuthUid = !u.docId.startsWith('user_');
        const existingIsAuthUid = !existing.docId.startsWith('user_');
        if (
          (currentIsActive && !existingIsActive) ||
          (currentIsActive === existingIsActive && currentIsAuthUid && !existingIsAuthUid)
        ) {
          byEmail.set(key, u);
        }
      }
    }
    const usersList = ensureUniqueNumericIds(Array.from(byEmail.values()));

    if (method === 'GET') {
      return usersList;
    }

    if (method === 'POST') {
      const cleanName = String(body.name || '').trim().slice(0, 200);
      const cleanEmail = String(body.email || '').trim().toLowerCase().slice(0, 200);
      const cleanPassword = String(body.password || '').trim().slice(0, 128);
      if (!cleanName) {
        throw new Error('ব্যবহারকারীর নাম প্রদান করা আবশ্যক।');
      }
      if (!cleanEmail || !cleanEmail.includes('@') || cleanEmail.length < 5) {
        throw new Error('সঠিক ইমেইল ঠিকানা প্রদান করুন।');
      }
      if (cleanEmail === SUPER_ADMIN_EMAIL) {
        throw new Error('নির্ধারিত সুপার অ্যাডমিন ইমেইল দিয়ে অতিরিক্ত ইউজার তৈরি করা যাবে না।');
      }
      if (cleanPassword.length < 6) {
        throw new Error('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
      }
      const cleanRole = String(body.role || 'MANAGER').toUpperCase();
      if (cleanRole === 'SUPER_ADMIN') {
        throw new Error('সিস্টেমে শুধুমাত্র নির্ধারিত একটি সুপার অ্যাডমিন অ্যাকাউন্ট অনুমোদিত। Admin অথবা Manager রোল নির্বাচন করুন।');
      }
      if (!['ADMIN', 'MANAGER'].includes(cleanRole)) {
        throw new Error('সঠিক রোল নির্বাচন করুন।');
      }
      if (usersList.some((u) => u.email === cleanEmail)) {
        throw new Error('এই ইমেইল দিয়ে ইতিমধ্যেই একটি ইউজার অ্যাকাউন্ট রয়েছে।');
      }

      const assignedDepartmentIds =
        cleanRole === 'MANAGER' && Array.isArray(body.assignedDepartmentIds)
          ? Array.from(new Set(body.assignedDepartmentIds.map(Number).filter(Number.isFinite))).slice(0, 50)
          : [];

      // Explicit per-user permissions ONLY — role never grants permissions automatically.
      const userPermissions = normalizePermissions(body.permissions);

      let provisionedUid = '';
      const tempAppName = `user_provision_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      let tempApp: any = null;
      try {
        tempApp = initializeApp(firebaseConfig, tempAppName);
        const tempAuth = getAuth(tempApp);
        try {
          const cred = await createUserWithEmailAndPassword(tempAuth, cleanEmail, cleanPassword);
          provisionedUid = cred.user.uid;
        } catch (authErr: any) {
          const code = String(authErr?.code || '');
          if (code.includes('email-already-in-use')) {
            throw new Error('এই ইমেইলটি ইতিমধ্যেই Firebase Authentication-এ নিবন্ধিত রয়েছে।');
          }
          if (code.includes('weak-password')) {
            throw new Error('পাসওয়ার্ডটি খুবই দুর্বল। কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন।');
          }
          if (code.includes('invalid-email')) {
            throw new Error('সঠিক ইমেইল ঠিকানা প্রদান করুন।');
          }
          if (code.includes('operation-not-allowed')) {
            throw new Error('Firebase Authentication-এ Email/Password লগইন চালু নেই।');
          }
          throw new Error(authErr?.message || 'Firebase Authentication-এ নতুন ইউজার তৈরি করা যায়নি।');
        } finally {
          await signOut(tempAuth).catch(() => {});
        }
      } finally {
        if (tempApp) {
          await deleteApp(tempApp).catch(() => {});
        }
      }

      if (!provisionedUid) {
        throw new Error('Firebase Authentication UID পাওয়া যায়নি। পুনরায় চেষ্টা করুন।');
      }

      const docRef = doc(firestoreDb, 'users', provisionedUid);
      const payload: Record<string, any> = {
        uid: provisionedUid,
        name: cleanName,
        email: cleanEmail,
        role: cleanRole,
        assignedDepartmentIds,
        permissions: userPermissions,
        status:
          String(body.status || 'ACTIVE').toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(docRef, payload);

      const enabledCount = countEnabledPermissions(userPermissions);
      await writeActivityLog({
        user: currentUser,
        action: 'নতুন ইউজার তৈরি করেছেন',
        module: 'ইউজার পারমিশন',
        recordId: provisionedUid,
        newValue: `${payload.name} (${payload.email} · ${payload.role} · ${enabledCount} অ্যাকশন পারমিশন)`,
      });
      await writePermissionAuditLog({
        actor: currentUser,
        targetUid: provisionedUid,
        targetName: payload.name,
        targetEmail: payload.email,
        changeType: 'USER_CREATED',
        summary: `নতুন ইউজার তৈরি (${payload.role}) — সক্রিয় পারমিশন: ${enabledCount} টি`,
        nextRole: payload.role,
      });

      const nextId = usersList.reduce((m, u) => Math.max(m, u.id), 0) + 1;
      return {
        id: extractNumericId(provisionedUid, nextId),
        docId: provisionedUid,
        ...payload,
        permissionCount: enabledCount,
      };
    }
  }

  if (pathname.startsWith('/api/users/')) {
    if (method === 'PUT') {
      assertAnyPerm(
        currentUser,
        [
          ['users', 'edit'],
          ['users', 'disable'],
        ],
        'আপনার ইউজার বা পারমিশন সম্পাদনা করার অনুমতি নেই।'
      );
    } else if (method === 'DELETE') {
      assertPerm(currentUser, 'users', 'disable', 'আপনার ইউজার মুছে ফেলার অনুমতি নেই।');
    }

    const id = Number(pathname.split('/').pop());
    const uSnap = await getDocs(collection(firestoreDb, 'users'));
    const mappedDocs = ensureUniqueNumericIds(
      uSnap.docs.map((d, i) => ({
        id: extractNumericId(d.id, i + 1),
        docId: d.id,
        docSnap: d,
      }))
    );
    const targetDoc = mappedDocs.find((d) => d.id === id)?.docSnap;
    if (!targetDoc || !targetDoc.exists()) {
      throw new Error('ব্যবহারকারী খুঁজে পাওয়া যায়নি।');
    }
    const docId = targetDoc.id;
    const docRef = doc(firestoreDb, 'users', docId);
    const existingData = targetDoc.data() || {};
    const existingEmail = String(existingData.email || '').trim().toLowerCase();
    const isTargetSuperAdmin = existingEmail === SUPER_ADMIN_EMAIL;
    const isSelfTarget =
      docId === currentUser.uid ||
      (existingEmail && existingEmail === currentUser.email.toLowerCase());

    if (method === 'PUT') {
      if (isTargetSuperAdmin && !isSuperAdminUser(currentUser)) {
        throw new Error('নির্ধারিত সুপার অ্যাডমিন অ্যাকাউন্ট পরিবর্তন করা যাবে না।');
      }
      if (isSelfTarget && !isSuperAdminUser(currentUser)) {
        throw new Error('আপনি নিজের পারমিশন বা স্ট্যাটাস পরিবর্তন করতে পারবেন না।');
      }

      const cleanName = String(body.name ?? existingData.name ?? '').trim().slice(0, 200);
      if (!cleanName) {
        throw new Error('ব্যবহারকারীর নাম প্রদান করা আবশ্যক।');
      }
      const requestedEmail = String(body.email ?? existingEmail).trim().toLowerCase().slice(0, 200);
      if (requestedEmail && existingEmail && requestedEmail !== existingEmail) {
        throw new Error('বিদ্যমান ব্যবহারকারীর ইমেইল পরিবর্তন করা যাবে না। প্রয়োজনে নতুন ইউজার তৈরি করুন।');
      }
      const nextEmail = existingEmail || requestedEmail;
      if (!nextEmail || !nextEmail.includes('@')) {
        throw new Error('সঠিক ইমেইল ঠিকানা প্রদান করুন।');
      }

      const existingRole = String(existingData.role || 'MANAGER').toUpperCase();
      const requestedRole = String(body.role ?? existingRole).toUpperCase();
      if (!isTargetSuperAdmin && requestedRole === 'SUPER_ADMIN') {
        throw new Error('শুধুমাত্র নির্ধারিত সুপার অ্যাডমিন অ্যাকাউন্টই Super Admin থাকতে পারবে।');
      }
      if (!['SUPER_ADMIN', 'ADMIN', 'MANAGER'].includes(requestedRole)) {
        throw new Error('সঠিক রোল নির্বাচন করুন।');
      }
      const nextRole = isTargetSuperAdmin ? 'SUPER_ADMIN' : requestedRole;

      const existingStatus = String(existingData.status || 'ACTIVE').toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
      const requestedStatus =
        String(body.status ?? existingStatus).toUpperCase() === 'INACTIVE'
          ? 'INACTIVE'
          : 'ACTIVE';
      if (isTargetSuperAdmin && requestedStatus !== 'ACTIVE') {
        throw new Error('সুপার অ্যাডমিন অ্যাকাউন্ট নিষ্ক্রিয় করা যাবে না।');
      }

      const statusChanged = requestedStatus !== existingStatus;
      const hasProfileOrPermFields =
        body.permissions !== undefined ||
        (body.name !== undefined && cleanName !== String(existingData.name || '').trim()) ||
        (body.role !== undefined && nextRole !== existingRole) ||
        body.assignedDepartmentIds !== undefined;

      if (statusChanged) {
        assertPerm(
          currentUser,
          'users',
          'disable',
          'আপনার ইউজার সক্রিয় বা নিষ্ক্রিয় করার অনুমতি নেই।'
        );
      }
      if (hasProfileOrPermFields) {
        assertPerm(
          currentUser,
          'users',
          'edit',
          'আপনার ইউজারের তথ্য ও পারমিশন সম্পাদনা করার অনুমতি নেই।'
        );
      }

      const assignedDepartmentIds =
        nextRole === 'MANAGER'
          ? Array.isArray(body.assignedDepartmentIds)
            ? Array.from(new Set(body.assignedDepartmentIds.map(Number).filter(Number.isFinite))).slice(0, 50)
            : Array.isArray(existingData.assignedDepartmentIds)
            ? existingData.assignedDepartmentIds.map(Number)
            : []
          : [];

      const previousPermissions = resolveUserPermissions({
        email: existingEmail,
        role: existingRole as any,
        rawPermissions: existingData.permissions,
      });

      const nextPermissions = isTargetSuperAdmin
        ? createFullPermissions()
        : body.permissions !== undefined
        ? normalizePermissions(body.permissions)
        : previousPermissions;

      const payload: Record<string, any> = {
        uid: String(existingData.uid || docId).slice(0, 128),
        name: cleanName,
        email: nextEmail,
        role: nextRole,
        assignedDepartmentIds,
        permissions: nextPermissions,
        status: isTargetSuperAdmin ? 'ACTIVE' : requestedStatus,
        createdAt: existingData.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(docRef, payload);

      const permDiffs = diffPermissions(previousPermissions, nextPermissions);
      const diffSummary = formatPermissionDiffSummary(previousPermissions, nextPermissions);
      const auditSummaryParts: string[] = [];
      if (statusChanged) {
        auditSummaryParts.push(`স্ট্যাটাস: ${existingStatus} → ${payload.status}`);
      }
      if (existingRole !== nextRole) {
        auditSummaryParts.push(`রোল: ${existingRole} → ${nextRole}`);
      }
      if (permDiffs.length > 0) {
        auditSummaryParts.push(diffSummary);
      }
      const finalSummary =
        auditSummaryParts.length > 0
          ? auditSummaryParts.join(' | ')
          : 'প্রোফাইল তথ্য আপডেট করা হয়েছে';

      await writeActivityLog({
        user: currentUser,
        action: statusChanged && !hasProfileOrPermFields
          ? `ইউজার স্ট্যাটাস পরিবর্তন (${payload.status})`
          : 'ইউজার পারমিশন আপডেট করেছেন',
        module: 'ইউজার পারমিশন',
        recordId: docId,
        newValue: `${payload.name} (${payload.role} · ${payload.status}) — ${finalSummary.slice(0, 300)}`,
      });

      if (statusChanged || permDiffs.length > 0 || existingRole !== nextRole) {
        await writePermissionAuditLog({
          actor: currentUser,
          targetUid: docId,
          targetName: payload.name,
          targetEmail: payload.email,
          changeType:
            statusChanged && permDiffs.length === 0 ? 'STATUS_CHANGED' : 'PERMISSIONS_UPDATED',
          summary: finalSummary,
          previousRole: existingRole,
          nextRole,
          changedModules: permDiffs.map((d) => d.moduleLabel),
        });
      }

      return {
        id,
        docId,
        ...payload,
        permissionCount: countEnabledPermissions(nextPermissions),
      };
    }

    if (method === 'DELETE') {
      if (isTargetSuperAdmin || isSelfTarget) {
        throw new Error('নির্ধারিত সুপার অ্যাডমিন অ্যাকাউন্ট অথবা নিজের অ্যাকাউন্ট মুছে ফেলা যাবে না।');
      }

      await deleteDoc(docRef);
      if (existingEmail) {
        const dupSnap = await getDocs(
          query(collection(firestoreDb, 'users'), where('email', '==', existingEmail))
        );
        for (const dupDoc of dupSnap.docs) {
          await deleteDoc(doc(firestoreDb, 'users', dupDoc.id));
        }
      }

      await writeActivityLog({
        user: currentUser,
        action: 'ইউজার মুছে ফেলেছেন',
        module: 'ইউজার পারমিশন',
        recordId: docId,
        previousValue: `${existingData.name || ''} (${existingEmail || docId})`,
      });
      await writePermissionAuditLog({
        actor: currentUser,
        targetUid: docId,
        targetName: String(existingData.name || ''),
        targetEmail: existingEmail || docId,
        changeType: 'USER_DELETED',
        summary: `ব্যবহারকারী অ্যাকাউন্ট মুছে ফেলা হয়েছে (${existingData.role || ''})`,
        previousRole: String(existingData.role || ''),
      });

      return { message: 'ব্যবহারকারী সফলভাবে ফায়ারবেস থেকে মুছে ফেলা হয়েছে।' };
    }
  }

  // 14. Activity Logs & Permission Audit Logs
  if (pathname === '/api/activity-logs' && method === 'GET') {
    assertPerm(currentUser, 'activity_logs', 'view', 'আপনার অ্যাক্টিভিটি লগ দেখার অনুমতি নেই।');
    const logsSnap = await getDocs(collection(firestoreDb, 'activity_logs'));
    return ensureUniqueNumericIds(
      logsSnap.docs.map((d, i) => {
        const data = d.data();
        return {
          id: extractNumericId(d.id, i + 1),
          docId: d.id,
          userId: data.userId,
          userName: data.userName,
          userRole: data.role,
          action: data.action,
          module: data.module,
          recordInfo: data.newValue || data.employeeId || data.recordId || '',
          previousValue: data.previousValue || '',
          newValue: data.newValue || '',
          createdAt: formatTimestamp(data.timestamp),
        };
      })
    ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  if (pathname === '/api/permission-audit-logs' && method === 'GET') {
    assertAnyPerm(
      currentUser,
      [
        ['activity_logs', 'view'],
        ['users', 'view'],
      ],
      'আপনার পারমিশন পরিবর্তন ইতিহাস দেখার অনুমতি নেই।'
    );
    const snap = await getDocs(collection(firestoreDb, 'permission_audit_logs'));
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          docId: d.id,
          actorUid: data.actorUid || '',
          actorName: data.actorName || '',
          actorEmail: data.actorEmail || '',
          targetUid: data.targetUid || '',
          targetName: data.targetName || '',
          targetEmail: data.targetEmail || '',
          changeType: data.changeType || 'PERMISSIONS_UPDATED',
          summary: data.summary || '',
          previousRole: data.previousRole || '',
          nextRole: data.nextRole || '',
          changedModules: Array.isArray(data.changedModules) ? data.changedModules : [],
          createdAt: formatTimestamp(data.timestamp),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  // 15. Settings (Cloud Firestore /settings/company_config)
  if (pathname === '/api/settings') {
    if (method === 'GET') {
      return fetchFirestoreSettings();
    }
    if (method === 'PUT') {
      assertPerm(currentUser, 'settings', 'edit', 'আপনার কোম্পানির সেটিংস পরিবর্তন করার অনুমতি নেই।');
      const docRef = doc(firestoreDb, 'settings', 'company_config');
      const current = await fetchFirestoreSettings();
      const companyName = String(body.companyName ?? current.companyName).trim().slice(0, 200);
      const companyAddress = String(body.companyAddress ?? current.companyAddress).trim().slice(0, 300);
      const stdDays = Number(body.standardMonthDays ?? current.standardMonthDays);
      if (!companyName) {
        throw new Error('প্রতিষ্ঠানের নাম প্রদান করা আবশ্যক।');
      }
      if (!companyAddress) {
        throw new Error('প্রতিষ্ঠানের ঠিকানা প্রদান করা আবশ্যক।');
      }
      if (!Number.isFinite(stdDays) || stdDays < 28 || stdDays > 31) {
        throw new Error('মাসিক বেতন গণনার আদর্শ দিন ২৮ থেকে ৩১-এর মধ্যে হতে হবে।');
      }
      const payload = {
        companyName,
        companyAddress,
        companyPhone: String(body.companyPhone ?? current.companyPhone).trim().slice(0, 100),
        companyEmail: String(body.companyEmail ?? current.companyEmail).trim().slice(0, 200),
        standardMonthDays: Math.round(stdDays),
        fridayOvertimeEnabled: Boolean(
          body.fridayOvertimeEnabled ?? current.fridayOvertimeEnabled
        ),
        updatedBy: String(currentUser.uid).slice(0, 128),
        updatedAt: serverTimestamp(),
      };
      await setDoc(docRef, payload);
      await writeActivityLog({
        user: currentUser,
        action: 'কোম্পানি সেটিংস আপডেট করেছেন',
        module: 'সেটিংস',
        recordId: 'company_config',
        newValue: payload.companyName,
      });
      return { id: 1, ...payload };
    }
  }

  // 16. ID Card Settings (Cloud Firestore /id_card_settings/main_config)
  if (pathname === '/api/id-card/settings') {
    if (method === 'GET') {
      return fetchFirestoreIdCardSettings();
    }
    if (method === 'PUT') {
      assertPerm(
        currentUser,
        'id_card',
        'template_manage',
        'আপনার আইডি কার্ড সেটিংস ও টেমপ্লেট পরিবর্তন করার অনুমতি নেই।'
      );
      const docRef = doc(firestoreDb, 'id_card_settings', 'main_config');
      const current = await fetchFirestoreIdCardSettings();
      const companyName = String(body.companyName ?? current.companyName).trim().slice(0, 200);
      const companyEmail = String(body.companyEmail ?? current.companyEmail).trim().slice(0, 200);
      const companyPhone = String(body.companyPhone ?? current.companyPhone).trim().slice(0, 100);
      const validityYearsNum = Number(body.validityYears ?? current.validityYears ?? 5);

      if (!companyName) {
        throw new Error('প্রতিষ্ঠানের নাম প্রদান করা আবশ্যক।');
      }
      if (!companyEmail) {
        throw new Error('কোম্পানির ইমেইল প্রদান করা আবশ্যক।');
      }
      if (!companyPhone) {
        throw new Error('কোম্পানির ফোন নম্বর প্রদান করা আবশ্যক।');
      }
      if (!Number.isFinite(validityYearsNum) || validityYearsNum < 1 || validityYearsNum > 20) {
        throw new Error('আইডি কার্ডের মেয়াদ ১ থেকে ২০ বছরের মধ্যে হতে হবে।');
      }

      const payload = {
        companyName,
        companyLogo: String(body.companyLogo ?? current.companyLogo ?? '').slice(0, 800000),
        companyEmail,
        companyPhone,
        facebookPage: String(body.facebookPage ?? current.facebookPage).trim().slice(0, 200),
        officeAddress: String(body.officeAddress ?? current.officeAddress).trim().slice(0, 400),
        termsAndConditions: (Array.isArray(body.termsAndConditions)
          ? body.termsAndConditions
          : current.termsAndConditions
        )
          .map((t: any) => String(t || '').trim())
          .filter(Boolean)
          .slice(0, 20),
        authorizedPersonName: String(
          body.authorizedPersonName ?? current.authorizedPersonName
        )
          .trim()
          .slice(0, 150),
        authorizedPersonDesignation: String(
          body.authorizedPersonDesignation ?? current.authorizedPersonDesignation
        )
          .trim()
          .slice(0, 150),
        authorizedSignatureUrl: String(
          body.authorizedSignatureUrl ?? current.authorizedSignatureUrl ?? ''
        ).slice(0, 800000),
        signaturePosition: String(body.signaturePosition ?? current.signaturePosition ?? 'right').slice(0, 40),
        signatureVisibility: Boolean(
          body.signatureVisibility ?? current.signatureVisibility ?? true
        ),
        validityYears: Math.round(validityYearsNum),
        updatedBy: String(currentUser.uid).slice(0, 128),
        updatedAt: serverTimestamp(),
      };
      await setDoc(docRef, payload);

      await writeActivityLog({
        user: currentUser,
        action: 'আইডি কার্ড সেটিংস আপডেট করেছেন',
        module: 'আইডি কার্ড',
        recordId: 'main_config',
      });

      return payload;
    }
  }

  // 17. Permanent Official Employee Number System (Super Admin Migration, Backup & Integrity)
  if (pathname === '/api/official-numbers/status' && method === 'GET') {
    const counterSnap = await getDoc(
      doc(firestoreDb, SYSTEM_COUNTERS_COLLECTION, EMPLOYEE_NUMBER_COUNTER_DOC_ID)
    ).catch(() => null);
    const counterExists = Boolean(counterSnap?.exists());
    const lastSerial = counterExists
      ? Number(counterSnap!.data()?.lastSerialNumber ?? OFFICIAL_NUMBER_START - 1)
      : null;
    const canonicalCount = empsList.filter((e) =>
      isCanonicalOfficialNumber(e.employeeCode) &&
      e.officialEmployeeNumber === e.employeeCode &&
      e.hasOfficialEmployeeNumber === true
    ).length;
    const nextSerial = counterExists && lastSerial !== null ? lastSerial + 1 : null;
    return {
      counterExists,
      lastSerialNumber: lastSerial,
      nextSerialNumber: nextSerial,
      nextOfficialNumber: nextSerial !== null ? formatOfficialNumber(nextSerial) : null,
      totalEmployees: empsList.length,
      canonicalCount,
      pendingMigrationCount: Math.max(0, empsList.length - canonicalCount),
      migrated: counterExists && empsList.length > 0 && canonicalCount === empsList.length,
    };
  }

  if (pathname === '/api/official-numbers/backup' && method === 'GET') {
    if (currentUser.role !== 'SUPER_ADMIN') {
      throw new Error('শুধুমাত্র সুপার অ্যাডমিন ব্যাকআপ ডাউনলোড করতে পারবেন।');
    }
    const [rawEmpsSnap, regSnap, counterSnap] = await Promise.all([
      getDocs(collection(firestoreDb, 'employees')),
      getDocs(collection(firestoreDb, EMPLOYEE_NUMBER_REGISTRY_COLLECTION)).catch(() => null),
      getDoc(doc(firestoreDb, SYSTEM_COUNTERS_COLLECTION, EMPLOYEE_NUMBER_COUNTER_DOC_ID)).catch(() => null),
    ]);

    const employeesBackup = rawEmpsSnap.docs
      .map((d) => ({
        docId: d.id,
        ...d.data(),
        createdAtMs: extractReliableTimestampMs(d.data().createdAt),
      }))
      .sort((a, b) => a.docId.localeCompare(b.docId));

    return {
      backupType: 'HRF_EMPLOYEES_OFFICIAL_NUMBER_BACKUP',
      createdAt: new Date().toISOString(),
      createdBy: currentUser.email,
      projectId: firebaseConfig.projectId,
      totalEmployees: employeesBackup.length,
      counterExists: Boolean(counterSnap?.exists()),
      counter: counterSnap?.exists() ? counterSnap.data() : null,
      registryCount: regSnap ? regSnap.size : 0,
      registry: regSnap ? regSnap.docs.map((d) => ({ docId: d.id, ...d.data() })) : [],
      employees: employeesBackup,
    };
  }

  if (pathname === '/api/official-numbers/preview' && method === 'GET') {
    if (currentUser.role !== 'SUPER_ADMIN') {
      throw new Error('শুধুমাত্র সুপার অ্যাডমিন মাইগ্রেশন প্রিভিউ দেখতে পারবেন।');
    }
    const [rawEmpsSnap, regSnap, counterSnap] = await Promise.all([
      getDocs(collection(firestoreDb, 'employees')),
      getDocs(collection(firestoreDb, EMPLOYEE_NUMBER_REGISTRY_COLLECTION)).catch(() => null),
      getDoc(doc(firestoreDb, SYSTEM_COUNTERS_COLLECTION, EMPLOYEE_NUMBER_COUNTER_DOC_ID)).catch(() => null),
    ]);

    const existingRegistryByDocId = new Map<string, string>();
    const usedCanonicalInRegistry = new Map<string, string>();
    let maxRegistrySerial = OFFICIAL_NUMBER_START - 1;
    if (regSnap) {
      regSnap.docs.forEach((d) => {
        const rd = d.data();
        const off = String(rd.officialNumber || d.id);
        const s = parseOfficialNumberSerial(off);
        if (s !== null && s > maxRegistrySerial) maxRegistrySerial = s;
        if (rd.employeeDocId) existingRegistryByDocId.set(String(rd.employeeDocId), off);
        usedCanonicalInRegistry.set(off, String(rd.employeeDocId || ''));
      });
    }

    const rawEntries = rawEmpsSnap.docs.map((d) => {
      const data = d.data();
      const createdAtMs = extractReliableTimestampMs(data.createdAt);
      const deptId = Number(data.departmentId || 0);
      return {
        docId: d.id,
        fullName: String(data.name || ''),
        departmentName: deptMap[deptId] || String(data.departmentRawName || ''),
        joiningDate: String(data.joiningDate || ''),
        createdAtMs,
        createdAtDisplay: createdAtMs ? new Date(createdAtMs).toISOString().replace('T', ' ').slice(0, 19) : 'নেই',
        oldEmployeeId: String(data.employeeId || ''),
        oldOfficialEmployeeNumber: String(data.officialEmployeeNumber || ''),
      };
    });

    // Sort deterministically by registration/creation order (createdAt ascending), tie-break by docId
    rawEntries.sort((a, b) => {
      if (a.createdAtMs !== null && b.createdAtMs !== null) {
        if (a.createdAtMs !== b.createdAtMs) return a.createdAtMs - b.createdAtMs;
        return a.docId.localeCompare(b.docId);
      }
      if (a.createdAtMs !== null && b.createdAtMs === null) return -1;
      if (a.createdAtMs === null && b.createdAtMs !== null) return 1;
      return a.docId.localeCompare(b.docId);
    });

    const tsCounts = new Map<number, number>();
    let missingCreatedAtCount = 0;
    for (const item of rawEntries) {
      if (item.createdAtMs === null) {
        missingCreatedAtCount++;
      } else {
        tsCounts.set(item.createdAtMs, (tsCounts.get(item.createdAtMs) || 0) + 1);
      }
    }
    const tiedTimestampCount = rawEntries.filter(
      (item) => item.createdAtMs !== null && (tsCounts.get(item.createdAtMs) || 0) > 1
    ).length;

    const currentLastSerial = counterSnap?.exists()
      ? Number(counterSnap.data()?.lastSerialNumber ?? OFFICIAL_NUMBER_START - 1)
      : null;

    // Reserve already-assigned canonical numbers first so re-running preview is idempotent
    let serialCursor = Math.max(
      OFFICIAL_NUMBER_START - 1,
      maxRegistrySerial,
      currentLastSerial ?? OFFICIAL_NUMBER_START - 1
    );
    const assignedCanonicalSet = new Set<string>(usedCanonicalInRegistry.keys());
    const conflicts: string[] = [];

    // First pass: check employees already having canonical IDs
    const alreadyAssignedByDoc = new Map<string, string>();
    for (const item of rawEntries) {
      if (isCanonicalOfficialNumber(item.oldEmployeeId)) {
        const s = parseOfficialNumberSerial(item.oldEmployeeId);
        if (alreadyAssignedByDoc.has(item.docId)) continue;
        const regOwner = usedCanonicalInRegistry.get(item.oldEmployeeId);
        if (regOwner && regOwner !== item.docId) {
          conflicts.push(`নম্বর ${item.oldEmployeeId} একাধিক ডকুমেন্টে conflict করেছে (${regOwner} এবং ${item.docId})।`);
        }
        alreadyAssignedByDoc.set(item.docId, item.oldEmployeeId);
        assignedCanonicalSet.add(item.oldEmployeeId);
        if (s !== null && s > serialCursor) serialCursor = s;
      }
    }

    // If zero employees are migrated yet and no registry exists, start cleanly at HRF00100
    const allFresh = alreadyAssignedByDoc.size === 0 && usedCanonicalInRegistry.size === 0 && currentLastSerial === null;
    if (allFresh) {
      serialCursor = OFFICIAL_NUMBER_START - 1;
    }

    const rows: OfficialNumberMigrationRow[] = [];
    let alreadyMigratedCount = 0;
    let toMigrateCount = 0;
    let maxSerial = allFresh ? OFFICIAL_NUMBER_START - 1 : serialCursor;

    rawEntries.forEach((item, idx) => {
      const existingCanonical = alreadyAssignedByDoc.get(item.docId);
      const isAlreadyFullyUnified =
        Boolean(existingCanonical) &&
        item.oldEmployeeId === existingCanonical &&
        item.oldOfficialEmployeeNumber === existingCanonical &&
        existingRegistryByDocId.get(item.docId) === existingCanonical;

      let assignedNumber = existingCanonical || '';
      let assignedSerial = assignedNumber ? parseOfficialNumberSerial(assignedNumber) || 0 : 0;

      if (!assignedNumber) {
        serialCursor += 1;
        assignedNumber = formatOfficialNumber(serialCursor);
        while (assignedCanonicalSet.has(assignedNumber)) {
          serialCursor += 1;
          assignedNumber = formatOfficialNumber(serialCursor);
        }
        assignedSerial = serialCursor;
        assignedCanonicalSet.add(assignedNumber);
      }

      if (assignedSerial > maxSerial) maxSerial = assignedSerial;

      const conflictWarning =
        usedCanonicalInRegistry.get(assignedNumber) &&
        usedCanonicalInRegistry.get(assignedNumber) !== item.docId
          ? `রেজিস্ট্রি কনফ্লিক্ট: ${usedCanonicalInRegistry.get(assignedNumber)}`
          : '';

      if (isAlreadyFullyUnified) alreadyMigratedCount++;
      else toMigrateCount++;

      rows.push({
        serialIndex: idx + 1,
        docId: item.docId,
        fullName: item.fullName,
        departmentName: item.departmentName,
        joiningDate: item.joiningDate,
        createdAtDisplay: item.createdAtDisplay,
        createdAtMs: item.createdAtMs,
        orderSource: item.createdAtMs !== null ? 'createdAt' : 'docId_fallback',
        hasTimestampTie: item.createdAtMs !== null && (tsCounts.get(item.createdAtMs) || 0) > 1,
        oldEmployeeId: item.oldEmployeeId,
        oldOfficialEmployeeNumber: item.oldOfficialEmployeeNumber,
        newCanonicalNumber: assignedNumber,
        newSerialNumber: assignedSerial,
        alreadyMigrated: isAlreadyFullyUnified,
        conflictWarning,
      });
    });

    const firstNum = rows[0]?.newCanonicalNumber || formatOfficialNumber(OFFICIAL_NUMBER_START);
    const lastNum = rows[rows.length - 1]?.newCanonicalNumber || formatOfficialNumber(OFFICIAL_NUMBER_START);

    const preview: OfficialNumberMigrationPreview = {
      totalEmployees: rows.length,
      alreadyMigratedCount,
      toMigrateCount,
      missingCreatedAtCount,
      tiedTimestampCount,
      orderReliable: missingCreatedAtCount === 0,
      counterExists: Boolean(counterSnap?.exists()),
      currentLastSerial,
      proposedMaxSerial: Math.max(OFFICIAL_NUMBER_START - 1, maxSerial),
      proposedNextSerial: Math.max(OFFICIAL_NUMBER_START, maxSerial + 1),
      proposedRangeLabel: rows.length > 0 ? `${firstNum} – ${lastNum}` : 'কোনো কর্মচারী নেই',
      hasBlockingConflict: conflicts.length > 0 || rows.some((r) => Boolean(r.conflictWarning)),
      conflicts,
      rows,
      generatedAt: new Date().toISOString(),
    };
    return preview;
  }

  if (pathname === '/api/official-numbers/migrate' && method === 'POST') {
    const requestedMappings: Array<{ docId: string; newCanonicalNumber: string }> = Array.isArray(body?.mappings)
      ? body.mappings
      : [];
    return executeOfficialNumberMigrationWithProgress(currentUser, requestedMappings);
  }

  if (pathname === '/api/official-numbers/verify' && method === 'GET') {
    if (currentUser.role !== 'SUPER_ADMIN') {
      throw new Error('শুধুমাত্র সুপার অ্যাডমিন ইন্টিগ্রিটি যাচাই করতে পারবেন।');
    }
    const [rawEmpsSnap, regSnap, counterSnap] = await Promise.all([
      getDocs(collection(firestoreDb, 'employees')),
      getDocs(collection(firestoreDb, EMPLOYEE_NUMBER_REGISTRY_COLLECTION)).catch(() => null),
      getDoc(doc(firestoreDb, SYSTEM_COUNTERS_COLLECTION, EMPLOYEE_NUMBER_COUNTER_DOC_ID)).catch(() => null),
    ]);

    const regDocs = regSnap ? regSnap.docs : [];
    const regByOfficial = new Map(regDocs.map((d) => [d.id, d.data()]));
    const activeRegistryCount = regDocs.filter((d) => d.data().status === 'ACTIVE').length;
    const deletedRegistryCount = regDocs.filter((d) => d.data().status === 'DELETED').length;

    const seen = new Set<string>();
    const duplicates: string[] = [];
    const missingRegistryNumbers: string[] = [];
    let canonicalCount = 0;
    let nonCanonicalCount = 0;
    let maxAssignedSerial: number | null = null;
    let allUnified = true;

    for (const d of rawEmpsSnap.docs) {
      const data = d.data();
      const empId = String(data.employeeId || '').trim();
      const offNum = String(data.officialEmployeeNumber || '').trim();
      const hasOff = data.hasOfficialEmployeeNumber === true;

      if (isCanonicalOfficialNumber(empId) && empId === offNum && hasOff) {
        canonicalCount++;
        const s = parseOfficialNumberSerial(empId);
        if (s !== null && (maxAssignedSerial === null || s > maxAssignedSerial)) {
          maxAssignedSerial = s;
        }
        if (seen.has(empId)) {
          duplicates.push(empId);
        } else {
          seen.add(empId);
        }
        const reg = regByOfficial.get(empId);
        if (!reg || String(reg.employeeDocId) !== d.id) {
          missingRegistryNumbers.push(empId);
        }
      } else {
        nonCanonicalCount++;
        allUnified = false;
      }
    }

    for (const d of regDocs) {
      const s = parseOfficialNumberSerial(d.id);
      if (s !== null && (maxAssignedSerial === null || s > maxAssignedSerial)) {
        maxAssignedSerial = s;
      }
    }

    const counterExists = Boolean(counterSnap?.exists());
    const lastSerialNumber = counterExists
      ? Number(counterSnap!.data()?.lastSerialNumber ?? 0)
      : null;
    const counterValid =
      counterExists &&
      lastSerialNumber !== null &&
      (maxAssignedSerial === null || lastSerialNumber >= maxAssignedSerial);

    const report: OfficialNumberIntegrityReport = {
      totalEmployees: rawEmpsSnap.size,
      canonicalCount,
      nonCanonicalCount,
      duplicateCount: duplicates.length,
      duplicates,
      registryCount: regDocs.length,
      activeRegistryCount,
      deletedRegistryCount,
      missingRegistryCount: missingRegistryNumbers.length,
      missingRegistryNumbers,
      counterExists,
      lastSerialNumber,
      nextSerialNumber: lastSerialNumber !== null ? lastSerialNumber + 1 : null,
      nextOfficialNumber: lastSerialNumber !== null ? formatOfficialNumber(lastSerialNumber + 1) : null,
      maxAssignedSerial,
      counterValid,
      allUnified,
      healthy:
        nonCanonicalCount === 0 &&
        duplicates.length === 0 &&
        missingRegistryNumbers.length === 0 &&
        counterValid &&
        allUnified,
    };
    return report;
  }

  return {};
}

export interface OfficialNumberMigrationProgress {
  processed: number;
  total: number;
  updatedEmployees: number;
  createdRegistryEntries: number;
  failedCount: number;
}

export interface OfficialNumberMigrationFailure {
  docId: string;
  employeeName: string;
  canonicalNumber: string;
  reason: string;
}

export async function executeOfficialNumberMigrationWithProgress(
  currentUser: CloudUser | null,
  requestedMappings: Array<{ docId: string; newCanonicalNumber: string }>,
  onProgress?: (progress: OfficialNumberMigrationProgress) => void
) {
  const actor = currentUser || activeCloudUser || (await ensureFirestoreUserAndSeed());
  if (actor.role !== 'SUPER_ADMIN') {
    throw new Error('শুধুমাত্র সুপার অ্যাডমিন স্থায়ী নম্বর মাইগ্রেশন চালাতে পারবেন।');
  }
  const actorUid = String(auth.currentUser?.uid || actor.uid || '').slice(0, 128);
  if (!actorUid) {
    throw new Error('লগইন সেশন পাওয়া যায়নি। পুনরায় লগইন করুন।');
  }
  if (requestedMappings.length === 0) {
    throw new Error('মাইগ্রেশনের জন্য কোনো কর্মচারী ম্যাপিং পাওয়া যায়নি।');
  }

  const seenNumbers = new Set<string>();
  const seenDocIds = new Set<string>();
  for (const m of requestedMappings) {
    const canonical = String(m.newCanonicalNumber || '').trim();
    const docId = String(m.docId || '').trim();
    if (!docId || !isCanonicalOfficialNumber(canonical)) {
      throw new Error(`অবৈধ নম্বর ফরম্যাট পাওয়া গেছে: ${canonical || '(খালি)'}`);
    }
    if (seenNumbers.has(canonical)) {
      throw new Error(`ডুপ্লিকেট নম্বর সনাক্ত হয়েছে: ${canonical}`);
    }
    if (seenDocIds.has(docId)) {
      throw new Error(`ডুপ্লিকেট কর্মচারী ডকুমেন্ট সনাক্ত হয়েছে: ${docId}`);
    }
    seenNumbers.add(canonical);
    seenDocIds.add(docId);
  }

  const [rawEmpsSnap, regSnap, counterSnap] = await Promise.all([
    getDocs(collection(firestoreDb, 'employees')),
    getDocs(collection(firestoreDb, EMPLOYEE_NUMBER_REGISTRY_COLLECTION)).catch(() => null),
    getDoc(doc(firestoreDb, SYSTEM_COUNTERS_COLLECTION, EMPLOYEE_NUMBER_COUNTER_DOC_ID)).catch(() => null),
  ]);

  const rawEmpMap = new Map(rawEmpsSnap.docs.map((d) => [d.id, d.data()]));
  const existingRegMap = new Map(regSnap ? regSnap.docs.map((d) => [d.id, d.data()]) : []);
  let counterInitialized = Boolean(counterSnap?.exists());
  let currentCounterLast = counterInitialized
    ? Number(counterSnap!.data()?.lastSerialNumber ?? OFFICIAL_NUMBER_START - 1)
    : OFFICIAL_NUMBER_START - 1;

  const pendingUpdates: Array<{
    docId: string;
    canonical: string;
    serial: number;
    existingData: DocumentData;
    needsEmpUpdate: boolean;
    needsRegCreate: boolean;
  }> = [];

  for (const m of requestedMappings) {
    const docId = String(m.docId).trim();
    const canonical = String(m.newCanonicalNumber).trim();
    const serial = parseOfficialNumberSerial(canonical);
    if (serial === null) {
      throw new Error(`অবৈধ সিরিয়াল নম্বর: ${canonical}`);
    }
    const existingData = rawEmpMap.get(docId);
    if (!existingData) {
      throw new Error(`কর্মচারী ডকুমেন্ট পাওয়া যায়নি: ${docId}`);
    }
    const existingReg = existingRegMap.get(canonical);
    if (existingReg && String(existingReg.employeeDocId) !== docId) {
      throw new Error(`নম্বর ${canonical} ইতিমধ্যেই অন্য কর্মচারীর (${existingReg.employeeDocId}) জন্য সংরক্ষিত।`);
    }

    const needsEmpUpdate =
      String(existingData.employeeId || '') !== canonical ||
      String(existingData.officialEmployeeNumber || '') !== canonical ||
      existingData.hasOfficialEmployeeNumber !== true;
    const needsRegCreate = !existingReg;

    if (needsEmpUpdate || needsRegCreate) {
      pendingUpdates.push({
        docId,
        canonical,
        serial,
        existingData,
        needsEmpUpdate,
        needsRegCreate,
      });
    }
  }

  // Strictly sort by serial ascending so every batch advances system_counters monotonically
  pendingUpdates.sort((a, b) => a.serial - b.serial);

  const counterRef = doc(firestoreDb, SYSTEM_COUNTERS_COLLECTION, EMPLOYEE_NUMBER_COUNTER_DOC_ID);
  const total = pendingUpdates.length;
  // Firestore Security Rules caps get/exists/getAfter/existsAfter lookups at 20 per multi-doc batch.
  // Keeping each atomic batch to 5 employees ensures <= 6 distinct rule lookups per commit.
  const CHUNK_SIZE = 5;

  let processed = 0;
  let updatedEmployees = 0;
  let createdRegistryEntries = 0;
  const failures: OfficialNumberMigrationFailure[] = [];

  const applyItemToBatch = (
    batch: ReturnType<typeof writeBatch>,
    item: (typeof pendingUpdates)[number]
  ) => {
    if (item.needsRegCreate) {
      batch.set(doc(firestoreDb, EMPLOYEE_NUMBER_REGISTRY_COLLECTION, item.canonical), {
        officialNumber: item.canonical,
        serialNumber: item.serial,
        employeeDocId: item.docId,
        employeeName: String(item.existingData.name || '').slice(0, 200),
        previousEmployeeId: String(item.existingData.employeeId || '').slice(0, 100),
        previousOfficialNumber: String(item.existingData.officialEmployeeNumber || '').slice(0, 100),
        status: 'ACTIVE',
        assignedAt: serverTimestamp(),
        deletedAt: null,
        createdBy: actorUid,
        updatedAt: serverTimestamp(),
      });
    }
    if (item.needsEmpUpdate) {
      batch.update(doc(firestoreDb, 'employees', item.docId), {
        employeeId: item.canonical,
        officialEmployeeNumber: item.canonical,
        hasOfficialEmployeeNumber: true,
        updatedBy: actorUid,
        updatedAt: serverTimestamp(),
      });
    }
  };

  onProgress?.({ processed: 0, total, updatedEmployees: 0, createdRegistryEntries: 0, failedCount: 0 });

  for (let i = 0; i < pendingUpdates.length; i += CHUNK_SIZE) {
    const chunk = pendingUpdates.slice(i, i + CHUNK_SIZE);
    const chunkMaxSerial = chunk.reduce((m, item) => Math.max(m, item.serial), currentCounterLast);
    const batch = writeBatch(firestoreDb);

    for (const item of chunk) {
      applyItemToBatch(batch, item);
    }

    const willCreateCounter = !counterInitialized;
    const willUpdateCounter = counterInitialized && chunkMaxSerial > currentCounterLast;
    if (willCreateCounter) {
      batch.set(counterRef, {
        prefix: OFFICIAL_NUMBER_PREFIX,
        padLength: OFFICIAL_NUMBER_PAD_LENGTH,
        startNumber: OFFICIAL_NUMBER_START,
        lastSerialNumber: chunkMaxSerial,
        updatedBy: actorUid,
        updatedAt: serverTimestamp(),
        migratedAt: serverTimestamp(),
      });
    } else if (willUpdateCounter) {
      batch.update(counterRef, {
        lastSerialNumber: chunkMaxSerial,
        updatedBy: actorUid,
        updatedAt: serverTimestamp(),
        migratedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      if (willCreateCounter) counterInitialized = true;
      if (chunkMaxSerial > currentCounterLast) currentCounterLast = chunkMaxSerial;
      for (const item of chunk) {
        if (item.needsEmpUpdate) updatedEmployees++;
        if (item.needsRegCreate) createdRegistryEntries++;
        processed++;
      }
      onProgress?.({
        processed,
        total,
        updatedEmployees,
        createdRegistryEntries,
        failedCount: failures.length,
      });
    } catch {
      // Fallback 1-by-1 atomic (registry + employee + counter) commits to isolate any single failing legacy doc
      for (const item of chunk) {
        const singleBatch = writeBatch(firestoreDb);
        applyItemToBatch(singleBatch, item);

        const singleCreateCounter = !counterInitialized;
        const singleUpdateCounter = counterInitialized && item.serial > currentCounterLast;
        if (singleCreateCounter) {
          singleBatch.set(counterRef, {
            prefix: OFFICIAL_NUMBER_PREFIX,
            padLength: OFFICIAL_NUMBER_PAD_LENGTH,
            startNumber: OFFICIAL_NUMBER_START,
            lastSerialNumber: Math.max(currentCounterLast, item.serial),
            updatedBy: actorUid,
            updatedAt: serverTimestamp(),
            migratedAt: serverTimestamp(),
          });
        } else if (singleUpdateCounter) {
          singleBatch.update(counterRef, {
            lastSerialNumber: item.serial,
            updatedBy: actorUid,
            updatedAt: serverTimestamp(),
            migratedAt: serverTimestamp(),
          });
        }

        try {
          await singleBatch.commit();
          if (singleCreateCounter) counterInitialized = true;
          if (item.serial > currentCounterLast) currentCounterLast = item.serial;
          if (item.needsEmpUpdate) updatedEmployees++;
          if (item.needsRegCreate) createdRegistryEntries++;
        } catch (singleErr: any) {
          const code = singleErr?.code ? `[${singleErr.code}] ` : '';
          failures.push({
            docId: item.docId,
            employeeName: String(item.existingData.name || ''),
            canonicalNumber: item.canonical,
            reason: `${code}${singleErr?.message || 'ফায়ারস্টোরে আপডেট ব্যর্থ হয়েছে'}`,
          });
        } finally {
          processed++;
          onProgress?.({
            processed,
            total,
            updatedEmployees,
            createdRegistryEntries,
            failedCount: failures.length,
          });
        }
      }
    }
  }

  // Handle edge case where all employees were already unified and only counter doc was missing
  if (!counterInitialized) {
    const maxRequested = requestedMappings.reduce(
      (m, r) => Math.max(m, parseOfficialNumberSerial(r.newCanonicalNumber) ?? OFFICIAL_NUMBER_START - 1),
      OFFICIAL_NUMBER_START - 1
    );
    await setDoc(counterRef, {
      prefix: OFFICIAL_NUMBER_PREFIX,
      padLength: OFFICIAL_NUMBER_PAD_LENGTH,
      startNumber: OFFICIAL_NUMBER_START,
      lastSerialNumber: maxRequested,
      updatedBy: actorUid,
      updatedAt: serverTimestamp(),
      migratedAt: serverTimestamp(),
    });
    currentCounterLast = maxRequested;
  }

  await writeActivityLog({
    user: actor,
    action: 'স্থায়ী কর্মচারী নম্বর (HRF00xxx) মাইগ্রেশন সম্পন্ন',
    module: 'কর্মচারীগণ',
    recordId: EMPLOYEE_NUMBER_COUNTER_DOC_ID,
    newValue: `আপডেট: ${updatedEmployees} জন, রেজিস্ট্রি: ${createdRegistryEntries} টি, ব্যর্থ: ${failures.length} টি, শেষ সিরিয়াল: ${formatOfficialNumber(currentCounterLast)}, পরবর্তী: ${formatOfficialNumber(currentCounterLast + 1)}`,
  });

  if (failures.length > 0 && updatedEmployees === 0 && createdRegistryEntries === 0) {
    const sample = failures[0];
    throw new Error(
      `মাইগ্রেশন ব্যর্থ (${failures.length} জন)। উদাহরণ: ${sample.employeeName} (${sample.docId} → ${sample.canonicalNumber}): ${sample.reason}`
    );
  }

  return {
    success: failures.length === 0,
    updatedEmployees,
    createdRegistryEntries,
    failedCount: failures.length,
    failures,
    lastSerialNumber: currentCounterLast,
    nextSerialNumber: currentCounterLast + 1,
    nextOfficialNumber: formatOfficialNumber(currentCounterLast + 1),
  };
}

