import React from 'react';
import {
  Sparkles,
  ArrowDownRight,
  CheckCircle2,
  AlertCircle,
  FileImage,
  Loader2,
  HardDrive,
} from 'lucide-react';
import { formatImageSize } from '../config/imageOptimizationConfig.ts';

export interface ImageOptimizationFeedbackProps {
  originalSize: number;
  compressedSize?: number;
  savingsPercent?: number;
  progress: number;
  statusText: string;
  isProcessing: boolean;
  isSuccess: boolean;
  error?: string | null;
  previewUrl?: string | null;
  className?: string;
  onDismiss?: () => void;
}

export const ImageOptimizationFeedback: React.FC<ImageOptimizationFeedbackProps> = ({
  originalSize,
  compressedSize,
  savingsPercent,
  progress,
  statusText,
  isProcessing,
  isSuccess,
  error,
  previewUrl,
  className = '',
  onDismiss,
}) => {
  if (!isProcessing && !isSuccess && !error) {
    return null;
  }

  return (
    <div
      className={`rounded-lg border p-3.5 sm:p-4 text-xs transition-colors ${
        error
          ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
          : isSuccess
          ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#14532D]'
          : 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
      } ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          {error ? (
            <div className="p-1.5 bg-[#FEE2E2] text-[#B91C1C] rounded-lg shrink-0">
              <AlertCircle className="w-4 h-4" />
            </div>
          ) : isSuccess ? (
            <div className="p-1.5 bg-[#DCFCE7] text-[#15803D] rounded-lg shrink-0">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          ) : (
            <div className="p-1.5 bg-[#FEF3C7] text-[#B45309] rounded-lg shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
          )}

          <div>
            <div className="font-bold text-xs flex items-center gap-1.5 text-[#1C1917]">
              <span>
                {error
                  ? 'অপটিমাইজেশন ত্রুটি'
                  : isSuccess
                  ? 'ছবি অপটিমাইজ ও আপলোড সফল'
                  : 'গ্লোবাল ইমেজ অপটিমাইজেশন চলছে...'}
              </span>
              {isProcessing && <Loader2 className="w-3 h-3 animate-spin text-[#B45309]" />}
            </div>
            <p className="text-[11px] text-[#57534E] mt-0.5">{statusText}</p>
          </div>
        </div>

        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="text-[#78716C] hover:text-[#1C1917] font-bold text-sm px-1 cursor-pointer"
          >
            ✕
          </button>
        )}
      </div>

      {/* Progress Bar & Stage Badges */}
      {isProcessing && (
        <div className="mt-3 space-y-2">
          <div className="flex items-center justify-between text-[10px] font-semibold text-[#B45309]">
            <span>অগ্রগতি (Progress)</span>
            <span className="font-mono-num">{progress}%</span>
          </div>
          <div className="w-full h-1.5 bg-[#FEF3C7] rounded-md overflow-hidden">
            <div
              className="h-full bg-[#14532D] rounded-md transition-all duration-300"
              style={{ width: `${Math.max(5, progress)}%` }}
            />
          </div>

          {/* Workflow Steps Indicator */}
          <div className="grid grid-cols-4 gap-1 pt-1 text-[9px] text-center">
            <div
              className={`py-0.5 px-1 rounded transition-colors ${
                progress >= 10
                  ? 'bg-[#FEF3C7] text-[#B45309] font-semibold'
                  : 'bg-[#F5F4EF] text-[#78716C]'
              }`}
            >
              ১. যাচাই
            </div>
            <div
              className={`py-0.5 px-1 rounded transition-colors ${
                progress >= 40
                  ? 'bg-[#FEF3C7] text-[#B45309] font-semibold'
                  : 'bg-[#F5F4EF] text-[#78716C]'
              }`}
            >
              ২. কম্প্রেশন
            </div>
            <div
              className={`py-0.5 px-1 rounded transition-colors ${
                progress >= 60
                  ? 'bg-[#FEF3C7] text-[#B45309] font-semibold'
                  : 'bg-[#F5F4EF] text-[#78716C]'
              }`}
            >
              ৩. ক্লাউড আপলোড
            </div>
            <div
              className={`py-0.5 px-1 rounded transition-colors ${
                progress >= 90
                  ? 'bg-[#DCFCE7] text-[#14532D] font-bold'
                  : 'bg-[#F5F4EF] text-[#78716C]'
              }`}
            >
              ৪. সম্পন্ন
            </div>
          </div>
        </div>
      )}

      {/* Optimization Comparison Metrics */}
      {originalSize > 0 && (
        <div className="mt-3 pt-2.5 border-t border-[#E5E7EB] flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-3">
            {previewUrl && (
              <img
                src={previewUrl}
                alt="Optimized thumbnail"
                className="w-9 h-9 rounded-md object-cover border border-[#D6D3D1] shrink-0"
              />
            )}

            <div className="space-y-0.5">
              <div className="text-[11px] font-mono-num flex items-center gap-1 text-[#57534E]">
                <HardDrive className="w-3 h-3 text-[#78716C]" />
                <span>Original:</span>
                <strong className="text-[#1C1917]">{formatImageSize(originalSize)}</strong>
              </div>

              {typeof compressedSize === 'number' && compressedSize > 0 && (
                <div className="text-[11px] font-mono-num flex items-center gap-1 text-[#14532D]">
                  <FileImage className="w-3 h-3 text-[#15803D]" />
                  <span>Optimized:</span>
                  <strong className="text-[#15803D]">{formatImageSize(compressedSize)}</strong>
                </div>
              )}
            </div>
          </div>

          {typeof savingsPercent === 'number' && savingsPercent > 0 && (
            <div className="px-2.5 py-1 bg-[#14532D] text-white font-bold rounded-md text-[11px] flex items-center gap-1">
              <ArrowDownRight className="w-3.5 h-3.5" />
              <span>Saved: {savingsPercent}%</span>
              <span className="hidden sm:inline font-normal text-[10px] opacity-90">
                (সাইজ সাশ্রয়)
              </span>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="mt-2 text-[#B91C1C] text-[11px] leading-relaxed">
          {error}
        </div>
      )}
    </div>
  );
};
