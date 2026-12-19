import React, { useEffect, useState } from 'react';
import { Plus, Edit2, Trash2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import {
  departmentService,
  designationService,
  userManagementService,
} from '../services/firebaseServices.ts';
import { hasPermission } from '../shared/permissions.ts';

interface OrgProps {
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

export const DepartmentsView: React.FC<OrgProps> = ({ showToast }) => {
  const { apiFetch, user } = useAuth();
  const canAdd = hasPermission(user, 'departments', 'add');
  const canEdit = hasPermission(user, 'departments', 'edit');
  const canDelete = hasPermission(user, 'departments', 'delete');
  const canLoadManagers =
    canAdd || canEdit || hasPermission(user, 'users', 'view');

  const [departments, setDepartments] = useState<any[]>([]);
  const [managers, setManagers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [selectedManagerIds, setSelectedManagerIds] = useState<number[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [modalError, setModalError] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<any>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const depts = await departmentService.list(apiFetch);
      setDepartments(depts);
      if (canLoadManagers) {
        const allUsers = await userManagementService.list(apiFetch).catch(() => []);
        setManagers(allUsers.filter((u: any) => u.role === 'MANAGER'));
      }
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleOpenAdd = () => {
    setEditingId(null);
    setName('');
    setDescription('');
    setStatus('ACTIVE');
    setSelectedManagerIds([]);
    setModalError('');
    setModalOpen(true);
  };

  const handleOpenEdit = (dept: any) => {
    setEditingId(dept.id);
    setName(dept.name);
    setDescription(dept.description || '');
    setStatus(dept.status);
    setSelectedManagerIds((dept.assignedManagers || []).map((m: any) => m.id));
    setModalError('');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setModalError('');
    const trimmedName = name.trim();
    if (!trimmedName) {
      const msg = 'অনুগ্রহ করে বিভাগের নাম লিখুন।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    setSubmitting(true);
    try {
      if (editingId) {
        await departmentService.update(apiFetch, editingId, {
          name: trimmedName,
          description: description.trim(),
          status,
          managerIds: selectedManagerIds,
        });
        showToast('বিভাগের তথ্য আপডেট করা হয়েছে।');
      } else {
        await departmentService.create(apiFetch, {
          name: trimmedName,
          description: description.trim(),
          status,
          managerIds: selectedManagerIds,
        });
        showToast('নতুন বিভাগ তৈরি করা হয়েছে।');
      }
      setModalOpen(false);
      await loadData();
    } catch (err: any) {
      const msg = err?.message || 'বিভাগ সংরক্ষণ করতে সমস্যা হয়েছে।';
      setModalError(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await departmentService.remove(apiFetch, deleteTarget.id);
      showToast('বিভাগ মুছে ফেলা হয়েছে।');
      setDeleteTarget(null);
      await loadData();
    } catch (err: any) {
      showToast(err?.message || 'বিভাগ মুছে ফেলতে সমস্যা হয়েছে।', 'error');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-[#1C1917]">বিভাগ ব্যবস্থাপনা (Departments)</h2>
        </div>
        {canAdd && (
          <button
            onClick={handleOpenAdd}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg flex items-center gap-1.5 whitespace-nowrap transition-colors self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>নতুন বিভাগ যোগ করুন</span>
          </button>
        )}
      </div>

      <div className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#57534E]">লোড হচ্ছে...</div>
        ) : departments.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#57534E]">কোনো বিভাগ পাওয়া যায়নি।</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#FAF9F6] border-b border-[#E5E7EB] text-xs font-semibold text-[#57534E]">
                <tr>
                  <th className="py-3 px-6">বিভাগের নাম</th>
                  <th className="py-3 px-6">বিবরণ</th>
                  <th className="py-3 px-6">নিযুক্ত ম্যানেজার</th>
                  <th className="py-3 px-6 text-right">কর্মচারী সংখ্যা</th>
                  <th className="py-3 px-6">স্ট্যাটাস</th>
                  {(canEdit || canDelete) && <th className="py-3 px-6 text-right">অ্যাকশন</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {departments.map((dept) => (
                  <tr key={dept.id} className="hover:bg-[#FAF9F6] transition-colors">
                    <td className="py-3.5 px-6 font-semibold text-[#1C1917]">{dept.name}</td>
                    <td className="py-3.5 px-6 text-[#57534E] text-xs">{dept.description || '-'}</td>
                    <td className="py-3.5 px-6 text-xs text-[#1C1917]">
                      {dept.assignedManagers?.length > 0
                        ? dept.assignedManagers.map((m: any) => m.name).join(' · ')
                        : <span className="text-[#78716C]">কোনো ম্যানেজার নিযুক্ত নেই</span>}
                    </td>
                    <td className="py-3.5 px-6 text-right font-mono-num font-semibold text-[#1C1917]">
                      {dept.employeeCount} জন
                    </td>
                    <td className="py-3.5 px-6 text-xs">
                      <span
                        className={
                          dept.status === 'ACTIVE'
                            ? 'text-[#15803D] font-semibold'
                            : 'text-[#78716C]'
                        }
                      >
                        {dept.status === 'ACTIVE' ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                      </span>
                    </td>
                    {(canEdit || canDelete) && (
                      <td className="py-3.5 px-6 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {canEdit && (
                            <button
                              onClick={() => handleOpenEdit(dept)}
                              className="p-1.5 text-[#57534E] hover:text-[#1C1917] hover:bg-[#F5F4EF] rounded-md transition-colors"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              onClick={() => setDeleteTarget(dept)}
                              className="p-1.5 text-[#57534E] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-md transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/45 p-4">
          <div className="bg-white border border-[#E5E7EB] rounded-lg max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 shadow-lg">
            <div className="flex items-center justify-between pb-4 border-b border-[#E5E7EB]">
              <h3 className="text-base font-bold text-[#1C1917]">
                {editingId ? 'বিভাগ সম্পাদনা করুন' : 'নতুন বিভাগ যোগ করুন'}
              </h3>
              <button onClick={() => setModalOpen(false)} className="text-[#57534E] hover:text-[#1C1917]">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 mt-4 text-xs">
              {modalError && (
                <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-lg font-medium">
                  {modalError}
                </div>
              )}
              <div>
                <label className="block font-semibold text-[#1C1917] mb-1">
                  বিভাগের নাম *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="যেমন: Production, Bakery, Sales"
                  className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#1C1917] mb-1">বিবরণ</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#1C1917] mb-1">স্ট্যাটাস</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg bg-white"
                >
                  <option value="ACTIVE">সক্রিয় (Active)</option>
                  <option value="INACTIVE">নিষ্ক্রিয় (Inactive)</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-[#1C1917] mb-1.5">
                  বিভাগীয় ম্যানেজার নির্ধারণ করুন (একাধিক নির্বাচন করা যাবে)
                </label>
                <div className="border border-[#E5E7EB] rounded-lg p-3 space-y-2 max-h-36 overflow-y-auto bg-[#FAF9F6]">
                  {managers.length === 0 ? (
                    <p className="text-[#78716C]">কোনো ম্যানেজার অ্যাকাউন্ট নেই।</p>
                  ) : (
                    managers.map((mgr) => (
                      <label key={mgr.id} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedManagerIds.includes(mgr.id)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedManagerIds([...selectedManagerIds, mgr.id]);
                            } else {
                              setSelectedManagerIds(
                                selectedManagerIds.filter((id) => id !== mgr.id)
                              );
                            }
                          }}
                          className="rounded border-[#D6D3D1] text-[#14532D]"
                        />
                        <span className="text-[#1C1917] font-medium">{mgr.name}</span>
                        <span className="text-[#78716C]">({mgr.email})</span>
                      </label>
                    ))
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E5E7EB]">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 bg-[#FAF9F6] hover:bg-[#F5F4EF] border border-[#D6D3D1] text-[#1C1917] rounded-lg disabled:opacity-50"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 bg-[#14532D] hover:bg-[#0F3F22] text-white font-semibold rounded-lg disabled:opacity-50"
                >
                  {submitting ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        message={`আপনি কি নিশ্চিতভাবে "${deleteTarget?.name}" বিভাগটি মুছে ফেলতে চান?`}
        loading={deleting}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={handleDelete}
      />
    </div>
  );
};

export const DesignationsView: React.FC<OrgProps> = ({ showToast }) => {
  const { apiFetch, user } = useAuth();
  const canAdd = hasPermission(user, 'designations', 'add');
  const canEdit = hasPermission(user, 'designations', 'edit');
  const canDelete = hasPermission(user, 'designations', 'delete');

  const [designations, setDesignations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [modalError, setModalError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<any>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await designationService.list(apiFetch);
      setDesignations(res);
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setModalError('');
    const trimmedName = name.trim();
    if (!trimmedName) {
      const msg = 'অনুগ্রহ করে পদবির নাম লিখুন।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    setSubmitting(true);
    try {
      if (editingId) {
        await designationService.update(apiFetch, editingId, {
          name: trimmedName,
          description: description.trim(),
          status,
        });
        showToast('পদবি আপডেট করা হয়েছে।');
      } else {
        await designationService.create(apiFetch, {
          name: trimmedName,
          description: description.trim(),
          status,
        });
        showToast('নতুন পদবি যুক্ত করা হয়েছে।');
      }
      setModalOpen(false);
      await loadData();
    } catch (err: any) {
      const msg = err?.message || 'পদবি সংরক্ষণ করতে সমস্যা হয়েছে।';
      setModalError(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await designationService.remove(apiFetch, deleteTarget.id);
      showToast('পদবি মুছে ফেলা হয়েছে।');
      setDeleteTarget(null);
      await loadData();
    } catch (err: any) {
      showToast(err?.message || 'পদবি মুছে ফেলতে সমস্যা হয়েছে।', 'error');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-[#1C1917]">পদবি ব্যবস্থাপনা (Designations)</h2>
        </div>
        {canAdd && (
          <button
            onClick={() => {
              setEditingId(null);
              setName('');
              setDescription('');
              setStatus('ACTIVE');
              setModalError('');
              setModalOpen(true);
            }}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg flex items-center gap-1.5 transition-colors self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>নতুন পদবি যোগ করুন</span>
          </button>
        )}
      </div>

      <div className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#57534E]">লোড হচ্ছে...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#FAF9F6] border-b border-[#E5E7EB] text-xs font-semibold text-[#57534E]">
                <tr>
                  <th className="py-3 px-6">পদবির নাম</th>
                  <th className="py-3 px-6">বিবরণ</th>
                  <th className="py-3 px-6 text-right">কর্মচারী সংখ্যা</th>
                  <th className="py-3 px-6">স্ট্যাটাস</th>
                  {(canEdit || canDelete) && <th className="py-3 px-6 text-right">অ্যাকশন</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {designations.map((ds) => (
                  <tr key={ds.id} className="hover:bg-[#FAF9F6] transition-colors">
                    <td className="py-3.5 px-6 font-semibold text-[#1C1917]">{ds.name}</td>
                    <td className="py-3.5 px-6 text-xs text-[#57534E]">{ds.description || '-'}</td>
                    <td className="py-3.5 px-6 text-right font-mono-num font-semibold text-[#1C1917]">
                      {ds.employeeCount} জন
                    </td>
                    <td className="py-3.5 px-6 text-xs">
                      <span
                        className={
                          ds.status === 'ACTIVE'
                            ? 'text-[#15803D] font-semibold'
                            : 'text-[#78716C]'
                        }
                      >
                        {ds.status === 'ACTIVE' ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                      </span>
                    </td>
                    {(canEdit || canDelete) && (
                      <td className="py-3.5 px-6 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {canEdit && (
                            <button
                              onClick={() => {
                                setEditingId(ds.id);
                                setName(ds.name);
                                setDescription(ds.description || '');
                                setStatus(ds.status);
                                setModalError('');
                                setModalOpen(true);
                              }}
                              className="p-1.5 text-[#57534E] hover:text-[#1C1917] hover:bg-[#F5F4EF] rounded-md transition-colors"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              onClick={() => setDeleteTarget(ds)}
                              className="p-1.5 text-[#57534E] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-md transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/45 p-4">
          <div className="bg-white border border-[#E5E7EB] rounded-lg max-w-md w-full max-h-[90vh] overflow-y-auto p-6 shadow-lg">
            <div className="flex items-center justify-between pb-3 border-b border-[#E5E7EB]">
              <h3 className="text-base font-bold text-[#1C1917]">
                {editingId ? 'পদবি সম্পাদনা করুন' : 'নতুন পদবি যোগ করুন'}
              </h3>
              <button onClick={() => setModalOpen(false)} className="text-[#57534E] hover:text-[#1C1917]">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4 mt-4 text-xs">
              {modalError && (
                <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-lg font-medium">
                  {modalError}
                </div>
              )}
              <div>
                <label className="block font-semibold text-[#1C1917] mb-1">পদবির নাম *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="যেমন: Supervisor, Salesman, Worker"
                  className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#1C1917] mb-1">বিবরণ</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#1C1917] mb-1">স্ট্যাটাস</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg bg-white"
                >
                  <option value="ACTIVE">সক্রিয় (Active)</option>
                  <option value="INACTIVE">নিষ্ক্রিয় (Inactive)</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-[#E5E7EB]">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 bg-[#FAF9F6] hover:bg-[#F5F4EF] border border-[#D6D3D1] text-[#1C1917] rounded-lg disabled:opacity-50"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 bg-[#14532D] hover:bg-[#0F3F22] text-white font-semibold rounded-lg disabled:opacity-50"
                >
                  {submitting ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        message={`আপনি কি নিশ্চিতভাবে "${deleteTarget?.name}" পদবিটি মুছে ফেলতে চান?`}
        loading={deleting}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={handleDelete}
      />
    </div>
  );
};
