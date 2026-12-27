import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Download,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Search,
  Lock,
  ArrowRight,
  Database,
} from 'lucide-react';
import {
  OfficialNumberIntegrityReport,
  OfficialNumberMigrationPreview,
} from '../shared/employeeNumber.ts';
import { officialNumberService } from '../services/firebaseServices.ts';

interface OfficialNumberMigrationModalProps {
  open: boolean;
  onClose: () => void;
  apiFetch: <T = any>(path: string, options?: RequestInit) => Promise<T>;
  onComplete: () => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

export const OfficialNumberMigrationModal: React.FC<OfficialNumberMigrationModalProps> = ({
  open,
  onClose,
  apiFetch,
  onComplete,
  showToast,
}) => {
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<OfficialNumberMigrationPreview | null>(null);
  const [integrity, setIntegrity] = useState<OfficialNumberIntegrityReport | null>(null);
  const [backupDownloaded, setBackupDownloaded] = useState(false);
  const [backupDownloading, setBackupDownloading] = useState(false);
  const [confirmedCheck, setConfirmedCheck] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<{
    processed: number;
    total: number;
    updatedEmployees: number;
    failedCount: number;
  } | null>(null);
  const [partialFailures, setPartialFailures] = useState<
    Array<{ docId: string; employeeName: string; canonicalNumber: string; reason: string }>
  >([]);

  const loadAll = async () => {
    setLoading(true);
    setError('');
    try {
      const [prevData, verifyData] = await Promise.all([
        officialNumberService.getPreview(apiFetch),
        officialNumberService.verifyIntegrity(apiFetch),
      ]);
      setPreview(prevData);
      setIntegrity(verifyData);
    } catch (err: any) {
      setError(err?.message || 'তথ্য লোড করতে সমস্যা হয়েছে।');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      setBackupDownloaded(false);
      setConfirmedCheck(false);
      setSearch('');
      loadAll();
    }
  }, [open]);

  const filteredRows = useMemo(() => {
    if (!preview) return [];
    const q = search.trim().toLowerCase();
    if (!q) return preview.rows;
    return preview.rows.filter(
      (r) =>
        r.fullName.toLowerCase().includes(q) ||
        r.docId.toLowerCase().includes(q) ||
        r.oldEmployeeId.toLowerCase().includes(q) ||
        r.oldOfficialEmployeeNumber.toLowerCase().includes(q) ||
        r.newCanonicalNumber.toLowerCase().includes(q) ||
        r.departmentName.toLowerCase().includes(q)
    );
  }, [preview, search]);

  if (!open) return null;

  const handleDownloadBackup = async () => {
    setBackupDownloading(true);
    setError('');
    try {
      const backupObj = await officialNumberService.exportBackup(apiFetch);
      const blob = new Blob([JSON.stringify(backupObj, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      a.href = url;
      a.download = `HRF_Employees_Backup_${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setBackupDownloaded(true);
      showToast('ব্যাকআপ JSON ফাইল সফলভাবে ডাউনলোড হয়েছে।', 'success');
    } catch (err: any) {
      const msg = err?.message || 'ব্যাকআপ ডাউনলোড করতে সমস্যা হয়েছে।';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setBackupDownloading(false);
    }
  };

  const handleExecuteMigration = async () => {
    if (!preview || preview.hasBlockingConflict) return;
    if (!backupDownloaded) {
      showToast('মাইগ্রেশনের আগে অবশ্যই সম্পূর্ণ ব্যাকআপ ডাউনলোড করুন।', 'error');
      return;
    }
    if (!confirmedCheck) {
      showToast('মাইগ্রেশন চালানোর আগে নিশ্চিতকরণ বক্সে টিক দিন।', 'error');
      return;
    }
    setMigrating(true);
    setError('');
    setPartialFailures([]);
    setProgress({ processed: 0, total: preview.toMigrateCount || preview.rows.length, updatedEmployees: 0, failedCount: 0 });
    try {
      const res = await officialNumberService.executeMigration(
        apiFetch,
        preview.rows.map((r) => ({
          docId: r.docId,
          newCanonicalNumber: r.newCanonicalNumber,
        })),
        (p) => setProgress(p)
      );
      if (res.failedCount > 0) {
        setPartialFailures(res.failures || []);
        const msg = `আংশিক সম্পন্ন: ${res.updatedEmployees} জন আপডেট হয়েছে, ${res.failedCount} জন ব্যর্থ হয়েছে।`;
        setError(msg);
        showToast(msg, 'error');
      } else {
        showToast(
          `মাইগ্রেশন সম্পন্ন: ${res.updatedEmployees} জন আপডেট, পরবর্তী স্থায়ী নম্বর ${res.nextOfficialNumber}`,
          'success'
        );
      }
      setConfirmedCheck(false);
      await loadAll();
      onComplete();
    } catch (err: any) {
      const msg = err?.message || 'মাইগ্রেশন সম্পন্ন করতে সমস্যা হয়েছে।';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setMigrating(false);
      setProgress(null);
    }
  };

  const canMigrate =
    Boolean(preview) &&
    !preview!.hasBlockingConflict &&
    preview!.totalEmployees > 0 &&
    backupDownloaded &&
    confirmedCheck &&
    !migrating &&
    (preview!.toMigrateCount > 0 || !integrity?.counterExists);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/50 p-4 overflow-y-auto">
      <div className="bg-white border border-[#E5E7EB] rounded-lg max-w-6xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E5E7EB] bg-[#FAF9F6]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#14532D] text-white flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#1C1917]">
                স্থায়ী কর্মচারী নম্বর সিস্টেম (HRF00100) — মাইগ্রেশন ও যাচাইকরণ
              </h3>
              <p className="text-[11px] text-[#57534E]">
                শুধুমাত্র সুপার অ্যাডমিন · রেজিস্ট্রেশন ক্রম অনুযায়ী এককালীন ইউনিফাইড সিরিয়াল বরাদ্দ
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadAll}
              disabled={loading || migrating}
              className="px-2.5 py-1.5 text-xs font-semibold text-[#1C1917] bg-white border border-[#D6D3D1] rounded-md hover:bg-[#F5F4EF] flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>রিফ্রেশ</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-[#57534E] hover:text-[#1C1917] rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 text-xs">
          {error && (
            <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-lg flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Status & Integrity Cards */}
          {integrity && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-lg border border-[#E5E7EB] bg-[#FAF9F6]">
                <div className="text-[11px] text-[#57534E]">মোট কর্মচারী</div>
                <div className="text-lg font-bold font-mono-num text-[#1C1917]">
                  {integrity.totalEmployees}
                </div>
                <div className="text-[10px] text-[#57534E]">
                  ইউনিফাইড: {integrity.canonicalCount} · বাকি: {integrity.nonCanonicalCount}
                </div>
              </div>
              <div className="p-3 rounded-lg border border-[#E5E7EB] bg-[#FAF9F6]">
                <div className="text-[11px] text-[#57534E]">রেজিস্ট্রি এন্ট্রি</div>
                <div className="text-lg font-bold font-mono-num text-[#1C1917]">
                  {integrity.registryCount}
                </div>
                <div className="text-[10px] text-[#57534E]">
                  সক্রিয়: {integrity.activeRegistryCount} · ডিলিট সংরক্ষিত: {integrity.deletedRegistryCount}
                </div>
              </div>
              <div className="p-3 rounded-lg border border-[#E5E7EB] bg-[#FAF9F6]">
                <div className="text-[11px] text-[#57534E]">পরবর্তী স্বয়ংক্রিয় নম্বর</div>
                <div className="text-lg font-bold font-mono-num text-[#14532D]">
                  {integrity.nextOfficialNumber || (preview ? `HRF${String(preview.proposedNextSerial).padStart(5, '0')}` : '—')}
                </div>
                <div className="text-[10px] text-[#57534E]">
                  {integrity.counterExists ? `কাউন্টার: ${integrity.lastSerialNumber}` : 'কাউন্টার এখনো তৈরি হয়নি'}
                </div>
              </div>
              <div
                className={`p-3 rounded-lg border ${
                  integrity.healthy
                    ? 'border-[#BBF7D0] bg-[#F0FDF4]'
                    : 'border-[#FDE68A] bg-[#FFFBEB]'
                }`}
              >
                <div className="text-[11px] text-[#57534E]">সিস্টেম অবস্থা</div>
                <div
                  className={`text-sm font-bold flex items-center gap-1.5 mt-1 ${
                    integrity.healthy ? 'text-[#15803D]' : 'text-[#B45309]'
                  }`}
                >
                  {integrity.healthy ? (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>সম্পূর্ণ সুস্থ ও লকড</span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="w-4 h-4" />
                      <span>মাইগ্রেশন প্রয়োজন</span>
                    </>
                  )}
                </div>
                <div className="text-[10px] text-[#57534E] mt-0.5">
                  ডুপ্লিকেট: {integrity.duplicateCount} · মিসিং রেজিস্ট্রি: {integrity.missingRegistryCount}
                </div>
              </div>
            </div>
          )}

          {/* Reliability / Warning Banner */}
          {preview && (preview.missingCreatedAtCount > 0 || preview.tiedTimestampCount > 0) && (
            <div className="p-3 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] text-[#92400E] space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>রেজিস্ট্রেশন ক্রম যাচাই সতর্কতা</span>
              </div>
              {preview.missingCreatedAtCount > 0 && (
                <p>
                  • <strong className="font-mono-num">{preview.missingCreatedAtCount}</strong> জন কর্মচারীর <code className="font-mono-num">createdAt</code> টাইমস্ট্যাম্প পাওয়া যায়নি; তাদের জন্য ডকুমেন্ট আইডি (<code className="font-mono-num">docId</code>) অনুযায়ী স্থির ক্রম ব্যবহার করা হয়েছে।
                </p>
              )}
              {preview.tiedTimestampCount > 0 && (
                <p>
                  • <strong className="font-mono-num">{preview.tiedTimestampCount}</strong> জন কর্মচারীর একই <code className="font-mono-num">createdAt</code> সময় রয়েছে (সম্ভবত বাল্ক ইম্পোর্ট); তাদের ক্ষেত্রে ডকুমেন্ট আইডি (<code className="font-mono-num">docId</code>) ক্রম দিয়ে স্থির সিরিয়াল সাজানো হয়েছে।
                </p>
              )}
              <p className="text-[11px]">
                অনুগ্রহ করে নিচের টেবিলটি ভালোভাবে যাচাই করে নিন। মাইগ্রেশন সম্পন্ন হলে স্থায়ী নম্বর আর পরিবর্তন করা যাবে না।
              </p>
            </div>
          )}

          {preview && preview.conflicts.length > 0 && (
            <div className="p-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] space-y-1">
              <div className="font-bold">ব্লকিং কনফ্লিক্ট পাওয়া গেছে:</div>
              {preview.conflicts.map((c, i) => (
                <div key={i}>• {c}</div>
              ))}
            </div>
          )}

          {/* Step 1: Backup + Step 2: Confirmation Actions */}
          <div className="p-4 rounded-lg border border-[#E5E7EB] bg-[#FAF9F6] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="font-bold text-[#1C1917] flex items-center gap-1.5">
                <Database className="w-4 h-4 text-[#14532D]" />
                <span>ধাপ ১: সম্পূর্ণ JSON ব্যাকআপ ডাউনলোড করুন</span>
              </div>
              <p className="text-[11px] text-[#57534E]">
                প্রস্তাবিত রেঞ্জ: <strong className="font-mono-num text-[#1C1917]">{preview?.proposedRangeLabel || '—'}</strong> · আপডেট প্রয়োজন: <strong className="font-mono-num text-[#1C1917]">{preview?.toMigrateCount ?? 0}</strong> জন
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleDownloadBackup}
                disabled={backupDownloading || loading}
                className={`px-4 py-2 text-xs font-semibold rounded-lg flex items-center gap-1.5 border transition-colors ${
                  backupDownloaded
                    ? 'bg-[#F0FDF4] border-[#86EFAC] text-[#15803D]'
                    : 'bg-white border-[#14532D] text-[#14532D] hover:bg-[#F0FDF4]'
                }`}
              >
                {backupDownloaded ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                <span>
                  {backupDownloading
                    ? 'ব্যাকআপ তৈরি হচ্ছে...'
                    : backupDownloaded
                    ? 'ব্যাকআপ ডাউনলোড সম্পন্ন'
                    : 'সম্পূর্ণ JSON ব্যাকআপ ডাউনলোড'}
                </span>
              </button>
            </div>
          </div>

          {/* Step 2: Migration Preview Table */}
          <div className="border border-[#E5E7EB] rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 bg-[#F5F4EF] border-b border-[#E5E7EB] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="font-bold text-[#1C1917]">
                ধাপ ২: মাইগ্রেশন প্রিভিউ (রেজিস্ট্রেশন ক্রম অনুযায়ী — মোট {filteredRows.length} জন)
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-[#78716C] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="নাম, docId বা নম্বর খুঁজুন..."
                  className="w-full pl-8 pr-2.5 py-1.5 bg-white border border-[#D6D3D1] rounded-md text-xs"
                />
              </div>
            </div>
            <div className="max-h-80 overflow-y-auto overflow-x-auto">
              <table className="w-full min-w-[760px] text-left border-collapse">
                <thead className="bg-[#FAF9F6] sticky top-0 border-b border-[#E5E7EB] text-[11px] font-semibold text-[#57534E]">
                  <tr>
                    <th className="py-2 px-3">#</th>
                    <th className="py-2 px-3">Doc ID</th>
                    <th className="py-2 px-3">কর্মচারীর নাম</th>
                    <th className="py-2 px-3">বিভাগ</th>
                    <th className="py-2 px-3">Created At (উৎস)</th>
                    <th className="py-2 px-3">পুরানো ID / নং</th>
                    <th className="py-2 px-3">নতুন স্থায়ী নম্বর</th>
                    <th className="py-2 px-3">অবস্থা</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB] text-[11px]">
                  {loading && !preview ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-[#57534E]">
                        মাইগ্রেশন প্রিভিউ লোড হচ্ছে...
                      </td>
                    </tr>
                  ) : filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-[#57534E]">
                        কোনো কর্মচারী পাওয়া যায়নি।
                      </td>
                    </tr>
                  ) : (
                    filteredRows.map((row) => (
                      <tr
                        key={row.docId}
                        className={
                          row.conflictWarning
                            ? 'bg-[#FEF2F2]'
                            : row.hasTimestampTie
                            ? 'bg-[#FFFBEB]/40'
                            : 'hover:bg-[#FAF9F6]'
                        }
                      >
                        <td className="py-1.5 px-3 font-mono-num text-[#57534E]">
                          {row.serialIndex}
                        </td>
                        <td className="py-1.5 px-3 font-mono-num text-[#57534E] whitespace-nowrap">
                          {row.docId}
                        </td>
                        <td className="py-1.5 px-3 font-semibold text-[#1C1917] whitespace-nowrap">
                          {row.fullName}
                        </td>
                        <td className="py-1.5 px-3 text-[#57534E] whitespace-nowrap">
                          {row.departmentName || '—'}
                        </td>
                        <td className="py-1.5 px-3 font-mono-num text-[#57534E] whitespace-nowrap">
                          <div>{row.createdAtDisplay}</div>
                          <div className="text-[10px] text-[#78716C]">
                            {row.orderSource === 'createdAt'
                              ? row.hasTimestampTie
                                ? 'createdAt (tie → docId)'
                                : 'createdAt'
                              : 'docId fallback'}
                          </div>
                        </td>
                        <td className="py-1.5 px-3 font-mono-num text-[#57534E] whitespace-nowrap">
                          {row.oldEmployeeId || '—'}
                          {row.oldOfficialEmployeeNumber &&
                          row.oldOfficialEmployeeNumber !== row.oldEmployeeId
                            ? ` / নং ${row.oldOfficialEmployeeNumber}`
                            : ''}
                        </td>
                        <td className="py-1.5 px-3 font-mono-num font-bold text-[#14532D] whitespace-nowrap">
                          <span className="inline-flex items-center gap-1">
                            <ArrowRight className="w-3 h-3 text-[#78716C]" />
                            {row.newCanonicalNumber}
                          </span>
                        </td>
                        <td className="py-1.5 px-3 whitespace-nowrap">
                          {row.conflictWarning ? (
                            <span className="text-[#B91C1C] font-semibold">
                              {row.conflictWarning}
                            </span>
                          ) : row.alreadyMigrated ? (
                            <span className="text-[#15803D] font-semibold">ইউনিফাইড</span>
                          ) : (
                            <span className="text-[#B45309] font-semibold">আপডেট হবে</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Step 3: Confirmation & Execute */}
          <div className="p-4 rounded-lg border border-[#E5E7EB] bg-white space-y-3">
            {error && (
              <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-lg flex items-start gap-2 text-xs">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="break-words">{error}</span>
              </div>
            )}

            {partialFailures.length > 0 && (
              <div className="p-2.5 bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] rounded-lg text-[11px] max-h-36 overflow-y-auto space-y-1">
                <div className="font-bold">ব্যর্থ ডকুমেন্টের তালিকা ({partialFailures.length}):</div>
                {partialFailures.map((f) => (
                  <div key={f.docId} className="break-words">
                    • <span className="font-mono-num">{f.docId}</span> ({f.employeeName} → {f.canonicalNumber}): {f.reason}
                  </div>
                ))}
              </div>
            )}

            {migrating && progress && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#14532D]">
                  <span>
                    মাইগ্রেশন চলছে... ({progress.processed} / {progress.total || preview?.totalEmployees || 0})
                  </span>
                  <span className="font-mono-num">
                    আপডেট: {progress.updatedEmployees}
                    {progress.failedCount > 0 ? ` · ব্যর্থ: ${progress.failedCount}` : ''}
                  </span>
                </div>
                <div className="w-full h-2 bg-[#E5E7EB] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#14532D] transition-all duration-200"
                    style={{
                      width: `${Math.min(
                        100,
                        progress.total > 0
                          ? Math.round((progress.processed / progress.total) * 100)
                          : 10
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}

            <label className="flex items-start gap-2.5 cursor-pointer text-[#1C1917]">
              <input
                type="checkbox"
                checked={confirmedCheck}
                onChange={(e) => setConfirmedCheck(e.target.checked)}
                disabled={!backupDownloaded || migrating}
                className="mt-0.5"
              />
              <span className="text-xs leading-relaxed">
                আমি উপরের সম্পূর্ণ <strong>{preview?.totalEmployees ?? 0}</strong> জন কর্মচারীর রেজিস্ট্রেশন ক্রম ও নতুন স্থায়ী নম্বর (<strong>{preview?.proposedRangeLabel || '—'}</strong>) যাচাই করেছি এবং ব্যাকআপ ডাউনলোড করেছি। আমি বুঝতে পারছি যে মাইগ্রেশনের পর কোনো কর্মচারীর নম্বর পরিবর্তন বা পুনঃব্যবহার করা যাবে না।
              </span>
            </label>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                disabled={migrating}
                className="px-4 py-2 text-xs font-semibold text-[#57534E] bg-[#FAF9F6] border border-[#D6D3D1] rounded-lg hover:bg-[#F5F4EF]"
              >
                বন্ধ করুন
              </button>
              <button
                type="button"
                onClick={handleExecuteMigration}
                disabled={!canMigrate}
                className="px-5 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>
                  {migrating && progress
                    ? `মাইগ্রেশন চলছে... (${progress.processed}/${progress.total})`
                    : migrating
                    ? 'মাইগ্রেশন চলছে...'
                    : integrity?.healthy
                    ? 'ইতিমধ্যেই সম্পন্ন'
                    : 'স্থায়ী নম্বর মাইগ্রেশন নিশ্চিত করুন'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
