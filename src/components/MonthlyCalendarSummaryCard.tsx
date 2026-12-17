import React from 'react';
import { Calendar, Clock } from 'lucide-react';
import {
  formatBanglaDisplayDate,
  getDhakaTodayYMD,
  getMonthCalendarSummary,
} from '../shared/dhakaCalendar.ts';
import { formatTaka, getMonthLabel } from '../utils/formatters.ts';

interface MonthlyCalendarSummaryCardProps {
  year: number;
  month: number;
  rows?: any[];
  showOvertimePay?: boolean;
  className?: string;
}

export const MonthlyCalendarSummaryCard: React.FC<MonthlyCalendarSummaryCardProps> = ({
  year,
  month,
  rows = [],
  showOvertimePay = true,
  className = '',
}) => {
  const calendar = getMonthCalendarSummary(year, month);
  const todayDhakaYMD = getDhakaTodayYMD();
  const todayBangla = formatBanglaDisplayDate(todayDhakaYMD);

  const fridayDayNumbers = calendar.fridays
    .map((d) => Number(d.split('-')[2]))
    .join(', ');

  const employeeCount = rows.length;
  const totalPresentDaysSum = rows.reduce(
    (sum, r) => sum + (Number(r.totalPresentDays ?? r.regularPresentDays ?? 0) || 0),
    0
  );
  const totalAbsenceDaysSum = rows.reduce(
    (sum, r) => sum + (Number(r.totalAbsenceDays ?? 0) || 0),
    0
  );
  const totalFridayWorkedSum = rows.reduce(
    (sum, r) => sum + (Number(r.fridayWorkedDays ?? r.fridayOvertimeDays ?? 0) || 0),
    0
  );
  const totalFridayExtraDaysSum = rows.reduce(
    (sum, r) => sum + (Number(r.fridayExtraPayableDays ?? r.fridayOvertimeDays ?? 0) || 0),
    0
  );
  const totalOvertimePaySum = rows.reduce(
    (sum, r) => sum + (Number(r.overtimePay ?? 0) || 0),
    0
  );
  const avgPresentDays =
    employeeCount > 0 ? Math.round((totalPresentDaysSum / employeeCount) * 10) / 10 : 0;

  return (
    <div
      className={`bg-white border border-[#E5E7EB] rounded-lg p-4 sm:p-5 space-y-4 ${className}`}
    >
      {/* Top Row: Selected Month/Year & Asia/Dhaka Gregorian/Bengali Reference */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E5E7EB]">
        <div className="flex items-center gap-2.5">
          <div className="p-2 bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg text-[#14532D]">
            <Calendar className="w-4 h-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-[#1C1917]">
                ডাইনামিক মাসিক ক্যালেন্ডার — {getMonthLabel(calendar.month)} {calendar.year}
              </h3>
              {calendar.month === 2 && calendar.isLeapYear && (
                <span className="text-[11px] font-semibold text-[#15803D]">
                  · অধিবর্ষ (Leap Year — ২৯ দিন)
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#57534E]">
              গ্রেগরিয়ান ক্যালেন্ডার অনুযায়ী হিসাব ({calendar.firstDate} হতে {calendar.lastDate})
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 text-[11px] text-[#57534E] font-mono-num">
          <Clock className="w-3.5 h-3.5 text-[#57534E]" />
          <span>আজ (বাংলাদেশ সময়): {todayBangla}</span>
        </div>
      </div>

      {/* Calendar + Attendance + Friday Overtime Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="p-3 bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg">
          <div className="text-[11px] text-[#57534E] font-medium">মোট ক্যালেন্ডার দিন</div>
          <div className="text-lg font-bold font-mono-num text-[#1C1917] mt-0.5">
            {calendar.totalCalendarDays} দিন
          </div>
          <div className="text-[11px] text-[#57534E] mt-0.5">
            {calendar.month === 2
              ? calendar.isLeapYear
                ? 'ফেব্রুয়ারি (২৯ দিন)'
                : 'ফেব্রুয়ারি (২৮ দিন)'
              : 'প্রকৃত মাসের দিন'}
          </div>
        </div>

        <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg">
          <div className="text-[11px] text-[#B45309] font-medium">মোট শুক্রবার</div>
          <div className="text-lg font-bold font-mono-num text-[#1C1917] mt-0.5">
            {calendar.totalFridays} টি
          </div>
          <div className="text-[11px] text-[#B45309] font-mono-num mt-0.5 truncate" title={calendar.fridays.join(', ')}>
            তারিখ: {fridayDayNumbers}
          </div>
        </div>

        <div className="p-3 bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg">
          <div className="text-[11px] text-[#57534E] font-medium">মোট কার্যদিবস</div>
          <div className="text-lg font-bold font-mono-num text-[#1C1917] mt-0.5">
            {calendar.totalWorkingDays} দিন
          </div>
          <div className="text-[11px] text-[#57534E] mt-0.5">শনি–বৃহস্পতিবার</div>
        </div>

        <div className="p-3 bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg">
          <div className="text-[11px] text-[#57534E] font-medium">কর্মচারীর উপস্থিতি</div>
          <div className="text-lg font-bold font-mono-num text-[#1C1917] mt-0.5">
            {employeeCount > 0 ? `${totalPresentDaysSum} দিন` : '-'}
          </div>
          <div className="text-[11px] text-[#57534E] font-mono-num mt-0.5">
            {employeeCount > 0
              ? `গড় ${avgPresentDays} · অনুপস্থিতি ${totalAbsenceDaysSum}`
              : 'তথ্য নেই'}
          </div>
        </div>

        <div className="p-3 bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg">
          <div className="text-[11px] text-[#14532D] font-medium">শুক্রবারের উপস্থিতি</div>
          <div className="text-lg font-bold font-mono-num text-[#14532D] mt-0.5">
            {employeeCount > 0 ? `${totalFridayWorkedSum} দিন` : `${calendar.totalFridays} টি`}
          </div>
          <div className="text-[11px] text-[#15803D] font-mono-num mt-0.5">
            {employeeCount > 0
              ? `সর্বোচ্চ ${employeeCount * calendar.totalFridays} ডিউটি (${employeeCount} জন)`
              : `মাসে ${calendar.totalFridays}টি শুক্রবার`}
          </div>
        </div>

        {showOvertimePay && (
          <div className="p-3 bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg">
            <div className="text-[11px] text-[#14532D] font-medium">
              শুক্রবারের অতিরিক্ত বেতন
            </div>
            <div className="text-lg font-bold font-mono-num text-[#14532D] mt-0.5">
              {formatTaka(totalOvertimePaySum)}
            </div>
            <div className="text-[11px] text-[#15803D] font-mono-num mt-0.5">
              অতিরিক্ত বেতনযোগ্য: {totalFridayExtraDaysSum} দিন
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
