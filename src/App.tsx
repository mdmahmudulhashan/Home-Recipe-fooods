import React, { useState, useEffect, useCallback } from 'react';
import {
  LayoutDashboard,
  Users,
  Building2,
  Briefcase,
  CalendarOff,
  UserX,
  Coffee,
  Wallet,
  FileSpreadsheet,
  BarChart3,
  ShieldCheck,
  Activity,
  Settings,
  LogOut,
  Menu,
  X,
  CheckCircle2,
  AlertCircle,
  CreditCard,
} from 'lucide-react';
import { AuthProvider, useAuth, UserRole } from './context/AuthContext.tsx';
import { LoginView } from './views/LoginView.tsx';
import { DashboardView } from './views/DashboardView.tsx';
import { EmployeesView } from './views/EmployeesView.tsx';
import { DepartmentsView, DesignationsView } from './views/OrgStructureView.tsx';
import { LeavesView, AbsencesView } from './views/AttendanceViews.tsx';
import { SnacksView, AdvancesView } from './views/DeductionViews.tsx';
import { SalarySheetView } from './views/SalarySheetView.tsx';
import { ReportsView } from './views/ReportsView.tsx';
import { IdCardViews } from './views/IdCardViews.tsx';
import { PublicVerificationView } from './views/PublicVerificationView.tsx';
import {
  UsersPermissionView,
  ActivityLogsView,
  SettingsView,
} from './views/AdminViews.tsx';
import { EmployeeProfileModal } from './components/EmployeeProfileModal.tsx';
import { getRoleLabel } from './utils/formatters.ts';

interface NavModule {
  id: string;
  path: string;
  label: string;
  icon: React.FC<{ className?: string }>;
  allowedRoles: UserRole[];
}

// 13 Required Navigation Modules from Master Prompt Section 3
const NAV_MODULES: NavModule[] = [
  {
    id: 'dashboard',
    path: '/dashboard',
    label: 'ড্যাশবোর্ড',
    icon: LayoutDashboard,
    allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'MANAGER'],
  },
  {
    id: 'employees',
    path: '/employees',
    label: 'কর্মচারীগণ',
    icon: Users,
    allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'MANAGER'],
  },
  {
    id: 'id-card',
    path: '/id-card',
    label: 'আইডি কার্ড',
    icon: CreditCard,
    allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'MANAGER'],
  },
  {
    id: 'departments',
    path: '/departments',
    label: 'বিভাগ',
    icon: Building2,
    allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'MANAGER'],
  },
  {
    id: 'designations',
    path: '/designations',
    label: 'পদবি',
    icon: Briefcase,
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
  },
  {
    id: 'leaves',
    path: '/leaves',
    label: 'ছুটি',
    icon: CalendarOff,
    allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'MANAGER'],
  },
  {
    id: 'absences',
    path: '/absences',
    label: 'অনুপস্থিত',
    icon: UserX,
    allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'MANAGER'],
  },
  {
    id: 'snacks',
    path: '/snacks',
    label: 'নাস্তা ক্রয়',
    icon: Coffee,
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
  },
  {
    id: 'advances',
    path: '/advances',
    label: 'অগ্রিম টাকা',
    icon: Wallet,
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
  },
  {
    id: 'salary',
    path: '/salary',
    label: 'সেলারি শিট',
    icon: FileSpreadsheet,
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
  },
  {
    id: 'reports',
    path: '/reports',
    label: 'রিপোর্ট',
    icon: BarChart3,
    allowedRoles: ['SUPER_ADMIN', 'ADMIN'],
  },
  {
    id: 'users',
    path: '/users',
    label: 'ইউজার পারমিশন',
    icon: ShieldCheck,
    allowedRoles: ['SUPER_ADMIN'],
  },
  {
    id: 'activity-logs',
    path: '/activity-logs',
    label: 'অ্যাক্টিভিটি লগ',
    icon: Activity,
    allowedRoles: ['SUPER_ADMIN'],
  },
  {
    id: 'settings',
    path: '/settings',
    label: 'সেটিংস',
    icon: Settings,
    allowedRoles: ['SUPER_ADMIN', 'ADMIN', 'MANAGER'],
  },
];

function resolveModuleFromPath(pathname: string): string {
  const clean = pathname.replace(/\/+$/, '') || '/dashboard';
  const found = NAV_MODULES.find((m) => m.path === clean);
  return found ? found.id : 'dashboard';
}

const MainAppShell: React.FC = () => {
  const { user, loading, logout } = useAuth();
  const [activeModule, setActiveModule] = useState<string>(() =>
    resolveModuleFromPath(window.location.pathname)
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<number | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(
    null
  );

  const showToast = useCallback(
    (message: string, type: 'success' | 'error' = 'success') => {
      setToast({ message, type });
      setTimeout(() => {
        setToast((prev) => (prev?.message === message ? null : prev));
      }, 4000);
    },
    []
  );

  const navigateTo = useCallback((moduleId: string) => {
    const mod = NAV_MODULES.find((m) => m.id === moduleId);
    if (mod) {
      window.history.pushState({}, '', mod.path);
      setActiveModule(mod.id);
      setMobileMenuOpen(false);
    }
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setActiveModule(resolveModuleFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF9F6] text-[#57534E] text-sm">
        হোম রেসিপি ফুডস্ এইচআর সিস্টেম লোড হচ্ছে...
      </div>
    );
  }

  if (!user) {
    return <LoginView />;
  }

  const permittedModules = NAV_MODULES.filter((m) =>
    m.allowedRoles.includes(user.role)
  );

  const currentModConfig = NAV_MODULES.find((m) => m.id === activeModule);
  const isAuthorizedForCurrent =
    currentModConfig && currentModConfig.allowedRoles.includes(user.role);

  return (
    <div className="min-h-screen flex bg-[#FAF9F6] text-[#1C1917]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 bg-[#14532D] text-white border-r border-[#0F3F22] shrink-0 no-print">
        <div className="px-5 py-5 border-b border-white/15">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-md bg-white text-[#14532D] flex items-center justify-center font-bold text-xs tracking-wider shrink-0">
              HR
            </div>
            <div className="min-w-0">
              <div className="text-base font-bold text-white tracking-tight truncate">
                হোম রেসিপি ফুডস্
              </div>
              <div className="text-[11px] text-emerald-100/80 truncate">
                চট্টগ্রাম · HR & Payroll
              </div>
            </div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {permittedModules.map((mod) => {
            const Icon = mod.icon;
            const isActive = activeModule === mod.id;
            return (
              <button
                key={mod.id}
                onClick={() => navigateTo(mod.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-white text-[#14532D] font-semibold'
                    : 'text-emerald-50/90 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{mod.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/15 bg-[#0F3F22]/70">
          <div className="text-xs font-semibold text-white truncate">{user.name}</div>
          <div className="text-[11px] text-emerald-100/75 truncate mt-0.5">
            {getRoleLabel(user.role)}
          </div>
          <button
            onClick={logout}
            className="mt-3 w-full py-2 px-3 bg-white/10 hover:bg-[#B91C1C] text-white rounded-lg text-xs font-medium transition-colors flex items-center justify-center gap-2 border border-white/15 hover:border-transparent"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>লগআউট (Logout)</span>
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-[#1C1917]/45"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-[#14532D] text-white flex flex-col z-10 border-r border-[#0F3F22]">
            <div className="px-5 py-4 border-b border-white/15 flex items-center justify-between">
              <span className="text-base font-bold text-white">হোম রেসিপি ফুডস্</span>
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="p-1 text-emerald-100 hover:text-white rounded-md"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {permittedModules.map((mod) => {
                const Icon = mod.icon;
                const isActive = activeModule === mod.id;
                return (
                  <button
                    key={mod.id}
                    onClick={() => navigateTo(mod.id)}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium ${
                      isActive
                        ? 'bg-white text-[#14532D] font-semibold'
                        : 'text-emerald-50/90 hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{mod.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-white/15">
              <button
                onClick={logout}
                className="w-full py-2 px-3 bg-[#B91C1C] text-white rounded-lg text-xs font-medium flex items-center justify-center gap-2"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>লগআউট</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract (Strictly 3 zones: Brand/Breadcrumb, Quick Nav, Action) */}
        <header className="bg-white border-b border-[#E5E7EB] px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4 no-print">
          {/* Zone 1: Brand / Active Module Title */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 text-[#57534E] hover:bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <span className="text-base font-bold text-[#1C1917] truncate block">
                {currentModConfig?.label || 'ড্যাশবোর্ড'}
              </span>
            </div>
          </div>

          {/* Zone 2: Clean Text Navigation Links */}
          <nav className="hidden xl:flex items-center gap-6 text-xs font-medium text-[#57534E]">
            <button
              onClick={() => navigateTo('dashboard')}
              className={`hover:text-[#14532D] transition-colors whitespace-nowrap ${
                activeModule === 'dashboard' ? 'text-[#14532D] font-semibold' : ''
              }`}
            >
              ড্যাশবোর্ড
            </button>
            <button
              onClick={() => navigateTo('employees')}
              className={`hover:text-[#14532D] transition-colors whitespace-nowrap ${
                activeModule === 'employees' ? 'text-[#14532D] font-semibold' : ''
              }`}
            >
              কর্মচারীগণ
            </button>
            <button
              onClick={() => navigateTo('id-card')}
              className={`hover:text-[#14532D] transition-colors whitespace-nowrap ${
                activeModule === 'id-card' ? 'text-[#14532D] font-semibold' : ''
              }`}
            >
              আইডি কার্ড
            </button>
            <button
              onClick={() => navigateTo('absences')}
              className={`hover:text-[#14532D] transition-colors whitespace-nowrap ${
                activeModule === 'absences' ? 'text-[#14532D] font-semibold' : ''
              }`}
            >
              অনুপস্থিত
            </button>
            {user.role !== 'MANAGER' && (
              <button
                onClick={() => navigateTo('salary')}
                className={`hover:text-[#14532D] transition-colors whitespace-nowrap ${
                  activeModule === 'salary' ? 'text-[#14532D] font-semibold' : ''
                }`}
              >
                সেলারি শিট
              </button>
            )}
          </nav>

          {/* Zone 3: Primary Account Action */}
          <div className="flex items-center gap-3">
            <span className="hidden sm:inline text-xs text-[#57534E]">
              {user.name} · <span className="text-[#1C1917] font-medium">{getRoleLabel(user.role)}</span>
            </span>
            <button
              onClick={() => navigateTo('settings')}
              className="px-3 py-1.5 text-xs font-medium text-[#1C1917] bg-[#FAF9F6] hover:bg-[#F5F4EF] border border-[#E5E7EB] rounded-lg transition-colors whitespace-nowrap"
            >
              সেটিংস
            </button>
          </div>
        </header>

        {/* Toast Notification */}
        {toast && (
          <div className="fixed bottom-5 right-5 z-50 max-w-sm bg-[#1C1917] text-white px-4 py-3 rounded-lg shadow-md border border-[#3F3F46] flex items-center gap-3 text-xs no-print">
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            )}
            <span>{toast.message}</span>
          </div>
        )}

        {/* Viewport Content */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {!isAuthorizedForCurrent ? (
            <div className="bg-white border border-red-200 rounded-lg p-8 text-center space-y-3">
              <h3 className="text-base font-bold text-[#B91C1C]">
                অননুমোদিত প্রবেশাধিকার (Unauthorized Access)
              </h3>
              <p className="text-xs text-[#57534E]">
                আপনার বর্তমান রোল ({getRoleLabel(user.role)}) দিয়ে এই মডিউলে প্রবেশ করার অনুমতি নেই।
              </p>
              <button
                onClick={() => navigateTo('dashboard')}
                className="px-4 py-2 bg-[#14532D] hover:bg-[#0F3F22] text-white text-xs font-semibold rounded-lg"
              >
                ড্যাশবোর্ডে ফিরে যান
              </button>
            </div>
          ) : (
            <>
              {activeModule === 'dashboard' && (
                <DashboardView
                  onSelectEmployee={(id) => setSelectedEmployeeId(id)}
                  onNavigate={navigateTo}
                />
              )}
              {activeModule === 'employees' && (
                <EmployeesView
                  onSelectEmployee={(id) => setSelectedEmployeeId(id)}
                  showToast={showToast}
                />
              )}
              {activeModule === 'departments' && (
                <DepartmentsView showToast={showToast} />
              )}
              {activeModule === 'designations' && (
                <DesignationsView showToast={showToast} />
              )}
              {activeModule === 'leaves' && (
                <LeavesView
                  onSelectEmployee={(id) => setSelectedEmployeeId(id)}
                  showToast={showToast}
                />
              )}
              {activeModule === 'absences' && (
                <AbsencesView
                  onSelectEmployee={(id) => setSelectedEmployeeId(id)}
                  showToast={showToast}
                />
              )}
              {activeModule === 'snacks' && (
                <SnacksView
                  onSelectEmployee={(id) => setSelectedEmployeeId(id)}
                  showToast={showToast}
                />
              )}
              {activeModule === 'advances' && (
                <AdvancesView
                  onSelectEmployee={(id) => setSelectedEmployeeId(id)}
                  showToast={showToast}
                />
              )}
              {activeModule === 'salary' && (
                <SalarySheetView
                  onSelectEmployee={(id) => setSelectedEmployeeId(id)}
                  showToast={showToast}
                />
              )}
              {activeModule === 'id-card' && (
                <IdCardViews
                  showToast={showToast}
                  onSelectEmployee={(id) => setSelectedEmployeeId(id)}
                />
              )}
              {activeModule === 'reports' && (
                <ReportsView
                  onSelectEmployee={(id) => setSelectedEmployeeId(id)}
                  showToast={showToast}
                />
              )}
              {activeModule === 'users' && (
                <UsersPermissionView showToast={showToast} />
              )}
              {activeModule === 'activity-logs' && (
                <ActivityLogsView showToast={showToast} />
              )}
              {activeModule === 'settings' && (
                <SettingsView showToast={showToast} />
              )}
            </>
          )}
        </main>
      </div>

      {/* Global Clickable Employee Profile Modal */}
      <EmployeeProfileModal
        employeeId={selectedEmployeeId}
        onClose={() => setSelectedEmployeeId(null)}
        showToast={showToast}
        onUpdated={() => {
          window.dispatchEvent(new CustomEvent('hr-employee-updated'));
        }}
      />
    </div>
  );
};

export default function App() {
  const currentPath = window.location.pathname;
  if (
    currentPath.startsWith('/verify-id/') ||
    currentPath.startsWith('/verify-employee/')
  ) {
    const code = decodeURIComponent(
      currentPath.replace('/verify-id/', '').replace('/verify-employee/', '')
    );
    return (
      <PublicVerificationView
        employeeCode={code}
        onNavigateHome={() => (window.location.href = '/')}
      />
    );
  }

  return (
    <AuthProvider>
      <MainAppShell />
    </AuthProvider>
  );
}
