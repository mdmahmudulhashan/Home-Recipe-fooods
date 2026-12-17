import React, { useState } from 'react';
import { Lock, Mail, LogIn } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';

export const LoginView: React.FC = () => {
  const { loginWithCredentials } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await loginWithCredentials(email, password);
    } catch (err: any) {
      setError(err.message || 'লগইন সম্পন্ন করা যায়নি।');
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
            <h2 className="text-lg font-bold text-[#1C1917]">অ্যাকাউন্টে লগইন করুন</h2>
            <p className="text-xs text-[#57534E] mt-0.5">
              অনুমোদিত ইমেইল এবং পাসওয়ার্ড ব্যবহার করে প্রবেশ করুন
            </p>
          </div>

          {error && (
            <div className="p-3.5 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-xs font-medium text-[#B91C1C]">
              {error}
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
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@homerecipe.com"
                className="w-full pl-10 pr-4 py-2.5 text-sm border border-[#D6D3D1] rounded-lg bg-white text-[#1C1917]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#1C1917]">
              পাসওয়ার্ড (Password)
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#57534E] absolute left-3.5 top-3" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-10 pr-4 py-2.5 text-sm border border-[#D6D3D1] rounded-lg bg-white text-[#1C1917]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 bg-[#14532D] hover:bg-[#0F3F22] text-white font-semibold text-sm rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <LogIn className="w-4 h-4" />
            <span>{loading ? 'যাচাই করা হচ্ছে...' : 'লগইন করুন'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
