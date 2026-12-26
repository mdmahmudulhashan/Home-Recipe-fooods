import React, { useEffect, useState, useMemo } from 'react';
import {
  Plus,
  Edit2,
  Trash2,
  X,
  Shield,
  KeyRound,
  Save,
  Mail,
  ChevronDown,
  ChevronRight,
  Lock,
  History,
  Users,
  CheckSquare,
  Square,
  Power,
  Search,
  Globe,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { getRoleLabel } from '../utils/formatters.ts';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import {
  userManagementService,
  departmentService,
  activityLogService,
  settingsService,
  authService,
  idCardService,
} from '../services/firebaseServices.ts';
import { SUPER_ADMIN_EMAIL } from '../services/standaloneFirestoreEngine.ts';
import { OptimizedImageUploader } from '../components/OptimizedImageUploader.tsx';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';
import { getDhakaDateYMDFromTimestamp } from '../shared/dhakaCalendar.ts';
import {
  PERMISSION_MODULES,
  PERMISSION_ACTION_LABELS,
  UserPermissions,
  PermissionModuleKey,
  createEmptyPermissions,
  createFullPermissions,
  normalizePermissions,
  hasPermission,
  isSuperAdminUser,
  countEnabledPermissions,
  countModuleEnabledPermissions,
} from '../shared/permissions.ts';

const TOTAL_PERMISSION_ACTIONS = PERMISSION_MODULES.reduce(
  (sum, mod) => sum + mod.actions.length,
  0
);

interface AdminViewProps {
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

// ============================================================================
// 1. USER PERMISSIONS VIEW (Individual Module & Action Access Control)
// ============================================================================
export const UsersPermissionView: React.FC<AdminViewProps> = ({ showToast }) => {
  const { apiFetch, user: currentUser } = useAuth();
  const { language } = useLanguage();
  const [usersList, setUsersList] = useState<any[]>([]);
  const [departmentsList, setDepartmentsList] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingAudits, setLoadingAudits] = useState(false);
  const [activeTab, setActiveTab] = useState<'users' | 'audit'>('users');

  const canViewUsers = hasPermission(currentUser, 'users', 'view');
  const canAddUser = hasPermission(currentUser, 'users', 'add');
  const canEditUser = hasPermission(currentUser, 'users', 'edit');
  const canDisableUser = hasPermission(currentUser, 'users', 'disable');
  const isCurrentSuperAdmin = isSuperAdminUser(currentUser);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingUid, setEditingUid] = useState<string>('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'SUPER_ADMIN' | 'ADMIN' | 'MANAGER'>('MANAGER');
  const [assignedDepartmentIds, setAssignedDepartmentIds] = useState<number[]>([]);
  const [permissions, setPermissions] = useState<UserPermissions>(() => createEmptyPermissions());
  const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>({});
  const [permSearch, setPermSearch] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [submitting, setSubmitting] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [resetFeedback, setResetFeedback] = useState('');
  const [modalError, setModalError] = useState('');
  const [togglingId, setTogglingId] = useState<number | null>(null);

  // Delete user confirmation
  const [deleteTarget, setDeleteTarget] = useState<any>(null);
  const [deleting, setDeleting] = useState(false);

  const isEditingDesignatedSuperAdmin =
    Boolean(editingId) && email.trim().toLowerCase() === SUPER_ADMIN_EMAIL;
  const isEditingSelf =
    Boolean(editingId) &&
    !isCurrentSuperAdmin &&
    ((editingUid && editingUid === currentUser?.uid) ||
      email.trim().toLowerCase() === currentUser?.email?.toLowerCase());
  const isPermissionLocked = isEditingDesignatedSuperAdmin || isEditingSelf || (Boolean(editingId) && !canEditUser);

  const loadData = async () => {
    setLoading(true);
    try {
      const [usrs, depts] = await Promise.all([
        userManagementService.list(apiFetch),
        departmentService.list(apiFetch).catch(() => []),
      ]);
      setUsersList(usrs);
      setDepartmentsList(depts);
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const loadAuditLogs = async () => {
    setLoadingAudits(true);
    try {
      const rows = await activityLogService.listPermissionAudits(apiFetch);
      setAuditLogs(rows || []);
    } catch (err: any) {
      showToast(err?.message || 'পারমিশন অডিট লগ লোড করা যায়নি।', 'error');
    } finally {
      setLoadingAudits(false);
    }
  };

  useEffect(() => {
    if (canViewUsers) {
      loadData();
    } else {
      setLoading(false);
    }
  }, [canViewUsers]);

  useEffect(() => {
    if (activeTab === 'audit' && canViewUsers) {
      loadAuditLogs();
    }
  }, [activeTab, canViewUsers]);

  const filteredModules = useMemo(() => {
    const q = permSearch.trim().toLowerCase();
    if (!q) return PERMISSION_MODULES;
    return PERMISSION_MODULES.filter(
      (mod) =>
        mod.label.toLowerCase().includes(q) ||
        mod.key.toLowerCase().includes(q) ||
        mod.description.toLowerCase().includes(q)
    );
  }, [permSearch]);

  const enabledPermissionTotal = useMemo(
    () =>
      isEditingDesignatedSuperAdmin
        ? TOTAL_PERMISSION_ACTIONS
        : countEnabledPermissions(permissions).enabled,
    [permissions, isEditingDesignatedSuperAdmin]
  );

  const toggleAction = (modKey: PermissionModuleKey, action: string) => {
    if (isPermissionLocked) return;
    setPermissions((prev) => ({
      ...prev,
      [modKey]: {
        ...(prev[modKey] || {}),
        [action]: !prev[modKey]?.[action as keyof typeof prev[typeof modKey]],
      },
    }));
  };

  const toggleWholeModule = (modKey: PermissionModuleKey, actions: readonly string[], enable: boolean) => {
    if (isPermissionLocked) return;
    setPermissions((prev) => {
      const nextMod: Record<string, boolean> = {};
      for (const act of actions) nextMod[act] = enable;
      return { ...prev, [modKey]: nextMod as any };
    });
  };

  const setAllPermissions = (enable: boolean) => {
    if (isPermissionLocked) return;
    setPermissions(enable ? createFullPermissions() : createEmptyPermissions());
  };

  const setAllModulesExpanded = (expand: boolean) => {
    const next: Record<string, boolean> = {};
    for (const mod of PERMISSION_MODULES) next[mod.key] = expand;
    setExpandedModules(next);
  };

  const openCreateModal = () => {
    setEditingId(null);
    setEditingUid('');
    setName('');
    setEmail('');
    setPassword('');
    setRole('MANAGER');
    setAssignedDepartmentIds([]);
    setPermissions(createEmptyPermissions());
    setExpandedModules({ dashboard: true, employees: true });
    setPermSearch('');
    setStatus('ACTIVE');
    setResetFeedback('');
    setModalError('');
    setModalOpen(true);
  };

  const openEditModal = (u: any) => {
    const isTargetSuper = u.email?.trim().toLowerCase() === SUPER_ADMIN_EMAIL;
    setEditingId(u.id);
    setEditingUid(u.uid || u.docId || '');
    setName(u.name || '');
    setEmail(u.email || '');
    setPassword('');
    setRole(u.role);
    setAssignedDepartmentIds(u.assignedDepartmentIds || []);
    setPermissions(isTargetSuper ? createFullPermissions() : normalizePermissions(u.permissions));
    setExpandedModules({});
    setPermSearch('');
    setStatus(u.status || 'ACTIVE');
    setResetFeedback('');
    setModalError('');
    setModalOpen(true);
  };

  const handleToggleUserStatus = async (u: any) => {
    if (togglingId || !canDisableUser) return;
    const isTargetSuper = u.email?.trim().toLowerCase() === SUPER_ADMIN_EMAIL;
    const isSelf = !isCurrentSuperAdmin && u.email?.toLowerCase() === currentUser?.email?.toLowerCase();
    if (isTargetSuper || isSelf) return;

    const nextStatus = u.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    setTogglingId(u.id);
    try {
      await userManagementService.update(apiFetch, u.id, { status: nextStatus });
      showToast(
        nextStatus === 'ACTIVE'
          ? `"${u.name}" অ্যাকাউন্টটি সক্রিয় করা হয়েছে।`
          : `"${u.name}" অ্যাকাউন্টটি নিষ্ক্রিয় করা হয়েছে।`
      );
      await loadData();
      if (activeTab === 'audit') loadAuditLogs();
    } catch (err: any) {
      showToast(err?.message || 'স্ট্যাটাস পরিবর্তন করা যায়নি।', 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const handleSendUserResetEmail = async () => {
    if (sendingReset || !email.trim()) return;
    setSendingReset(true);
    setModalError('');
    setResetFeedback('');
    try {
      const res = await authService.sendPasswordReset(email.trim());
      setResetFeedback(res.message);
      showToast(res.message);
    } catch (err: any) {
      const msg = err?.message || 'পাসওয়ার্ড রিসেট ইমেইল পাঠানো যায়নি।';
      setModalError(msg);
      showToast(msg, 'error');
    } finally {
      setSendingReset(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setModalError('');
    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedName) {
      const msg = 'অনুগ্রহ করে ব্যবহারকারীর নাম লিখুন।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      const msg = 'অনুগ্রহ করে সঠিক ইমেইল ঠিকানা লিখুন।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    if (!editingId && password.trim().length < 6) {
      const msg = 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    if (!isEditingDesignatedSuperAdmin && role === 'SUPER_ADMIN') {
      const msg = 'শুধুমাত্র নির্ধারিত সুপার অ্যাডমিন অ্যাকাউন্টই Super Admin থাকতে পারবে।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    setSubmitting(true);
    try {
      if (editingId) {
        await userManagementService.update(apiFetch, editingId, {
          name: trimmedName,
          email: trimmedEmail,
          role: isEditingDesignatedSuperAdmin ? 'SUPER_ADMIN' : role,
          assignedDepartmentIds: role === 'MANAGER' ? assignedDepartmentIds : [],
          permissions: isEditingDesignatedSuperAdmin ? createFullPermissions() : permissions,
          status: isEditingDesignatedSuperAdmin ? 'ACTIVE' : status,
        });
        showToast('ব্যবহারকারীর অনুমতি ও তথ্য সফলভাবে আপডেট করা হয়েছে।');
      } else {
        await userManagementService.create(apiFetch, {
          name: trimmedName,
          email: trimmedEmail,
          password: password.trim(),
          role,
          assignedDepartmentIds: role === 'MANAGER' ? assignedDepartmentIds : [],
          permissions,
          status,
        });
        showToast('নতুন ব্যবহারকারী ও স্বতন্ত্র পারমিশন সফলভাবে সংরক্ষিত হয়েছে।');
      }
      setModalOpen(false);
      await loadData();
      if (activeTab === 'audit') loadAuditLogs();
    } catch (err: any) {
      const msg = err?.message || 'ব্যবহারকারী সংরক্ষণ করতে সমস্যা হয়েছে।';
      setModalError(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteUser = async () => {
    if (!deleteTarget) return;
    const targetToDelete = deleteTarget;
    setDeleting(true);
    try {
      await userManagementService.remove(apiFetch, targetToDelete.id);
      setUsersList((prev) => prev.filter((u) => u.id !== targetToDelete.id));
      setDeleteTarget(null);
      showToast('ব্যবহারকারী সফলভাবে ফায়ারবেস থেকে মুছে ফেলা হয়েছে।');
      loadData();
      if (activeTab === 'audit') loadAuditLogs();
    } catch (err: any) {
      showToast(err.message || 'ব্যবহারকারী মুছে ফেলতে সমস্যা হয়েছে।', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const changeTypeLabel = (t: string) => {
    if (t === 'USER_CREATED') return 'নতুন ইউজার তৈরি';
    if (t === 'PERMISSIONS_UPDATED') return 'পারমিশন আপডেট';
    if (t === 'STATUS_CHANGED') return 'স্ট্যাটাস পরিবর্তন';
    if (t === 'USER_DELETED') return 'ইউজার মুছে ফেলা';
    return t;
  };

  if (!canViewUsers) {
    return (
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-10 text-center space-y-2">
        <Lock className="w-8 h-8 text-[#B91C1C] mx-auto" />
        <h3 className="text-base font-bold text-[#1C1917]">অনুমতি নেই</h3>
        <p className="text-xs text-[#57534E]">
          আপনার ইউজার ও পারমিশন তালিকা দেখার অনুমতি নেই।
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-[#1C1917]">
            ইউজার পারমিশন ও রোল ব্যবস্থাপনা (User Access Control)
          </h2>
          <p className="text-xs text-[#57534E] mt-0.5">
            প্রতিটি ব্যবহারকারীর জন্য মডিউল ও অ্যাকশন অনুযায়ী সম্পূর্ণ স্বতন্ত্র অনুমতি নির্ধারণ করুন।
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <div className="inline-flex border border-[#D6D3D1] rounded-lg overflow-hidden bg-[#FAF9F6]">
            <button
              type="button"
              onClick={() => setActiveTab('users')}
              className={`px-3 py-2 text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                activeTab === 'users'
                  ? 'bg-[#1C1917] text-white'
                  : 'text-[#57534E] hover:text-[#1C1917]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>ইউজার তালিকা</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('audit')}
              className={`px-3 py-2 text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                activeTab === 'audit'
                  ? 'bg-[#1C1917] text-white'
                  : 'text-[#57534E] hover:text-[#1C1917]'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>পারমিশন অডিট লগ</span>
            </button>
          </div>
          {canAddUser && (
            <button
              onClick={openCreateModal}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>নতুন ইউজার তৈরি করুন</span>
            </button>
          )}
        </div>
      </div>

      {activeTab === 'users' ? (
        <div className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-sm text-[#57534E]">লোড হচ্ছে...</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#FAF9F6] border-b border-[#E5E7EB] text-xs font-semibold text-[#57534E]">
                  <tr>
                    <th className="py-3 px-5">নাম (Name)</th>
                    <th className="py-3 px-5">Email</th>
                    <th className="py-3 px-5">রোল (Role)</th>
                    <th className="py-3 px-5">নির্ধারিত বিভাগ</th>
                    <th className="py-3 px-5">সক্রিয় পারমিশন</th>
                    <th className="py-3 px-5">স্ট্যাটাস</th>
                    <th className="py-3 px-5 text-right">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {usersList.map((u) => {
                    const isTargetSuper = u.email?.toLowerCase() === SUPER_ADMIN_EMAIL;
                    const isSelf =
                      !isCurrentSuperAdmin &&
                      u.email?.toLowerCase() === currentUser?.email?.toLowerCase();
                    const pCount = isTargetSuper
                      ? TOTAL_PERMISSION_ACTIONS
                      : Number(
                          u.permissionCount ??
                            countEnabledPermissions(normalizePermissions(u.permissions)).enabled
                        );
                    return (
                      <tr key={u.id} className="hover:bg-[#FAF9F6] transition-colors">
                        <td className="py-3.5 px-5 font-semibold text-[#1C1917]">{u.name}</td>
                        <td className="py-3.5 px-5 font-mono-num text-xs text-[#57534E]">
                          {u.email}
                        </td>
                        <td className="py-3.5 px-5 text-xs font-semibold text-[#1C1917]">
                          {getRoleLabel(u.role, language)}
                        </td>
                        <td className="py-3.5 px-5 text-xs text-[#57534E]">
                          {u.role === 'MANAGER'
                            ? u.assignedDepartmentNames?.length > 0
                              ? u.assignedDepartmentNames.join(' · ')
                              : 'সকল বিভাগ (স্বতন্ত্র পারমিশন)'
                            : 'সকল বিভাগ'}
                        </td>
                        <td className="py-3.5 px-5 text-xs">
                          {isTargetSuper ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded font-semibold bg-[#ECFDF5] text-[#14532D] border border-[#A7F3D0]">
                              <Shield className="w-3 h-3" />
                              সম্পূর্ণ ({TOTAL_PERMISSION_ACTIONS}/{TOTAL_PERMISSION_ACTIONS})
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded font-mono-num font-semibold bg-[#FAF9F6] text-[#1C1917] border border-[#E5E7EB]">
                              {pCount} / {TOTAL_PERMISSION_ACTIONS}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-5 text-xs">
                          <span
                            className={
                              u.status === 'ACTIVE'
                                ? 'text-[#15803D] font-semibold'
                                : 'text-[#B91C1C] font-semibold'
                            }
                          >
                            {u.status === 'ACTIVE' ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                          </span>
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          <div className="inline-flex items-center justify-end gap-2">
                            {(canEditUser || canViewUsers) && (
                              <button
                                onClick={() => openEditModal(u)}
                                className="px-3 py-1.5 text-xs font-medium text-[#1C1917] bg-[#FAF9F6] hover:bg-[#F5F4EF] border border-[#D6D3D1] rounded-md inline-flex items-center gap-1 transition-colors"
                              >
                                {isTargetSuper || !canEditUser || isSelf ? (
                                  <Shield className="w-3.5 h-3.5" />
                                ) : (
                                  <Edit2 className="w-3.5 h-3.5" />
                                )}
                                <span>
                                  {isTargetSuper || !canEditUser || isSelf
                                    ? 'পারমিশন দেখুন'
                                    : 'পারমিশন ও রিসেট'}
                                </span>
                              </button>
                            )}
                            {canDisableUser && !isTargetSuper && !isSelf && (
                              <button
                                onClick={() => handleToggleUserStatus(u)}
                                disabled={togglingId === u.id}
                                title={u.status === 'ACTIVE' ? 'নিষ্ক্রিয় করুন' : 'সক্রিয় করুন'}
                                className={`px-2.5 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1 border transition-colors disabled:opacity-50 ${
                                  u.status === 'ACTIVE'
                                    ? 'text-[#B45309] bg-[#FFFBEB] hover:bg-[#FEF3C7] border-[#FDE68A]'
                                    : 'text-[#15803D] bg-[#ECFDF5] hover:bg-[#D1FAE5] border-[#A7F3D0]'
                                }`}
                              >
                                <Power className="w-3.5 h-3.5" />
                                <span>{u.status === 'ACTIVE' ? 'নিষ্ক্রিয়' : 'সক্রিয়'}</span>
                              </button>
                            )}
                            {canDisableUser && !isTargetSuper && !isSelf && (
                              <button
                                onClick={() => setDeleteTarget(u)}
                                title="ইউজার মুছে ফেলুন"
                                className="px-2.5 py-1.5 text-xs font-medium text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-md inline-flex items-center gap-1 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>মুছুন</span>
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
          )}
        </div>
      ) : (
        <div className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden">
          {loadingAudits ? (
            <div className="p-8 text-center text-sm text-[#57534E]">অডিট লগ লোড হচ্ছে...</div>
          ) : auditLogs.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#57534E]">
              এখনো কোনো পারমিশন পরিবর্তনের রেকর্ড নেই।
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAF9F6] border-b border-[#E5E7EB] font-semibold text-[#57534E]">
                  <tr>
                    <th className="py-3 px-4">তারিখ ও সময়</th>
                    <th className="py-3 px-4">পরিবর্তনকারী</th>
                    <th className="py-3 px-4">টার্গেট ইউজার</th>
                    <th className="py-3 px-4">ধরন</th>
                    <th className="py-3 px-4">পরিবর্তনের সারসংক্ষেপ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {auditLogs.map((log, idx) => (
                    <tr key={log.id || log.docId || idx} className="hover:bg-[#FAF9F6] transition-colors">
                      <td className="py-3 px-4 font-mono-num text-[#57534E] whitespace-nowrap">
                        {log.timestamp && !Number.isNaN(new Date(log.timestamp).getTime())
                          ? new Date(log.timestamp).toLocaleString('bn-BD')
                          : '-'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#1C1917]">{log.actorName || '-'}</div>
                        <div className="text-[11px] text-[#78716C] font-mono-num">{log.actorEmail}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#1C1917]">{log.targetName || '-'}</div>
                        <div className="text-[11px] text-[#78716C] font-mono-num">{log.targetEmail}</div>
                      </td>
                      <td className="py-3 px-4 font-semibold text-[#14532D] whitespace-nowrap">
                        {changeTypeLabel(log.changeType)}
                      </td>
                      <td className="py-3 px-4 text-[#1C1917] max-w-md whitespace-pre-wrap">
                        {log.summary || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/45 p-4">
          <div className="bg-white border border-[#E5E7EB] rounded-lg max-w-4xl w-full max-h-[92vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between pb-3 border-b border-[#E5E7EB]">
              <div>
                <h3 className="text-base font-bold text-[#1C1917]">
                  {editingId ? 'ইউজার পারমিশন ও তথ্য ব্যবস্থাপনা' : 'নতুন ইউজার ও স্বতন্ত্র পারমিশন'}
                </h3>
                <p className="text-[11px] text-[#57534E] mt-0.5">
                  রোল পরিবর্তন করলে পারমিশন চেকবক্স স্বয়ংক্রিয়ভাবে পরিবর্তন হয় না। প্রতিটি ইউজারের অনুমতি আলাদাভাবে সংরক্ষিত হয়।
                </p>
              </div>
              <button onClick={() => setModalOpen(false)} className="text-[#57534E] hover:text-[#1C1917]">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5 mt-4 text-xs">
              {modalError && (
                <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-lg font-medium">
                  {modalError}
                </div>
              )}

              {isEditingDesignatedSuperAdmin && (
                <div className="p-3 bg-[#ECFDF5] border border-[#A7F3D0] text-[#14532D] rounded-lg flex items-center gap-2 font-semibold">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>
                    সিস্টেমের একমাত্র সুপার অ্যাডমিন ({SUPER_ADMIN_EMAIL}) — সর্বদা ১০০% অনুমতি স্থায়ীভাবে সুরক্ষিত।
                  </span>
                </div>
              )}

              {isEditingSelf && (
                <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] rounded-lg flex items-center gap-2 font-medium">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>নিরাপত্তার স্বার্থে নিজের রোল, স্ট্যাটাস বা পারমিশন নিজে পরিবর্তন করা যাবে না।</span>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-[#1C1917] mb-1">নাম *</label>
                  <input
                    type="text"
                    required
                    disabled={Boolean(editingId) && !canEditUser}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg disabled:bg-[#FAF9F6]"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#1C1917] mb-1">Email *</label>
                  <input
                    type="email"
                    required
                    disabled={Boolean(editingId)}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={`w-full px-3 py-2 border border-[#D6D3D1] rounded-lg ${
                      editingId ? 'bg-[#FAF9F6] text-[#57534E] cursor-not-allowed' : ''
                    }`}
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#1C1917] mb-1">রোল (Role) *</label>
                  <select
                    value={role}
                    disabled={isEditingDesignatedSuperAdmin || isEditingSelf || (Boolean(editingId) && !canEditUser)}
                    onChange={(e) => setRole(e.target.value as any)}
                    className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg bg-white disabled:bg-[#FAF9F6]"
                  >
                    <option value="MANAGER">Manager (বিভাগীয় ম্যানেজার)</option>
                    <option value="ADMIN">Admin (এইচআর অ্যাডমিন)</option>
                    {isEditingDesignatedSuperAdmin && (
                      <option value="SUPER_ADMIN">Super Admin</option>
                    )}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-[#1C1917] mb-1">স্ট্যাটাস</label>
                  <select
                    value={status}
                    disabled={isEditingDesignatedSuperAdmin || isEditingSelf || (Boolean(editingId) && !canDisableUser && !canEditUser)}
                    onChange={(e) => setStatus(e.target.value)}
                    className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg bg-white disabled:bg-[#FAF9F6]"
                  >
                    <option value="ACTIVE">সক্রিয় (Active)</option>
                    {!isEditingDesignatedSuperAdmin && (
                      <option value="INACTIVE">নিষ্ক্রিয় (Inactive)</option>
                    )}
                  </select>
                </div>
              </div>

              {role === 'MANAGER' && (
                <div>
                  <label className="block font-semibold text-[#1C1917] mb-1.5">
                    ম্যানেজারের জন্য বিভাগীয় সীমা (ঐচ্ছিক — খালি রাখলে অনুমোদিত মডিউলে সকল বিভাগ দেখা যাবে):
                  </label>
                  <div className="border border-[#E5E7EB] rounded-lg p-3 flex flex-wrap gap-3 max-h-32 overflow-y-auto bg-[#FAF9F6]">
                    {departmentsList.map((dept) => (
                      <label key={dept.id} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={isPermissionLocked}
                          checked={assignedDepartmentIds.includes(dept.id)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setAssignedDepartmentIds([...assignedDepartmentIds, dept.id]);
                            } else {
                              setAssignedDepartmentIds(
                                assignedDepartmentIds.filter((id) => id !== dept.id)
                              );
                            }
                          }}
                          className="rounded border-[#D6D3D1] text-[#14532D]"
                        />
                        <span className="font-medium text-[#1C1917]">{dept.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* Individual Module & Action Permission Matrix */}
              <div className="border border-[#D6D3D1] rounded-lg overflow-hidden">
                <div className="bg-[#FAF9F6] border-b border-[#E5E7EB] p-3.5 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Shield className="w-4 h-4 text-[#14532D]" />
                      <span className="font-bold text-[#1C1917] text-sm">
                        মডিউল ও অ্যাকশন পারমিশন ম্যাট্রিক্স
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#ECFDF5] border border-[#A7F3D0] text-[#14532D] font-mono-num font-bold text-[11px]">
                        {enabledPermissionTotal} / {TOTAL_PERMISSION_ACTIONS}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {!isPermissionLocked && (
                        <>
                          <button
                            type="button"
                            onClick={() => setAllPermissions(true)}
                            className="px-2.5 py-1 text-[11px] font-semibold bg-[#14532D] hover:bg-[#0F3F22] text-white rounded flex items-center gap-1"
                          >
                            <CheckSquare className="w-3 h-3" />
                            <span>সব সিলেক্ট করুন</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setAllPermissions(false)}
                            className="px-2.5 py-1 text-[11px] font-semibold bg-white hover:bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] rounded flex items-center gap-1"
                          >
                            <Square className="w-3 h-3" />
                            <span>সব আনসিলেক্ট করুন</span>
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => setAllModulesExpanded(true)}
                        className="px-2 py-1 text-[11px] font-medium bg-white hover:bg-[#F5F4EF] border border-[#D6D3D1] rounded"
                      >
                        সব প্রসারিত
                      </button>
                      <button
                        type="button"
                        onClick={() => setAllModulesExpanded(false)}
                        className="px-2 py-1 text-[11px] font-medium bg-white hover:bg-[#F5F4EF] border border-[#D6D3D1] rounded"
                      >
                        সব সংকুচিত
                      </button>
                    </div>
                  </div>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#78716C] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={permSearch}
                      onChange={(e) => setPermSearch(e.target.value)}
                      placeholder="মডিউল খুঁজুন..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs border border-[#D6D3D1] rounded-lg bg-white"
                    />
                  </div>
                </div>

                <div className="divide-y divide-[#E5E7EB] max-h-[380px] overflow-y-auto bg-white">
                  {filteredModules.map((mod) => {
                    const isExpanded = Boolean(expandedModules[mod.key]) || Boolean(permSearch.trim());
                    const modCount = isEditingDesignatedSuperAdmin
                      ? { enabled: mod.actions.length, total: mod.actions.length }
                      : countModuleEnabledPermissions(permissions, mod.key);
                    const allChecked = modCount.enabled === modCount.total;

                    return (
                      <div key={mod.key}>
                        <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-[#FAF9F6] transition-colors">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedModules((prev) => ({
                                ...prev,
                                [mod.key]: !prev[mod.key],
                              }))
                            }
                            className="flex items-center gap-2 text-left flex-1 min-w-0"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4 text-[#57534E] shrink-0" />
                            ) : (
                              <ChevronRight className="w-4 h-4 text-[#57534E] shrink-0" />
                            )}
                            <div className="min-w-0">
                              <div className="font-bold text-[#1C1917] flex items-center gap-2">
                                <span>{mod.label}</span>
                                <span
                                  className={`px-1.5 py-0.5 rounded font-mono-num text-[10px] font-bold border ${
                                    modCount.enabled === 0
                                      ? 'bg-[#FAF9F6] text-[#78716C] border-[#E5E7EB]'
                                      : modCount.enabled === modCount.total
                                      ? 'bg-[#ECFDF5] text-[#14532D] border-[#A7F3D0]'
                                      : 'bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]'
                                  }`}
                                >
                                  {modCount.enabled}/{modCount.total}
                                </span>
                              </div>
                              <div className="text-[11px] text-[#78716C] truncate">
                                {mod.description}
                              </div>
                            </div>
                          </button>

                          {!isPermissionLocked && (
                            <button
                              type="button"
                              onClick={() =>
                                toggleWholeModule(
                                  mod.key,
                                  mod.actions.map((a) => a.key),
                                  !allChecked
                                )
                              }
                              className={`px-2 py-1 text-[10px] font-semibold rounded border whitespace-nowrap ${
                                allChecked
                                  ? 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA] hover:bg-[#FEE2E2]'
                                  : 'bg-[#FAF9F6] text-[#14532D] border-[#D6D3D1] hover:bg-[#ECFDF5]'
                              }`}
                            >
                              {allChecked ? 'সব বাদ' : 'সব সিলেক্ট'}
                            </button>
                          )}
                        </div>

                        {isExpanded && (
                          <div className="px-4 pb-3 pt-1 pl-10 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 bg-[#FAF9F6]/60">
                            {mod.actions.map((act) => {
                              const checked =
                                isEditingDesignatedSuperAdmin ||
                                Boolean(
                                  (permissions[mod.key] as Record<string, boolean>)?.[act.key]
                                );
                              return (
                                <label
                                  key={act.key}
                                  className={`flex items-center gap-2 p-2 rounded border text-[11px] font-medium transition-colors ${
                                    checked
                                      ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#14532D]'
                                      : 'bg-white border-[#E5E7EB] text-[#57534E]'
                                  } ${isPermissionLocked ? 'cursor-not-allowed opacity-80' : 'cursor-pointer hover:border-[#14532D]'}`}
                                >
                                  <input
                                    type="checkbox"
                                    disabled={isPermissionLocked}
                                    checked={checked}
                                    onChange={() => toggleAction(mod.key, act.key)}
                                    className="rounded border-[#D6D3D1] text-[#14532D]"
                                  />
                                  <span className="leading-tight">
                                    {act.label || PERMISSION_ACTION_LABELS[act.key] || act.key}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {editingId ? (
                <div className="p-3.5 bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg space-y-2">
                  <div className="font-semibold text-[#1C1917]">পাসওয়ার্ড রিসেট (Firebase Auth)</div>
                  <p className="text-[11px] text-[#57534E]">
                    ব্যবহারকারীর ইমেইলে নিরাপদ পাসওয়ার্ড রিসেট লিংক পাঠাতে নিচের বাটনে ক্লিক করুন।
                  </p>
                  {resetFeedback && (
                    <div className="p-2 bg-[#ECFDF5] border border-[#A7F3D0] text-[#15803D] rounded text-[11px] font-medium">
                      {resetFeedback}
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={sendingReset}
                    onClick={handleSendUserResetEmail}
                    className="px-3.5 py-2 bg-white hover:bg-[#F5F4EF] border border-[#D6D3D1] text-[#1C1917] font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    <Mail className="w-3.5 h-3.5 text-[#14532D]" />
                    <span>{sendingReset ? 'ইমেইল পাঠানো হচ্ছে...' : 'পাসওয়ার্ড রিসেট ইমেইল পাঠান'}</span>
                  </button>
                </div>
              ) : (
                <div>
                  <label className="block font-semibold text-[#1C1917] mb-1">
                    প্রাথমিক পাসওয়ার্ড *
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="কমপক্ষে ৬ অক্ষর"
                    className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E5E7EB]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 bg-[#FAF9F6] hover:bg-[#F5F4EF] border border-[#D6D3D1] text-[#1C1917] rounded-lg"
                >
                  বাতিল
                </button>
                {!isPermissionLocked && (
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-4 py-2 bg-[#14532D] hover:bg-[#0F3F22] text-white font-semibold rounded-lg disabled:opacity-50"
                  >
                    {submitting ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="ব্যবহারকারী মুছে ফেলুন"
        message={
          deleteTarget
            ? `আপনি কি নিশ্চিত যে "${deleteTarget.name}" (${deleteTarget.email}) ইউজারটিকে স্থায়ীভাবে মুছে ফেলতে চান?`
            : ''
        }
        confirmLabel="হ্যাঁ, মুছে ফেলুন"
        loading={deleting}
        onConfirm={handleDeleteUser}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />
    </div>
  );
};

// ============================================================================
// 2. ACTIVITY LOGS VIEW (Strictly Super Admin Only)
// ============================================================================
export const ActivityLogsView: React.FC<AdminViewProps> = ({ showToast }) => {
  const { apiFetch, user: currentUser } = useAuth();
  const canViewLogs = hasPermission(currentUser, 'activity_logs', 'view');
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [moduleFilter, setModuleFilter] = useState('ALL');
  const [userSearch, setUserSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  useEffect(() => {
    if (!canViewLogs) {
      setLoading(false);
      return;
    }
    setLoading(true);
    activityLogService
      .list(apiFetch)
      .then((res) => setLogs(res))
      .catch((err) => showToast(err.message, 'error'))
      .finally(() => setLoading(false));
  }, [apiFetch, canViewLogs]);

  const modules = useMemo(() => {
    const s = new Set<string>();
    logs.forEach((l) => s.add(l.module));
    return Array.from(s);
  }, [logs]);

  const filteredLogs = useMemo(() => {
    return logs.filter((l) => {
      if (moduleFilter !== 'ALL' && l.module !== moduleFilter) return false;
      if (userSearch) {
        const q = userSearch.toLowerCase();
        const match =
          l.userName.toLowerCase().includes(q) ||
          l.action.toLowerCase().includes(q) ||
          l.recordInfo.toLowerCase().includes(q);
        if (!match) return false;
      }
      if (dateFilter) {
        const logDate = getDhakaDateYMDFromTimestamp(l.createdAt);
        if (logDate !== dateFilter) return false;
      }
      return true;
    });
  }, [logs, moduleFilter, userSearch, dateFilter]);

  if (!canViewLogs) {
    return (
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-10 text-center space-y-2">
        <Lock className="w-8 h-8 text-[#B91C1C] mx-auto" />
        <h3 className="text-base font-bold text-[#1C1917]">অনুমতি নেই</h3>
        <p className="text-xs text-[#57534E]">
          আপনার সিস্টেম অ্যাক্টিভিটি লগ দেখার অনুমতি নেই।
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-5 space-y-4">
        <div>
          <h2 className="text-lg font-bold text-[#1C1917]">
            সিস্টেম অ্যাক্টিভিটি ও অডিট লগ (Activity Log)
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
          <input
            type="text"
            value={userSearch}
            onChange={(e) => setUserSearch(e.target.value)}
            placeholder="ইউজার, অ্যাকশন বা রেকর্ড দিয়ে খুঁজুন..."
            className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white"
          />

          <select
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white"
          >
            <option value="ALL">সকল মডিউল (All Modules)</option>
            {modules.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg font-mono-num bg-white"
          />
        </div>
      </div>

      <div className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#57534E]">লোড হচ্ছে...</div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#57534E]">
            কোনো অ্যাক্টিভিটি লগ পাওয়া যায়নি।
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FAF9F6] border-b border-[#E5E7EB] font-semibold text-[#57534E]">
                <tr>
                  <th className="py-3 px-4">তারিখ ও সময়</th>
                  <th className="py-3 px-4">ব্যবহারকারী ও রোল</th>
                  <th className="py-3 px-4">মডিউল</th>
                  <th className="py-3 px-4">অ্যাকশন</th>
                  <th className="py-3 px-4">রেকর্ড / কর্মচারী</th>
                  <th className="py-3 px-4">পূর্বের মান → নতুন মান</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {filteredLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-[#FAF9F6] transition-colors">
                    <td className="py-3 px-4 font-mono-num text-[#57534E] whitespace-nowrap">
                      {l.createdAt && !Number.isNaN(new Date(l.createdAt).getTime())
                        ? new Date(l.createdAt).toLocaleString('bn-BD')
                        : '-'}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#1C1917]">{l.userName}</div>
                      <div className="text-[11px] text-[#78716C]">{l.userRole}</div>
                    </td>
                    <td className="py-3 px-4 font-medium text-[#1C1917]">{l.module}</td>
                    <td className="py-3 px-4 font-semibold text-[#14532D]">{l.action}</td>
                    <td className="py-3 px-4 text-[#1C1917]">{l.recordInfo}</td>
                    <td className="py-3 px-4 font-mono-num text-[11px] text-[#57534E] max-w-xs truncate">
                      {l.previousValue ? `পূর্ব: ${l.previousValue} | ` : ''}
                      {l.newValue ? `নতুন: ${l.newValue}` : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 3. SETTINGS VIEW (Password Change for all + Company Config for Super Admin)
// ============================================================================
export const SettingsView: React.FC<AdminViewProps> = ({ showToast }) => {
  const { apiFetch, user } = useAuth();
  const { language, setLanguage, t } = useLanguage();
  const canViewCompanySettings =
    hasPermission(user, 'settings', 'view') || hasPermission(user, 'settings', 'edit');
  const canEditCompanySettings = hasPermission(user, 'settings', 'edit');
  const canManageCompanyLogo = hasPermission(user, 'id_card', 'template_manage');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPass, setChangingPass] = useState(false);

  const [companyName, setCompanyName] = useState('হোম রেসিপি ফুডস্');
  const [companyAddress, setCompanyAddress] = useState('চট্টগ্রাম, বাংলাদেশ');
  const [companyPhone, setCompanyPhone] = useState('');
  const [companyEmail, setCompanyEmail] = useState('');
  const [standardMonthDays, setStandardMonthDays] = useState(30);
  const [fridayOvertimeEnabled, setFridayOvertimeEnabled] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [companyLogo, setCompanyLogo] = useState('');

  useEffect(() => {
    settingsService
      .get(apiFetch)
      .then((res) => {
        setCompanyName(res.companyName || 'হোম রেসিপি ফুডস্');
        setCompanyAddress(res.companyAddress || 'চট্টগ্রাম, বাংলাদেশ');
        setCompanyPhone(res.companyPhone || '');
        setCompanyEmail(res.companyEmail || '');
        setStandardMonthDays(res.standardMonthDays || 30);
        setFridayOvertimeEnabled(res.fridayOvertimeEnabled !== false);
      })
      .catch(() => {});

    idCardService
      .getSettings(apiFetch)
      .then((res) => {
        if (res?.companyLogo) {
          setCompanyLogo(res.companyLogo);
        }
      })
      .catch(() => {});
  }, [apiFetch]);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (changingPass) return;
    if (!currentPassword.trim()) {
      showToast('বর্তমান পাসওয়ার্ড লিখুন।', 'error');
      return;
    }
    if (newPassword.trim().length < 6) {
      showToast('নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast('নতুন পাসওয়ার্ড এবং নিশ্চিতকরণ পাসওয়ার্ড মিলছে না।', 'error');
      return;
    }
    setChangingPass(true);
    try {
      const res = await authService.changePassword(
        apiFetch,
        currentPassword,
        newPassword
      );
      showToast(res.message);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      showToast(err?.message || 'পাসওয়ার্ড পরিবর্তন করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setChangingPass(false);
    }
  };

  const handleSaveCompanySettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingSettings) return;
    const trimmedCompany = companyName.trim();
    const trimmedAddress = companyAddress.trim();
    const parsedDays = Math.round(Number(standardMonthDays));
    if (!trimmedCompany) {
      showToast('প্রতিষ্ঠানের নাম লিখুন।', 'error');
      return;
    }
    if (!trimmedAddress) {
      showToast('প্রতিষ্ঠানের ঠিকানা লিখুন।', 'error');
      return;
    }
    if (!Number.isFinite(parsedDays) || parsedDays < 28 || parsedDays > 31) {
      showToast('মাসিক বেতন গণনার আদর্শ দিন ২৮ থেকে ৩১-এর মধ্যে হতে হবে।', 'error');
      return;
    }
    setSavingSettings(true);
    try {
      await settingsService.update(apiFetch, {
        companyName: trimmedCompany,
        companyAddress: trimmedAddress,
        companyPhone: companyPhone.trim(),
        companyEmail: companyEmail.trim(),
        standardMonthDays: parsedDays,
        fridayOvertimeEnabled,
      });
      showToast('কোম্পানি ও বেতন সেটিংস সফলভাবে সংরক্ষণ করা হয়েছে।');
    } catch (err: any) {
      showToast(err?.message || 'সেটিংস সংরক্ষণ করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* User-wise Language Preference Switcher */}
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-[#14532D] shrink-0">
              <Globe className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#1C1917]">
                {t.settings.languageTitle}
              </h3>
              <p className="text-xs text-[#57534E] mt-0.5">
                {t.settings.languageSubtitle}
              </p>
            </div>
          </div>

          <div
            className="inline-flex items-center bg-[#F5F4EF] border border-[#E5E7EB] p-1 rounded-lg text-xs font-semibold shrink-0 self-start sm:self-auto"
            role="group"
            aria-label={t.settings.languageTitle}
          >
            <button
              type="button"
              onClick={() => {
                setLanguage('en');
                showToast(t.settings.languageChangedEn, 'success');
              }}
              className={`px-4 py-2 rounded-md transition-colors cursor-pointer ${
                language === 'en'
                  ? 'bg-[#14532D] text-white'
                  : 'text-[#57534E] hover:text-[#1C1917]'
              }`}
            >
              {t.settings.languageEnglish}
            </button>
            <button
              type="button"
              onClick={() => {
                setLanguage('bn');
                showToast(t.settings.languageChangedBn, 'success');
              }}
              className={`px-4 py-2 rounded-md transition-colors cursor-pointer ${
                language === 'bn'
                  ? 'bg-[#14532D] text-white'
                  : 'text-[#57534E] hover:text-[#1C1917]'
              }`}
            >
              {t.settings.languageBangla}
            </button>
          </div>
        </div>
        <p className="text-[11px] text-[#78716C] mt-3 pt-3 border-t border-[#E5E7EB]">
          {t.settings.languageSavedNote}
        </p>
      </div>

      <PWAInstallButton variant="settings" />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Password Change Card */}
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-6">
        <div className="flex items-center gap-2 pb-4 border-b border-[#E5E7EB]">
          <KeyRound className="w-5 h-5 text-[#14532D]" />
          <div>
            <h3 className="text-base font-bold text-[#1C1917]">{t.settings.passwordTitle}</h3>
            <p className="text-xs text-[#57534E]">{t.settings.passwordSubtitle}</p>
          </div>
        </div>

        <form onSubmit={handlePasswordChange} className="space-y-4 mt-5 text-xs">
          <div>
            <label className="block font-semibold text-[#1C1917] mb-1">
              {t.settings.currentPassword}
            </label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg"
            />
          </div>

          <div>
            <label className="block font-semibold text-[#1C1917] mb-1">
              {t.settings.newPassword}
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg"
            />
          </div>

          <div>
            <label className="block font-semibold text-[#1C1917] mb-1">
              {t.settings.confirmNewPassword}
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg"
            />
          </div>

          <button
            type="submit"
            disabled={changingPass}
            className="px-5 py-2.5 bg-[#14532D] hover:bg-[#0F3F22] text-white font-semibold rounded-lg transition-colors"
          >
            {changingPass ? t.settings.updatingPassword : t.settings.updatePassword}
          </button>
        </form>
      </div>

      {/* Company & Calculation Settings */}
      {canViewCompanySettings && (
        <div className="bg-white border border-[#E5E7EB] rounded-lg p-6">
          <div className="flex items-center gap-2 pb-4 border-b border-[#E5E7EB]">
            <Shield className="w-5 h-5 text-[#14532D]" />
            <div>
              <h3 className="text-base font-bold text-[#1C1917]">
                {t.settings.companyTitle}
              </h3>
              <p className="text-xs text-[#57534E]">
                {canEditCompanySettings
                  ? t.settings.companySubtitleEdit
                  : t.settings.companySubtitleView}
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveCompanySettings} className="space-y-4 mt-5 text-xs">
            {/* Company Logo Upload & Global Optimization */}
            {canEditCompanySettings && canManageCompanyLogo && (
              <div className="p-4 bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg space-y-2">
                <OptimizedImageUploader
                  label={t.settings.companyLogoLabel}
                  category="COMPANY_LOGO"
                  storageFolder="company-assets"
                  customFileName="company_logo"
                  currentImageUrl={companyLogo}
                  aspectRatioHint="স্বচ্ছ ব্যাকগ্রাউন্ড PNG / WebP (Transparency সংরক্ষিত)"
                  onUploadSuccess={async (res) => {
                    setCompanyLogo(res.downloadUrl);
                    try {
                      await idCardService.updateSettings(apiFetch, { companyLogo: res.downloadUrl });
                      showToast(
                        `কোম্পানি লোগো সফলভাবে অপটিমাইজ ও গ্লোবালি আপডেট হয়েছে (${res.savingsPercent}% সাইজ কমেছে)!`,
                        'success'
                      );
                    } catch (err: any) {
                      showToast(err.message || 'লোগো আপডেট ব্যর্থ হয়েছে।', 'error');
                    }
                  }}
                  onImageRemove={async () => {
                    setCompanyLogo('');
                    try {
                      await idCardService.updateSettings(apiFetch, { companyLogo: '' });
                      showToast('কাস্টম লোগো সরানো হয়েছে। ডিফল্ট ভেক্টর লোগো সক্রিয়।', 'success');
                    } catch (err: any) {
                      showToast(err.message || 'লোগো সরাতে ব্যর্থ হয়েছে।', 'error');
                    }
                  }}
                  onError={(err) => showToast(err, 'error')}
                />
              </div>
            )}

            <div>
              <label className="block font-semibold text-[#1C1917] mb-1">
                {t.settings.companyName}
              </label>
              <input
                type="text"
                required
                disabled={!canEditCompanySettings}
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg disabled:bg-[#FAF9F6]"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#1C1917] mb-1">
                {t.settings.companyAddress}
              </label>
              <input
                type="text"
                required
                disabled={!canEditCompanySettings}
                value={companyAddress}
                onChange={(e) => setCompanyAddress(e.target.value)}
                className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg disabled:bg-[#FAF9F6]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-[#1C1917] mb-1">
                  {t.settings.phoneNumber}
                </label>
                <input
                  type="text"
                  disabled={!canEditCompanySettings}
                  value={companyPhone}
                  onChange={(e) => setCompanyPhone(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg font-mono-num disabled:bg-[#FAF9F6]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#1C1917] mb-1">
                  {t.settings.email}
                </label>
                <input
                  type="email"
                  disabled={!canEditCompanySettings}
                  value={companyEmail}
                  onChange={(e) => setCompanyEmail(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg disabled:bg-[#FAF9F6]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-[#1C1917] mb-1">
                  {t.settings.standardMonthDays}
                </label>
                <input
                  type="number"
                  min={28}
                  max={31}
                  disabled={!canEditCompanySettings}
                  value={standardMonthDays}
                  onChange={(e) => setStandardMonthDays(Number(e.target.value))}
                  className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg font-mono-num disabled:bg-[#FAF9F6]"
                />
              </div>
              <div className="flex items-center pt-5">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canEditCompanySettings}
                    checked={fridayOvertimeEnabled}
                    onChange={(e) => setFridayOvertimeEnabled(e.target.checked)}
                    className="rounded border-[#D6D3D1] text-[#14532D]"
                  />
                  <span className="font-semibold text-[#1C1917]">
                    {t.settings.fridayOvertimeEnabled}
                  </span>
                </label>
              </div>
            </div>

            {canEditCompanySettings && (
              <button
                type="submit"
                disabled={savingSettings}
                className="px-5 py-2.5 bg-[#1C1917] hover:bg-[#292524] text-white font-semibold rounded-lg flex items-center gap-1.5 transition-colors disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{savingSettings ? t.common.saving : t.settings.saveSettings}</span>
              </button>
            )}
          </form>
        </div>
      )}
      </div>
    </div>
  );
};
