/**
 * PURE CLOUD FIRESTORE DATA ENGINE (storied-tine-xz0s9)
 * Single source of truth for all HR data across AI Studio and Netlify production.
 *
 * Zero localStorage / Zero sessionStorage / Zero mock persistence.
 * All data persists directly in Cloud Firestore (`ai-studio-b4dc5539-9253-4b65-a3c3-da3fa3998007`)
 * inside project `storied-tine-xz0s9`.
 */

import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  deleteUser,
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
  serverTimestamp,
  query,
  where,
} from 'firebase/firestore';
import { auth, firestoreDb } from '../lib/firebase.ts';
import {
  calculateEmployeeMonthlySalary,
  calculateLeaveDaysCount,
  getDailyAttendanceStatus,
  getDatesBetween,
} from '../shared/salaryEngine.ts';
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

export interface CloudUser {
  id: number;
  uid: string;
  name: string;
  email: string;
  role: 'SUPER_ADMIN' | 'ADMIN' | 'MANAGER';
  assignedDepartmentIds: number[];
  status: string;
  createdAt?: string;
}

const KNOWN_ACCOUNTS: Record<
  string,
  {
    id: number;
    name: string;
    role: 'SUPER_ADMIN' | 'ADMIN' | 'MANAGER';
    assignedDepartmentIds: number[];
  }
> = {
  'superadmin@homerecipe.com': {
    id: 1,
    name: 'মোঃ মাহমুদুল হাসান (সুপার অ্যাডমিন)',
    role: 'SUPER_ADMIN',
    assignedDepartmentIds: [],
  },
  'admin@homerecipe.com': {
    id: 2,
    name: 'তানভীর আহমেদ (এইচআর অ্যাডমিন)',
    role: 'ADMIN',
    assignedDepartmentIds: [],
  },
  'manager@homerecipe.com': {
    id: 3,
    name: 'কামরুল ইসলাম (সেলস ও প্রোডাকশন ম্যানেজার)',
    role: 'MANAGER',
    assignedDepartmentIds: [1, 3],
  },
};

const INITIAL_DEPARTMENTS = [
  { id: 1, name: 'Production', description: 'খাদ্য উৎপাদন ও প্রক্রিয়াজাতকরণ বিভাগ', status: 'ACTIVE' },
  { id: 2, name: 'Bakery', description: 'বেকারি ও কনফেকশনারি উৎপাদন বিভাগ', status: 'ACTIVE' },
  { id: 3, name: 'Sales', description: 'বিক্রয় ও বিপণন বিভাগ', status: 'ACTIVE' },
  { id: 4, name: 'Accounts', description: 'হিসাবরক্ষণ ও অর্থ বিভাগ', status: 'ACTIVE' },
  { id: 5, name: 'HR', description: 'মানবসম্পদ ও প্রশাসন বিভাগ', status: 'ACTIVE' },
  { id: 6, name: 'Godown', description: 'কাঁচামাল ও পণ্য সংরক্ষণ গোডাউন', status: 'ACTIVE' },
  { id: 7, name: 'Management', description: 'সার্বিক ব্যবস্থাপনা বিভাগ', status: 'ACTIVE' },
];

const INITIAL_DESIGNATIONS = [
  { id: 1, name: 'Manager', description: 'বিভাগীয় ব্যবস্থাপক', status: 'ACTIVE' },
  { id: 2, name: 'Supervisor', description: 'সুপারভাইজার ও মান নিয়ন্ত্রক', status: 'ACTIVE' },
  { id: 3, name: 'Accountant', description: 'হিসাবরক্ষক', status: 'ACTIVE' },
  { id: 4, name: 'Officer', description: 'নির্বাহী কর্মকর্তা', status: 'ACTIVE' },
  { id: 5, name: 'Salesman', description: 'বিক্রয় প্রতিনিধি', status: 'ACTIVE' },
  { id: 6, name: 'Worker', description: 'উৎপাদন ও ফ্যাক্টরি কর্মী', status: 'ACTIVE' },
  { id: 7, name: 'Cleaner', description: 'পরিচ্ছন্নতা কর্মী', status: 'ACTIVE' },
];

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

const INITIAL_EMPLOYEES = [
  {
    employeeId: 'HRF-1001',
    name: 'আব্দুর রহিম',
    profilePhotoUrl: '',
    mobile: '01812-345001',
    email: 'rahim@homerecipefoods.com',
    nid: '1992159456001',
    dateOfBirth: '1992-05-14',
    joiningDate: '2023-01-01',
    departmentId: 1,
    designationId: 2,
    employmentType: 'Full Time',
    employmentStatus: 'Active',
    basicSalary: 15000,
    salaryType: 'Monthly',
    monthlyBonus: 1000,
    currentAddress: 'হালিশহর, চট্টগ্রাম',
    permanentAddress: 'সীতাকুণ্ড, চট্টগ্রাম',
  },
  {
    employeeId: 'HRF-1002',
    name: 'মোঃ করিম উদ্দিন',
    profilePhotoUrl: '',
    mobile: '01815-678002',
    email: 'karim@homerecipefoods.com',
    nid: '1995159456002',
    dateOfBirth: '1995-08-20',
    joiningDate: '2023-03-15',
    departmentId: 2,
    designationId: 6,
    employmentType: 'Full Time',
    employmentStatus: 'Active',
    basicSalary: 12000,
    salaryType: 'Monthly',
    monthlyBonus: 500,
    currentAddress: 'আগ্রাবাদ, চট্টগ্রাম',
    permanentAddress: 'পটিয়া, চট্টগ্রাম',
  },
  {
    employeeId: 'HRF-1003',
    name: 'জাহিদুল ইসলাম',
    profilePhotoUrl: '',
    mobile: '01711-223003',
    email: 'zahid@homerecipefoods.com',
    nid: '1994159456003',
    dateOfBirth: '1994-11-10',
    joiningDate: '2023-06-01',
    departmentId: 3,
    designationId: 5,
    employmentType: 'Full Time',
    employmentStatus: 'Active',
    basicSalary: 13500,
    salaryType: 'Monthly',
    monthlyBonus: 800,
    currentAddress: 'বহদ্দারহাট, চট্টগ্রাম',
    permanentAddress: 'হাটহাজারী, চট্টগ্রাম',
  },
  {
    employeeId: 'HRF-1004',
    name: 'নুসরাত জাহান',
    profilePhotoUrl: '',
    mobile: '01914-556004',
    email: 'nusrat@homerecipefoods.com',
    nid: '1996159456004',
    dateOfBirth: '1996-02-18',
    joiningDate: '2024-01-10',
    departmentId: 4,
    designationId: 3,
    employmentType: 'Full Time',
    employmentStatus: 'Active',
    basicSalary: 18000,
    salaryType: 'Monthly',
    monthlyBonus: 1200,
    currentAddress: 'জিইসি মোড়, চট্টগ্রাম',
    permanentAddress: 'আনোয়ারা, চট্টগ্রাম',
  },
  {
    employeeId: 'HRF-1005',
    name: 'মোঃ সাইফুল আলম',
    profilePhotoUrl: '',
    mobile: '01618-990005',
    email: 'saiful@homerecipefoods.com',
    nid: '1997159456005',
    dateOfBirth: '1997-07-25',
    joiningDate: '2024-02-01',
    departmentId: 6,
    designationId: 6,
    employmentType: 'Full Time',
    employmentStatus: 'Active',
    basicSalary: 10500,
    salaryType: 'Monthly',
    monthlyBonus: 500,
    currentAddress: 'চাকতাই, চট্টগ্রাম',
    permanentAddress: 'বোয়ালখালী, চট্টগ্রাম',
  },
];

let bootstrapComplete = false;

/**
 * Ensures the authenticated Firebase user has a valid `/users/{uid}` document
 * in Cloud Firestore (`storied-tine-xz0s9`) and that initial departments/designations/employees
 * exist in Firestore if the database is brand new.
 */
export async function ensureFirestoreUserAndSeed(overrideEmail?: string): Promise<CloudUser> {
  const fbUser = auth.currentUser;
  const email = (
    overrideEmail ||
    activeLoginEmail ||
    fbUser?.email ||
    activeCloudUser?.email ||
    ''
  ).toLowerCase();

  if (!fbUser && !email && !activeCloudUser) {
    throw new Error('অনুগ্রহ করে প্রথমে লগইন করুন।');
  }

  const known = KNOWN_ACCOUNTS[email];
  const resolvedUid =
    fbUser?.uid ||
    (known ? `user_${known.id}` : activeCloudUser?.uid || `user_${extractNumericId(email || 'admin', 1)}`);
  const userRef = doc(firestoreDb, 'users', resolvedUid);
  let snap: any = null;
  try {
    snap = await getDoc(userRef);
  } catch {
    // ignore
  }

  // Check if there is an existing user doc in /users matching this email (e.g., created by Super Admin)
  let matchedEmailDoc: any = null;
  if (email) {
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
      }
    } catch {
      // ignore
    }
  }

  if (!known && !matchedEmailDoc && email !== 'mdmahmudulhashan0@gmail.com') {
    if (snap && snap.exists()) {
      matchedEmailDoc = snap.data();
    } else {
      throw new Error('অনুমোদিত অ্যাকাউন্ট পাওয়া যায়নি।');
    }
  }

  let userRole: 'SUPER_ADMIN' | 'ADMIN' | 'MANAGER' =
    known?.role ||
    (matchedEmailDoc?.role
      ? (String(matchedEmailDoc.role).toUpperCase() as 'SUPER_ADMIN' | 'ADMIN' | 'MANAGER')
      : email === 'mdmahmudulhashan0@gmail.com'
      ? 'SUPER_ADMIN'
      : 'MANAGER');
  let userName =
    known?.name ||
    matchedEmailDoc?.name ||
    fbUser?.displayName ||
    (email ? email.split('@')[0] : 'System Admin');
  let assignedDepartmentIds: number[] =
    known?.assignedDepartmentIds ||
    (Array.isArray(matchedEmailDoc?.assignedDepartmentIds)
      ? matchedEmailDoc.assignedDepartmentIds.map(Number)
      : []);
  let userStatus = String(matchedEmailDoc?.status || 'ACTIVE').toUpperCase();

  if (userStatus !== 'ACTIVE') {
    throw new Error('আপনার অ্যাকাউন্টটি নিষ্ক্রিয় রয়েছে। কর্তৃপক্ষের সাথে যোগাযোগ করুন।');
  }

  if (!snap || !snap.exists()) {
    try {
      await setDoc(userRef, {
        uid: resolvedUid,
        name: userName,
        email: email || 'superadmin@homerecipe.com',
        role: userRole,
        assignedDepartmentIds,
        status: userStatus,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Proceed with resolved role profile
    }
  } else {
    const d = snap.data();
    const docRole = String(d.role || 'MANAGER').toUpperCase();
    const docDepts = Array.isArray(d.assignedDepartmentIds)
      ? d.assignedDepartmentIds.map(Number)
      : [];
    const needsSync =
      (known || matchedEmailDoc) &&
      email &&
      (d.email !== email ||
        docRole !== userRole ||
        d.name !== userName ||
        String(d.status || 'ACTIVE').toUpperCase() !== userStatus ||
        JSON.stringify(docDepts) !== JSON.stringify(assignedDepartmentIds));

    if (needsSync) {
      try {
        await setDoc(userRef, {
          uid: resolvedUid,
          name: userName,
          email,
          role: userRole,
          assignedDepartmentIds,
          status: userStatus,
          ...(d.passwordHint ? { passwordHint: d.passwordHint } : {}),
          createdAt: d.createdAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Proceed with resolved account profile
      }
    } else {
      if (docRole === 'ADMIN' || docRole === 'MANAGER' || docRole === 'SUPER_ADMIN') {
        userRole = docRole;
      }
      userName = d.name || userName;
      assignedDepartmentIds = docDepts;
      userStatus = String(d.status || 'ACTIVE').toUpperCase();
    }
  }

  // Bootstrap initial departments, designations, employees, and settings into Firestore if empty
  if (!bootstrapComplete && (userRole === 'SUPER_ADMIN' || userRole === 'ADMIN')) {
    bootstrapComplete = true;
    try {
      const deptsSnap = await getDocs(collection(firestoreDb, 'departments'));
      if (deptsSnap.empty) {
        for (const dept of INITIAL_DEPARTMENTS) {
          await setDoc(doc(firestoreDb, 'departments', `dept_${dept.id}`), {
            name: dept.name,
            description: dept.description,
            status: dept.status,
            managerIds: [],
            createdBy: resolvedUid,
            updatedBy: resolvedUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      const desigsSnap = await getDocs(collection(firestoreDb, 'designations'));
      if (desigsSnap.empty) {
        for (const ds of INITIAL_DESIGNATIONS) {
          await setDoc(doc(firestoreDb, 'designations', `desig_${ds.id}`), {
            name: ds.name,
            description: ds.description,
            status: ds.status,
            createdBy: resolvedUid,
            updatedBy: resolvedUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      const empsSnap = await getDocs(collection(firestoreDb, 'employees'));
      if (empsSnap.empty) {
        for (const emp of INITIAL_EMPLOYEES) {
          const docId = emp.employeeId.replace(/[^a-zA-Z0-9_-]/g, '_');
          await setDoc(doc(firestoreDb, 'employees', docId), {
            ...emp,
            createdBy: resolvedUid,
            updatedBy: resolvedUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      const usersSnap = await getDocs(collection(firestoreDb, 'users'));
      if (usersSnap.size <= 1) {
        for (const [accEmail, acc] of Object.entries(KNOWN_ACCOUNTS)) {
          const accDocRef = doc(firestoreDb, 'users', `user_${acc.id}`);
          const accSnap = await getDoc(accDocRef);
          if (!accSnap.exists()) {
            await setDoc(accDocRef, {
              uid: `user_${acc.id}`,
              name: acc.name,
              email: accEmail,
              role: acc.role,
              assignedDepartmentIds: acc.assignedDepartmentIds,
              status: 'ACTIVE',
              passwordHint: '123456',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
      }

      if (userRole === 'SUPER_ADMIN') {
        const settingsRef = doc(firestoreDb, 'settings', 'company_config');
        const settingsSnap = await getDoc(settingsRef);
        if (!settingsSnap.exists()) {
          await setDoc(settingsRef, {
            companyName: 'হোম রেসিপি ফুডস্',
            companyAddress: 'চট্টগ্রাম, বাংলাদেশ',
            companyPhone: '+880 1819-345678',
            companyEmail: 'hr@homerecipefoods.com',
            standardMonthDays: 30,
            fridayOvertimeEnabled: true,
            updatedBy: resolvedUid,
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch {
      // Ignore if role does not permit seeding
    }
  }

  const resolvedUser: CloudUser = {
    id: known?.id || extractNumericId(resolvedUid, 1),
    uid: resolvedUid,
    name: userName,
    email: email || snap?.data()?.email || 'superadmin@homerecipe.com',
    role: userRole,
    assignedDepartmentIds,
    status: userStatus,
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

  const items = ensureUniqueNumericIds(
    snap.docs.map((d, i) => {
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
  return ensureUniqueNumericIds(
    snap.docs.map((d, i) => {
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
  const snap =
    user.role === 'MANAGER' && user.assignedDepartmentIds.length > 0
      ? await getDocs(query(col, where('departmentId', 'in', user.assignedDepartmentIds)))
      : await getDocs(col);

  return ensureUniqueNumericIds(
    snap.docs.map((d, i) => {
      const data = d.data();
      const id = extractNumericId(d.id, i + 1);
      const deptId = Number(data.departmentId || 1);
      const desigId = Number(data.designationId || 1);
      const hasOfficialEmployeeNumber = data.hasOfficialEmployeeNumber !== false;
      const officialEmployeeNumber =
        data.officialEmployeeNumber !== undefined
          ? String(data.officialEmployeeNumber || '')
          : hasOfficialEmployeeNumber
          ? String(data.employeeId || '')
          : '';
      const mapped = {
        id,
        docId: d.id,
        employeeCode: data.employeeId || d.id,
        officialEmployeeNumber,
        hasOfficialEmployeeNumber,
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
  const snap =
    user.role === 'MANAGER' && user.assignedDepartmentIds.length > 0
      ? await getDocs(query(col, where('departmentId', 'in', user.assignedDepartmentIds)))
      : await getDocs(col);

  return ensureUniqueNumericIds(
    snap.docs.map((d, i) => {
      const data = d.data();
      const empId = Number(data.employeeId);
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
        startDate: data.startDate || '',
        endDate: data.endDate || '',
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
  const snap =
    user.role === 'MANAGER' && user.assignedDepartmentIds.length > 0
      ? await getDocs(query(col, where('departmentId', 'in', user.assignedDepartmentIds)))
      : await getDocs(col);

  return ensureUniqueNumericIds(
    snap.docs.map((d, i) => {
      const data = d.data();
      const empId = Number(data.employeeId);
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
        date: data.date || '',
        reason: data.reason || '',
        addedByName: data.addedBy || 'User',
        createdBy: data.createdBy || '',
        rawCreatedAt: data.createdAt,
        createdAt: formatTimestamp(data.createdAt),
      };
    })
  ).sort((a, b) => b.date.localeCompare(a.date));
}

async function fetchFirestoreSnacks(
  user: CloudUser,
  empMap: Record<number, any>,
  deptMap: Record<number, string>
) {
  if (user.role === 'MANAGER') return [];
  const snap = await getDocs(collection(firestoreDb, 'snack_purchases'));
  return ensureUniqueNumericIds(
    snap.docs.map((d, i) => {
      const data = d.data();
      const empId = Number(data.employeeId);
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
        date: data.date || '',
        itemDescription: data.item || '',
        quantity: Number(data.quantity || 1),
        amount: Number(data.amount || 0),
        remarks: data.remarks || '',
        addedByName: data.addedBy || 'Admin',
        createdBy: data.createdBy || '',
        rawCreatedAt: data.createdAt,
        createdAt: formatTimestamp(data.createdAt),
      };
    })
  ).sort((a, b) => b.date.localeCompare(a.date));
}

async function fetchFirestoreAdvances(
  user: CloudUser,
  empMap: Record<number, any>,
  deptMap: Record<number, string>
) {
  if (user.role === 'MANAGER') return [];
  const snap = await getDocs(collection(firestoreDb, 'advances'));
  return ensureUniqueNumericIds(
    snap.docs.map((d, i) => {
      const data = d.data();
      const empId = Number(data.employeeId);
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
        date: data.date || '',
        amount: Number(data.amount || 0),
        reason: data.reason || '',
        remarks: data.remarks || '',
        addedByName: data.addedBy || 'Admin',
        createdBy: data.createdBy || '',
        rawCreatedAt: data.createdAt,
        createdAt: formatTimestamp(data.createdAt),
      };
    })
  ).sort((a, b) => b.date.localeCompare(a.date));
}

async function fetchSavedSalaryRecordsMap(
  user: CloudUser,
  year: number,
  month: number
): Promise<Record<number, any>> {
  if (user.role === 'MANAGER') return {};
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
      const empId = Number(data.employeeId);
      if (empId > 0) {
        map[empId] = {
          docId: d.id,
          ...data,
          savedAtText: formatTimestamp(data.updatedAt || data.createdAt),
        };
      }
    });
    return map;
  } catch {
    return {};
  }
}

function mergeSavedSalarySnapshot<T extends Record<string, any>>(
  liveCalc: T,
  savedRecord: any
): T & { isFinalizedSnapshot: boolean; finalizedAt?: string } {
  if (!savedRecord) {
    return {
      ...liveCalc,
      isFinalizedSnapshot: false,
    };
  }
  const basicSalary = Number(savedRecord.basicSalary ?? liveCalc.basicSalary);
  const dailySalary = Number(savedRecord.dailySalary ?? liveCalc.dailySalary);
  const regularPaidDays = Number(savedRecord.regularPaidDays ?? liveCalc.regularPaidDays);
  const fridayOvertimeDays = Number(savedRecord.fridayOvertimeDays ?? liveCalc.fridayOvertimeDays);
  const fridayExtraPayableDays = Number(
    savedRecord.fridayExtraPayableDays ?? fridayOvertimeDays
  );
  const fridayWorkedDays = Number(savedRecord.fridayWorkedDays ?? liveCalc.fridayWorkedDays);
  const totalCalendarDays = Number(savedRecord.totalCalendarDays ?? liveCalc.totalCalendarDays);
  const totalFridaysInMonth = Number(savedRecord.totalFridaysInMonth ?? liveCalc.totalFridaysInMonth);
  const fridayBonusEligible =
    savedRecord.fridayBonusEligible === true
      ? true
      : savedRecord.fridayBonusEligible === false
      ? false
      : liveCalc.fridayBonusEligible;
  const totalDays = Number(savedRecord.totalDays ?? liveCalc.totalDays);
  const overtimePay = Number(savedRecord.overtimePay ?? liveCalc.overtimePay);
  const monthlyBonus = Number(savedRecord.monthlyBonus ?? liveCalc.monthlyBonus);
  const grossSalary = Number(savedRecord.grossSalary ?? liveCalc.grossSalary);
  const regularSalary = Math.max(0, Math.round(grossSalary - overtimePay - monthlyBonus));
  const totalAdvance = Number(savedRecord.totalAdvance ?? liveCalc.totalAdvance);
  const totalSnack = Number(savedRecord.totalSnack ?? liveCalc.totalSnack);
  const payableSalary = Number(savedRecord.payableSalary ?? liveCalc.payableSalary);

  return {
    ...liveCalc,
    basicSalary,
    dailySalary,
    regularPaidDays,
    fridayOvertimeDays,
    fridayExtraPayableDays,
    fridayWorkedDays,
    totalCalendarDays,
    totalFridaysInMonth,
    fridayBonusEligible,
    totalDays,
    regularSalary,
    overtimePay,
    monthlyBonus,
    grossSalary,
    totalAdvance,
    totalSnack,
    payableSalary,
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
        companyAddress: d.companyAddress || 'চট্টগ্রাম, বাংলাদেশ',
        companyPhone: d.companyPhone || '+880 1819-345678',
        companyEmail: d.companyEmail || 'hr@homerecipefoods.com',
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
    companyAddress: 'চট্টগ্রাম, বাংলাদেশ',
    companyPhone: '+880 1819-345678',
    companyEmail: 'hr@homerecipefoods.com',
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
  const parsedUrl = new URL(url, window.location.origin);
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

    const isKnownAccount = Boolean(KNOWN_ACCOUNTS[cleanEmail]);
    if (isKnownAccount && pwd !== '123456') {
      throw new Error('ভুল ইমেইল অথবা পাসওয়ার্ড প্রদান করা হয়েছে।');
    }
    if (pwd.length < 6) {
      throw new Error('ভুল ইমেইল অথবা পাসওয়ার্ড প্রদান করা হয়েছে।');
    }

    setActiveLoginEmail(cleanEmail);

    let userCredential: any = null;
    let newlyCreatedAuthAccount = false;
    try {
      userCredential = await signInWithEmailAndPassword(auth, cleanEmail, pwd);
    } catch {
      try {
        userCredential = await createUserWithEmailAndPassword(auth, cleanEmail, pwd);
        newlyCreatedAuthAccount = true;
      } catch {
        userCredential = null;
      }
    }

    if (!userCredential?.user) {
      setActiveLoginEmail(null);
      throw new Error('ভুল ইমেইল অথবা পাসওয়ার্ড প্রদান করা হয়েছে।');
    }

    // Verify account authorization against Firestore /users collection (strict allowlist)
    if (!isKnownAccount) {
      try {
        const emailSnap = await getDocs(
          query(collection(firestoreDb, 'users'), where('email', '==', cleanEmail))
        );
        if (emailSnap.empty) {
          if (newlyCreatedAuthAccount && userCredential?.user) {
            try {
              await deleteUser(userCredential.user);
            } catch {
              // ignore cleanup error
            }
          }
          await signOut(auth).catch(() => {});
          setActiveLoginEmail(null);
          throw new Error('অনুমোদিত অ্যাকাউন্ট পাওয়া যায়নি বা ভুল পাসওয়ার্ড প্রদান করা হয়েছে।');
        }
        const matchedDoc =
          emailSnap.docs.find((d) => d.id === userCredential.user.uid) ||
          emailSnap.docs.find(
            (d) => String(d.data().status || '').toUpperCase() === 'ACTIVE'
          ) ||
          emailSnap.docs[0];
        const foundUser = matchedDoc.data();
        if (String(foundUser.status || 'ACTIVE').toUpperCase() !== 'ACTIVE') {
          await signOut(auth).catch(() => {});
          setActiveLoginEmail(null);
          throw new Error('আপনার অ্যাকাউন্টটি নিষ্ক্রিয় রয়েছে। কর্তৃপক্ষের সাথে যোগাযোগ করুন।');
        }
        if (newlyCreatedAuthAccount && foundUser.passwordHint && foundUser.passwordHint !== pwd) {
          try {
            await deleteUser(userCredential.user);
          } catch {
            // ignore
          }
          await signOut(auth).catch(() => {});
          setActiveLoginEmail(null);
          throw new Error('ভুল ইমেইল অথবা পাসওয়ার্ড প্রদান করা হয়েছে।');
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
    for (const d of empsSnap.docs) {
      const data = d.data();
      const empCode = String(data.employeeId || d.id).trim().toLowerCase();
      if (empCode === code.toLowerCase() || d.id.toLowerCase() === code.toLowerCase()) {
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
      employeeCode: targetDoc.employeeId || targetDoc.id,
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

  // 3. Change Password
  if (pathname === '/api/auth/change-password' && method === 'POST') {
    const newPassword = String(body.newPassword || '').trim().slice(0, 128);
    if (newPassword && auth.currentUser) {
      try {
        const userRef = doc(firestoreDb, 'users', auth.currentUser.uid);
        const snap = await getDoc(userRef);
        if (snap.exists()) {
          const d = snap.data();
          await setDoc(userRef, {
            uid: d.uid || auth.currentUser.uid,
            name: d.name || currentUser.name,
            email: d.email || currentUser.email,
            role: d.role || currentUser.role,
            assignedDepartmentIds: Array.isArray(d.assignedDepartmentIds)
              ? d.assignedDepartmentIds
              : currentUser.assignedDepartmentIds,
            status: d.status || 'ACTIVE',
            passwordHint: newPassword,
            createdAt: d.createdAt || serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch {
        // ignore
      }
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
      const emps = await fetchFirestoreEmployees(currentUser, deptMap, desigMap);
      let usersSnapDocs: any[] = [];
      if (!isManager) {
        try {
          const uSnap = await getDocs(collection(firestoreDb, 'users'));
          usersSnapDocs = uSnap.docs.map((d, i) => ({
            id: extractNumericId(d.id, i + 1),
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
        const assignedManagers = managers
          .filter(
            (m) =>
              (Array.isArray(m.assignedDepartmentIds) &&
                m.assignedDepartmentIds.map(Number).includes(d.id)) ||
              (Array.isArray(d.managerIds) && d.managerIds.includes(m.uid))
          )
          .filter((m) => {
            const key = String(m.email || m.id).toLowerCase();
            if (seenManagerEmails.has(key)) return false;
            seenManagerEmails.add(key);
            return true;
          })
          .map((m) => ({ id: m.id, name: m.name, email: m.email }));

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
      const nextId = deptsList.reduce((m, d) => Math.max(m, d.id), 0) + 1;
      const docId = `dept_${nextId}`;
      const docRef = doc(firestoreDb, 'departments', docId);
      const payload = {
        name: String(body.name).trim(),
        description: String(body.description || '').trim(),
        status: String(body.status || 'ACTIVE'),
        managerIds: Array.isArray(body.managerIds) ? body.managerIds.map(String) : [],
        createdBy: currentUser.uid,
        updatedBy: currentUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(docRef, payload);

      await writeActivityLog({
        user: currentUser,
        action: 'নতুন বিভাগ তৈরি করেছেন',
        module: 'বিভাগ',
        recordId: docId,
        newValue: payload.name,
      });

      return { id: nextId, ...payload };
    }
  }

  if (pathname.startsWith('/api/departments/')) {
    const id = Number(pathname.split('/').pop());
    const target = deptsList.find((d) => d.id === id);
    const docId = target?.docId || `dept_${id}`;
    const docRef = doc(firestoreDb, 'departments', docId);

    if (method === 'PUT') {
      const existingSnap = await getDoc(docRef);
      const existingData = existingSnap.exists() ? existingSnap.data() : {};
      const payload = {
        name: String(body.name ?? target?.name ?? '').trim(),
        description: String(body.description ?? target?.description ?? '').trim(),
        status: String(body.status ?? target?.status ?? 'ACTIVE'),
        managerIds: Array.isArray(body.managerIds)
          ? body.managerIds.map(String)
          : existingData.managerIds || [],
        createdBy: existingData.createdBy || currentUser.uid,
        updatedBy: currentUser.uid,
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

      return { id, ...payload };
    }

    if (method === 'DELETE') {
      await deleteDoc(docRef);
      await writeActivityLog({
        user: currentUser,
        action: 'বিভাগ মুছে ফেলেছেন',
        module: 'বিভাগ',
        recordId: docId,
        previousValue: target?.name || docId,
      });
      return { message: 'বিভাগ সফলভাবে ফায়ারবেস থেকে মুছে ফেলা হয়েছে।' };
    }
  }

  // 5. Designations CRUD (Cloud Firestore /designations)
  if (pathname === '/api/designations') {
    if (method === 'GET') {
      const emps = await fetchFirestoreEmployees(currentUser, deptMap, desigMap);
      return desigsList.map((ds) => ({
        ...ds,
        employeeCount: emps.filter(
          (e) => e.designationId === ds.id && e.employmentStatus !== 'Deleted'
        ).length,
      }));
    }

    if (method === 'POST') {
      const nextId = desigsList.reduce((m, d) => Math.max(m, d.id), 0) + 1;
      const docId = `desig_${nextId}`;
      const docRef = doc(firestoreDb, 'designations', docId);
      const payload = {
        name: String(body.name).trim(),
        description: String(body.description || '').trim(),
        status: String(body.status || 'ACTIVE'),
        createdBy: currentUser.uid,
        updatedBy: currentUser.uid,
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

      return { id: nextId, ...payload };
    }
  }

  if (pathname.startsWith('/api/designations/')) {
    const id = Number(pathname.split('/').pop());
    const target = desigsList.find((d) => d.id === id);
    const docId = target?.docId || `desig_${id}`;
    const docRef = doc(firestoreDb, 'designations', docId);

    if (method === 'PUT') {
      const existingSnap = await getDoc(docRef);
      const existingData = existingSnap.exists() ? existingSnap.data() : {};
      const payload = {
        name: String(body.name ?? target?.name ?? '').trim(),
        description: String(body.description ?? target?.description ?? '').trim(),
        status: String(body.status ?? target?.status ?? 'ACTIVE'),
        createdBy: existingData.createdBy || currentUser.uid,
        updatedBy: currentUser.uid,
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

      return { id, ...payload };
    }

    if (method === 'DELETE') {
      await deleteDoc(docRef);
      await writeActivityLog({
        user: currentUser,
        action: 'পদবি মুছে ফেলেছেন',
        module: 'পদবি',
        recordId: docId,
        previousValue: target?.name || docId,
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
          if (
            (!ex.officialEmployeeNumber && ex.hasOfficialEmployeeNumber === false) &&
            row.hasOfficialEmployeeNumber &&
            row.officialEmployeeNumber
          ) {
            mergedFields.hasOfficialEmployeeNumber = true;
            mergedFields.officialEmployeeNumber = row.officialEmployeeNumber;
          }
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

      // CREATE_NEW path — collision-safe numeric & docId generation
      const seqNum = nextNumericSeed++;
      let docId = `emp_${seqNum}`;
      while (usedDocIds.has(docId)) {
        docId = `emp_${nextNumericSeed++}`;
      }
      usedDocIds.add(docId);

      const hasOfficial = Boolean(row.hasOfficialEmployeeNumber && row.officialEmployeeNumber);
      const offNum = hasOfficial ? String(row.officialEmployeeNumber).trim() : '';
      const systemEmployeeId = `SYS-${seqNum}`;

      // Keep Firestore employeeId globally unique while separating Official Employee Number
      let uniqueEmployeeCode = hasOfficial
        ? `D${departmentId}-NO-${offNum.replace(/[^a-zA-Z0-9]/g, '')}`
        : systemEmployeeId;
      if (usedEmpCodes.has(uniqueEmployeeCode.toLowerCase())) {
        uniqueEmployeeCode = `${uniqueEmployeeCode}-${seqNum}`;
      }
      usedEmpCodes.add(uniqueEmployeeCode.toLowerCase());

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
        hasOfficialEmployeeNumber: hasOfficial,
        officialEmployeeNumber: offNum,
      });

      const empPayload = {
        employeeId: uniqueEmployeeCode.slice(0, 100),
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
        officialEmployeeNumber: offNum.slice(0, 64),
        hasOfficialEmployeeNumber: hasOfficial,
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
              officialEmployeeNumber: offNum,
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

    // Step 3: Commit in safe Firestore writeBatch chunks (<= 150 employees per batch = <= 300 ops)
    const CHUNK_SIZE = 150;
    for (let i = 0; i < writeQueue.length; i += CHUNK_SIZE) {
      const chunk = writeQueue.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(firestoreDb);

      for (const item of chunk) {
        batch.set(doc(firestoreDb, 'employees', item.docId), item.empPayload);
        if (item.histDocId && item.histPayload) {
          batch.set(
            doc(firestoreDb, 'historical_payroll_records', item.histDocId),
            item.histPayload
          );
        }
      }

      try {
        await batch.commit();
        for (const item of chunk) {
          if (item.mode === 'CREATE') createdCount++;
          else mergedCount++;
          if (item.histDocId) historicalPayrollSavedCount++;
          outcomes.push({
            rowId: item.row.rowId,
            rowNumber: item.row.rowNumber,
            fullName: item.row.fullName,
            departmentRawName: item.row.departmentRawName,
            officialEmployeeNumber: item.row.officialEmployeeNumber,
            status: item.mode === 'CREATE' ? 'CREATED' : 'MERGED',
            docId: item.docId,
            systemEmployeeId: item.systemEmployeeId,
          });
        }
      } catch {
        // Fallback per-row writes inside failed chunk so valid rows still commit and failed rows report cleanly
        for (const item of chunk) {
          try {
            await setDoc(doc(firestoreDb, 'employees', item.docId), item.empPayload);
            if (item.histDocId && item.histPayload) {
              await setDoc(
                doc(firestoreDb, 'historical_payroll_records', item.histDocId),
                item.histPayload
              );
              historicalPayrollSavedCount++;
            }
            if (item.mode === 'CREATE') createdCount++;
            else mergedCount++;
            outcomes.push({
              rowId: item.row.rowId,
              rowNumber: item.row.rowNumber,
              fullName: item.row.fullName,
              departmentRawName: item.row.departmentRawName,
              officialEmployeeNumber: item.row.officialEmployeeNumber,
              status: item.mode === 'CREATE' ? 'CREATED' : 'MERGED',
              docId: item.docId,
              systemEmployeeId: item.systemEmployeeId,
            });
          } catch (rowErr: any) {
            failedCount++;
            outcomes.push({
              rowId: item.row.rowId,
              rowNumber: item.row.rowNumber,
              fullName: item.row.fullName,
              departmentRawName: item.row.departmentRawName,
              officialEmployeeNumber: item.row.officialEmployeeNumber,
              status: 'FAILED',
              errorMessage: rowErr?.message || 'ফায়ারস্টোরে সংরক্ষণ ব্যর্থ হয়েছে',
            });
          }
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
    if (currentUser.role !== 'SUPER_ADMIN' && currentUser.role !== 'ADMIN') {
      throw new Error('শুধুমাত্র সুপার অ্যাডমিন বা অ্যাডমিন এই বাল্ক আপডেট করতে পারবেন।');
    }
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
      return empsList.filter((e) => e.employmentStatus !== 'Deleted');
    }

    if (method === 'POST') {
      const hasOfficialEmployeeNumber = body.hasOfficialEmployeeNumber !== false;
      const officialEmployeeNumber = hasOfficialEmployeeNumber
        ? String(body.officialEmployeeNumber ?? body.employeeCode ?? '').trim()
        : '';
      const cleanCode = String(
        body.employeeCode ||
          (officialEmployeeNumber ? officialEmployeeNumber : `HRF-${1001 + empsList.length}`)
      ).trim();
      const docId =
        cleanCode.replace(/[^a-zA-Z0-9_-]/g, '_') || `emp_${Date.now()}`;
      const docRef = doc(firestoreDb, 'employees', docId);
      const joiningDateVal =
        body.joiningDate !== undefined ? String(body.joiningDate).trim() : todayStr;
      const mobileVal = String(body.mobile || '').trim();
      const completeness = computeProfileCompleteness({
        fullName: String(body.fullName || '').trim(),
        mobile: mobileVal,
        currentAddress: String(body.currentAddress || ''),
        permanentAddress: String(body.permanentAddress || ''),
        dateOfBirth: String(body.dateOfBirth || ''),
        nid: String(body.nid || ''),
        photoUrl: String(body.photoUrl || ''),
        emergencyContact: String(body.emergencyContact || ''),
        joiningDate: joiningDateVal,
        hasOfficialEmployeeNumber,
        officialEmployeeNumber: officialEmployeeNumber || cleanCode,
      });

      const firestorePayload = {
        employeeId: cleanCode,
        name: String(body.fullName || '').trim(),
        profilePhotoUrl: String(body.photoUrl || '').slice(0, 750000),
        mobile: mobileVal,
        emergencyContact: String(body.emergencyContact || '').trim().slice(0, 200),
        bloodGroup: String(body.bloodGroup || 'A+').trim().slice(0, 20),
        email: String(body.email || '').trim(),
        nid: String(body.nid || '').trim(),
        dateOfBirth: String(body.dateOfBirth || ''),
        joiningDate: joiningDateVal,
        departmentId: Number(body.departmentId || 1),
        designationId: Number(body.designationId || 1),
        employmentType: String(body.employmentType || 'Full Time'),
        employmentStatus: String(body.employmentStatus || 'Active'),
        basicSalary: Number(body.basicSalary || 0),
        salaryType: String(body.salaryType || 'Monthly'),
        monthlyBonus:
          body.monthlyBonus !== undefined &&
          body.monthlyBonus !== null &&
          body.monthlyBonus !== ''
            ? Math.max(0, Math.round(Number(body.monthlyBonus) || 0))
            : 150,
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
              fridayBonusPolicyUpdatedBy: currentUser.uid,
              fridayBonusPolicyUpdatedAt: new Date().toISOString(),
            }
          : {}),
        currentAddress: String(body.currentAddress || ''),
        permanentAddress: String(body.permanentAddress || ''),
        officialEmployeeNumber: officialEmployeeNumber.slice(0, 64),
        hasOfficialEmployeeNumber,
        systemEmployeeId: String(body.systemEmployeeId || docId).slice(0, 128),
        branchName: String(body.branchName || '').trim().slice(0, 120),
        basicSalaryVerifiedByAdmin: body.basicSalaryVerifiedByAdmin !== false,
        profileCompletionStatus: completeness.status,
        missingFields: completeness.missingFields,
        biometricUserId: String(body.biometricUserId || '').trim().slice(0, 128),
        deviceEmployeeId: String(body.deviceEmployeeId || '').trim().slice(0, 128),
        assignedAttendanceLocation: String(body.assignedAttendanceLocation || '').trim().slice(0, 150),
        faceEnrollmentStatus: String(body.faceEnrollmentStatus || 'NOT_ENROLLED'),
        fingerprintEnrollmentStatus: String(body.fingerprintEnrollmentStatus || 'NOT_ENROLLED'),
        photoStoragePath: String(body.photoStoragePath || '').slice(0, 480),
        photoFileType: String(body.photoFileType || '').slice(0, 60),
        photoOriginalSize: Number(body.photoOriginalSize || 0),
        photoCompressedSize: Number(body.photoCompressedSize || 0),
        createdBy: currentUser.uid,
        updatedBy: currentUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(docRef, firestorePayload);

      await writeActivityLog({
        user: currentUser,
        action: 'নতুন কর্মচারী যুক্ত করেছেন',
        module: 'কর্মচারীগণ',
        recordId: docId,
        employeeId: cleanCode,
        newValue: firestorePayload.name,
      });

      const id = extractNumericId(docId, empsList.length + 1);
      return {
        id,
        docId,
        employeeCode: cleanCode,
        officialEmployeeNumber: firestorePayload.officialEmployeeNumber,
        hasOfficialEmployeeNumber: firestorePayload.hasOfficialEmployeeNumber,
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
    const empId = Number(pathname.split('/')[3]);
    const emp = empsList.find((e) => e.id === empId);
    if (!emp) throw new Error('কর্মচারীর তথ্য খুঁজে পাওয়া যায়নি।');

    const leavesList = await fetchFirestoreLeaves(currentUser, empMap, deptMap, desigMap);
    const absencesList = await fetchFirestoreAbsences(currentUser, empMap, deptMap, desigMap);
    const snacksList = await fetchFirestoreSnacks(currentUser, empMap, deptMap);
    const advancesList = await fetchFirestoreAdvances(currentUser, empMap, deptMap);

    const empLeaves = leavesList.filter((l) => l.employeeId === emp.id);
    const empAbsences = absencesList.filter((a) => a.employeeId === emp.id);
    const empAdvances = advancesList.filter((a) => a.employeeId === emp.id);
    const empSnacks = snacksList.filter((s) => s.employeeId === emp.id);

    let empSalHistory: any[] = [];
    let historicalPayrollRecords: any[] = [];
    if (!isManager) {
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
    const currentMonthCalculation = mergeSavedSalarySnapshot(liveCalculation, matchingSnapshot);

    const sortedSalHistory = [...empSalHistory].sort(
      (a, b) => Number(b.year || 0) - Number(a.year || 0) || Number(b.month || 0) - Number(a.month || 0)
    );

    return {
      employee: {
        ...emp,
        todayStatus,
      },
      leaves: empLeaves,
      absences: empAbsences,
      advances: empAdvances,
      snacks: empSnacks,
      salaryHistory: sortedSalHistory,
      historicalPayrollRecords,
      calendarSummary,
      currentMonthCalculation,
    };
  }

  // Employee Termination Endpoint
  if (pathname.includes('/terminate') && method === 'POST') {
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
      updatedBy: currentUser.email || 'admin@homerecipefoods.com',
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

    // 3. Mirror sync with backend database (PostgreSQL) if available
    try {
      await fetch(`/api/employees/${target.id || numId}/terminate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          terminationDate,
          terminationType,
          reason,
          notes,
        }),
      });
    } catch {
      // Backend sync fallback ignored
    }

    // 4. Audit Log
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
    const parts = pathname.split('/');
    const id = Number(parts[parts.length - 2]);
    const target = empsList.find((e) => e.id === id);
    if (!target) throw new Error('কর্মচারী খুঁজে পাওয়া যায়নি।');
    const docRef = doc(firestoreDb, 'employees', target.docId);

    await updateDoc(docRef, {
      finalSalarySettled: true,
      settledAt: serverTimestamp(),
      settledByName: currentUser.name || 'Admin',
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
      const existingSnap = await getDoc(docRef);
      const existingData = existingSnap.exists() ? existingSnap.data() : {};
      const cleanCode = String(body.employeeCode ?? target.employeeCode).trim();
      const hasOfficialEmployeeNumber =
        body.hasOfficialEmployeeNumber !== undefined
          ? Boolean(body.hasOfficialEmployeeNumber)
          : existingData.hasOfficialEmployeeNumber !== false;
      const officialEmployeeNumber = hasOfficialEmployeeNumber
        ? String(
            body.officialEmployeeNumber ??
              existingData.officialEmployeeNumber ??
              target.officialEmployeeNumber ??
              cleanCode
          ).trim()
        : '';

      const nextName = String(body.fullName ?? target.fullName).trim();
      const nextPhoto = String(body.photoUrl ?? target.photoUrl ?? '').slice(0, 750000);
      const nextMobile = String(body.mobile ?? target.mobile ?? '').trim();
      const nextJoining = String(body.joiningDate ?? target.joiningDate ?? '').trim();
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

      const nextFridayBonusEligible =
        body.fridayBonusEligible !== undefined
          ? body.fridayBonusEligible === true
            ? true
            : body.fridayBonusEligible === false
            ? false
            : null
          : existingData.fridayBonusEligible === true
          ? true
          : existingData.fridayBonusEligible === false
          ? false
          : null;

      const nextFridayBonusPolicyVerified =
        body.fridayBonusEligible !== undefined
          ? body.fridayBonusEligible === true || body.fridayBonusEligible === false
          : existingData.fridayBonusPolicyVerified === true ||
            existingData.fridayBonusEligible === true ||
            existingData.fridayBonusEligible === false;

      const fridayPolicyUpdatedFields: Record<string, any> =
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
        email: String(body.email ?? target.email ?? '').trim().slice(0, 200),
        nid: nextNid.slice(0, 100),
        dateOfBirth: nextDob.slice(0, 40),
        joiningDate: nextJoining.slice(0, 40),
        departmentId: Number(body.departmentId ?? target.departmentId),
        designationId: Number(body.designationId ?? target.designationId),
        employmentType: String(body.employmentType ?? target.employmentType ?? 'Full Time').slice(
          0,
          60
        ),
        employmentStatus: String(
          body.employmentStatus ?? target.employmentStatus ?? 'Active'
        ).slice(0, 60),
        basicSalary: Math.max(0, Number(body.basicSalary ?? target.basicSalary ?? 0)),
        salaryType: String(body.salaryType ?? target.salaryType ?? 'Monthly').slice(0, 60),
        monthlyBonus:
          body.monthlyBonus !== undefined && body.monthlyBonus !== null && body.monthlyBonus !== ''
            ? Math.max(0, Math.round(Number(body.monthlyBonus) || 0))
            : existingData.monthlyBonus !== undefined && existingData.monthlyBonus !== null
            ? Math.max(0, Number(existingData.monthlyBonus))
            : Number(target.monthlyBonus ?? 150),
        monthlyBonusExplicitlySet:
          body.monthlyBonus !== undefined && body.monthlyBonus !== null && body.monthlyBonus !== ''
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
      await deleteDoc(docRef);
      await writeActivityLog({
        user: currentUser,
        action: 'কর্মচারী মুছে ফেলেছেন',
        module: 'কর্মচারীগণ',
        recordId: target.docId,
        employeeId: target.employeeCode,
        previousValue: target.fullName,
      });
      return { message: 'কর্মচারীর তথ্য ফায়ারবেস থেকে সফলভাবে মুছে ফেলা হয়েছে।' };
    }
  }

  // 7. Leaves CRUD (Cloud Firestore /leaves)
  if (pathname === '/api/leaves') {
    const leavesList = await fetchFirestoreLeaves(currentUser, empMap, deptMap, desigMap);
    if (method === 'GET') {
      return leavesList;
    }
    if (method === 'POST') {
      const nextId = leavesList.reduce((m, l) => Math.max(m, l.id), 0) + 1;
      const docId = `leave_${nextId}`;
      const docRef = doc(firestoreDb, 'leaves', docId);
      const emp = empMap[Number(body.employeeId)];
      if (!emp) {
        throw new Error('কর্মচারীর তথ্য পাওয়া যায়নি।');
      }
      if (isManager && !currentUser.assignedDepartmentIds.includes(emp.departmentId)) {
        throw new Error('আপনি শুধুমাত্র আপনার নির্ধারিত বিভাগের কর্মচারীদের ছুটি যোগ করতে পারবেন।');
      }
      const totalDays = calculateLeaveDaysCount(body.startDate, body.endDate);

      const firestorePayload = {
        employeeId: Number(body.employeeId),
        departmentId: Number(emp.departmentId),
        leaveType: String(body.leaveType || 'Casual'),
        isPaid: body.isPaid !== false,
        startDate: String(body.startDate),
        endDate: String(body.endDate),
        totalDays: Number(totalDays),
        reason: String(body.reason).trim(),
        status: String(body.status || 'Approved'),
        addedBy: currentUser.name,
        createdBy: currentUser.uid,
        updatedBy: currentUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(docRef, firestorePayload);

      await writeActivityLog({
        user: currentUser,
        action: 'নতুন ছুটির রেকর্ড যোগ করেছেন',
        module: 'ছুটি ব্যবস্থাপনা',
        recordId: docId,
        employeeId: emp?.employeeCode || String(body.employeeId),
      });

      return { id: nextId, ...firestorePayload, addedByName: currentUser.name };
    }
  }

  if (pathname.startsWith('/api/leaves/')) {
    const id = Number(pathname.split('/').pop());
    const leavesList = await fetchFirestoreLeaves(currentUser, empMap, deptMap, desigMap);
    const target = leavesList.find((l) => l.id === id);
    const docId = target?.docId || `leave_${id}`;
    const docRef = doc(firestoreDb, 'leaves', docId);

    if (method === 'PUT') {
      const existingSnap = await getDoc(docRef);
      const existingData = existingSnap.exists() ? existingSnap.data() : {};
      const startDate = String(body.startDate ?? target?.startDate);
      const endDate = String(body.endDate ?? target?.endDate);
      const totalDays = calculateLeaveDaysCount(startDate, endDate);

      const firestorePayload = {
        employeeId: Number(existingData.employeeId ?? target?.employeeId),
        departmentId: Number(existingData.departmentId ?? target?.departmentId ?? 1),
        leaveType: String(body.leaveType ?? target?.leaveType ?? 'Casual'),
        isPaid: body.isPaid !== undefined ? Boolean(body.isPaid) : Boolean(target?.isPaid),
        startDate,
        endDate,
        totalDays: Number(totalDays),
        reason: String(body.reason ?? target?.reason ?? '').trim(),
        status: String(body.status ?? target?.status ?? 'Approved'),
        addedBy: String(existingData.addedBy ?? target?.addedByName ?? currentUser.name),
        createdBy: existingData.createdBy || currentUser.uid,
        updatedBy: currentUser.uid,
        createdAt: existingData.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(docRef, firestorePayload);

      return { id, ...firestorePayload, addedByName: firestorePayload.addedBy };
    }

    if (method === 'DELETE') {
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
    const absencesList = await fetchFirestoreAbsences(currentUser, empMap, deptMap, desigMap);
    if (method === 'GET') {
      return absencesList;
    }
    if (method === 'POST') {
      const empId = Number(body.employeeId);
      const startDateStr = String(body.startDate || body.date || '').trim();
      const endDateStr = String(body.endDate || startDateStr).trim();
      const emp = empMap[empId];
      if (!emp) {
        throw new Error('কর্মচারীর তথ্য পাওয়া যায়নি।');
      }
      if (isManager && !currentUser.assignedDepartmentIds.includes(emp.departmentId)) {
        throw new Error('আপনি শুধুমাত্র আপনার নির্ধারিত বিভাগের কর্মচারীদের অনুপস্থিতি যোগ করতে পারবেন।');
      }
      if (!startDateStr || !endDateStr || endDateStr < startDateStr) {
        throw new Error('শেষ তারিখ শুরুর তারিখের সমান বা পরের হতে হবে।');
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

      let nextId = absencesList.reduce((m, a) => Math.max(m, a.id), 0) + 1;
      const createdRecords: any[] = [];
      const cleanReason = String(body.reason || 'অনুপস্থিত').trim();

      for (const dStr of newDates) {
        const docId = `absence_${nextId}`;
        const docRef = doc(firestoreDb, 'absences', docId);

        const firestorePayload = {
          employeeId: empId,
          departmentId: Number(emp.departmentId),
          date: dStr,
          reason: cleanReason,
          addedBy: currentUser.name,
          createdBy: currentUser.uid,
          updatedBy: currentUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        await setDoc(docRef, firestorePayload);
        createdRecords.push({
          id: nextId,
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
        recordId: `absence_${createdRecords[0].id}`,
        employeeId: emp?.employeeCode || String(empId),
      });

      return createdRecords[0];
    }
  }

  if (pathname.startsWith('/api/absences/')) {
    const id = Number(pathname.split('/').pop());
    const absencesList = await fetchFirestoreAbsences(currentUser, empMap, deptMap, desigMap);
    const target = absencesList.find((a) => a.id === id);
    const docId = target?.docId || `absence_${id}`;
    const docRef = doc(firestoreDb, 'absences', docId);

    if (method === 'PUT') {
      const existingSnap = await getDoc(docRef);
      const existingData = existingSnap.exists() ? existingSnap.data() : {};

      const firestorePayload = {
        employeeId: Number(existingData.employeeId ?? target?.employeeId),
        departmentId: Number(existingData.departmentId ?? target?.departmentId ?? 1),
        date: String(body.date ?? target?.date),
        reason: String(body.reason ?? target?.reason ?? 'অনুপস্থিত').trim(),
        addedBy: String(existingData.addedBy ?? target?.addedByName ?? currentUser.name),
        createdBy: existingData.createdBy || currentUser.uid,
        updatedBy: currentUser.uid,
        createdAt: existingData.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(docRef, firestorePayload);

      return { id, ...firestorePayload, addedByName: firestorePayload.addedBy };
    }

    if (method === 'DELETE') {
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
    const snacksList = await fetchFirestoreSnacks(currentUser, empMap, deptMap);
    if (method === 'GET') {
      return snacksList;
    }
    if (method === 'POST') {
      const nextId = snacksList.reduce((m, s) => Math.max(m, s.id), 0) + 1;
      const docId = `snack_${nextId}`;
      const docRef = doc(firestoreDb, 'snack_purchases', docId);
      const empId = Number(body.employeeId);
      const emp = empMap[empId];

      const firestorePayload = {
        employeeId: empId,
        departmentId: Number(emp?.departmentId || 1),
        date: String(body.date),
        item: String(body.itemDescription).trim(),
        quantity: Number(body.quantity || 1),
        amount: Number(body.amount),
        remarks: String(body.remarks || '').trim(),
        addedBy: currentUser.name,
        createdBy: currentUser.uid,
        updatedBy: currentUser.uid,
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
        newValue: String(firestorePayload.amount),
      });

      return {
        id: nextId,
        ...firestorePayload,
        itemDescription: firestorePayload.item,
        addedByName: currentUser.name,
      };
    }
  }

  if (pathname.startsWith('/api/snacks/')) {
    const id = Number(pathname.split('/').pop());
    const snacksList = await fetchFirestoreSnacks(currentUser, empMap, deptMap);
    const target = snacksList.find((s) => s.id === id);
    const docId = target?.docId || `snack_${id}`;
    const docRef = doc(firestoreDb, 'snack_purchases', docId);

    if (method === 'PUT') {
      const existingSnap = await getDoc(docRef);
      const existingData = existingSnap.exists() ? existingSnap.data() : {};

      const firestorePayload = {
        employeeId: Number(existingData.employeeId ?? target?.employeeId),
        departmentId: Number(existingData.departmentId ?? target?.departmentId ?? 1),
        date: String(body.date ?? target?.date),
        item: String(body.itemDescription ?? target?.itemDescription ?? '').trim(),
        quantity: Number(body.quantity ?? target?.quantity ?? 1),
        amount: Number(body.amount ?? target?.amount),
        remarks: String(body.remarks ?? target?.remarks ?? '').trim(),
        addedBy: String(existingData.addedBy ?? target?.addedByName ?? currentUser.name),
        createdBy: existingData.createdBy || currentUser.uid,
        updatedBy: currentUser.uid,
        createdAt: existingData.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(docRef, firestorePayload);

      return {
        id,
        ...firestorePayload,
        itemDescription: firestorePayload.item,
        addedByName: firestorePayload.addedBy,
      };
    }

    if (method === 'DELETE') {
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
    const advancesList = await fetchFirestoreAdvances(currentUser, empMap, deptMap);
    if (method === 'GET') {
      return advancesList;
    }
    if (method === 'POST') {
      const nextId = advancesList.reduce((m, a) => Math.max(m, a.id), 0) + 1;
      const docId = `advance_${nextId}`;
      const docRef = doc(firestoreDb, 'advances', docId);
      const empId = Number(body.employeeId);
      const emp = empMap[empId];

      const firestorePayload = {
        employeeId: empId,
        departmentId: Number(emp?.departmentId || 1),
        date: String(body.date),
        amount: Number(body.amount),
        reason: String(body.reason).trim(),
        remarks: String(body.remarks || '').trim(),
        addedBy: currentUser.name,
        createdBy: currentUser.uid,
        updatedBy: currentUser.uid,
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
        newValue: String(firestorePayload.amount),
      });

      return { id: nextId, ...firestorePayload, addedByName: currentUser.name };
    }
  }

  if (pathname.startsWith('/api/advances/')) {
    const id = Number(pathname.split('/').pop());
    const advancesList = await fetchFirestoreAdvances(currentUser, empMap, deptMap);
    const target = advancesList.find((a) => a.id === id);
    const docId = target?.docId || `advance_${id}`;
    const docRef = doc(firestoreDb, 'advances', docId);

    if (method === 'PUT') {
      const existingSnap = await getDoc(docRef);
      const existingData = existingSnap.exists() ? existingSnap.data() : {};

      const firestorePayload = {
        employeeId: Number(existingData.employeeId ?? target?.employeeId),
        departmentId: Number(existingData.departmentId ?? target?.departmentId ?? 1),
        date: String(body.date ?? target?.date),
        amount: Number(body.amount ?? target?.amount),
        reason: String(body.reason ?? target?.reason ?? '').trim(),
        remarks: String(body.remarks ?? target?.remarks ?? '').trim(),
        addedBy: String(existingData.addedBy ?? target?.addedByName ?? currentUser.name),
        createdBy: existingData.createdBy || currentUser.uid,
        updatedBy: currentUser.uid,
        createdAt: existingData.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(docRef, firestorePayload);

      return { id, ...firestorePayload, addedByName: firestorePayload.addedBy };
    }

    if (method === 'DELETE') {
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
    if (currentUser.role === 'SUPER_ADMIN') {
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
    const year = Number(parsedUrl.searchParams.get('year')) || dhakaNow.year;
    const month = Number(parsedUrl.searchParams.get('month')) || dhakaNow.month;
    const deptParam = parsedUrl.searchParams.get('departmentId');
    const departmentId = deptParam && deptParam !== 'ALL' ? Number(deptParam) : null;

    const leavesList = await fetchFirestoreLeaves(currentUser, empMap, deptMap, desigMap);
    const absencesList = await fetchFirestoreAbsences(currentUser, empMap, deptMap, desigMap);
    const sysSettings = await fetchFirestoreSettings();
    const calendarSummary = getMonthCalendarSummary(year, month);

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
        overtimePay: isManager ? 0 : calc.overtimePay,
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
    const year = Number(parsedUrl.searchParams.get('year')) || dhakaNow.year;
    const month = Number(parsedUrl.searchParams.get('month')) || dhakaNow.month;
    const deptParam = parsedUrl.searchParams.get('departmentId');
    const departmentId = deptParam ? Number(deptParam) : null;
    const mode = parsedUrl.searchParams.get('mode') === 'live' ? 'live' : 'snapshot';

    const leavesList = await fetchFirestoreLeaves(currentUser, empMap, deptMap, desigMap);
    const absencesList = await fetchFirestoreAbsences(currentUser, empMap, deptMap, desigMap);
    const snacksList = await fetchFirestoreSnacks(currentUser, empMap, deptMap);
    const advancesList = await fetchFirestoreAdvances(currentUser, empMap, deptMap);
    const sysSettings = await fetchFirestoreSettings();
    const calendarSummary = getMonthCalendarSummary(year, month);
    const firstDayOfMonth = calendarSummary.firstDate;
    const lastDayOfMonth = calendarSummary.lastDate;
    const savedSnapshotMap =
      mode === 'live' ? {} : await fetchSavedSalaryRecordsMap(currentUser, year, month);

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
        leavesList.filter((l) => l.employeeId === emp.id),
        absencesList.filter((a) => a.employeeId === emp.id),
        advancesList.filter((ad) => ad.employeeId === emp.id),
        snacksList.filter((sn) => sn.employeeId === emp.id),
        sysSettings.standardMonthDays,
        sysSettings.fridayOvertimeEnabled
      );
      return mergeSavedSalarySnapshot(liveCalc, savedSnapshotMap[emp.id]);
    });

    const hasFinalizedSnapshot = rows.some((r) => r.isFinalizedSnapshot);
    const unverifiedFridayPolicyCount = rows.filter(
      (r) => r.needsFridayPolicyVerification && !r.isFinalizedSnapshot
    ).length;
    const pendingAttendanceCount = rows.filter(
      (r) => r.hasPendingAttendance && !r.isFinalizedSnapshot
    ).length;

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
      mode,
      rows,
      totals,
    };
  }

  if (pathname === '/api/salary-sheet/save' && method === 'POST') {
    const year = Number(body.year) || dhakaNow.year;
    const month = Number(body.month) || dhakaNow.month;
    const deptNum = body.departmentId ? Number(body.departmentId) : 0;
    const rowsInput = Array.isArray(body.rows) ? body.rows : null;

    if (rowsInput && rowsInput.length > 0) {
      const sheetRef = doc(firestoreDb, 'salary_sheets', `sheet_${year}_${month}_${deptNum}`);
      const totalPayable = rowsInput.reduce(
        (sum: number, r: any) => sum + Number(r.payableSalary || 0),
        0
      );
      await setDoc(sheetRef, {
        month,
        year,
        departmentId: deptNum,
        totalEmployees: rowsInput.length,
        totalPayableSalary: totalPayable,
        createdBy: currentUser.uid,
        updatedBy: currentUser.uid,
        createdAt: serverTimestamp(),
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
            employeeId: Number(row.employeeId),
            departmentId: Number(row.departmentId),
            month,
            year,
            basicSalary: Number(row.basicSalary || 0),
            dailySalary: Number(row.dailySalary || 0),
            regularPaidDays: Number(row.regularPaidDays || 0),
            fridayOvertimeDays: Number(row.fridayOvertimeDays || 0),
            fridayWorkedDays: Number(row.fridayWorkedDays ?? row.fridayOvertimeDays ?? 0),
            fridayExtraPayableDays: Number(
              row.fridayExtraPayableDays ?? row.fridayOvertimeDays ?? 0
            ),
            fridayBonusEligible:
              row.fridayBonusEligible === true
                ? true
                : row.fridayBonusEligible === false
                ? false
                : null,
            totalCalendarDays: Number(row.totalCalendarDays || 0),
            totalFridaysInMonth: Number(row.totalFridaysInMonth || 0),
            totalDays: Number(row.totalDays || 0),
            overtimePay: Number(row.overtimePay || 0),
            monthlyBonus: Number(row.monthlyBonus || 0),
            grossSalary: Number(row.grossSalary || 0),
            totalAdvance: Number(row.totalAdvance || 0),
            totalSnack: Number(row.totalSnack || 0),
            payableSalary: Number(row.payableSalary || 0),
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

  if (pathname === '/api/reports' && method === 'GET') {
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
    const uSnap = await getDocs(collection(firestoreDb, 'users'));
    const rawUsers = uSnap.docs.map((d, i) => {
      const data = d.data();
      const assignedIds = Array.isArray(data.assignedDepartmentIds)
        ? data.assignedDepartmentIds.map(Number)
        : [];
      return {
        id: extractNumericId(d.id, i + 1),
        docId: d.id,
        uid: data.uid || d.id,
        name: data.name || '',
        email: String(data.email || '').toLowerCase(),
        role: String(data.role || 'MANAGER').toUpperCase(),
        assignedDepartmentIds: assignedIds,
        assignedDepartmentNames: assignedIds.map((id: number) => deptMap[id]).filter(Boolean),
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
      const nextId = usersList.reduce((m, u) => Math.max(m, u.id), 0) + 1;
      const docId = `user_${nextId}`;
      const docRef = doc(firestoreDb, 'users', docId);
      const assignedDepartmentIds = Array.isArray(body.assignedDepartmentIds)
        ? body.assignedDepartmentIds.map(Number)
        : [];
      const cleanPassword = String(body.password || '123456').trim().slice(0, 128);

      const payload: Record<string, any> = {
        uid: docId,
        name: String(body.name).trim(),
        email: String(body.email).trim().toLowerCase(),
        role: String(body.role || 'MANAGER').toUpperCase(),
        assignedDepartmentIds,
        status: String(body.status || 'ACTIVE').toUpperCase(),
        passwordHint: cleanPassword,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(docRef, payload);

      await writeActivityLog({
        user: currentUser,
        action: 'নতুন ইউজার তৈরি করেছেন',
        module: 'ইউজার পারমিশন',
        recordId: docId,
        newValue: `${payload.name} (${payload.email})`,
      });

      return { id: nextId, ...payload };
    }
  }

  if (pathname.startsWith('/api/users/')) {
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
    const docId = targetDoc?.id || `user_${id}`;
    const docRef = doc(firestoreDb, 'users', docId);
    const existingData = targetDoc?.data() || {};

    if (method === 'PUT') {
      const assignedDepartmentIds = Array.isArray(body.assignedDepartmentIds)
        ? body.assignedDepartmentIds.map(Number)
        : existingData.assignedDepartmentIds || [];

      const nextEmail = String(body.email ?? existingData.email ?? '').trim().toLowerCase();
      const payload: Record<string, any> = {
        uid: existingData.uid || docId,
        name: String(body.name ?? existingData.name ?? '').trim(),
        email: nextEmail,
        role: String(body.role ?? existingData.role ?? 'MANAGER').toUpperCase(),
        assignedDepartmentIds,
        status: String(body.status ?? existingData.status ?? 'ACTIVE').toUpperCase(),
        createdAt: existingData.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      if (body.newPassword || existingData.passwordHint) {
        payload.passwordHint = String(body.newPassword || existingData.passwordHint)
          .trim()
          .slice(0, 128);
      }

      await setDoc(docRef, payload);

      // Sync any duplicate docs sharing this email (e.g. Firebase Auth UID doc + user_N)
      if (nextEmail) {
        const dupSnap = await getDocs(
          query(collection(firestoreDb, 'users'), where('email', '==', nextEmail))
        );
        for (const dupDoc of dupSnap.docs) {
          if (dupDoc.id === docId) continue;
          const dupData = dupDoc.data();
          await setDoc(doc(firestoreDb, 'users', dupDoc.id), {
            uid: dupData.uid || dupDoc.id,
            name: payload.name,
            email: nextEmail,
            role: payload.role,
            assignedDepartmentIds,
            status: payload.status,
            ...(payload.passwordHint ? { passwordHint: payload.passwordHint } : {}),
            createdAt: dupData.createdAt || serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      await writeActivityLog({
        user: currentUser,
        action: 'ইউজার পারমিশন আপডেট করেছেন',
        module: 'ইউজার পারমিশন',
        recordId: docId,
        newValue: `${payload.name} (${payload.role})`,
      });

      return { id, ...payload };
    }

    if (method === 'DELETE') {
      if (currentUser.role !== 'SUPER_ADMIN') {
        throw new Error('শুধুমাত্র সুপার অ্যাডমিন ইউজার মুছে ফেলতে পারবেন।');
      }
      const targetEmail = String(existingData.email || '').toLowerCase();
      if (targetEmail && targetEmail === currentUser.email.toLowerCase()) {
        throw new Error('আপনি নিজের লগইনকৃত সুপার অ্যাডমিন অ্যাকাউন্ট মুছে ফেলতে পারবেন না।');
      }

      // Delete all matching user documents (by docId and by email if duplicated)
      await deleteDoc(docRef);
      if (targetEmail) {
        const dupSnap = await getDocs(
          query(collection(firestoreDb, 'users'), where('email', '==', targetEmail))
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
        previousValue: `${existingData.name || ''} (${targetEmail || docId})`,
      });

      return { message: 'ব্যবহারকারী সফলভাবে ফায়ারবেস থেকে মুছে ফেলা হয়েছে।' };
    }
  }

  // 14. Activity Logs (Cloud Firestore /activity_logs)
  if (pathname === '/api/activity-logs' && method === 'GET') {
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

  // 15. Settings (Cloud Firestore /settings/company_config)
  if (pathname === '/api/settings') {
    if (method === 'GET') {
      return fetchFirestoreSettings();
    }
    if (method === 'PUT') {
      const docRef = doc(firestoreDb, 'settings', 'company_config');
      const current = await fetchFirestoreSettings();
      const payload = {
        companyName: String(body.companyName ?? current.companyName).trim(),
        companyAddress: String(body.companyAddress ?? current.companyAddress).trim(),
        companyPhone: String(body.companyPhone ?? current.companyPhone).trim(),
        companyEmail: String(body.companyEmail ?? current.companyEmail).trim(),
        standardMonthDays: Number(body.standardMonthDays ?? current.standardMonthDays),
        fridayOvertimeEnabled: Boolean(
          body.fridayOvertimeEnabled ?? current.fridayOvertimeEnabled
        ),
        updatedBy: currentUser.uid,
        updatedAt: serverTimestamp(),
      };
      await setDoc(docRef, payload);
      return { id: 1, ...payload };
    }
  }

  // 16. ID Card Settings (Cloud Firestore /id_card_settings/main_config)
  if (pathname === '/api/id-card/settings') {
    if (method === 'GET') {
      return fetchFirestoreIdCardSettings();
    }
    if (method === 'PUT') {
      const docRef = doc(firestoreDb, 'id_card_settings', 'main_config');
      const current = await fetchFirestoreIdCardSettings();
      const payload = {
        companyName: String(body.companyName ?? current.companyName).trim(),
        companyLogo: String(body.companyLogo ?? current.companyLogo ?? ''),
        companyEmail: String(body.companyEmail ?? current.companyEmail).trim(),
        companyPhone: String(body.companyPhone ?? current.companyPhone).trim(),
        facebookPage: String(body.facebookPage ?? current.facebookPage).trim(),
        officeAddress: String(body.officeAddress ?? current.officeAddress).trim(),
        termsAndConditions: Array.isArray(body.termsAndConditions)
          ? body.termsAndConditions
          : current.termsAndConditions,
        authorizedPersonName: String(
          body.authorizedPersonName ?? current.authorizedPersonName
        ).trim(),
        authorizedPersonDesignation: String(
          body.authorizedPersonDesignation ?? current.authorizedPersonDesignation
        ).trim(),
        authorizedSignatureUrl: String(
          body.authorizedSignatureUrl ?? current.authorizedSignatureUrl ?? ''
        ),
        signaturePosition: String(body.signaturePosition ?? current.signaturePosition ?? 'right'),
        signatureVisibility: Boolean(
          body.signatureVisibility ?? current.signatureVisibility ?? true
        ),
        validityYears: Number(body.validityYears ?? current.validityYears ?? 5),
        updatedBy: currentUser.uid,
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

  return {};
}
