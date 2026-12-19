import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Printer,
  FileDown,
  Eye,
  Search,
  CheckSquare,
  Square,
  Scissors,
  User,
  Lock,
  AlertCircle,
  X,
  LayoutGrid,
  List,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { hasPermission } from '../shared/permissions.ts';
import { BENGALI_MONTHS } from '../utils/formatters.ts';
import { getDhakaNowParts, getSelectableYears } from '../shared/dhakaCalendar.ts';
import { salaryService, departmentService } from '../services/firebaseServices.ts';
import { usePayrollLiveSync } from '../hooks/usePayrollLiveSync.ts';
import { SalarySlipCard } from '../components/SalarySlipCard.tsx';
import {
  SLIP_LAYOUT,
  SalarySlipItem,
  deduplicateSalarySlips,
  formatSlipMonthYear,
  formatSlipTaka,
  paginateSalarySlips,
} from '../shared/salarySlipLayout.ts';
import { ensureBengaliPrintFontsLoaded } from '../utils/salarySheetPdfExport.ts';
import { exportSalarySlipsToA4Pdf } from '../utils/salarySlipPdfExport.ts';

interface SalarySlipPrintViewProps {
  onSelectEmployee?: (id: number) => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
  initialYear?: number;
  initialMonth?: number;
  initialDepartmentId?: string;
}

export const SalarySlipPrintView: React.FC<SalarySlipPrintViewProps> = ({
  onSelectEmployee,
  showToast,
  initialYear,
  initialMonth,
  initialDepartmentId = 'ALL',
}) => {
  const { apiFetch, user } = useAuth();
  const canView = hasPermission(user, 'salary_slip', 'view');
  const canPrint = hasPermission(user, 'salary_slip', 'print');
  const canPdfExport = hasPermission(user, 'salary_slip', 'pdf_export');
  const canIndividualPrint = hasPermission(user, 'salary_slip', 'individual_print');
  const canBulkPrint = hasPermission(user, 'salary_slip', 'bulk_print');
  const canViewProfile = hasPermission(user, 'employee_profile', 'view');

  const dhakaNow = getDhakaNowParts();
  const [month, setMonth] = useState(initialMonth || dhakaNow.month);
  const [year, setYear] = useState(initialYear || dhakaNow.year);
  const [departmentId, setDepartmentId] = useState(initialDepartmentId);
  const [selectedEmpFilter, setSelectedEmpFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [onlyFinalized, setOnlyFinalized] = useState(false);
  const [showCutLine, setShowCutLine] = useState(true);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('list');

  const [departmentsList, setDepartmentsList] = useState<any[]>([]);
  const [slipData, setSlipData] = useState<any>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [previewSlip, setPreviewSlip] = useState<SalarySlipItem | null>(null);
  const [printTargetSlips, setPrintTargetSlips] = useState<SalarySlipItem[]>([]);
  const [preparingPrint, setPreparingPrint] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfProgress, setPdfProgress] = useState<{ current: number; total: number } | null>(null);

  const [failedThumbIds, setFailedThumbIds] = useState<Set<number>>(new Set());
  const fetchSeqRef = useRef(0);

  const loadDepartments = async () => {
    try {
      const depts = await departmentService.list(apiFetch);
      setDepartmentsList(depts || []);
    } catch {
      // non-fatal
    }
  };

  const loadSlips = async (
    targetYear = year,
    targetMonth = month,
    targetDept = departmentId
  ) => {
    if (!canView) {
      setLoading(false);
      return;
    }
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await salaryService.getSlips(
        apiFetch,
        targetYear,
        targetMonth,
        targetDept,
        'ALL',
        false,
        'live'
      );
      if (seq === fetchSeqRef.current) {
        setSlipData(res);
        setFailedThumbIds(new Set());
        setSelectedIds(new Set());
      }
    } catch (err: any) {
      if (seq === fetchSeqRef.current) {
        const msg = err?.message || 'Salary Slip লোড করতে সমস্যা হয়েছে।';
        setLoadError(msg);
        setSlipData(null);
        showToast(msg, 'error');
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
    if (initialYear && initialYear !== year) setYear(initialYear);
    if (initialMonth && initialMonth !== month) setMonth(initialMonth);
    if (initialDepartmentId && initialDepartmentId !== departmentId) {
      setDepartmentId(initialDepartmentId);
    }
  }, [initialYear, initialMonth, initialDepartmentId]);

  useEffect(() => {
    loadSlips(year, month, departmentId);
  }, [year, month, departmentId, canView]);

  useEffect(() => {
    const onUpdated = () => loadSlips(year, month, departmentId);
    window.addEventListener('hr-employee-updated', onUpdated);
    return () => window.removeEventListener('hr-employee-updated', onUpdated);
  }, [year, month, departmentId]);

  usePayrollLiveSync({
    enabled: canView,
    userRole: user?.role,
    assignedDepartmentIds: user?.assignedDepartmentIds,
    onDataChanged: () => {
      loadSlips(year, month, departmentId);
    },
  });

  useEffect(() => {
    return () => {
      document.body.classList.remove('printing-salary-slips');
      document.getElementById('salary-slip-print-style')?.remove();
    };
  }, []);

  const allRows: SalarySlipItem[] = useMemo(
    () => deduplicateSalarySlips<SalarySlipItem>(slipData?.rows || []),
    [slipData]
  );

  const finalizedCount = useMemo(
    () => allRows.filter((r) => r.isFinalizedSnapshot).length,
    [allRows]
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRows.filter((r) => {
      if (onlyFinalized && !r.isFinalizedSnapshot) return false;
      if (selectedEmpFilter !== 'ALL' && String(r.employeeId) !== selectedEmpFilter) {
        return false;
      }
      if (q) {
        const hay = `${r.fullName || ''} ${r.officialEmployeeNumber || ''} ${r.employeeCode || ''} ${r.departmentName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allRows, onlyFinalized, selectedEmpFilter, search]);

  const activeSelection = useMemo(() => {
    if (selectedIds.size === 0) return filteredRows;
    return filteredRows.filter((r) => selectedIds.has(r.employeeId));
  }, [filteredRows, selectedIds]);

  const a4Pages = useMemo(
    () => paginateSalarySlips(activeSelection, SLIP_LAYOUT.slipsPerPage),
    [activeSelection]
  );

  const printPages = useMemo(
    () => paginateSalarySlips(printTargetSlips, SLIP_LAYOUT.slipsPerPage),
    [printTargetSlips]
  );

  const companyName = slipData?.companyName || 'HOME RECIPE FOODS';
  const companyLogo = slipData?.companyLogo || '';

  const toggleSelect = (empId: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(empId)) next.delete(empId);
      else next.add(empId);
      return next;
    });
  };

  const selectAllFiltered = () => {
    setSelectedIds(new Set(filteredRows.map((r) => r.employeeId)));
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const handlePrintSlips = async (target: SalarySlipItem[]) => {
    const clean = deduplicateSalarySlips(target);
    if (clean.length === 0) {
      showToast('প্রিন্ট করার জন্য অন্তত একজন কর্মচারী নির্বাচন করুন।', 'error');
      return;
    }
    const mode: 'individual' | 'bulk' = clean.length > 1 ? 'bulk' : 'individual';
    if (!canPrint) {
      showToast('আপনার Salary Slip প্রিন্ট করার অনুমতি নেই।', 'error');
      return;
    }
    if (mode === 'bulk' && !canBulkPrint) {
      showToast('আপনার বাল্ক Salary Slip প্রিন্ট করার অনুমতি নেই।', 'error');
      return;
    }
    if (mode === 'individual' && !canIndividualPrint) {
      showToast('আপনার একক Salary Slip প্রিন্ট করার অনুমতি নেই।', 'error');
      return;
    }
    if (preparingPrint) return;

    setPreparingPrint(true);
    try {
      await salaryService.authorizeSlipAction(apiFetch, 'print', mode, clean.length);
      await ensureBengaliPrintFontsLoaded(3000);

      setPrintTargetSlips(clean);

      // Remove any stale sheet/slip print style tag first
      document.getElementById('salary-print-style')?.remove();
      document.getElementById('salary-slip-print-style')?.remove();

      const styleEl = document.createElement('style');
      styleEl.id = 'salary-slip-print-style';
      styleEl.innerHTML = `
        @page {
          size: A4 portrait;
          margin: 0mm;
          @top-left { content: none !important; }
          @top-center { content: none !important; }
          @top-right { content: none !important; }
          @bottom-left { content: none !important; }
          @bottom-center { content: none !important; }
          @bottom-right { content: none !important; }
        }
      `;
      document.head.appendChild(styleEl);
      document.body.classList.add('printing-salary-slips');

      // Wait for React portal commit + fonts + images decoded
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );

      const portalRoot = document.getElementById('salary-slip-print-portal');
      if (portalRoot) {
        const imgs = Array.from(portalRoot.querySelectorAll('img'));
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
                    // ignore decode errors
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

      const cleanup = () => {
        document.body.classList.remove('printing-salary-slips');
        styleEl.remove();
        setPrintTargetSlips([]);
        window.removeEventListener('afterprint', cleanup);
      };
      window.addEventListener('afterprint', cleanup);

      window.print();
    } catch (err: any) {
      document.body.classList.remove('printing-salary-slips');
      document.getElementById('salary-slip-print-style')?.remove();
      setPrintTargetSlips([]);
      showToast(err?.message || 'প্রিন্ট প্রস্তুত করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setPreparingPrint(false);
    }
  };

  const handleExportPdf = async (target: SalarySlipItem[], suffix = '') => {
    const clean = deduplicateSalarySlips(target);
    if (clean.length === 0) {
      showToast('PDF ডাউনলোডের জন্য অন্তত একজন কর্মচারী নির্বাচন করুন।', 'error');
      return;
    }
    if (!canPdfExport) {
      showToast('আপনার Salary Slip PDF ডাউনলোড করার অনুমতি নেই।', 'error');
      return;
    }
    if (exportingPdf) return;

    const mode: 'individual' | 'bulk' = clean.length > 1 ? 'bulk' : 'individual';
    setExportingPdf(true);
    setPdfProgress({ current: 0, total: Math.ceil(clean.length / SLIP_LAYOUT.slipsPerPage) });
    try {
      await salaryService.authorizeSlipAction(apiFetch, 'pdf_export', mode, clean.length);
      await exportSalarySlipsToA4Pdf({
        companyName,
        companyLogo,
        showCutLine,
        month,
        year,
        slips: clean,
        fileNameSuffix: suffix,
        onProgress: (current, total) => setPdfProgress({ current, total }),
      });
      showToast(
        `${clean.length}টি Salary Slip সফলভাবে A4 PDF (${Math.ceil(clean.length / 6)} পৃষ্ঠা) হিসেবে ডাউনলোড হয়েছে।`
      );
    } catch (err: any) {
      showToast(err?.message || 'PDF তৈরি করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setExportingPdf(false);
      setPdfProgress(null);
    }
  };

  if (!canView) {
    return (
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-10 text-center space-y-2">
        <Lock className="w-8 h-8 text-[#B91C1C] mx-auto" />
        <h3 className="text-base font-bold text-[#1C1917]">অনুমতি নেই (Access Denied)</h3>
        <p className="text-xs text-[#57534E]">
          আপনার Salary Slip দেখার অনুমতি নেই। প্রয়োজনে সুপার অ্যাডমিনের সাথে যোগাযোগ করুন।
        </p>
      </div>
    );
  }

  const canExecuteActivePrint =
    canPrint && (activeSelection.length > 1 ? canBulkPrint : canIndividualPrint);

  return (
    <>
      <div className="space-y-5 salary-slip-ui-shell">
        {/* Top Controls Card */}
        <div className="bg-white border border-[#E5E7EB] rounded-lg p-5 space-y-4 no-print">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-lg font-bold text-[#1C1917]">
                  সেলারি স্লিপ প্রিন্ট (৩×৩ ইঞ্চি · A4 Portrait)
                </h2>
                <span className="px-2 py-0.5 text-[11px] font-semibold text-[#14532D] bg-[#F0FDF4] border border-[#BBF7D0] rounded">
                  প্রতি পৃষ্ঠায় ৬টি স্লিপ (২×৩)
                </span>
              </div>
              <p className="text-xs text-[#57534E] mt-1">
                {formatSlipMonthYear(month, year)} · মোট কর্মচারী: {allRows.length} জন · অনুমোদিত:{' '}
                <span className="font-mono-num font-semibold text-[#14532D]">
                  {finalizedCount}
                </span>{' '}
                জন
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => loadSlips(year, month, departmentId)}
                disabled={loading}
                className="px-3 py-2 text-xs font-medium text-[#1C1917] bg-[#FAF9F6] hover:bg-[#F5F4EF] border border-[#D6D3D1] rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>রিফ্রেশ</span>
              </button>

              {canExecuteActivePrint && (
                <button
                  type="button"
                  onClick={() => handlePrintSlips(activeSelection)}
                  disabled={loading || preparingPrint || activeSelection.length === 0}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Printer className="w-4 h-4" />
                  <span>
                    {preparingPrint
                      ? 'প্রস্তুত হচ্ছে...'
                      : selectedIds.size > 0
                      ? `নির্বাচিত প্রিন্ট (${activeSelection.length}টি)`
                      : `সব স্লিপ প্রিন্ট (${activeSelection.length}টি)`}
                  </span>
                </button>
              )}

              {canPdfExport && (
                <button
                  type="button"
                  onClick={() => handleExportPdf(activeSelection)}
                  disabled={loading || exportingPdf || activeSelection.length === 0}
                  className="px-3.5 py-2 text-xs font-semibold text-[#1C1917] bg-white hover:bg-[#FAF9F6] border border-[#D6D3D1] rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <FileDown className="w-4 h-4 text-[#14532D]" />
                  <span>
                    {exportingPdf && pdfProgress
                      ? `PDF হচ্ছে (${pdfProgress.current}/${pdfProgress.total})...`
                      : `PDF ডাউনলোড (A4)`}
                  </span>
                </button>
              )}
            </div>
          </div>

          {!loading &&
            Array.isArray(slipData?.dataLoadWarnings) &&
            slipData.dataLoadWarnings.length > 0 && (
              <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-xs text-[#991B1B] space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>ডেটা লোড ত্রুটি — অনুগ্রহ করে যাচাই করুন (ভুলবশত ৳0 হিসেবে বিবেচনা করবেন না):</span>
                </div>
                {slipData.dataLoadWarnings.map((w: string, idx: number) => (
                  <div key={idx} className="pl-5">· {w}</div>
                ))}
              </div>
            )}

          {!loading && Number(slipData?.pendingAdvanceEmployeesCount || 0) > 0 && (
            <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg text-xs text-[#92400E] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#B45309]" />
              <span>
                এই মাসে <strong>{slipData.pendingAdvanceEmployeesCount} জন</strong> কর্মচারীর মোট{' '}
                <strong className="font-mono-num">
                  ৳{Number(slipData.totalPendingAdvanceAmount || 0).toLocaleString('en-IN')}
                </strong>{' '}
                অগ্রিম টাকা এখনো <strong>Pending (অনুমোদনের অপেক্ষায়)</strong> আছে, তাই তা স্লিপে কর্তন করা হয়নি। অগ্রিম অনুমোদন হলে এখানে ও Salary Sheet-এ স্বয়ংক্রিয়ভাবে দেখাবে।
              </span>
            </div>
          )}

          {/* Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-1">
            <div>
              <label className="block text-[11px] font-semibold text-[#57534E] mb-1">
                বেতনের মাস
              </label>
              <select
                value={month}
                onChange={(e) => setMonth(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white"
              >
                {BENGALI_MONTHS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#57534E] mb-1">বছর</label>
              <select
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white font-mono-num"
              >
                {getSelectableYears(year).map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#57534E] mb-1">বিভাগ</label>
              <select
                value={departmentId}
                onChange={(e) => {
                  setDepartmentId(e.target.value);
                  setSelectedEmpFilter('ALL');
                }}
                className="w-full px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white"
              >
                <option value="ALL">সকল বিভাগ</option>
                {departmentsList.map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#57534E] mb-1">
                নির্দিষ্ট কর্মচারী
              </label>
              <select
                value={selectedEmpFilter}
                onChange={(e) => {
                  setSelectedEmpFilter(e.target.value);
                  setSelectedIds(new Set());
                }}
                className="w-full px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white"
              >
                <option value="ALL">সকল কর্মচারী ({allRows.length})</option>
                {allRows.map((emp) => (
                  <option key={emp.employeeId} value={String(emp.employeeId)}>
                    {emp.fullName} ({emp.officialEmployeeNumber || emp.employeeCode})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#57534E] mb-1">খুঁজুন</label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#78716C] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="নাম বা ID..."
                  className="w-full pl-8 pr-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white"
                />
              </div>
            </div>
          </div>

          {/* Toolbar Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E5E7EB]">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="inline-flex border border-[#D6D3D1] rounded-lg overflow-hidden bg-[#FAF9F6]">
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  className={`px-3 py-1.5 font-semibold inline-flex items-center gap-1.5 ${
                    viewMode === 'list' ? 'bg-[#1C1917] text-white' : 'text-[#57534E]'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span>কর্মচারী তালিকা</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className={`px-3 py-1.5 font-semibold inline-flex items-center gap-1.5 ${
                    viewMode === 'grid' ? 'bg-[#1C1917] text-white' : 'text-[#57534E]'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>A4 প্রিভিউ ({a4Pages.length} পৃষ্ঠা)</span>
                </button>
              </div>

              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-[#D6D3D1] rounded-lg bg-white cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showCutLine}
                  onChange={(e) => setShowCutLine(e.target.checked)}
                  className="rounded border-[#D6D3D1] text-[#14532D]"
                />
                <Scissors className="w-3.5 h-3.5 text-[#57534E]" />
                <span>Cut Line</span>
              </label>

              {finalizedCount > 0 && (
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-[#D6D3D1] rounded-lg bg-white cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={onlyFinalized}
                    onChange={(e) => setOnlyFinalized(e.target.checked)}
                    className="rounded border-[#D6D3D1] text-[#14532D]"
                  />
                  <span>শুধু অনুমোদিত ({finalizedCount})</span>
                </label>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-[#57534E]">
                নির্বাচিত:{' '}
                <strong className="font-mono-num text-[#1C1917]">
                  {activeSelection.length}
                </strong>{' '}
                জন ({a4Pages.length} A4 পৃষ্ঠা)
              </span>
              <button
                type="button"
                onClick={selectAllFiltered}
                disabled={filteredRows.length === 0}
                className="px-2.5 py-1.5 border border-[#D6D3D1] rounded-md bg-white hover:bg-[#FAF9F6] font-medium inline-flex items-center gap-1 disabled:opacity-50"
              >
                <CheckSquare className="w-3.5 h-3.5 text-[#14532D]" />
                <span>সব সিলেক্ট</span>
              </button>
              {selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={clearSelection}
                  className="px-2.5 py-1.5 border border-[#FECACA] text-[#B91C1C] rounded-md bg-[#FEF2F2] hover:bg-[#FEE2E2] font-medium inline-flex items-center gap-1"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>বাতিল</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Main Content */}
        {loading ? (
          <div className="bg-white border border-[#E5E7EB] rounded-lg p-12 text-center text-sm text-[#57534E]">
            Salary Slip ডেটা লোড হচ্ছে...
          </div>
        ) : loadError ? (
          <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-lg p-8 text-center space-y-3">
            <AlertCircle className="w-7 h-7 text-[#DC2626] mx-auto" />
            <div className="text-sm font-bold text-[#991B1B]">
              Salary Slip ডেটা লোড করা যায়নি
            </div>
            <p className="text-xs text-[#7F1D1D]">{loadError}</p>
            <button
              type="button"
              onClick={() => loadSlips(year, month, departmentId)}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#B91C1C] hover:bg-[#991B1B] rounded-lg inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>আবার চেষ্টা করুন</span>
            </button>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="bg-white border border-[#E5E7EB] rounded-lg p-12 text-center text-sm text-[#57534E]">
            নির্বাচিত ফিল্টারে কোনো কর্মচারীর Salary Slip পাওয়া যায়নি।
          </div>
        ) : viewMode === 'list' ? (
          <div className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[920px]">
                <thead className="bg-[#FAF9F6] border-b border-[#E5E7EB] font-semibold text-[#57534E]">
                  <tr>
                    <th className="py-3 px-3 text-center w-10">
                      <input
                        type="checkbox"
                        checked={
                          filteredRows.length > 0 &&
                          filteredRows.every((r) => selectedIds.has(r.employeeId))
                        }
                        onChange={(e) => {
                          if (e.target.checked) selectAllFiltered();
                          else clearSelection();
                        }}
                        className="rounded border-[#D6D3D1] text-[#14532D]"
                      />
                    </th>
                    <th className="py-3 px-3">কর্মচারী</th>
                    <th className="py-3 px-3">বিভাগ</th>
                    <th className="py-3 px-3 text-center">মোট দিন</th>
                    <th className="py-3 px-3 text-right">মাসিক বোনাস</th>
                    <th className="py-3 px-3 text-right">মোট বেতন</th>
                    <th className="py-3 px-3 text-right">অগ্রিম</th>
                    <th className="py-3 px-3 text-right">নাস্তা</th>
                    <th className="py-3 px-3 text-right">পাওনা টাকা</th>
                    <th className="py-3 px-3 text-center">অবস্থা</th>
                    <th className="py-3 px-4 text-right">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {filteredRows.map((slip) => {
                    const checked = selectedIds.has(slip.employeeId);
                    const hasPhoto =
                      Boolean(slip.photoUrl && slip.photoUrl.trim()) &&
                      !failedThumbIds.has(slip.employeeId);
                    const empCode = slip.officialEmployeeNumber || slip.employeeCode;
                    return (
                      <tr
                        key={slip.employeeId}
                        className={`hover:bg-[#FAF9F6] transition-colors ${
                          checked ? 'bg-[#F0FDF4]/60' : ''
                        }`}
                      >
                        <td className="py-2.5 px-3 text-center">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelect(slip.employeeId)}
                            className="rounded border-[#D6D3D1] text-[#14532D]"
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-md border border-[#D6D3D1] bg-[#F3F4F6] overflow-hidden flex items-center justify-center shrink-0">
                              {hasPhoto ? (
                                <img
                                  src={slip.photoUrl}
                                  alt={slip.fullName}
                                  referrerPolicy="no-referrer"
                                  onError={() =>
                                    setFailedThumbIds((prev) => new Set(prev).add(slip.employeeId))
                                  }
                                  className="w-full h-full object-cover object-top"
                                />
                              ) : (
                                <User className="w-4 h-4 text-[#78716C]" />
                              )}
                            </div>
                            <div className="min-w-0">
                              {canViewProfile && onSelectEmployee ? (
                                <button
                                  type="button"
                                  onClick={() => onSelectEmployee(slip.employeeId)}
                                  className="font-semibold text-[#1C1917] hover:text-[#14532D] hover:underline text-left block truncate max-w-[200px]"
                                >
                                  {slip.fullName}
                                </button>
                              ) : (
                                <div className="font-semibold text-[#1C1917] truncate max-w-[200px]">
                                  {slip.fullName}
                                </div>
                              )}
                              <div className="text-[11px] font-mono-num text-[#78716C]">
                                ID: {empCode}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-[#57534E]">{slip.departmentName}</td>
                        <td className="py-2.5 px-3 text-center font-salary-num font-semibold text-[#1C1917]">
                          {slip.totalDays} দিন
                        </td>
                        <td className="py-2.5 px-3 text-right font-salary-num text-[#14532D]">
                          {formatSlipTaka(slip.monthlyBonus)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-salary-num font-semibold text-[#1C1917]">
                          {formatSlipTaka(slip.grossSalary)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-salary-num text-[#B91C1C]">
                          {formatSlipTaka(slip.totalAdvance)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-salary-num text-[#B91C1C]">
                          {formatSlipTaka(slip.totalSnack)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-salary-num font-bold text-[#14532D] text-[13px]">
                          {formatSlipTaka(slip.payableSalary)}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          {slip.isFinalizedSnapshot ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-[#F0FDF4] text-[#14532D] border border-[#BBF7D0] rounded">
                              <Lock className="w-2.5 h-2.5" />
                              অনুমোদিত
                            </span>
                          ) : (
                            <span className="inline-flex px-2 py-0.5 text-[10px] font-semibold bg-[#FAF9F6] text-[#57534E] border border-[#D6D3D1] rounded">
                              চলমান
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPreviewSlip(slip)}
                              className="px-2.5 py-1.5 border border-[#D6D3D1] rounded-md bg-white hover:bg-[#FAF9F6] text-[#1C1917] font-medium inline-flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>প্রিভিউ</span>
                            </button>
                            {canPrint && canIndividualPrint && (
                              <button
                                type="button"
                                onClick={() => handlePrintSlips([slip])}
                                disabled={preparingPrint}
                                className="px-2.5 py-1.5 border border-[#14532D] rounded-md bg-[#14532D] hover:bg-[#0F3F22] text-white font-medium inline-flex items-center gap-1 disabled:opacity-50"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span>প্রিন্ট</span>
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
          </div>
        ) : (
          /* Exact A4 Portrait Preview Pages (6 × 3×3 inch slips per page) */
          <div className="space-y-6">
            <div className="bg-[#FAF9F6] border border-[#D6D3D1] rounded-lg px-4 py-2.5 text-xs text-[#57534E] flex flex-wrap items-center justify-between gap-2">
              <span>
                প্রকৃত মাপ: প্রতিটি স্লিপ <strong>৩×৩ ইঞ্চি (76.2 × 76.2 mm)</strong> · A4 Portrait (210 × 297 mm) · প্রিন্ট ডায়ালগে Scale <strong>100% / Actual Size</strong> নির্বাচন করুন।
              </span>
              <span className="font-mono-num font-semibold text-[#1C1917]">
                মোট {a4Pages.length} পৃষ্ঠা · {activeSelection.length} স্লিপ
              </span>
            </div>

            <div className="space-y-6 overflow-x-auto pb-4">
              {a4Pages.map((pageSlips, pageIdx) => (
                <div key={pageIdx} className="mx-auto w-fit">
                  <div className="text-[11px] font-semibold text-[#57534E] mb-1.5 flex items-center justify-between">
                    <span>
                      A4 পৃষ্ঠা {pageIdx + 1} / {a4Pages.length}
                    </span>
                    <span className="font-mono-num">
                      {pageSlips.length}টি স্লিপ
                    </span>
                  </div>
                  <div className="salary-slip-a4-page border border-[#D6D3D1] shadow-sm">
                    {pageSlips.map((slip) => (
                      <SalarySlipCard
                        key={slip.employeeId}
                        slip={slip}
                        companyName={companyName}
                        companyLogo={companyLogo}
                        showCutLine={showCutLine}
                        exactMm
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Individual 3x3 inch Slip Preview Modal */}
      {previewSlip && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/55 p-4 no-print">
          <div className="bg-white border border-[#D6D3D1] rounded-xl max-w-md w-full overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 bg-[#14532D] text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold">সেলারি স্লিপ প্রিভিউ (৩×৩ ইঞ্চি)</h3>
                <p className="text-[11px] text-emerald-100/85">
                  {previewSlip.fullName} · {formatSlipMonthYear(previewSlip.month, previewSlip.year)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewSlip(null)}
                className="text-emerald-100 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 bg-[#FAF9F6] flex flex-col items-center gap-4">
              <SalarySlipCard
                slip={previewSlip}
                companyName={companyName}
                companyLogo={companyLogo}
                showCutLine={showCutLine}
                exactMm
              />

              <div className="text-[11px] text-[#57534E] text-center">
                প্রকৃত সাইজ: <strong>76.2 mm × 76.2 mm</strong> (3 × 3 inch)
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 w-full">
                {canPrint && canIndividualPrint && (
                  <button
                    type="button"
                    onClick={() => handlePrintSlips([previewSlip])}
                    disabled={preparingPrint}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Printer className="w-4 h-4" />
                    <span>এই স্লিপ প্রিন্ট করুন</span>
                  </button>
                )}
                {canPdfExport && (
                  <button
                    type="button"
                    onClick={() =>
                      handleExportPdf(
                        [previewSlip],
                        String(previewSlip.officialEmployeeNumber || previewSlip.employeeId).replace(
                          /[^a-zA-Z0-9_-]/g,
                          '_'
                        )
                      )
                    }
                    disabled={exportingPdf}
                    className="px-4 py-2 text-xs font-semibold text-[#1C1917] bg-white hover:bg-[#F5F4EF] border border-[#D6D3D1] rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <FileDown className="w-4 h-4 text-[#14532D]" />
                    <span>PDF ডাউনলোড</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Hidden-on-screen Print Portal directly under document.body for 100% accurate multi-page A4 printing */}
      {printTargetSlips.length > 0 &&
        createPortal(
          <div id="salary-slip-print-portal" className="salary-slip-print-root">
            {printPages.map((pageSlips, idx) => (
              <div key={idx} className="salary-slip-a4-page">
                {pageSlips.map((slip) => (
                  <SalarySlipCard
                    key={slip.employeeId}
                    slip={slip}
                    companyName={companyName}
                    companyLogo={companyLogo}
                    showCutLine={showCutLine}
                    exactMm
                  />
                ))}
              </div>
            ))}
          </div>,
          document.body
        )}
    </>
  );
};
