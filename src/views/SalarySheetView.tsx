import React, { useEffect, useRef, useState } from 'react';
import {
  Printer,
  FileDown,
  Eye,
  Save,
  X,
  Lock,
  FileSpreadsheet,
  Receipt,
  User,
  AlertCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { hasPermission, hasAnyPermission } from '../shared/permissions.ts';
import { BENGALI_MONTHS, getMonthLabel } from '../utils/formatters.ts';
import {
  getDhakaNowParts,
  getMonthCalendarSummary,
  getSelectableYears,
} from '../shared/dhakaCalendar.ts';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { salaryService, departmentService, employeeService } from '../services/firebaseServices.ts';
import { usePayrollLiveSync } from '../hooks/usePayrollLiveSync.ts';
import {
  SALARY_COLUMN_WIDTHS,
  ensureBengaliPrintFontsLoaded,
  exportSalarySheetToLegalLandscapePdf,
} from '../utils/salarySheetPdfExport.ts';
import { SalarySlipPrintView } from './SalarySlipPrintView.tsx';

interface SalarySheetViewProps {
  onSelectEmployee: (id: number) => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

export const SalarySheetView: React.FC<SalarySheetViewProps> = ({
  onSelectEmployee,
  showToast,
}) => {
  const { apiFetch, user } = useAuth();
  const { language } = useLanguage();
  const canFinalize = hasPermission(user, 'salary_finalize', 'finalize');
  const canPrint = hasPermission(user, 'salary_sheet', 'print');
  const canExportPdf = hasPermission(user, 'salary_sheet', 'pdf_export');
  const canExportExcel = hasPermission(user, 'salary_sheet', 'excel_export');
  const canSettle = hasAnyPermission(user, [
    ['salary_finalize', 'finalize'],
    ['salary_management', 'edit'],
  ]);
  const canViewProfile = hasPermission(user, 'employee_profile', 'view');
  const canViewSlips = hasPermission(user, 'salary_slip', 'view');
  const [salarySubTab, setSalarySubTab] = useState<'sheet' | 'slips'>('sheet');

  const dhakaNow = getDhakaNowParts();
  const [month, setMonth] = useState(dhakaNow.month);
  const [year, setYear] = useState(dhakaNow.year);
  const [departmentId, setDepartmentId] = useState('ALL');

  const [departmentsList, setDepartmentsList] = useState<any[]>([]);
  const [sheetData, setSheetData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [preparingPrint, setPreparingPrint] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'TERMINATED'>('ALL');
  const [settlingId, setSettlingId] = useState<number | null>(null);
  const [settleTarget, setSettleTarget] = useState<{ id: number; name: string } | null>(null);
  const [finalizeConfirmOpen, setFinalizeConfirmOpen] = useState(false);
  const [failedPhotoIds, setFailedPhotoIds] = useState<Set<number>>(new Set());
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
    targetDept = departmentId
  ) => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    try {
      const res = await salaryService.getSheet(
        apiFetch,
        targetYear,
        targetMonth,
        targetDept,
        'live'
      );
      if (seq === fetchSeqRef.current) {
        setSheetData(res);
        setFailedPhotoIds(new Set());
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
    loadSalarySheet(year, month, departmentId);
  }, [month, year, departmentId]);

  useEffect(() => {
    const onUpdated = () => {
      loadSalarySheet(year, month, departmentId);
    };
    window.addEventListener('hr-employee-updated', onUpdated);
    return () => window.removeEventListener('hr-employee-updated', onUpdated);
  }, [year, month, departmentId]);

  usePayrollLiveSync({
    enabled: salarySubTab === 'sheet',
    userRole: user?.role,
    assignedDepartmentIds: user?.assignedDepartmentIds,
    onDataChanged: () => {
      loadSalarySheet(year, month, departmentId);
    },
  });

  useEffect(() => {
    return () => {
      document.getElementById('salary-print-style')?.remove();
    };
  }, []);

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
      await loadSalarySheet(year, month, departmentId);
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSheet = async () => {
    if (!canFinalize) return;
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
      await loadSalarySheet(year, month, departmentId);
    } catch (err: any) {
      showToast(err.message || 'পরিশোধ চিহ্নিত করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setSettlingId(null);
    }
  };

  const handlePrint = async () => {
    if (preparingPrint) return;
    if (!isSyncedWithSelection || loading) {
      showToast('অনুগ্রহ করে সেলারি শিটের ডেটা লোড হওয়া পর্যন্ত অপেক্ষা করুন।', 'error');
      return;
    }
    if (rows.length === 0) {
      showToast('প্রিন্ট করার জন্য কোনো কর্মচারীর বেতন রেকর্ড নেই।', 'error');
      return;
    }

    setPreparingPrint(true);
    try {
      await ensureBengaliPrintFontsLoaded();

      document.body.classList.remove('printing-salary-slips');
      document.getElementById('salary-slip-print-style')?.remove();
      const existing = document.getElementById('salary-print-style');
      if (existing) existing.remove();
      const styleEl = document.createElement('style');
      styleEl.id = 'salary-print-style';
      styleEl.innerHTML = `@page { size: legal landscape; margin: 8mm 9mm 11mm 9mm; }`;
      document.head.appendChild(styleEl);

      const cleanup = () => {
        styleEl.remove();
        window.removeEventListener('afterprint', cleanup);
      };
      window.addEventListener('afterprint', cleanup);

      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );
      const printContainer = document.querySelector('.print-container');
      if (printContainer) {
        const imgs = Array.from(printContainer.querySelectorAll('img'));
        await Promise.all(
          imgs.map(
            (img) =>
              new Promise<void>((resolve) => {
                const finish = async () => {
                  try {
                    if (img.naturalWidth > 0 && typeof img.decode === 'function') {
                      await Promise.race([
                        img.decode(),
                        new Promise<void>((r) => setTimeout(r, 1000)),
                      ]);
                    }
                  } catch {
                    // non-fatal
                  }
                  resolve();
                };
                if (img.complete) {
                  void finish();
                  return;
                }
                const t = setTimeout(resolve, 3500);
                img.addEventListener('load', () => { clearTimeout(t); void finish(); }, { once: true });
                img.addEventListener('error', () => { clearTimeout(t); resolve(); }, { once: true });
              })
          )
        );
      }
      window.print();
    } finally {
      setPreparingPrint(false);
    }
  };

  const handleExportPdf = async () => {
    if (exportingPdf) return;
    if (!isSyncedWithSelection || loading || rows.length === 0) {
      showToast('PDF এক্সপোর্ট করার জন্য কোনো বেতন তথ্য পাওয়া যায়নি।', 'error');
      return;
    }

    setExportingPdf(true);
    try {
      await exportSalarySheetToLegalLandscapePdf(
        {
          companyName: sheetData?.companyName || 'হোম রেসিপি ফুডস্',
          companyAddress: sheetData?.companyAddress || 'চট্টগ্রাম, বাংলাদেশ',
          monthLabel: getMonthLabel(month),
          year,
          departmentName: sheetData?.departmentName || 'সকল বিভাগ',
          totalCalendarDays: calendarSummary.totalCalendarDays,
          totalFridays: calendarSummary.totalFridays,
          rows,
          totals: currentTotals,
        },
        month
      );
      showToast('Legal Landscape PDF সফলভাবে ডাউনলোড হয়েছে।');
    } catch (err: any) {
      showToast(err?.message || 'PDF তৈরি করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setExportingPdf(false);
    }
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
    <div className="overflow-x-auto border border-[#E5E7EB] rounded-lg print:border-none print:rounded-none">
      <table
        className={`w-full text-left border-collapse print-table ${
          isPrintMode ? 'text-[11px] table-fixed min-w-[1160px]' : 'text-xs min-w-[1040px]'
        }`}
      >
        <colgroup>
          {SALARY_COLUMN_WIDTHS.map((width, i) => (
            <col key={i} style={{ width }} />
          ))}
        </colgroup>
        <thead className="bg-[#F5F4EF] border-b border-[#D6D3D1] text-[#1C1917] font-semibold">
          <tr>
            <th className="py-2.5 px-1.5 border-r border-[#E5E7EB] text-center font-semibold">
              ক্রমিক
            </th>
            <th className="py-2.5 px-2.5 border-r border-[#E5E7EB] text-left font-semibold">
              কর্মচারীর নাম
            </th>
            <th className="py-2.5 px-2 border-r border-[#E5E7EB] text-right font-semibold leading-snug">
              মূল বেতন
            </th>
            <th className="py-2.5 px-2 border-r border-[#E5E7EB] text-right font-semibold leading-snug">
              দৈনিক বেতন
            </th>
            <th className="py-2.5 px-2 border-r border-[#E5E7EB] text-center font-semibold leading-snug">
              মাসের কার্যদিবস
            </th>
            <th className="py-2.5 px-2 border-r border-[#E5E7EB] text-center font-semibold leading-snug">
              মোট শুক্রবার
            </th>
            <th className="py-2.5 px-2 border-r border-[#E5E7EB] text-right font-semibold leading-snug">
              মাসিক বোনাস
            </th>
            <th className="py-2.5 px-2 border-r border-[#E5E7EB] text-right font-semibold leading-snug">
              মোট Salary
            </th>
            <th className="py-2.5 px-2 border-r border-[#E5E7EB] text-right font-semibold leading-snug">
              অগ্রিম
            </th>
            <th className="py-2.5 px-2 border-r border-[#E5E7EB] text-right font-semibold leading-snug">
              নাস্তা
            </th>
            <th className="py-2.5 px-2 border-r border-[#E5E7EB] text-right font-semibold leading-snug">
              সর্বশেষ প্রদেয় বেতন
            </th>
            <th className="py-2.5 px-2 text-center font-semibold leading-snug">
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
                <td className="py-2 px-1.5 border-r border-[#E5E7EB] text-center font-salary-num font-medium text-[#57534E]">
                  {idx + 1}
                </td>
                <td className="py-2 px-2.5 border-r border-[#E5E7EB] align-middle">
                  <div className="flex items-center gap-2 min-w-0">
                    <div
                      className={`sheet-emp-photo-box shrink-0 rounded border border-[#D6D3D1] bg-[#F3F4F6] overflow-hidden flex items-center justify-center ${
                        isPrintMode ? 'w-7 h-7' : 'w-8 h-8 print:w-7 print:h-7'
                      }`}
                    >
                      {r.photoUrl && String(r.photoUrl).trim() && !failedPhotoIds.has(r.employeeId) ? (
                        <img
                          src={String(r.photoUrl).trim()}
                          alt={r.fullName}
                          crossOrigin="anonymous"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedPhotoIds((prev) => new Set(prev).add(r.employeeId))
                          }
                          className="sheet-emp-photo w-full h-full object-cover object-top block"
                        />
                      ) : (
                        <User className="w-4 h-4 text-[#78716C]" strokeWidth={1.7} />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 break-words">
                      {isPrintMode || !canViewProfile ? (
                        <div className="text-[11.5px] font-semibold text-[#1C1917] leading-snug">
                          {r.fullName}
                        </div>
                      ) : (
                        <button
                          onClick={() => onSelectEmployee(r.employeeId)}
                          className="text-[13px] font-semibold text-[#1C1917] hover:text-[#14532D] hover:underline text-left leading-snug block print:text-[11px] print:no-underline"
                        >
                          {r.fullName}
                        </button>
                      )}
                      <div
                        className={`${
                          isPrintMode ? 'text-[9.5px]' : 'text-[11px] print:text-[9.5px]'
                        } font-salary-num font-normal text-[#78716C] leading-tight mt-0.5`}
                      >
                        ID: {displayEmpCode}
                      </div>
                      <div
                        className={`${
                          isPrintMode ? 'text-[9.5px]' : 'text-[11px] print:text-[9.5px]'
                        } font-normal text-[#57534E] leading-tight mt-0.5`}
                      >
                        বিভাগ: {r.departmentName || 'অনির্ধারিত'}
                      </div>
                      {r.isTerminated && (
                        <div className="text-[9.5px] text-[#B45309] font-medium leading-tight mt-0.5">
                          অব্যাহতি: {r.lastWorkingDay || r.terminationDate}
                        </div>
                      )}
                    </div>
                  </div>
                </td>
                <td className="py-2 px-2 border-r border-[#E5E7EB] text-right font-salary-num font-medium text-[#1C1917] whitespace-nowrap">
                  {(Number(r.basicSalary) || 0).toLocaleString('en-IN')}
                </td>
                <td className="py-2 px-2 border-r border-[#E5E7EB] text-right font-salary-num font-medium text-[#57534E] whitespace-nowrap">
                  {(Number(r.dailySalary) || 0).toLocaleString('en-IN')}
                </td>
                <td className="py-2 px-2 border-r border-[#E5E7EB] text-center font-salary-num font-semibold text-[#1C1917] whitespace-nowrap">
                  <div>{monthTotalDays} দিন</div>
                  {!isPrintMode && (
                    <div className="text-[10px] font-medium text-[#57534E] leading-tight mt-0.5 no-print">
                      বেতনযোগ্য: <span className="font-semibold text-[#14532D]">{Number(r.totalDays) || 0}</span>
                      {Number(r.totalAbsenceDays) > 0 && (
                        <span className="text-[#B91C1C]"> · অনুপস্থিত: {Number(r.totalAbsenceDays)}</span>
                      )}
                    </div>
                  )}
                </td>
                <td className="py-2 px-2 border-r border-[#E5E7EB] text-center font-salary-num font-medium text-[#1C1917] whitespace-nowrap">
                  <div>{monthFridays} টি</div>
                  {!isPrintMode && (
                    <div className="text-[10px] font-normal text-[#57534E] leading-tight mt-0.5 no-print">
                      যোগ্য: {Number(r.fridayExtraPayableDays ?? r.fridayOvertimeDays) || 0}
                    </div>
                  )}
                </td>
                <td className="py-2 px-2 border-r border-[#E5E7EB] text-right font-salary-num font-medium text-[#14532D] whitespace-nowrap">
                  {(Number(r.monthlyBonus) || 0).toLocaleString('en-IN')} ৳
                </td>
                <td className="py-2 px-2 border-r border-[#E5E7EB] text-right font-salary-num font-semibold text-[#1C1917] whitespace-nowrap">
                  {(Number(r.grossSalary) || 0).toLocaleString('en-IN')} ৳
                </td>
                <td className="py-2 px-2 border-r border-[#E5E7EB] text-right font-salary-num font-medium text-[#B91C1C] whitespace-nowrap">
                  {(Number(r.totalAdvance) || 0).toLocaleString('en-IN')}
                </td>
                <td className="py-2 px-2 border-r border-[#E5E7EB] text-right font-salary-num font-medium text-[#B91C1C] whitespace-nowrap">
                  {(Number(r.totalSnack) || 0).toLocaleString('en-IN')}
                </td>
                <td className="py-2 px-2 border-r border-[#E5E7EB] text-right font-salary-num font-bold text-[#14532D] text-[13px] print:text-[11px] whitespace-nowrap">
                  {(Number(r.payableSalary) || 0).toLocaleString('en-IN')} ৳
                </td>
                <td className="py-2 px-2 text-center">
                  {isPrintMode ? (
                    <div className="h-6" />
                  ) : (
                    <>
                      <div className="no-print">
                        {r.isTerminated && r.isFinalSalaryPending && canSettle ? (
                          <button
                            onClick={() => setSettleTarget({ id: r.employeeId, name: r.fullName })}
                            disabled={settlingId === r.employeeId}
                            className="px-2 py-1 text-[11px] font-medium bg-[#14532D] hover:bg-[#0F3F22] text-white rounded transition-colors whitespace-nowrap disabled:opacity-50"
                          >
                            {settlingId === r.employeeId ? 'প্রক্রিয়াকরণ...' : 'নিষ্পত্তি চিহ্নিত'}
                          </button>
                        ) : canViewProfile ? (
                          <button
                            onClick={() => onSelectEmployee(r.employeeId)}
                            className="text-[11px] font-medium text-[#14532D] hover:underline whitespace-nowrap"
                          >
                            বিস্তারিত
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#78716C]">—</span>
                        )}
                      </div>
                      <div className="print-only h-6" />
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
              <td colSpan={2} className="py-3 px-2.5 border-r border-[#E5E7EB] text-right">
                সর্বমোট সারসংক্ষেপ ({rows.length} জন):
              </td>
              <td className="py-3 px-2 border-r border-[#E5E7EB] text-right font-salary-num whitespace-nowrap">
                {currentTotals.basicSalary.toLocaleString('en-IN')}
              </td>
              <td className="py-3 px-2 border-r border-[#E5E7EB] text-right font-salary-num whitespace-nowrap">—</td>
              <td className="py-3 px-2 border-r border-[#E5E7EB] text-center font-salary-num whitespace-nowrap">
                {calendarSummary.totalCalendarDays} দিন
              </td>
              <td className="py-3 px-2 border-r border-[#E5E7EB] text-center font-salary-num whitespace-nowrap">
                {calendarSummary.totalFridays} টি
              </td>
              <td className="py-3 px-2 border-r border-[#E5E7EB] text-right font-salary-num text-[#14532D] whitespace-nowrap">
                {currentTotals.monthlyBonus.toLocaleString('en-IN')} ৳
              </td>
              <td className="py-3 px-2 border-r border-[#E5E7EB] text-right font-salary-num whitespace-nowrap">
                {currentTotals.grossSalary.toLocaleString('en-IN')} ৳
              </td>
              <td className="py-3 px-2 border-r border-[#E5E7EB] text-right font-salary-num text-[#B91C1C] whitespace-nowrap">
                {currentTotals.totalAdvance.toLocaleString('en-IN')}
              </td>
              <td className="py-3 px-2 border-r border-[#E5E7EB] text-right font-salary-num text-[#B91C1C] whitespace-nowrap">
                {currentTotals.totalSnack.toLocaleString('en-IN')}
              </td>
              <td className="py-3 px-2 border-r border-[#E5E7EB] text-right font-salary-num text-[#14532D] text-[13px] print:text-[11px] whitespace-nowrap">
                {currentTotals.payableSalary.toLocaleString('en-IN')} ৳
              </td>
              <td className="py-3 px-2 text-center text-[11px] font-medium text-[#57534E] whitespace-nowrap">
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
      {/* Sub-navigation between Legal Landscape Salary Sheet and 3x3 inch Salary Slip Print */}
      {canViewSlips && (
        <div className="flex flex-wrap items-center gap-2 no-print">
          <div className="inline-flex border border-[#D6D3D1] rounded-lg overflow-hidden bg-white p-0.5">
            <button
              type="button"
              onClick={() => setSalarySubTab('sheet')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 transition-colors ${
                salarySubTab === 'sheet'
                  ? 'bg-[#14532D] text-white'
                  : 'text-[#57534E] hover:text-[#1C1917]'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>মাসিক সেলারি শিট (Legal)</span>
            </button>
            <button
              type="button"
              onClick={() => setSalarySubTab('slips')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 transition-colors ${
                salarySubTab === 'slips'
                  ? 'bg-[#14532D] text-white'
                  : 'text-[#57534E] hover:text-[#1C1917]'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              <span>Salary Slip Print (৩×৩ ইঞ্চি)</span>
            </button>
          </div>
        </div>
      )}

      {salarySubTab === 'slips' && canViewSlips ? (
        <SalarySlipPrintView
          onSelectEmployee={onSelectEmployee}
          showToast={showToast}
          initialYear={year}
          initialMonth={month}
          initialDepartmentId={departmentId}
        />
      ) : (
      <>
      {/* Control Header (Hidden in Print) */}
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-5 space-y-4 no-print salary-sheet-wrapper">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-lg font-bold text-[#1C1917]">
                মাসিক সেলারি শিট ও ওভারটাইম ক্যালকুলেশন
              </h2>
              {isSyncedWithSelection && sheetData?.hasFinalizedSnapshot && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-[#14532D] bg-[#F0FDF4] border border-[#BBF7D0] rounded">
                  <Lock className="w-3 h-3" />
                  <span>অনুমোদিত</span>
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canFinalize && (
              <button
                onClick={handleSaveSheet}
                disabled={saving || loading || !isSyncedWithSelection}
                className="px-3.5 py-2 text-xs font-semibold text-[#1C1917] bg-[#FAF9F6] hover:bg-[#F5F4EF] border border-[#D6D3D1] rounded-lg flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
              >
                <Save className="w-4 h-4 text-[#14532D]" />
                <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'সেলারি শিট অনুমোদন ও সংরক্ষণ'}</span>
              </button>
            )}

            {canPrint && (
              <>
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
                  disabled={loading || !isSyncedWithSelection || preparingPrint || rows.length === 0}
                  className="px-3.5 py-2 text-xs font-semibold text-[#1C1917] bg-white hover:bg-[#FAF9F6] border border-[#D6D3D1] rounded-lg flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                >
                  <Printer className="w-4 h-4" />
                  <span>{preparingPrint ? 'প্রস্তুত হচ্ছে...' : 'Print (Legal)'}</span>
                </button>
              </>
            )}

            {canExportExcel && (
              <button
                onClick={handleExportExcel}
                disabled={loading || !isSyncedWithSelection || rows.length === 0}
                className="px-3.5 py-2 text-xs font-semibold text-[#1C1917] bg-white hover:bg-[#FAF9F6] border border-[#D6D3D1] rounded-lg flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
              >
                <FileSpreadsheet className="w-4 h-4 text-[#14532D]" />
                <span>Export Excel</span>
              </button>
            )}

            {canExportPdf && (
              <button
                onClick={handleExportPdf}
                disabled={loading || !isSyncedWithSelection || exportingPdf || rows.length === 0}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
              >
                <FileDown className="w-4 h-4" />
                <span>{exportingPdf ? 'PDF তৈরি হচ্ছে...' : 'Export PDF'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Summary Metric Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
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
              onChange={(e) => setMonth(Number(e.target.value))}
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
              onChange={(e) => setYear(Number(e.target.value))}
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

      {/* Data Load Error / Missing Source Warning Banner (No Print) */}
      {isSyncedWithSelection &&
        Array.isArray(sheetData?.dataLoadWarnings) &&
        sheetData.dataLoadWarnings.length > 0 && (
          <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-lg p-4 text-xs text-[#991B1B] space-y-1 no-print">
            <div className="font-bold flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>ডেটা লোড ত্রুটি — অনুগ্রহ করে যাচাই করুন (ভুলবশত ৳0 হিসেবে বিবেচনা করবেন না):</span>
            </div>
            {sheetData.dataLoadWarnings.map((w: string, idx: number) => (
              <div key={idx} className="pl-5">· {w}</div>
            ))}
          </div>
        )}

      {/* Pending Advances / Snapshot Verification Info Banners (No Print) */}
      {isSyncedWithSelection && Number(sheetData?.pendingAdvanceEmployeesCount || 0) > 0 && (
        <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-lg p-3.5 text-xs text-[#92400E] flex items-start gap-2 no-print">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#B45309]" />
          <span>
            এই মাসে <strong>{sheetData.pendingAdvanceEmployeesCount} জন</strong> কর্মচারীর মোট{' '}
            <strong className="font-mono-num">
              ৳{Number(sheetData.totalPendingAdvanceAmount || 0).toLocaleString('en-IN')}
            </strong>{' '}
            অগ্রিম টাকা এখনো <strong>Pending (অনুমোদনের অপেক্ষায়)</strong> অবস্থায় আছে, তাই তা বেতন থেকে কর্তন করা হয়নি। অগ্রিম অনুমোদন হলে এখানে ও Salary Slip-এ স্বয়ংক্রিয়ভাবে দেখাবে।
          </span>
        </div>
      )}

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

      {/* Printable Legal Landscape Salary Sheet Container */}
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-5 sm:p-6 print-container">
        {/* Official Company Print Header */}
        <div className="text-center border-b-2 border-[#1C1917] pb-4 mb-5 print-sheet-header">
          <h1 className="text-2xl font-bold text-[#1C1917]">
            {sheetData?.companyName || 'হোম রেসিপি ফুডস্'}
          </h1>
          <p className="text-sm text-[#57534E] mt-0.5">
            {sheetData?.companyAddress || 'চট্টগ্রাম, বাংলাদেশ'}
          </p>
          <div className="mt-2 inline-block px-4 py-1 border border-[#1C1917] rounded text-xs font-semibold text-[#1C1917] print-sheet-badge">
            মাসিক বেতন শিট (Salary Sheet) — {getMonthLabel(month, language)} {year} · বিভাগ:{' '}
            {isSyncedWithSelection ? sheetData?.departmentName || 'সকল বিভাগ' : 'সকল বিভাগ'}
          </div>
        </div>

        {loading || !isSyncedWithSelection ? (
          <div className="py-12 text-center text-sm text-[#57534E]">
            {getMonthLabel(month, language)} {year}-এর সেলারি শিট প্রস্তুত করা হচ্ছে...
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

      {/* Print Preview Modal (Legal Paper — 8.5in x 14in Landscape) */}
      {previewOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/50 p-2 sm:p-4 no-print overflow-y-auto">
          <div className="bg-white border border-[#D6D3D1] rounded-lg max-w-[1340px] w-full max-h-[94vh] flex flex-col overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-[#14532D] text-white">
              <div>
                <h3 className="text-sm font-bold">
                  প্রিন্ট প্রিভিউ (Legal Paper — 8.5&quot; × 14&quot; Landscape)
                </h3>
                <p className="text-xs text-emerald-100/85">
                  প্রিন্ট ও PDF এক্সপোর্টে Legal Landscape পেজে সব কলাম ও বাংলা ফন্ট সঠিকভাবে সাজানো থাকে
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canExportPdf && (
                  <button
                    onClick={handleExportPdf}
                    disabled={exportingPdf || rows.length === 0}
                    className="px-3.5 py-1.5 bg-[#0F3F22] hover:bg-[#092B17] text-white border border-emerald-300/30 text-xs font-semibold rounded-lg flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <FileDown className="w-4 h-4" />
                    <span>{exportingPdf ? 'PDF তৈরি হচ্ছে...' : 'PDF ডাউনলোড (Legal)'}</span>
                  </button>
                )}
                {canPrint && (
                  <button
                    onClick={handlePrint}
                    disabled={preparingPrint || rows.length === 0}
                    className="px-4 py-1.5 bg-white text-[#14532D] hover:bg-[#F5F4EF] text-xs font-semibold rounded-lg flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Printer className="w-4 h-4" />
                    <span>{preparingPrint ? 'প্রস্তুত হচ্ছে...' : 'এখনই প্রিন্ট করুন'}</span>
                  </button>
                )}
                <button
                  onClick={() => setPreviewOpen(false)}
                  className="p-1.5 text-emerald-100 hover:text-white"
                  aria-label="প্রিভিউ বন্ধ করুন"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-3 sm:p-6 overflow-auto bg-[#FAF9F6] flex-1">
              <div className="bg-white p-5 sm:p-6 border border-[#D6D3D1] mx-auto min-w-[1180px] max-w-[1276px] shadow-xs">
                <div className="text-center border-b-2 border-[#1C1917] pb-3.5 mb-4">
                  <h1 className="text-2xl font-bold text-[#1C1917]">
                    {sheetData?.companyName || 'হোম রেসিপি ফুডস্'}
                  </h1>
                  <p className="text-xs text-[#57534E] mt-0.5">
                    {sheetData?.companyAddress || 'চট্টগ্রাম, বাংলাদেশ'}
                  </p>
                  <div className="inline-block mt-1.5 px-3.5 py-0.5 border border-[#1C1917] rounded text-xs font-semibold text-[#1C1917]">
                    মাসিক বেতন শিট (Salary Sheet) — {getMonthLabel(month, language)} {year} · বিভাগ:{' '}
                    {sheetData?.departmentName || 'সকল বিভাগ'}
                  </div>
                </div>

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
      </>
      )}
    </div>
  );
};
