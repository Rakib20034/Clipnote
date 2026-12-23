import React, { useEffect, useMemo, useState } from 'react';
import { Copy, X } from 'lucide-react';
import type { ClipItem } from '../types';
import { expandTemplate, extractTemplatePlaceholders } from '../utils/classifier';

interface TemplateFillModalProps {
  clip: ClipItem | null;
  clipboardText: string;
  onClose: () => void;
  onCopyExpanded: (expandedText: string, clipId: string) => void;
}

export const TemplateFillModal: React.FC<TemplateFillModalProps> = ({
  clip,
  clipboardText,
  onClose,
  onCopyExpanded,
}) => {
  const [values, setValues] = useState<Record<string, string>>({});

  const placeholders = useMemo(
    () => (clip ? extractTemplatePlaceholders(clip.content) : { all: [], custom: [] }),
    [clip],
  );

  useEffect(() => {
    if (!clip) {
      setValues({});
      return;
    }
    const initial: Record<string, string> = {};
    for (const key of extractTemplatePlaceholders(clip.content).custom) {
      initial[key] = '';
    }
    setValues(initial);
  }, [clip]);

  useEffect(() => {
    if (!clip) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [clip, onClose]);

  if (!clip) return null;

  const preview = expandTemplate(clip.content, values, clipboardText);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCopyExpanded(preview, clip.id);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-label="Fill template placeholders"
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-[#F2F2F7] dark:bg-[#141416] border border-black/10 dark:border-white/10 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pt-2.5 sm:hidden flex justify-center">
          <div className="w-10 h-1 rounded-full bg-black/20 dark:bg-white/25" />
        </div>

        <div className="flex items-center justify-between px-5 py-3.5 border-b border-black/[0.06] dark:border-white/[0.08]">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-[#111827] dark:text-[#F5F5F7] truncate">
              Fill Template
            </h2>
            <p className="text-xs text-[#6B7280] dark:text-[#9CA3AF] truncate">{clip.title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-full text-[#6B7280] dark:text-[#9CA3AF] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
          {placeholders.custom.map((key, idx) => (
            <div key={key}>
              <label className="block text-xs font-medium text-[#6B7280] dark:text-[#9CA3AF] mb-1.5 font-mono">
                {`{{${key}}}`}
              </label>
              <input
                type="text"
                autoFocus={idx === 0}
                value={values[key] ?? ''}
                onChange={(e) =>
                  setValues((prev) => ({
                    ...prev,
                    [key]: e.target.value,
                  }))
                }
                placeholder={`Enter ${key}...`}
                className="w-full min-h-[44px] rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.1] px-3.5 text-sm text-[#111827] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0A66FF]"
              />
            </div>
          ))}

          <div>
            <p className="text-xs font-medium text-[#6B7280] dark:text-[#9CA3AF] mb-1.5">
              Expanded preview
            </p>
            <pre className="rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-3.5 text-xs leading-relaxed text-[#1F2937] dark:text-[#E5E7EB] whitespace-pre-wrap break-words font-mono max-h-44 overflow-y-auto">
              {preview}
            </pre>
          </div>
        </div>

        <div className="p-4 pb-safe border-t border-black/[0.06] dark:border-white/[0.08] bg-white/75 dark:bg-[#1C1C1E]/85 backdrop-blur-md">
          <button
            type="submit"
            className="w-full min-h-[48px] rounded-xl bg-[#0A66FF] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#0052D6] cursor-pointer"
          >
            <Copy className="w-4 h-4" />
            <span>Copy Expanded Text</span>
          </button>
        </div>
      </form>
    </div>
  );
};
