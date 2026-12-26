import React, { useEffect, useState } from 'react';
import { X, Printer, CheckCircle, Clock, FileText } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { employeeService } from '../services/firebaseServices.ts';
import { formatTaka, getMonthLabel } from '../utils/formatters.ts';
import { getDhakaTodayYMD } from '../shared/dhakaCalendar.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface FinalSettlementSlipModalProps {
  employee: any;
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

export const FinalSettlementSlipModal: React.FC<FinalSettlementSlipModalProps> = ({
  employee,
  open,
  onClose,
  onSuccess,
  showToast,
}) => {
  const { apiFetch } = useAuth();
  const { language } = useLanguage();
  const [profileData, setProfileData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [settling, setSettling] = useState(false);
  const [confirmSettleOpen, setConfirmSettleOpen] = useState(false);

  const loadProfile = async () => {
    if (!employee?.id) return;
    setLoading(true);
    try {
      const res = await employeeService.getProfile(apiFetch, employee.id);
      setProfileData(res);
    } catch (err: any) {
      showToast(err.message || 'কর্মচারীর নিষ্পত্তির তথ্য লোড করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && employee?.id) {
      loadProfile();
    }
  }, [open, employee?.id]);

  if (!open || !employee) return null;

  const emp = profileData?.employee || employee;
  const calc = profileData?.currentMonthCalculation;
  const isSettled = Boolean(emp.finalSalarySettled);

  const executeSettle = async () => {
    setConfirmSettleOpen(false);
    setSettling(true);
    try {
      await employeeService.settleFinalSalary(apiFetch, emp.id);
      showToast(`${emp.fullName}-এর চূড়ান্ত বেতন সফলভাবে নিষ্পন্ন হিসেবে চিহ্নিত করা হয়েছে।`, 'success');
      await loadProfile();
      if (onSuccess) onSuccess();
    } catch (err: any) {
      showToast(err.message || 'নিষ্পত্তি চিহ্নিত করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setSettling(false);
    }
  };

  const handlePrint = () => {
    const existing = document.getElementById('settlement-print-style');
    if (existing) existing.remove();
    const styleEl = document.createElement('style');
    styleEl.id = 'settlement-print-style';
    styleEl.innerHTML = `@page { size: A4 portrait; margin: 12mm 15mm; }`;
    document.head.appendChild(styleEl);

    const onAfterPrint = () => {
      styleEl.remove();
      window.removeEventListener('afterprint', onAfterPrint);
    };
    window.addEventListener('afterprint', onAfterPrint);

    window.print();
  };

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/45 p-4 overflow-y-auto no-print">
        <div className="bg-white border border-[#E5E7EB] rounded-lg max-w-4xl w-full max-h-[94vh] flex flex-col overflow-hidden">
          {/* Modal Top Bar */}
          <div className="flex items-center justify-between px-6 py-4 bg-[#14532D] text-white">
            <div>
              <h3 className="text-base font-bold flex items-center gap-2">
                <FileText className="w-5 h-5 text-white/90" />
                <span>কর্মচারী অব্যাহতিপত্র ও চূড়ান্ত বেতন নিষ্পত্তি রসিদ</span>
              </h3>
              <p className="text-xs text-white/75">
                Final Salary Settlement Voucher & Official Release Record
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              {!isSettled && (
                <button
                  onClick={() => setConfirmSettleOpen(true)}
                  disabled={settling || loading}
                  className="px-3.5 py-1.5 bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle className="w-4 h-4" />
                  <span>{settling ? 'সংরক্ষণ...' : 'নিষ্পত্তি সম্পন্ন চিহ্নিত করুন'}</span>
                </button>
              )}
              <button
                onClick={handlePrint}
                className="px-3.5 py-1.5 bg-white text-[#14532D] hover:bg-[#FAF9F6] text-xs font-bold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>প্রিন্ট / PDF ডাউনলোড</span>
              </button>
              <button
                onClick={onClose}
                className="p-1.5 text-white/75 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Printable Settlement Voucher Body */}
          <div className="p-6 sm:p-8 overflow-y-auto bg-[#FAF9F6] flex-1">
            {loading ? (
              <div className="p-16 text-center text-sm text-[#57534E] bg-white border border-[#E5E7EB] rounded-lg">
                চূড়ান্ত বেতন নিষ্পত্তির বিবরণ লোড হচ্ছে...
              </div>
            ) : (
              <div
                id="settlement-voucher-print-area"
                className="bg-white p-8 sm:p-10 rounded-lg border border-[#D6D3D1] max-w-3xl mx-auto space-y-6 text-[#1C1917] text-xs"
              >
                {/* Company Header */}
                <div className="text-center border-b-2 border-[#1C1917] pb-5">
                  <h1 className="text-2xl font-bold tracking-tight text-[#1C1917]">হোম রেসিপি ফুডস্</h1>
                  <p className="text-xs text-[#57534E] mt-0.5">
                    মাইজদী রোড, চট্টগ্রাম, বাংলাদেশ · ফোন: +880 1800-000000
                  </p>
                  <div className="mt-3 inline-block px-4 py-1.5 bg-[#FAF9F6] border border-[#1C1917] rounded-md text-xs font-bold text-[#1C1917] tracking-wide uppercase">
                    চূড়ান্ত বেতন নিষ্পত্তি ও অব্যাহতিপত্র (Final Settlement Voucher)
                  </div>
                </div>

                {/* Status Banner */}
                <div className="flex flex-wrap items-center justify-between p-3 rounded-lg border border-[#E5E7EB] text-xs gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[#57534E]">নিষ্পত্তির অবস্থা:</span>
                    {isSettled ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-bold bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0]">
                        <CheckCircle className="w-3.5 h-3.5" />
                        <span>চূড়ান্ত বেতন নিষ্পন্ন (SETTLED)</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-bold bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]">
                        <Clock className="w-3.5 h-3.5" />
                        <span>চূড়ান্ত বেতন বকেয়া (PENDING SETTLEMENT)</span>
                      </span>
                    )}
                  </div>
                  <div className="text-[#57534E] font-mono-num text-[11px]">
                    তারিখ: {getDhakaTodayYMD()}
                  </div>
                </div>

                {/* Employee Bio Details Table */}
                <div className="border border-[#D6D3D1] rounded-lg overflow-hidden">
                  <div className="bg-[#FAF9F6] px-4 py-2 font-bold text-[#1C1917] border-b border-[#D6D3D1]">
                    কর্মচারীর পরিচিতি ও অব্যাহতি বিবরণ
                  </div>
                  <div className="p-4 grid grid-cols-2 sm:grid-cols-3 gap-y-3 gap-x-4">
                    <div>
                      <span className="text-[#78716C] block text-[10px]">কর্মচারীর নাম:</span>
                      <strong className="text-[#1C1917] text-sm">{emp.fullName}</strong>
                    </div>
                    <div>
                      <span className="text-[#78716C] block text-[10px]">Employee ID:</span>
                      <strong className="font-mono-num text-[#1C1917]">{emp.employeeCode}</strong>
                    </div>
                    <div>
                      <span className="text-[#78716C] block text-[10px]">বিভাগ ও পদবি:</span>
                      <span className="text-[#1C1917] font-medium">
                        {emp.departmentName} · {emp.designationName}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#78716C] block text-[10px]">যোগদানের তারিখ:</span>
                      <span className="font-mono-num text-[#1C1917]">{emp.joiningDate || '-'}</span>
                    </div>
                    <div>
                      <span className="text-[#78716C] block text-[10px]">শেষ কর্মদিবস (Termination Date):</span>
                      <strong className="font-mono-num text-[#B91C1C]">
                        {emp.terminationDate || emp.lastWorkingDay || '-'}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[#78716C] block text-[10px]">অব্যাহতির ধরন:</span>
                      <span className="font-semibold text-[#1C1917]">
                        {emp.terminationType || 'চাকরি থেকে অব্যাহতি'}
                      </span>
                    </div>
                    <div className="col-span-2 sm:col-span-3 pt-2 border-t border-[#E5E7EB]">
                      <span className="text-[#78716C] block text-[10px]">অব্যাহতির কারণ:</span>
                      <p className="text-[#1C1917] italic mt-0.5">
                        {emp.terminationReason || 'নিয়মিত অব্যাহতি প্রক্রিয়া'}
                      </p>
                    </div>
                    {emp.terminationNotes && (
                      <div className="col-span-2 sm:col-span-3">
                        <span className="text-[#78716C] block text-[10px]">অতিরিক্ত মন্তব্য:</span>
                        <p className="text-[#57534E] mt-0.5">{emp.terminationNotes}</p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Financial Settlement Breakdown */}
                <div className="border border-[#D6D3D1] rounded-lg overflow-hidden">
                  <div className="bg-[#FAF9F6] px-4 py-2 font-bold text-[#1C1917] border-b border-[#D6D3D1] flex justify-between items-center">
                    <span>চূড়ান্ত বেতন হিসাব বিবরণী (Final Salary Breakdown)</span>
                    {calc && (
                      <span className="text-[11px] font-normal text-[#57534E] font-mono-num">
                        মাস: {getMonthLabel(calc.month, language)} {calc.year}
                      </span>
                    )}
                  </div>
                  <table className="w-full text-left border-collapse">
                    <tbody>
                      <tr className="border-b border-[#E5E7EB]">
                        <td className="py-2.5 px-4 text-[#57534E]">মূল বেতন (Monthly Basic Salary)</td>
                        <td className="py-2.5 px-4 text-right font-mono-num font-medium">
                          {formatTaka(calc?.basicSalary || emp.basicSalary)}
                        </td>
                      </tr>
                      <tr className="border-b border-[#E5E7EB] bg-[#FAF9F6]/50">
                        <td className="py-2.5 px-4 text-[#57534E]">দৈনিক বেতন হার (Daily Salary = Basic/30)</td>
                        <td className="py-2.5 px-4 text-right font-mono-num">
                          {formatTaka(calc?.dailySalary || Math.round((emp.basicSalary / 30) * 100) / 100)}
                        </td>
                      </tr>
                      <tr className="border-b border-[#E5E7EB]">
                        <td className="py-2.5 px-4 text-[#57534E]">
                          শেষ কর্মদিবস পর্যন্ত মোট কর্মদিবস (Payable Days)
                          <span className="block text-[10px] text-[#78716C]">
                            (নিয়মিত দিন: {calc?.regularPaidDays ?? '-'} দিন + শুক্রবার ওভারটাইম: {calc?.fridayOvertimeDays ?? 0} দিন)
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num font-bold text-[#1C1917]">
                          {calc?.totalDays ?? '-'} দিন
                        </td>
                      </tr>
                      <tr className="border-b border-[#E5E7EB] bg-[#FAF9F6]/50">
                        <td className="py-2.5 px-4 text-[#57534E]">মাসিক বোনাস (প্রযোজ্য ক্ষেত্রে)</td>
                        <td className="py-2.5 px-4 text-right font-mono-num">
                          {formatTaka(calc?.monthlyBonus || 0)}
                        </td>
                      </tr>
                      <tr className="border-b border-[#E5E7EB] font-semibold bg-[#F0FDF4]">
                        <td className="py-2.5 px-4 text-[#14532D]">
                          মোট প্রদেয় বেতন (Gross Payable Salary)
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num text-[#14532D]">
                          {formatTaka(calc?.grossSalary || 0)}
                        </td>
                      </tr>
                      <tr className="border-b border-[#E5E7EB] text-[#B91C1C]">
                        <td className="py-2.5 px-4">কর্তন: অগ্রিম টাকা (Advance Deductions)</td>
                        <td className="py-2.5 px-4 text-right font-mono-num font-semibold">
                          - {formatTaka(calc?.totalAdvance || 0)}
                        </td>
                      </tr>
                      <tr className="border-b border-[#D6D3D1] text-[#B91C1C]">
                        <td className="py-2.5 px-4">কর্তন: নাস্তা ক্রয় (Snack Deductions)</td>
                        <td className="py-2.5 px-4 text-right font-mono-num font-semibold">
                          - {formatTaka(calc?.totalSnack || 0)}
                        </td>
                      </tr>
                      <tr className="bg-[#14532D] text-white font-bold text-sm">
                        <td className="py-3 px-4">সর্বমোট চূড়ান্ত পাওনা বেতন (Net Settlement Amount)</td>
                        <td className="py-3 px-4 text-right font-mono-num text-white text-base">
                          {formatTaka(calc?.payableSalary || 0)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Settlement Agreement Note */}
                <div className="p-3.5 bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg text-[11px] text-[#57534E] leading-relaxed">
                  আমি নিশ্চিত করছি যে, হোম রেসিপি ফুডস্ থেকে আমার শেষ কর্মদিবস পর্যন্ত সমস্ত অর্জিত বেতন, ওভারটাইম এবং যাবতীয় পাওনাদি যথাযথ হিসাবপূর্বক চূড়ান্তভাবে নিষ্পত্তি করা হয়েছে।
                </div>

                {/* Official Signature Lines */}
                <div className="grid grid-cols-3 gap-6 pt-16 text-center text-xs">
                  <div>
                    <div className="border-t border-[#1C1917] pt-2 font-semibold text-[#1C1917]">
                      কর্মচারীর স্বাক্ষর
                    </div>
                    <span className="text-[10px] text-[#78716C]">তারিখ: ____________</span>
                  </div>
                  <div>
                    <div className="border-t border-[#1C1917] pt-2 font-semibold text-[#1C1917]">
                      হিসাব ও বেতন প্রস্তুতকারী
                    </div>
                    <span className="text-[10px] text-[#78716C]">HR & Accounts Dept</span>
                  </div>
                  <div>
                    <div className="border-t border-[#1C1917] pt-2 font-semibold text-[#1C1917]">
                      ব্যবস্থাপনা পরিচালক / Admin
                    </div>
                    <span className="text-[10px] text-[#78716C]">হোম রেসিপি ফুডস্</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmSettleOpen}
        title="চূড়ান্ত বেতন নিষ্পত্তি নিশ্চিতকরণ"
        message={`আপনি কি নিশ্চিতভাবে ${emp.fullName}-এর চূড়ান্ত বেতন নিষ্পত্তি সম্পন্ন হিসেবে চিহ্নিত করতে চান?`}
        confirmLabel="হ্যাঁ, নিষ্পত্তি নিশ্চিত করুন"
        loading={settling}
        onConfirm={executeSettle}
        onCancel={() => {
          if (!settling) setConfirmSettleOpen(false);
        }}
      />
    </>
  );
};
