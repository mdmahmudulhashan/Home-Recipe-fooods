import React, { useEffect, useState } from 'react';
import {
  Users,
  UserCheck,
  UserX,
  CalendarOff,
  Building2,
  Activity,
  Plus,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { getLeaveTypeLabel } from '../utils/formatters.ts';
import { reportService } from '../services/firebaseServices.ts';
import { hasPermission, hasAnyPermission } from '../shared/permissions.ts';

interface DashboardViewProps {
  onSelectEmployee: (id: number) => void;
  onNavigate: (module: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  onSelectEmployee,
  onNavigate,
}) => {
  const { apiFetch, user } = useAuth();
  const canAddAbsence = hasAnyPermission(user, [
    ['absences', 'add'],
    ['attendance', 'add'],
  ]);
  const canViewAbsences = hasAnyPermission(user, [
    ['absences', 'view'],
    ['attendance', 'view'],
  ]);
  const canViewLeaves = hasAnyPermission(user, [
    ['leaves', 'view'],
    ['attendance', 'view'],
  ]);
  const canViewSalary = hasAnyPermission(user, [
    ['salary_sheet', 'view'],
    ['salary_management', 'view'],
    ['salary_finalize', 'view'],
  ]);
  const canViewLogs = hasPermission(user, 'activity_logs', 'view');
  const canViewProfile = hasPermission(user, 'employee_profile', 'view');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = () => {
    setLoading(true);
    reportService
      .getDashboard(apiFetch)
      .then((res) => setData(res))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadDashboard();
    const onUpdated = () => loadDashboard();
    window.addEventListener('hr-employee-updated', onUpdated);
    return () => window.removeEventListener('hr-employee-updated', onUpdated);
  }, [apiFetch]);

  if (loading) {
    return (
      <div className="p-8 text-center text-[#57534E] text-sm">
        ড্যাশবোর্ডের তথ্য লোড হচ্ছে...
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-sm text-[#B91C1C]">
        {error}
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-6">
      {/* Top Action Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-[#E5E7EB] rounded-lg p-5">
        <div>
          <h2 className="text-lg font-bold text-[#1C1917]">
            আজকের সার্বিক উপস্থিতির সারসংক্ষেপ ({data.todayDate})
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {canAddAbsence && (
            <button
              onClick={() => onNavigate('absences')}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>অনুপস্থিতি যুক্ত করুন</span>
            </button>
          )}
          {canViewSalary && (
            <button
              onClick={() => onNavigate('salary')}
              className="px-4 py-2 text-xs font-semibold text-[#1C1917] bg-[#FAF9F6] hover:bg-[#F5F4EF] border border-[#D6D3D1] rounded-lg transition-colors whitespace-nowrap"
            >
              সেলারি শিট দেখুন
            </button>
          )}
        </div>
      </div>

      {/* 6 Primary Stat Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <div className="bg-white border border-[#E5E7EB] rounded-lg p-4">
          <div className="flex items-center justify-between text-[#57534E] text-xs">
            <span>মোট কর্মচারী</span>
            <Users className="w-4 h-4 text-[#57534E]" />
          </div>
          <div className="text-2xl font-bold font-mono-num text-[#1C1917] mt-2">
            {data.totalEmployees}
          </div>
          <div className="text-xs text-[#57534E] mt-1">সকল নিবন্ধিত কর্মী</div>
        </div>

        <div className="bg-white border border-[#E5E7EB] rounded-lg p-4">
          <div className="flex items-center justify-between text-[#57534E] text-xs">
            <span>আজ উপস্থিত</span>
            <UserCheck className="w-4 h-4 text-[#15803D]" />
          </div>
          <div className="text-2xl font-bold font-mono-num text-[#14532D] mt-2">
            {data.presentToday}
          </div>
          <div className="text-xs text-[#15803D] mt-1">স্বয়ংক্রিয় উপস্থিত</div>
        </div>

        <div className="bg-white border border-[#E5E7EB] rounded-lg p-4">
          <div className="flex items-center justify-between text-[#57534E] text-xs">
            <span>আজ অনুপস্থিত</span>
            <UserX className="w-4 h-4 text-[#B91C1C]" />
          </div>
          <div className="text-2xl font-bold font-mono-num text-[#B91C1C] mt-2">
            {data.absentToday}
          </div>
          <div className="text-xs text-[#B91C1C] mt-1">আজকের অনুপস্থিতি</div>
        </div>

        <div className="bg-white border border-[#E5E7EB] rounded-lg p-4">
          <div className="flex items-center justify-between text-[#57534E] text-xs">
            <span>বর্তমানে ছুটিতে</span>
            <CalendarOff className="w-4 h-4 text-[#B45309]" />
          </div>
          <div className="text-2xl font-bold font-mono-num text-[#B45309] mt-2">
            {data.onLeaveToday}
          </div>
          <div className="text-xs text-[#B45309] mt-1">অনুমোদিত ছুটি</div>
        </div>

        <div className="bg-white border border-[#E5E7EB] rounded-lg p-4">
          <div className="flex items-center justify-between text-[#57534E] text-xs">
            <span>সক্রিয় কর্মী</span>
            <Users className="w-4 h-4 text-[#14532D]" />
          </div>
          <div className="text-2xl font-bold font-mono-num text-[#1C1917] mt-2">
            {data.activeEmployees}
          </div>
          <div className="text-xs text-[#57534E] mt-1">নিয়মিত কর্মরত</div>
        </div>

        <div className="bg-white border border-[#E5E7EB] rounded-lg p-4">
          <div className="flex items-center justify-between text-[#57534E] text-xs">
            <span>নিষ্ক্রিয় / প্রাক্তন</span>
            <Users className="w-4 h-4 text-[#57534E]" />
          </div>
          <div className="text-2xl font-bold font-mono-num text-[#57534E] mt-2">
            {data.inactiveEmployees}
          </div>
          <div className="text-xs text-[#57534E] mt-1">অব্যাহতিপ্রাপ্ত / পদত্যাগ</div>
        </div>
      </div>

      {/* Department-wise Employee & Attendance Summary */}
      <div className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E5E7EB] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#14532D]" />
            <h3 className="text-sm font-bold text-[#1C1917]">
              বিভাগভিত্তিক কর্মচারী ও আজকের উপস্থিতির বিবরণ
            </h3>
          </div>
          <span className="text-xs text-[#57534E] font-mono-num">
            মোট বিভাগ: {data.departmentSummary?.length || 0}টি
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F5F4EF] border-b border-[#E5E7EB] text-[#57534E] text-xs font-semibold">
              <tr>
                <th className="py-3 px-6">বিভাগের নাম</th>
                <th className="py-3 px-6 text-right">মোট কর্মচারী</th>
                <th className="py-3 px-6 text-right">সক্রিয় (Active)</th>
                <th className="py-3 px-6 text-right">আজ উপস্থিত</th>
                <th className="py-3 px-6 text-right">আজ অনুপস্থিত</th>
                <th className="py-3 px-6 text-right">আজ ছুটিতে</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E7EB]">
              {data.departmentSummary?.map((dept: any) => (
                <tr key={dept.departmentId} className="hover:bg-[#FAF9F6]">
                  <td className="py-3 px-6 font-medium text-[#1C1917]">
                    {dept.departmentName}
                  </td>
                  <td className="py-3 px-6 text-right font-mono-num text-[#1C1917]">
                    {dept.totalEmployees} জন
                  </td>
                  <td className="py-3 px-6 text-right font-mono-num text-[#57534E]">
                    {dept.activeEmployees} জন
                  </td>
                  <td className="py-3 px-6 text-right font-mono-num text-[#15803D] font-semibold">
                    {dept.presentToday} জন
                  </td>
                  <td className="py-3 px-6 text-right font-mono-num text-[#B91C1C] font-semibold">
                    {dept.absentToday} জন
                  </td>
                  <td className="py-3 px-6 text-right font-mono-num text-[#B45309] font-semibold">
                    {dept.onLeaveToday} জন
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bottom 3 Columns: Recent Leaves, Recent Absences, Recent Activities */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Absences */}
        <div className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-[#E5E7EB] flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#1C1917]">সাম্প্রতিক অনুপস্থিতির রেকর্ড</h3>
            {canViewAbsences && (
              <button
                onClick={() => onNavigate('absences')}
                className="text-xs text-[#14532D] hover:underline font-medium"
              >
                সব দেখুন
              </button>
            )}
          </div>
          <div className="p-5 flex-1">
            {data.recentAbsences?.length === 0 ? (
              <p className="text-xs text-[#57534E] text-center py-6">
                কোনো অনুপস্থিতির রেকর্ড নেই।
              </p>
            ) : (
              <div className="space-y-3">
                {data.recentAbsences.map((ab: any) => (
                  <div
                    key={ab.id}
                    className="flex items-start justify-between gap-3 pb-3 border-b border-[#E5E7EB] last:border-none last:pb-0"
                  >
                    <div>
                      {canViewProfile ? (
                        <button
                          onClick={() => onSelectEmployee(ab.employeeId)}
                          className="text-sm font-semibold text-[#1C1917] hover:text-[#14532D] hover:underline text-left"
                        >
                          {ab.employeeName}
                        </button>
                      ) : (
                        <div className="text-sm font-semibold text-[#1C1917]">{ab.employeeName}</div>
                      )}
                      <p className="text-xs text-[#57534E]">
                        {ab.departmentName} · {ab.reason}
                      </p>
                    </div>
                    <span className="text-xs font-mono-num text-[#B91C1C] font-medium shrink-0">
                      {ab.date}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Recent Leaves */}
        <div className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-[#E5E7EB] flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#1C1917]">সাম্প্রতিক ছুটির রেকর্ড</h3>
            {canViewLeaves && (
              <button
                onClick={() => onNavigate('leaves')}
                className="text-xs text-[#14532D] hover:underline font-medium"
              >
                সব দেখুন
              </button>
            )}
          </div>
          <div className="p-5 flex-1">
            {data.recentLeaves?.length === 0 ? (
              <p className="text-xs text-[#57534E] text-center py-6">
                কোনো ছুটির রেকর্ড নেই।
              </p>
            ) : (
              <div className="space-y-3">
                {data.recentLeaves.map((lv: any) => (
                  <div
                    key={lv.id}
                    className="flex items-start justify-between gap-3 pb-3 border-b border-[#E5E7EB] last:border-none last:pb-0"
                  >
                    <div>
                      {canViewProfile ? (
                        <button
                          onClick={() => onSelectEmployee(lv.employeeId)}
                          className="text-sm font-semibold text-[#1C1917] hover:text-[#14532D] hover:underline text-left"
                        >
                          {lv.employeeName}
                        </button>
                      ) : (
                        <div className="text-sm font-semibold text-[#1C1917]">{lv.employeeName}</div>
                      )}
                      <p className="text-xs text-[#57534E]">
                        {lv.departmentName} · {getLeaveTypeLabel(lv.leaveType)}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-mono-num text-[#1C1917] font-medium">
                        {lv.totalDays} দিন
                      </div>
                      <div className="text-[11px] font-mono-num text-[#57534E]">
                        {lv.startDate}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Recent Activities */}
        <div className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-[#E5E7EB] flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-[#14532D]" />
              <h3 className="text-sm font-bold text-[#1C1917]">সাম্প্রতিক কার্যক্রম</h3>
            </div>
            {canViewLogs && (
              <button
                onClick={() => onNavigate('activity-logs')}
                className="text-xs text-[#14532D] hover:underline font-medium"
              >
                অডিট লগ
              </button>
            )}
          </div>
          <div className="p-5 flex-1">
            {data.recentActivities?.length === 0 ? (
              <p className="text-xs text-[#57534E] text-center py-6">
                কোনো সাম্প্রতিক কার্যক্রম নেই।
              </p>
            ) : (
              <div className="space-y-3">
                {data.recentActivities.map((act: any) => (
                  <div
                    key={act.id}
                    className="pb-3 border-b border-[#E5E7EB] last:border-none last:pb-0"
                  >
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-semibold text-[#1C1917]">{act.action}</span>
                      <span className="text-[#57534E] font-mono-num shrink-0">
                        {new Date(act.createdAt).toLocaleDateString('bn-BD')}
                      </span>
                    </div>
                    <p className="text-xs text-[#57534E] mt-0.5">
                      {act.recordInfo} · {act.userName}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
