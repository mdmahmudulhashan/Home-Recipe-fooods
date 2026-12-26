import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';
import { useLanguage } from '../context/LanguageContext.tsx';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const { t } = useLanguage();

  if (isOnline) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-md z-50 bg-[#1C1917] text-white border border-[#B45309] rounded-lg px-4 py-3 flex items-center gap-3 text-xs no-print"
    >
      <WifiOff className="w-4 h-4 text-[#FBBF24] shrink-0" />
      <span>{t.pwa.offlineNotice}</span>
    </div>
  );
};
