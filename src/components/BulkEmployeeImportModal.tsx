import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  Search,
  ShieldCheck,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  BulkImportExecutionResult,
  DuplicateResolutionAction,
  ParsedEmployeeRow,
  SalaryImportMode,
} from '../types/bulkImport.ts';
import {
  downloadBulkImportTemplateXlsx,
  downloadImportOutcomeCsv,
  parseBulkImportFile,
  parsePayrollSheetText,
  validateAndDetectDuplicates,
} from '../shared/bulkImportParser.ts';
import { computeProfileCompleteness } from '../shared/profileCompleteness.ts';
import { employeeService, ApiFetcher } from '../services/firebaseServices.ts';

interface BulkEmployeeImportModalProps {
  open: boolean;
  onClose: () => void;
  existingEmployees: any[];
  apiFetch: ApiFetcher;
  onImportComplete: () => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

type ImportStep =
  | 'UPLOAD'
  | 'PREVIEW'
  | 'VALIDATION'
  | 'CONFIRM'
  | 'PROGRESS'
  | 'REPORT';

const STEPS: { key: ImportStep; num: number; label: string }[] = [
  { key: 'UPLOAD', num: 1, label: 'ফাইল / পেস্ট' },
  { key: 'PREVIEW', num: 2, label: 'প্রিভিউ ও সম্পাদনা' },
  { key: 'VALIDATION', num: 3, label: 'ভ্যালিডেশন ও ডুপ্লিকেট' },
  { key: 'CONFIRM', num: 4, label: 'নিশ্চিতকরণ' },
  { key: 'PROGRESS', num: 5, label: 'ইমপোর্ট অগ্রগতি' },
  { key: 'REPORT', num: 6, label: 'ফলাফল রিপোর্ট' },
];

const NOV_2026_ASSET_URL =
  '/assets/aistudio/Paste_December_17__2026_-_2_35AM_e5b264c4';

export const BulkEmployeeImportModal: React.FC<BulkEmployeeImportModalProps> = ({
  open,
  onClose,
  existingEmployees,
  apiFetch,
  onImportComplete,
  showToast,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<ImportStep>('UPLOAD');
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState('');
  const [sourceLabel, setSourceLabel] = useState('');
  const [expectedDeptCounts, setExpectedDeptCounts] = useState<Record<string, number>>({});
  const [rows, setRows] = useState<ParsedEmployeeRow[]>([]);
  const [parsing, setParsing] = useState(false);

  // Import configuration
  const [saveHistoricalPayroll, setSaveHistoricalPayroll] = useState(true);
  const [salaryImportMode, setSalaryImportMode] = useState<SalaryImportMode>(
    'PROVISIONAL_REFERENCE'
  );

  // Preview / Validation filters
  const [searchTerm, setSearchTerm] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'NEW' | 'DUPLICATE' | 'INVALID'>('ALL');
  const [previewPage, setPreviewPage] = useState(1);
  const previewPageSize = 15;

  // Execution state
  const [progressPercent, setProgressPercent] = useState(0);
  const [progressMessage, setProgressMessage] = useState('');
  const [report, setReport] = useState<BulkImportExecutionResult | null>(null);
  const [reportFilter, setReportFilter] = useState<'ALL' | 'CREATED' | 'MERGED' | 'SKIPPED' | 'FAILED'>('ALL');

  const validated = useMemo(() => {
    return validateAndDetectDuplicates(rows, existingEmployees, expectedDeptCounts);
  }, [rows, existingEmployees, expectedDeptCounts]);

  const evaluatedRows = validated.rows;
  const summary = validated.summary;

  const preImportCount = useMemo(
    () => existingEmployees.filter((e) => e.employmentStatus !== 'Deleted').length,
    [existingEmployees]
  );

  const actionCounts = useMemo(() => {
    let createNew = 0;
    let merge = 0;
    let skip = 0;
    let invalid = 0;
    for (const r of evaluatedRows) {
      if (r.duplicateStatus === 'INVALID') invalid++;
      else if (r.resolutionAction === 'CREATE_NEW') createNew++;
      else if (r.resolutionAction === 'MERGE_MISSING_ONLY') merge++;
      else skip++;
    }
    return { createNew, merge, skip, invalid };
  }, [evaluatedRows]);

  const filteredPreviewRows = useMemo(() => {
    return evaluatedRows.filter((r) => {
      if (deptFilter !== 'ALL' && r.departmentRawName !== deptFilter) return false;
      if (statusFilter === 'NEW' && r.duplicateStatus !== 'NEW') return false;
      if (
        statusFilter === 'DUPLICATE' &&
        r.duplicateStatus !== 'EXACT_DUPLICATE' &&
        r.duplicateStatus !== 'SUSPICIOUS_DUPLICATE'
      ) {
        return false;
      }
      if (statusFilter === 'INVALID' && r.duplicateStatus !== 'INVALID') return false;
      const q = searchTerm.trim().toLowerCase();
      if (q) {
        const hay = `${r.fullName} ${r.officialEmployeeNumber} ${r.departmentRawName} ${r.branchName} ${r.mobile}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [evaluatedRows, deptFilter, statusFilter, searchTerm]);

  const totalPreviewPages = Math.max(
    1,
    Math.ceil(filteredPreviewRows.length / previewPageSize)
  );
  const paginatedPreviewRows = filteredPreviewRows.slice(
    (previewPage - 1) * previewPageSize,
    previewPage * previewPageSize
  );

  const filteredOutcomes = useMemo(() => {
    if (!report) return [];
    if (reportFilter === 'ALL') return report.outcomes;
    return report.outcomes.filter((o) => o.status === reportFilter);
  }, [report, reportFilter]);

  if (!open) return null;

  const resetAll = () => {
    setStep('UPLOAD');
    setRawText('');
    setFileName('');
    setSourceLabel('');
    setExpectedDeptCounts({});
    setRows([]);
    setSearchTerm('');
    setDeptFilter('ALL');
    setStatusFilter('ALL');
    setPreviewPage(1);
    setReport(null);
    setProgressPercent(0);
    setProgressMessage('');
  };

  const handleClose = () => {
    if (step === 'PROGRESS') return;
    resetAll();
    onClose();
  };

  const handleParseText = (textToParse: string, label: string, fName: string) => {
    const trimmed = textToParse.trim();
    if (!trimmed) {
      showToast('দয়া করে কর্মচারী তালিকার টেক্সট পেস্ট করুন অথবা ফাইল আপলোড করুন।', 'error');
      return;
    }
    const parsed = parsePayrollSheetText(trimmed);
    if (parsed.rows.length === 0) {
      showToast(
        'টেক্সট থেকে কোনো কর্মচারীর রেকর্ড শনাক্ত করা যায়নি। ফরম্যাট যাচাই করুন অথবা .xlsx/.csv আপলোড করুন।',
        'error'
      );
      return;
    }
    setRows(parsed.rows);
    setExpectedDeptCounts(parsed.expectedDeptCounts);
    setSourceLabel(label);
    setFileName(fName);
    setPreviewPage(1);
    setDeptFilter('ALL');
    setStatusFilter('ALL');
    setStep('PREVIEW');
    showToast(`${parsed.rows.length} জন কর্মচারীর তথ্য সফলভাবে পার্স করা হয়েছে।`);
  };

  const handleLoadNov2026Sheet = async () => {
    setParsing(true);
    try {
      const resp = await fetch(NOV_2026_ASSET_URL);
      if (!resp.ok) {
        throw new Error('নভেম্বর ২০২৬ ফাইলটি লোড করা যায়নি।');
      }
      const text = await resp.text();
      setRawText(text);
      handleParseText(
        text,
        'November 2026 Payroll Sheet (125 Employees)',
        'november_2026_salary_sheet.txt'
      );
    } catch (err: any) {
      showToast(err?.message || 'ফাইল লোড ব্যর্থ হয়েছে।', 'error');
    } finally {
      setParsing(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParsing(true);
    try {
      const result = await parseBulkImportFile(file);
      if (result.rows.length === 0) {
        showToast('আপলোডকৃত ফাইলে কোনো বৈধ কর্মচারী সারি পাওয়া যায়নি।', 'error');
        return;
      }
      setRows(result.rows);
      setExpectedDeptCounts(result.expectedDeptCounts);
      setSourceLabel(result.sourceLabel);
      setFileName(file.name);
      setPreviewPage(1);
      setDeptFilter('ALL');
      setStatusFilter('ALL');
      setStep('PREVIEW');
      showToast(`${file.name} থেকে ${result.rows.length} টি রেকর্ড পাওয়া গেছে।`);
    } catch (err: any) {
      showToast(err?.message || 'ফাইল পার্স করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const updateRowField = (
    rowId: string,
    field: keyof ParsedEmployeeRow,
    value: any
  ) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.rowId !== rowId) return r;
        const updated = { ...r, [field]: value };
        if (field === 'officialEmployeeNumber') {
          updated.hasOfficialEmployeeNumber = Boolean(String(value || '').trim());
        }
        const comp = computeProfileCompleteness({
          fullName: updated.fullName,
          mobile: updated.mobile,
          currentAddress: updated.currentAddress,
          permanentAddress: updated.permanentAddress,
          dateOfBirth: updated.dateOfBirth,
          nid: updated.nid,
          emergencyContact: updated.emergencyContact,
          joiningDate: updated.joiningDate,
          hasOfficialEmployeeNumber: updated.hasOfficialEmployeeNumber,
          officialEmployeeNumber: updated.officialEmployeeNumber,
        });
        updated.profileCompletionStatus = comp.status;
        updated.missingFields = comp.missingFields;
        return updated;
      })
    );
  };

  const setBulkDuplicateAction = (action: DuplicateResolutionAction) => {
    setRows((prev) =>
      prev.map((r) => {
        const evaluated = evaluatedRows.find((ev) => ev.rowId === r.rowId);
        if (
          evaluated &&
          (evaluated.duplicateStatus === 'EXACT_DUPLICATE' ||
            evaluated.duplicateStatus === 'SUSPICIOUS_DUPLICATE')
        ) {
          return { ...r, resolutionAction: action };
        }
        return r;
      })
    );
  };

  const executeImport = async (rowsToRun: ParsedEmployeeRow[]) => {
    setStep('PROGRESS');
    setProgressPercent(15);
    setProgressMessage(
      'বিভাগ ও পদবি যাচাই এবং Firestore Batch প্রস্তুত করা হচ্ছে...'
    );

    const timer = setInterval(() => {
      setProgressPercent((p) => (p < 85 ? p + 8 : p));
    }, 350);

    try {
      setProgressMessage(
        `${rowsToRun.length} টি রেকর্ড নিরাপদ Firestore WriteBatch-এর মাধ্যমে সংরক্ষণ করা হচ্ছে...`
      );
      const result: BulkImportExecutionResult = await employeeService.bulkImport(
        apiFetch,
        {
          rows: rowsToRun,
          saveHistoricalPayroll,
          salaryImportMode,
          sourceLabel: sourceLabel || 'Bulk Import',
          fileName: fileName || 'pasted_sheet',
        }
      );
      clearInterval(timer);
      setProgressPercent(100);
      setProgressMessage('ইমপোর্ট প্রক্রিয়া সম্পন্ন হয়েছে!');
      setReport(result);
      setStep('REPORT');
      onImportComplete();
      showToast(
        `ইমপোর্ট সম্পন্ন: ${result.createdCount} জন নতুন যুক্ত এবং ${result.mergedCount} জন মার্জ হয়েছে।`
      );
    } catch (err: any) {
      clearInterval(timer);
      showToast(err?.message || 'ইমপোর্ট সম্পন্ন করা যায়নি।', 'error');
      setStep('CONFIRM');
    }
  };

  const handleRetryFailed = () => {
    if (!report) return;
    const failedIds = new Set(
      report.outcomes.filter((o) => o.status === 'FAILED').map((o) => o.rowId)
    );
    const failedRows = evaluatedRows.filter((r) => failedIds.has(r.rowId));
    if (failedRows.length === 0) return;
    executeImport(failedRows);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/45 p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white border border-[#E5E7EB] rounded-xl w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E5E7EB] bg-[#FAF9F6] shrink-0">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[#1C1917]">
              একসঙ্গে কর্মচারী যোগ করুন (Bulk Employee Import)
            </h2>
            <p className="text-xs text-[#57534E] mt-0.5">
              সুপার অ্যাডমিন প্যানেল · অনুপস্থিত তথ্য ছাড়াই নিরাপদ প্রাথমিক প্রোফাইল তৈরি ও ধাপে ধাপে আপডেট
            </p>
          </div>
          <button
            onClick={handleClose}
            disabled={step === 'PROGRESS'}
            className="p-2 text-[#78716C] hover:text-[#1C1917] hover:bg-[#F5F4EF] rounded-lg disabled:opacity-40 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 6-Step Progress Bar */}
        <div className="px-5 py-3 border-b border-[#E5E7EB] bg-white overflow-x-auto shrink-0">
          <div className="flex items-center justify-between min-w-[640px] gap-2">
            {STEPS.map((st, idx) => {
              const currentIdx = STEPS.findIndex((s) => s.key === step);
              const isDone = idx < currentIdx || step === 'REPORT';
              const isActive = st.key === step;
              return (
                <React.Fragment key={st.key}>
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-6 h-6 rounded-md flex items-center justify-center text-xs font-mono-num font-bold ${
                        isActive
                          ? 'bg-[#14532D] text-white'
                          : isDone
                          ? 'bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0]'
                          : 'bg-[#F5F4EF] text-[#78716C] border border-[#E5E7EB]'
                      }`}
                    >
                      {isDone && !isActive ? <Check className="w-3.5 h-3.5" /> : st.num}
                    </span>
                    <span
                      className={`text-xs whitespace-nowrap ${
                        isActive
                          ? 'font-bold text-[#1C1917]'
                          : isDone
                          ? 'font-semibold text-[#15803D]'
                          : 'text-[#78716C]'
                      }`}
                    >
                      {st.label}
                    </span>
                  </div>
                  {idx < STEPS.length - 1 && (
                    <div className="flex-1 h-px bg-[#E5E7EB] min-w-[16px]" />
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* STEP 1: UPLOAD / PASTE */}
          {step === 'UPLOAD' && (
            <div className="space-y-5">
              {/* Quick 1-click November 2026 Sheet Loader */}
              <div className="bg-[#FAF9F6] border border-[#E5E7EB] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-[#1C1917]">
                    নভেম্বর ২০২৬ বেতন শিট (১২৫ জন কর্মচারী)
                  </h3>
                  <p className="text-xs text-[#57534E]">
                    আপলোডকৃত নভেম্বর ২০২৬ শিট থেকে ৭টি বিভাগের (দোকান ৬৫, গোডাউন ২৪, ক্লিনার ৩, অফিস ৮, টেকনিক্যাল ১৩, বাবুর্চি ৩, ড্রাইভার ৯) সকল কর্মচারীর নাম, শাখা, অফিসিয়াল নং ও মূল বেতন সরাসরি লোড করুন।
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleLoadNov2026Sheet}
                  disabled={parsing}
                  className="px-4 py-2.5 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                >
                  <FileText className="w-4 h-4" />
                  <span>{parsing ? 'লোড হচ্ছে...' : 'নভেম্বর ২০২৬ শিট লোড করুন'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* File Upload Zone */}
                <div className="border border-dashed border-[#D6D3D1] rounded-xl p-6 flex flex-col items-center justify-center text-center space-y-3 bg-white">
                  <div className="w-12 h-12 rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] flex items-center justify-center text-[#14532D]">
                    <FileSpreadsheet className="w-6 h-6" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-[#1C1917]">
                      Excel (.xlsx / .xls), CSV বা Text ফাইল আপলোড করুন
                    </h4>
                    <p className="text-xs text-[#57534E] mt-1">
                      সর্বোচ্চ নির্ভরযোগ্য কলাম ম্যাপিং · বাংলা ও ইংরেজি উভয় হেডার সমর্থিত
                    </p>
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv,.txt"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={parsing}
                      className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>ফাইল নির্বাচন করুন</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadBulkImportTemplateXlsx()}
                      className="px-3.5 py-2 text-xs font-medium text-[#1C1917] bg-[#F5F4EF] border border-[#D6D3D1] hover:bg-[#E5E7EB] rounded-lg flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>নমুনা .xlsx টেমপ্লেট</span>
                    </button>
                  </div>
                </div>

                {/* Paste Text Area */}
                <div className="border border-[#E5E7EB] rounded-xl p-4 space-y-3 bg-white">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-[#1C1917]">
                      অথবা সরাসরি টেক্সট / বেতন শিট পেস্ট করুন
                    </label>
                    {rawText && (
                      <button
                        type="button"
                        onClick={() => setRawText('')}
                        className="text-xs text-[#57534E] hover:text-[#1C1917] cursor-pointer"
                      >
                        পরিষ্কার করুন
                      </button>
                    )}
                  </div>
                  <textarea
                    value={rawText}
                    onChange={(e) => setRawText(e.target.value)}
                    rows={7}
                    placeholder="এখানে বিভাগ ও কর্মচারীর তালিকা পেস্ট করুন (যেমন: বিভাগ: দোকান ... 1. মহশীন -১ (নং 3) ...)"
                    className="w-full px-3 py-2 text-xs font-mono border border-[#D6D3D1] rounded-lg text-[#1C1917] focus:outline-none focus:ring-1 focus:ring-[#14532D]"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        handleParseText(rawText, 'Pasted Payroll Sheet', 'pasted_sheet.txt')
                      }
                      className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>টেক্সট বিশ্লেষণ ও প্রিভিউ করুন</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Import Policy Settings */}
              <div className="border border-[#E5E7EB] rounded-xl p-4 bg-[#FAF9F6] space-y-3">
                <h4 className="text-xs font-bold text-[#1C1917]">
                  ইমপোর্ট ও পে-রোল নিরাপত্তা সেটিংস (Payroll Protection)
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div>
                    <label className="block font-semibold text-[#1C1917] mb-1.5">
                      মূল বেতন (Basic Salary) সংরক্ষণ পদ্ধতি
                    </label>
                    <select
                      value={salaryImportMode}
                      onChange={(e) =>
                        setSalaryImportMode(e.target.value as SalaryImportMode)
                      }
                      className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg bg-white text-[#1C1917]"
                    >
                      <option value="PROVISIONAL_REFERENCE">
                        নভেম্বর ২০২৬ মূল বেতনকে রেফারেন্স হিসেবে রাখুন (যাচাই বাকি)
                      </option>
                      <option value="UNSET_ZERO">
                        বর্তমান বেতন ৳ ০ রাখুন (সুপার অ্যাডমিন পরে নির্ধারণ করবেন)
                      </option>
                    </select>
                    <p className="text-[11px] text-[#78716C] mt-1">
                      নভেম্বর ২০২৬ বোনাস (১৫০ টাকা), মোট দিন বা নাস্তা কর্তন কখনোই স্থায়ী বেতন নিয়ম হিসেবে সেট হবে না।
                    </p>
                  </div>

                  <div className="flex items-start gap-2.5 pt-1">
                    <input
                      id="saveHistPayroll"
                      type="checkbox"
                      checked={saveHistoricalPayroll}
                      onChange={(e) => setSaveHistoricalPayroll(e.target.checked)}
                      className="mt-1 rounded border-[#D6D3D1] text-[#14532D] focus:ring-[#14532D]"
                    />
                    <label htmlFor="saveHistPayroll" className="cursor-pointer space-y-1">
                      <span className="font-semibold text-[#1C1917] block">
                        নভেম্বর ২০২৬ হিসাবগুলো আলাদা Historical Payroll Record হিসেবে সংরক্ষণ করুন
                      </span>
                      <span className="text-[11px] text-[#57534E] block">
                        বর্তমান বেতন ক্যালকুলেশন ইঞ্জিন (শুক্রবার ওভারটাইম, নাস্তা ১৫% ছাড় ও অগ্রিম নিয়ম) সম্পূর্ণ অপরিবর্তিত থাকবে।
                      </span>
                    </label>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: PREVIEW & INLINE EDIT */}
          {step === 'PREVIEW' && (
            <div className="space-y-4">
              {/* Department Summary Strip */}
              <div className="border border-[#E5E7EB] rounded-xl p-4 bg-[#FAF9F6]">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div className="text-xs font-bold text-[#1C1917]">
                    বিভাগ অনুযায়ী পার্সকৃত কর্মচারী ({summary.totalRows} জন)
                  </div>
                  <div className="text-xs text-[#57534E] font-mono-num">
                    উৎস: {sourceLabel}
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                  {summary.departmentBreakdown.map((dept) => (
                    <button
                      key={dept.departmentName}
                      type="button"
                      onClick={() => {
                        setDeptFilter(
                          deptFilter === dept.departmentName ? 'ALL' : dept.departmentName
                        );
                        setPreviewPage(1);
                      }}
                      className={`text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                        deptFilter === dept.departmentName
                          ? 'border-[#14532D] bg-[#F0FDF4]'
                          : 'border-[#E5E7EB] bg-white hover:bg-[#FAF9F6]'
                      }`}
                    >
                      <div className="text-xs font-semibold text-[#1C1917] truncate">
                        {dept.departmentName}
                      </div>
                      <div className="text-sm font-mono-num font-bold text-[#14532D] mt-0.5">
                        {dept.parsedCount} জন
                        {dept.expectedCount !== undefined && (
                          <span className="text-[11px] font-normal text-[#78716C] ml-1">
                            / {dept.expectedCount}
                          </span>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Filter Toolbar */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="relative sm:col-span-2">
                  <Search className="w-4 h-4 text-[#78716C] absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => {
                      setSearchTerm(e.target.value);
                      setPreviewPage(1);
                    }}
                    placeholder="নাম, নং, বিভাগ বা শাখা দিয়ে খুঁজুন..."
                    className="w-full pl-9 pr-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white text-[#1C1917]"
                  />
                </div>
                <select
                  value={deptFilter}
                  onChange={(e) => {
                    setDeptFilter(e.target.value);
                    setPreviewPage(1);
                  }}
                  className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white text-[#1C1917]"
                >
                  <option value="ALL">সকল বিভাগ ({summary.totalRows})</option>
                  {summary.departmentBreakdown.map((d) => (
                    <option key={d.departmentName} value={d.departmentName}>
                      {d.departmentName} ({d.parsedCount})
                    </option>
                  ))}
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as any);
                    setPreviewPage(1);
                  }}
                  className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white text-[#1C1917]"
                >
                  <option value="ALL">সকল অবস্থা</option>
                  <option value="NEW">নতুন ({summary.validNewCount})</option>
                  <option value="DUPLICATE">
                    ডুপ্লিকেট ({summary.exactDuplicateCount + summary.suspiciousDuplicateCount})
                  </option>
                  <option value="INVALID">ত্রুটিপূর্ণ ({summary.invalidCount})</option>
                </select>
              </div>

              {/* Inline Editable Preview Table */}
              <div className="border border-[#E5E7EB] rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#FAF9F6] border-b border-[#E5E7EB] text-[#57534E]">
                      <tr>
                        <th className="py-2.5 px-3">#</th>
                        <th className="py-2.5 px-3">নাম (সম্পাদনাযোগ্য)</th>
                        <th className="py-2.5 px-3">অফিসিয়াল নং</th>
                        <th className="py-2.5 px-3">বিভাগ</th>
                        <th className="py-2.5 px-3">শাখা</th>
                        <th className="py-2.5 px-3">ধরন</th>
                        <th className="py-2.5 px-3 text-right">রেফারেন্স বেতন</th>
                        <th className="py-2.5 px-3">মোবাইল</th>
                        <th className="py-2.5 px-3">অবস্থা</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB]">
                      {paginatedPreviewRows.map((row) => (
                        <tr
                          key={row.rowId}
                          className={
                            row.duplicateStatus === 'INVALID'
                              ? 'bg-[#FEF2F2]/60'
                              : row.duplicateStatus !== 'NEW'
                              ? 'bg-[#FFFBEB]/60'
                              : 'hover:bg-[#FAF9F6]'
                          }
                        >
                          <td className="py-2 px-3 font-mono-num text-[#78716C]">
                            {row.rowNumber}
                          </td>
                          <td className="py-2 px-3 min-w-[170px]">
                            <input
                              type="text"
                              value={row.fullName}
                              onChange={(e) =>
                                updateRowField(row.rowId, 'fullName', e.target.value)
                              }
                              className="w-full px-2 py-1 border border-[#D6D3D1] rounded bg-white text-[#1C1917] font-medium"
                            />
                          </td>
                          <td className="py-2 px-3 w-24">
                            <input
                              type="text"
                              value={row.officialEmployeeNumber}
                              placeholder="নম্বর নেই"
                              onChange={(e) =>
                                updateRowField(
                                  row.rowId,
                                  'officialEmployeeNumber',
                                  e.target.value
                                )
                              }
                              className="w-full px-2 py-1 border border-[#D6D3D1] rounded bg-white text-[#1C1917] font-mono-num"
                            />
                          </td>
                          <td className="py-2 px-3 min-w-[110px]">
                            <input
                              type="text"
                              value={row.departmentRawName}
                              onChange={(e) =>
                                updateRowField(
                                  row.rowId,
                                  'departmentRawName',
                                  e.target.value
                                )
                              }
                              className="w-full px-2 py-1 border border-[#D6D3D1] rounded bg-white text-[#1C1917]"
                            />
                          </td>
                          <td className="py-2 px-3 w-24">
                            <input
                              type="text"
                              value={row.branchName}
                              placeholder="-"
                              onChange={(e) =>
                                updateRowField(row.rowId, 'branchName', e.target.value)
                              }
                              className="w-full px-2 py-1 border border-[#D6D3D1] rounded bg-white text-[#1C1917]"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <select
                              value={row.employmentType}
                              onChange={(e) =>
                                updateRowField(row.rowId, 'employmentType', e.target.value)
                              }
                              className="px-2 py-1 border border-[#D6D3D1] rounded bg-white text-[#1C1917]"
                            >
                              <option value="Full Time">Full Time</option>
                              <option value="Part Time">Part Time</option>
                              <option value="Contract">Contract</option>
                            </select>
                          </td>
                          <td className="py-2 px-3 w-28">
                            <input
                              type="number"
                              min="0"
                              value={row.basicSalary}
                              onChange={(e) =>
                                updateRowField(
                                  row.rowId,
                                  'basicSalary',
                                  Number(e.target.value) || 0
                                )
                              }
                              className="w-full px-2 py-1 border border-[#D6D3D1] rounded bg-white text-[#1C1917] text-right font-mono-num"
                            />
                          </td>
                          <td className="py-2 px-3 w-32">
                            <input
                              type="text"
                              value={row.mobile}
                              placeholder="পরে যোগ হবে"
                              onChange={(e) =>
                                updateRowField(row.rowId, 'mobile', e.target.value)
                              }
                              className="w-full px-2 py-1 border border-[#D6D3D1] rounded bg-white text-[#1C1917] font-mono-num"
                            />
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            {row.duplicateStatus === 'INVALID' ? (
                              <span className="text-[#B91C1C] font-semibold">
                                ত্রুটি: {row.validationErrors[0]}
                              </span>
                            ) : row.duplicateStatus !== 'NEW' ? (
                              <span className="text-[#B45309] font-semibold">
                                ডুপ্লিকেট সতর্কতা
                              </span>
                            ) : (
                              <span className="text-[#15803D] font-medium">
                                প্রস্তুত · {row.hasOfficialEmployeeNumber ? `নং ${row.officialEmployeeNumber}` : 'DB আইডি'}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                <div className="px-4 py-3 border-t border-[#E5E7EB] bg-[#FAF9F6] flex items-center justify-between text-xs text-[#57534E]">
                  <div>
                    প্রদর্শিত <span className="font-mono-num font-semibold text-[#1C1917]">{filteredPreviewRows.length}</span> টি সারির মধ্যে পৃষ্ঠা{' '}
                    <span className="font-mono-num">{previewPage}</span> /{' '}
                    <span className="font-mono-num">{totalPreviewPages}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={previewPage <= 1}
                      onClick={() => setPreviewPage((p) => p - 1)}
                      className="px-3 py-1 border border-[#D6D3D1] rounded bg-white hover:bg-[#F5F4EF] disabled:opacity-40 cursor-pointer"
                    >
                      পূর্ববর্তী
                    </button>
                    <button
                      type="button"
                      disabled={previewPage >= totalPreviewPages}
                      onClick={() => setPreviewPage((p) => p + 1)}
                      className="px-3 py-1 border border-[#D6D3D1] rounded bg-white hover:bg-[#F5F4EF] disabled:opacity-40 cursor-pointer"
                    >
                      পরবর্তী
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: VALIDATION & DUPLICATE RESOLUTION */}
          {step === 'VALIDATION' && (
            <div className="space-y-5">
              {/* Top Validation Metrics */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="border border-[#E5E7EB] rounded-lg p-4 bg-white">
                  <div className="text-xs text-[#78716C]">মোট সারি</div>
                  <div className="text-2xl font-bold font-mono-num text-[#1C1917] mt-1">
                    {summary.totalRows}
                  </div>
                </div>
                <div className="border border-[#E5E7EB] rounded-lg p-4 bg-white">
                  <div className="text-xs text-[#78716C]">বৈধ নতুন কর্মচারী</div>
                  <div className="text-2xl font-bold font-mono-num text-[#15803D] mt-1">
                    {summary.validNewCount}
                  </div>
                </div>
                <div className="border border-[#E5E7EB] rounded-lg p-4 bg-white">
                  <div className="text-xs text-[#78716C]">সম্ভাব্য ডুপ্লিকেট</div>
                  <div className="text-2xl font-bold font-mono-num text-[#B45309] mt-1">
                    {summary.exactDuplicateCount + summary.suspiciousDuplicateCount}
                  </div>
                </div>
                <div className="border border-[#E5E7EB] rounded-lg p-4 bg-white">
                  <div className="text-xs text-[#78716C]">বাতিলযোগ্য ত্রুটি</div>
                  <div className="text-2xl font-bold font-mono-num text-[#B91C1C] mt-1">
                    {summary.invalidCount}
                  </div>
                </div>
              </div>

              {/* Progressive Profile Info Banner */}
              <div className="border border-[#E5E7EB] rounded-lg p-4 bg-[#F5F4EF] text-xs text-[#57534E] flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-[#14532D] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-bold text-[#1C1917]">
                    আংশিক তথ্যসহ নিরাপদ ইমপোর্ট নিশ্চিত (Progressive Profile Completion)
                  </div>
                  <p>
                    <span className="font-mono-num font-semibold text-[#1C1917]">{summary.missingOptionalInfoCount}</span> জন কর্মচারীর মোবাইল নম্বর, ঠিকানা, জন্মতারিখ, NID, ছবি বা যোগদানের তারিখ বর্তমানে নেই। কোনো ভুয়া বা অনুমানকৃত তথ্য যুক্ত না করেই এগুলো খালি রাখা হবে এবং প্রোফাইলে{' '}
                    <strong className="text-[#1C1917]">অসম্পূর্ণ তথ্য</strong> হিসেবে দেখানো হবে—পরবর্তীতে যেকোনো সময় সম্পাদনা করা যাবে।
                  </p>
                </div>
              </div>

              {/* Duplicate Resolution Table (Only if duplicates exist) */}
              {summary.exactDuplicateCount + summary.suspiciousDuplicateCount > 0 ? (
                <div className="border border-[#FDE68A] rounded-lg overflow-hidden bg-white">
                  <div className="px-4 py-3 bg-[#FFFBEB] border-b border-[#FDE68A] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#B45309]">
                      <AlertTriangle className="w-4 h-4 text-[#B45309]" />
                      <span>
                        ডুপ্লিকেট / অনুরূপ রেকর্ড শনাক্ত হয়েছে — সুপার অ্যাডমিন সিদ্ধান্ত নির্বাচন করুন
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setBulkDuplicateAction('SKIP')}
                        className="px-2.5 py-1 text-xs font-semibold border border-[#FDE68A] bg-white hover:bg-[#FFFBEB] rounded text-[#B45309] cursor-pointer"
                      >
                        সবগুলো Skip করুন
                      </button>
                      <button
                        type="button"
                        onClick={() => setBulkDuplicateAction('MERGE_MISSING_ONLY')}
                        className="px-2.5 py-1 text-xs font-semibold border border-[#BBF7D0] bg-[#F0FDF4] hover:bg-[#DCFCE7] rounded text-[#14532D] cursor-pointer"
                      >
                        সবগুলোতে শুধু খালি তথ্য Merge করুন
                      </button>
                    </div>
                  </div>
                  <div className="overflow-x-auto max-h-72 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#FAF9F6] border-b border-[#E5E7EB] text-[#57534E] sticky top-0">
                        <tr>
                          <th className="py-2 px-3 font-semibold">সারি</th>
                          <th className="py-2 px-3 font-semibold">নাম ও বিভাগ</th>
                          <th className="py-2 px-3 font-semibold">শনাক্তকৃত কারণ</th>
                          <th className="py-2 px-3 font-semibold">অ্যাকশন</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5E7EB]">
                        {evaluatedRows
                          .filter(
                            (r) =>
                              r.duplicateStatus === 'EXACT_DUPLICATE' ||
                              r.duplicateStatus === 'SUSPICIOUS_DUPLICATE'
                          )
                          .map((r) => (
                            <tr key={r.rowId}>
                              <td className="py-2 px-3 font-mono-num text-[#57534E]">#{r.rowNumber}</td>
                              <td className="py-2 px-3">
                                <div className="font-semibold text-[#1C1917]">{r.fullName}</div>
                                <div className="text-[11px] text-[#78716C]">
                                  {r.departmentRawName} ·{' '}
                                  {r.hasOfficialEmployeeNumber
                                    ? `নং ${r.officialEmployeeNumber}`
                                    : 'নম্বর নেই'}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-[#B45309]">{r.duplicateReason}</td>
                              <td className="py-2 px-3">
                                <select
                                  value={r.resolutionAction}
                                  onChange={(e) =>
                                    updateRowField(
                                      r.rowId,
                                      'resolutionAction',
                                      e.target.value as DuplicateResolutionAction
                                    )
                                  }
                                  className="px-2.5 py-1.5 border border-[#D6D3D1] rounded bg-white text-[#1C1917] font-medium focus:outline-none focus:border-[#14532D]"
                                >
                                  <option value="SKIP">স্কিপ করুন (Skip)</option>
                                  {r.existingMatch && (
                                    <option value="MERGE_MISSING_ONLY">
                                      শুধু খালি তথ্য Merge করুন
                                    </option>
                                  )}
                                  <option value="CREATE_NEW">নতুন কর্মচারী হিসেবে যোগ করুন</option>
                                </select>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="border border-[#BBF7D0] rounded-lg p-4 bg-[#F0FDF4] text-xs text-[#14532D] flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                  <span>
                    কোনো ডুপ্লিকেট বা বিদ্যমান কর্মচারীর সাথে সংঘর্ষ পাওয়া যায়নি। সকল নতুন রেকর্ড নিরাপদে ইমপোর্ট করা যাবে।
                  </span>
                </div>
              )}

              {/* Invalid rows if any */}
              {summary.invalidCount > 0 && (
                <div className="border border-[#FECACA] rounded-lg p-4 bg-[#FEF2F2] space-y-2">
                  <div className="text-xs font-bold text-[#B91C1C]">
                    ত্রুটিপূর্ণ সারি ({summary.invalidCount} টি — এগুলো ইমপোর্ট হবে না, পূর্ববর্তী ধাপে ঠিক করতে পারেন)
                  </div>
                  <div className="text-xs text-[#B91C1C] space-y-1">
                    {evaluatedRows
                      .filter((r) => r.duplicateStatus === 'INVALID')
                      .slice(0, 8)
                      .map((r) => (
                        <div key={r.rowId}>
                          সারি #{r.rowNumber}: {r.fullName || '(নাম নেই)'} — {r.validationErrors.join(', ')}
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 4: CONFIRMATION */}
          {step === 'CONFIRM' && (
            <div className="space-y-5">
              <div className="border border-[#E5E7EB] rounded-lg p-5 bg-[#FAF9F6] space-y-4">
                <div className="flex items-center gap-2.5">
                  <Users className="w-5 h-5 text-[#14532D]" />
                  <h3 className="text-sm font-bold text-[#1C1917]">
                    চূড়ান্ত ইমপোর্ট সারসংক্ষেপ (Confirmation Summary)
                  </h3>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div className="bg-white border border-[#E5E7EB] rounded-lg p-3">
                    <div className="text-xs text-[#78716C]">বর্তমান কর্মচারী (Pre-import)</div>
                    <div className="text-xl font-bold font-mono-num text-[#1C1917] mt-1">
                      {preImportCount} জন
                    </div>
                  </div>
                  <div className="bg-white border border-[#E5E7EB] rounded-lg p-3">
                    <div className="text-xs text-[#78716C]">নতুন যুক্ত হবে</div>
                    <div className="text-xl font-bold font-mono-num text-[#15803D] mt-1">
                      + {actionCounts.createNew} জন
                    </div>
                  </div>
                  <div className="bg-white border border-[#E5E7EB] rounded-lg p-3">
                    <div className="text-xs text-[#78716C]">মার্জ / স্কিপ</div>
                    <div className="text-xl font-bold font-mono-num text-[#57534E] mt-1">
                      {actionCounts.merge} মার্জ · {actionCounts.skip} স্কিপ
                    </div>
                  </div>
                  <div className="bg-white border border-[#E5E7EB] rounded-lg p-3">
                    <div className="text-xs text-[#78716C]">সম্ভাব্য মোট (Post-import)</div>
                    <div className="text-xl font-bold font-mono-num text-[#1C1917] mt-1">
                      {preImportCount + actionCounts.createNew} জন
                    </div>
                  </div>
                </div>

                <div className="border-t border-[#E5E7EB] pt-3 text-xs text-[#57534E] space-y-1.5">
                  <div>
                    <strong className="text-[#1C1917]">বেতন সংরক্ষণ:</strong>{' '}
                    {salaryImportMode === 'PROVISIONAL_REFERENCE'
                      ? 'শিটের মূল বেতনকে রেফারেন্স (অযাচাইকৃত) হিসেবে রাখা হবে; মাসিক বোনাস ৳ ০ থাকবে।'
                      : 'বর্তমান মূল বেতন ৳ ০ রাখা হবে এবং পরে সুপার অ্যাডমিন নির্ধারণ করবেন।'}
                  </div>
                  <div>
                    <strong className="text-[#1C1917]">নভেম্বর ২০২৬ পে-রোল:</strong>{' '}
                    {saveHistoricalPayroll
                      ? 'আলাদা Historical Payroll Records কালেকশনে সংরক্ষিত হবে; চলমান বেতন ইঞ্জিন সম্পূর্ণ অপরিবর্তিত থাকবে।'
                      : 'ঐতিহাসিক পে-রোল স্ন্যাপশট সংরক্ষণ করা হবে না।'}
                  </div>
                  <div>
                    <strong className="text-[#1C1917]">বায়োমেট্রিক প্রস্তুতি:</strong> সকল নতুন কর্মচারীর Biometric User ID খালি থাকবে এবং Face/Fingerprint স্ট্যাটাস Unenrolled হিসেবে তৈরি হবে।
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 5: PROGRESS */}
          {step === 'PROGRESS' && (
            <div className="py-14 px-6 max-w-lg mx-auto text-center space-y-4">
              <RefreshCw className="w-10 h-10 text-[#14532D] animate-spin mx-auto" />
              <h3 className="text-base font-bold text-[#1C1917]">
                ফায়ারস্টোর ডাটাবেজে সংরক্ষণ চলছে...
              </h3>
              <p className="text-xs text-[#57534E]">{progressMessage}</p>
              <div className="w-full h-2.5 bg-[#F5F4EF] border border-[#E5E7EB] rounded-md overflow-hidden">
                <div
                  className="h-full bg-[#14532D] transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <div className="text-xs font-mono-num font-bold text-[#14532D]">
                {progressPercent}%
              </div>
            </div>
          )}

          {/* STEP 6: REPORT */}
          {step === 'REPORT' && report && (
            <div className="space-y-5">
              <div className="border border-[#BBF7D0] bg-[#F0FDF4] rounded-lg p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-[#15803D]" />
                    <h3 className="text-sm font-bold text-[#1C1917]">
                      ইমপোর্ট ফলাফল রিপোর্ট (Batch: <span className="font-mono-num">{report.batchId}</span>)
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => downloadImportOutcomeCsv(report.outcomes)}
                      className="px-3 py-1.5 text-xs font-medium bg-white border border-[#D6D3D1] hover:bg-[#F5F4EF] text-[#1C1917] rounded-lg flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>রিপোর্ট CSV ডাউনলোড</span>
                    </button>
                    {report.failedCount > 0 && (
                      <button
                        type="button"
                        onClick={handleRetryFailed}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-[#B91C1C] hover:bg-[#991B1B] rounded-lg flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>ব্যর্থ রেকর্ড পুনরায় চেষ্টা করুন ({report.failedCount})</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div className="bg-white border border-[#E5E7EB] rounded-lg p-3">
                    <div className="text-xs text-[#78716C]">নতুন তৈরি</div>
                    <div className="text-lg font-bold font-mono-num text-[#15803D]">
                      {report.createdCount} জন
                    </div>
                  </div>
                  <div className="bg-white border border-[#E5E7EB] rounded-lg p-3">
                    <div className="text-xs text-[#78716C]">মার্জ সম্পন্ন</div>
                    <div className="text-lg font-bold font-mono-num text-[#14532D]">
                      {report.mergedCount} জন
                    </div>
                  </div>
                  <div className="bg-white border border-[#E5E7EB] rounded-lg p-3">
                    <div className="text-xs text-[#78716C]">স্কিপকৃত</div>
                    <div className="text-lg font-bold font-mono-num text-[#B45309]">
                      {report.skippedCount} জন
                    </div>
                  </div>
                  <div className="bg-white border border-[#E5E7EB] rounded-lg p-3">
                    <div className="text-xs text-[#78716C]">ব্যর্থ</div>
                    <div className="text-lg font-bold font-mono-num text-[#B91C1C]">
                      {report.failedCount} জন
                    </div>
                  </div>
                  <div className="bg-white border border-[#E5E7EB] rounded-lg p-3">
                    <div className="text-xs text-[#78716C]">মোট কর্মচারী (আগে → পরে)</div>
                    <div className="text-lg font-bold font-mono-num text-[#1C1917]">
                      {report.preImportEmployeeCount} → {report.postImportEmployeeCount}
                    </div>
                  </div>
                </div>

                {report.createdDepartments.length > 0 && (
                  <div className="text-xs text-[#57534E]">
                    নতুন সংযুক্ত বিভাগ:{' '}
                    <span className="font-semibold text-[#1C1917]">
                      {report.createdDepartments.join(', ')}
                    </span>
                  </div>
                )}
              </div>

              {/* Filter & Outcomes Table */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {(['ALL', 'CREATED', 'MERGED', 'SKIPPED', 'FAILED'] as const).map(
                  (f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setReportFilter(f)}
                      className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer transition-colors ${
                        reportFilter === f
                          ? 'bg-[#14532D] text-white'
                          : 'bg-[#F5F4EF] border border-[#E5E7EB] text-[#57534E] hover:bg-[#E5E7EB]/60'
                      }`}
                    >
                      {f === 'ALL'
                        ? `সকল (${report.outcomes.length})`
                        : f === 'CREATED'
                        ? `তৈরি (${report.createdCount})`
                        : f === 'MERGED'
                        ? `মার্জ (${report.mergedCount})`
                        : f === 'SKIPPED'
                        ? `স্কিপ (${report.skippedCount})`
                        : `ব্যর্থ (${report.failedCount})`}
                    </button>
                  )
                )}
              </div>

              <div className="border border-[#E5E7EB] rounded-lg overflow-hidden max-h-64 overflow-y-auto bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAF9F6] border-b border-[#E5E7EB] text-[#57534E] sticky top-0">
                    <tr>
                      <th className="py-2 px-3 font-semibold">সারি</th>
                      <th className="py-2 px-3 font-semibold">নাম</th>
                      <th className="py-2 px-3 font-semibold">বিভাগ</th>
                      <th className="py-2 px-3 font-semibold">অফিসিয়াল নং</th>
                      <th className="py-2 px-3 font-semibold">সিস্টেম DB আইডি</th>
                      <th className="py-2 px-3 font-semibold">ফলাফল</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {filteredOutcomes.map((o) => (
                      <tr key={o.rowId} className="hover:bg-[#FAF9F6]">
                        <td className="py-2 px-3 font-mono-num text-[#57534E]">#{o.rowNumber}</td>
                        <td className="py-2 px-3 font-semibold text-[#1C1917]">
                          {o.fullName}
                        </td>
                        <td className="py-2 px-3 text-[#57534E]">
                          {o.departmentRawName}
                        </td>
                        <td className="py-2 px-3 font-mono-num text-[#57534E]">
                          {o.officialEmployeeNumber
                            ? `নং ${o.officialEmployeeNumber}`
                            : 'নম্বর নেই'}
                        </td>
                        <td className="py-2 px-3 font-mono-num text-[#78716C]">
                          {o.systemEmployeeId || '-'}
                        </td>
                        <td className="py-2 px-3">
                          <span
                            className={`font-semibold ${
                              o.status === 'CREATED'
                                ? 'text-[#15803D]'
                                : o.status === 'MERGED'
                                ? 'text-[#14532D]'
                                : o.status === 'SKIPPED'
                                ? 'text-[#B45309]'
                                : 'text-[#B91C1C]'
                            }`}
                          >
                            {o.status}
                            {o.errorMessage ? ` · ${o.errorMessage}` : ''}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-[#E5E7EB] bg-[#FAF9F6] flex items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-[#78716C]">
            {step === 'PREVIEW' && (
              <span>
                যেকোনো ঘরে ক্লিক করে নাম, নং, বিভাগ, শাখা বা বেতন সরাসরি সম্পাদনা করুন
              </span>
            )}
            {step === 'CONFIRM' && (
              <span>
                নিশ্চিত করলে শুধুমাত্র বৈধ নতুন ও মার্জ রেকর্ড ফায়ারস্টোরে সংরক্ষিত হবে
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            {step === 'UPLOAD' && (
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 text-xs font-medium text-[#57534E] bg-white border border-[#D6D3D1] hover:bg-[#F5F4EF] rounded-lg cursor-pointer"
              >
                বন্ধ করুন
              </button>
            )}

            {step === 'PREVIEW' && (
              <>
                <button
                  type="button"
                  onClick={() => setStep('UPLOAD')}
                  className="px-4 py-2 text-xs font-medium text-[#57534E] bg-white border border-[#D6D3D1] hover:bg-[#F5F4EF] rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>পিছনে যান</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStep('VALIDATION')}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <span>ভ্যালিডেশন ও ডুপ্লিকেট দেখুন</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </>
            )}

            {step === 'VALIDATION' && (
              <>
                <button
                  type="button"
                  onClick={() => setStep('PREVIEW')}
                  className="px-4 py-2 text-xs font-medium text-[#57534E] bg-white border border-[#D6D3D1] hover:bg-[#F5F4EF] rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>প্রিভিউতে ফিরুন</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStep('CONFIRM')}
                  disabled={actionCounts.createNew + actionCounts.merge === 0}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                >
                  <span>নিশ্চিতকরণ ধাপে যান</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </>
            )}

            {step === 'CONFIRM' && (
              <>
                <button
                  type="button"
                  onClick={() => setStep('VALIDATION')}
                  className="px-4 py-2 text-xs font-medium text-[#57534E] bg-white border border-[#D6D3D1] hover:bg-[#F5F4EF] rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>পিছনে যান</span>
                </button>
                <button
                  type="button"
                  onClick={() => executeImport(evaluatedRows)}
                  disabled={actionCounts.createNew + actionCounts.merge === 0}
                  className="px-5 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>
                    ইমপোর্ট শুরু করুন ({actionCounts.createNew + actionCounts.merge} জন)
                  </span>
                </button>
              </>
            )}

            {step === 'REPORT' && (
              <button
                type="button"
                onClick={handleClose}
                className="px-5 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg cursor-pointer"
              >
                সম্পন্ন ও তালিকা দেখুন
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
