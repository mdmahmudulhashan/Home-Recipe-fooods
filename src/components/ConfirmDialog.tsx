import React from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';

interface ConfirmDialogProps {
  open: boolean;
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  loading?: boolean;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  loading = false,
}) => {
  const { language, t } = useLanguage();
  if (!open) return null;

  const resolvedTitle = title || (language === 'en' ? 'Confirmation' : 'নিশ্চিতকরণ বার্তা');
  const resolvedConfirm = confirmLabel || (language === 'en' ? 'Yes, Delete' : 'হ্যাঁ, মুছে ফেলুন');
  const resolvedCancel = cancelLabel || t.common.cancel;
  const processingLabel = language === 'en' ? 'Processing...' : 'প্রক্রিয়াধীন...';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/40 p-4">
      <div className="bg-white border border-[#E5E7EB] rounded-lg max-w-md w-full p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-center text-[#B91C1C] shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#1C1917]">{resolvedTitle}</h3>
              <p className="text-sm text-[#57534E] mt-1">{message}</p>
            </div>
          </div>
          <button
            onClick={onCancel}
            className="text-[#57534E] hover:text-[#1C1917] p-1 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center justify-end gap-3 mt-6 pt-4 border-t border-[#E5E7EB]">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="px-4 py-2 text-sm font-medium text-[#1C1917] bg-[#FAF9F6] hover:bg-[#F5F4EF] border border-[#E5E7EB] rounded-lg transition-colors whitespace-nowrap"
          >
            {resolvedCancel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className="px-4 py-2 text-sm font-medium text-white bg-[#B91C1C] hover:bg-[#991B1B] rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
          >
            {loading ? processingLabel : resolvedConfirm}
          </button>
        </div>
      </div>
    </div>
  );
};
