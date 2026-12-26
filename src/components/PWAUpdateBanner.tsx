import React, { useEffect } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { RefreshCw, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';

export const PWAUpdateBanner: React.FC = () => {
  const { language, t } = useLanguage();
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      window.setInterval(() => {
        if (navigator.onLine) {
          registration.update().catch(() => {});
        }
      }, 60 * 60 * 1000);
    },
    onRegisterError() {
      // Fail silently in unsupported/restricted environments
    },
  });

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && navigator.onLine && 'serviceWorker' in navigator) {
        navigator.serviceWorker
          .getRegistration()
          .then((reg) => reg?.update().catch(() => {}))
          .catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  if (!needRefresh) {
    return null;
  }

  return (
    <div
      role="alert"
      className="fixed top-4 right-4 z-50 max-w-sm bg-white border border-[#14532D] rounded-lg px-4 py-3 flex items-center gap-3 text-xs text-[#1C1917] no-print"
    >
      <RefreshCw className="w-4 h-4 text-[#14532D] shrink-0" />
      <div className="flex-1 min-w-0">
        <div className="font-semibold text-[#1C1917]">{t.pwa.updateAvailable}</div>
        <div className="text-[11px] text-[#57534E]">
          {language === 'en' ? 'Refresh to apply the update.' : 'আপডেট করতে রিফ্রেশ করুন।'}
        </div>
      </div>
      <button
        type="button"
        onClick={() => updateServiceWorker(true)}
        className="px-3 py-1.5 bg-[#14532D] hover:bg-[#0F3F22] text-white font-semibold rounded-md whitespace-nowrap cursor-pointer"
      >
        {t.pwa.updateNow}
      </button>
      <button
        type="button"
        onClick={() => setNeedRefresh(false)}
        aria-label={t.common.close}
        className="p-1 text-[#78716C] hover:text-[#1C1917] cursor-pointer"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
