/**
 * CENTRALIZED FIREBASE MODULAR SDK SERVICES (storied-tine-xz0s9)
 * Home Recipe Foods — Chattogram, Bangladesh
 *
 * All CRUD operations read and write directly to Cloud Firestore and Firebase Storage
 * in project `storied-tine-xz0s9` (`ai-studio-b4dc5539-9253-4b65-a3c3-da3fa3998007`).
 * Zero localStorage / Zero sessionStorage / Zero mock persistence.
 */

import {
  signOut as firebaseSignOut,
  updatePassword,
  sendPasswordResetEmail,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  writeBatch,
  serverTimestamp,
} from 'firebase/firestore';
import {
  ref,
  uploadString,
  uploadBytes,
  getDownloadURL,
  deleteObject,
} from 'firebase/storage';
import {
  auth,
  firestoreDb,
  storage,
} from '../lib/firebase.ts';
import {
  SUPER_ADMIN_EMAIL,
  handleStandaloneApiRequest,
  ensureFirestoreUserAndSeed,
  getActiveCloudUser,
  setActiveLoginEmail,
} from './standaloneFirestoreEngine.ts';
import { hasPermission } from '../shared/permissions.ts';

export type ApiFetcher = <T = any>(url: string, options?: RequestInit) => Promise<T>;

function withTimeout<T>(promise: Promise<T>, ms = 6000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

// ============================================================================
// 1. AUTHENTICATION SERVICE (Firebase Auth — storied-tine-xz0s9)
// ============================================================================
export const authService = {
  async loginWithEmail(email: string, password: string) {
    return await handleStandaloneApiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },

  async sendPasswordReset(email: string): Promise<{ message: string }> {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('অনুগ্রহ করে সঠিক ইমেইল ঠিকানা লিখুন।');
    }
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      return {
        message: `${cleanEmail} ঠিকানায় পাসওয়ার্ড রিসেট লিংক পাঠানো হয়েছে। অনুগ্রহ করে ইনবক্স ও স্প্যাম ফোল্ডার চেক করুন।`,
      };
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code.includes('invalid-email')) {
        throw new Error('সঠিক ইমেইল ঠিকানা লিখুন।');
      }
      if (code.includes('user-not-found')) {
        throw new Error('এই ইমেইলের কোনো অ্যাকাউন্ট Firebase Authentication-এ পাওয়া যায়নি।');
      }
      if (code.includes('too-many-requests')) {
        throw new Error('অতিরিক্ত অনুরোধ পাঠানো হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।');
      }
      throw new Error(err?.message || 'পাসওয়ার্ড রিসেট লিংক পাঠানো যায়নি। পুনরায় চেষ্টা করুন।');
    }
  },

  async setupSuperAdminFirstTime(email: string, password: string) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPassword = String(password || '').trim();
    if (cleanEmail !== SUPER_ADMIN_EMAIL) {
      throw new Error('শুধুমাত্র নির্ধারিত সুপার অ্যাডমিন ইমেইলের জন্য প্রথমবার সেটআপ অনুমোদিত।');
    }
    if (cleanPassword.length < 6) {
      throw new Error('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
    }
    setActiveLoginEmail(cleanEmail);
    try {
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, cleanPassword);
      const token = await cred.user.getIdToken();
      const profile = await ensureFirestoreUserAndSeed(cleanEmail);
      return { token, user: profile };
    } catch (err: any) {
      setActiveLoginEmail(null);
      const code = String(err?.code || '');
      if (code.includes('email-already-in-use')) {
        throw new Error(
          'এই সুপার অ্যাডমিন অ্যাকাউন্টটি ইতিমধ্যেই Firebase Authentication-এ তৈরি আছে। সরাসরি লগইন করুন অথবা "পাসওয়ার্ড ভুলে গেছেন?" ব্যবহার করে পাসওয়ার্ড রিসেট করুন।'
        );
      }
      if (code.includes('weak-password')) {
        throw new Error('পাসওয়ার্ডটি খুবই দুর্বল। কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন।');
      }
      if (code.includes('invalid-email')) {
        throw new Error('সঠিক ইমেইল ঠিকানা লিখুন।');
      }
      throw new Error(err?.message || 'সুপার অ্যাডমিন অ্যাকাউন্ট সেটআপ করা যায়নি।');
    }
  },

  async changePassword(
    apiFetch: ApiFetcher,
    currentPassword: string,
    newPassword: string
  ) {
    if (!auth.currentUser && !getActiveCloudUser()) {
      throw new Error('আপনি লগইন অবস্থায় নেই।');
    }
    const cleanCurrent = String(currentPassword || '').trim();
    const cleanNew = String(newPassword || '').trim();
    if (!cleanCurrent) {
      throw new Error('বর্তমান পাসওয়ার্ড প্রদান করা আবশ্যক।');
    }
    if (cleanNew.length < 6) {
      throw new Error('নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
    }
    if (auth.currentUser) {
      const email = auth.currentUser.email;
      if (email) {
        try {
          const credential = EmailAuthProvider.credential(email, cleanCurrent);
          await reauthenticateWithCredential(auth.currentUser, credential);
        } catch (err: any) {
          const code = String(err?.code || '');
          if (
            code.includes('invalid-credential') ||
            code.includes('wrong-password') ||
            code.includes('invalid-login-credentials')
          ) {
            throw new Error('বর্তমান পাসওয়ার্ড সঠিক নয়।');
          }
          throw new Error('বর্তমান পাসওয়ার্ড যাচাই করা যায়নি। পুনরায় চেষ্টা করুন।');
        }
      }
      try {
        await updatePassword(auth.currentUser, cleanNew);
      } catch (err: any) {
        const code = String(err?.code || '');
        if (code.includes('requires-recent-login')) {
          throw new Error('নিরাপত্তার কারণে অনুগ্রহ করে পুনরায় লগইন করে পাসওয়ার্ড পরিবর্তন করুন।');
        }
        if (code.includes('weak-password')) {
          throw new Error('পাসওয়ার্ডটি খুবই দুর্বল। কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন।');
        }
        throw new Error(err?.message || 'পাসওয়ার্ড পরিবর্তন করা যায়নি।');
      }
    }
    return apiFetch('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword: cleanCurrent, newPassword: cleanNew }),
    });
  },

  async logout() {
    await firebaseSignOut(auth);
  },
};

function compressImageDataUrl(dataUrl: string, maxWidth = 320, quality = 0.75): Promise<string> {
  return new Promise((resolve) => {
    if (!dataUrl || !dataUrl.startsWith('data:image/')) {
      resolve(dataUrl);
      return;
    }
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        let width = img.width || 300;
        let height = img.height || 300;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', quality);
        resolve(compressed);
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

import {
  uploadOptimizedImage,
  optimizeImage,
  UploadResult,
} from './imageOptimizationService.ts';

// ============================================================================
// 2. FILE UPLOAD SERVICE (Firebase Storage — storied-tine-xz0s9)
// ============================================================================
export const fileUploadService = {
  async uploadEmployeePhoto(employeeCode: string, dataUrl: string): Promise<string> {
    if (!dataUrl || !dataUrl.startsWith('data:image/')) {
      return dataUrl;
    }
    const cleanCode = String(employeeCode).replace(/[^a-zA-Z0-9_-]/g, '_');
    const compactDataUrl = await compressImageDataUrl(dataUrl, 800, 0.88);
    if (!auth.currentUser) {
      return compactDataUrl;
    }
    const storagePath = `employee-photos/${cleanCode}/profile.webp`;
    const photoRef = ref(storage, storagePath);

    try {
      return await withTimeout(
        (async () => {
          await uploadString(photoRef, compactDataUrl, 'data_url');
          return await getDownloadURL(photoRef);
        })(),
        5000
      );
    } catch {
      return compactDataUrl;
    }
  },

  async uploadEmployeePhotoFile(
    employeeCode: string,
    file: File,
    onProgress?: (percent: number, statusText: string) => void
  ): Promise<UploadResult> {
    const cleanCode = String(employeeCode).replace(/[^a-zA-Z0-9_-]/g, '_');
    return await uploadOptimizedImage({
      file,
      category: 'EMPLOYEE_PROFILE',
      storageFolder: `employee-photos/${cleanCode}`,
      customFileName: 'profile',
      onProgress,
    });
  },

  async uploadCompanyLogo(
    file: File,
    onProgress?: (percent: number, statusText: string) => void
  ): Promise<UploadResult> {
    return await uploadOptimizedImage({
      file,
      category: 'COMPANY_LOGO',
      storageFolder: 'company-assets',
      customFileName: 'company_logo',
      onProgress,
    });
  },

  async uploadAuthorizedSignature(
    file: File,
    onProgress?: (percent: number, statusText: string) => void
  ): Promise<UploadResult> {
    return await uploadOptimizedImage({
      file,
      category: 'SIGNATURE',
      storageFolder: 'signatures',
      customFileName: 'authorized_signature',
      onProgress,
    });
  },

  async uploadEmployeeDocument(
    employeeCode: string,
    file: File
  ): Promise<{ name: string; url: string }> {
    const cleanCode = String(employeeCode).replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `employee-documents/${cleanCode}/${Date.now()}_${safeFileName}`;
    const docRef = ref(storage, storagePath);

    await withTimeout(uploadBytes(docRef, file), 8000);
    const url = await withTimeout(getDownloadURL(docRef), 5000);
    return { name: file.name, url };
  },

  async deleteEmployeePhoto(employeeCode: string): Promise<void> {
    if (!auth.currentUser || !employeeCode) {
      return;
    }
    const cleanCode = String(employeeCode).replace(/[^a-zA-Z0-9_-]/g, '_');
    try {
      const photoRef = ref(storage, `employee-photos/${cleanCode}/profile.webp`);
      await withTimeout(deleteObject(photoRef), 3000);
    } catch {
      try {
        const legacyRef = ref(storage, `employee-photos/${cleanCode}/profile.jpg`);
        await withTimeout(deleteObject(legacyRef), 3000);
      } catch {
        // Safe non-blocking cleanup if no Storage object exists for this employee
      }
    }
  },
};

// ============================================================================
// 3. EMPLOYEES SERVICE (Cloud Firestore /employees)
// ============================================================================
export const employeeService = {
  async list(apiFetch: ApiFetcher) {
    return apiFetch<any[]>('/api/employees');
  },

  async getProfile(
    apiFetch: ApiFetcher,
    employeeId: number,
    year?: number,
    month?: number
  ) {
    const params =
      year && month ? `?year=${Number(year)}&month=${Number(month)}` : '';
    return apiFetch<any>(`/api/employees/${employeeId}/profile${params}`);
  },

  async create(apiFetch: ApiFetcher, payload: Record<string, any>) {
    let finalPhotoUrl = payload.photoUrl || '';
    if (finalPhotoUrl.startsWith('data:image/')) {
      finalPhotoUrl = await fileUploadService.uploadEmployeePhoto(
        payload.employeeCode || `emp_${Date.now()}`,
        finalPhotoUrl
      );
    }

    return await apiFetch<any>('/api/employees', {
      method: 'POST',
      body: JSON.stringify({ ...payload, photoUrl: finalPhotoUrl }),
    });
  },

  async update(apiFetch: ApiFetcher, id: number, payload: Record<string, any>) {
    const nextPayload: Record<string, any> = { ...payload };
    if (typeof payload.photoUrl === 'string' && payload.photoUrl.startsWith('data:image/')) {
      nextPayload.photoUrl = await fileUploadService.uploadEmployeePhoto(
        payload.employeeCode,
        payload.photoUrl
      );
    }

    return await apiFetch<any>(`/api/employees/${id}`, {
      method: 'PUT',
      body: JSON.stringify(nextPayload),
    });
  },

  async remove(apiFetch: ApiFetcher, employee: any) {
    // Delete Firestore document first and await confirmation
    const res = await apiFetch<any>(`/api/employees/${employee.id}`, {
      method: 'DELETE',
    });
    // Clean up Storage photo in background with safe timeout so UI never hangs
    fileUploadService.deleteEmployeePhoto(employee.employeeCode).catch(() => {});
    return res;
  },

  async terminate(
    apiFetch: ApiFetcher,
    id: number,
    payload: {
      terminationDate: string;
      terminationType: string;
      reason: string;
      notes?: string;
    }
  ) {
    return await apiFetch<any>(`/api/employees/${id}/terminate`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async rehire(
    apiFetch: ApiFetcher,
    id: number,
    payload: {
      newJoiningDate: string;
      notes?: string;
    }
  ) {
    return await apiFetch<any>(`/api/employees/${id}/rehire`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async bulkUpdateFridayPolicy(
    apiFetch: ApiFetcher,
    payload: {
      departmentPolicies: Record<string, boolean>;
      onlyDocIds?: string[];
    }
  ) {
    return await apiFetch<any>('/api/employees/bulk-friday-policy', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async settleFinalSalary(apiFetch: ApiFetcher, id: number) {
    return await apiFetch<any>(`/api/employees/${id}/settle-final-salary`, {
      method: 'POST',
    });
  },

  async bulkImport(apiFetch: ApiFetcher, payload: Record<string, any>) {
    return await apiFetch<any>('/api/employees/bulk-import', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async getBulkImportLogs(apiFetch: ApiFetcher) {
    return await apiFetch<any[]>('/api/bulk-import-logs');
  },
};

export const employeeDocumentService = {
  async list(apiFetch: ApiFetcher, employeeId: number) {
    return await apiFetch<any[]>(`/api/employees/${employeeId}/documents`);
  },

  async upload(
    apiFetch: ApiFetcher,
    employeeId: number,
    employeeCode: string,
    payload: {
      title: string;
      docType: string;
      notes?: string;
      file?: File | null;
    }
  ) {
    let fileUrl = '';
    let storagePath = '';
    let fileName = '';
    let mimeType = '';
    let fileSize = 0;

    if (payload.file) {
      const file = payload.file;
      fileName = file.name;
      mimeType = file.type || 'application/octet-stream';
      fileSize = file.size || 0;
      try {
        const uploaded = await fileUploadService.uploadEmployeeDocument(employeeCode, file);
        fileUrl = uploaded.url;
        storagePath = `employee-documents/${employeeCode}/${fileName}`;
      } catch {
        // Fallback for small images/PDFs (< 600KB) if Storage is unavailable
        if (file.size <= 600 * 1024) {
          fileUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('ফাইল পড়তে সমস্যা হয়েছে।'));
            reader.readAsDataURL(file);
          });
        } else {
          throw new Error('ফাইল আপলোড ব্যর্থ হয়েছে। অনুগ্রহ করে ৬০০ KB-এর ছোট ফাইল বা ছবি ব্যবহার করুন।');
        }
      }
    }

    return await apiFetch<any>(`/api/employees/${employeeId}/documents`, {
      method: 'POST',
      body: JSON.stringify({
        title: payload.title,
        docType: payload.docType,
        notes: payload.notes || '',
        fileName,
        fileUrl,
        storagePath,
        mimeType,
        fileSize,
      }),
    });
  },

  async update(
    apiFetch: ApiFetcher,
    docId: string,
    payload: { title: string; docType: string; notes?: string }
  ) {
    return await apiFetch<any>(`/api/employee-documents/${encodeURIComponent(docId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async remove(apiFetch: ApiFetcher, docId: string) {
    return await apiFetch<any>(`/api/employee-documents/${encodeURIComponent(docId)}`, {
      method: 'DELETE',
    });
  },
};

// ============================================================================
// 4. DEPARTMENTS SERVICE (Cloud Firestore /departments)
// ============================================================================
export const departmentService = {
  async list(apiFetch: ApiFetcher) {
    return apiFetch<any[]>('/api/departments');
  },

  async create(
    apiFetch: ApiFetcher,
    payload: {
      name: string;
      description: string;
      status: string;
      managerIds: number[];
    }
  ) {
    return await apiFetch<any>('/api/departments', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async update(
    apiFetch: ApiFetcher,
    id: number,
    payload: {
      name: string;
      description: string;
      status: string;
      managerIds: number[];
    }
  ) {
    return await apiFetch<any>(`/api/departments/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async remove(apiFetch: ApiFetcher, id: number) {
    return await apiFetch<any>(`/api/departments/${id}`, {
      method: 'DELETE',
    });
  },
};

// ============================================================================
// 5. DESIGNATIONS SERVICE (Cloud Firestore /designations)
// ============================================================================
export const designationService = {
  async list(apiFetch: ApiFetcher) {
    return apiFetch<any[]>('/api/designations');
  },

  async create(
    apiFetch: ApiFetcher,
    payload: { name: string; description: string; status: string }
  ) {
    return await apiFetch<any>('/api/designations', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async update(
    apiFetch: ApiFetcher,
    id: number,
    payload: { name: string; description: string; status: string }
  ) {
    return await apiFetch<any>(`/api/designations/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async remove(apiFetch: ApiFetcher, id: number) {
    return await apiFetch<any>(`/api/designations/${id}`, {
      method: 'DELETE',
    });
  },
};

// ============================================================================
// 6. LEAVES SERVICE (Cloud Firestore /leaves)
// ============================================================================
export const leaveService = {
  async list(apiFetch: ApiFetcher) {
    return apiFetch<any[]>('/api/leaves');
  },

  async create(apiFetch: ApiFetcher, payload: Record<string, any>) {
    return await apiFetch<any>('/api/leaves', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async update(apiFetch: ApiFetcher, id: number, payload: Record<string, any>) {
    return await apiFetch<any>(`/api/leaves/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async remove(apiFetch: ApiFetcher, id: number) {
    return await apiFetch<any>(`/api/leaves/${id}`, {
      method: 'DELETE',
    });
  },
};

// ============================================================================
// 7. ABSENCES SERVICE (Cloud Firestore /absences)
// ============================================================================
export const absenceService = {
  async list(apiFetch: ApiFetcher) {
    return apiFetch<any[]>('/api/absences');
  },

  async create(apiFetch: ApiFetcher, payload: Record<string, any>) {
    return await apiFetch<any>('/api/absences', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async update(apiFetch: ApiFetcher, id: number, payload: Record<string, any>) {
    return await apiFetch<any>(`/api/absences/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async remove(apiFetch: ApiFetcher, id: number) {
    return await apiFetch<any>(`/api/absences/${id}`, {
      method: 'DELETE',
    });
  },
};

// ============================================================================
// 8. SNACK PURCHASES SERVICE (Cloud Firestore /snack_purchases)
// ============================================================================
export const snackPurchaseService = {
  async list(apiFetch: ApiFetcher) {
    return apiFetch<any[]>('/api/snacks');
  },

  async create(apiFetch: ApiFetcher, payload: Record<string, any>) {
    return await apiFetch<any>('/api/snacks', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async update(apiFetch: ApiFetcher, id: number, payload: Record<string, any>) {
    return await apiFetch<any>(`/api/snacks/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async remove(apiFetch: ApiFetcher, id: number) {
    return await apiFetch<any>(`/api/snacks/${id}`, {
      method: 'DELETE',
    });
  },
};

// ============================================================================
// 9. ADVANCES SERVICE (Cloud Firestore /advances)
// ============================================================================
export const advanceService = {
  async list(apiFetch: ApiFetcher) {
    return apiFetch<any[]>('/api/advances');
  },

  async create(apiFetch: ApiFetcher, payload: Record<string, any>) {
    return await apiFetch<any>('/api/advances', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async update(apiFetch: ApiFetcher, id: number, payload: Record<string, any>) {
    return await apiFetch<any>(`/api/advances/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async remove(apiFetch: ApiFetcher, id: number) {
    return await apiFetch<any>(`/api/advances/${id}`, {
      method: 'DELETE',
    });
  },
};

// ============================================================================
// 10. SALARY RECORDS & SALARY SHEETS SERVICE (Cloud Firestore /salary_sheets & /salary_records)
// ============================================================================
export const salaryService = {
  async getSheet(
    apiFetch: ApiFetcher,
    year: number,
    month: number,
    departmentId: string = 'ALL',
    mode: 'snapshot' | 'live' = 'snapshot'
  ) {
    const deptQuery = departmentId !== 'ALL' ? `&departmentId=${departmentId}` : '';
    const modeQuery = mode === 'live' ? '&mode=live' : '';
    return apiFetch<any>(`/api/salary-sheet?year=${year}&month=${month}${deptQuery}${modeQuery}`);
  },

  async saveSheet(
    apiFetch: ApiFetcher,
    year: number,
    month: number,
    departmentId: string = 'ALL',
    sheetData?: any
  ) {
    const activeUser = getActiveCloudUser();
    if (!hasPermission(activeUser, 'salary_finalize', 'finalize')) {
      throw new Error('আপনার মাসিক বেতন শিট চূড়ান্ত (Finalize) করার অনুমতি নেই।');
    }
    const uid = auth.currentUser?.uid || activeUser?.uid;
    if (!uid) {
      throw new Error('বেতন সংরক্ষণ করতে লগইন করা আবশ্যক।');
    }

    const safeNum = (val: any, fallback = 0): number => {
      const n = Number(val);
      return Number.isFinite(n) ? n : fallback;
    };

    const deptNum = departmentId !== 'ALL' ? Number(departmentId) : 0;
    const sheetId = `sheet_${year}_${month}_${deptNum}`;
    const sheetRef = doc(firestoreDb, 'salary_sheets', sheetId);

    if (sheetData) {
      const rowsList = Array.isArray(sheetData.rows) ? sheetData.rows : [];
      if (rowsList.length === 0) {
        throw new Error('সংরক্ষণ করার জন্য নির্বাচিত মাসে কোনো কর্মচারীর বেতন তথ্য নেই।');
      }

      const existingSheetSnap = await getDoc(sheetRef).catch(() => null);
      const existingSheetCreatedAt = existingSheetSnap?.exists()
        ? existingSheetSnap.data().createdAt
        : null;

      await setDoc(sheetRef, {
        month: Number(month),
        year: Number(year),
        departmentId: deptNum,
        totalEmployees: rowsList.length,
        totalPayableSalary: safeNum(sheetData.totals?.payableSalary, 0),
        createdBy: existingSheetSnap?.exists()
          ? String(existingSheetSnap.data().createdBy || uid)
          : uid,
        updatedBy: uid,
        createdAt: existingSheetCreatedAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const chunkSize = 400;
      for (let i = 0; i < rowsList.length; i += chunkSize) {
        const batch = writeBatch(firestoreDb);
        for (const row of rowsList.slice(i, i + chunkSize)) {
          const recRef = doc(
            firestoreDb,
            'salary_records',
            `sal_${year}_${month}_${row.employeeId}`
          );
          batch.set(recRef, {
            employeeId: safeNum(row.employeeId),
            departmentId: safeNum(row.departmentId, 1),
            month: Number(month),
            year: Number(year),
            basicSalary: safeNum(row.basicSalary),
            dailySalary: safeNum(row.dailySalary),
            regularPaidDays: safeNum(row.regularPaidDays),
            fridayOvertimeDays: safeNum(row.fridayOvertimeDays),
            fridayWorkedDays: safeNum(row.fridayWorkedDays ?? row.fridayOvertimeDays),
            fridayExtraPayableDays: safeNum(
              row.fridayExtraPayableDays ?? row.fridayOvertimeDays
            ),
            fridayBonusEligible:
              row.fridayBonusEligible === true
                ? true
                : row.fridayBonusEligible === false
                ? false
                : null,
            totalCalendarDays: safeNum(row.totalCalendarDays),
            totalFridaysInMonth: safeNum(row.totalFridaysInMonth),
            totalDays: safeNum(row.totalDays),
            overtimePay: safeNum(row.overtimePay),
            monthlyBonus: safeNum(row.monthlyBonus),
            grossSalary: safeNum(row.grossSalary),
            totalAdvance: safeNum(row.totalAdvance),
            totalSnack: safeNum(row.totalSnack),
            payableSalary: safeNum(row.payableSalary),
            createdBy: uid,
            updatedBy: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
    }

    return await apiFetch<any>('/api/salary-sheet/save', {
      method: 'POST',
      body: JSON.stringify({
        year,
        month,
        departmentId: departmentId !== 'ALL' ? Number(departmentId) : null,
      }),
    });
  },

  async reopenSheet(
    apiFetch: ApiFetcher,
    year: number,
    month: number,
    departmentId: string = 'ALL'
  ) {
    const activeUser = getActiveCloudUser();
    if (!hasPermission(activeUser, 'salary_finalize', 'reopen')) {
      throw new Error('আপনার চূড়ান্তকৃত বেতন শিট পুনরায় খোলার (Reopen) অনুমতি নেই।');
    }
    return await apiFetch<any>('/api/salary-sheet/reopen', {
      method: 'POST',
      body: JSON.stringify({
        year,
        month,
        departmentId: departmentId !== 'ALL' ? Number(departmentId) : null,
      }),
    });
  },

  async getSlips(
    apiFetch: ApiFetcher,
    year: number,
    month: number,
    departmentId: string = 'ALL',
    employeeId: string = 'ALL',
    onlyFinalized = false,
    mode: 'snapshot' | 'live' = 'snapshot'
  ) {
    const activeUser = getActiveCloudUser();
    if (!hasPermission(activeUser, 'salary_slip', 'view')) {
      throw new Error('আপনার Salary Slip দেখার অনুমতি নেই।');
    }
    const params = new URLSearchParams({
      year: String(year),
      month: String(month),
    });
    if (departmentId && departmentId !== 'ALL') params.set('departmentId', String(departmentId));
    if (employeeId && employeeId !== 'ALL') params.set('employeeId', String(employeeId));
    if (onlyFinalized) params.set('onlyFinalized', 'true');
    if (mode === 'live') params.set('mode', 'live');
    return apiFetch<any>(`/api/salary-slips?${params.toString()}`);
  },

  async authorizeSlipAction(
    apiFetch: ApiFetcher,
    action: 'print' | 'pdf_export',
    mode: 'individual' | 'bulk',
    count: number
  ) {
    const activeUser = getActiveCloudUser();
    if (!hasPermission(activeUser, 'salary_slip', 'view')) {
      throw new Error('আপনার Salary Slip দেখার অনুমতি নেই।');
    }
    if (action === 'pdf_export' && !hasPermission(activeUser, 'salary_slip', 'pdf_export')) {
      throw new Error('আপনার Salary Slip PDF ডাউনলোড করার অনুমতি নেই।');
    }
    if (action === 'print') {
      if (!hasPermission(activeUser, 'salary_slip', 'print')) {
        throw new Error('আপনার Salary Slip প্রিন্ট করার অনুমতি নেই।');
      }
      if (mode === 'bulk' && !hasPermission(activeUser, 'salary_slip', 'bulk_print')) {
        throw new Error('আপনার বাল্ক Salary Slip প্রিন্ট করার অনুমতি নেই।');
      }
      if (mode === 'individual' && !hasPermission(activeUser, 'salary_slip', 'individual_print')) {
        throw new Error('আপনার একক Salary Slip প্রিন্ট করার অনুমতি নেই।');
      }
    }
    return apiFetch<any>('/api/salary-slips/authorize', {
      method: 'POST',
      body: JSON.stringify({ action, mode, count }),
    });
  },
};

// ============================================================================
// 11. REPORTS & DASHBOARD SERVICE
// ============================================================================
export const reportService = {
  async getDashboard(apiFetch: ApiFetcher) {
    return apiFetch<any>('/api/dashboard');
  },

  async getReports(apiFetch: ApiFetcher, year: number, month: number) {
    return apiFetch<any>(`/api/reports?year=${year}&month=${month}`);
  },

  async getMonthlyAttendanceSummary(
    apiFetch: ApiFetcher,
    year: number,
    month: number,
    departmentId: string = 'ALL'
  ) {
    const deptQuery = departmentId !== 'ALL' ? `&departmentId=${departmentId}` : '';
    return apiFetch<any>(
      `/api/attendance/monthly-summary?year=${year}&month=${month}${deptQuery}`
    );
  },
};

// ============================================================================
// 12. ACTIVITY LOGS, USERS & SETTINGS SERVICE
// ============================================================================
export const activityLogService = {
  async list(apiFetch: ApiFetcher) {
    return apiFetch<any[]>('/api/activity-logs');
  },
  async listPermissionAudits(apiFetch: ApiFetcher) {
    return apiFetch<any[]>('/api/permission-audit-logs');
  },
};

export const userManagementService = {
  async list(apiFetch: ApiFetcher) {
    return apiFetch<any[]>('/api/users');
  },

  async create(apiFetch: ApiFetcher, payload: Record<string, any>) {
    return await apiFetch<any>('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async update(apiFetch: ApiFetcher, id: number, payload: Record<string, any>) {
    return await apiFetch<any>(`/api/users/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async remove(apiFetch: ApiFetcher, id: number) {
    return await apiFetch<any>(`/api/users/${id}`, {
      method: 'DELETE',
    });
  },
};

export const settingsService = {
  async get(apiFetch: ApiFetcher) {
    return apiFetch<any>('/api/settings');
  },

  async update(apiFetch: ApiFetcher, payload: Record<string, any>) {
    return await apiFetch<any>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
};

// ============================================================================
// 13. ID CARD SERVICE
// ============================================================================
export const idCardService = {
  async getSettings(apiFetch: ApiFetcher) {
    return apiFetch<any>('/api/id-card/settings');
  },

  async updateSettings(apiFetch: ApiFetcher, payload: Record<string, any>) {
    return await apiFetch<any>('/api/id-card/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async verifyPublicEmployee(code: string) {
    return await handleStandaloneApiRequest(`/api/id-card/verify/${encodeURIComponent(code)}`, {
      method: 'GET',
    });
  },
};

// ============================================================================
// 14. PERMANENT OFFICIAL EMPLOYEE NUMBER SERVICE (HRF00xxx)
// ============================================================================
export const officialNumberService = {
  async getStatus(apiFetch: ApiFetcher) {
    return apiFetch<{
      counterExists: boolean;
      lastSerialNumber: number | null;
      nextSerialNumber: number | null;
      nextOfficialNumber: string | null;
      totalEmployees: number;
      canonicalCount: number;
      pendingMigrationCount: number;
      migrated: boolean;
    }>('/api/official-numbers/status');
  },

  async exportBackup(apiFetch: ApiFetcher) {
    return apiFetch<Record<string, any>>('/api/official-numbers/backup');
  },

  async getPreview(apiFetch: ApiFetcher) {
    return apiFetch<import('../shared/employeeNumber.ts').OfficialNumberMigrationPreview>(
      '/api/official-numbers/preview'
    );
  },

  async executeMigration(
    _apiFetch: ApiFetcher,
    mappings: Array<{ docId: string; newCanonicalNumber: string }>,
    onProgress?: (progress: import('./standaloneFirestoreEngine.ts').OfficialNumberMigrationProgress) => void
  ) {
    const { executeOfficialNumberMigrationWithProgress } = await import(
      './standaloneFirestoreEngine.ts'
    );
    return executeOfficialNumberMigrationWithProgress(null, mappings, onProgress);
  },

  async verifyIntegrity(apiFetch: ApiFetcher) {
    return apiFetch<import('../shared/employeeNumber.ts').OfficialNumberIntegrityReport>(
      '/api/official-numbers/verify'
    );
  },
};
