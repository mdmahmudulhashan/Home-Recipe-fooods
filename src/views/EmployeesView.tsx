import React, { useEffect, useState, useMemo } from 'react';
import {
  Search,
  Plus,
  Edit2,
  Trash2,
  Eye,
  X,
  ArrowUpDown,
  CreditCard,
  UserX,
  UserPlus,
  FileText,
  FileSpreadsheet,
  Lock,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import {
  hasPermission,
  hasAnyPermission,
  isSuperAdminUser,
} from '../shared/permissions.ts';
import { formatTaka, getEmploymentStatusLabel } from '../utils/formatters.ts';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { TerminationModal } from '../components/TerminationModal.tsx';
import { FinalSettlementSlipModal } from '../components/FinalSettlementSlipModal.tsx';
import { RehireModal } from '../components/RehireModal.tsx';
import { OptimizedImageUploader } from '../components/OptimizedImageUploader.tsx';
import { BulkEmployeeImportModal } from '../components/BulkEmployeeImportModal.tsx';
import { BulkFridayPolicyModal } from '../components/BulkFridayPolicyModal.tsx';
import { OfficialNumberMigrationModal } from '../components/OfficialNumberMigrationModal.tsx';
import { formatEmployeeNumberDisplay } from '../shared/profileCompleteness.ts';
import { isCanonicalOfficialNumber } from '../shared/employeeNumber.ts';
import { getDhakaTodayYMD } from '../shared/dhakaCalendar.ts';
import {
  employeeService,
  departmentService,
  designationService,
  officialNumberService,
} from '../services/firebaseServices.ts';

interface EmployeesViewProps {
  onSelectEmployee: (id: number) => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

const initialForm = {
  employeeCode: '',
  hasOfficialEmployeeNumber: true,
  officialEmployeeNumber: '',
  branchName: '',
  fullName: '',
  photoUrl: '',
  photoStoragePath: '',
  photoFileType: '',
  photoOriginalSize: 0,
  photoCompressedSize: 0,
  mobile: '',
  emergencyContact: '',
  bloodGroup: 'A+',
  email: '',
  nid: '',
  dateOfBirth: '',
  joiningDate: getDhakaTodayYMD(),
  departmentId: '',
  designationId: '',
  employmentType: 'Full Time',
  employmentStatus: 'Active',
  basicSalary: '12000',
  basicSalaryVerifiedByAdmin: true,
  salaryType: 'Monthly',
  monthlyBonus: '150',
  fridayBonusEligible: 'true' as 'true' | 'false' | '',
  currentAddress: '',
  permanentAddress: '',
  biometricUserId: '',
  deviceEmployeeId: '',
  assignedAttendanceLocation: '',
  faceEnrollmentStatus: 'NOT_ENROLLED',
  fingerprintEnrollmentStatus: 'NOT_ENROLLED',
};

export const EmployeesView: React.FC<EmployeesViewProps> = ({
  onSelectEmployee,
  showToast,
}) => {
  const { apiFetch, user } = useAuth();
  const { language } = useLanguage();
  const isSuperAdmin = isSuperAdminUser(user);
  const canAddEmployee = hasPermission(user, 'employees', 'add');
  const canEditEmployee = hasPermission(user, 'employees', 'edit');
  const canDeleteEmployee = hasPermission(user, 'employees', 'delete');
  const canViewProfile = hasPermission(user, 'employee_profile', 'view');
  const canViewSalary = hasAnyPermission(user, [
    ['salary_management', 'view'],
    ['salary_sheet', 'view'],
    ['salary_finalize', 'view'],
  ]);
  const canViewIdCard = hasAnyPermission(user, [
    ['id_card', 'view'],
    ['id_card', 'card_view'],
    ['id_card', 'create'],
    ['id_card', 'edit'],
    ['id_card', 'print'],
    ['id_card', 'bulk_print'],
    ['id_card', 'pdf_export'],
    ['id_card', 'template_manage'],
  ]);
  const canSettle = hasAnyPermission(user, [
    ['salary_finalize', 'finalize'],
    ['salary_management', 'edit'],
    ['employees', 'edit'],
  ]);

  const [employeesList, setEmployeesList] = useState<any[]>([]);
  const [departmentsList, setDepartmentsList] = useState<any[]>([]);
  const [designationsList, setDesignationsList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters & Pagination
  const [mainTab, setMainTab] = useState<'ACTIVE' | 'FORMER' | 'ALL'>('ACTIVE');
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [desigFilter, setDesigFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [completionFilter, setCompletionFilter] = useState<'ALL' | 'COMPLETE' | 'PARTIAL' | 'INCOMPLETE'>('ALL');
  const [sortBy, setSortBy] = useState<'name' | 'code' | 'joiningDate'>('code');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const pageSize = 10;

  // Bulk Import, Bulk Friday Policy & Permanent Official Number Migration Modals
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [bulkPolicyOpen, setBulkPolicyOpen] = useState(false);
  const [migrationModalOpen, setMigrationModalOpen] = useState(false);
  const [officialNumberStatus, setOfficialNumberStatus] = useState<{
    counterExists: boolean;
    nextOfficialNumber: string | null;
    pendingMigrationCount: number;
    migrated: boolean;
  } | null>(null);

  // Add/Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formData, setFormData] = useState(initialForm);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');

  // Termination, Rehire & Settlement Modals
  const [terminateTarget, setTerminateTarget] = useState<any>(null);
  const [settlementTarget, setSettlementTarget] = useState<any>(null);
  const [rehireTarget, setRehireTarget] = useState<any>(null);

  // Delete Confirm
  const [deleteTarget, setDeleteTarget] = useState<any>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [emps, depts, desigs, statusInfo] = await Promise.all([
        employeeService.list(apiFetch),
        departmentService.list(apiFetch),
        designationService.list(apiFetch),
        officialNumberService.getStatus(apiFetch).catch(() => null),
      ]);
      setEmployeesList(emps);
      setDepartmentsList(depts);
      setDesignationsList(desigs);
      if (statusInfo) setOfficialNumberStatus(statusInfo);
    } catch (err: any) {
      showToast(err.message || 'তথ্য লোড করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    const onUpdated = () => loadData();
    window.addEventListener('hr-employee-updated', onUpdated);
    return () => window.removeEventListener('hr-employee-updated', onUpdated);
  }, []);

  const activeCount = employeesList.filter((e) => e.employmentStatus === 'Active').length;
  const formerCount = employeesList.filter(
    (e) => e.employmentStatus === 'Terminated' || Boolean(e.terminationDate)
  ).length;
  const pendingSettlementCount = employeesList.filter(
    (e) =>
      (e.employmentStatus === 'Terminated' || Boolean(e.terminationDate)) &&
      !e.finalSalarySettled
  ).length;

  const filteredEmployees = useMemo(() => {
    return employeesList
      .filter((emp) => {
        const isTerminated =
          emp.employmentStatus === 'Terminated' || Boolean(emp.terminationDate);

        if (mainTab === 'ACTIVE' && isTerminated) return false;
        if (mainTab === 'FORMER' && !isTerminated) return false;

        const q = search.trim().toLowerCase();
        if (q) {
          const match =
            String(emp.fullName || '').toLowerCase().includes(q) ||
            String(emp.employeeCode || '').toLowerCase().includes(q) ||
            (emp.officialEmployeeNumber &&
              String(emp.officialEmployeeNumber).toLowerCase().includes(q)) ||
            (emp.branchName && String(emp.branchName).toLowerCase().includes(q)) ||
            (emp.systemEmployeeId &&
              String(emp.systemEmployeeId).toLowerCase().includes(q)) ||
            String(emp.mobile || '').toLowerCase().includes(q) ||
            (emp.emergencyContact && String(emp.emergencyContact).toLowerCase().includes(q)) ||
            (emp.nid && String(emp.nid).toLowerCase().includes(q));
          if (!match) return false;
        }
        if (deptFilter !== 'ALL' && String(emp.departmentId) !== deptFilter) return false;
        if (desigFilter !== 'ALL' && String(emp.designationId) !== desigFilter) return false;
        if (statusFilter !== 'ALL' && emp.employmentStatus !== statusFilter) return false;
        if (completionFilter !== 'ALL' && emp.profileCompletionStatus !== completionFilter) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        let valA = a.employeeCode;
        let valB = b.employeeCode;
        if (sortBy === 'name') {
          valA = a.fullName;
          valB = b.fullName;
        } else if (sortBy === 'joiningDate') {
          valA = a.joiningDate;
          valB = b.joiningDate;
        }
        return sortOrder === 'asc'
          ? String(valA).localeCompare(String(valB))
          : String(valB).localeCompare(String(valA));
      });
  }, [
    employeesList,
    mainTab,
    search,
    deptFilter,
    desigFilter,
    statusFilter,
    completionFilter,
    sortBy,
    sortOrder,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredEmployees.length / pageSize));
  const paginatedEmployees = filteredEmployees.slice((page - 1) * pageSize, page * pageSize);

  const handleOpenAdd = () => {
    setEditingId(null);
    setFormData({
      ...initialForm,
      employeeCode: '',
      officialEmployeeNumber: '',
      hasOfficialEmployeeNumber: true,
      fridayBonusEligible: 'true',
      departmentId: departmentsList[0]?.id ? String(departmentsList[0].id) : '',
      designationId: designationsList[0]?.id ? String(designationsList[0].id) : '',
    });
    setModalError('');
    setModalOpen(true);
  };

  const handleOpenEdit = (emp: any) => {
    setEditingId(emp.id);
    setFormData({
      employeeCode: emp.employeeCode,
      hasOfficialEmployeeNumber: emp.hasOfficialEmployeeNumber !== false,
      officialEmployeeNumber:
        emp.officialEmployeeNumber !== undefined
          ? String(emp.officialEmployeeNumber)
          : emp.employeeCode,
      branchName: emp.branchName || '',
      fullName: emp.fullName,
      photoUrl: emp.photoUrl || '',
      photoStoragePath: emp.photoStoragePath || '',
      photoFileType: emp.photoFileType || '',
      photoOriginalSize: emp.photoOriginalSize || 0,
      photoCompressedSize: emp.photoCompressedSize || 0,
      mobile: emp.mobile || '',
      emergencyContact: emp.emergencyContact || '',
      bloodGroup: emp.bloodGroup || 'A+',
      email: emp.email || '',
      nid: emp.nid || '',
      dateOfBirth: emp.dateOfBirth || '',
      joiningDate: emp.joiningDate || '',
      departmentId: String(emp.departmentId),
      designationId: String(emp.designationId),
      employmentType: emp.employmentType,
      employmentStatus: emp.employmentStatus,
      basicSalary: String(emp.basicSalary ?? 0),
      basicSalaryVerifiedByAdmin: emp.basicSalaryVerifiedByAdmin !== false,
      salaryType: emp.salaryType || 'Monthly',
      monthlyBonus:
        emp.monthlyBonus !== undefined && emp.monthlyBonus !== null
          ? String(emp.monthlyBonus)
          : '150',
      fridayBonusEligible:
        emp.fridayBonusEligible === true
          ? 'true'
          : emp.fridayBonusEligible === false
          ? 'false'
          : '',
      currentAddress: emp.currentAddress || '',
      permanentAddress: emp.permanentAddress || '',
      biometricUserId: emp.biometricUserId || '',
      deviceEmployeeId: emp.deviceEmployeeId || '',
      assignedAttendanceLocation: emp.assignedAttendanceLocation || '',
      faceEnrollmentStatus: emp.faceEnrollmentStatus || 'NOT_ENROLLED',
      fingerprintEnrollmentStatus: emp.fingerprintEnrollmentStatus || 'NOT_ENROLLED',
    });
    setModalError('');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setModalError('');
    const trimmedFullName = String(formData.fullName || '').trim();
    if (!trimmedFullName) {
      const msg = 'অনুগ্রহ করে কর্মচারীর পূর্ণ নাম লিখুন।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    if (!formData.departmentId || !formData.designationId) {
      const msg = 'অনুগ্রহ করে বিভাগ এবং পদবি নির্বাচন করুন।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    const parsedSalary = Number(formData.basicSalary);
    if (!Number.isFinite(parsedSalary) || parsedSalary < 0) {
      const msg = 'মূল বেতন ০ বা তার বেশি সঠিক সংখ্যা হতে হবে।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    const parsedBonus = formData.monthlyBonus === '' ? 150 : Number(formData.monthlyBonus);
    if (!Number.isFinite(parsedBonus) || parsedBonus < 0) {
      const msg = 'মাসিক বোনাস ০ বা তার বেশি সঠিক সংখ্যা হতে হবে।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    if (!editingId && !formData.fridayBonusEligible) {
      const msg = 'শুক্রবারের অতিরিক্ত বেতন প্রযোজ্য (হ্যাঁ / না) নির্বাচন করুন।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    setSubmitting(true);
    try {
      const payloadToSend = {
        ...formData,
        fullName: trimmedFullName,
        basicSalary: Math.round(parsedSalary),
        monthlyBonus: Math.max(0, Math.round(parsedBonus)),
        fridayBonusEligible:
          formData.fridayBonusEligible === 'true'
            ? true
            : formData.fridayBonusEligible === 'false'
            ? false
            : null,
        fridayBonusPolicyVerified: formData.fridayBonusEligible !== '',
      };
      if (editingId) {
        await employeeService.update(apiFetch, editingId, payloadToSend);
        showToast('কর্মচারীর তথ্য সফলভাবে আপডেট করা হয়েছে।');
      } else {
        await employeeService.create(apiFetch, payloadToSend);
        showToast('নতুন কর্মচারী সফলভাবে যুক্ত করা হয়েছে।');
      }
      setModalOpen(false);
      await loadData();
    } catch (err: any) {
      const msg = err?.message || 'সংরক্ষণ ব্যর্থ হয়েছে।';
      setModalError(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    const targetToDelete = deleteTarget;
    setDeleting(true);
    try {
      await employeeService.remove(apiFetch, targetToDelete);
      setEmployeesList((prev) => prev.filter((e) => e.id !== targetToDelete.id));
      setDeleteTarget(null);
      showToast('কর্মচারীর তথ্য ফায়ারবেস থেকে সফলভাবে মুছে ফেলা হয়েছে।');
      loadData();
    } catch (err: any) {
      showToast(err.message || 'মুছে ফেলতে সমস্যা হয়েছে।', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-[#1C1917]">কর্মচারী ব্যবস্থাপনা</h2>
          </div>
          {(isSuperAdmin || canAddEmployee) && (
            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              {isSuperAdmin && (
                <>
                  <button
                    onClick={() => setMigrationModalOpen(true)}
                    className={`px-3.5 py-2 text-xs font-semibold border rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                      officialNumberStatus && !officialNumberStatus.migrated && officialNumberStatus.pendingMigrationCount > 0
                        ? 'text-[#92400E] bg-[#FFFBEB] hover:bg-[#FEF3C7] border-[#FCD34D]'
                        : 'text-[#1C1917] bg-[#FAF9F6] hover:bg-[#F5F4EF] border-[#D6D3D1]'
                    }`}
                  >
                    <Lock className="w-4 h-4 text-[#14532D]" />
                    <span>
                      স্থায়ী নম্বর (HRF)
                      {officialNumberStatus && officialNumberStatus.pendingMigrationCount > 0
                        ? ` · ${officialNumberStatus.pendingMigrationCount}`
                        : ''}
                    </span>
                  </button>
                  <button
                    onClick={() => setBulkPolicyOpen(true)}
                    className="px-3.5 py-2 text-xs font-semibold text-[#1C1917] bg-[#FAF9F6] hover:bg-[#F5F4EF] border border-[#D6D3D1] rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <FileText className="w-4 h-4 text-[#14532D]" />
                    <span>শুক্রবার নীতি (বাল্ক)</span>
                  </button>
                  <button
                    onClick={() => setBulkImportOpen(true)}
                    className="px-4 py-2 text-xs font-semibold text-[#1C1917] bg-[#FAF9F6] hover:bg-[#F5F4EF] border border-[#D6D3D1] rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-[#14532D]" />
                    <span>একসঙ্গে কর্মচারী যোগ করুন (Bulk Import)</span>
                  </button>
                </>
              )}
              {canAddEmployee && (
                <button
                  onClick={handleOpenAdd}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>কর্মচারী যোগ করুন</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Tab Navigation: Active, Former (Terminated), All */}
        <div className="flex flex-wrap items-center gap-2 pt-1 border-b border-[#E5E7EB] pb-3">
          <button
            onClick={() => {
              setMainTab('ACTIVE');
              setPage(1);
            }}
            className={`px-4 py-2 text-xs font-semibold rounded-lg flex items-center gap-2 transition-colors ${
              mainTab === 'ACTIVE'
                ? 'bg-[#14532D] text-white'
                : 'bg-[#FAF9F6] text-[#57534E] border border-[#E5E7EB] hover:bg-[#F5F4EF]'
            }`}
          >
            <span>সক্রিয় কর্মচারী</span>
            <span
              className={`px-1.5 py-0.5 text-[10px] rounded font-mono-num font-bold ${
                mainTab === 'ACTIVE'
                  ? 'bg-white/20 text-white'
                  : 'bg-[#E5E7EB] text-[#1C1917]'
              }`}
            >
              {activeCount}
            </span>
          </button>

          <button
            onClick={() => {
              setMainTab('FORMER');
              setPage(1);
            }}
            className={`px-4 py-2 text-xs font-semibold rounded-lg flex items-center gap-2 transition-colors ${
              mainTab === 'FORMER'
                ? 'bg-[#B91C1C] text-white'
                : 'bg-[#FAF9F6] text-[#57534E] border border-[#E5E7EB] hover:bg-[#F5F4EF]'
            }`}
          >
            <UserX className="w-3.5 h-3.5" />
            <span>প্রাক্তন ও অব্যাহতিপ্রাপ্ত</span>
            <span
              className={`px-1.5 py-0.5 text-[10px] rounded font-mono-num font-bold ${
                mainTab === 'FORMER'
                  ? 'bg-white/20 text-white'
                  : 'bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]'
              }`}
            >
              {formerCount}
            </span>
            {pendingSettlementCount > 0 && (
              <span className="text-[10px] font-mono-num font-semibold underline" title="বকেয়া চূড়ান্ত বেতন রয়েছে">
                ({pendingSettlementCount} বকেয়া)
              </span>
            )}
          </button>

          <button
            onClick={() => {
              setMainTab('ALL');
              setPage(1);
            }}
            className={`px-4 py-2 text-xs font-semibold rounded-lg flex items-center gap-2 transition-colors ${
              mainTab === 'ALL'
                ? 'bg-[#1C1917] text-white'
                : 'bg-[#FAF9F6] text-[#57534E] border border-[#E5E7EB] hover:bg-[#F5F4EF]'
            }`}
          >
            <span>সকল কর্মচারী (All)</span>
            <span
              className={`px-1.5 py-0.5 text-[10px] rounded font-mono-num font-bold ${
                mainTab === 'ALL'
                  ? 'bg-white/20 text-white'
                  : 'bg-[#E5E7EB] text-[#1C1917]'
              }`}
            >
              {employeesList.length}
            </span>
          </button>
        </div>

        {/* Filter Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 pt-1">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-[#57534E] absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="নাম, অফিসিয়াল নং, শাখা, মোবাইল বা NID দিয়ে খুঁজুন..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white text-[#1C1917]"
            />
          </div>

          <select
            value={deptFilter}
            onChange={(e) => {
              setDeptFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white text-[#1C1917]"
          >
            <option value="ALL">সকল বিভাগ (Department)</option>
            {departmentsList.map((d) => (
              <option key={d.id} value={String(d.id)}>
                {d.name}
              </option>
            ))}
          </select>

          <select
            value={desigFilter}
            onChange={(e) => {
              setDesigFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white text-[#1C1917]"
          >
            <option value="ALL">সকল পদবি (Designation)</option>
            {designationsList.map((ds) => (
              <option key={ds.id} value={String(ds.id)}>
                {ds.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white text-[#1C1917]"
          >
            <option value="ALL">সকল স্ট্যাটাস (Status)</option>
            <option value="Active">সক্রিয় (Active)</option>
            <option value="Inactive">নিষ্ক্রিয় (Inactive)</option>
            <option value="Resigned">পদত্যাগ (Resigned)</option>
            <option value="Terminated">চাকরিচ্যুত (Terminated)</option>
          </select>

          <select
            value={completionFilter}
            onChange={(e) => {
              setCompletionFilter(e.target.value as any);
              setPage(1);
            }}
            className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white text-[#1C1917]"
          >
            <option value="ALL">প্রোফাইল অবস্থা (সকল)</option>
            <option value="COMPLETE">সম্পূর্ণ প্রোফাইল</option>
            <option value="PARTIAL">আংশিক পূরণ</option>
            <option value="INCOMPLETE">অসম্পূর্ণ তথ্য</option>
          </select>
        </div>
      </div>

      {/* Employee Table */}
      <div className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-[#57534E]">
            কর্মচারীদের তালিকা লোড হচ্ছে...
          </div>
        ) : filteredEmployees.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-sm font-medium text-[#57534E]">
              {mainTab === 'FORMER'
                ? 'কোনো চাকরিচ্যুত বা অব্যাহতিপ্রাপ্ত কর্মচারী পাওয়া যায়নি।'
                : 'কোনো কর্মচারী পাওয়া যায়নি।'}
            </p>
            {canAddEmployee && mainTab !== 'FORMER' && (
              <button
                onClick={handleOpenAdd}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg transition-colors inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>কর্মচারী যোগ করুন</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {mainTab === 'FORMER' ? (
              /* FORMER EMPLOYEES DEDICATED TABLE */
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F5F4EF] border-b border-[#E5E7EB] text-[#57534E] text-xs font-semibold">
                <tr>
                  <th className="py-3 px-4">Employee ID</th>
                  <th className="py-3 px-4">নাম ও ছবি</th>
                  <th className="py-3 px-4 whitespace-nowrap">বিভাগ ও পদবি</th>
                  <th className="py-3 px-4 whitespace-nowrap">যোগদানের তারিখ</th>
                  <th className="py-3 px-4 whitespace-nowrap text-[#B91C1C]">শেষ কর্মদিবস</th>
                  <th className="py-3 px-4 whitespace-nowrap">অব্যাহতির ধরন</th>
                  <th className="py-3 px-4">কারণ ও নোট</th>
                  <th className="py-3 px-4 whitespace-nowrap text-center">চূড়ান্ত নিষ্পত্তি</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {paginatedEmployees.map((emp) => (
                  <tr key={emp.id} className="hover:bg-[#FAF9F6] transition-colors">
                    <td className="py-3 px-4 font-mono-num text-xs font-semibold text-[#1C1917] whitespace-nowrap">
                      {emp.officialEmployeeNumber || emp.employeeCode}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-3">
                        {emp.photoUrl ? (
                          <img
                            src={emp.photoUrl}
                            alt={emp.fullName}
                            referrerPolicy="no-referrer"
                            className="w-8 h-8 rounded-lg object-cover border border-[#E5E7EB] shrink-0"
                          />
                        ) : (
                          <div className="w-8 h-8 rounded-lg bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-center text-xs font-bold text-[#B91C1C] shrink-0">
                            {emp.fullName?.charAt(0) || 'ক'}
                          </div>
                        )}
                        {canViewProfile ? (
                          <button
                            onClick={() => onSelectEmployee(emp.id)}
                            className="font-semibold text-[#1C1917] hover:text-[#14532D] hover:underline text-left"
                          >
                            {emp.fullName}
                          </button>
                        ) : (
                          <span className="font-semibold text-[#1C1917]">{emp.fullName}</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-[#1C1917] whitespace-nowrap text-xs">
                      <div>{emp.departmentName}</div>
                      <div className="text-[11px] text-[#57534E]">{emp.designationName}</div>
                    </td>
                    <td className="py-3 px-4 font-mono-num text-xs text-[#57534E] whitespace-nowrap">
                      {emp.joiningDate || '-'}
                    </td>
                    <td className="py-3 px-4 font-mono-num text-xs font-bold text-[#B91C1C] whitespace-nowrap">
                      {emp.terminationDate || '-'}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="px-2 py-0.5 text-[11px] font-medium bg-[#FEF2F2] text-[#B91C1C] rounded border border-[#FECACA]">
                        {emp.terminationType || 'অব্যাহতিপ্রাপ্ত'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#57534E] max-w-xs">
                      <div className="truncate font-medium text-[#1C1917]">{emp.terminationReason || '-'}</div>
                      {emp.terminationNotes && (
                        <div className="text-[10px] text-[#57534E] truncate">
                          নোট: {emp.terminationNotes}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-center whitespace-nowrap">
                      {emp.finalSalarySettled ? (
                        <span className="px-2 py-0.5 text-[11px] font-semibold bg-[#F0FDF4] text-[#15803D] rounded border border-[#BBF7D0]">
                          পরিশোধিত (Paid)
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 text-[11px] font-semibold bg-[#FEF2F2] text-[#B91C1C] rounded border border-[#FECACA]">
                          বকেয়া চূড়ান্ত বেতন
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        {canViewProfile && (
                          <button
                            onClick={() => onSelectEmployee(emp.id)}
                            title="বিস্তারিত প্রোফাইল দেখুন"
                            className="p-1.5 text-[#57534E] hover:text-[#14532D] hover:bg-[#FAF9F6] rounded-md"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                        )}
                        {canSettle && (
                          <button
                            onClick={() => setSettlementTarget(emp)}
                            title="চূড়ান্ত বেতন পে-স্লিপ ও নিষ্পত্তি রসিদ"
                            className="p-1.5 text-[#14532D] hover:bg-[#F0FDF4] rounded-md flex items-center gap-1"
                          >
                            <FileText className="w-4 h-4" />
                          </button>
                        )}
                        {canEditEmployee && (
                          <button
                            onClick={() => setRehireTarget(emp)}
                            title="সংস্থায় পুনর্বহাল করুন (Rehire)"
                            className="px-2 py-1 text-xs font-semibold text-[#14532D] bg-[#F0FDF4] hover:bg-[#DCFCE7] border border-[#BBF7D0] rounded-md flex items-center gap-1"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            <span>পুনর্বহাল</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          /* =========================================================
             STANDARD EMPLOYEE TABLE (ACTIVE & ALL EMPLOYEES)
             ========================================================= */
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F5F4EF] border-b border-[#E5E7EB] text-[#57534E] text-xs font-semibold">
                <tr>
                  <th className="py-3 px-4">
                    <button
                      onClick={() => {
                        setSortBy('code');
                        setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
                      }}
                      className="flex items-center gap-1 font-semibold hover:text-[#1C1917] whitespace-nowrap"
                    >
                      <span>Employee ID</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4">
                    <button
                      onClick={() => {
                        setSortBy('name');
                        setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
                      }}
                      className="flex items-center gap-1 font-semibold hover:text-[#1C1917] whitespace-nowrap"
                    >
                      <span>নাম ও ছবি</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4 whitespace-nowrap">বিভাগ</th>
                  <th className="py-3 px-4 whitespace-nowrap">পদবি</th>
                  <th className="py-3 px-4 whitespace-nowrap">মোবাইল</th>
                  <th className="py-3 px-4 whitespace-nowrap">NID / Email</th>
                  <th className="py-3 px-4 whitespace-nowrap">যোগদানের তারিখ</th>
                  <th className="py-3 px-4 whitespace-nowrap">স্ট্যাটাস</th>
                  {canViewSalary && (
                    <th className="py-3 px-4 text-right whitespace-nowrap">মূল বেতন ও বোনাস</th>
                  )}
                  <th className="py-3 px-4 text-right whitespace-nowrap">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {paginatedEmployees.map((emp) => {
                  const isEmpTerminated =
                    emp.employmentStatus === 'Terminated' || Boolean(emp.terminationDate);
                  const empNumInfo = formatEmployeeNumberDisplay(emp);

                  return (
                    <tr
                      key={emp.id}
                      className={`hover:bg-[#FAF9F6] transition-colors ${
                        isEmpTerminated ? 'bg-[#FFFBEB]/40' : ''
                      }`}
                    >
                      <td className="py-3 px-4 font-mono-num text-xs whitespace-nowrap">
                        <div
                          className={
                            empNumInfo.isOfficial
                              ? 'font-semibold text-[#1C1917]'
                              : 'text-[#57534E] italic'
                          }
                        >
                          {empNumInfo.display}
                        </div>
                        {empNumInfo.systemId && !isCanonicalOfficialNumber(emp.employeeCode) && (
                          <div className="text-[10px] text-[#57534E]">
                            DB: {empNumInfo.systemId}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-3">
                          {emp.photoUrl ? (
                            <img
                              src={emp.photoUrl}
                              alt={emp.fullName}
                              referrerPolicy="no-referrer"
                              className="w-8 h-8 rounded-lg object-cover border border-[#E5E7EB] shrink-0"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-lg bg-[#FAF9F6] border border-[#E5E7EB] flex items-center justify-center text-xs font-bold text-[#14532D] shrink-0">
                              {emp.fullName?.charAt(0) || 'ক'}
                            </div>
                          )}
                          <div>
                            {canViewProfile ? (
                              <button
                                onClick={() => onSelectEmployee(emp.id)}
                                className="font-semibold text-[#1C1917] hover:text-[#14532D] hover:underline text-left block"
                              >
                                {emp.fullName}
                              </button>
                            ) : (
                              <div className="font-semibold text-[#1C1917]">{emp.fullName}</div>
                            )}
                            <div className="text-[11px] text-[#57534E]">
                              {emp.profileCompletionStatus === 'COMPLETE' ? (
                                <span className="text-[#15803D]">সম্পূর্ণ প্রোফাইল</span>
                              ) : emp.profileCompletionStatus === 'PARTIAL' ? (
                                <span className="text-[#B45309]">আংশিক পূরণ</span>
                              ) : (
                                <span className="text-[#57534E]">অসম্পূর্ণ তথ্য</span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-[#1C1917] whitespace-nowrap">
                        <div>{emp.departmentName}</div>
                        {emp.branchName && (
                          <div className="text-[11px] text-[#57534E]">
                            শাখা: {emp.branchName}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-[#57534E] whitespace-nowrap">
                        {emp.designationName}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-xs text-[#1C1917] whitespace-nowrap">
                        {emp.mobile || <span className="text-[#57534E]">প্রদান করা হয়নি</span>}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#57534E] whitespace-nowrap">
                        <div className="font-mono-num">{emp.nid || '-'}</div>
                        <div className="text-[11px] text-[#57534E]">{emp.email || ''}</div>
                      </td>
                      <td className="py-3 px-4 font-mono-num text-xs text-[#57534E] whitespace-nowrap">
                        {emp.joiningDate || <span>-</span>}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        {isEmpTerminated ? (
                          <span className="text-[#B91C1C] font-semibold">
                            অব্যাহতিপ্রাপ্ত ({emp.terminationDate || 'Terminated'})
                          </span>
                        ) : (
                          <span
                            className={
                              emp.employmentStatus === 'Active'
                                ? 'text-[#15803D] font-semibold'
                                : 'text-[#57534E]'
                            }
                          >
                            {getEmploymentStatusLabel(emp.employmentStatus, language)}
                          </span>
                        )}
                      </td>
                      {canViewSalary && (
                        <td className="py-3 px-4 text-right font-mono-num font-semibold text-[#1C1917] whitespace-nowrap">
                          <div>{formatTaka(emp.basicSalary)}</div>
                          <div className="text-[10px] font-normal text-[#14532D]">
                            বোনাস: {formatTaka(emp.monthlyBonus ?? 150)}
                          </div>
                          {emp.fridayBonusEligible === true ? (
                            <div className="text-[10px] font-normal text-[#15803D]">
                              শুক্র অতিরিক্ত: হ্যাঁ
                            </div>
                          ) : emp.fridayBonusEligible === false ? (
                            <div className="text-[10px] font-normal text-[#57534E]">
                              শুক্র অতিরিক্ত: না
                            </div>
                          ) : (
                            <div className="text-[10px] font-semibold text-[#B45309]">
                              শুক্র নীতি: যাচাই বাকি
                            </div>
                          )}
                          {emp.basicSalaryVerifiedByAdmin === false && (
                            <div className="text-[10px] font-normal text-[#B45309]">
                              বেতন যাচাই বাকি
                            </div>
                          )}
                        </td>
                      )}
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          {canViewProfile && (
                            <button
                              onClick={() => onSelectEmployee(emp.id)}
                              title="প্রোফাইল দেখুন"
                              className="p-1.5 text-[#57534E] hover:text-[#14532D] hover:bg-[#F5F4EF] rounded-md"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                          )}
                          {canViewIdCard && (
                            <button
                              onClick={() => {
                                window.history.pushState({}, '', '/id-card');
                                window.dispatchEvent(new PopStateEvent('popstate'));
                              }}
                              title="আইডি কার্ড দেখুন"
                              className="p-1.5 text-[#14532D] hover:bg-[#F0FDF4] rounded-md"
                            >
                              <CreditCard className="w-4 h-4" />
                            </button>
                          )}
                          {canEditEmployee && (
                            <>
                              {!isEmpTerminated ? (
                                <button
                                  onClick={() => setTerminateTarget(emp)}
                                  title="চাকরি থেকে অব্যাহতি / বরখাস্ত করুন"
                                  className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded-md"
                                >
                                  <UserX className="w-4 h-4" />
                                </button>
                              ) : (
                                <>
                                  {canSettle && (
                                    <button
                                      onClick={() => setSettlementTarget(emp)}
                                      title="চূড়ান্ত বেতন রসিদ"
                                      className="p-1.5 text-[#14532D] hover:bg-[#F0FDF4] rounded-md"
                                    >
                                      <FileText className="w-4 h-4" />
                                    </button>
                                  )}
                                  <button
                                    onClick={() => setRehireTarget(emp)}
                                    title="পুনর্বহাল করুন"
                                    className="p-1.5 text-[#15803D] hover:bg-[#F0FDF4] rounded-md"
                                  >
                                    <UserPlus className="w-4 h-4" />
                                  </button>
                                </>
                              )}
                              <button
                                onClick={() => handleOpenEdit(emp)}
                                title="সম্পাদনা করুন"
                                className="p-1.5 text-[#57534E] hover:text-[#1C1917] hover:bg-[#F5F4EF] rounded-md"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                            </>
                          )}
                          {canDeleteEmployee && (
                            <button
                              onClick={() => setDeleteTarget(emp)}
                              title="মুছে ফেলুন"
                              className="p-1.5 text-[#57534E] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-md"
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
        )}

            {/* Pagination Footer */}
            <div className="px-6 py-3.5 border-t border-[#E5E7EB] flex items-center justify-between text-xs text-[#57534E]">
              <div>
                মোট <span className="font-mono-num font-semibold text-[#1C1917]">{filteredEmployees.length}</span> জন
                কর্মচারীর মধ্যে পৃষ্ঠা <span className="font-mono-num">{page}</span> /{' '}
                <span className="font-mono-num">{totalPages}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="px-3 py-1.5 border border-[#D6D3D1] rounded-md disabled:opacity-40 hover:bg-[#FAF9F6] text-[#1C1917]"
                >
                  পূর্ববর্তী
                </button>
                <button
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-3 py-1.5 border border-[#D6D3D1] rounded-md disabled:opacity-40 hover:bg-[#FAF9F6] text-[#1C1917]"
                >
                  পরবর্তী
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Add / Edit Employee Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/45 p-4 overflow-y-auto">
          <div className="bg-white border border-[#E5E7EB] rounded-lg max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E5E7EB] bg-[#FAF9F6]">
              <h3 className="text-base font-bold text-[#1C1917]">
                {editingId ? 'কর্মচারীর তথ্য সম্পাদনা করুন' : 'নতুন কর্মচারী যোগ করুন'}
              </h3>
              <button
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-[#57534E] hover:text-[#1C1917] rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5 text-xs">
              {modalError && (
                <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-lg font-medium">
                  {modalError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-semibold text-slate-700 flex items-center gap-1">
                      <Lock className="w-3 h-3 text-[#14532D]" />
                      <span>স্থায়ী কর্মচারী নম্বর</span>
                    </label>
                    <span className="text-[10px] text-[#57534E]">
                      {editingId ? 'অপরিবর্তনীয়' : 'স্বয়ংক্রিয়'}
                    </span>
                  </div>
                  <div className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg font-mono-num bg-[#F5F4EF] text-[#1C1917] font-semibold">
                    {editingId
                      ? formData.officialEmployeeNumber || formData.employeeCode || '—'
                      : officialNumberStatus?.nextOfficialNumber
                      ? `${officialNumberStatus.nextOfficialNumber} (স্বয়ংক্রিয়)`
                      : 'সংরক্ষণের সময় স্বয়ংক্রিয়ভাবে বরাদ্দ হবে'}
                  </div>
                  {!editingId && officialNumberStatus && !officialNumberStatus.counterExists && employeesList.length > 0 && (
                    <p className="text-[10px] text-[#B45309] mt-1">
                      নতুন কর্মচারী যোগ করার আগে সুপার অ্যাডমিনকে প্রথমে &quot;স্থায়ী নম্বর (HRF)&quot; মাইগ্রেশন সম্পন্ন করতে হবে।
                    </p>
                  )}
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    পূর্ণ নাম (Full Name) *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.fullName}
                    onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    মোবাইল নম্বর (ঐচ্ছিক / পরে যুক্তযোগ্য)
                  </label>
                  <input
                    type="text"
                    value={formData.mobile}
                    placeholder="01XXXXXXXXX"
                    onChange={(e) => setFormData({ ...formData, mobile: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    জরুরী যোগাযোগ (Emergency Contact)
                  </label>
                  <input
                    type="text"
                    value={formData.emergencyContact}
                    onChange={(e) =>
                      setFormData({ ...formData, emergencyContact: e.target.value })
                    }
                    placeholder="জরুরী যোগাযোগের নম্বর / তথ্য"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    NID নম্বর
                  </label>
                  <input
                    type="text"
                    value={formData.nid}
                    onChange={(e) => setFormData({ ...formData, nid: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    রক্তের গ্রুপ (Blood Group)
                  </label>
                  <select
                    value={formData.bloodGroup || 'A+'}
                    onChange={(e) =>
                      setFormData({ ...formData, bloodGroup: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg bg-white font-semibold text-[#1C1917]"
                  >
                    <option value="A+">A+ (A Positive)</option>
                    <option value="A-">A- (A Negative)</option>
                    <option value="B+">B+ (B Positive)</option>
                    <option value="B-">B- (B Negative)</option>
                    <option value="O+">O+ (O Positive)</option>
                    <option value="O-">O- (O Negative)</option>
                    <option value="AB+">AB+ (AB Positive)</option>
                    <option value="AB-">AB- (AB Negative)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    জন্ম তারিখ (Date of Birth)
                  </label>
                  <input
                    type="date"
                    value={formData.dateOfBirth}
                    onChange={(e) =>
                      setFormData({ ...formData, dateOfBirth: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    যোগদানের তারিখ (Joining Date — ঐচ্ছিক)
                  </label>
                  <input
                    type="date"
                    value={formData.joiningDate}
                    onChange={(e) =>
                      setFormData({ ...formData, joiningDate: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    শাখা / ব্রাঞ্চ (Branch — প্রযোজ্য ক্ষেত্রে)
                  </label>
                  <input
                    type="text"
                    value={formData.branchName}
                    placeholder="শাখার নাম বা নম্বর"
                    onChange={(e) =>
                      setFormData({ ...formData, branchName: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="col-span-1 sm:col-span-2">
                  <OptimizedImageUploader
                    label="প্রোফাইল ছবি (Profile Photo — সর্বোচ্চ ২০ MB)"
                    category="EMPLOYEE_PROFILE"
                    storageFolder={`employee-photos/${(formData.employeeCode || 'draft').replace(/[^a-zA-Z0-9_-]/g, '_')}`}
                    currentImageUrl={formData.photoUrl}
                    currentStoragePath={formData.photoStoragePath}
                    customFileName="profile"
                    disabled={submitting}
                    compact
                    aspectRatioHint="1:1 স্কয়ার (Clear Face & Natural Color)"
                    onUploadSuccess={(res) => {
                      setFormData((prev) => ({
                        ...prev,
                        photoUrl: res.downloadUrl,
                        photoStoragePath: res.storagePath,
                        photoFileType: res.fileType,
                        photoOriginalSize: res.originalSize,
                        photoCompressedSize: res.compressedSize,
                      }));
                      showToast(`ছবি সফলভাবে অপটিমাইজ ও সংরক্ষণ হয়েছে (${res.savingsPercent}% সাইজ কমেছে)!`, 'success');
                    }}
                    onImageRemove={() => {
                      setFormData((prev) => ({
                        ...prev,
                        photoUrl: '',
                        photoStoragePath: '',
                        photoFileType: '',
                        photoOriginalSize: 0,
                        photoCompressedSize: 0,
                      }));
                      showToast('প্রোফাইল ছবি সরানো হয়েছে।', 'success');
                    }}
                    onError={(err) => showToast(err, 'error')}
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    বিভাগ (Department) *
                  </label>
                  <select
                    required
                    value={formData.departmentId}
                    onChange={(e) =>
                      setFormData({ ...formData, departmentId: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">নির্বাচন করুন</option>
                    {departmentsList.map((d) => (
                      <option key={d.id} value={String(d.id)}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    পদবি (Designation) *
                  </label>
                  <select
                    required
                    value={formData.designationId}
                    onChange={(e) =>
                      setFormData({ ...formData, designationId: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">নির্বাচন করুন</option>
                    {designationsList.map((ds) => (
                      <option key={ds.id} value={String(ds.id)}>
                        {ds.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    চাকরির ধরন (Employment Type)
                  </label>
                  <select
                    value={formData.employmentType}
                    onChange={(e) =>
                      setFormData({ ...formData, employmentType: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Full Time">Full Time</option>
                    <option value="Part Time">Part Time</option>
                    <option value="Contract">Contract</option>
                    <option value="Temporary">Temporary</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    চাকরির অবস্থা (Employment Status)
                  </label>
                  <select
                    value={formData.employmentStatus}
                    onChange={(e) =>
                      setFormData({ ...formData, employmentStatus: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                    <option value="Resigned">Resigned</option>
                    <option value="Terminated">Terminated</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    বেতনের ধরন (Salary Type)
                  </label>
                  <select
                    value={formData.salaryType}
                    onChange={(e) =>
                      setFormData({ ...formData, salaryType: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Monthly">Monthly (মাসিক)</option>
                    <option value="Daily">Daily (দৈনিক)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    মূল বেতন (Basic Salary ৳) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={formData.basicSalary}
                    onChange={(e) =>
                      setFormData({ ...formData, basicSalary: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#1C1917] mb-1">
                    মাসিক বোনাস / চুল কাটার বোনাস (৳)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={formData.monthlyBonus}
                    onChange={(e) =>
                      setFormData({ ...formData, monthlyBonus: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg font-mono-num"
                  />
                  <p className="text-[10px] text-[#57534E] mt-0.5">
                    ডিফল্ট ১৫০ ৳ · প্রয়োজনে ০ বা কাস্টম পরিমাণ দিন
                  </p>
                </div>

                <div className="sm:col-span-3 bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-[#1C1917]">
                      শুক্রবারের অতিরিক্ত বেতন প্রযোজ্য *
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, fridayBonusEligible: 'true' })}
                      className={`px-3.5 py-1.5 text-xs font-semibold rounded-md border transition-colors ${
                        formData.fridayBonusEligible === 'true'
                          ? 'bg-[#14532D] border-[#14532D] text-white'
                          : 'bg-white border-[#D6D3D1] text-[#1C1917] hover:bg-[#F0FDF4]'
                      }`}
                    >
                      হ্যাঁ
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, fridayBonusEligible: 'false' })}
                      className={`px-3.5 py-1.5 text-xs font-semibold rounded-md border transition-colors ${
                        formData.fridayBonusEligible === 'false'
                          ? 'bg-[#1C1917] border-[#1C1917] text-white'
                          : 'bg-white border-[#D6D3D1] text-[#1C1917] hover:bg-[#F5F4EF]'
                      }`}
                    >
                      না
                    </button>
                    {editingId && formData.fridayBonusEligible === '' && (
                      <span className="text-[11px] font-semibold text-[#B45309]">
                        যাচাই বাকি (নির্বাচন করুন)
                      </span>
                    )}
                  </div>
                </div>

                <div className="sm:col-span-3 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      বর্তমান ঠিকানা (Current Address)
                    </label>
                    <input
                      type="text"
                      value={formData.currentAddress}
                      onChange={(e) =>
                        setFormData({ ...formData, currentAddress: e.target.value })
                      }
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      স্থায়ী ঠিকানা (Permanent Address)
                    </label>
                    <input
                      type="text"
                      value={formData.permanentAddress}
                      onChange={(e) =>
                        setFormData({ ...formData, permanentAddress: e.target.value })
                      }
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div className="sm:col-span-3 flex items-center gap-2 pt-1">
                  <input
                    id="basicSalaryVerifiedCheck"
                    type="checkbox"
                    checked={formData.basicSalaryVerifiedByAdmin}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        basicSalaryVerifiedByAdmin: e.target.checked,
                      })
                    }
                  />
                  <label
                    htmlFor="basicSalaryVerifiedCheck"
                    className="font-semibold text-slate-700 cursor-pointer"
                  >
                    মূল বেতন অ্যাডমিন কর্তৃক যাচাইকৃত ও চূড়ান্ত (Verified Basic Salary)
                  </label>
                </div>

                {/* Future Biometric Attendance Preparation Fields */}
                <div className="sm:col-span-3 border border-slate-200 rounded-lg p-4 bg-slate-50/70 space-y-3">
                  <div>
                    <div className="font-bold text-slate-800">
                      বায়োমেট্রিক হাজিরা প্রস্তুতি (ঐচ্ছিক)
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Biometric User ID
                      </label>
                      <input
                        type="text"
                        value={formData.biometricUserId}
                        placeholder="অসংযুক্ত (Unlinked)"
                        onChange={(e) =>
                          setFormData({ ...formData, biometricUserId: e.target.value })
                        }
                        className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Device Employee ID
                      </label>
                      <input
                        type="text"
                        value={formData.deviceEmployeeId}
                        placeholder="অসংযুক্ত (Unlinked)"
                        onChange={(e) =>
                          setFormData({ ...formData, deviceEmployeeId: e.target.value })
                        }
                        className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Assigned Attendance Location
                      </label>
                      <input
                        type="text"
                        value={formData.assignedAttendanceLocation}
                        placeholder="কর্মস্থলের নাম লিখুন"
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            assignedAttendanceLocation: e.target.value,
                          })
                        }
                        className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Face Enrollment Status
                      </label>
                      <select
                        value={formData.faceEnrollmentStatus}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            faceEnrollmentStatus: e.target.value,
                          })
                        }
                        className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="NOT_ENROLLED">অসংযুক্ত (Unenrolled)</option>
                        <option value="PENDING">প্রক্রিয়াধীন (Pending)</option>
                        <option value="ENROLLED">এনরোল্ড (Enrolled)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Fingerprint Enrollment Status
                      </label>
                      <select
                        value={formData.fingerprintEnrollmentStatus}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            fingerprintEnrollmentStatus: e.target.value,
                          })
                        }
                        className="w-full px-3 py-1.5 border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="NOT_ENROLLED">অসংযুক্ত (Unenrolled)</option>
                        <option value="PENDING">প্রক্রিয়াধীন (Pending)</option>
                        <option value="ENROLLED">এনরোল্ড (Enrolled)</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#E5E7EB]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-[#1C1917] bg-[#FAF9F6] hover:bg-[#F5F4EF] border border-[#E5E7EB] rounded-lg"
                >
                  বাতিল করুন
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg disabled:opacity-50"
                >
                  {submitting ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        message={`আপনি কি নিশ্চিতভাবে "${deleteTarget?.fullName}"-এর তথ্য মুছে ফেলতে চান?`}
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />

      {/* Bulk Employee Import & Bulk Friday Policy Modals (Super Admin Only) */}
      {isSuperAdmin && (
        <>
          <OfficialNumberMigrationModal
            open={migrationModalOpen}
            onClose={() => setMigrationModalOpen(false)}
            apiFetch={apiFetch}
            onComplete={() => loadData()}
            showToast={showToast}
          />
          <BulkEmployeeImportModal
            open={bulkImportOpen}
            onClose={() => setBulkImportOpen(false)}
            existingEmployees={employeesList}
            apiFetch={apiFetch}
            onImportComplete={() => loadData()}
            showToast={showToast}
          />
          <BulkFridayPolicyModal
            open={bulkPolicyOpen}
            onClose={() => setBulkPolicyOpen(false)}
            employeesList={employeesList}
            departmentsList={departmentsList}
            apiFetch={apiFetch}
            onComplete={() => loadData()}
            showToast={showToast}
          />
        </>
      )}

      {/* Employee Termination Modal */}
      <TerminationModal
        employee={terminateTarget}
        open={Boolean(terminateTarget)}
        onClose={() => setTerminateTarget(null)}
        onSuccess={() => loadData()}
        showToast={showToast}
      />

      {/* Final Settlement Slip & Voucher Modal */}
      <FinalSettlementSlipModal
        employee={settlementTarget}
        open={Boolean(settlementTarget)}
        onClose={() => setSettlementTarget(null)}
        onSuccess={() => loadData()}
        showToast={showToast}
      />

      {/* Rehire Employee Modal */}
      <RehireModal
        employee={rehireTarget}
        open={Boolean(rehireTarget)}
        onClose={() => setRehireTarget(null)}
        onSuccess={() => loadData()}
        showToast={showToast}
      />
    </div>
  );
};
