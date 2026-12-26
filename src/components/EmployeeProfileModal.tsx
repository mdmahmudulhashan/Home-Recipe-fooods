import React, { useEffect, useState } from 'react';
import {
  X,
  User,
  Phone,
  Mail,
  CreditCard,
  Calendar,
  MapPin,
  Briefcase,
  FileText,
  Clock,
  Wallet,
  Coffee,
  UserX,
  UserPlus,
  Edit2,
  CheckCircle2,
  Database,
  History,
  Fingerprint,
  Save,
  Upload,
  Download,
  Trash2,
  FolderOpen,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { hasPermission, hasAnyPermission } from '../shared/permissions.ts';
import {
  departmentService,
  designationService,
  employeeService,
  employeeDocumentService,
} from '../services/firebaseServices.ts';
import {
  BENGALI_MONTHS,
  formatTaka,
  getEmploymentStatusLabel,
  getLeaveTypeLabel,
  getMonthLabel,
} from '../utils/formatters.ts';
import { getDhakaNowParts, getSelectableYears } from '../shared/dhakaCalendar.ts';
import {
  computeProfileCompleteness,
  formatEmployeeNumberDisplay,
  getBiometricStatusLabel,
} from '../shared/profileCompleteness.ts';
import { BiometricEnrollmentStatus } from '../types/bulkImport.ts';
import { TerminationModal } from './TerminationModal.tsx';
import { FinalSettlementSlipModal } from './FinalSettlementSlipModal.tsx';
import { RehireModal } from './RehireModal.tsx';

interface EmployeeProfileModalProps {
  employeeId: number | null;
  onClose: () => void;
  showToast?: (msg: string, type?: 'success' | 'error') => void;
  onUpdated?: () => void;
}

export const EmployeeProfileModal: React.FC<EmployeeProfileModalProps> = ({
  employeeId,
  onClose,
  showToast: externalShowToast,
  onUpdated,
}) => {
  const { apiFetch, user } = useAuth();
  const { language } = useLanguage();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<
    'overview' | 'leaves' | 'absences' | 'advances' | 'snacks' | 'salary' | 'historical' | 'documents'
  >('overview');

  const [docsList, setDocsList] = useState<any[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [docTitle, setDocTitle] = useState('');
  const [docType, setDocType] = useState('NID');
  const [docNotes, setDocNotes] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [savingDoc, setSavingDoc] = useState(false);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);

  const [terminateOpen, setTerminateOpen] = useState(false);
  const [settlementOpen, setSettlementOpen] = useState(false);
  const [rehireOpen, setRehireOpen] = useState(false);
  const [profileToast, setProfileToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const [isQuickEditing, setIsQuickEditing] = useState(false);
  const [savingQuickEdit, setSavingQuickEdit] = useState(false);
  const [bonusDraft, setBonusDraft] = useState<string>('150');
  const [savingBonus, setSavingBonus] = useState(false);
  const [fridayPolicyDraft, setFridayPolicyDraft] = useState<'YES' | 'NO' | 'UNVERIFIED'>('UNVERIFIED');
  const [savingFridayPolicy, setSavingFridayPolicy] = useState(false);
  const [departments, setDepartments] = useState<any[]>([]);
  const [designations, setDesignations] = useState<any[]>([]);
  const [editForm, setEditForm] = useState<{
    fullName: string;
    mobile: string;
    emergencyContact: string;
    bloodGroup: string;
    email: string;
    nid: string;
    dateOfBirth: string;
    joiningDate: string;
    currentAddress: string;
    permanentAddress: string;
    departmentId: number;
    designationId: number;
    branchName: string;
    hasOfficialEmployeeNumber: boolean;
    officialEmployeeNumber: string;
    basicSalary: number;
    monthlyBonus: number;
    fridayBonusEligible: 'YES' | 'NO' | 'UNVERIFIED';
    basicSalaryVerifiedByAdmin: boolean;
    biometricUserId: string;
    deviceEmployeeId: string;
    assignedAttendanceLocation: string;
    faceEnrollmentStatus: BiometricEnrollmentStatus;
    fingerprintEnrollmentStatus: BiometricEnrollmentStatus;
  } | null>(null);

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setProfileToast({ message, type });
    externalShowToast?.(message, type);
    setTimeout(() => {
      setProfileToast((prev) => (prev?.message === message ? null : prev));
    }, 5000);
  };

  const canEditProfile = hasAnyPermission(user, [
    ['employee_profile', 'edit'],
    ['employees', 'edit'],
  ]);
  const canEditEmployee = hasPermission(user, 'employees', 'edit');
  const canViewSalary = hasAnyPermission(user, [
    ['salary_management', 'view'],
    ['salary_sheet', 'view'],
    ['salary_finalize', 'view'],
  ]);
  const canEditSalary = hasAnyPermission(user, [
    ['salary_management', 'edit'],
    ['employees', 'edit'],
  ]);
  const canViewLeaves = hasAnyPermission(user, [
    ['leaves', 'view'],
    ['attendance', 'view'],
  ]);
  const canViewAbsences = hasAnyPermission(user, [
    ['absences', 'view'],
    ['attendance', 'view'],
  ]);
  const canViewAdvances = hasPermission(user, 'advances', 'view');
  const canViewSnacks = hasPermission(user, 'snacks', 'view');
  const canSettle = hasAnyPermission(user, [
    ['salary_finalize', 'finalize'],
    ['salary_management', 'edit'],
    ['employees', 'edit'],
  ]);
  const canViewDocs = hasPermission(user, 'employee_documents', 'view');
  const canUploadDocs = hasPermission(user, 'employee_documents', 'upload');
  const canEditDocs = hasPermission(user, 'employee_documents', 'edit');
  const canDeleteDocs = hasPermission(user, 'employee_documents', 'delete');
  const canDownloadDocs = hasPermission(user, 'employee_documents', 'download');

  const dhakaNow = getDhakaNowParts();
  const [selectedCalcYear, setSelectedCalcYear] = useState<number>(dhakaNow.year);
  const [selectedCalcMonth, setSelectedCalcMonth] = useState<number>(dhakaNow.month);

  const loadProfileData = (yr?: number, mo?: number, silent = false) => {
    if (!employeeId) return;
    if (!silent) {
      setLoading(true);
    }
    setError('');
    employeeService
      .getProfile(apiFetch, employeeId, yr, mo)
      .then((res) => {
        setData(res);
        const rawBonus = res?.employee?.monthlyBonus;
        setBonusDraft(
          rawBonus !== undefined && rawBonus !== null ? String(rawBonus) : '150'
        );
        const rawFridayEligible = res?.employee?.fridayBonusEligible;
        setFridayPolicyDraft(
          rawFridayEligible === true
            ? 'YES'
            : rawFridayEligible === false
            ? 'NO'
            : 'UNVERIFIED'
        );
        if (res?.currentMonthCalculation) {
          setSelectedCalcYear(res.currentMonthCalculation.year);
          setSelectedCalcMonth(res.currentMonthCalculation.month);
        }
      })
      .catch((err) => {
        if (!silent) {
          setError(err.message || 'প্রোফাইল লোড করতে সমস্যা হয়েছে।');
        } else {
          showToast(err.message || 'প্রোফাইল রিফ্রেশ করতে সমস্যা হয়েছে।', 'error');
        }
      })
      .finally(() => {
        if (!silent) {
          setLoading(false);
        }
      });
  };

  const loadDocuments = async (targetEmpId = employeeId) => {
    if (!targetEmpId || (!canViewDocs && !canUploadDocs)) return;
    setLoadingDocs(true);
    try {
      const list = await employeeDocumentService.list(apiFetch, targetEmpId);
      setDocsList(Array.isArray(list) ? list : []);
    } catch {
      setDocsList([]);
    } finally {
      setLoadingDocs(false);
    }
  };

  useEffect(() => {
    setActiveTab('overview');
    setIsQuickEditing(false);
    setEditForm(null);
    setDocsList([]);
    setEditingDocId(null);
    setDocTitle('');
    setDocNotes('');
    setDocFile(null);
    loadProfileData();
    if (employeeId && (canViewDocs || canUploadDocs)) {
      loadDocuments(employeeId);
    }
  }, [employeeId, apiFetch]);

  const handleSaveDocument = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!data?.employee || savingDoc) return;
    const trimmedTitle = docTitle.trim();
    if (!trimmedTitle) {
      showToast('অনুগ্রহ করে নথিপত্রের শিরোনাম লিখুন।', 'error');
      return;
    }
    setSavingDoc(true);
    try {
      if (editingDocId) {
        if (!canEditDocs) return;
        await employeeDocumentService.update(apiFetch, editingDocId, {
          title: trimmedTitle,
          docType,
          notes: docNotes.trim(),
        });
        showToast('নথিপত্রের তথ্য সফলভাবে হালনাগাদ হয়েছে।', 'success');
      } else {
        if (!canUploadDocs) return;
        await employeeDocumentService.upload(
          apiFetch,
          data.employee.id,
          data.employee.employeeCode || String(data.employee.id),
          {
            title: trimmedTitle,
            docType,
            notes: docNotes.trim(),
            file: docFile,
          }
        );
        showToast('নথিপত্র সফলভাবে আপলোড ও সংরক্ষণ হয়েছে।', 'success');
      }
      setEditingDocId(null);
      setDocTitle('');
      setDocType('NID');
      setDocNotes('');
      setDocFile(null);
      await loadDocuments(data.employee.id);
    } catch (err: any) {
      showToast(err?.message || 'নথিপত্র সংরক্ষণ করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setSavingDoc(false);
    }
  };

  const handleDeleteDocument = async (docId: string) => {
    if (!canDeleteDocs || deletingDocId) return;
    setDeletingDocId(docId);
    try {
      await employeeDocumentService.remove(apiFetch, docId);
      setDocsList((prev) => prev.filter((d) => String(d.id || d.docId) !== String(docId)));
      showToast('নথিপত্র মুছে ফেলা হয়েছে।', 'success');
    } catch (err: any) {
      showToast(err?.message || 'নথিপত্র মুছে ফেলতে সমস্যা হয়েছে।', 'error');
    } finally {
      setDeletingDocId(null);
    }
  };

  const startQuickEdit = async () => {
    if (!data?.employee || !canEditProfile) return;
    const e = data.employee;
    setEditForm({
      fullName: e.fullName || '',
      mobile: e.mobile || '',
      emergencyContact: e.emergencyContact || '',
      bloodGroup: e.bloodGroup || 'A+',
      email: e.email || '',
      nid: e.nid || '',
      dateOfBirth: e.dateOfBirth || '',
      joiningDate: e.joiningDate || '',
      currentAddress: e.currentAddress || '',
      permanentAddress: e.permanentAddress || '',
      departmentId: Number(e.departmentId || 0),
      designationId: Number(e.designationId || 0),
      branchName: e.branchName || '',
      hasOfficialEmployeeNumber: e.hasOfficialEmployeeNumber !== false,
      officialEmployeeNumber: e.officialEmployeeNumber || '',
      basicSalary: Number(e.basicSalary || 0),
      monthlyBonus:
        e.monthlyBonus !== undefined && e.monthlyBonus !== null ? Number(e.monthlyBonus) : 150,
      fridayBonusEligible:
        e.fridayBonusEligible === true
          ? 'YES'
          : e.fridayBonusEligible === false
          ? 'NO'
          : 'UNVERIFIED',
      basicSalaryVerifiedByAdmin: e.basicSalaryVerifiedByAdmin !== false,
      biometricUserId: e.biometricUserId || '',
      deviceEmployeeId: e.deviceEmployeeId || '',
      assignedAttendanceLocation: e.assignedAttendanceLocation || '',
      faceEnrollmentStatus: (e.faceEnrollmentStatus as BiometricEnrollmentStatus) || 'NOT_ENROLLED',
      fingerprintEnrollmentStatus:
        (e.fingerprintEnrollmentStatus as BiometricEnrollmentStatus) || 'NOT_ENROLLED',
    });
    setActiveTab('overview');
    setIsQuickEditing(true);
    if (departments.length === 0 || designations.length === 0) {
      try {
        const [depts, desigs] = await Promise.all([
          departmentService.list(apiFetch),
          designationService.list(apiFetch),
        ]);
        setDepartments(Array.isArray(depts) ? depts : []);
        setDesignations(Array.isArray(desigs) ? desigs : []);
      } catch {
        // Non-blocking fallback
      }
    }
  };

  const handleSaveQuickEdit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!data?.employee || !editForm || !canEditProfile) return;
    if (!editForm.fullName.trim()) {
      showToast('কর্মচারীর নাম খালি রাখা যাবে না।', 'error');
      return;
    }
    setSavingQuickEdit(true);
    try {
      const e = data.employee;
      const sanitizedBonus = Math.max(0, Math.round(Number(editForm.monthlyBonus ?? 0) || 0));
      await employeeService.update(apiFetch, e.id, {
        employeeCode: e.employeeCode,
        photoUrl: e.photoUrl || '',
        employmentType: e.employmentType || 'Full Time',
        employmentStatus: e.employmentStatus || 'Active',
        salaryType: e.salaryType || 'Monthly',
        monthlyBonus: sanitizedBonus,
        fullName: editForm.fullName.trim(),
        mobile: editForm.mobile.trim(),
        emergencyContact: editForm.emergencyContact.trim(),
        bloodGroup: editForm.bloodGroup.trim() || 'A+',
        email: editForm.email.trim(),
        nid: editForm.nid.trim(),
        dateOfBirth: editForm.dateOfBirth.trim(),
        joiningDate: editForm.joiningDate.trim(),
        currentAddress: editForm.currentAddress.trim(),
        permanentAddress: editForm.permanentAddress.trim(),
        departmentId: Number(editForm.departmentId || e.departmentId),
        designationId: Number(editForm.designationId || e.designationId),
        branchName: editForm.branchName.trim(),
        hasOfficialEmployeeNumber: editForm.hasOfficialEmployeeNumber,
        officialEmployeeNumber: editForm.hasOfficialEmployeeNumber
          ? editForm.officialEmployeeNumber.trim()
          : '',
        basicSalary: Number(editForm.basicSalary || 0),
        fridayBonusEligible:
          editForm.fridayBonusEligible === 'YES'
            ? true
            : editForm.fridayBonusEligible === 'NO'
            ? false
            : null,
        fridayBonusPolicyVerified: editForm.fridayBonusEligible !== 'UNVERIFIED',
        basicSalaryVerifiedByAdmin: editForm.basicSalaryVerifiedByAdmin,
        biometricUserId: editForm.biometricUserId.trim(),
        deviceEmployeeId: editForm.deviceEmployeeId.trim(),
        assignedAttendanceLocation: editForm.assignedAttendanceLocation.trim(),
        faceEnrollmentStatus: editForm.faceEnrollmentStatus,
        fingerprintEnrollmentStatus: editForm.fingerprintEnrollmentStatus,
      });
      setIsQuickEditing(false);
      showToast('কর্মচারীর তথ্য সফলভাবে আপডেট করা হয়েছে।', 'success');
      loadProfileData(selectedCalcYear, selectedCalcMonth, true);
      onUpdated?.();
    } catch (err: any) {
      showToast(err.message || 'তথ্য আপডেট করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setSavingQuickEdit(false);
    }
  };

  const handleSaveIndependentBonus = async () => {
    if (!data?.employee || !canEditSalary || savingBonus) return;
    const parsed = Number(bonusDraft);
    if (bonusDraft.trim() === '' || Number.isNaN(parsed) || parsed < 0) {
      showToast('সঠিক মাসিক বোনাস পরিমাণ (০ বা তার বেশি) লিখুন।', 'error');
      return;
    }
    const cleanBonus = Math.max(0, Math.round(parsed));
    setSavingBonus(true);
    try {
      const e = data.employee;
      await employeeService.update(apiFetch, e.id, {
        employeeCode: e.employeeCode,
        monthlyBonus: cleanBonus,
      });
      setData((prev: any) =>
        prev?.employee
          ? {
              ...prev,
              employee: {
                ...prev.employee,
                monthlyBonus: cleanBonus,
              },
            }
          : prev
      );
      setEditForm((prev) => (prev ? { ...prev, monthlyBonus: cleanBonus } : prev));
      showToast(
        `মাসিক বোনাস ${formatTaka(cleanBonus)} হিসেবে সফলভাবে সংরক্ষণ করা হয়েছে।`,
        'success'
      );
      loadProfileData(selectedCalcYear, selectedCalcMonth, true);
      onUpdated?.();
    } catch (err: any) {
      showToast(err.message || 'মাসিক বোনাস আপডেট করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setSavingBonus(false);
    }
  };

  const handleSaveFridayPolicy = async (targetChoice?: 'YES' | 'NO') => {
    if (!data?.employee || !canEditSalary || savingFridayPolicy) return;
    const nextChoice = targetChoice || fridayPolicyDraft;
    if (nextChoice === 'UNVERIFIED') {
      showToast('অনুগ্রহ করে হ্যাঁ অথবা না নির্বাচন করুন।', 'error');
      return;
    }
    const prevChoice = fridayPolicyDraft;
    const prevEmployee = data.employee;
    const eligible = nextChoice === 'YES';

    setFridayPolicyDraft(nextChoice);
    setData((prev: any) =>
      prev?.employee
        ? {
            ...prev,
            employee: {
              ...prev.employee,
              fridayBonusEligible: eligible,
              fridayBonusPolicyVerified: true,
            },
          }
        : prev
    );
    setEditForm((prev) =>
      prev ? { ...prev, fridayBonusEligible: nextChoice } : prev
    );
    setSavingFridayPolicy(true);
    try {
      await employeeService.update(apiFetch, prevEmployee.id, {
        employeeCode: prevEmployee.employeeCode,
        fridayBonusEligible: eligible,
        fridayBonusPolicyVerified: true,
      });
      showToast(
        eligible
          ? 'শুক্রবারের অতিরিক্ত বেতন প্রযোজ্য (হ্যাঁ) হিসেবে সংরক্ষিত হয়েছে।'
          : 'শুক্রবারের অতিরিক্ত বেতন প্রযোজ্য নয় (না) হিসেবে সংরক্ষিত হয়েছে।',
        'success'
      );
      loadProfileData(selectedCalcYear, selectedCalcMonth, true);
      onUpdated?.();
    } catch (err: any) {
      setFridayPolicyDraft(prevChoice);
      setData((prev: any) => (prev ? { ...prev, employee: prevEmployee } : prev));
      setEditForm((prev) =>
        prev ? { ...prev, fridayBonusEligible: prevChoice } : prev
      );
      showToast(err.message || 'শুক্রবার নীতি আপডেট করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setSavingFridayPolicy(false);
    }
  };

  if (!employeeId) return null;

  const emp = data?.employee;
  const calc = data?.currentMonthCalculation;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/45 p-4 overflow-y-auto">
      <div className="bg-white border border-[#E5E7EB] rounded-lg max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E5E7EB] bg-[#FAF9F6]">
          <div>
            <h2 className="text-lg font-bold text-[#1C1917]">কর্মচারীর বিস্তারিত প্রোফাইল</h2>
            <p className="text-xs text-[#57534E]">
              হোম রেসিপি ফুডস্ · চট্টগ্রাম, বাংলাদেশ
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-[#57534E] hover:text-[#1C1917] hover:bg-[#F5F4EF] rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {profileToast && (
            <div
              className={`mb-4 p-3 rounded-lg border text-xs flex items-center justify-between ${
                profileToast.type === 'error'
                  ? 'bg-rose-50 border-rose-300 text-rose-800'
                  : 'bg-emerald-50 border-emerald-300 text-emerald-800'
              }`}
            >
              <span>{profileToast.message}</span>
              <button
                type="button"
                onClick={() => setProfileToast(null)}
                className="ml-2 font-bold hover:opacity-70"
              >
                ✕
              </button>
            </div>
          )}

          {loading && (
            <div className="py-12 text-center text-slate-500">
              কর্মচারীর তথ্য লোড হচ্ছে...
            </div>
          )}

          {error && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
              {error}
            </div>
          )}

          {!loading && !error && emp && (
            <div className="space-y-6">
              {/* Terminated Employee Alert & Action Banner */}
              {emp.employmentStatus === 'Terminated' || Boolean(emp.terminationDate) ? (
                <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 text-[11px] font-semibold rounded border border-[#FECACA] bg-[#B91C1C] text-white">
                        অব্যাহতিপ্রাপ্ত (Terminated)
                      </span>
                      <span className="text-xs font-semibold text-[#1C1917]">
                        শেষ কর্মদিবস: <strong className="font-mono-num text-[#B91C1C]">{emp.terminationDate || '-'}</strong>
                      </span>
                      <span className="text-xs text-[#991B1B] font-medium">
                        ({emp.terminationType || 'চাকরি থেকে অব্যাহতি'})
                      </span>
                    </div>
                    <p className="text-xs text-[#7F1D1D]">
                      কারণ: <span className="font-medium text-[#1C1917]">{emp.terminationReason || 'নিয়মিত অব্যাহতি'}</span>
                      {emp.terminationNotes && ` · নোট: ${emp.terminationNotes}`}
                    </p>
                    <div className="text-[11px] text-[#57534E] flex flex-wrap items-center gap-3 pt-0.5">
                      <span>অনুমোদনকারী: <strong className="text-[#1C1917]">{emp.terminatedByName || 'Admin'}</strong></span>
                      <span>·</span>
                      <span>
                        অবস্থা:{' '}
                        {emp.finalSalarySettled ? (
                          <strong className="text-[#15803D]">চূড়ান্ত বেতন পরিশোধিত</strong>
                        ) : (
                          <strong className="text-[#B91C1C] font-bold">বকেয়া চূড়ান্ত বেতন</strong>
                        )}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {canSettle && (
                      <button
                        onClick={() => setSettlementOpen(true)}
                        className="px-3 py-1.5 text-xs font-semibold text-[#1C1917] bg-white hover:bg-[#FAF9F6] border border-[#D6D3D1] rounded-lg flex items-center gap-1.5 transition-colors"
                      >
                        <FileText className="w-3.5 h-3.5 text-[#14532D]" />
                        <span>চূড়ান্ত বেতন পে-স্লিপ / রসিদ</span>
                      </button>
                    )}
                    {canEditEmployee && (
                      <button
                        onClick={() => setRehireOpen(true)}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg flex items-center gap-1.5 transition-colors"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>পুনর্বহাল (Rehire)</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : null}

              {/* Top Identity Summary */}
              {(() => {
                const numInfo = formatEmployeeNumberDisplay(emp);
                return (
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-6 border-b border-[#E5E7EB]">
                    <div className="flex items-center gap-4">
                      {emp.photoUrl ? (
                        <img
                          src={emp.photoUrl}
                          alt={emp.fullName}
                          referrerPolicy="no-referrer"
                          className="w-16 h-16 rounded-lg object-cover border border-[#E5E7EB]"
                        />
                      ) : (
                        <div className="w-16 h-16 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] flex items-center justify-center text-[#14532D] font-bold text-xl">
                          {emp.fullName.charAt(0)}
                        </div>
                      )}
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-xl font-bold text-[#1C1917]">{emp.fullName}</h3>
                          <span
                            className={`text-xs font-mono-num ${
                              numInfo.isOfficial ? 'text-[#57534E] font-semibold' : 'text-[#B45309] font-medium'
                            }`}
                          >
                            · {numInfo.display}
                          </span>
                          {numInfo.systemId && numInfo.systemId !== numInfo.display && (
                            <span className="text-[11px] font-mono-num text-[#78716C]">
                              · সিস্টেম ID: {numInfo.systemId}
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-[#57534E] mt-0.5">
                          {emp.designationName} · {emp.departmentName} বিভাগ
                          {emp.branchName ? ` · শাখা: ${emp.branchName}` : ''}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#57534E] mt-1">
                          <span>{getEmploymentStatusLabel(emp.employmentStatus, language)}</span>
                          <span>·</span>
                          <span>{emp.employmentType}</span>
                          <span>·</span>
                          <span>
                            আজকের অবস্থা:{' '}
                            <strong
                              className={
                                emp.todayStatus === 'PRESENT'
                                  ? 'text-[#15803D]'
                                  : emp.todayStatus === 'ABSENT'
                                  ? 'text-[#B91C1C]'
                                  : emp.todayStatus === 'TERMINATED'
                                  ? 'text-[#B91C1C]'
                                  : 'text-[#B45309]'
                              }
                            >
                              {emp.todayStatus === 'PRESENT'
                                ? 'উপস্থিত'
                                : emp.todayStatus === 'ABSENT'
                                ? 'অনুপস্থিত'
                                : emp.todayStatus === 'LEAVE'
                                ? 'ছুটিতে'
                                : emp.todayStatus === 'TERMINATED'
                                ? 'অব্যাহতিপ্রাপ্ত'
                                : 'নিষ্ক্রিয়'}
                            </strong>
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row items-end gap-2.5">
                      {canViewSalary && (
                        <div className="bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg px-4 py-3 text-right">
                          <div className="text-xs text-[#57534E]">মূল বেতন ({emp.salaryType})</div>
                          <div className="text-lg font-bold font-mono-num text-[#1C1917]">
                            {formatTaka(emp.basicSalary)}
                          </div>
                          <div className="text-xs text-[#57534E] mt-0.5">
                            মাসিক বোনাস:{' '}
                            <span className="font-mono-num font-semibold text-[#14532D]">
                              {formatTaka(
                                emp.monthlyBonus !== undefined && emp.monthlyBonus !== null
                                  ? emp.monthlyBonus
                                  : 150
                              )}
                            </span>
                          </div>
                          <div className="text-xs text-[#57534E] mt-0.5">
                            শুক্রবার অতিরিক্ত বেতন:{' '}
                            {emp.fridayBonusEligible === true ? (
                              <span className="font-semibold text-[#15803D]">হ্যাঁ</span>
                            ) : emp.fridayBonusEligible === false ? (
                              <span className="font-semibold text-[#57534E]">না</span>
                            ) : (
                              <span className="font-semibold text-[#B45309]">যাচাই বাকি</span>
                            )}
                          </div>
                          {emp.basicSalaryVerifiedByAdmin === false && (
                            <div className="text-[11px] text-[#B45309] font-medium mt-0.5">
                              বেতন যাচাই বাকি (অস্থায়ী)
                            </div>
                          )}
                        </div>
                      )}
                      {(canEditProfile || canEditEmployee) && (
                        <div className="flex flex-wrap items-center gap-2">
                          {canEditProfile && (
                            <button
                              type="button"
                              onClick={() => (isQuickEditing ? setIsQuickEditing(false) : startQuickEdit())}
                              className="px-3 py-2 text-xs font-semibold text-[#14532D] bg-[#F0FDF4] hover:bg-[#DCFCE7] border border-[#BBF7D0] rounded-lg flex items-center gap-1.5 transition-colors"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                              <span>{isQuickEditing ? 'সম্পাদনা বাতিল' : 'তথ্য সম্পূর্ণ করুন'}</span>
                            </button>
                          )}
                          {canEditEmployee && emp.employmentStatus !== 'Terminated' && !emp.terminationDate && (
                            <button
                              onClick={() => setTerminateOpen(true)}
                              className="px-3 py-2 text-xs font-semibold text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-lg flex items-center gap-1.5 transition-colors"
                              title="কর্মচারীকে চাকরি থেকে অব্যাহতি দিন"
                            >
                              <UserX className="w-3.5 h-3.5" />
                              <span>অব্যাহতি দিন</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Interactive Tabs */}
              <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F5F4EF] border border-[#E5E7EB] rounded-lg">
                <button
                  onClick={() => setActiveTab('overview')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    activeTab === 'overview'
                      ? 'bg-[#14532D] text-white font-semibold'
                      : 'text-[#57534E] hover:text-[#1C1917]'
                  }`}
                >
                  সাধারণ তথ্য
                </button>
                {canViewLeaves && (
                  <button
                    onClick={() => setActiveTab('leaves')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      activeTab === 'leaves'
                        ? 'bg-[#14532D] text-white font-semibold'
                        : 'text-[#57534E] hover:text-[#1C1917]'
                    }`}
                  >
                    ছুটির ইতিহাস ({data.leaves?.length || 0})
                  </button>
                )}
                {canViewAbsences && (
                  <button
                    onClick={() => setActiveTab('absences')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      activeTab === 'absences'
                        ? 'bg-[#14532D] text-white font-semibold'
                        : 'text-[#57534E] hover:text-[#1C1917]'
                    }`}
                  >
                    অনুপস্থিতির ইতিহাস ({data.absences?.length || 0})
                  </button>
                )}

                {canViewAdvances && (
                  <button
                    onClick={() => setActiveTab('advances')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      activeTab === 'advances'
                        ? 'bg-[#14532D] text-white font-semibold'
                        : 'text-[#57534E] hover:text-[#1C1917]'
                    }`}
                  >
                    অগ্রিম টাকা ({data.advances?.length || 0})
                  </button>
                )}
                {canViewSnacks && (
                  <button
                    onClick={() => setActiveTab('snacks')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      activeTab === 'snacks'
                        ? 'bg-[#14532D] text-white font-semibold'
                        : 'text-[#57534E] hover:text-[#1C1917]'
                    }`}
                  >
                    নাস্তা ক্রয় ({data.snacks?.length || 0})
                  </button>
                )}
                {canViewSalary && (
                  <button
                    onClick={() => setActiveTab('salary')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      activeTab === 'salary'
                        ? 'bg-[#14532D] text-white font-semibold'
                        : 'text-[#57534E] hover:text-[#1C1917]'
                    }`}
                  >
                    বেতন ও ওভারটাইম হিসাব
                  </button>
                )}
                {canViewSalary &&
                  Array.isArray(data.historicalPayrollRecords) &&
                  data.historicalPayrollRecords.length > 0 && (
                    <button
                      onClick={() => setActiveTab('historical')}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                        activeTab === 'historical'
                          ? 'bg-[#14532D] text-white font-semibold'
                          : 'text-[#57534E] hover:text-[#1C1917]'
                      }`}
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>পূর্ববর্তী পে-রোল রেকর্ড ({data.historicalPayrollRecords.length})</span>
                    </button>
                  )}
                {(canViewDocs || canUploadDocs) && (
                  <button
                    onClick={() => {
                      setActiveTab('documents');
                      loadDocuments(emp.id);
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                      activeTab === 'documents'
                        ? 'bg-[#14532D] text-white font-semibold'
                        : 'text-[#57534E] hover:text-[#1C1917]'
                    }`}
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>নথিপত্র ({docsList.length})</span>
                  </button>
                )}
              </div>

              {/* Tab Content: Overview */}
              {activeTab === 'overview' && (() => {
                let parsedRehireHistory: any[] = [];
                try {
                  parsedRehireHistory =
                    typeof emp.rehireHistory === 'string'
                      ? JSON.parse(emp.rehireHistory)
                      : Array.isArray(emp.rehireHistory)
                      ? emp.rehireHistory
                      : [];
                } catch {
                  parsedRehireHistory = [];
                }

                const completeness = computeProfileCompleteness(emp);
                const numInfo = formatEmployeeNumberDisplay(emp);

                return (
                  <div className="space-y-6">
                    {/* Progressive Profile Completion Status Banner */}
                    <div className="bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg p-4 space-y-2.5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <CheckCircle2
                            className={`w-4 h-4 ${
                              completeness.status === 'COMPLETE'
                                ? 'text-[#15803D]'
                                : completeness.status === 'PARTIAL'
                                ? 'text-[#B45309]'
                                : 'text-[#B91C1C]'
                            }`}
                          />
                          <span className="text-xs font-bold text-[#1C1917]">
                            প্রোফাইল সম্পূর্ণতা: {completeness.label}
                          </span>
                          <span className="text-xs font-mono-num text-[#57534E]">
                            ({completeness.filledFieldsCount}/{completeness.totalTrackedFields} · {completeness.percent}%)
                          </span>
                        </div>
                        {canEditProfile && !isQuickEditing && completeness.missingFields.length > 0 && (
                          <button
                            type="button"
                            onClick={startQuickEdit}
                            className="text-xs font-semibold text-[#14532D] hover:text-[#0F3F22] underline self-start sm:self-auto"
                          >
                            এখনই বাকি তথ্য পূরণ করুন
                          </button>
                        )}
                      </div>
                      <div className="w-full h-1.5 bg-[#E5E7EB] rounded-sm overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            completeness.status === 'COMPLETE'
                              ? 'bg-[#15803D]'
                              : completeness.status === 'PARTIAL'
                              ? 'bg-[#B45309]'
                              : 'bg-[#B91C1C]'
                          }`}
                          style={{ width: `${completeness.percent}%` }}
                        />
                      </div>
                      {completeness.missingFields.length > 0 && (
                        <p className="text-xs text-[#57534E]">
                          বাকি থাকা তথ্য: <span className="font-medium text-[#1C1917]">{completeness.missingFields.join(', ')}</span>
                        </p>
                      )}
                    </div>

                    {/* Inline Progressive Profile Edit Form (Admin / Super Admin) */}
                    {canEditProfile && isQuickEditing && editForm && (
                      <form
                        onSubmit={handleSaveQuickEdit}
                        className="border border-[#BBF7D0] bg-[#F0FDF4]/60 rounded-lg p-4 space-y-4"
                      >
                        <div className="flex items-center justify-between border-b border-[#BBF7D0] pb-2">
                          <h4 className="text-sm font-bold text-slate-900">
                            তথ্য সম্পূর্ণ ও হালনাগাদ করুন
                          </h4>
                          <button
                            type="button"
                            onClick={() => setIsQuickEditing(false)}
                            className="text-xs text-slate-500 hover:text-slate-800"
                          >
                            বাতিল
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">নাম *</label>
                            <input
                              type="text"
                              required
                              value={editForm.fullName}
                              onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">মোবাইল নম্বর (ঐচ্ছিক)</label>
                            <input
                              type="text"
                              placeholder="01XXXXXXXXX"
                              value={editForm.mobile}
                              onChange={(e) => setEditForm({ ...editForm, mobile: e.target.value })}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono-num"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">যোগদানের তারিখ (ঐচ্ছিক)</label>
                            <input
                              type="date"
                              value={editForm.joiningDate}
                              onChange={(e) => setEditForm({ ...editForm, joiningDate: e.target.value })}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono-num"
                            />
                          </div>

                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">জরুরি যোগাযোগ</label>
                            <input
                              type="text"
                              placeholder="নাম / মোবাইল"
                              value={editForm.emergencyContact}
                              onChange={(e) =>
                                setEditForm({ ...editForm, emergencyContact: e.target.value })
                              }
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">NID নম্বর</label>
                            <input
                              type="text"
                              value={editForm.nid}
                              onChange={(e) => setEditForm({ ...editForm, nid: e.target.value })}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono-num"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">জন্মতারিখ</label>
                            <input
                              type="date"
                              value={editForm.dateOfBirth}
                              onChange={(e) => setEditForm({ ...editForm, dateOfBirth: e.target.value })}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono-num"
                            />
                          </div>

                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">রক্তের গ্রুপ</label>
                            <select
                              value={editForm.bloodGroup}
                              onChange={(e) => setEditForm({ ...editForm, bloodGroup: e.target.value })}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                            >
                              {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
                                <option key={bg} value={bg}>
                                  {bg}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">Email</label>
                            <input
                              type="email"
                              value={editForm.email}
                              onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">শাখা / লোকেশন</label>
                            <input
                              type="text"
                              placeholder="কর্মস্থল / শাখার নাম"
                              value={editForm.branchName}
                              onChange={(e) => setEditForm({ ...editForm, branchName: e.target.value })}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                            />
                          </div>

                          {departments.length > 0 && (
                            <div>
                              <label className="block font-semibold text-slate-700 mb-1">বিভাগ</label>
                              <select
                                value={editForm.departmentId}
                                onChange={(e) =>
                                  setEditForm({ ...editForm, departmentId: Number(e.target.value) })
                                }
                                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                              >
                                {departments.map((d) => (
                                  <option key={d.id} value={d.id}>
                                    {d.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}

                          {designations.length > 0 && (
                            <div>
                              <label className="block font-semibold text-slate-700 mb-1">পদবি</label>
                              <select
                                value={editForm.designationId}
                                onChange={(e) =>
                                  setEditForm({ ...editForm, designationId: Number(e.target.value) })
                                }
                                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                              >
                                {designations.map((d) => (
                                  <option key={d.id} value={d.id}>
                                    {d.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}

                          <div>
                            <label className="block font-semibold text-[#1C1917] mb-1">মূল বেতন (৳)</label>
                            <input
                              type="number"
                              min={0}
                              value={editForm.basicSalary}
                              onChange={(e) =>
                                setEditForm({ ...editForm, basicSalary: Number(e.target.value || 0) })
                              }
                              className="w-full px-2.5 py-1.5 bg-white border border-[#D6D3D1] rounded-lg font-mono-num"
                            />
                          </div>

                          <div>
                            <label className="block font-semibold text-[#1C1917] mb-1">
                              মাসিক বোনাস / চুল কাটার বোনাস (৳)
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={editForm.monthlyBonus}
                              onChange={(e) =>
                                setEditForm({
                                  ...editForm,
                                  monthlyBonus: Math.max(0, Number(e.target.value || 0)),
                                })
                              }
                              className="w-full px-2.5 py-1.5 bg-white border border-[#D6D3D1] rounded-lg font-mono-num"
                            />
                          </div>

                          <div>
                            <label className="block font-semibold text-[#1C1917] mb-1">
                              শুক্রবারের অতিরিক্ত বেতন প্রযোজ্য
                            </label>
                            <select
                              value={editForm.fridayBonusEligible}
                              onChange={(e) =>
                                setEditForm({
                                  ...editForm,
                                  fridayBonusEligible: e.target.value as
                                    | 'YES'
                                    | 'NO'
                                    | 'UNVERIFIED',
                                })
                              }
                              className="w-full px-2.5 py-1.5 bg-white border border-[#D6D3D1] rounded-lg"
                            >
                              <option value="YES">হ্যাঁ (অতিরিক্ত বেতন প্রযোজ্য)</option>
                              <option value="NO">না (অতিরিক্ত বেতন প্রযোজ্য নয়)</option>
                              <option value="UNVERIFIED">যাচাই বাকি</option>
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">বর্তমান ঠিকানা</label>
                            <input
                              type="text"
                              value={editForm.currentAddress}
                              onChange={(e) =>
                                setEditForm({ ...editForm, currentAddress: e.target.value })
                              }
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">স্থায়ী ঠিকানা</label>
                            <input
                              type="text"
                              value={editForm.permanentAddress}
                              onChange={(e) =>
                                setEditForm({ ...editForm, permanentAddress: e.target.value })
                              }
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
                          <div className="bg-white border border-slate-200 rounded-lg p-2.5 space-y-2">
                            <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={editForm.hasOfficialEmployeeNumber}
                                onChange={(e) =>
                                  setEditForm({
                                    ...editForm,
                                    hasOfficialEmployeeNumber: e.target.checked,
                                  })
                                }
                              />
                              <span>অফিসিয়াল নম্বর (নং) আছে</span>
                            </label>
                            {editForm.hasOfficialEmployeeNumber && (
                              <input
                                type="text"
                                placeholder="কর্মচারী নম্বর লিখুন"
                                value={editForm.officialEmployeeNumber}
                                onChange={(e) =>
                                  setEditForm({
                                    ...editForm,
                                    officialEmployeeNumber: e.target.value,
                                  })
                                }
                                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg font-mono-num"
                              />
                            )}
                          </div>

                          <div className="bg-white border border-slate-200 rounded-lg p-2.5 flex items-center">
                            <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={editForm.basicSalaryVerifiedByAdmin}
                                onChange={(e) =>
                                  setEditForm({
                                    ...editForm,
                                    basicSalaryVerifiedByAdmin: e.target.checked,
                                  })
                                }
                              />
                              <span>মূল বেতন এডমিন কর্তৃক যাচাইকৃত</span>
                            </label>
                          </div>
                        </div>

                        {/* Biometric Readiness Fields */}
                        <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2.5">
                          <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                            <Fingerprint className="w-4 h-4 text-emerald-700" />
                            <span>ভবিষ্যৎ বায়োমেট্রিক হাজিরা প্রস্তুতি</span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                            <div>
                              <label className="block text-slate-600 mb-1">Biometric User ID</label>
                              <input
                                type="text"
                                placeholder="অসংযুক্ত"
                                value={editForm.biometricUserId}
                                onChange={(e) =>
                                  setEditForm({ ...editForm, biometricUserId: e.target.value })
                                }
                                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg font-mono-num"
                              />
                            </div>
                            <div>
                              <label className="block text-slate-600 mb-1">Device Employee ID</label>
                              <input
                                type="text"
                                placeholder="অসংযুক্ত"
                                value={editForm.deviceEmployeeId}
                                onChange={(e) =>
                                  setEditForm({ ...editForm, deviceEmployeeId: e.target.value })
                                }
                                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg font-mono-num"
                              />
                            </div>
                            <div>
                              <label className="block text-slate-600 mb-1">নির্ধারিত লোকেশন</label>
                              <input
                                type="text"
                                placeholder="হোম রেসিপি শাখা"
                                value={editForm.assignedAttendanceLocation}
                                onChange={(e) =>
                                  setEditForm({
                                    ...editForm,
                                    assignedAttendanceLocation: e.target.value,
                                  })
                                }
                                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg"
                              />
                            </div>
                            <div>
                              <label className="block text-slate-600 mb-1">Face Enrollment</label>
                              <select
                                value={editForm.faceEnrollmentStatus}
                                onChange={(e) =>
                                  setEditForm({
                                    ...editForm,
                                    faceEnrollmentStatus: e.target.value as BiometricEnrollmentStatus,
                                  })
                                }
                                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg"
                              >
                                <option value="NOT_ENROLLED">অসংযুক্ত (Unenrolled)</option>
                                <option value="PENDING">প্রক্রিয়াধীন (Pending)</option>
                                <option value="ENROLLED">এনরোল্ড (Enrolled)</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-slate-600 mb-1">Fingerprint Enrollment</label>
                              <select
                                value={editForm.fingerprintEnrollmentStatus}
                                onChange={(e) =>
                                  setEditForm({
                                    ...editForm,
                                    fingerprintEnrollmentStatus: e
                                      .target.value as BiometricEnrollmentStatus,
                                  })
                                }
                                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg"
                              >
                                <option value="NOT_ENROLLED">অসংযুক্ত (Unenrolled)</option>
                                <option value="PENDING">প্রক্রিয়াধীন (Pending)</option>
                                <option value="ENROLLED">এনরোল্ড (Enrolled)</option>
                              </select>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setIsQuickEditing(false)}
                            className="px-3 py-1.5 text-xs font-medium text-[#1C1917] bg-white border border-[#D6D3D1] rounded-lg hover:bg-[#FAF9F6]"
                          >
                            বাতিল
                          </button>
                          <button
                            type="submit"
                            disabled={savingQuickEdit}
                            className="px-4 py-1.5 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] disabled:opacity-60 rounded-lg flex items-center gap-1.5"
                          >
                            <Save className="w-3.5 h-3.5" />
                            <span>{savingQuickEdit ? 'সংরক্ষণ হচ্ছে...' : 'পরিবর্তন সংরক্ষণ করুন'}</span>
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Independent Monthly Bonus & Friday Extra Salary Policy Cards (Admin / Super Admin) */}
                    {canEditSalary && (
                      <div className="space-y-3">
                        <div className="bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="text-xs font-bold text-[#1C1917]">
                                শুক্রবারের অতিরিক্ত বেতন প্রযোজ্য
                              </h4>
                              {emp.fridayBonusEligible === true ? (
                                <span className="text-[11px] font-semibold text-[#15803D]">
                                  · বর্তমান নীতি: হ্যাঁ
                                </span>
                              ) : emp.fridayBonusEligible === false ? (
                                <span className="text-[11px] font-semibold text-[#57534E]">
                                  · বর্তমান নীতি: না
                                </span>
                              ) : (
                                <span className="text-[11px] font-semibold text-[#B45309]">
                                  · যাচাই বাকি (নির্বাচন প্রয়োজন)
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[#57534E]">
                              শুক্রবারে উপস্থিত থাকলে অতিরিক্ত ১ দিনের বেতন যুক্ত হবে।
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                              type="button"
                              aria-pressed={fridayPolicyDraft === 'YES'}
                              onClick={() => handleSaveFridayPolicy('YES')}
                              disabled={savingFridayPolicy}
                              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md border transition-colors cursor-pointer disabled:opacity-60 ${
                                fridayPolicyDraft === 'YES'
                                  ? 'bg-[#14532D] border-[#14532D] text-white'
                                  : 'bg-white border-[#D6D3D1] text-[#1C1917] hover:bg-[#F0FDF4]'
                              }`}
                            >
                              হ্যাঁ
                            </button>
                            <button
                              type="button"
                              aria-pressed={fridayPolicyDraft === 'NO'}
                              onClick={() => handleSaveFridayPolicy('NO')}
                              disabled={savingFridayPolicy}
                              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md border transition-colors cursor-pointer disabled:opacity-60 ${
                                fridayPolicyDraft === 'NO'
                                  ? 'bg-[#1C1917] border-[#1C1917] text-white'
                                  : 'bg-white border-[#D6D3D1] text-[#1C1917] hover:bg-[#F5F4EF]'
                              }`}
                            >
                              না
                            </button>
                          </div>
                        </div>

                        <div className="bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                          <div className="space-y-1">
                            <h4 className="text-xs font-bold text-[#1C1917]">
                              মাসিক বোনাস সেটিং (চুল কাটার বোনাস)
                            </h4>
                            <p className="text-[11px] text-[#57534E]">
                              ডিফল্ট ১৫০ ৳; প্রয়োজনে ০ বা কাস্টম পরিমাণ নির্ধারণ করুন।
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => setBonusDraft('150')}
                              className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-md border transition-colors ${
                                bonusDraft === '150'
                                  ? 'bg-[#F0FDF4] border-[#14532D] text-[#14532D]'
                                  : 'bg-white border-[#D6D3D1] text-[#57534E] hover:bg-[#F5F4EF]'
                              }`}
                            >
                              ১৫০ ৳ (ডিফল্ট)
                            </button>
                            <button
                              type="button"
                              onClick={() => setBonusDraft('0')}
                              className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-md border transition-colors ${
                                bonusDraft === '0'
                                  ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                                  : 'bg-white border-[#D6D3D1] text-[#57534E] hover:bg-[#F5F4EF]'
                              }`}
                            >
                              ০ ৳ (প্রযোজ্য নয়)
                            </button>
                            <input
                              type="number"
                              min={0}
                              value={bonusDraft}
                              onChange={(e) => setBonusDraft(e.target.value)}
                              className="w-24 px-2.5 py-1.5 text-xs bg-white border border-[#D6D3D1] rounded-lg font-mono-num text-right"
                              aria-label="মাসিক বোনাস (৳)"
                            />
                            <button
                              type="button"
                              onClick={handleSaveIndependentBonus}
                              disabled={savingBonus}
                              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] disabled:opacity-60 rounded-lg flex items-center gap-1.5 whitespace-nowrap"
                            >
                              <Save className="w-3.5 h-3.5" />
                              <span>{savingBonus ? 'সংরক্ষণ হচ্ছে...' : 'বোনাস সংরক্ষণ করুন'}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div className="space-y-4">
                        <h4 className="text-sm font-semibold text-slate-900 border-b border-slate-200 pb-2">
                          ব্যক্তিগত ও যোগাযোগের তথ্য
                        </h4>
                        <div className="space-y-3 text-sm">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 flex items-center gap-2">
                              <User className="w-4 h-4" /> অফিসিয়াল নম্বর
                            </span>
                            <span className="font-mono-num font-medium text-slate-900">
                              {numInfo.display}
                              {numInfo.systemId && numInfo.systemId !== numInfo.display && (
                                <span className="text-xs text-slate-400 ml-1.5">
                                  ({numInfo.systemId})
                                </span>
                              )}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 flex items-center gap-2">
                              <Phone className="w-4 h-4" /> মোবাইল নম্বর
                            </span>
                            <span className="font-mono-num font-medium text-slate-900">
                              {emp.mobile || 'প্রদান করা হয়নি'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 flex items-center gap-2">
                              <Phone className="w-4 h-4 text-amber-600" /> জরুরী যোগাযোগ
                            </span>
                            <span className="font-mono-num font-medium text-slate-900">
                              {emp.emergencyContact || 'প্রদান করা হয়নি'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 flex items-center gap-2">
                              <Mail className="w-4 h-4" /> Email
                            </span>
                            <span className="text-slate-900">{emp.email || 'প্রদান করা হয়নি'}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 flex items-center gap-2">
                              <CreditCard className="w-4 h-4" /> NID নম্বর
                            </span>
                            <span className="font-mono-num text-slate-900">
                              {emp.nid || 'প্রদান করা হয়নি'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-[#57534E] flex items-center gap-2">
                              <User className="w-4 h-4 text-[#B91C1C]" /> রক্তের গ্রুপ
                            </span>
                            <span className="font-bold text-[#B91C1C]">
                              {emp.bloodGroup || 'A+'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 flex items-center gap-2">
                              <Calendar className="w-4 h-4" /> জন্ম তারিখ
                            </span>
                            <span className="font-mono-num text-slate-900">
                              {emp.dateOfBirth || 'প্রদান করা হয়নি'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-4">
                        <h4 className="text-sm font-semibold text-slate-900 border-b border-slate-200 pb-2">
                          চাকরি ও ঠিকানা সংক্রান্ত তথ্য
                        </h4>
                        <div className="space-y-3 text-sm">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 flex items-center gap-2">
                              <Briefcase className="w-4 h-4" /> বিভাগ ও পদবি
                            </span>
                            <span className="font-medium text-slate-900">
                              {emp.departmentName} · {emp.designationName}
                              {emp.branchName ? ` · ${emp.branchName}` : ''}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 flex items-center gap-2">
                              <Clock className="w-4 h-4" /> বর্তমান যোগদানের তারিখ
                            </span>
                            <span className="font-mono-num text-slate-900">
                              {emp.joiningDate || 'প্রদান করা হয়নি'}
                            </span>
                          </div>
                          <div className="flex items-start justify-between gap-4">
                            <span className="text-slate-500 flex items-center gap-2 shrink-0">
                              <MapPin className="w-4 h-4" /> বর্তমান ঠিকানা
                            </span>
                            <span className="text-slate-900 text-right">
                              {emp.currentAddress || 'প্রদান করা হয়নি'}
                            </span>
                          </div>
                          <div className="flex items-start justify-between gap-4">
                            <span className="text-slate-500 flex items-center gap-2 shrink-0">
                              <MapPin className="w-4 h-4" /> স্থায়ী ঠিকানা
                            </span>
                            <span className="text-slate-900 text-right">
                              {emp.permanentAddress || 'প্রদান করা হয়নি'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Future Biometric Attendance Readiness Summary */}
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-bold text-slate-800 flex items-center gap-2">
                          <Fingerprint className="w-4 h-4 text-emerald-700" />
                          <span>ভবিষ্যৎ বায়োমেট্রিক হাজিরা প্রস্তুতি (Biometric Readiness)</span>
                        </h4>
                        <span className="text-[11px] text-slate-500">
                          ডিভাইস যুক্ত হলে ম্যাপিং করা যাবে
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                        <div>
                          <div className="text-slate-500">Biometric User ID</div>
                          <div className="font-mono-num font-medium text-slate-900 mt-0.5">
                            {emp.biometricUserId || 'অসংযুক্ত'}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">Device Employee ID</div>
                          <div className="font-mono-num font-medium text-slate-900 mt-0.5">
                            {emp.deviceEmployeeId || 'অসংযুক্ত'}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">নির্ধারিত লোকেশন</div>
                          <div className="font-medium text-slate-900 mt-0.5">
                            {emp.assignedAttendanceLocation || emp.branchName || 'নির্ধারিত নয়'}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">Face Enrollment</div>
                          <div className="font-medium text-slate-900 mt-0.5">
                            {getBiometricStatusLabel(emp.faceEnrollmentStatus)}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">Fingerprint Enrollment</div>
                          <div className="font-medium text-slate-900 mt-0.5">
                            {getBiometricStatusLabel(emp.fingerprintEnrollmentStatus)}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Previous Employment Tenures History Table */}
                    {parsedRehireHistory.length > 0 && (
                      <div className="border border-slate-200 rounded-lg overflow-hidden mt-4">
                        <div className="bg-slate-50 px-4 py-2.5 font-bold text-slate-800 text-xs border-b border-slate-200 flex items-center gap-2">
                          <Clock className="w-4 h-4 text-emerald-700" />
                          <span>পূর্ববর্তী চাকুরির ইতিহাস ও কর্মমেয়াদ (Previous Employment Tenures)</span>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-slate-100 text-slate-700 border-b border-slate-200">
                              <tr>
                                <th className="py-2.5 px-3">মেয়াদ নং</th>
                                <th className="py-2.5 px-3">পূর্বের যোগদানের তারিখ</th>
                                <th className="py-2.5 px-3">শেষ কর্মদিবস</th>
                                <th className="py-2.5 px-3">অব্যাহতির ধরন ও কারণ</th>
                                <th className="py-2.5 px-3">পুনর্বহালের তারিখ ও নোট</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200">
                              {parsedRehireHistory.map((h: any, i: number) => (
                                <tr key={i} className="hover:bg-slate-50">
                                  <td className="py-2.5 px-3 font-mono-num font-semibold text-slate-700">
                                    #{i + 1}
                                  </td>
                                  <td className="py-2.5 px-3 font-mono-num">{h.joiningDate || '-'}</td>
                                  <td className="py-2.5 px-3 font-mono-num text-rose-700 font-semibold">
                                    {h.terminationDate || '-'}
                                  </td>
                                  <td className="py-2.5 px-3">
                                    <span className="font-semibold text-slate-800">
                                      {h.terminationType || 'অব্যাহতি'}
                                    </span>
                                    {h.terminationReason && (
                                      <div className="text-[11px] text-slate-500 italic mt-0.5">
                                        {h.terminationReason}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3">
                                    <span className="font-mono-num text-emerald-700 font-semibold">
                                      {h.rehireDate || h.rehiredAt?.split('T')[0] || '-'}
                                    </span>
                                    {h.rehireNotes && (
                                      <div className="text-[11px] text-slate-500 mt-0.5">
                                        {h.rehireNotes}
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Tab Content: Leaves */}
              {canViewLeaves && activeTab === 'leaves' && (
                <div>
                  {data.leaves?.length === 0 ? (
                    <p className="text-sm text-slate-500 py-8 text-center">
                      কোনো ছুটির রেকর্ড পাওয়া যায়নি।
                    </p>
                  ) : (
                    <div className="overflow-x-auto border border-slate-200 rounded-lg">
                      <table className="w-full text-left text-sm">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <tr>
                            <th className="py-2.5 px-4">ছুটির ধরন</th>
                            <th className="py-2.5 px-4">শুরুর তারিখ</th>
                            <th className="py-2.5 px-4">শেষ তারিখ</th>
                            <th className="py-2.5 px-4 text-right">মোট দিন</th>
                            <th className="py-2.5 px-4">কারণ</th>
                            <th className="py-2.5 px-4">অবস্থা</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {data.leaves.map((lv: any) => (
                            <tr key={lv.id} className="hover:bg-slate-50">
                              <td className="py-2.5 px-4 font-medium">
                                {getLeaveTypeLabel(lv.leaveType, language)}
                              </td>
                              <td className="py-2.5 px-4 font-mono-num">{lv.startDate}</td>
                              <td className="py-2.5 px-4 font-mono-num">{lv.endDate}</td>
                              <td className="py-2.5 px-4 text-right font-mono-num">
                                {lv.totalDays} দিন
                              </td>
                              <td className="py-2.5 px-4 text-slate-600">{lv.reason}</td>
                              <td className="py-2.5 px-4">{lv.status}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* Tab Content: Absences */}
              {canViewAbsences && activeTab === 'absences' && (
                <div>
                  {data.absences?.length === 0 ? (
                    <p className="text-sm text-slate-500 py-8 text-center">
                      কোনো অনুপস্থিতির রেকর্ড পাওয়া যায়নি।
                    </p>
                  ) : (
                    <div className="overflow-x-auto border border-slate-200 rounded-lg">
                      <table className="w-full text-left text-sm">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <tr>
                            <th className="py-2.5 px-4">তারিখ</th>
                            <th className="py-2.5 px-4">কারণ</th>
                            <th className="py-2.5 px-4">যুক্ত করেছেন</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {data.absences.map((ab: any) => (
                            <tr key={ab.id} className="hover:bg-slate-50">
                              <td className="py-2.5 px-4 font-mono-num font-medium">
                                {ab.date}
                              </td>
                              <td className="py-2.5 px-4 text-slate-600">{ab.reason}</td>
                              <td className="py-2.5 px-4 text-slate-500">{ab.addedByName}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* Tab Content: Advances (Admin / Super Admin Only) */}
              {canViewAdvances && activeTab === 'advances' && (
                <div>
                  {data.advances?.length === 0 ? (
                    <p className="text-sm text-slate-500 py-8 text-center">
                      কোনো অগ্রিম টাকার রেকর্ড পাওয়া যায়নি।
                    </p>
                  ) : (
                    <div className="overflow-x-auto border border-slate-200 rounded-lg">
                      <table className="w-full text-left text-sm">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <tr>
                            <th className="py-2.5 px-4">তারিখ</th>
                            <th className="py-2.5 px-4">কারণ</th>
                            <th className="py-2.5 px-4">মন্তব্য</th>
                            <th className="py-2.5 px-4 text-right">পরিমাণ</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {data.advances.map((ad: any) => (
                            <tr key={ad.id} className="hover:bg-slate-50">
                              <td className="py-2.5 px-4 font-mono-num">{ad.date}</td>
                              <td className="py-2.5 px-4">{ad.reason}</td>
                              <td className="py-2.5 px-4 text-slate-500">{ad.remarks}</td>
                              <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-slate-900">
                                {formatTaka(ad.amount)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* Tab Content: Snacks (Admin / Super Admin Only) */}
              {canViewSnacks && activeTab === 'snacks' && (
                <div>
                  {data.snacks?.length === 0 ? (
                    <p className="text-sm text-slate-500 py-8 text-center">
                      কোনো নাস্তা ক্রয়ের রেকর্ড পাওয়া যায়নি।
                    </p>
                  ) : (
                    <div className="overflow-x-auto border border-slate-200 rounded-lg">
                      <table className="w-full text-left text-sm">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <tr>
                            <th className="py-2.5 px-4">তারিখ</th>
                            <th className="py-2.5 px-4">বিবরণ</th>
                            <th className="py-2.5 px-4 text-right">পরিমাণ (সংখ্যা)</th>
                            <th className="py-2.5 px-4 text-right">টাকা</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {data.snacks.map((sn: any) => (
                            <tr key={sn.id} className="hover:bg-slate-50">
                              <td className="py-2.5 px-4 font-mono-num">{sn.date}</td>
                              <td className="py-2.5 px-4">{sn.itemDescription}</td>
                              <td className="py-2.5 px-4 text-right font-mono-num">
                                {sn.quantity}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono-num font-semibold">
                                {formatTaka(sn.amount)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* Tab Content: Live Salary & Overtime Calculation */}
              {canViewSalary && activeTab === 'salary' && calc && (
                <div className="space-y-6">
                  <div className="bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg p-4 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E5E7EB] pb-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-bold text-[#1C1917]">
                            মাসিক বেতন, ক্যালেন্ডার ও শুক্রবার ওভারটাইম হিসাব ({getMonthLabel(calc.month, language)}{' '}
                            {calc.year})
                          </h4>
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${
                              calc.isFinalizedSnapshot
                                ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                                : 'bg-white border-[#D6D3D1] text-[#57534E]'
                            }`}
                          >
                            {calc.isFinalizedSnapshot ? 'অনুমোদিত (লাইভ সিঙ্ক)' : 'লাইভ হিসাব'}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#57534E] mt-0.5">
                          ক্যালেন্ডার দিন: {calc.totalCalendarDays} দিন · কার্যদিবস: {calc.totalWorkingDaysInMonth} দিন · শুক্রবার: {calc.totalFridaysInMonth} টি
                          {calc.isLeapYearMonth ? ' · লিপ ইয়ার (২৯ দিন)' : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          value={selectedCalcMonth}
                          onChange={(e) => {
                            const nextMonth = Number(e.target.value);
                            setSelectedCalcMonth(nextMonth);
                            loadProfileData(selectedCalcYear, nextMonth, true);
                          }}
                          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                        >
                          {BENGALI_MONTHS.map((m) => (
                            <option key={m.value} value={m.value}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                        <select
                          value={selectedCalcYear}
                          onChange={(e) => {
                            const nextYear = Number(e.target.value);
                            setSelectedCalcYear(nextYear);
                            loadProfileData(nextYear, selectedCalcMonth, true);
                          }}
                          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono-num"
                        >
                          {getSelectableYears(selectedCalcYear).map((yr) => (
                            <option key={yr} value={yr}>
                              {yr}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* 9 Per-Employee Attendance & Calendar Metrics */}
                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5 text-xs bg-white border border-slate-200 rounded-lg p-3">
                      <div>
                        <div className="text-slate-500">মোট ক্যালেন্ডার দিন</div>
                        <div className="font-mono-num font-bold text-slate-900 mt-0.5">
                          {calc.totalCalendarDays} দিন
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">মোট শুক্রবার</div>
                        <div className="font-mono-num font-bold text-slate-900 mt-0.5">
                          {calc.totalFridaysInMonth} টি
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">মোট কার্যদিবস</div>
                        <div className="font-mono-num font-bold text-slate-900 mt-0.5">
                          {calc.totalWorkingDaysInMonth} দিন
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">উপস্থিতির দিন</div>
                        <div className="font-mono-num font-bold text-emerald-700 mt-0.5">
                          {calc.totalPresentDays} দিন
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">অনুপস্থিতির দিন</div>
                        <div className="font-mono-num font-bold text-red-600 mt-0.5">
                          {calc.totalAbsenceDays} দিন
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">ছুটির দিন</div>
                        <div className="font-mono-num font-bold text-amber-700 mt-0.5">
                          {(calc.approvedPaidLeaveDays || 0) + (calc.approvedUnpaidLeaveDays || 0)} দিন
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">শুক্রবারে দায়িত্ব পালন</div>
                        <div className="font-mono-num font-bold text-emerald-700 mt-0.5">
                          {calc.fridayWorkedDays ?? calc.fridayOvertimeDays} দিন
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">শুক্রবার অতিরিক্ত নীতি</div>
                        <div
                          className={`font-semibold mt-0.5 ${
                            calc.fridayBonusEligible === true
                              ? 'text-[#15803D]'
                              : calc.fridayBonusEligible === false
                              ? 'text-[#57534E]'
                              : 'text-[#B45309]'
                          }`}
                        >
                          {calc.fridayBonusEligible === true
                            ? 'হ্যাঁ (প্রযোজ্য)'
                            : calc.fridayBonusEligible === false
                            ? 'না (প্রযোজ্য নয়)'
                            : 'যাচাই বাকি'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">শুক্রবারের অতিরিক্ত দিন</div>
                        <div className="font-mono-num font-bold text-[#14532D] mt-0.5">
                          {calc.fridayExtraPayableDays ?? calc.fridayOvertimeDays} দিন
                        </div>
                      </div>
                    </div>

                    {/* Each Friday Date Breakdown */}
                    {Array.isArray(calc.fridaysDetail) && calc.fridaysDetail.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-semibold text-slate-600">মাসের শুক্রবারসমূহ:</span>
                        {calc.fridaysDetail.map((fd: any) => (
                          <span
                            key={fd.date}
                            className={`px-2 py-0.5 rounded border font-mono-num ${
                              fd.status === 'WORKED_OVERTIME'
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : fd.status === 'WORKED_NO_EXTRA_PAY'
                                ? 'bg-[#FAF9F6] border-[#D6D3D1] text-[#57534E]'
                                : fd.status === 'ABSENT'
                                ? 'bg-rose-50 border-rose-200 text-rose-700'
                                : fd.status === 'ON_LEAVE'
                                ? 'bg-amber-50 border-amber-200 text-amber-800'
                                : fd.status === 'UNMARKED'
                                ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                                : 'bg-slate-100 border-slate-200 text-slate-500'
                            }`}
                          >
                            {fd.date} ·{' '}
                            {fd.status === 'WORKED_OVERTIME'
                              ? 'ডিউটি (+১ দিন)'
                              : fd.status === 'WORKED_NO_EXTRA_PAY'
                              ? 'ডিউটি (অতিরিক্ত নয়)'
                              : fd.status === 'ABSENT'
                              ? 'অনুপস্থিত'
                              : fd.status === 'ON_LEAVE'
                              ? 'ছুটি'
                              : fd.status === 'UNMARKED'
                              ? 'অনিশ্চিত'
                              : 'চাকরিতে ছিলেন না'}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 text-sm pt-1">
                      <div>
                        <div className="text-xs text-[#57534E]">দৈনিক বেতন (Basic/30)</div>
                        <div className="font-mono-num font-semibold text-[#1C1917]">
                          {formatTaka(calc.dailySalary)}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-[#57534E]">নিয়মিত বেতনযোগ্য দিন</div>
                        <div className="font-mono-num font-semibold text-[#1C1917]">
                          {calc.regularPaidDays} দিন
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-[#57534E]">মূল ক্যালেন্ডার দিনের বেতন</div>
                        <div className="font-mono-num font-semibold text-[#1C1917]">
                          {formatTaka(
                            calc.regularSalary ??
                              Math.round((calc.dailySalary || 0) * (calc.regularPaidDays || 0))
                          )}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-[#57534E]">শুক্রবারের অতিরিক্ত বেতন</div>
                        <div className="font-mono-num font-semibold text-[#15803D]">
                          {calc.fridayExtraPayableDays ?? calc.fridayOvertimeDays}/{calc.totalFridaysInMonth} দিন ({formatTaka(calc.overtimePay)})
                        </div>
                        <div className="text-[11px] text-[#57534E]">
                          ডিউটি: {calc.fridayWorkedDays ?? calc.fridayOvertimeDays} দিন
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-[#57534E]">মাসিক বোনাস (চুল কাটার বোনাস)</div>
                        <div className="font-mono-num font-semibold text-[#14532D]">
                          + {formatTaka(calc.monthlyBonus ?? emp.monthlyBonus ?? 0)}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-[#57534E]">মোট বেতনযোগ্য দিন (Paid Days)</div>
                        <div className="font-mono-num font-bold text-[#1C1917]">
                          {calc.totalDays} দিন
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-[#57534E]">মোট বেতন (Gross Salary)</div>
                        <div className="font-mono-num font-semibold text-[#1C1917]">
                          {formatTaka(calc.grossSalary)}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-[#57534E]">অগ্রিম কর্তন</div>
                        <div className="font-mono-num font-semibold text-[#B91C1C]">
                          - {formatTaka(calc.totalAdvance)}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-[#57534E]">নাস্তা ক্রয় কর্তন</div>
                        <div className="font-mono-num font-semibold text-[#B91C1C]">
                          - {formatTaka(calc.totalSnack)}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-[#57534E]">পাওনা বেতন (Payable)</div>
                        <div className="font-mono-num font-bold text-[#14532D] text-base">
                          {formatTaka(calc.payableSalary)}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Independent Monthly Bonus Adjustment Inside Salary Tab */}
                  {canEditSalary && (
                    <div className="bg-white border border-[#E5E7EB] rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-bold text-[#1C1917]">
                          মাসিক বোনাস পরিবর্তন (চুল কাটার বোনাস)
                        </div>
                        <div className="text-[11px] text-[#57534E]">
                          বোনাস পরিবর্তন করলে বেতন শিট ও স্লিপে তাৎক্ষণিকভাবে সমন্বয় হবে।
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setBonusDraft('150')}
                          className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-md border ${
                            bonusDraft === '150'
                              ? 'bg-[#F0FDF4] border-[#14532D] text-[#14532D]'
                              : 'bg-[#FAF9F6] border-[#D6D3D1] text-[#57534E]'
                          }`}
                        >
                          ১৫০ ৳
                        </button>
                        <button
                          type="button"
                          onClick={() => setBonusDraft('0')}
                          className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-md border ${
                            bonusDraft === '0'
                              ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                              : 'bg-[#FAF9F6] border-[#D6D3D1] text-[#57534E]'
                          }`}
                        >
                          ০ ৳
                        </button>
                        <input
                          type="number"
                          min={0}
                          value={bonusDraft}
                          onChange={(e) => setBonusDraft(e.target.value)}
                          className="w-24 px-2.5 py-1.5 text-xs bg-white border border-[#D6D3D1] rounded-lg font-mono-num text-right"
                        />
                        <button
                          type="button"
                          onClick={handleSaveIndependentBonus}
                          disabled={savingBonus}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] disabled:opacity-60 rounded-lg"
                        >
                          {savingBonus ? 'সংরক্ষণ...' : 'সংরক্ষণ'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Saved Salary History */}
                  <div>
                    <h4 className="text-sm font-semibold text-[#1C1917] mb-2">
                      সংরক্ষিত বেতন ইতিহাস
                    </h4>
                    {data.salaryHistory?.length === 0 ? (
                      <p className="text-xs text-[#57534E]">
                        পূর্বে সংরক্ষিত কোনো সেলারি শিট রেকর্ড নেই।
                      </p>
                    ) : (
                      <div className="overflow-x-auto border border-[#E5E7EB] rounded-lg">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-[#FAF9F6] border-b border-[#E5E7EB] text-[#57534E]">
                            <tr>
                              <th className="py-2 px-3">মাস/বছর</th>
                              <th className="py-2 px-3 text-right">মোট দিন</th>
                              <th className="py-2 px-3 text-right">ওভারটাইম</th>
                              <th className="py-2 px-3 text-right">মাসিক বোনাস</th>
                              <th className="py-2 px-3 text-right">মোট বেতন</th>
                              <th className="py-2 px-3 text-right">অগ্রিম</th>
                              <th className="py-2 px-3 text-right">নাস্তা</th>
                              <th className="py-2 px-3 text-right">পাওনা বেতন</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E5E7EB] font-mono-num">
                            {data.salaryHistory.map((sr: any) => (
                              <tr key={sr.id} className="hover:bg-[#FAF9F6]">
                                <td className="py-2 px-3">
                                  {getMonthLabel(sr.month, language)} {sr.year}
                                </td>
                                <td className="py-2 px-3 text-right">{sr.totalDays}</td>
                                <td className="py-2 px-3 text-right">{sr.fridayOvertimeDays}</td>
                                <td className="py-2 px-3 text-right text-[#14532D] font-medium">
                                  {formatTaka(sr.monthlyBonus || 0)}
                                </td>
                                <td className="py-2 px-3 text-right">
                                  {formatTaka(sr.grossSalary)}
                                </td>
                                <td className="py-2 px-3 text-right">
                                  {formatTaka(sr.totalAdvance)}
                                </td>
                                <td className="py-2 px-3 text-right">
                                  {formatTaka(sr.totalSnack)}
                                </td>
                                <td className="py-2 px-3 text-right font-bold text-[#15803D]">
                                  {formatTaka(sr.payableSalary)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}
              {/* Tab Content: Historical Payroll Archive (Read-Only) */}
              {canViewSalary && activeTab === 'historical' && (
                <div className="space-y-4">
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-700 flex items-start gap-2">
                    <Database className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                    <span>
                      এটি পূর্ববর্তী ইম্পোর্ট করা পে-রোল রেফারেন্স আর্কাইভ। এটি বর্তমান মাসের স্বয়ংক্রিয় বেতন, ওভারটাইম বা নাস্তা হিসাবকে প্রভাবিত করে না।
                    </span>
                  </div>
                  {!data.historicalPayrollRecords || data.historicalPayrollRecords.length === 0 ? (
                    <p className="text-sm text-slate-500 py-8 text-center">
                      কোনো পূর্ববর্তী পে-রোল রেকর্ড পাওয়া যায়নি।
                    </p>
                  ) : (
                    <div className="overflow-x-auto border border-slate-200 rounded-lg">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <tr>
                            <th className="py-2.5 px-3">মাস / বছর</th>
                            <th className="py-2.5 px-3">বিভাগ ও শাখা</th>
                            <th className="py-2.5 px-3 text-right">মূল বেতন</th>
                            <th className="py-2.5 px-3 text-right">১ দিন</th>
                            <th className="py-2.5 px-3 text-right">মোট দিন</th>
                            <th className="py-2.5 px-3 text-right">দিনের বেতন</th>
                            <th className="py-2.5 px-3 text-right">বোনাস</th>
                            <th className="py-2.5 px-3 text-right">মোট বেতন</th>
                            <th className="py-2.5 px-3 text-right">ক্রয়কৃত নাস্তা</th>
                            <th className="py-2.5 px-3 text-right">১৫% ছাড়</th>
                            <th className="py-2.5 px-3 text-right">মোট নাস্তা</th>
                            <th className="py-2.5 px-3 text-right">অগ্রিম</th>
                            <th className="py-2.5 px-3 text-right">পাওনা বেতন</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 font-mono-num">
                          {data.historicalPayrollRecords.map((hr: any) => (
                            <tr key={hr.id} className="hover:bg-slate-50">
                              <td className="py-2.5 px-3 font-sans font-medium text-slate-900">
                                {hr.monthLabel || `${getMonthLabel(hr.month, language)} ${hr.year}`}
                              </td>
                              <td className="py-2.5 px-3 font-sans text-slate-600">
                                {hr.departmentRawName || emp.departmentName}
                                {hr.branchName ? ` · ${hr.branchName}` : ''}
                              </td>
                              <td className="py-2.5 px-3 text-right">{formatTaka(hr.basicSalary || 0)}</td>
                              <td className="py-2.5 px-3 text-right">{formatTaka(hr.oneDaySalary || 0)}</td>
                              <td className="py-2.5 px-3 text-right">{hr.totalDays || 0}</td>
                              <td className="py-2.5 px-3 text-right">{formatTaka(hr.daysSalary || 0)}</td>
                              <td className="py-2.5 px-3 text-right">{formatTaka(hr.bonus || 0)}</td>
                              <td className="py-2.5 px-3 text-right font-semibold">
                                {formatTaka(hr.grossSalary || 0)}
                              </td>
                              <td className="py-2.5 px-3 text-right">{formatTaka(hr.purchasedSnacks || 0)}</td>
                              <td className="py-2.5 px-3 text-right">{formatTaka(hr.snackDiscount15 || 0)}</td>
                              <td className="py-2.5 px-3 text-right">{formatTaka(hr.netSnackDeduction || 0)}</td>
                              <td className="py-2.5 px-3 text-right">{formatTaka(hr.advance || 0)}</td>
                              <td className="py-2.5 px-3 text-right font-bold text-emerald-700">
                                {formatTaka(hr.payableSalary || 0)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* Tab Content: Employee Documents */}
              {(canViewDocs || canUploadDocs) && activeTab === 'documents' && (
                <div className="space-y-4">
                  {(canUploadDocs || (editingDocId && canEditDocs)) && (
                    <form
                      onSubmit={handleSaveDocument}
                      className="bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg p-4 space-y-3 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <h4 className="font-bold text-[#1C1917] flex items-center gap-1.5">
                          <Upload className="w-4 h-4 text-[#14532D]" />
                          <span>
                            {editingDocId
                              ? 'নথিপত্রের তথ্য সম্পাদনা করুন'
                              : 'নতুন নথিপত্র আপলোড করুন'}
                          </span>
                        </h4>
                        {editingDocId && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDocId(null);
                              setDocTitle('');
                              setDocType('NID');
                              setDocNotes('');
                              setDocFile(null);
                            }}
                            className="text-[#57534E] hover:text-[#1C1917]"
                          >
                            বাতিল
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block font-semibold text-[#1C1917] mb-1">
                            শিরোনাম *
                          </label>
                          <input
                            type="text"
                            required
                            value={docTitle}
                            onChange={(e) => setDocTitle(e.target.value)}
                            placeholder="নথির শিরোনাম লিখুন"
                            className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg bg-white"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-[#1C1917] mb-1">
                            নথির ধরন
                          </label>
                          <select
                            value={docType}
                            onChange={(e) => setDocType(e.target.value)}
                            className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg bg-white"
                          >
                            <option value="NID">NID কার্ড</option>
                            <option value="Photo">ছবি</option>
                            <option value="Appointment">নিয়োগপত্র</option>
                            <option value="Agreement">চুক্তিপত্র</option>
                            <option value="Certificate">সার্টিফিকেট</option>
                            <option value="Other">অন্যান্য</option>
                          </select>
                        </div>
                        {!editingDocId && (
                          <div>
                            <label className="block font-semibold text-[#1C1917] mb-1">
                              ফাইল নির্বাচন (ঐচ্ছিক)
                            </label>
                            <input
                              type="file"
                              accept="image/*,.pdf,.doc,.docx"
                              onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                              className="w-full px-2 py-1.5 border border-[#D6D3D1] rounded-lg bg-white text-[11px]"
                            />
                          </div>
                        )}
                      </div>
                      <div>
                        <label className="block font-semibold text-[#1C1917] mb-1">
                          নোট (ঐচ্ছিক)
                        </label>
                        <input
                          type="text"
                          value={docNotes}
                          onChange={(e) => setDocNotes(e.target.value)}
                          placeholder="অতিরিক্ত বিবরণ..."
                          className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg bg-white"
                        />
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={savingDoc}
                          className="px-4 py-2 bg-[#14532D] hover:bg-[#0F3F22] text-white font-semibold rounded-lg disabled:opacity-50"
                        >
                          {savingDoc
                            ? 'সংরক্ষণ হচ্ছে...'
                            : editingDocId
                            ? 'আপডেট করুন'
                            : 'নথি সংরক্ষণ করুন'}
                        </button>
                      </div>
                    </form>
                  )}

                  {canViewDocs && (
                    loadingDocs ? (
                      <p className="text-sm text-[#57534E] py-6 text-center">নথিপত্র লোড হচ্ছে...</p>
                    ) : docsList.length === 0 ? (
                      <p className="text-sm text-[#57534E] py-8 text-center">
                        এই কর্মচারীর কোনো নথিপত্র সংরক্ষিত নেই।
                      </p>
                    ) : (
                      <div className="overflow-x-auto border border-[#E5E7EB] rounded-lg">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-[#FAF9F6] border-b border-[#E5E7EB] text-[#57534E]">
                            <tr>
                              <th className="py-2.5 px-4">শিরোনাম</th>
                              <th className="py-2.5 px-4">ধরন</th>
                              <th className="py-2.5 px-4">ফাইল</th>
                              <th className="py-2.5 px-4">নোট</th>
                              <th className="py-2.5 px-4 text-right">অ্যাকশন</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E5E7EB]">
                            {docsList.map((d: any) => {
                              const id = String(d.id || d.docId);
                              return (
                                <tr key={id} className="hover:bg-[#FAF9F6]">
                                  <td className="py-2.5 px-4 font-semibold text-[#1C1917]">
                                    {d.title}
                                  </td>
                                  <td className="py-2.5 px-4 text-[#57534E]">{d.docType || 'Other'}</td>
                                  <td className="py-2.5 px-4 text-[#57534E]">
                                    {d.fileName || (d.fileUrl ? 'সংযুক্ত ফাইল' : '—')}
                                  </td>
                                  <td className="py-2.5 px-4 text-[#57534E]">{d.notes || '—'}</td>
                                  <td className="py-2.5 px-4 text-right">
                                    <div className="flex items-center justify-end gap-1.5">
                                      {canDownloadDocs && d.fileUrl && (
                                        <a
                                          href={d.fileUrl}
                                          download={d.fileName || d.title}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          title="ডাউনলোড করুন"
                                          className="p-1.5 text-[#14532D] hover:bg-[#F0FDF4] rounded-md"
                                        >
                                          <Download className="w-4 h-4" />
                                        </a>
                                      )}
                                      {canEditDocs && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingDocId(id);
                                            setDocTitle(d.title || '');
                                            setDocType(d.docType || 'Other');
                                            setDocNotes(d.notes || '');
                                            setDocFile(null);
                                          }}
                                          title="সম্পাদনা করুন"
                                          className="p-1.5 text-[#57534E] hover:text-[#1C1917] hover:bg-[#F5F4EF] rounded-md"
                                        >
                                          <Edit2 className="w-4 h-4" />
                                        </button>
                                      )}
                                      {canDeleteDocs && (
                                        <button
                                          type="button"
                                          disabled={deletingDocId === id}
                                          onClick={() => handleDeleteDocument(id)}
                                          title="মুছে ফেলুন"
                                          className="p-1.5 text-[#57534E] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-md disabled:opacity-50"
                                        >
                                          <Trash2 className="w-4 h-4" />
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Employee Termination Modal */}
      {emp && (
        <TerminationModal
          employee={emp}
          open={terminateOpen}
          onClose={() => setTerminateOpen(false)}
          onSuccess={() => {
            loadProfileData(selectedCalcYear, selectedCalcMonth);
            onUpdated?.();
          }}
          showToast={showToast}
        />
      )}

      {/* Final Settlement Slip & Voucher Modal */}
      {emp && (
        <FinalSettlementSlipModal
          employee={emp}
          open={settlementOpen}
          onClose={() => setSettlementOpen(false)}
          onSuccess={() => {
            loadProfileData(selectedCalcYear, selectedCalcMonth);
            onUpdated?.();
          }}
          showToast={showToast}
        />
      )}

      {/* Rehire Employee Modal */}
      {emp && (
        <RehireModal
          employee={emp}
          open={rehireOpen}
          onClose={() => setRehireOpen(false)}
          onSuccess={() => {
            loadProfileData(selectedCalcYear, selectedCalcMonth);
            onUpdated?.();
          }}
          showToast={showToast}
        />
      )}
    </div>
  );
};
