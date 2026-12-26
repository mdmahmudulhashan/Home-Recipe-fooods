import React, { useEffect, useRef, useState } from 'react';
import { Printer } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { BENGALI_MONTHS, formatTaka, getMonthLabel } from '../utils/formatters.ts';
import {
  getDhakaNowParts,
  getMonthCalendarSummary,
  getSelectableYears,
} from '../shared/dhakaCalendar.ts';
import { MonthlyCalendarSummaryCard } from '../components/MonthlyCalendarSummaryCard.tsx';
import { reportService } from '../services/firebaseServices.ts';
import { hasPermission } from '../shared/permissions.ts';

interface ReportsViewProps {
  onSelectEmployee: (id: number) => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  onSelectEmployee,
  showToast,
}) => {
  const { apiFetch, user } = useAuth();
  const { language } = useLanguage();
  const canPrintOrPdf =
    hasPermission(user, 'reports', 'print') || hasPermission(user, 'reports', 'pdf_export');
  const canViewProfile = hasPermission(user, 'employee_profile', 'view');
  const dhakaNow = getDhakaNowParts();
  const [month, setMonth] = useState(dhakaNow.month);
  const [year, setYear] = useState(dhakaNow.year);
  const [reportTab, setReportTab] = useState<'department' | 'monthly' | 'employee'>(
    'department'
  );
  const [selectedDeptId, setSelectedDeptId] = useState('ALL');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const fetchSeqRef = useRef(0);

  const calendarSummary = getMonthCalendarSummary(year, month);

  const loadReports = (targetYear = year, targetMonth = month) => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    reportService
      .getReports(apiFetch, targetYear, targetMonth)
      .then((res) => {
        if (seq === fetchSeqRef.current) setData(res);
      })
      .catch((err) => {
        if (seq === fetchSeqRef.current) showToast(err.message, 'error');
      })
      .finally(() => {
        if (seq === fetchSeqRef.current) setLoading(false);
      });
  };

  useEffect(() => {
    loadReports(year, month);
  }, [year, month, apiFetch]);

  useEffect(() => {
    const onUpdated = () => loadReports(year, month);
    window.addEventListener('hr-employee-updated', onUpdated);
    return () => window.removeEventListener('hr-employee-updated', onUpdated);
  }, [year, month]);

  const isSynced = Boolean(data) && Number(data.year) === year && Number(data.month) === month;
  const summary = isSynced ? data?.overallSummary || {} : {};
  const deptReports = isSynced ? data?.departmentReports || [] : [];
  const empCalcs = (isSynced ? data?.employeeCalculations || [] : []).filter((e: any) =>
    selectedDeptId === 'ALL' ? true : String(e.departmentId) === selectedDeptId
  );

  return (
    <div className="space-y-6">
      {/* Filter & Tab Header */}
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-5 space-y-4 no-print">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-[#1C1917]">
              আর্থিক ও উপস্থিতি রিপোর্ট
            </h2>
          </div>
          {canPrintOrPdf && (
            <button
              onClick={() => window.print()}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto"
            >
              <Printer className="w-4 h-4" />
              <span>রিপোর্ট প্রিন্ট / PDF</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F5F4EF] border border-[#E5E7EB] rounded-lg">
            <button
              onClick={() => setReportTab('department')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                reportTab === 'department'
                  ? 'bg-white text-[#14532D] font-semibold border border-[#E5E7EB]'
                  : 'text-[#57534E] hover:text-[#1C1917]'
              }`}
            >
              বিভাগভিত্তিক রিপোর্ট
            </button>
            <button
              onClick={() => setReportTab('monthly')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                reportTab === 'monthly'
                  ? 'bg-white text-[#14532D] font-semibold border border-[#E5E7EB]'
                  : 'text-[#57534E] hover:text-[#1C1917]'
              }`}
            >
              মাসিক সার্বিক রিপোর্ট
            </button>
            <button
              onClick={() => setReportTab('employee')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                reportTab === 'employee'
                  ? 'bg-white text-[#14532D] font-semibold border border-[#E5E7EB]'
                  : 'text-[#57534E] hover:text-[#1C1917]'
              }`}
            >
              কর্মচারীভিত্তিক রিপোর্ট
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
              className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white text-[#1C1917]"
            >
              {BENGALI_MONTHS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>

            <select
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white text-[#1C1917] font-mono-num"
            >
              {getSelectableYears(year).map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>

            {reportTab !== 'department' && (
              <select
                value={selectedDeptId}
                onChange={(e) => setSelectedDeptId(e.target.value)}
                className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white text-[#1C1917]"
              >
                <option value="ALL">সকল বিভাগ</option>
                {deptReports.map((d: any) => (
                  <option key={d.departmentId} value={String(d.departmentId)}>
                    {d.departmentName}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      </div>

      {/* Dynamic Monthly Calendar Summary */}
      <MonthlyCalendarSummaryCard
        year={year}
        month={month}
        rows={empCalcs}
        showOvertimePay
        className="no-print"
      />

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <div className="bg-white border border-[#E5E7EB] rounded-lg p-4">
          <div className="text-xs text-[#57534E]">মোট বেতন (Gross)</div>
          <div className="text-lg font-bold font-mono-num text-[#1C1917] mt-1">
            {formatTaka(summary.totalGrossSalary)}
          </div>
        </div>
        <div className="bg-white border border-[#E5E7EB] rounded-lg p-4">
          <div className="text-xs text-[#57534E]">মোট ওভারটাইম</div>
          <div className="text-lg font-bold font-mono-num text-[#14532D] mt-1">
            {formatTaka(summary.totalOvertimePay)}
          </div>
          <div className="text-[11px] font-mono-num text-[#57534E]">
            {summary.totalOvertimeDays || 0} দিন
          </div>
        </div>
        <div className="bg-white border border-[#E5E7EB] rounded-lg p-4">
          <div className="text-xs text-[#57534E]">মোট মাসিক বোনাস</div>
          <div className="text-lg font-bold font-mono-num text-[#14532D] mt-1">
            {formatTaka(summary.totalBonus)}
          </div>
        </div>
        <div className="bg-white border border-[#E5E7EB] rounded-lg p-4">
          <div className="text-xs text-[#57534E]">মোট অগ্রিম কর্তন</div>
          <div className="text-lg font-bold font-mono-num text-[#B91C1C] mt-1">
            {formatTaka(summary.totalAdvance)}
          </div>
        </div>
        <div className="bg-white border border-[#E5E7EB] rounded-lg p-4">
          <div className="text-xs text-[#57534E]">মোট নাস্তা কর্তন</div>
          <div className="text-lg font-bold font-mono-num text-[#B91C1C] mt-1">
            {formatTaka(summary.totalSnack)}
          </div>
        </div>
        <div className="bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg p-4">
          <div className="text-xs text-[#14532D] font-medium">সর্বমোট পাওনা বেতন</div>
          <div className="text-lg font-bold font-mono-num text-[#14532D] mt-1">
            {formatTaka(summary.totalPayableSalary)}
          </div>
        </div>
      </div>

      {/* Report Content Table */}
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-6 print-container">
        <div className="border-b border-[#E5E7EB] pb-4 mb-4 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-[#1C1917]">
              হোম রেসিপি ফুডস্ —{' '}
              {reportTab === 'department'
                ? 'বিভাগভিত্তিক আর্থিক প্রতিবেদন'
                : reportTab === 'monthly'
                ? 'মাসিক বেতন ও ওভারটাইম প্রতিবেদন'
                : 'কর্মচারীভিত্তিক বিস্তারিত প্রতিবেদন'}
            </h3>
            <p className="text-xs text-[#57534E]">
              মাস: {getMonthLabel(month, language)} {year} · চট্টগ্রাম, বাংলাদেশ
            </p>
          </div>
        </div>

        {loading ? (
          <div className="py-10 text-center text-sm text-[#57534E]">রিপোর্ট লোড হচ্ছে...</div>
        ) : reportTab === 'department' ? (
          <div className="overflow-x-auto border border-[#E5E7EB] rounded-lg">
            <table className="w-full text-left text-sm print-table">
              <thead className="bg-[#F5F4EF] border-b border-[#E5E7EB] text-xs font-semibold text-[#57534E]">
                <tr>
                  <th className="py-3 px-4">বিভাগের নাম</th>
                  <th className="py-3 px-4 text-right">মোট কর্মচারী</th>
                  <th className="py-3 px-4 text-right">মোট ওভারটাইম</th>
                  <th className="py-3 px-4 text-right">মোট বোনাস</th>
                  <th className="py-3 px-4 text-right">মোট বেতন (Gross)</th>
                  <th className="py-3 px-4 text-right">মোট অগ্রিম</th>
                  <th className="py-3 px-4 text-right">মোট নাস্তা ক্রয়</th>
                  <th className="py-3 px-4 text-right">মোট পাওনা বেতন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] font-mono-num text-xs">
                {deptReports.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 px-4 text-center font-sans text-xs text-[#57534E]">
                      এই মাসের কোনো বিভাগভিত্তিক রিপোর্ট নেই।
                    </td>
                  </tr>
                ) : (
                  deptReports.map((d: any) => (
                    <tr key={d.departmentId} className="hover:bg-[#FAF9F6]">
                      <td className="py-3 px-4 font-sans font-semibold text-[#1C1917]">
                        {d.departmentName}
                      </td>
                      <td className="py-3 px-4 text-right">{d.totalEmployees} জন</td>
                      <td className="py-3 px-4 text-right text-[#14532D]">
                        {formatTaka(d.totalOvertimePay)} ({d.totalOvertimeDays} দিন)
                      </td>
                      <td className="py-3 px-4 text-right text-[#14532D]">
                        {formatTaka(d.totalBonus)}
                      </td>
                      <td className="py-3 px-4 text-right font-semibold text-[#1C1917]">
                        {formatTaka(d.totalGrossSalary)}
                      </td>
                      <td className="py-3 px-4 text-right text-[#B91C1C]">
                        {formatTaka(d.totalAdvance)}
                      </td>
                      <td className="py-3 px-4 text-right text-[#B91C1C]">
                        {formatTaka(d.totalSnack)}
                      </td>
                      <td className="py-3 px-4 text-right font-bold text-[#14532D]">
                        {formatTaka(d.totalPayableSalary)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto border border-[#E5E7EB] rounded-lg">
            <table className="w-full text-left text-sm print-table">
              <thead className="bg-[#F5F4EF] border-b border-[#E5E7EB] text-xs font-semibold text-[#57534E]">
                <tr>
                  <th className="py-3 px-3">কর্মচারী</th>
                  <th className="py-3 px-3">বিভাগ</th>
                  <th className="py-3 px-3 text-right">কার্যদিবস (মোট দিন)</th>
                  <th className="py-3 px-3 text-right">উপস্থিত দিন</th>
                  <th className="py-3 px-3 text-right">অনুপস্থিত</th>
                  <th className="py-3 px-3 text-right">ছুটি</th>
                  <th className="py-3 px-3 text-right">শুক্রবার ডিউটি ও অতিরিক্ত</th>
                  <th className="py-3 px-3 text-right">মাসিক বোনাস</th>
                  <th className="py-3 px-3 text-right">মোট বেতন</th>
                  <th className="py-3 px-3 text-right">অগ্রিম</th>
                  <th className="py-3 px-3 text-right">নাস্তা</th>
                  <th className="py-3 px-3 text-right">পাওনা বেতন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] font-mono-num text-xs">
                {empCalcs.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="py-8 px-4 text-center font-sans text-xs text-[#57534E]">
                      এই ফিল্টারে কোনো কর্মচারীর রিপোর্ট নেই।
                    </td>
                  </tr>
                ) : (
                  empCalcs.map((c: any) => (
                    <tr key={c.employeeId} className="hover:bg-[#FAF9F6]">
                      <td className="py-3 px-3 font-sans">
                        {canViewProfile ? (
                          <button
                            onClick={() => onSelectEmployee(c.employeeId)}
                            className="font-semibold text-[#1C1917] hover:text-[#14532D] hover:underline text-left"
                          >
                            {c.fullName}
                          </button>
                        ) : (
                          <div className="font-semibold text-[#1C1917]">{c.fullName}</div>
                        )}
                        <div className="text-[11px] font-mono-num text-[#57534E]">
                          {c.officialEmployeeNumber || c.employeeCode}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-sans text-[#57534E]">{c.departmentName}</td>
                      <td className="py-3 px-3 text-right font-semibold text-[#1C1917]">
                        {c.totalCalendarDays ?? calendarSummary.totalCalendarDays}
                      </td>
                      <td className="py-3 px-3 text-right">
                        {c.totalPresentDays ?? c.regularPresentDays ?? c.regularPaidDays}
                      </td>
                      <td className="py-3 px-3 text-right text-[#B91C1C]">{c.totalAbsenceDays}</td>
                      <td className="py-3 px-3 text-right text-[#B45309]">
                        {c.approvedPaidLeaveDays + c.approvedUnpaidLeaveDays}
                      </td>
                      <td className="py-3 px-3 text-right text-[#14532D]">
                        <div>
                          ডিউটি {c.fridayWorkedDays ?? c.fridayOvertimeDays}/{c.totalFridaysInMonth ?? calendarSummary.totalFridays} · অতিরিক্ত {c.fridayExtraPayableDays ?? c.fridayOvertimeDays}
                        </div>
                        <div className="text-[11px] text-[#57534E]">
                          ({formatTaka(c.overtimePay)})
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right text-[#14532D]">
                        {formatTaka(c.monthlyBonus)}
                      </td>
                      <td className="py-3 px-3 text-right font-semibold text-[#1C1917]">
                        {formatTaka(c.grossSalary)}
                      </td>
                      <td className="py-3 px-3 text-right text-[#B91C1C]">
                        {formatTaka(c.totalAdvance)}
                      </td>
                      <td className="py-3 px-3 text-right text-[#B91C1C]">
                        {formatTaka(c.totalSnack)}
                      </td>
                      <td className="py-3 px-3 text-right font-bold text-[#14532D]">
                        {formatTaka(c.payableSalary)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
