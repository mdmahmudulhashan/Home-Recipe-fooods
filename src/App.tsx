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
  Receipt,
} from 'lucide-react';
import { AuthProvider, useAuth, AuthUser } from './context/AuthContext.tsx';
import { LanguageProvider, useLanguage } from './context/LanguageContext.tsx';
import { LoginView } from './views/LoginView.tsx';
import { DashboardView } from './views/DashboardView.tsx';
import { EmployeesView } from './views/EmployeesView.tsx';
import { DepartmentsView, DesignationsView } from './views/OrgStructureView.tsx';
import { LeavesView, AbsencesView } from './views/AttendanceViews.tsx';
import { SnacksView, AdvancesView } from './views/DeductionViews.tsx';
import { SalarySheetView } from './views/SalarySheetView.tsx';
import { SalarySlipPrintView } from './views/SalarySlipPrintView.tsx';
import { ReportsView } from './views/ReportsView.tsx';
import { IdCardViews } from './views/IdCardViews.tsx';
import { PublicVerificationView } from './views/PublicVerificationView.tsx';
import {
  UsersPermissionView,
  ActivityLogsView,
  SettingsView,
} from './views/AdminViews.tsx';
import { EmployeeProfileModal } from './components/EmployeeProfileModal.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { PWAUpdateBanner } from './components/PWAUpdateBanner.tsx';
import { getRoleLabel } from './utils/formatters.ts';
import { hasPermission, hasAnyPermission } from './shared/permissions.ts';
import { TranslationDict } from './i18n/translations.ts';

interface NavModule {
  id: string;
  path: string;
  labelKey: keyof TranslationDict['nav'];
  icon: React.FC<{ className?: string }>;
  canAccess: (u: AuthUser) => boolean;
}

const NAV_MODULES: NavModule[] = [
  {
    id: 'dashboard',
    path: '/dashboard',
    labelKey: 'dashboard',
    icon: LayoutDashboard,
    canAccess: (u) => hasPermission(u, 'dashboard', 'view'),
  },
  {
    id: 'employees',
    path: '/employees',
    labelKey: 'employees',
    icon: Users,
    canAccess: (u) => hasPermission(u, 'employees', 'view'),
  },
  {
    id: 'id-card',
    path: '/id-card',
    labelKey: 'idCard',
    icon: CreditCard,
    canAccess: (u) =>
      hasAnyPermission(u, [
        ['id_card', 'view'],
        ['id_card', 'card_view'],
        ['id_card', 'create'],
        ['id_card', 'edit'],
        ['id_card', 'print'],
        ['id_card', 'bulk_print'],
        ['id_card', 'pdf_export'],
        ['id_card', 'template_manage'],
      ]),
  },
  {
    id: 'departments',
    path: '/departments',
    labelKey: 'departments',
    icon: Building2,
    canAccess: (u) => hasPermission(u, 'departments', 'view'),
  },
  {
    id: 'designations',
    path: '/designations',
    labelKey: 'designations',
    icon: Briefcase,
    canAccess: (u) => hasPermission(u, 'designations', 'view'),
  },
  {
    id: 'leaves',
    path: '/leaves',
    labelKey: 'leaves',
    icon: CalendarOff,
    canAccess: (u) =>
      hasAnyPermission(u, [
        ['leaves', 'view'],
        ['attendance', 'view'],
      ]),
  },
  {
    id: 'absences',
    path: '/absences',
    labelKey: 'absences',
    icon: UserX,
    canAccess: (u) =>
      hasAnyPermission(u, [
        ['absences', 'view'],
        ['attendance', 'view'],
      ]),
  },
  {
    id: 'snacks',
    path: '/snacks',
    labelKey: 'snacks',
    icon: Coffee,
    canAccess: (u) => hasPermission(u, 'snacks', 'view'),
  },
  {
    id: 'advances',
    path: '/advances',
    labelKey: 'advances',
    icon: Wallet,
    canAccess: (u) => hasPermission(u, 'advances', 'view'),
  },
  {
    id: 'salary',
    path: '/salary',
    labelKey: 'salarySheet',
    icon: FileSpreadsheet,
    canAccess: (u) =>
      hasAnyPermission(u, [
        ['salary_sheet', 'view'],
        ['salary_management', 'view'],
        ['salary_finalize', 'view'],
      ]),
  },
  {
    id: 'salary-slips',
    path: '/salary-slips',
    labelKey: 'salarySlips',
    icon: Receipt,
    canAccess: (u) => hasPermission(u, 'salary_slip', 'view'),
  },
  {
    id: 'reports',
    path: '/reports',
    labelKey: 'reports',
    icon: BarChart3,
    canAccess: (u) => hasPermission(u, 'reports', 'view'),
  },
  {
    id: 'users',
    path: '/users',
    labelKey: 'users',
    icon: ShieldCheck,
    canAccess: (u) => hasPermission(u, 'users', 'view'),
  },
  {
    id: 'activity-logs',
    path: '/activity-logs',
    labelKey: 'activityLogs',
    icon: Activity,
    canAccess: (u) => hasPermission(u, 'activity_logs', 'view'),
  },
  {
    id: 'settings',
    path: '/settings',
    labelKey: 'settings',
    icon: Settings,
    canAccess: () => true,
  },
];

function resolveModuleFromPath(pathname: string): string {
  const clean = pathname.replace(/\/+$/, '') || '/dashboard';
  const found = NAV_MODULES.find((m) => m.path === clean);
  return found ? found.id : 'dashboard';
}

const MainAppShell: React.FC = () => {
  const { user, loading, logout } = useAuth();
  const { language, t } = useLanguage();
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
        {t.brand.loadingSystem}
      </div>
    );
  }

  if (!user) {
    return <LoginView />;
  }

  const permittedModules = NAV_MODULES.filter((m) => m.canAccess(user));

  const currentModConfig = NAV_MODULES.find((m) => m.id === activeModule);
  const isAuthorizedForCurrent =
    currentModConfig && currentModConfig.canAccess(user);

  const openEmployeeProfile = (id: number) => {
    if (hasPermission(user, 'employee_profile', 'view')) {
      setSelectedEmployeeId(id);
    } else {
      showToast(t.common.noProfilePermission, 'error');
    }
  };

  const fallbackModuleId = permittedModules[0]?.id || 'settings';
  const fallbackModuleLabel = permittedModules[0]
    ? t.nav[permittedModules[0].labelKey]
    : t.nav.settings;

  return (
    <div className="min-h-screen flex bg-[#FAF9F6] text-[#1C1917] app-print-root">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 bg-[#14532D] text-white border-r border-[#0F3F22] shrink-0 no-print">
        <div className="px-5 py-5 border-b border-white/15">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-md bg-white text-[#14532D] flex items-center justify-center font-bold text-xs tracking-wider shrink-0">
              HR
            </div>
            <div className="min-w-0">
              <div className="text-base font-bold text-white tracking-tight truncate">
                {t.brand.name}
              </div>
              <div className="text-[11px] text-emerald-100/80 truncate">
                {t.brand.shortLocation}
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
                <span>{t.nav[mod.labelKey]}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/15 bg-[#0F3F22]/70">
          <div className="text-xs font-semibold text-white truncate">{user.name}</div>
          <div className="text-[11px] text-emerald-100/75 truncate mt-0.5">
            {getRoleLabel(user.role, language)}
          </div>
          <div className="mt-3 space-y-2">
            <PWAInstallButton variant="sidebar" />
            <button
              onClick={logout}
              className="w-full py-2 px-3 bg-white/10 hover:bg-[#B91C1C] text-white rounded-lg text-xs font-medium transition-colors flex items-center justify-center gap-2 border border-white/15 hover:border-transparent"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{t.nav.logout}</span>
            </button>
          </div>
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
              <span className="text-base font-bold text-white">{t.brand.name}</span>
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
                    <span>{t.nav[mod.labelKey]}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-white/15 space-y-2">
              <PWAInstallButton variant="sidebar" />
              <button
                onClick={logout}
                className="w-full py-2 px-3 bg-[#B91C1C] text-white rounded-lg text-xs font-medium flex items-center justify-center gap-2"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{t.nav.logout}</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 app-print-content">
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
                {currentModConfig ? t.nav[currentModConfig.labelKey] : t.nav.dashboard}
              </span>
            </div>
          </div>

          {/* Zone 2: Clean Text Navigation Links (strictly permission-gated) */}
          <nav className="hidden xl:flex items-center gap-6 text-xs font-medium text-[#57534E]">
            {hasPermission(user, 'dashboard', 'view') && (
              <button
                onClick={() => navigateTo('dashboard')}
                className={`hover:text-[#14532D] transition-colors whitespace-nowrap ${
                  activeModule === 'dashboard' ? 'text-[#14532D] font-semibold' : ''
                }`}
              >
                {t.nav.dashboard}
              </button>
            )}
            {hasPermission(user, 'employees', 'view') && (
              <button
                onClick={() => navigateTo('employees')}
                className={`hover:text-[#14532D] transition-colors whitespace-nowrap ${
                  activeModule === 'employees' ? 'text-[#14532D] font-semibold' : ''
                }`}
              >
                {t.nav.employees}
              </button>
            )}
            {hasAnyPermission(user, [
              ['id_card', 'view'],
              ['id_card', 'card_view'],
              ['id_card', 'create'],
              ['id_card', 'edit'],
              ['id_card', 'print'],
              ['id_card', 'bulk_print'],
              ['id_card', 'pdf_export'],
              ['id_card', 'template_manage'],
            ]) && (
              <button
                onClick={() => navigateTo('id-card')}
                className={`hover:text-[#14532D] transition-colors whitespace-nowrap ${
                  activeModule === 'id-card' ? 'text-[#14532D] font-semibold' : ''
                }`}
              >
                {t.nav.idCard}
              </button>
            )}
            {hasAnyPermission(user, [
              ['absences', 'view'],
              ['attendance', 'view'],
            ]) && (
              <button
                onClick={() => navigateTo('absences')}
                className={`hover:text-[#14532D] transition-colors whitespace-nowrap ${
                  activeModule === 'absences' ? 'text-[#14532D] font-semibold' : ''
                }`}
              >
                {t.nav.absences}
              </button>
            )}
            {hasAnyPermission(user, [
              ['salary_sheet', 'view'],
              ['salary_management', 'view'],
              ['salary_finalize', 'view'],
            ]) && (
              <button
                onClick={() => navigateTo('salary')}
                className={`hover:text-[#14532D] transition-colors whitespace-nowrap ${
                  activeModule === 'salary' ? 'text-[#14532D] font-semibold' : ''
                }`}
              >
                {t.nav.salarySheet}
              </button>
            )}
          </nav>

          {/* Zone 3: Primary Account Action */}
          <div className="flex items-center gap-2.5">
            <PWAInstallButton variant="topbar" />
            <span className="hidden sm:inline text-xs text-[#57534E]">
              {user.name} ·{' '}
              <span className="text-[#1C1917] font-medium">
                {getRoleLabel(user.role, language)}
              </span>
            </span>
            <button
              onClick={() => navigateTo('settings')}
              className="px-3 py-1.5 text-xs font-medium text-[#1C1917] bg-[#FAF9F6] hover:bg-[#F5F4EF] border border-[#E5E7EB] rounded-lg transition-colors whitespace-nowrap"
            >
              {t.nav.settings}
            </button>
          </div>
        </header>

        {/* Toast Notification */}
        {toast && (
          <div className="fixed bottom-5 right-5 z-50 max-w-sm bg-[#1C1917] text-white px-4 py-3 rounded-lg border border-[#3F3F46] flex items-center gap-3 text-xs no-print">
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            )}
            <span>{toast.message}</span>
          </div>
        )}

        {/* Viewport Content */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto app-print-main">
          {!isAuthorizedForCurrent ? (
            <div className="bg-white border border-red-200 rounded-lg p-8 text-center space-y-3">
              <h3 className="text-base font-bold text-[#B91C1C]">
                {t.common.accessDeniedTitle}
              </h3>
              <p className="text-xs text-[#57534E]">{t.common.accessDeniedDesc}</p>
              <button
                onClick={() => navigateTo(fallbackModuleId)}
                className="px-4 py-2 bg-[#14532D] hover:bg-[#0F3F22] text-white text-xs font-semibold rounded-lg"
              >
                {language === 'en'
                  ? `${t.common.backToPage} ${fallbackModuleLabel}`
                  : `${fallbackModuleLabel} পেজে ${t.common.backToPage}`}
              </button>
            </div>
          ) : (
            <>
              {activeModule === 'dashboard' && (
                <DashboardView
                  onSelectEmployee={openEmployeeProfile}
                  onNavigate={navigateTo}
                />
              )}
              {activeModule === 'employees' && (
                <EmployeesView
                  onSelectEmployee={openEmployeeProfile}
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
                  onSelectEmployee={openEmployeeProfile}
                  showToast={showToast}
                />
              )}
              {activeModule === 'absences' && (
                <AbsencesView
                  onSelectEmployee={openEmployeeProfile}
                  showToast={showToast}
                />
              )}
              {activeModule === 'snacks' && (
                <SnacksView
                  onSelectEmployee={openEmployeeProfile}
                  showToast={showToast}
                />
              )}
              {activeModule === 'advances' && (
                <AdvancesView
                  onSelectEmployee={openEmployeeProfile}
                  showToast={showToast}
                />
              )}
              {activeModule === 'salary' && (
                <SalarySheetView
                  onSelectEmployee={openEmployeeProfile}
                  showToast={showToast}
                />
              )}
              {activeModule === 'salary-slips' && (
                <SalarySlipPrintView
                  onSelectEmployee={openEmployeeProfile}
                  showToast={showToast}
                />
              )}
              {activeModule === 'id-card' && (
                <IdCardViews
                  showToast={showToast}
                  onSelectEmployee={openEmployeeProfile}
                />
              )}
              {activeModule === 'reports' && (
                <ReportsView
                  onSelectEmployee={openEmployeeProfile}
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
      <LanguageProvider>
        <MainAppShell />
        <OfflineIndicator />
        <PWAUpdateBanner />
      </LanguageProvider>
    </AuthProvider>
  );
}
