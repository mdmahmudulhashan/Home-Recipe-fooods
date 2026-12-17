import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Building2,
  Briefcase,
  Lock,
  ArrowLeft,
} from 'lucide-react';
import { HomeRecipeLogo } from '../components/HomeRecipeLogo.tsx';
import { idCardService } from '../services/firebaseServices.ts';

interface PublicVerificationViewProps {
  employeeCode: string;
  onNavigateHome?: () => void;
}

export const PublicVerificationView: React.FC<PublicVerificationViewProps> = ({
  employeeCode,
  onNavigateHome,
}) => {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    idCardService
      .verifyPublicEmployee(employeeCode)
      .then((res) => {
        if (!active) return;
        if (res.found) {
          setData(res);
        } else {
          setError(res.message || 'এই আইডি কার্ডের তথ্য খুঁজে পাওয়া যায়নি।');
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || 'যাচাইকরণ সম্পন্ন করা যায়নি। অনুগ্রহ করে পুনরায় চেষ্টা করুন।');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [employeeCode]);

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#1C1917] flex flex-col justify-between p-4 sm:p-6 font-sans">
      {/* Brand Header */}
      <header className="max-w-md w-full mx-auto flex items-center justify-between pb-5 border-b border-[#E5E7EB]">
        <HomeRecipeLogo size="sm" variant="dark" />
        <div className="flex items-center gap-1.5 px-3 py-1 bg-[#14532D] rounded-md text-white text-xs font-semibold">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>অফিসিয়াল ভেরিফিকেশন</span>
        </div>
      </header>

      {/* Main Verification Card */}
      <main className="max-w-md w-full mx-auto my-auto py-8">
        {loading ? (
          <div className="bg-white border border-[#E5E7EB] rounded-xl p-8 text-center space-y-4">
            <div className="w-10 h-10 rounded-lg border-3 border-[#14532D] border-t-transparent animate-spin mx-auto" />
            <div className="text-sm font-bold text-[#1C1917]">
              কর্মচারী তথ্য যাচাই করা হচ্ছে...
            </div>
            <div className="text-xs text-[#57534E]">
              সুরক্ষিত ডেটাবেজের সাথে আইডি কোড মিলানো হচ্ছে
            </div>
          </div>
        ) : error || !data ? (
          <div className="bg-white border border-[#FECACA] rounded-xl p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-lg bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-center mx-auto text-[#B91C1C]">
              <XCircle className="w-7 h-7" />
            </div>
            <h2 className="text-lg font-bold text-[#1C1917]">কার্ড যাচাই ব্যর্থ হয়েছে</h2>
            <p className="text-xs text-[#57534E] leading-relaxed max-w-xs mx-auto">
              {error || 'প্রদত্ত আইডি কার্ডের বিপরীতে কোনো রেকর্ড সিস্টেমে পাওয়া যায়নি।'}
            </p>
            <div className="p-3 bg-[#FAF9F6] border border-[#E5E7EB] rounded-lg text-left text-xs text-[#1C1917] space-y-1">
              <div className="font-semibold text-[#57534E]">যাচাইকৃত কোড:</div>
              <div className="font-mono text-[#1C1917] font-bold tracking-wider">{employeeCode}</div>
              <div className="text-[11px] text-[#78716C] mt-1">
                কার্ডটি জাল বা বাতিল হতে পারে। অনুগ্রহ করে হোম রেসিপি ফুডস্ কর্তৃপক্ষের সাথে যোগাযোগ করুন।
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden">
            {/* Verification Status Banner */}
            <div
              className={`px-6 py-4 flex items-center justify-between border-b ${
                data.isValid
                  ? 'bg-[#14532D] border-[#14532D] text-white'
                  : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
              }`}
            >
              <div className="flex items-center gap-2.5">
                {data.isValid ? (
                  <CheckCircle2 className="w-5 h-5 text-white shrink-0" />
                ) : (
                  <AlertTriangle className="w-5 h-5 text-[#B91C1C] shrink-0" />
                )}
                <div>
                  <div className="text-xs font-bold tracking-wide">
                    {data.isValid ? 'বৈধ আইডি কার্ড (VERIFIED)' : 'নিষ্ক্রিয় বা বাতিল কার্ড'}
                  </div>
                  <div className={`text-[11px] ${data.isValid ? 'text-white/80' : 'text-[#57534E]'}`}>
                    Home Recipe Foods Authorized Employee
                  </div>
                </div>
              </div>
              <span
                className={`text-[11px] font-bold px-2.5 py-1 rounded-md border ${
                  data.isValid
                    ? 'bg-white/15 border-white/25 text-white'
                    : 'bg-white border-[#FECACA] text-[#B91C1C]'
                }`}
              >
                {data.employmentStatus}
              </span>
            </div>

            {/* Employee Profile Preview */}
            <div className="p-6 space-y-6">
              {/* Photo & Name */}
              <div className="flex items-center gap-4">
                <div className="relative shrink-0">
                  <div className="w-20 h-20 rounded-xl border border-[#E5E7EB] bg-[#FAF9F6] overflow-hidden">
                    {data.photoUrl ? (
                      <img
                        src={data.photoUrl}
                        alt={data.fullName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[#14532D] font-bold text-xl">
                        {data.fullName.charAt(0)}
                      </div>
                    )}
                  </div>
                  {data.isValid && (
                    <div className="absolute -bottom-1 -right-1 p-1 bg-[#14532D] border border-white rounded-md text-white">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    </div>
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <h1 className="text-lg font-bold text-[#1C1917] truncate">{data.fullName}</h1>
                  <div className="text-xs text-[#14532D] font-semibold truncate flex items-center gap-1.5 mt-0.5">
                    <Briefcase className="w-3.5 h-3.5 shrink-0" />
                    <span>{data.designationName}</span>
                  </div>
                  <div className="text-xs text-[#57534E] font-medium truncate flex items-center gap-1.5 mt-1">
                    <Building2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{data.departmentName} বিভাগ</span>
                  </div>
                </div>
              </div>

              {/* Data Verification Table (Strictly Non-Sensitive Data) */}
              <div className="bg-[#FAF9F6] border border-[#E5E7EB] rounded-xl p-4 divide-y divide-[#E5E7EB] text-xs">
                <div className="py-2 flex items-center justify-between">
                  <span className="text-[#57534E] font-semibold">কর্মচারী আইডি (ID No)</span>
                  <span className="font-mono font-bold text-[#1C1917] tracking-wider text-sm">
                    {data.employeeCode}
                  </span>
                </div>

                {data.bloodGroup && (
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-[#57534E] font-semibold">রক্তের গ্রুপ</span>
                    <span className="font-bold px-2 py-0.5 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C]">
                      {data.bloodGroup}
                    </span>
                  </div>
                )}

                <div className="py-2 flex items-center justify-between">
                  <span className="text-[#57534E] font-semibold">যোগদানের তারিখ</span>
                  <span className="font-mono text-[#1C1917] font-medium">{data.joiningDate || '-'}</span>
                </div>

                <div className="py-2 flex items-center justify-between">
                  <span className="text-[#57534E] font-semibold">আইডি কার্ডের মেয়াদ</span>
                  <span className="font-mono font-bold text-[#14532D]">
                    {data.expireDate || '-'}
                  </span>
                </div>

                <div className="py-2 flex items-center justify-between">
                  <span className="text-[#57534E] font-semibold">প্রতিষ্ঠান</span>
                  <span className="font-bold text-[#1C1917] text-right">
                    {data.companyName}
                  </span>
                </div>
              </div>

              {/* Privacy and Security Seal Note */}
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#FAF9F6] border border-[#E5E7EB] text-[11px] text-[#57534E] leading-relaxed">
                <Lock className="w-4 h-4 text-[#14532D] shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-[#1C1917]">নিরাপত্তা ও গোপনীয়তা নিশ্চিত: </span>
                  নিরাপত্তা বিধিমালার কারণে কর্মচারীর জাতীয় পরিচয়পত্র (NID), ব্যক্তিগত ঠিকানা ও স্পর্শকাতর তথ্য জনসম্মুখে প্রদর্শন করা হয় না।
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Back Link / Action */}
        <div className="mt-6 text-center">
          <button
            onClick={() => {
              if (onNavigateHome) {
                onNavigateHome();
              } else {
                window.location.href = '/';
              }
            }}
            className="inline-flex items-center gap-2 text-xs font-semibold text-[#14532D] hover:text-[#0F3F22] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>হোম রেসিপি ফুডস্ সিস্টেমে যান</span>
          </button>
        </div>
      </main>

      {/* Footer */}
      <footer className="max-w-md w-full mx-auto pt-6 border-t border-[#E5E7EB] text-center text-xs text-[#78716C]">
        <div className="font-medium text-[#57534E]">© {new Date().getFullYear()} Home Recipe Foods. All rights reserved.</div>
        <div className="text-[11px] text-[#78716C] mt-1">
          চট্টগ্রাম, বাংলাদেশ · অফিসিয়াল কর্মচারী পরিচয়পত্র যাচাইকরণ পোর্টাল
        </div>
      </footer>
    </div>
  );
};
