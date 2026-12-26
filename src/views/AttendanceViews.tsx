import React, { useEffect, useState, useMemo } from 'react';
import { Plus, Edit2, Trash2, X, Calendar } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { hasPermission, hasAnyPermission } from '../shared/permissions.ts';
import { BENGALI_MONTHS, formatTaka, getLeaveTypeLabel } from '../utils/formatters.ts';
import { calculateLeaveDaysCount, getDatesBetween, isFridayDate } from '../shared/salaryEngine.ts';
import {
  getDhakaNowParts,
  getDhakaTodayYMD,
  getSelectableYears,
} from '../shared/dhakaCalendar.ts';
import { MonthlyCalendarSummaryCard } from '../components/MonthlyCalendarSummaryCard.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import {
  leaveService,
  absenceService,
  employeeService,
  departmentService,
  reportService,
} from '../services/firebaseServices.ts';

interface AttendanceProps {
  onSelectEmployee: (id: number) => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

export const LeavesView: React.FC<AttendanceProps> = ({ onSelectEmployee, showToast }) => {
  const { apiFetch, user } = useAuth();
  const { language } = useLanguage();
  const canAddLeave = hasAnyPermission(user, [
    ['leaves', 'add'],
    ['attendance', 'add'],
  ]);
  const canEditLeave = hasAnyPermission(user, [
    ['leaves', 'edit'],
    ['attendance', 'edit'],
  ]);
  const canDeleteLeave = hasAnyPermission(user, [
    ['leaves', 'delete'],
    ['attendance', 'delete'],
  ]);
  const canApproveLeave = hasAnyPermission(user, [
    ['leaves', 'approve'],
    ['attendance', 'approve'],
  ]);
  const canViewProfile = hasPermission(user, 'employee_profile', 'view');

  const [leavesList, setLeavesList] = useState<any[]>([]);
  const [employeesList, setEmployeesList] = useState<any[]>([]);
  const [departmentsList, setDepartmentsList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [empFilter, setEmpFilter] = useState('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [viewMode, setViewMode] = useState<'ALL' | 'CURRENT'>('ALL');

  const initialDhakaToday = getDhakaTodayYMD();

  // Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [employeeId, setEmployeeId] = useState('');
  const [leaveType, setLeaveType] = useState('Casual');
  const [isPaid, setIsPaid] = useState(true);
  const [startDate, setStartDate] = useState(initialDhakaToday);
  const [endDate, setEndDate] = useState(initialDhakaToday);
  const [reason, setReason] = useState('');
  const [status, setStatus] = useState('Approved');
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [modalError, setModalError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<any>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [lvs, emps, depts] = await Promise.all([
        leaveService.list(apiFetch),
        employeeService.list(apiFetch),
        departmentService.list(apiFetch),
      ]);
      setLeavesList(lvs);
      setEmployeesList(emps);
      setDepartmentsList(depts);
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const todayStr = getDhakaTodayYMD();

  const filteredLeaves = useMemo(() => {
    return leavesList.filter((l) => {
      if (empFilter !== 'ALL' && String(l.employeeId) !== empFilter) return false;
      if (deptFilter !== 'ALL' && String(l.departmentId) !== deptFilter) return false;
      if (viewMode === 'CURRENT') {
        return l.status === 'Approved' && todayStr >= l.startDate && todayStr <= l.endDate;
      }
      return true;
    });
  }, [leavesList, empFilter, deptFilter, viewMode, todayStr]);

  const computedDays = calculateLeaveDaysCount(startDate, endDate);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setModalError('');
    if (!editingId && !employeeId) {
      const msg = 'অনুগ্রহ করে একজন কর্মচারী নির্বাচন করুন।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    if (!startDate || !endDate) {
      const msg = 'শুরুর এবং শেষ তারিখ নির্বাচন করুন।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    if (endDate < startDate) {
      const msg = 'শেষ তারিখ শুরুর তারিখের পূর্বে হতে পারবে না।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      const msg = 'অনুগ্রহ করে ছুটির কারণ লিখুন।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    setSubmitting(true);
    try {
      if (editingId) {
        const payload: any = {
          leaveType,
          isPaid,
          startDate,
          endDate,
          reason: trimmedReason,
        };
        if (canApproveLeave) {
          payload.status = status;
        }
        await leaveService.update(apiFetch, editingId, payload);
        showToast('ছুটির তথ্য আপডেট করা হয়েছে।');
      } else {
        await leaveService.create(apiFetch, {
          employeeId: Number(employeeId),
          leaveType,
          isPaid,
          startDate,
          endDate,
          reason: trimmedReason,
          status: canApproveLeave ? status : 'Pending',
        });
        showToast('নতুন ছুটির রেকর্ড সংরক্ষণ করা হয়েছে।');
      }
      setModalOpen(false);
      await loadData();
    } catch (err: any) {
      const msg = err?.message || 'ছুটির রেকর্ড সংরক্ষণ করতে সমস্যা হয়েছে।';
      setModalError(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await leaveService.remove(apiFetch, deleteTarget.id);
      showToast('ছুটির রেকর্ড মুছে ফেলা হয়েছে।');
      setDeleteTarget(null);
      await loadData();
    } catch (err: any) {
      showToast(err?.message || 'ছুটির রেকর্ড মুছে ফেলতে সমস্যা হয়েছে।', 'error');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-[#1C1917]">ছুটি ব্যবস্থাপনা (Leave Management)</h2>
          </div>
          {canAddLeave && (
            <button
              onClick={() => {
                const firstActive =
                  employeesList.find((e) => e.employmentStatus === 'Active') || employeesList[0];
                setEditingId(null);
                setEmployeeId(firstActive?.id ? String(firstActive.id) : '');
                setLeaveType('Casual');
                setIsPaid(true);
                setStartDate(todayStr);
                setEndDate(todayStr);
                setReason('');
                setStatus(canApproveLeave ? 'Approved' : 'Pending');
                setModalError('');
                setModalOpen(true);
              }}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg flex items-center gap-1.5 whitespace-nowrap transition-colors self-start sm:self-auto"
            >
              <Plus className="w-4 h-4" />
              <span>ছুটি যোগ করুন</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="flex items-center gap-1 p-1 bg-[#F5F4EF] border border-[#E5E7EB] rounded-lg">
            <button
              onClick={() => setViewMode('ALL')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                viewMode === 'ALL'
                  ? 'bg-[#14532D] text-white font-semibold'
                  : 'text-[#57534E] hover:text-[#1C1917]'
              }`}
            >
              সকল ছুটির ইতিহাস
            </button>
            <button
              onClick={() => setViewMode('CURRENT')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                viewMode === 'CURRENT'
                  ? 'bg-[#14532D] text-white font-semibold'
                  : 'text-[#57534E] hover:text-[#1C1917]'
              }`}
            >
              বর্তমানে ছুটিতে থাকা কর্মচারী
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white"
            >
              <option value="ALL">সকল বিভাগ</option>
              {departmentsList.map((d) => (
                <option key={d.id} value={String(d.id)}>
                  {d.name}
                </option>
              ))}
            </select>

            <select
              value={empFilter}
              onChange={(e) => setEmpFilter(e.target.value)}
              className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white"
            >
              <option value="ALL">সকল কর্মচারী</option>
              {employeesList.map((e) => (
                <option key={e.id} value={String(e.id)}>
                  {e.fullName} ({e.employeeCode})
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#57534E]">লোড হচ্ছে...</div>
        ) : filteredLeaves.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#57534E]">কোনো ছুটির রেকর্ড পাওয়া যায়নি।</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#FAF9F6] border-b border-[#E5E7EB] text-xs font-semibold text-[#57534E]">
                <tr>
                  <th className="py-3 px-4">কর্মচারীর নাম</th>
                  <th className="py-3 px-4">বিভাগ</th>
                  <th className="py-3 px-4">ছুটির ধরন</th>
                  <th className="py-3 px-4">শুরুর তারিখ</th>
                  <th className="py-3 px-4">শেষ তারিখ</th>
                  <th className="py-3 px-4 text-right">মোট দিন</th>
                  <th className="py-3 px-4">কারণ</th>
                  <th className="py-3 px-4">স্ট্যাটাস</th>
                  <th className="py-3 px-4">যুক্ত করেছেন</th>
                  {(canEditLeave || canDeleteLeave) && (
                    <th className="py-3 px-4 text-right">অ্যাকশন</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {filteredLeaves.map((lv) => (
                  <tr key={lv.id} className="hover:bg-[#FAF9F6] transition-colors">
                    <td className="py-3 px-4">
                      {canViewProfile ? (
                        <button
                          onClick={() => onSelectEmployee(lv.employeeId)}
                          className="font-semibold text-[#1C1917] hover:text-[#14532D] hover:underline text-left"
                        >
                          {lv.employeeName}
                        </button>
                      ) : (
                        <div className="font-semibold text-[#1C1917]">{lv.employeeName}</div>
                      )}
                      <div className="text-[11px] font-mono-num text-[#78716C]">
                        {lv.employeeCode}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-[#57534E] text-xs">{lv.departmentName}</td>
                    <td className="py-3 px-4 text-xs">
                      <div className="text-[#1C1917] font-medium">{getLeaveTypeLabel(lv.leaveType, language)}</div>
                      <div className="text-[11px] text-[#78716C]">
                        {lv.isPaid ? 'সবেতন ছুটি (Paid)' : 'বিনা বেতনে (Unpaid)'}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono-num text-xs text-[#1C1917]">{lv.startDate}</td>
                    <td className="py-3 px-4 font-mono-num text-xs text-[#1C1917]">{lv.endDate}</td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold text-[#1C1917]">
                      {lv.totalDays} দিন
                    </td>
                    <td className="py-3 px-4 text-xs text-[#57534E]">{lv.reason}</td>
                    <td className="py-3 px-4 text-xs">
                      <span
                        className={
                          lv.status === 'Approved'
                            ? 'text-[#15803D] font-semibold'
                            : lv.status === 'Rejected'
                            ? 'text-[#B91C1C] font-semibold'
                            : 'text-[#B45309] font-semibold'
                        }
                      >
                        {lv.status === 'Approved'
                          ? 'অনুমোদিত'
                          : lv.status === 'Rejected'
                          ? 'বাতিল'
                          : 'অপেক্ষমাণ'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#57534E]">{lv.addedByName}</td>
                    {(canEditLeave || canDeleteLeave) && (
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {canEditLeave && (
                            <button
                              onClick={() => {
                                setEditingId(lv.id);
                                setEmployeeId(String(lv.employeeId));
                                setLeaveType(lv.leaveType);
                                setIsPaid(lv.isPaid);
                                setStartDate(lv.startDate);
                                setEndDate(lv.endDate);
                                setReason(lv.reason);
                                setStatus(lv.status);
                                setModalError('');
                                setModalOpen(true);
                              }}
                              className="p-1.5 text-[#57534E] hover:text-[#1C1917] hover:bg-[#F5F4EF] rounded-md transition-colors"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                          )}
                          {canDeleteLeave && (
                            <button
                              onClick={() => setDeleteTarget(lv)}
                              className="p-1.5 text-[#57534E] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-md transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/45 p-4">
          <div className="bg-white border border-[#E5E7EB] rounded-lg max-w-lg w-full max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between pb-3 border-b border-[#E5E7EB]">
              <h3 className="text-base font-bold text-[#1C1917]">
                {editingId ? 'ছুটির রেকর্ড সম্পাদনা করুন' : 'নতুন ছুটি যোগ করুন'}
              </h3>
              <button onClick={() => setModalOpen(false)} className="text-[#57534E] hover:text-[#1C1917]">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4 mt-4 text-xs">
              {modalError && (
                <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-lg font-medium">
                  {modalError}
                </div>
              )}
              {!editingId && (
                <div>
                  <label className="block font-semibold text-[#1C1917] mb-1">কর্মচারী *</label>
                  <select
                    required
                    value={employeeId}
                    onChange={(e) => setEmployeeId(e.target.value)}
                    className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg bg-white"
                  >
                    <option value="">নির্বাচন করুন</option>
                    {employeesList.map((emp) => (
                      <option key={emp.id} value={String(emp.id)}>
                        {emp.fullName} ({emp.employeeCode}) - {emp.departmentName}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#1C1917] mb-1">ছুটির ধরন *</label>
                  <select
                    value={leaveType}
                    onChange={(e) => setLeaveType(e.target.value)}
                    className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg bg-white"
                  >
                    <option value="Casual">Casual (নৈমিত্তিক)</option>
                    <option value="Sick">Sick (অসুস্থতাজনিত)</option>
                    <option value="Annual">Annual (বার্ষিক)</option>
                    <option value="Emergency">Emergency (জরুরি)</option>
                    <option value="Other">Other (অন্যান্য)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[#1C1917] mb-1">বেতন সমন্বয়</label>
                  <select
                    value={isPaid ? 'PAID' : 'UNPAID'}
                    onChange={(e) => setIsPaid(e.target.value === 'PAID')}
                    className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg bg-white"
                  >
                    <option value="PAID">সবেতন ছুটি (Paid Leave)</option>
                    <option value="UNPAID">বিনা বেতনে ছুটি (Unpaid Leave)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#1C1917] mb-1">শুরুর তারিখ *</label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#1C1917] mb-1">শেষ তারিখ *</label>
                  <input
                    type="date"
                    required
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg font-mono-num"
                  />
                </div>
              </div>

              <div className="bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg p-3 flex items-center justify-between">
                <span className="text-[#57534E]">স্বয়ংক্রিয় হিসাবকৃত মোট ছুটির দিন:</span>
                <span className="font-mono-num font-bold text-[#1C1917] text-sm">
                  {computedDays} দিন
                </span>
              </div>

              <div>
                <label className="block font-semibold text-[#1C1917] mb-1">ছুটির কারণ *</label>
                <input
                  type="text"
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg"
                />
              </div>

              {canApproveLeave ? (
                <div>
                  <label className="block font-semibold text-[#1C1917] mb-1">স্ট্যাটাস</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg bg-white"
                  >
                    <option value="Approved">Approved (অনুমোদিত)</option>
                    <option value="Pending">Pending (অপেক্ষমাণ)</option>
                    <option value="Rejected">Rejected (বাতিল)</option>
                  </select>
                </div>
              ) : (
                <div className="text-[11px] text-[#57534E] bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg px-3 py-2">
                  ছুটির আবেদনটি <strong className="text-[#B45309]">Pending (অপেক্ষমাণ)</strong> অবস্থায় সংরক্ষিত হবে; অনুমোদনের অনুমতিপ্রাপ্ত ব্যবহারকারী পরে এটি অনুমোদন করতে পারবেন।
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E5E7EB]">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 bg-[#FAF9F6] hover:bg-[#F5F4EF] border border-[#D6D3D1] text-[#1C1917] rounded-lg disabled:opacity-50"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 bg-[#14532D] hover:bg-[#0F3F22] text-white font-semibold rounded-lg disabled:opacity-50"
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
        message="আপনি কি নিশ্চিতভাবে এই ছুটির রেকর্ডটি মুছে ফেলতে চান?"
        loading={deleting}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={handleDelete}
      />
    </div>
  );
};

export const AbsencesView: React.FC<AttendanceProps> = ({ onSelectEmployee, showToast }) => {
  const { apiFetch, user } = useAuth();
  const canAddAbsence = hasAnyPermission(user, [
    ['absences', 'add'],
    ['attendance', 'add'],
  ]);
  const canEditAbsence = hasAnyPermission(user, [
    ['absences', 'edit'],
    ['attendance', 'edit'],
  ]);
  const canDeleteAbsence = hasAnyPermission(user, [
    ['absences', 'delete'],
    ['attendance', 'delete'],
  ]);
  const canViewProfile = hasPermission(user, 'employee_profile', 'view');
  const canViewSalaryMeta = hasAnyPermission(user, [
    ['salary_management', 'view'],
    ['salary_sheet', 'view'],
    ['employees', 'edit'],
  ]);
  const dhakaNow = getDhakaNowParts();

  const [absencesList, setAbsencesList] = useState<any[]>([]);
  const [employeesList, setEmployeesList] = useState<any[]>([]);
  const [departmentsList, setDepartmentsList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [viewSection, setViewSection] = useState<'RECORDS' | 'MONTHLY'>('MONTHLY');
  const [summaryMonth, setSummaryMonth] = useState(dhakaNow.month);
  const [summaryYear, setSummaryYear] = useState(dhakaNow.year);
  const [monthlySummary, setMonthlySummary] = useState<any>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);

  const [deptFilter, setDeptFilter] = useState('ALL');
  const [empFilter, setEmpFilter] = useState('ALL');
  const [dateFilter, setDateFilter] = useState('');

  // Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [employeeId, setEmployeeId] = useState('');
  const [date, setDate] = useState(dhakaNow.ymd);
  const [endDate, setEndDate] = useState(dhakaNow.ymd);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [modalError, setModalError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<any>(null);

  const loadMonthlySummary = async (yr = summaryYear, mo = summaryMonth, dept = deptFilter) => {
    setLoadingSummary(true);
    try {
      const res = await reportService.getMonthlyAttendanceSummary(apiFetch, yr, mo, dept);
      setMonthlySummary(res);
    } catch (err: any) {
      showToast(err.message || 'মাসিক উপস্থিতি হিসাব লোড করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setLoadingSummary(false);
    }
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [abs, emps, depts] = await Promise.all([
        absenceService.list(apiFetch),
        employeeService.list(apiFetch),
        departmentService.list(apiFetch),
      ]);
      setAbsencesList(abs);
      setEmployeesList(emps);
      setDepartmentsList(depts);
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    loadMonthlySummary(summaryYear, summaryMonth, deptFilter);
  }, [summaryYear, summaryMonth, deptFilter]);

  const filteredAbsences = useMemo(() => {
    return absencesList.filter((a) => {
      if (deptFilter !== 'ALL' && String(a.departmentId) !== deptFilter) return false;
      if (empFilter !== 'ALL' && String(a.employeeId) !== empFilter) return false;
      if (dateFilter && a.date !== dateFilter) return false;
      return true;
    });
  }, [absencesList, deptFilter, empFilter, dateFilter]);

  const filteredMonthlyRows = useMemo(() => {
    const rows: any[] = monthlySummary?.rows || [];
    return rows.filter((r) => {
      if (empFilter !== 'ALL' && String(r.employeeId) !== empFilter) return false;
      return true;
    });
  }, [monthlySummary, empFilter]);

  const computedAbsenceDays = editingId ? 1 : calculateLeaveDaysCount(date, endDate);
  const rangeDates = useMemo(
    () => (editingId ? [date] : getDatesBetween(date, endDate)),
    [editingId, date, endDate]
  );
  const hasFridayInRange = useMemo(
    () => rangeDates.some((dStr) => isFridayDate(dStr)),
    [rangeDates]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setModalError('');
    if (!editingId && !employeeId) {
      const msg = 'অনুগ্রহ করে একজন কর্মচারী নির্বাচন করুন।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    if (!date) {
      const msg = 'অনুগ্রহ করে অনুপস্থিতির তারিখ নির্বাচন করুন।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    if (!editingId && endDate && endDate < date) {
      const msg = 'শেষ তারিখ শুরুর তারিখের পূর্বে হতে পারবে না।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      const msg = 'অনুগ্রহ করে অনুপস্থিতির কারণ লিখুন।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    setSubmitting(true);
    try {
      const savedStart = date;
      const [savedYr, savedMo] = savedStart.split('-').map(Number);
      if (editingId) {
        await absenceService.update(apiFetch, editingId, { date: savedStart, reason: trimmedReason });
        showToast('অনুপস্থিতির রেকর্ড আপডেট করা হয়েছে।');
      } else {
        await absenceService.create(apiFetch, {
          employeeId: Number(employeeId),
          date: savedStart,
          startDate: savedStart,
          endDate: endDate || savedStart,
          reason: trimmedReason,
        });
        showToast(
          computedAbsenceDays > 1
            ? `টানা ${computedAbsenceDays} দিনের অনুপস্থিতি সফলভাবে লিপিবদ্ধ করা হয়েছে।`
            : 'অনুপস্থিতি সফলভাবে লিপিবদ্ধ করা হয়েছে।'
        );
        setViewSection('RECORDS');
      }
      if (dateFilter && dateFilter !== savedStart) {
        setDateFilter('');
      }
      if (savedYr && savedMo) {
        if (savedYr !== summaryYear) setSummaryYear(savedYr);
        if (savedMo !== summaryMonth) setSummaryMonth(savedMo);
      }
      setModalOpen(false);
      await Promise.all([
        loadData(),
        loadMonthlySummary(savedYr || summaryYear, savedMo || summaryMonth, deptFilter),
      ]);
    } catch (err: any) {
      const msg = err?.message || 'অনুপস্থিতি রেকর্ড সংরক্ষণ করতে সমস্যা হয়েছে।';
      setModalError(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await absenceService.remove(apiFetch, deleteTarget.id);
      showToast('অনুপস্থিতির রেকর্ড মুছে ফেলা হয়েছে।');
      setDeleteTarget(null);
      await Promise.all([loadData(), loadMonthlySummary()]);
    } catch (err: any) {
      showToast(err?.message || 'অনুপস্থিতির রেকর্ড মুছে ফেলতে সমস্যা হয়েছে।', 'error');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-[#1C1917]">
              উপস্থিতি ও অনুপস্থিতি ব্যবস্থাপনা (Attendance & Absence)
            </h2>
          </div>
          {canAddAbsence && (
            <button
              onClick={() => {
                const today = getDhakaTodayYMD();
                const firstActive =
                  employeesList.find((e) => e.employmentStatus === 'Active') || employeesList[0];
                setEditingId(null);
                setEmployeeId(firstActive?.id ? String(firstActive.id) : '');
                setDate(today);
                setEndDate(today);
                setReason('ব্যক্তিগত কারণে অনুপস্থিত');
                setModalError('');
                setModalOpen(true);
              }}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg flex items-center gap-1.5 whitespace-nowrap transition-colors self-start sm:self-auto"
            >
              <Plus className="w-4 h-4" />
              <span>অনুপস্থিতি যুক্ত করুন</span>
            </button>
          )}
        </div>

        {/* Sub-view Switcher & Month/Year Picker */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-1 p-1 bg-[#F5F4EF] border border-[#E5E7EB] rounded-lg">
            <button
              type="button"
              onClick={() => setViewSection('MONTHLY')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors flex items-center gap-1.5 ${
                viewSection === 'MONTHLY'
                  ? 'bg-[#14532D] text-white font-semibold'
                  : 'text-[#57534E] hover:text-[#1C1917]'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>মাসিক ক্যালেন্ডার ও উপস্থিতি হিসাব</span>
            </button>
            <button
              type="button"
              onClick={() => setViewSection('RECORDS')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                viewSection === 'RECORDS'
                  ? 'bg-[#14532D] text-white font-semibold'
                  : 'text-[#57534E] hover:text-[#1C1917]'
              }`}
            >
              অনুপস্থিতির রেকর্ড ({filteredAbsences.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={summaryMonth}
              onChange={(e) => setSummaryMonth(Number(e.target.value))}
              className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white"
            >
              {BENGALI_MONTHS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>

            <select
              value={summaryYear}
              onChange={(e) => setSummaryYear(Number(e.target.value))}
              className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white font-mono-num"
            >
              {getSelectableYears(summaryYear).map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white"
          >
            <option value="ALL">সকল বিভাগ</option>
            {departmentsList.map((d) => (
              <option key={d.id} value={String(d.id)}>
                {d.name}
              </option>
            ))}
          </select>

          <select
            value={empFilter}
            onChange={(e) => setEmpFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white"
          >
            <option value="ALL">সকল কর্মচারী</option>
            {employeesList.map((e) => (
              <option key={e.id} value={String(e.id)}>
                {e.fullName} ({e.employeeCode})
              </option>
            ))}
          </select>

          <div className="flex items-center gap-2">
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => {
                setDateFilter(e.target.value);
                if (e.target.value) setViewSection('RECORDS');
              }}
              className="w-full px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg font-mono-num"
            />
            {dateFilter && (
              <button
                onClick={() => setDateFilter('')}
                className="px-2.5 py-2 text-xs text-[#1C1917] bg-[#FAF9F6] border border-[#D6D3D1] rounded-lg"
              >
                সব
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Dynamic Monthly Calendar Summary Card */}
      <MonthlyCalendarSummaryCard
        year={summaryYear}
        month={summaryMonth}
        rows={filteredMonthlyRows}
        showOvertimePay={canViewSalaryMeta}
      />

      {/* Per-Employee Monthly Attendance & Friday Duty Table */}
      {viewSection === 'MONTHLY' && (
        <div className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden">
          {loadingSummary ? (
            <div className="p-8 text-center text-sm text-[#57534E]">
              মাসিক ক্যালেন্ডার ও উপস্থিতি হিসাব হচ্ছে...
            </div>
          ) : filteredMonthlyRows.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#57534E]">
              নির্বাচিত মাস ও ফিল্টারে কোনো কর্মচারীর তথ্য পাওয়া যায়নি।
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAF9F6] border-b border-[#E5E7EB] font-semibold text-[#57534E]">
                  <tr>
                    <th className="py-3 px-3">কর্মচারী</th>
                    <th className="py-3 px-3">বিভাগ</th>
                    <th className="py-3 px-2.5 text-center">ক্যালেন্ডার দিন</th>
                    <th className="py-3 px-2.5 text-center">মোট শুক্রবার</th>
                    <th className="py-3 px-2.5 text-center">কার্যদিবস</th>
                    <th className="py-3 px-2.5 text-center">উপস্থিতি</th>
                    <th className="py-3 px-2.5 text-center">অনুপস্থিতি</th>
                    <th className="py-3 px-2.5 text-center">ছুটি</th>
                    <th className="py-3 px-2.5 text-center">শুক্র ডিউটি</th>
                    <th className="py-3 px-2.5 text-center">শুক্র অনুপস্থিত</th>
                    {canViewSalaryMeta && <th className="py-3 px-2.5 text-center">শুক্র নীতি</th>}
                    <th className="py-3 px-2.5 text-center">শুক্র অতিরিক্ত দিন</th>
                    {canViewSalaryMeta && (
                      <th className="py-3 px-3 text-right">শুক্রবার অতিরিক্ত বেতন</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB] font-mono-num">
                  {filteredMonthlyRows.map((row) => (
                    <tr key={row.employeeId} className="hover:bg-[#FAF9F6] transition-colors">
                      <td className="py-3 px-3 font-sans">
                        {canViewProfile ? (
                          <button
                            onClick={() => onSelectEmployee(row.employeeId)}
                            className="font-semibold text-[#1C1917] hover:text-[#14532D] hover:underline text-left"
                          >
                            {row.fullName}
                          </button>
                        ) : (
                          <div className="font-semibold text-[#1C1917]">{row.fullName}</div>
                        )}
                        <div className="text-[11px] font-mono-num text-[#78716C]">
                          {row.employeeCode}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-sans text-[#57534E]">{row.departmentName}</td>
                      <td className="py-3 px-2.5 text-center">{row.totalCalendarDays}</td>
                      <td className="py-3 px-2.5 text-center">{row.totalFridaysInMonth}</td>
                      <td className="py-3 px-2.5 text-center">{row.totalWorkingDaysInMonth}</td>
                      <td className="py-3 px-2.5 text-center font-semibold text-[#1C1917]">
                        {row.totalPresentDays}
                      </td>
                      <td className="py-3 px-2.5 text-center text-[#B91C1C] font-semibold">
                        {row.totalAbsenceDays}
                      </td>
                      <td className="py-3 px-2.5 text-center text-[#B45309]">
                        {row.approvedLeaveDays}
                      </td>
                      <td className="py-3 px-2.5 text-center font-semibold text-[#15803D]">
                        {row.fridayWorkedDays}/{row.totalFridaysInMonth}
                      </td>
                      <td className="py-3 px-2.5 text-center text-[#78716C]">
                        {row.fridayNotWorkedDays}
                      </td>
                      {canViewSalaryMeta && (
                        <td className="py-3 px-2.5 text-center font-sans">
                          {row.fridayBonusEligible === true ? (
                            <span className="font-semibold text-[#15803D]">হ্যাঁ</span>
                          ) : row.fridayBonusEligible === false ? (
                            <span className="text-[#57534E]">না</span>
                          ) : (
                            <span className="font-semibold text-[#B45309]">যাচাই বাকি</span>
                          )}
                        </td>
                      )}
                      <td className="py-3 px-2.5 text-center font-bold text-[#14532D]">
                        {row.fridayExtraPayableDays ?? row.approvedAdditionalDutyDays}
                      </td>
                      {canViewSalaryMeta && (
                        <td className="py-3 px-3 text-right font-semibold text-[#14532D]">
                          {formatTaka(row.overtimePay)}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {viewSection === 'RECORDS' && (
      <div className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#57534E]">লোড হচ্ছে...</div>
        ) : filteredAbsences.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#57534E]">
            কোনো অনুপস্থিতির রেকর্ড পাওয়া যায়নি।
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#FAF9F6] border-b border-[#E5E7EB] text-xs font-semibold text-[#57534E]">
                <tr>
                  <th className="py-3 px-4">কর্মচারী</th>
                  <th className="py-3 px-4">বিভাগ</th>
                  <th className="py-3 px-4">তারিখ</th>
                  <th className="py-3 px-4">বার / ওভারটাইম প্রভাব</th>
                  <th className="py-3 px-4">কারণ</th>
                  <th className="py-3 px-4">যুক্ত করেছেন</th>
                  <th className="py-3 px-4">সময়</th>
                  {(canEditAbsence || canDeleteAbsence) && (
                    <th className="py-3 px-4 text-right">অ্যাকশন</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {filteredAbsences.map((ab) => {
                  const isFri = isFridayDate(ab.date);
                  return (
                    <tr key={ab.id} className="hover:bg-[#FAF9F6] transition-colors">
                      <td className="py-3 px-4">
                        {canViewProfile ? (
                          <button
                            onClick={() => onSelectEmployee(ab.employeeId)}
                            className="font-semibold text-[#1C1917] hover:text-[#14532D] hover:underline text-left"
                          >
                            {ab.employeeName}
                          </button>
                        ) : (
                          <div className="font-semibold text-[#1C1917]">{ab.employeeName}</div>
                        )}
                        <div className="text-[11px] font-mono-num text-[#78716C]">
                          {ab.employeeCode}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#57534E]">{ab.departmentName}</td>
                      <td className="py-3 px-4 font-mono-num text-xs font-semibold text-[#B91C1C]">
                        {ab.date}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        {isFri ? (
                          <span className="text-[#B45309] font-medium">
                            শুক্রবার (১টি ওভারটাইম কর্তন)
                          </span>
                        ) : (
                          <span className="text-[#57534E]">
                            সাধারণ কর্মদিবস (১ দিন উপস্থিতি কর্তন)
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#1C1917]">{ab.reason}</td>
                      <td className="py-3 px-4 text-xs text-[#57534E]">{ab.addedByName}</td>
                      <td className="py-3 px-4 text-xs font-mono-num text-[#78716C]">
                        {ab.createdAt && !Number.isNaN(new Date(ab.createdAt).getTime())
                          ? new Date(ab.createdAt).toLocaleString('bn-BD')
                          : '-'}
                      </td>
                      {(canEditAbsence || canDeleteAbsence) && (
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1">
                            {canEditAbsence && (
                              <button
                                onClick={() => {
                                  setEditingId(ab.id);
                                  setEmployeeId(String(ab.employeeId));
                                  setDate(ab.date);
                                  setEndDate(ab.date);
                                  setReason(ab.reason);
                                  setModalError('');
                                  setModalOpen(true);
                                }}
                                className="p-1.5 text-[#57534E] hover:text-[#1C1917] hover:bg-[#F5F4EF] rounded-md transition-colors"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                            )}
                            {canDeleteAbsence && (
                              <button
                                onClick={() => setDeleteTarget(ab)}
                                className="p-1.5 text-[#57534E] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-md transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/45 p-4">
          <div className="bg-white border border-[#E5E7EB] rounded-lg max-w-md w-full max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between pb-3 border-b border-[#E5E7EB]">
              <h3 className="text-base font-bold text-[#1C1917]">
                {editingId ? 'অনুপস্থিতি সম্পাদনা করুন' : 'অনুপস্থিতি রেকর্ড যুক্ত করুন'}
              </h3>
              <button onClick={() => setModalOpen(false)} className="text-[#57534E] hover:text-[#1C1917]">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4 mt-4 text-xs">
              {modalError && (
                <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-lg font-medium">
                  {modalError}
                </div>
              )}
              {!editingId && (
                <div>
                  <label className="block font-semibold text-[#1C1917] mb-1">কর্মচারী *</label>
                  <select
                    required
                    value={employeeId}
                    onChange={(e) => setEmployeeId(e.target.value)}
                    className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg bg-white"
                  >
                    <option value="">নির্বাচন করুন</option>
                    {employeesList.map((emp) => (
                      <option key={emp.id} value={String(emp.id)}>
                        {emp.fullName} ({emp.employeeCode}) - {emp.departmentName}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {editingId ? (
                <div>
                  <label className="block font-semibold text-[#1C1917] mb-1">তারিখ *</label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg font-mono-num"
                  />
                  {isFridayDate(date) && (
                    <p className="text-[11px] text-[#B45309] mt-1">
                      নির্বাচিত তারিখটি শুক্রবার। এই তারিখে অনুপস্থিত থাকলে উক্ত কর্মচারীর ১টি শুক্রবারের ওভারটাইম কমে যাবে।
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-[#1C1917] mb-1">
                        শুরুর তারিখ *
                      </label>
                      <input
                        type="date"
                        required
                        value={date}
                        onChange={(e) => {
                          const nextStart = e.target.value;
                          setDate(nextStart);
                          if (!endDate || endDate < nextStart) {
                            setEndDate(nextStart);
                          }
                        }}
                        className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#1C1917] mb-1">
                        শেষ তারিখ *
                      </label>
                      <input
                        type="date"
                        required
                        min={date}
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg font-mono-num"
                      />
                    </div>
                  </div>

                  <div className="bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg p-3 flex items-center justify-between">
                    <span className="text-[#57534E]">মোট অনুপস্থিতির দিন:</span>
                    <span className="font-mono-num font-bold text-[#1C1917] text-sm">
                      {computedAbsenceDays} দিন
                    </span>
                  </div>

                  {hasFridayInRange && (
                    <p className="text-[11px] text-[#B45309]">
                      নির্বাচিত তারিখের মধ্যে শুক্রবার রয়েছে। শুক্রবারে অনুপস্থিত থাকলে উক্ত কর্মচারীর শুক্রবারের ওভারটাইম কমে যাবে।
                    </p>
                  )}
                </div>
              )}

              <div>
                <label className="block font-semibold text-[#1C1917] mb-1">কারণ *</label>
                <input
                  type="text"
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="অনুপস্থিতির কারণ লিখুন"
                  className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E5E7EB]">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 bg-[#FAF9F6] hover:bg-[#F5F4EF] border border-[#D6D3D1] text-[#1C1917] rounded-lg disabled:opacity-50"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 bg-[#14532D] hover:bg-[#0F3F22] text-white font-semibold rounded-lg disabled:opacity-50"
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
        message="আপনি কি নিশ্চিতভাবে এই অনুপস্থিতির রেকর্ডটি মুছে ফেলতে চান?"
        loading={deleting}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={handleDelete}
      />
    </div>
  );
};
