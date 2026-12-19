import React, { useState } from 'react';
import { Lock, Mail, LogIn, ArrowLeft, KeyRound, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { authService } from '../services/firebaseServices.ts';
import { SUPER_ADMIN_EMAIL } from '../services/standaloneFirestoreEngine.ts';

type AuthScreenMode = 'login' | 'forgot' | 'super_admin_setup';

export const LoginView: React.FC = () => {
  const { loginWithCredentials, setupSuperAdminFirstTime } = useAuth();
  const [mode, setMode] = useState<AuthScreenMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [loading, setLoading] = useState(false);

  const switchMode = (nextMode: AuthScreenMode) => {
    setMode(nextMode);
    setError('');
    setSuccessMsg('');
    if (nextMode === 'super_admin_setup') {
      setEmail(SUPER_ADMIN_EMAIL);
      setPassword('');
      setConfirmPassword('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setLoading(true);
    try {
      if (mode === 'login') {
        await loginWithCredentials(email, password);
      } else if (mode === 'forgot') {
        const res = await authService.sendPasswordReset(email);
        setSuccessMsg(res.message);
      } else if (mode === 'super_admin_setup') {
        if (password.trim().length < 6) {
          throw new Error('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
        }
        if (password !== confirmPassword) {
          throw new Error('পাসওয়ার্ড এবং নিশ্চিতকরণ পাসওয়ার্ড মিলছে না।');
        }
        await setupSuperAdminFirstTime(email, password);
      }
    } catch (err: any) {
      setError(err?.message || 'অনুরোধ সম্পন্ন করা যায়নি।');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] flex flex-col justify-center items-center p-4">
      <div className="w-full max-w-md bg-white border border-[#E5E7EB] rounded-xl shadow-sm overflow-hidden">
        {/* Header */}
        <div className="bg-[#14532D] px-7 py-6 text-white border-b border-[#0F3F22]">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-white text-[#14532D] flex items-center justify-center font-bold text-base tracking-wide shrink-0">
              HR
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">হোম রেসিপি ফুডস্</h1>
              <p className="text-xs text-emerald-100/85 mt-0.5">
                চট্টগ্রাম, বাংলাদেশ · এইচআর ও পেরোল সিস্টেম
              </p>
            </div>
          </div>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-7 space-y-5">
          <div>
            <h2 className="text-lg font-bold text-[#1C1917]">
              {mode === 'login' && 'অ্যাকাউন্টে লগইন করুন'}
              {mode === 'forgot' && 'পাসওয়ার্ড রিসেট করুন'}
              {mode === 'super_admin_setup' && 'সুপার অ্যাডমিন প্রথমবার সেটআপ'}
            </h2>
            <p className="text-xs text-[#57534E] mt-0.5">
              {mode === 'login' && 'অনুমোদিত ইমেইল এবং পাসওয়ার্ড ব্যবহার করে প্রবেশ করুন'}
              {mode === 'forgot' && 'আপনার অনুমোদিত ইমেইল দিলে পাসওয়ার্ড রিসেট লিংক পাঠানো হবে'}
              {mode === 'super_admin_setup' &&
                'নির্ধারিত সুপার অ্যাডমিন ইমেইল প্রথমবার নিবন্ধন না থাকলে পাসওয়ার্ড সেট করুন'}
            </p>
          </div>

          {error && (
            <div className="p-3.5 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-xs font-medium text-[#B91C1C]">
              {error}
            </div>
          )}

          {successMsg && (
            <div className="p-3.5 bg-[#ECFDF5] border border-[#A7F3D0] rounded-lg text-xs font-medium text-[#15803D]">
              {successMsg}
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#1C1917]">
              ইমেইল (Email)
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-[#57534E] absolute left-3.5 top-3" />
              <input
                type="email"
                required
                readOnly={mode === 'super_admin_setup'}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="আপনার ইমেইল লিখুন"
                className={`w-full pl-10 pr-4 py-2.5 text-sm border border-[#D6D3D1] rounded-lg text-[#1C1917] ${
                  mode === 'super_admin_setup' ? 'bg-[#FAF9F6] text-[#57534E]' : 'bg-white'
                }`}
              />
            </div>
          </div>

          {mode !== 'forgot' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-[#1C1917]">
                  পাসওয়ার্ড (Password)
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-xs font-medium text-[#14532D] hover:underline"
                  >
                    পাসওয়ার্ড ভুলে গেছেন?
                  </button>
                )}
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#57534E] absolute left-3.5 top-3" />
                <input
                  type="password"
                  required
                  minLength={mode === 'super_admin_setup' ? 6 : undefined}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-4 py-2.5 text-sm border border-[#D6D3D1] rounded-lg bg-white text-[#1C1917]"
                />
              </div>
            </div>
          )}

          {mode === 'super_admin_setup' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#1C1917]">
                পাসওয়ার্ড নিশ্চিত করুন (Confirm Password)
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#57534E] absolute left-3.5 top-3" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-4 py-2.5 text-sm border border-[#D6D3D1] rounded-lg bg-white text-[#1C1917]"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 bg-[#14532D] hover:bg-[#0F3F22] text-white font-semibold text-sm rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {mode === 'login' && <LogIn className="w-4 h-4" />}
            {mode === 'forgot' && <KeyRound className="w-4 h-4" />}
            {mode === 'super_admin_setup' && <ShieldCheck className="w-4 h-4" />}
            <span>
              {loading
                ? 'যাচাই করা হচ্ছে...'
                : mode === 'login'
                ? 'লগইন করুন'
                : mode === 'forgot'
                ? 'রিসেট লিংক পাঠান'
                : 'সুপার অ্যাডমিন অ্যাকাউন্ট তৈরি করুন'}
            </span>
          </button>

          {mode !== 'login' && (
            <div className="pt-2 border-t border-[#E5E7EB] flex flex-col gap-2">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="text-xs font-medium text-[#57534E] hover:text-[#1C1917] flex items-center justify-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>লগইনে ফিরে যান</span>
              </button>
              {mode === 'forgot' && (
                <button
                  type="button"
                  onClick={() => switchMode('super_admin_setup')}
                  className="text-[11px] font-medium text-[#14532D] hover:underline text-center"
                >
                  সুপার অ্যাডমিন অ্যাকাউন্ট প্রথমবার সেটআপ করুন
                </button>
              )}
            </div>
          )}
        </form>
      </div>
    </div>
  );
};

