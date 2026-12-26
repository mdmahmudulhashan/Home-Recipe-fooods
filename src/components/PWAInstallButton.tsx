import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { useLanguage } from '../context/LanguageContext.tsx';

interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'topbar' | 'settings';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'sidebar' }) => {
  const { isInstallable, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const { language, t } = useLanguage();
  const [installing, setInstalling] = useState(false);

  if (isInstalled) {
    return null;
  }

  const installingText = language === 'en' ? 'Installing...' : 'ইনস্টল হচ্ছে...';

  if (variant === 'settings') {
    if (!isInstallable && !isIOS) {
      return null;
    }

    return (
      <div className="bg-white border border-[#E5E7EB] rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-[#1C1917]">{t.pwa.installApp}</h3>
          {isInstallable ? (
            <p className="text-xs text-[#57534E]">{t.pwa.installHint}</p>
          ) : (
            <p className="text-xs text-[#57534E]">
              {t.pwa.iosInstallStep1} · {t.pwa.iosInstallStep2}
            </p>
          )}
        </div>
        {isInstallable && (
          <button
            type="button"
            disabled={installing}
            onClick={async () => {
              setInstalling(true);
              try {
                await promptInstall();
              } finally {
                setInstalling(false);
              }
            }}
            className="px-4 py-2 bg-[#14532D] hover:bg-[#0F3F22] text-white text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>{installing ? installingText : t.pwa.installApp}</span>
          </button>
        )}
      </div>
    );
  }

  if (!isInstallable) {
    return null;
  }

  if (variant === 'topbar') {
    return (
      <button
        type="button"
        disabled={installing}
        onClick={async () => {
          setInstalling(true);
          try {
            await promptInstall();
          } finally {
            setInstalling(false);
          }
        }}
        className="px-3 py-1.5 text-xs font-semibold text-[#14532D] bg-[#F0FDF4] hover:bg-[#DCFCE7] border border-[#BBF7D0] rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">
          {language === 'en' ? 'Install' : 'ইনস্টল'}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={installing}
      onClick={async () => {
        setInstalling(true);
        try {
          await promptInstall();
        } finally {
          setInstalling(false);
        }
      }}
      className="w-full py-2 px-3 bg-white/10 hover:bg-white/20 text-white rounded-lg text-xs font-medium transition-colors flex items-center justify-center gap-2 border border-white/15 disabled:opacity-50 cursor-pointer"
    >
      <Download className="w-3.5 h-3.5" />
      <span>{installing ? installingText : t.pwa.installApp}</span>
    </button>
  );
};
