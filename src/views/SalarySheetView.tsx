import React, { useEffect, useRef, useState } from 'react';
import {
  Printer,
  FileDown,
  Eye,
  Save,
  X,
  Calculator,
  RefreshCw,
  Lock,
  FileSpreadsheet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { BENGALI_MONTHS, getMonthLabel } from '../utils/formatters.ts';
import {
  getDhakaNowParts,
  getMonthCalendarSummary,
  getSelectableYears,
} from '../shared/dhakaCalendar.ts';
import { MonthlyCalendarSummaryCard } from '../components/MonthlyCalendarSummaryCard.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { salaryService, departmentService, employeeService } from '../services/firebaseServices.ts';

interface SalarySheetViewProps {
  onSelectEmployee: (id: number) => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

export const SalarySheetView: React.FC<SalarySheetViewProps> = ({
  onSelectEmployee,
  showToast,
}) => {
  const { apiFetch } = useAuth();
  const dhakaNow = getDhakaNowParts();
  const [month, setMonth] = useState(dhakaNow.month);
  const [year, setYear] = useState(dhakaNow.year);
  const [departmentId, setDepartmentId] = useState('ALL');
  const [viewMode, setViewMode] = useState<'snapshot' | 'live'>('snapshot');

  const [departmentsList, setDepartmentsList] = useState<any[]>([]);
  const [sheetData, setSheetData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'TERMINATED'>('ALL');
  const [settlingId, setSettlingId] = useState<number | null>(null);
  const [settleTarget, setSettleTarget] = useState<{ id: number; name: string } | null>(null);
  const [finalizeConfirmOpen, setFinalizeConfirmOpen] = useState(false);
  const fetchSeqRef = useRef(0);

  const calendarSummary = getMonthCalendarSummary(year, month);

  const loadDepartments = async () => {
    try {
      const depts = await departmentService.list(apiFetch);
      setDepartmentsList(depts);
    } catch {
      // ignore
    }
  };

  const loadSalarySheet = async (
    targetYear = year,
    targetMonth = month,
    targetDept = departmentId,
    targetMode: 'snapshot' | 'live' = viewMode
  ) => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    try {
      const res = await salaryService.getSheet(
        apiFetch,
        targetYear,
        targetMonth,
        targetDept,
        targetMode
      );
      if (seq === fetchSeqRef.current) {
        setSheetData(res);
      }
    } catch (err: any) {
      if (seq === fetchSeqRef.current) {
        showToast(err.message, 'error');
      }
    } finally {
      if (seq === fetchSeqRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    loadDepartments();
  }, []);

  useEffect(() => {
    loadSalarySheet(year, month, departmentId, viewMode);
  }, [month, year, departmentId, viewMode]);

  useEffect(() => {
    const onUpdated = () => {
      loadSalarySheet(year, month, departmentId, viewMode);
    };
    window.addEventListener('hr-employee-updated', onUpdated);
    return () => window.removeEventListener('hr-employee-updated', onUpdated);
  }, [year, month, departmentId, viewMode]);

  const isSyncedWithSelection =
    Boolean(sheetData) &&
    Number(sheetData.year) === year &&
    Number(sheetData.month) === month &&
    String(sheetData.departmentId ?? 'ALL') === String(departmentId);

  const rawRows: any[] = isSyncedWithSelection ? sheetData?.rows || [] : [];
  const rows = rawRows.filter((r: any) => {
    if (statusFilter === 'ACTIVE') return !r.isTerminated;
    if (statusFilter === 'TERMINATED') return r.isTerminated;
    return true;
  });

  const unverifiedPolicyRows = rawRows.filter(
    (r) => r.needsFridayPolicyVerification && !r.isFinalizedSnapshot
  );
  const pendingAttendanceRows = rawRows.filter(
    (r) => r.hasPendingAttendance && !r.isFinalizedSnapshot
  );

  const executeSaveSheet = async () => {
    if (!isSyncedWithSelection || loading) {
      showToast('অনুগ্রহ করে নির্বাচিত মাসের বেতন হিসাব লোড হওয়া পর্যন্ত অপেক্ষা করুন।', 'error');
      return;
    }
    setFinalizeConfirmOpen(false);
    setSaving(true);
    try {
      const res = await salaryService.saveSheet(
        apiFetch,
        year,
        month,
        departmentId,
        sheetData
      );
      showToast(res.message);
      setViewMode('snapshot');
      await loadSalarySheet(year, month, departmentId, 'snapshot');
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSheet = async () => {
    if (!isSyncedWithSelection || loading) {
      showToast('অনুগ্রহ করে নির্বাচিত মাসের বেতন হিসাব লোড হওয়া পর্যন্ত অপেক্ষা করুন।', 'error');
      return;
    }
    if (unverifiedPolicyRows.length > 0 || pendingAttendanceRows.length > 0) {
      setFinalizeConfirmOpen(true);
      return;
    }
    await executeSaveSheet();
  };

  const handleConfirmSettleFinalSalary = async () => {
    if (!settleTarget) return;
    setSettlingId(settleTarget.id);
    try {
      await employeeService.settleFinalSalary(apiFetch, settleTarget.id);
      showToast(
        `${settleTarget.name}-এর চূড়ান্ত বেতন সফলভাবে পরিশোধিত হিসেবে চিহ্নিত করা হয়েছে।`,
        'success'
      );
      setSettleTarget(null);
      await loadSalarySheet(year, month, departmentId, viewMode);
    } catch (err: any) {
      showToast(err.message || 'পরিশোধ চিহ্নিত করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setSettlingId(null);
    }
  };

  const handlePrint = () => {
    const existing = document.getElementById('salary-print-style');
    if (existing) existing.remove();
    const styleEl = document.createElement('style');
    styleEl.id = 'salary-print-style';
    styleEl.innerHTML = `@page { size: A4 landscape; margin: 8mm 10mm; }`;
    document.head.appendChild(styleEl);

    const onAfterPrint = () => {
      styleEl.remove();
      window.removeEventListener('afterprint', onAfterPrint);
    };
    window.addEventListener('afterprint', onAfterPrint);

    window.print();
  };

  const handleExportExcel = () => {
    if (!isSyncedWithSelection || rows.length === 0) {
      showToast('এক্সপোর্ট করার জন্য কোনো বেতন তথ্য পাওয়া যায়নি।', 'error');
      return;
    }
    const escapeCsv = (val: string | number) => {
      const s = String(val ?? '');
      if (s.includes(',') || s.includes('"') || s.includes('\n')) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };
    const headers = [
      'ক্রমিক',
      'কর্মচারীর নাম',
      'মূল বেতন (৳)',
      'দৈনিক বেতন (৳)',
      'মাসের কার্যদিবস',
      'মোট শুক্রবার',
      'মাসিক বোনাস (৳)',
      'মোট Salary (৳)',
      'অগ্রিম (৳)',
      'নাস্তা (৳)',
      'সর্বশেষ প্রদেয় বেতন (৳)',
      'গ্রহণকারীর স্বাক্ষর',
    ];
    const dataLines = rows.map((r: any, idx: number) => {
      const monthTotalDays =
        Number(r.totalCalendarDays) || calendarSummary.totalCalendarDays;
      const monthFridays =
        Number(r.totalFridaysInMonth) || calendarSummary.totalFridays;
      const displayEmpCode = r.officialEmployeeNumber || r.employeeCode || '';
      const nameWithMeta = `${r.fullName || ''} (${displayEmpCode} · ${r.departmentName || 'অনির্ধারিত'})`;
      return [
        idx + 1,
        nameWithMeta,
        Number(r.basicSalary) || 0,
        Number(r.dailySalary) || 0,
        monthTotalDays,
        monthFridays,
        Number(r.monthlyBonus) || 0,
        Number(r.grossSalary) || 0,
        Number(r.totalAdvance) || 0,
        Number(r.totalSnack) || 0,
        Number(r.payableSalary) || 0,
        '',
      ]
        .map(escapeCsv)
        .join(',');
    });
    const totalLine = [
      '',
      `সর্বমোট (${rows.length} জন)`,
      currentTotals.basicSalary,
      '',
      calendarSummary.totalCalendarDays,
      calendarSummary.totalFridays,
      currentTotals.monthlyBonus,
      currentTotals.grossSalary,
      currentTotals.totalAdvance,
      currentTotals.totalSnack,
      currentTotals.payableSalary,
      '',
    ]
      .map(escapeCsv)
      .join(',');

    const csvContent = '\uFEFF' + [headers.map(escapeCsv).join(','), ...dataLines, totalLine].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      `salary_sheet_${year}_${String(month).padStart(2, '0')}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('সেলারি শিট Excel (CSV) ফাইল সফলভাবে ডাউনলোড হয়েছে।');
  };

  const activeCount = rawRows.filter((r) => !r.isTerminated).length;
  const terminatedCount = rawRows.filter((r) => r.isTerminated).length;
  const pendingFinalSalaryCount = rawRows.filter(
    (r) => r.isTerminated && r.isFinalSalaryPending
  ).length;

  const currentTotals = {
    basicSalary: rows.reduce((s, r) => s + (Number(r.basicSalary) || 0), 0),
    monthlyBonus: rows.reduce((s, r) => s + (Number(r.monthlyBonus) || 0), 0),
    grossSalary: rows.reduce((s, r) => s + (Number(r.grossSalary) || 0), 0),
    totalAdvance: rows.reduce((s, r) => s + (Number(r.totalAdvance) || 0), 0),
    totalSnack: rows.reduce((s, r) => s + (Number(r.totalSnack) || 0), 0),
    payableSalary: rows.reduce((s, r) => s + (Number(r.payableSalary) || 0), 0),
  };

  const standardTotalPayableDays =
    calendarSummary.totalWorkingDays + calendarSummary.totalFridays;

  const renderMonthlySalarySummarySection = (compact = false) => (
    <div
      className={`border border-[#D6D3D1] rounded-lg bg-[#FAF9F6] ${
        compact ? 'p-3 mb-4' : 'p-4 mb-5 print:p-3 print:mb-3'
      }`}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-3">
        <div className="bg-white border border-[#E5E7EB] rounded-md px-3.5 py-2.5 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#57534E]">
            মাসের কার্যদিবস:
          </span>
          <span className="text-sm font-bold font-mono-num text-[#1C1917]">
            {calendarSummary.totalWorkingDays} দিন
          </span>
        </div>

        <div className="bg-white border border-[#E5E7EB] rounded-md px-3.5 py-2.5 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#57534E]">
            মোট শুক্রবার:
          </span>
          <span className="text-sm font-bold font-mono-num text-[#14532D]">
            {calendarSummary.totalFridays}টি
          </span>
        </div>
      </div>

      <div className="mt-2.5 pt-2.5 border-t border-[#E5E7EB] flex flex-col sm:flex-row print:flex-row sm:items-center justify-between gap-1.5 text-xs">
        <div className="font-bold text-[#1C1917]">
          মোট বেতনের দিন = মাসের কার্যদিবস + মোট শুক্রবার
        </div>
        <div className="font-mono-num font-bold text-[#14532D]">
          {calendarSummary.totalWorkingDays} + {calendarSummary.totalFridays} ={' '}
          {standardTotalPayableDays} দিন
        </div>
      </div>
    </div>
  );

  const renderSignatureSection = () => (
    <div className="print-signature-section grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-6 sm:gap-8 mt-10 pt-4 text-xs text-[#1C1917]">
      {[
        'প্রস্তুতকারীর স্বাক্ষর',
        'যাচাইকারীর স্বাক্ষর',
        'অনুমোদনকারীর স্বাক্ষর',
      ].map((label) => (
        <div key={label} className="flex flex-col">
          <div className="h-16" aria-hidden="true" />
          <div className="border-t border-[#1C1917] pt-1.5 text-center font-bold text-[#1C1917] whitespace-nowrap">
            {label}
          </div>
          <div className="mt-2.5 space-y-2 text-[11px] text-[#1C1917]">
            <div className="flex items-end gap-1.5">
              <span className="shrink-0 font-medium">নাম:</span>
              <span className="flex-1 border-b border-[#57534E] h-4" />
            </div>
            <div className="flex items-end gap-1.5">
              <span className="shrink-0 font-medium">পদবি:</span>
              <span className="flex-1 border-b border-[#57534E] h-4" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );

  const renderSalaryTable = (isPrintMode = false) => (
    <div className="overflow-x-auto border border-[#E5E7EB] rounded-lg">
      <table
        className={`w-full text-left border-collapse print-table ${
          isPrintMode ? 'text-[10px]' : 'text-xs'
        }`}
      >
        <thead className="bg-[#F5F4EF] border-b border-[#D6D3D1] text-[#1C1917] font-semibold">
          <tr>
            <th className="py-2.5 px-2 border-r border-[#E5E7EB] text-center w-10">ক্রমিক</th>
            <th className="py-2.5 px-3 border-r border-[#E5E7EB] min-w-[190px]">কর্মচারীর নাম</th>
            <th className="py-2.5 px-2.5 border-r border-[#E5E7EB] text-right whitespace-nowrap">মূল বেতন</th>
            <th className="py-2.5 px-2.5 border-r border-[#E5E7EB] text-right whitespace-nowrap">দৈনিক বেতন</th>
            <th className="py-2.5 px-2.5 border-r border-[#E5E7EB] text-center whitespace-nowrap">মাসের কার্যদিবস</th>
            <th className="py-2.5 px-2.5 border-r border-[#E5E7EB] text-center whitespace-nowrap">মোট শুক্রবার</th>
            <th className="py-2.5 px-2.5 border-r border-[#E5E7EB] text-right whitespace-nowrap">
              মাসিক বোনাস
            </th>
            <th className="py-2.5 px-2.5 border-r border-[#E5E7EB] text-right whitespace-nowrap">
              মোট Salary
            </th>
            <th className="py-2.5 px-2.5 border-r border-[#E5E7EB] text-right whitespace-nowrap">অগ্রিম</th>
            <th className="py-2.5 px-2.5 border-r border-[#E5E7EB] text-right whitespace-nowrap">নাস্তা</th>
            <th className="py-2.5 px-2.5 border-r border-[#E5E7EB] text-right whitespace-nowrap">
              সর্বশেষ প্রদেয় বেতন
            </th>
            <th className="py-2.5 px-3 text-center w-28 whitespace-nowrap">
              {isPrintMode ? (
                'গ্রহণকারীর স্বাক্ষর'
              ) : (
                <>
                  <span className="no-print">স্বাক্ষর / প্রোফাইল</span>
                  <span className="print-only">গ্রহণকারীর স্বাক্ষর</span>
                </>
              )}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#E5E7EB] bg-white">
          {rows.map((r: any, idx: number) => {
            const monthTotalDays =
              Number(r.totalCalendarDays) || calendarSummary.totalCalendarDays;
            const monthFridays =
              Number(r.totalFridaysInMonth) || calendarSummary.totalFridays;
            const displayEmpCode = r.officialEmployeeNumber || r.employeeCode;

            return (
              <tr
                key={r.employeeId}
                className={`hover:bg-[#FAF9F6] transition-colors ${
                  r.isTerminated ? 'bg-[#FFFBEB]/50' : ''
                }`}
              >
                <td className="py-2.5 px-2 border-r border-[#E5E7EB] text-center font-mono-num text-[#57534E]">
                  {idx + 1}
                </td>
                <td className="py-2.5 px-3 border-r border-[#E5E7EB] align-top">
                  {isPrintMode ? (
                    <div className="text-[11px] font-bold text-[#1C1917] leading-snug">
                      {r.fullName}
                    </div>
                  ) : (
                    <button
                      onClick={() => onSelectEmployee(r.employeeId)}
                      className="text-[13px] font-bold text-[#1C1917] hover:text-[#14532D] hover:underline text-left leading-snug block"
                    >
                      {r.fullName}
                    </button>
                  )}
                  <div
                    className={`${
                      isPrintMode ? 'text-[9px]' : 'text-[11px]'
                    } font-mono-num text-[#78716C] leading-tight mt-0.5`}
                  >
                    ID: {displayEmpCode}
                  </div>
                  <div
                    className={`${
                      isPrintMode ? 'text-[9px]' : 'text-[11px]'
                    } text-[#57534E] leading-tight mt-0.5`}
                  >
                    বিভাগ: {r.departmentName || 'অনির্ধারিত'}
                  </div>
                  {r.isTerminated && (
                    <div className="text-[10px] text-[#B45309] font-medium leading-tight mt-0.5">
                      অব্যাহতি: {r.lastWorkingDay || r.terminationDate}
                    </div>
                  )}
                </td>
                <td className="py-2.5 px-2.5 border-r border-[#E5E7EB] text-right font-mono-num text-[#1C1917]">
                  {(Number(r.basicSalary) || 0).toLocaleString('en-IN')}
                </td>
                <td className="py-2.5 px-2.5 border-r border-[#E5E7EB] text-right font-mono-num text-[#57534E]">
                  {(Number(r.dailySalary) || 0).toLocaleString('en-IN')}
                </td>
                <td className="py-2.5 px-2.5 border-r border-[#E5E7EB] text-center font-mono-num font-semibold text-[#1C1917]">
                  {monthTotalDays} দিন
                </td>
                <td className="py-2.5 px-2.5 border-r border-[#E5E7EB] text-center font-mono-num font-medium text-[#1C1917]">
                  {monthFridays} টি
                </td>
                <td className="py-2.5 px-2.5 border-r border-[#E5E7EB] text-right font-mono-num font-medium text-[#14532D]">
                  {(Number(r.monthlyBonus) || 0).toLocaleString('en-IN')} ৳
                </td>
                <td className="py-2.5 px-2.5 border-r border-[#E5E7EB] text-right font-mono-num font-semibold text-[#1C1917]">
                  {(Number(r.grossSalary) || 0).toLocaleString('en-IN')} ৳
                </td>
                <td className="py-2.5 px-2.5 border-r border-[#E5E7EB] text-right font-mono-num text-[#B91C1C]">
                  {(Number(r.totalAdvance) || 0).toLocaleString('en-IN')}
                </td>
                <td className="py-2.5 px-2.5 border-r border-[#E5E7EB] text-right font-mono-num text-[#B91C1C]">
                  {(Number(r.totalSnack) || 0).toLocaleString('en-IN')}
                </td>
                <td className="py-2.5 px-2.5 border-r border-[#E5E7EB] text-right font-mono-num font-bold text-[#14532D] text-sm">
                  {(Number(r.payableSalary) || 0).toLocaleString('en-IN')} ৳
                </td>
                <td className="py-2 px-3 text-center">
                  {isPrintMode ? (
                    <div className="h-7" />
                  ) : (
                    <>
                      <div className="no-print">
                        {r.isTerminated && r.isFinalSalaryPending ? (
                          <button
                            onClick={() => setSettleTarget({ id: r.employeeId, name: r.fullName })}
                            disabled={settlingId === r.employeeId}
                            className="px-2 py-1 text-[11px] font-medium bg-[#14532D] hover:bg-[#0F3F22] text-white rounded transition-colors whitespace-nowrap disabled:opacity-50"
                          >
                            {settlingId === r.employeeId ? 'প্রক্রিয়াকরণ...' : 'নিষ্পত্তি চিহ্নিত'}
                          </button>
                        ) : (
                          <button
                            onClick={() => onSelectEmployee(r.employeeId)}
                            className="text-[11px] font-medium text-[#14532D] hover:underline whitespace-nowrap"
                          >
                            বিস্তারিত
                          </button>
                        )}
                      </div>
                      <div className="print-only h-7" />
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
        {rows.length > 0 && (
          <tfoot className="bg-[#F5F4EF] border-t-2 border-[#D6D3D1] font-bold text-[#1C1917]">
            <tr>
              <td colSpan={2} className="py-3 px-3 border-r border-[#E5E7EB] text-right">
                সর্বমোট সারসংক্ষেপ ({rows.length} জন):
              </td>
              <td className="py-3 px-2.5 border-r border-[#E5E7EB] text-right font-mono-num">
                {currentTotals.basicSalary.toLocaleString('en-IN')}
              </td>
              <td className="py-3 px-2.5 border-r border-[#E5E7EB] text-right font-mono-num">—</td>
              <td className="py-3 px-2.5 border-r border-[#E5E7EB] text-center font-mono-num">
                {calendarSummary.totalCalendarDays} দিন
              </td>
              <td className="py-3 px-2.5 border-r border-[#E5E7EB] text-center font-mono-num">
                {calendarSummary.totalFridays} টি
              </td>
              <td className="py-3 px-2.5 border-r border-[#E5E7EB] text-right font-mono-num text-[#14532D]">
                {currentTotals.monthlyBonus.toLocaleString('en-IN')} ৳
              </td>
              <td className="py-3 px-2.5 border-r border-[#E5E7EB] text-right font-mono-num">
                {currentTotals.grossSalary.toLocaleString('en-IN')} ৳
              </td>
              <td className="py-3 px-2.5 border-r border-[#E5E7EB] text-right font-mono-num text-[#B91C1C]">
                {currentTotals.totalAdvance.toLocaleString('en-IN')}
              </td>
              <td className="py-3 px-2.5 border-r border-[#E5E7EB] text-right font-mono-num text-[#B91C1C]">
                {currentTotals.totalSnack.toLocaleString('en-IN')}
              </td>
              <td className="py-3 px-2.5 border-r border-[#E5E7EB] text-right font-mono-num text-[#14532D] text-sm">
                {currentTotals.payableSalary.toLocaleString('en-IN')} ৳
              </td>
              <td className="py-3 px-3 text-center text-[11px] font-medium text-[#57534E]">
                {isPrintMode ? (
                  'অনুমোদিত'
                ) : (
                  <>
                    <span className="no-print">—</span>
                    <span className="print-only">অনুমোদিত</span>
                  </>
                )}
              </td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Control Header (Hidden in Print) */}
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-5 space-y-4 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-lg font-bold text-[#1C1917]">
                মাসিক সেলারি শিট ও ওভারটাইম ক্যালকুলেশন
              </h2>
              {isSyncedWithSelection && sheetData?.hasFinalizedSnapshot && viewMode === 'snapshot' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-[#14532D] bg-[#F0FDF4] border border-[#BBF7D0] rounded">
                  <Lock className="w-3 h-3" />
                  <span>সংরক্ষিত স্ন্যাপশট (ফাইনালাইজড)</span>
                </span>
              )}
              {isSyncedWithSelection && viewMode === 'live' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded">
                  <RefreshCw className="w-3 h-3" />
                  <span>লাইভ প্রিভিউ (অসংরক্ষিত পরিবর্তনসহ)</span>
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isSyncedWithSelection && sheetData?.hasFinalizedSnapshot && viewMode === 'snapshot' ? (
              <button
                onClick={() => setViewMode('live')}
                className="px-3 py-2 text-xs font-medium text-[#1C1917] bg-[#FAF9F6] hover:bg-[#F5F4EF] border border-[#E5E7EB] rounded-lg flex items-center gap-1.5 whitespace-nowrap"
                title="বর্তমান কর্মচারী প্রোফাইল ও হাজিরার ভিত্তিতে পুনরায় হিসাব করুন"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>পুনরায় হিসাব (Live)</span>
              </button>
            ) : viewMode === 'live' ? (
              <button
                onClick={() => setViewMode('snapshot')}
                className="px-3 py-2 text-xs font-medium text-[#14532D] bg-[#F0FDF4] hover:bg-[#DCFCE7] border border-[#BBF7D0] rounded-lg flex items-center gap-1.5 whitespace-nowrap"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>সংরক্ষিত স্ন্যাপশটে ফিরুন</span>
              </button>
            ) : null}

            <button
              onClick={handleSaveSheet}
              disabled={saving || loading || !isSyncedWithSelection}
              className="px-3.5 py-2 text-xs font-semibold text-[#1C1917] bg-[#FAF9F6] hover:bg-[#F5F4EF] border border-[#D6D3D1] rounded-lg flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              <Save className="w-4 h-4 text-[#14532D]" />
              <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সেলারি শিট সংরক্ষণ'}</span>
            </button>

            <button
              onClick={() => setPreviewOpen(true)}
              disabled={loading || !isSyncedWithSelection}
              className="px-3.5 py-2 text-xs font-semibold text-[#1C1917] bg-[#FAF9F6] hover:bg-[#F5F4EF] border border-[#D6D3D1] rounded-lg flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              <Eye className="w-4 h-4" />
              <span>Print Preview</span>
            </button>

            <button
              onClick={handlePrint}
              className="px-3.5 py-2 text-xs font-semibold text-[#1C1917] bg-white hover:bg-[#FAF9F6] border border-[#D6D3D1] rounded-lg flex items-center gap-1.5 whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              <span>Print</span>
            </button>

            <button
              onClick={handleExportExcel}
              disabled={loading || !isSyncedWithSelection || rows.length === 0}
              className="px-3.5 py-2 text-xs font-semibold text-[#1C1917] bg-white hover:bg-[#FAF9F6] border border-[#D6D3D1] rounded-lg flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              <FileSpreadsheet className="w-4 h-4 text-[#14532D]" />
              <span>Export Excel</span>
            </button>

            <button
              onClick={handlePrint}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg flex items-center gap-1.5 whitespace-nowrap"
            >
              <FileDown className="w-4 h-4" />
              <span>Export PDF</span>
            </button>
          </div>
        </div>

        {/* Summary Metric Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-1">
          <div className="p-3 bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg">
            <span className="text-[11px] text-[#57534E] font-medium">নির্বাচিত মাসের কার্যদিবস</span>
            <div className="text-lg font-bold font-mono-num text-[#1C1917] mt-0.5">
              {calendarSummary.totalWorkingDays} দিন
            </div>
            <div className="text-[10px] text-[#57534E] font-mono-num">
              মোট দিন {calendarSummary.totalCalendarDays} · শুক্রবার {calendarSummary.totalFridays} টি (সাধারণ কর্মদিবস)
            </div>
          </div>
          <div className="p-3 bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg">
            <span className="text-[11px] text-[#57534E] font-medium">সক্রিয় কর্মচারী</span>
            <div className="text-lg font-bold font-mono-num text-[#1C1917] mt-0.5">
              {loading ? '...' : `${activeCount} জন`}
            </div>
          </div>
          <div className="p-3 bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg">
            <span className="text-[11px] text-[#57534E] font-medium">মোট মাসিক বোনাস</span>
            <div className="text-lg font-bold font-mono-num text-[#14532D] mt-0.5">
              {loading ? '...' : `${currentTotals.monthlyBonus.toLocaleString('en-IN')} ৳`}
            </div>
          </div>
          <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg">
            <span className="text-[11px] text-[#B45309] font-medium">অব্যাহতি / চূড়ান্ত বকেয়া</span>
            <div className="text-lg font-bold font-mono-num text-[#1C1917] mt-0.5">
              {loading ? '...' : `${terminatedCount} জন`}
              {pendingFinalSalaryCount > 0 && (
                <span className="text-xs font-medium text-[#B91C1C] ml-1.5">
                  ({pendingFinalSalaryCount} বকেয়া)
                </span>
              )}
            </div>
          </div>
          <div className="p-3 bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg">
            <span className="text-[11px] text-[#14532D] font-medium">সর্বমোট প্রদেয় বেতন</span>
            <div className="text-lg font-bold font-mono-num text-[#14532D] mt-0.5">
              {loading ? '...' : `${currentTotals.payableSalary.toLocaleString('en-IN')} ৳`}
            </div>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-1">
          <div>
            <label className="block text-[11px] font-semibold text-[#57534E] mb-1">
              বেতনের মাস (Month)
            </label>
            <select
              value={month}
              onChange={(e) => {
                setViewMode('snapshot');
                setMonth(Number(e.target.value));
              }}
              className="w-full px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white text-[#1C1917]"
            >
              {BENGALI_MONTHS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[#57534E] mb-1">
              বছর (Year)
            </label>
            <select
              value={year}
              onChange={(e) => {
                setViewMode('snapshot');
                setYear(Number(e.target.value));
              }}
              className="w-full px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white text-[#1C1917] font-mono-num"
            >
              {[...getSelectableYears(year)].map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[#57534E] mb-1">
              বিভাগ (Department)
            </label>
            <select
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white text-[#1C1917]"
            >
              <option value="ALL">সকল বিভাগ (All Departments)</option>
              {departmentsList.map((d) => (
                <option key={d.id} value={String(d.id)}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[#57534E] mb-1">
              কর্মচারীর স্ট্যাটাস ফিল্টার
            </label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="w-full px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white text-[#1C1917] font-medium"
            >
              <option value="ALL">সকল কর্মচারী ({rawRows.length})</option>
              <option value="ACTIVE">শুধুমাত্র সক্রিয় ({activeCount})</option>
              <option value="TERMINATED">শুধুমাত্র অব্যাহতিপ্রাপ্ত ({terminatedCount})</option>
            </select>
          </div>
        </div>
      </div>

      {/* Dynamic Monthly Calendar & Friday Summary Bar (No Print) */}
      <MonthlyCalendarSummaryCard
        year={year}
        month={month}
        rows={rows}
        showOvertimePay
        className="no-print"
      />

      {/* Pre-Finalization Validation Warning Banner (No Print) */}
      {isSyncedWithSelection &&
        (unverifiedPolicyRows.length > 0 || pendingAttendanceRows.length > 0) && (
          <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-lg p-4 text-xs text-[#92400E] space-y-1 no-print">
            <div className="font-bold text-[#B45309]">
              বেতন চূড়ান্ত (Finalize) করার পূর্বে যাচাই প্রয়োজন:
            </div>
            {unverifiedPolicyRows.length > 0 && (
              <div>
                · <span className="font-mono-num font-bold">{unverifiedPolicyRows.length}</span> জন
                কর্মচারীর &quot;শুক্রবারের অতিরিক্ত বেতন প্রযোজ্য (হ্যাঁ / না)&quot; নীতি এখনো নির্ধারিত হয়নি (বর্তমানে ০ দিন অতিরিক্ত হিসেবে গণ্য)। কর্মচারীর নামের উপর ক্লিক করে নীতি নির্ধারণ করুন।
              </div>
            )}
            {pendingAttendanceRows.length > 0 && (
              <div>
                · <span className="font-mono-num font-bold">{pendingAttendanceRows.length}</span> জন
                কর্মচারীর পেন্ডিং ছুটির আবেদন বা অনির্ধারিত উপস্থিতি রয়েছে। চূড়ান্ত করার পূর্বে ছুটি ও উপস্থিতি অনুমোদন যাচাই করুন।
              </div>
            )}
          </div>
        )}

      {/* Formula Reference Banner (No Print) */}
      <div className="bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#14532D] no-print">
        <div className="flex items-center gap-2 font-semibold">
          <Calculator className="w-4 h-4 text-[#14532D]" />
          <span>বেতন, শুক্রবার নীতি ও বোনাস হিসাব:</span>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[#1C1917] font-mono-num">
          <span>মাসের দিন ও কার্যদিবস: {calendarSummary.totalCalendarDays} দিন ({calendarSummary.totalFridays} শুক্রবার)</span>
          <span>·</span>
          <span>বেতনের দিন = মাসের দিন ({calendarSummary.totalCalendarDays}) + প্রযোজ্য শুক্রবার ডিউটি</span>
          <span>·</span>
          <span>মোট Salary = (দৈনিক × বেতনের দিন) + মাসিক বোনাস</span>
          <span>·</span>
          <span>সর্বশেষ প্রদেয় = মোট Salary - (অগ্রিম + নাস্তা)</span>
        </div>
      </div>

      {/* Printable Legal Landscape Salary Sheet Container */}
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-5 sm:p-6 print-container">
        {/* Official Company Print Header */}
        <div className="text-center border-b-2 border-[#1C1917] pb-4 mb-5">
          <h1 className="text-2xl font-bold text-[#1C1917]">
            {sheetData?.companyName || 'হোম রেসিপি ফুডস্'}
          </h1>
          <p className="text-sm text-[#57534E] mt-0.5">
            {sheetData?.companyAddress || 'চট্টগ্রাম, বাংলাদেশ'}
          </p>
          <div className="mt-2 inline-block px-4 py-1 border border-[#1C1917] rounded text-xs font-bold text-[#1C1917]">
            মাসিক বেতন শিট (Salary Sheet) — {getMonthLabel(month)} {year} (মোট দিন ও কার্যদিবস:{' '}
            {calendarSummary.totalWorkingDays} · শুক্রবার: {calendarSummary.totalFridays} টি) · বিভাগ:{' '}
            {isSyncedWithSelection ? sheetData?.departmentName || 'সকল বিভাগ' : 'সকল বিভাগ'}
          </div>
        </div>

        {renderMonthlySalarySummarySection(false)}

        {loading || !isSyncedWithSelection ? (
          <div className="py-12 text-center text-sm text-[#57534E]">
            {getMonthLabel(month)} {year}-এর সেলারি শিট প্রস্তুত করা হচ্ছে...
          </div>
        ) : rows.length === 0 ? (
          <div className="py-12 text-center text-sm text-[#57534E]">
            নির্বাচিত বিভাগে কোনো সক্রিয় কর্মচারী পাওয়া যায়নি।
          </div>
        ) : (
          renderSalaryTable(false)
        )}

        {/* Official Signature Footer (Only on the last page when printed) */}
        {renderSignatureSection()}
      </div>

      {/* Print Preview Modal */}
      {previewOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/50 p-4 no-print overflow-y-auto">
          <div className="bg-white border border-[#D6D3D1] rounded-xl max-w-7xl w-full max-h-[92vh] flex flex-col shadow-md overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 bg-[#14532D] text-white">
              <div>
                <h3 className="text-sm font-bold">
                  প্রিন্ট প্রিভিউ (A4 Size — Landscape Format)
                </h3>
                <p className="text-xs text-emerald-100/80">
                  প্রিন্ট বা PDF এক্সপোর্টে শুধুমাত্র নিচের শিটটি প্রদর্শিত হবে
                </p>
              </div>
              <div className="flex items-center gap-3">
                <button
                  onClick={handlePrint}
                  className="px-4 py-1.5 bg-white text-[#14532D] hover:bg-[#F5F4EF] text-xs font-semibold rounded-lg flex items-center gap-1.5"
                >
                  <Printer className="w-4 h-4" />
                  <span>এখনই প্রিন্ট / PDF সংরক্ষণ করুন</span>
                </button>
                <button
                  onClick={() => setPreviewOpen(false)}
                  className="p-1.5 text-emerald-100 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 overflow-y-auto bg-[#FAF9F6] flex-1">
              <div className="bg-white p-6 border border-[#D6D3D1] mx-auto">
                <div className="text-center border-b-2 border-[#1C1917] pb-4 mb-5">
                  <h1 className="text-2xl font-bold text-[#1C1917]">
                    {sheetData?.companyName || 'হোম রেসিপি ফুডস্'}
                  </h1>
                  <p className="text-sm text-[#57534E]">
                    {sheetData?.companyAddress || 'চট্টগ্রাম, বাংলাদেশ'}
                  </p>
                  <p className="text-xs font-bold text-[#1C1917] mt-1">
                    মাসিক সেলারি শিট — {getMonthLabel(month)} {year} (মোট দিন ও কার্যদিবস:{' '}
                    {calendarSummary.totalWorkingDays} · শুক্রবার: {calendarSummary.totalFridays} টি) · বিভাগ:{' '}
                    {sheetData?.departmentName || 'সকল বিভাগ'}
                  </p>
                </div>

                {renderMonthlySalarySummarySection(true)}

                {renderSalaryTable(true)}

                {renderSignatureSection()}
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(settleTarget)}
        title="চূড়ান্ত বেতন নিষ্পত্তি নিশ্চিতকরণ"
        message={
          settleTarget
            ? `আপনি কি নিশ্চিতভাবে ${settleTarget.name}-এর চূড়ান্ত বেতন পরিশোধ সম্পন্ন চিহ্নিত করতে চান?`
            : ''
        }
        confirmLabel="হ্যাঁ, পরিশোধিত চিহ্নিত করুন"
        onCancel={() => setSettleTarget(null)}
        onConfirm={handleConfirmSettleFinalSalary}
        loading={Boolean(settlingId)}
      />

      <ConfirmDialog
        open={finalizeConfirmOpen}
        title="বেতন শিট চূড়ান্ত করার সতর্কতা"
        message={`এই মাসে ${
          unverifiedPolicyRows.length > 0
            ? `${unverifiedPolicyRows.length} জন কর্মচারীর শুক্রবারের অতিরিক্ত বেতন নীতি (হ্যাঁ/না) যাচাই বাকি`
            : ''
        }${
          unverifiedPolicyRows.length > 0 && pendingAttendanceRows.length > 0 ? ' এবং ' : ''
        }${
          pendingAttendanceRows.length > 0
            ? `${pendingAttendanceRows.length} জন কর্মচারীর পেন্ডিং ছুটি বা অনির্ধারিত উপস্থিতি`
            : ''
        } রয়েছে। তবুও কি আপনি বর্তমান হিসাব সংরক্ষণ ও চূড়ান্ত করতে চান?`}
        confirmLabel="হ্যাঁ, সংরক্ষণ ও চূড়ান্ত করুন"
        cancelLabel="বাতিল করে আগে যাচাই করি"
        onCancel={() => setFinalizeConfirmOpen(false)}
        onConfirm={executeSaveSheet}
        loading={saving}
      />
    </div>
  );
};
