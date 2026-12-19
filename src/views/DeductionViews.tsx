import React, { useEffect, useState, useMemo } from 'react';
import { Plus, Edit2, Trash2, X, CheckCircle2, XCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { hasPermission } from '../shared/permissions.ts';
import { BENGALI_MONTHS, formatTaka } from '../utils/formatters.ts';
import {
  getDhakaNowParts,
  getDhakaTodayYMD,
  getSelectableYears,
} from '../shared/dhakaCalendar.ts';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import {
  snackPurchaseService,
  advanceService,
  employeeService,
  departmentService,
} from '../services/firebaseServices.ts';
import {
  DEFAULT_SNACK_DISCOUNT_PERCENT,
  calculateSnackDiscount,
  normalizeLooseYMD,
  previewSnackDiscount,
  resolveSnackRecordAmounts,
} from '../shared/snackDiscount.ts';

interface DeductionProps {
  onSelectEmployee: (id: number) => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

export const SnacksView: React.FC<DeductionProps> = ({ onSelectEmployee, showToast }) => {
  const { apiFetch, user } = useAuth();
  const canAddSnack = hasPermission(user, 'snacks', 'add');
  const canEditSnack = hasPermission(user, 'snacks', 'edit');
  const canDeleteSnack = hasPermission(user, 'snacks', 'delete');
  const canViewProfile = hasPermission(user, 'employee_profile', 'view');
  const [snacksList, setSnacksList] = useState<any[]>([]);
  const [employeesList, setEmployeesList] = useState<any[]>([]);
  const [departmentsList, setDepartmentsList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const dhakaNow = getDhakaNowParts();
  const [selectedMonth, setSelectedMonth] = useState(dhakaNow.month);
  const [selectedYear, setSelectedYear] = useState(dhakaNow.year);
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [empFilter, setEmpFilter] = useState('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [employeeId, setEmployeeId] = useState('');
  const [date, setDate] = useState(dhakaNow.ymd);
  const [itemDescription, setItemDescription] = useState('বিকালের নাস্তা');
  const [quantity, setQuantity] = useState('1');
  const [amount, setAmount] = useState('50');
  const [discountPercent, setDiscountPercent] = useState(
    String(DEFAULT_SNACK_DISCOUNT_PERCENT)
  );
  const [remarks, setRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [modalError, setModalError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<any>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [snks, emps, depts] = await Promise.all([
        snackPurchaseService.list(apiFetch),
        employeeService.list(apiFetch),
        departmentService.list(apiFetch),
      ]);
      setSnacksList(snks);
      setEmployeesList(emps);
      setDepartmentsList(depts);
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const ymPrefix = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;

  const filteredSnacks = useMemo(() => {
    return snacksList.filter((s) => {
      if (!normalizeLooseYMD(s.date).startsWith(ymPrefix)) return false;
      if (deptFilter !== 'ALL' && String(s.departmentId) !== deptFilter) return false;
      if (empFilter !== 'ALL' && String(s.employeeId) !== empFilter) return false;
      return true;
    });
  }, [snacksList, ymPrefix, deptFilter, empFilter]);

  const snackTotals = useMemo(() => {
    let gross = 0;
    let discount = 0;
    let net = 0;
    for (const s of filteredSnacks) {
      const r = resolveSnackRecordAmounts(s);
      gross += r.grossAmount;
      discount += r.discountAmount;
      net += r.netAmount;
    }
    return {
      gross: Math.round(gross),
      discount: Math.round(discount),
      net: Math.round(net),
    };
  }, [filteredSnacks]);

  const liveDiscountPreview = useMemo(
    () => previewSnackDiscount(amount, discountPercent),
    [amount, discountPercent]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setModalError('');
    if (!editingId && !employeeId) {
      const msg = 'অনুগ্রহ করে একজন কর্মচারী নির্বাচন করুন।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    if (!date) {
      const msg = 'অনুগ্রহ করে তারিখ নির্বাচন করুন।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    const trimmedDesc = itemDescription.trim();
    if (!trimmedDesc) {
      const msg = 'অনুগ্রহ করে আইটেম বা বিবরণ লিখুন।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    const parsedQty = Math.round(Number(quantity));
    if (!Number.isFinite(parsedQty) || parsedQty < 1) {
      const msg = 'পরিমাণ অবশ্যই কমপক্ষে ১ হতে হবে।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }

    let computedDiscount;
    try {
      computedDiscount = calculateSnackDiscount(amount, discountPercent);
    } catch (calcErr: any) {
      const msg = calcErr?.message || 'টাকার পরিমাণ বা ডিসকাউন্ট সঠিক নয়।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }

    setSubmitting(true);
    try {
      if (editingId) {
        await snackPurchaseService.update(apiFetch, editingId, {
          date,
          itemDescription: trimmedDesc,
          quantity: parsedQty,
          grossAmount: computedDiscount.grossAmount,
          discountPercent: computedDiscount.discountPercent,
          discountAmount: computedDiscount.discountAmount,
          netAmount: computedDiscount.netAmount,
          amount: computedDiscount.netAmount,
          remarks: remarks.trim(),
        });
        showToast('নাস্তা ক্রয়ের তথ্য আপডেট করা হয়েছে।');
      } else {
        await snackPurchaseService.create(apiFetch, {
          employeeId: Number(employeeId),
          date,
          itemDescription: trimmedDesc,
          quantity: parsedQty,
          grossAmount: computedDiscount.grossAmount,
          discountPercent: computedDiscount.discountPercent,
          discountAmount: computedDiscount.discountAmount,
          netAmount: computedDiscount.netAmount,
          amount: computedDiscount.netAmount,
          remarks: remarks.trim(),
        });
        showToast('নাস্তা ক্রয়ের রেকর্ড সফলভাবে সংরক্ষণ করা হয়েছে।');
      }
      const [savedYr, savedMo] = date.split('-').map(Number);
      if (savedYr && savedMo) {
        if (savedYr !== selectedYear) setSelectedYear(savedYr);
        if (savedMo !== selectedMonth) setSelectedMonth(savedMo);
      }
      setModalOpen(false);
      await loadData();
      window.dispatchEvent(new Event('hr-employee-updated'));
    } catch (err: any) {
      const msg = err?.message || 'নাস্তা ক্রয়ের রেকর্ড সংরক্ষণ করতে সমস্যা হয়েছে।';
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
      await snackPurchaseService.remove(apiFetch, deleteTarget.id);
      showToast('নাস্তা ক্রয়ের রেকর্ড মুছে ফেলা হয়েছে।');
      setDeleteTarget(null);
      await loadData();
      window.dispatchEvent(new Event('hr-employee-updated'));
    } catch (err: any) {
      showToast(err?.message || 'নাস্তা ক্রয়ের রেকর্ড মুছে ফেলতে সমস্যা হয়েছে।', 'error');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-[#1C1917]">
              নাস্তা ক্রয় ব্যবস্থাপনা (Snack Purchase)
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg px-3.5 py-1.5 text-right">
              <div className="text-[11px] text-[#57534E]">মোট নেট নাস্তার বিল (সেলারিতে কর্তন)</div>
              <div className="text-sm font-bold font-mono-num text-[#B91C1C]">
                {formatTaka(snackTotals.net)}
              </div>
              {snackTotals.discount > 0 && (
                <div className="text-[10px] font-mono-num text-[#14532D]">
                  মোট {formatTaka(snackTotals.gross)} − ছাড় {formatTaka(snackTotals.discount)}
                </div>
              )}
            </div>
            {canAddSnack && (
              <button
                onClick={() => {
                  const firstActive =
                    employeesList.find((e) => e.employmentStatus === 'Active') || employeesList[0];
                  setEditingId(null);
                  setEmployeeId(firstActive?.id ? String(firstActive.id) : '');
                  setDate(getDhakaTodayYMD());
                  setItemDescription('নাস্তা ক্রয়');
                  setQuantity('1');
                  setAmount('50');
                  setDiscountPercent(String(DEFAULT_SNACK_DISCOUNT_PERCENT));
                  setRemarks('');
                  setModalError('');
                  setModalOpen(true);
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>নাস্তা ক্রয় যোগ করুন</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(Number(e.target.value))}
            className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white"
          >
            {BENGALI_MONTHS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>

          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white font-mono-num"
          >
            {getSelectableYears(selectedYear).map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>

          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white"
          >
            <option value="ALL">সকল বিভাগ</option>
            {departmentsList.map((d) => (
              <option key={d.id} value={String(d.id)}>
                {d.name}
              </option>
            ))}
          </select>

          <select
            value={empFilter}
            onChange={(e) => setEmpFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white"
          >
            <option value="ALL">সকল কর্মচারী</option>
            {employeesList.map((e) => (
              <option key={e.id} value={String(e.id)}>
                {e.fullName} ({e.employeeCode})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#57534E]">লোড হচ্ছে...</div>
        ) : filteredSnacks.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#57534E]">
            এই মাসে কোনো নাস্তা ক্রয়ের রেকর্ড পাওয়া যায়নি।
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm min-w-[880px]">
              <thead className="bg-[#FAF9F6] border-b border-[#E5E7EB] text-xs font-semibold text-[#57534E]">
                <tr>
                  <th className="py-3 px-4">কর্মচারী</th>
                  <th className="py-3 px-4">বিভাগ</th>
                  <th className="py-3 px-4">তারিখ</th>
                  <th className="py-3 px-4">আইটেম / বিবরণ</th>
                  <th className="py-3 px-4 text-right">পরিমাণ</th>
                  <th className="py-3 px-4 text-right">মোট মূল্য</th>
                  <th className="py-3 px-4 text-right">ডিসকাউন্ট</th>
                  <th className="py-3 px-4 text-right">নেট বিল</th>
                  <th className="py-3 px-4">মন্তব্য</th>
                  <th className="py-3 px-4">যুক্ত করেছেন</th>
                  {(canEditSnack || canDeleteSnack) && (
                    <th className="py-3 px-4 text-right">অ্যাকশন</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {filteredSnacks.map((sn) => {
                  const resolved = resolveSnackRecordAmounts(sn);
                  return (
                    <tr key={sn.id} className="hover:bg-[#FAF9F6] transition-colors">
                      <td className="py-3 px-4">
                        {canViewProfile ? (
                          <button
                            onClick={() => onSelectEmployee(sn.employeeId)}
                            className="font-semibold text-[#1C1917] hover:text-[#14532D] hover:underline text-left"
                          >
                            {sn.employeeName}
                          </button>
                        ) : (
                          <div className="font-semibold text-[#1C1917]">{sn.employeeName}</div>
                        )}
                        <div className="text-[11px] font-mono-num text-[#78716C]">
                          {sn.employeeCode}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#57534E]">{sn.departmentName}</td>
                      <td className="py-3 px-4 font-mono-num text-xs text-[#1C1917]">{sn.date}</td>
                      <td className="py-3 px-4 text-xs font-medium text-[#1C1917]">
                        {sn.itemDescription}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-xs text-[#1C1917]">
                        {sn.quantity}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-xs text-[#57534E]">
                        {formatTaka(resolved.grossAmount)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-xs text-[#14532D]">
                        {resolved.discountPercent > 0 ? (
                          <div>
                            <div className="font-semibold">{resolved.discountPercent}%</div>
                            <div className="text-[10px]">−{formatTaka(resolved.discountAmount)}</div>
                          </div>
                        ) : (
                          <span className="text-[#78716C]">0%</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num font-bold text-[#B91C1C]">
                        {formatTaka(resolved.netAmount)}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#57534E]">{sn.remarks || '-'}</td>
                      <td className="py-3 px-4 text-xs text-[#57534E]">{sn.addedByName}</td>
                      {(canEditSnack || canDeleteSnack) && (
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1">
                            {canEditSnack && (
                              <button
                                onClick={() => {
                                  const editResolved = resolveSnackRecordAmounts(sn);
                                  setEditingId(sn.id);
                                  setEmployeeId(String(sn.employeeId));
                                  setDate(sn.date);
                                  setItemDescription(sn.itemDescription);
                                  setQuantity(String(sn.quantity));
                                  // Always load GROSS amount and stored discount % (0% for legacy records)
                                  setAmount(String(editResolved.grossAmount));
                                  setDiscountPercent(String(editResolved.discountPercent));
                                  setRemarks(sn.remarks || '');
                                  setModalError('');
                                  setModalOpen(true);
                                }}
                                className="p-1.5 text-[#57534E] hover:text-[#1C1917] hover:bg-[#F5F4EF] rounded-md transition-colors"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                            )}
                            {canDeleteSnack && (
                              <button
                                onClick={() => setDeleteTarget(sn)}
                                className="p-1.5 text-[#57534E] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-md transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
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
                {editingId ? 'নাস্তা ক্রয় সম্পাদনা করুন' : 'নতুন নাস্তা ক্রয় যুক্ত করুন'}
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
              {!editingId && (
                <div>
                  <label className="block font-semibold text-[#1C1917] mb-1">কর্মচারী *</label>
                  <select
                    required
                    value={employeeId}
                    onChange={(e) => setEmployeeId(e.target.value)}
                    className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg bg-white"
                  >
                    <option value="">নির্বাচন করুন</option>
                    {employeesList.map((emp) => (
                      <option key={emp.id} value={String(emp.id)}>
                        {emp.fullName} ({emp.employeeCode}) - {emp.departmentName}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block font-semibold text-[#1C1917] mb-1">তারিখ *</label>
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg font-mono-num"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#1C1917] mb-1">
                  আইটেম / বিবরণ (Item/Description) *
                </label>
                <input
                  type="text"
                  required
                  value={itemDescription}
                  onChange={(e) => setItemDescription(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-[#1C1917] mb-1">পরিমাণ (Qty)</label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#1C1917] mb-1">মোট মূল্য (৳) *</label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#1C1917] mb-1">ডিসকাউন্ট (%) *</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    required
                    value={discountPercent}
                    onChange={(e) => setDiscountPercent(e.target.value)}
                    className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg font-mono-num"
                  />
                </div>
              </div>

              {/* Live Discount Calculation Preview */}
              <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] p-3 space-y-1.5">
                {liveDiscountPreview.errorMessage ? (
                  <div className="text-[11px] font-semibold text-[#B91C1C]">
                    {liveDiscountPreview.errorMessage}
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between text-[#57534E]">
                      <span>মোট নাস্তার মূল্য</span>
                      <span className="font-mono-num font-medium text-[#1C1917]">
                        {formatTaka(liveDiscountPreview.grossAmount)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[#57534E]">
                      <span>ডিসকাউন্ট (%)</span>
                      <span className="font-mono-num font-semibold text-[#14532D]">
                        {liveDiscountPreview.discountPercent}%
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[#57534E]">
                      <span>ডিসকাউন্টের টাকা</span>
                      <span className="font-mono-num font-semibold text-[#14532D]">
                        −{formatTaka(liveDiscountPreview.discountAmount)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-1.5 border-t border-[#BBF7D0] font-bold text-[#1C1917]">
                      <span>সর্বশেষ নাস্তার বিল (সেলারিতে কর্তন)</span>
                      <span className="font-mono-num text-sm text-[#B91C1C]">
                        {formatTaka(liveDiscountPreview.netAmount)}
                      </span>
                    </div>
                  </>
                )}
              </div>

              <div>
                <label className="block font-semibold text-[#1C1917] mb-1">মন্তব্য (Remarks)</label>
                <input
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg"
                />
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
                  disabled={submitting || Boolean(liveDiscountPreview.errorMessage)}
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
        message="আপনি কি নিশ্চিতভাবে এই নাস্তা ক্রয়ের রেকর্ডটি মুছে ফেলতে চান?"
        loading={deleting}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={handleDelete}
      />
    </div>
  );
};

export const AdvancesView: React.FC<DeductionProps> = ({ onSelectEmployee, showToast }) => {
  const { apiFetch, user } = useAuth();
  const canAddAdvance = hasPermission(user, 'advances', 'add');
  const canEditAdvance = hasPermission(user, 'advances', 'edit');
  const canDeleteAdvance = hasPermission(user, 'advances', 'delete');
  const canApproveAdvance = hasPermission(user, 'advances', 'approve');
  const canViewProfile = hasPermission(user, 'employee_profile', 'view');

  const [advancesList, setAdvancesList] = useState<any[]>([]);
  const [employeesList, setEmployeesList] = useState<any[]>([]);
  const [departmentsList, setDepartmentsList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const dhakaNow = getDhakaNowParts();
  const [selectedMonth, setSelectedMonth] = useState(dhakaNow.month);
  const [selectedYear, setSelectedYear] = useState(dhakaNow.year);
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [empFilter, setEmpFilter] = useState('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [employeeId, setEmployeeId] = useState('');
  const [date, setDate] = useState(dhakaNow.ymd);
  const [amount, setAmount] = useState('1000');
  const [reason, setReason] = useState('জরুরি পারিবারিক প্রয়োজন');
  const [remarks, setRemarks] = useState('');
  const [approvalStatus, setApprovalStatus] = useState<'Pending' | 'Approved' | 'Rejected'>(
    canApproveAdvance ? 'Approved' : 'Pending'
  );
  const [submitting, setSubmitting] = useState(false);
  const [updatingApprovalId, setUpdatingApprovalId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [modalError, setModalError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<any>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [advs, emps, depts] = await Promise.all([
        advanceService.list(apiFetch),
        employeeService.list(apiFetch),
        departmentService.list(apiFetch),
      ]);
      setAdvancesList(advs);
      setEmployeesList(emps);
      setDepartmentsList(depts);
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const ymPrefix = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;

  const filteredAdvances = useMemo(() => {
    return advancesList.filter((a) => {
      if (!normalizeLooseYMD(a.date).startsWith(ymPrefix)) return false;
      if (deptFilter !== 'ALL' && String(a.departmentId) !== deptFilter) return false;
      if (empFilter !== 'ALL' && String(a.employeeId) !== empFilter) return false;
      return true;
    });
  }, [advancesList, ymPrefix, deptFilter, empFilter]);

  const totalAdvanceAmount = filteredAdvances.reduce(
    (sum, a) => sum + Number(a.amount || 0),
    0
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setModalError('');
    if (!editingId && !employeeId) {
      const msg = 'অনুগ্রহ করে একজন কর্মচারী নির্বাচন করুন।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    if (!date) {
      const msg = 'অনুগ্রহ করে তারিখ নির্বাচন করুন।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      const msg = 'অগ্রিম টাকার পরিমাণ অবশ্যই ০ এর বেশি হতে হবে।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      const msg = 'অনুগ্রহ করে অগ্রিম নেওয়ার কারণ লিখুন।';
      setModalError(msg);
      showToast(msg, 'error');
      return;
    }
    setSubmitting(true);
    try {
      if (editingId) {
        const updatePayload: any = {
          date,
          amount: parsedAmount,
          reason: trimmedReason,
          remarks: remarks.trim(),
        };
        if (canApproveAdvance) {
          updatePayload.approvalStatus = approvalStatus;
        }
        await advanceService.update(apiFetch, editingId, updatePayload);
        showToast('অগ্রিম টাকার তথ্য আপডেট করা হয়েছে।');
      } else {
        await advanceService.create(apiFetch, {
          employeeId: Number(employeeId),
          date,
          amount: parsedAmount,
          reason: trimmedReason,
          remarks: remarks.trim(),
          approvalStatus: canApproveAdvance ? approvalStatus : 'Pending',
        });
        showToast('অগ্রিম টাকার রেকর্ড সফলভাবে সংরক্ষণ করা হয়েছে।');
      }
      const [savedYr, savedMo] = date.split('-').map(Number);
      if (savedYr && savedMo) {
        if (savedYr !== selectedYear) setSelectedYear(savedYr);
        if (savedMo !== selectedMonth) setSelectedMonth(savedMo);
      }
      setModalOpen(false);
      await loadData();
      window.dispatchEvent(new Event('hr-employee-updated'));
    } catch (err: any) {
      const msg = err?.message || 'অগ্রিম টাকার রেকর্ড সংরক্ষণ করতে সমস্যা হয়েছে।';
      setModalError(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickApproval = async (
    adv: any,
    nextStatus: 'Approved' | 'Rejected'
  ) => {
    if (!canApproveAdvance || updatingApprovalId === adv.id) return;
    setUpdatingApprovalId(adv.id);
    try {
      await advanceService.update(apiFetch, adv.id, {
        approvalStatus: nextStatus,
      });
      showToast(
        nextStatus === 'Approved'
          ? 'অগ্রিম টাকার আবেদন অনুমোদিত হয়েছে।'
          : 'অগ্রিম টাকার আবেদন বাতিল করা হয়েছে।'
      );
      await loadData();
      window.dispatchEvent(new Event('hr-employee-updated'));
    } catch (err: any) {
      showToast(err?.message || 'অনুমোদনের অবস্থা পরিবর্তন করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setUpdatingApprovalId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await advanceService.remove(apiFetch, deleteTarget.id);
      showToast('অগ্রিম টাকার রেকর্ড মুছে ফেলা হয়েছে।');
      setDeleteTarget(null);
      await loadData();
      window.dispatchEvent(new Event('hr-employee-updated'));
    } catch (err: any) {
      showToast(err?.message || 'অগ্রিম টাকার রেকর্ড মুছে ফেলতে সমস্যা হয়েছে।', 'error');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-[#1C1917]">
              অগ্রিম টাকা ব্যবস্থাপনা (Advance Money)
            </h2>
          </div>
          <div className="flex items-center gap-3">
            <div className="bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg px-3.5 py-1.5 text-right">
              <div className="text-[11px] text-[#57534E]">নির্বাচিত মাসের মোট অগ্রিম</div>
              <div className="text-sm font-bold font-mono-num text-[#B91C1C]">
                {formatTaka(totalAdvanceAmount)}
              </div>
            </div>
            {canAddAdvance && (
              <button
                onClick={() => {
                  const firstActive =
                    employeesList.find((e) => e.employmentStatus === 'Active') || employeesList[0];
                  setEditingId(null);
                  setEmployeeId(firstActive?.id ? String(firstActive.id) : '');
                  setDate(getDhakaTodayYMD());
                  setAmount('1000');
                  setReason('জরুরি প্রয়োজন');
                  setRemarks('');
                  setApprovalStatus(canApproveAdvance ? 'Approved' : 'Pending');
                  setModalError('');
                  setModalOpen(true);
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#0F3F22] rounded-lg flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>অগ্রিম টাকা যোগ করুন</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(Number(e.target.value))}
            className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white"
          >
            {BENGALI_MONTHS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>

          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white font-mono-num"
          >
            {getSelectableYears(selectedYear).map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>

          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white"
          >
            <option value="ALL">সকল বিভাগ</option>
            {departmentsList.map((d) => (
              <option key={d.id} value={String(d.id)}>
                {d.name}
              </option>
            ))}
          </select>

          <select
            value={empFilter}
            onChange={(e) => setEmpFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-[#D6D3D1] rounded-lg bg-white"
          >
            <option value="ALL">সকল কর্মচারী</option>
            {employeesList.map((e) => (
              <option key={e.id} value={String(e.id)}>
                {e.fullName} ({e.employeeCode})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#57534E]">লোড হচ্ছে...</div>
        ) : filteredAdvances.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#57534E]">
            এই মাসে কোনো অগ্রিম টাকার রেকর্ড পাওয়া যায়নি।
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#FAF9F6] border-b border-[#E5E7EB] text-xs font-semibold text-[#57534E]">
                <tr>
                  <th className="py-3 px-4">কর্মচারী</th>
                  <th className="py-3 px-4">বিভাগ</th>
                  <th className="py-3 px-4">তারিখ</th>
                  <th className="py-3 px-4">কারণ</th>
                  <th className="py-3 px-4">মন্তব্য</th>
                  <th className="py-3 px-4 text-right">অগ্রিম টাকা</th>
                  <th className="py-3 px-4 text-center">অনুমোদন অবস্থা</th>
                  <th className="py-3 px-4">যুক্ত করেছেন</th>
                  {(canApproveAdvance || canEditAdvance || canDeleteAdvance) && (
                    <th className="py-3 px-4 text-right">অ্যাকশন</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {filteredAdvances.map((ad) => {
                  const status = ad.approvalStatus || 'Approved';
                  return (
                    <tr key={ad.id} className="hover:bg-[#FAF9F6] transition-colors">
                      <td className="py-3 px-4">
                        {canViewProfile ? (
                          <button
                            onClick={() => onSelectEmployee(ad.employeeId)}
                            className="font-semibold text-[#1C1917] hover:text-[#14532D] hover:underline text-left"
                          >
                            {ad.employeeName}
                          </button>
                        ) : (
                          <div className="font-semibold text-[#1C1917]">{ad.employeeName}</div>
                        )}
                        <div className="text-[11px] font-mono-num text-[#78716C]">
                          {ad.employeeCode}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#57534E]">{ad.departmentName}</td>
                      <td className="py-3 px-4 font-mono-num text-xs text-[#1C1917]">{ad.date}</td>
                      <td className="py-3 px-4 text-xs text-[#1C1917]">{ad.reason}</td>
                      <td className="py-3 px-4 text-xs text-[#57534E]">{ad.remarks || '-'}</td>
                      <td className="py-3 px-4 text-right font-mono-num font-bold text-[#1C1917]">
                        {formatTaka(ad.amount)}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded text-[11px] font-semibold border ${
                            status === 'Approved'
                              ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                              : status === 'Rejected'
                              ? 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                              : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                          }`}
                        >
                          {status === 'Approved'
                            ? 'অনুমোদিত'
                            : status === 'Rejected'
                            ? 'বাতিল'
                            : 'অপেক্ষমাণ'}
                        </span>
                        {ad.approvedByName && status !== 'Pending' && (
                          <div className="text-[10px] text-[#78716C] mt-0.5">
                            {ad.approvedByName}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#57534E]">{ad.addedByName}</td>
                      {(canApproveAdvance || canEditAdvance || canDeleteAdvance) && (
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1">
                            {canApproveAdvance && status !== 'Approved' && (
                              <button
                                type="button"
                                disabled={updatingApprovalId === ad.id}
                                onClick={() => handleQuickApproval(ad, 'Approved')}
                                title="অনুমোদন করুন"
                                className="p-1.5 text-[#15803D] hover:bg-[#F0FDF4] rounded-md transition-colors disabled:opacity-50"
                              >
                                <CheckCircle2 className="w-4 h-4" />
                              </button>
                            )}
                            {canApproveAdvance && status !== 'Rejected' && (
                              <button
                                type="button"
                                disabled={updatingApprovalId === ad.id}
                                onClick={() => handleQuickApproval(ad, 'Rejected')}
                                title="বাতিল করুন"
                                className="p-1.5 text-[#B45309] hover:bg-[#FFFBEB] rounded-md transition-colors disabled:opacity-50"
                              >
                                <XCircle className="w-4 h-4" />
                              </button>
                            )}
                            {canEditAdvance && (
                              <button
                                onClick={() => {
                                  setEditingId(ad.id);
                                  setEmployeeId(String(ad.employeeId));
                                  setDate(ad.date);
                                  setAmount(String(ad.amount));
                                  setReason(ad.reason);
                                  setRemarks(ad.remarks || '');
                                  setApprovalStatus(
                                    (ad.approvalStatus as 'Pending' | 'Approved' | 'Rejected') ||
                                      'Approved'
                                  );
                                  setModalError('');
                                  setModalOpen(true);
                                }}
                                className="p-1.5 text-[#57534E] hover:text-[#1C1917] hover:bg-[#F5F4EF] rounded-md transition-colors"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                            )}
                            {canDeleteAdvance && (
                              <button
                                onClick={() => setDeleteTarget(ad)}
                                className="p-1.5 text-[#57534E] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-md transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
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
                {editingId ? 'অগ্রিম টাকা সম্পাদনা করুন' : 'অগ্রিম টাকা প্রদান রেকর্ড করুন'}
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
              {!editingId && (
                <div>
                  <label className="block font-semibold text-[#1C1917] mb-1">কর্মচারী *</label>
                  <select
                    required
                    value={employeeId}
                    onChange={(e) => setEmployeeId(e.target.value)}
                    className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg bg-white"
                  >
                    <option value="">নির্বাচন করুন</option>
                    {employeesList.map((emp) => (
                      <option key={emp.id} value={String(emp.id)}>
                        {emp.fullName} ({emp.employeeCode}) - {emp.departmentName}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#1C1917] mb-1">তারিখ *</label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#1C1917] mb-1">
                    অগ্রিম টাকা (Amount ৳) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg font-mono-num"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#1C1917] mb-1">কারণ (Reason) *</label>
                <input
                  type="text"
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#1C1917] mb-1">মন্তব্য (Remarks)</label>
                <input
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg"
                />
              </div>

              {canApproveAdvance && (
                <div>
                  <label className="block font-semibold text-[#1C1917] mb-1">
                    অনুমোদনের অবস্থা (Approval Status)
                  </label>
                  <select
                    value={approvalStatus}
                    onChange={(e) =>
                      setApprovalStatus(e.target.value as 'Pending' | 'Approved' | 'Rejected')
                    }
                    className="w-full px-3 py-2 border border-[#D6D3D1] rounded-lg bg-white"
                  >
                    <option value="Approved">অনুমোদিত (Approved)</option>
                    <option value="Pending">অপেক্ষমাণ (Pending)</option>
                    <option value="Rejected">বাতিল (Rejected)</option>
                  </select>
                </div>
              )}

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
        message="আপনি কি নিশ্চিতভাবে এই অগ্রিম টাকার রেকর্ডটি মুছে ফেলতে চান?"
        loading={deleting}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={handleDelete}
      />
    </div>
  );
};
