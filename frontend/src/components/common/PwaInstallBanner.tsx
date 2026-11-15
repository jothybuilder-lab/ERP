import React, { useState, useEffect } from 'react';
import { Download, X, Smartphone, WifiOff } from 'lucide-react';
import { Button } from './Button';

export const PwaInstallBanner: React.FC = () => {
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [showBanner, setShowBanner] = useState<boolean>(false);
  const [isOffline, setIsOffline] = useState<boolean>(!navigator.onLine);

  useEffect(() => {
    const promptHandler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
      const dismissed = sessionStorage.getItem('pwa_prompt_dismissed');
      if (!dismissed) {
        setShowBanner(true);
      }
    };

    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);

    window.addEventListener('beforeinstallprompt', promptHandler);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('beforeinstallprompt', promptHandler);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      console.log('User accepted the Jyothi Builders PWA installation');
    }
    setDeferredPrompt(null);
    setShowBanner(false);
  };

  const handleDismiss = () => {
    setShowBanner(false);
    sessionStorage.setItem('pwa_prompt_dismissed', 'true');
  };

  return (
    <>
      {/* Offline Status Indicator */}
      {isOffline && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 bg-[#15171C] text-amber-300 px-4 py-2 rounded-full shadow-2xl border border-amber-500/40 flex items-center gap-2 text-xs font-bold animate-pulse">
          <WifiOff className="w-4 h-4 text-amber-400" />
          <span>Offline Mode Active • Using Cached ERP Data</span>
        </div>
      )}

      {/* PWA Install Invitation Banner */}
      {showBanner && (
        <div className="fixed bottom-4 left-4 right-4 md:left-auto md:right-6 md:max-w-md z-50 bg-[#16191E] text-white p-3.5 rounded-xl shadow-2xl border border-purple-500/30 flex items-center justify-between gap-3 animate-in slide-in-from-bottom duration-300">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-purple-primary flex items-center justify-center flex-shrink-0">
              <Smartphone className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <h4 className="text-xs font-bold leading-tight">Install Jyothi Builders App</h4>
              <p className="text-[11px] text-slate-300 leading-tight">
                Add to your home screen for quick site logging and fast performance.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            <Button
              variant="primary"
              size="sm"
              onClick={handleInstallClick}
              className="text-xs py-1 px-2.5 h-8 bg-amber-500 hover:bg-amber-600 text-slate-900 font-bold border-0"
              leftIcon={<Download className="w-3.5 h-3.5" />}
            >
              Install
            </Button>
            <button
              onClick={handleDismiss}
              className="p-1.5 text-slate-300 hover:text-white rounded-md transition-colors"
              title="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );
};

