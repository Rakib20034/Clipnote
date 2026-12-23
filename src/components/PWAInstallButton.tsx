import React, { useState } from 'react';
import { Download, Share, PlusSquare, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-xl bg-[#0A66FF] text-white font-medium hover:bg-[#0052D6] active:scale-[0.98] transition-all cursor-pointer ${
          compact ? 'px-3.5 min-h-[40px] text-xs' : 'px-4 min-h-[44px] text-sm w-full'
        }`}
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS || !compact) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-xl font-medium transition-colors cursor-pointer ${
            compact
              ? 'px-3.5 min-h-[40px] text-xs border border-black/10 dark:border-white/15 text-[#111827] dark:text-[#F5F5F7] hover:bg-black/5 dark:hover:bg-white/10'
              : 'px-4 min-h-[44px] text-sm w-full border border-black/10 dark:border-white/15 text-[#111827] dark:text-[#F5F5F7] hover:bg-black/5 dark:hover:bg-white/10'
          }`}
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>{isIOS ? 'Add to iPhone Home Screen' : 'Install on iPhone or Desktop'}</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-sm p-0 sm:p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#1C1C1E] p-6 pb-safe border border-black/8 dark:border-white/10"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-10 h-1 rounded-full bg-black/15 dark:bg-white/20 mx-auto mb-4 sm:hidden" />
              <div className="flex items-center justify-between gap-4">
                <h3 className="font-display text-lg font-semibold text-[#111827] dark:text-[#F5F5F7]">
                  Add Clipnote to Home Screen
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close guide"
                  className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-full text-[#6B7280] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <ol className="mt-4 space-y-4 text-sm text-[#374151] dark:text-[#D1D5DB]">
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 w-7 h-7 rounded-lg bg-[#0A66FF]/10 text-[#0A66FF] flex items-center justify-center shrink-0">
                    <Share className="w-4 h-4" />
                  </span>
                  <span>
                    In Safari on iPhone or iPad, tap the <strong>Share</strong> icon in the toolbar.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 w-7 h-7 rounded-lg bg-[#0A66FF]/10 text-[#0A66FF] flex items-center justify-center shrink-0">
                    <PlusSquare className="w-4 h-4" />
                  </span>
                  <span>
                    Scroll down and select <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
                  </span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-6 w-full min-h-[44px] rounded-xl bg-[#0A66FF] text-white text-sm font-semibold hover:bg-[#0052D6] transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
