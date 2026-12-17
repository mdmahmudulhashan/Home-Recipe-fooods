import React, { useEffect, useMemo, useState } from 'react';
import { X, CheckCircle2, AlertTriangle, RefreshCw, ShieldCheck } from 'lucide-react';
import { employeeService, ApiFetcher } from '../services/firebaseServices.ts';

interface BulkFridayPolicyModalProps {
  open: boolean;
  onClose: () => void;
  employeesList: any[];
  departmentsList: any[];
  apiFetch: ApiFetcher;
  onComplete: () => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

function isDriverDepartmentName(name: string): boolean {
  const n = String(name || '').trim().toLowerCase();
  return n === 'ড্রাইভার' || n === 'driver' || n.includes('ড্রাইভার') || n.includes('driver');
}

export const BulkFridayPolicyModal: React.FC<BulkFridayPolicyModalProps> = ({
  open,
  onClose,
  employeesList,
  departmentsList,
  apiFetch,
  onComplete,
  showToast,
}) => {
  const [deptPolicyMap, setDeptPolicyMap] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<any>(null);

  const deptStats = useMemo(() => {
    const map = new Map<
      number,
      {
        departmentId: number;
        departmentName: string;
        total: number;
        yes: number;
        no: number;
        unassigned: number;
      }
    >();

    for (const d of departmentsList) {
      map.set(Number(d.id), {
        departmentId: Number(d.id),
        departmentName: d.name,
        total: 0,
        yes: 0,
        no: 0,
        unassigned: 0,
      });
    }

    for (const emp of employeesList) {
      const deptId = Number(emp.departmentId || 0);
      const deptName = emp.departmentName || emp.departmentRawName || 'অনির্ধারিত';
      if (!map.has(deptId)) {
        map.set(deptId, {
          departmentId: deptId,
          departmentName: deptName,
          total: 0,
          yes: 0,
          no: 0,
          unassigned: 0,
        });
      }
      const entry = map.get(deptId)!;
      entry.total++;
      if (emp.fridayBonusEligible === true) entry.yes++;
      else if (emp.fridayBonusEligible === false) entry.no++;
      else entry.unassigned++;
    }

    return Array.from(map.values()).filter((d) => d.total > 0);
  }, [employeesList, departmentsList]);

  useEffect(() => {
    if (!open) return;
    const defaults: Record<string, boolean> = {};
    for (const d of deptStats) {
      defaults[String(d.departmentId)] = !isDriverDepartmentName(d.departmentName);
    }
    setDeptPolicyMap(defaults);
    setResult(null);
  }, [open, deptStats]);

  if (!open) return null;

  const totalEmployees = employeesList.length;
  const currentYes = employeesList.filter((e) => e.fridayBonusEligible === true).length;
  const currentNo = employeesList.filter((e) => e.fridayBonusEligible === false).length;
  const currentUnassigned = totalEmployees - currentYes - currentNo;

  const runBulkUpdate = async (onlyDocIds?: string[]) => {
    setSubmitting(true);
    try {
      const res = await employeeService.bulkUpdateFridayPolicy(apiFetch, {
        departmentPolicies: deptPolicyMap,
        onlyDocIds,
      });
      setResult(res);
      if (res.failedCount === 0) {
        showToast(
          `মোট ${res.updatedCount} জন কর্মচারীর Friday Bonus Policy সফলভাবে আপডেট করা হয়েছে।`,
          'success'
        );
      } else {
        showToast(
          `${res.updatedCount} জন আপডেট হয়েছে, ${res.failedCount} জন ব্যর্থ হয়েছে।`,
          'error'
        );
      }
      onComplete();
      window.dispatchEvent(new CustomEvent('hr-employee-updated'));
    } catch (err: any) {
      showToast(err.message || 'বাল্ক পলিসি আপডেট করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/50 p-4 overflow-y-auto">
      <div className="bg-white border border-[#E5E7EB] rounded-xl max-w-3xl w-full shadow-xl overflow-hidden my-6">
        <div className="flex items-center justify-between px-6 py-4 bg-[#14532D] text-white">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5" />
            <div>
              <h3 className="text-sm font-bold">
                বিভাগভিত্তিক Friday Bonus Policy বাল্ক আপডেট
              </h3>
              <p className="text-[11px] text-emerald-100/85">
                শুধুমাত্র Friday Bonus Policy আপডেট হবে; বেতন, নাম, বিভাগ বা পুরোনো স্ন্যাপশট অপরিবর্তিত থাকবে
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 text-emerald-100 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto text-xs">
          {/* Current Status Overview */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg">
              <div className="text-[11px] text-[#57534E]">মোট কর্মচারী</div>
              <div className="text-lg font-bold font-mono-num text-[#1C1917] mt-0.5">
                {totalEmployees} জন
              </div>
            </div>
            <div className="p-3 bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg">
              <div className="text-[11px] text-[#14532D]">বর্তমান নীতি: হ্যাঁ</div>
              <div className="text-lg font-bold font-mono-num text-[#14532D] mt-0.5">
                {currentYes} জন
              </div>
            </div>
            <div className="p-3 bg-[#FAF9F6] border border-[#D6D3D1] rounded-lg">
              <div className="text-[11px] text-[#57534E]">বর্তমান নীতি: না</div>
              <div className="text-lg font-bold font-mono-num text-[#1C1917] mt-0.5">
                {currentNo} জন
              </div>
            </div>
            <div
              className={`p-3 rounded-lg border ${
                currentUnassigned === 0
                  ? 'bg-[#F0FDF4] border-[#BBF7D0]'
                  : 'bg-[#FFFBEB] border-[#FDE68A]'
              }`}
            >
              <div
                className={`text-[11px] ${
                  currentUnassigned === 0 ? 'text-[#14532D]' : 'text-[#B45309]'
                }`}
              >
                অনির্ধারিত (Unassigned)
              </div>
              <div
                className={`text-lg font-bold font-mono-num mt-0.5 ${
                  currentUnassigned === 0 ? 'text-[#14532D]' : 'text-[#B45309]'
                }`}
              >
                {currentUnassigned} জন
              </div>
            </div>
          </div>

          {/* Department Policy Mapping Table */}
          <div className="border border-[#E5E7EB] rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#F5F4EF] border-b border-[#E5E7EB] text-[#57534E] font-semibold">
                <tr>
                  <th className="py-2.5 px-3">বিভাগ</th>
                  <th className="py-2.5 px-3 text-right">কর্মচারী</th>
                  <th className="py-2.5 px-3 text-center">বর্তমান (হ্যাঁ / না / বাকি)</th>
                  <th className="py-2.5 px-3 text-right">নির্ধারিত নীতি</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {deptStats.map((d) => {
                  const targetYes = deptPolicyMap[String(d.departmentId)] !== false;
                  return (
                    <tr key={d.departmentId} className="hover:bg-[#FAF9F6]">
                      <td className="py-2.5 px-3 font-semibold text-[#1C1917]">
                        {d.departmentName}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num">
                        {d.total} জন
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono-num text-[11px] text-[#57534E]">
                        <span className="text-[#15803D] font-semibold">{d.yes}</span> /{' '}
                        <span className="text-[#1C1917] font-semibold">{d.no}</span> /{' '}
                        <span className={d.unassigned > 0 ? 'text-[#B45309] font-bold' : ''}>
                          {d.unassigned}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setDeptPolicyMap((prev) => ({
                                ...prev,
                                [String(d.departmentId)]: true,
                              }))
                            }
                            className={`px-2.5 py-1 rounded border font-semibold ${
                              targetYes
                                ? 'bg-[#14532D] border-[#14532D] text-white'
                                : 'bg-white border-[#D6D3D1] text-[#1C1917]'
                            }`}
                          >
                            হ্যাঁ
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeptPolicyMap((prev) => ({
                                ...prev,
                                [String(d.departmentId)]: false,
                              }))
                            }
                            className={`px-2.5 py-1 rounded border font-semibold ${
                              !targetYes
                                ? 'bg-[#1C1917] border-[#1C1917] text-white'
                                : 'bg-white border-[#D6D3D1] text-[#1C1917]'
                            }`}
                          >
                            না
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Result / Error Report */}
          {result && (
            <div
              className={`border rounded-lg p-4 space-y-3 ${
                result.failedCount === 0
                  ? 'bg-[#F0FDF4] border-[#BBF7D0]'
                  : 'bg-[#FEF2F2] border-[#FECACA]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-sm">
                  {result.failedCount === 0 ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-[#15803D]" />
                      <span className="text-[#14532D]">
                        বাল্ক আপডেট সফল হয়েছে ({result.updatedCount} জন আপডেট)
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="w-4 h-4 text-[#B91C1C]" />
                      <span className="text-[#B91C1C]">
                        আংশিক ত্রুটি: {result.updatedCount} সফল, {result.failedCount} ব্যর্থ
                      </span>
                    </>
                  )}
                </div>

                {result.failedCount > 0 && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() =>
                      runBulkUpdate(result.failures.map((f: any) => f.docId))
                    }
                    className="px-3 py-1.5 bg-[#B91C1C] hover:bg-[#991B1B] text-white font-semibold rounded-md flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>ব্যর্থগুলো পুনরায় চেষ্টা করুন</span>
                  </button>
                )}
              </div>

              {result.summary && (
                <div className="text-[11px] font-mono-num text-[#1C1917]">
                  মোট: {result.summary.totalEmployees} জন · হ্যাঁ:{' '}
                  {result.summary.yesCount} জন · না: {result.summary.noCount} জন · অনির্ধারিত:{' '}
                  {result.summary.unassignedCount} জন
                </div>
              )}

              {Array.isArray(result.failures) && result.failures.length > 0 && (
                <div className="bg-white border border-[#FECACA] rounded p-2.5 max-h-40 overflow-y-auto space-y-1 text-[11px]">
                  {result.failures.map((f: any) => (
                    <div key={f.docId} className="text-[#B91C1C]">
                      · {f.fullName} ({f.employeeId}): {f.error}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-6 py-4 bg-[#FAF9F6] border-t border-[#E5E7EB] flex items-center justify-between gap-3 text-xs">
          <span className="text-[#57534E]">
            প্রতিটি কর্মচারীর প্রোফাইল থেকে পরবর্তীতে যেকোনো সময় হ্যাঁ/না পরিবর্তন করা যাবে।
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-white hover:bg-[#F5F4EF] border border-[#D6D3D1] text-[#1C1917] font-medium rounded-lg"
            >
              বন্ধ করুন
            </button>
            <button
              type="button"
              disabled={submitting || totalEmployees === 0}
              onClick={() => runBulkUpdate()}
              className="px-4 py-2 bg-[#14532D] hover:bg-[#0F3F22] text-white font-semibold rounded-lg disabled:opacity-50"
            >
              {submitting ? 'আপডেট হচ্ছে...' : 'ফায়ারবেসে বাল্ক আপডেট করুন'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
