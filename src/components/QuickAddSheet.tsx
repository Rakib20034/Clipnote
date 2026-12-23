import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardPaste, Clock, EyeOff, ImagePlus, X } from 'lucide-react';
import type { ClipCategory, DetectedDraft, ExpiryOption } from '../types';
import { CLIP_TYPE_LABELS, EXPIRY_LABELS, expiryOptionToMs } from '../types';
import {
  classifyTextPayload,
  compressImageBlobToDraft,
  extractTemplatePlaceholders,
  MAX_CONTENT_LENGTH,
  sanitizeTag,
  sanitizeTags,
} from '../utils/classifier';

interface QuickAddSheetProps {
  open: boolean;
  categories: ClipCategory[];
  onClose: () => void;
  onSaveDraft: (draft: DetectedDraft) => Promise<void>;
  onError: (msg: string) => void;
}

const EXPIRY_OPTIONS: ExpiryOption[] = ['never', '1h', '24h', '7d'];

export const QuickAddSheet: React.FC<QuickAddSheetProps> = ({
  open,
  categories,
  onClose,
  onSaveDraft,
  onError,
}) => {
  const [text, setText] = useState('');
  const [photoDraft, setPhotoDraft] = useState<DetectedDraft | null>(null);
  const [categoryId, setCategoryId] = useState<string>('');
  const [tagInput, setTagInput] = useState('');
  const [sensitiveOverride, setSensitiveOverride] = useState<boolean | null>(null);
  const [expiryOverride, setExpiryOverride] = useState<ExpiryOption | null>(null);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const detected = useMemo(() => {
    if (photoDraft) return photoDraft;
    return classifyTextPayload(text);
  }, [photoDraft, text]);

  const templateInfo = useMemo(
    () => (photoDraft || !text ? { all: [], custom: [] } : extractTemplatePlaceholders(text)),
    [photoDraft, text],
  );

  useEffect(() => {
    if (!open) {
      setText('');
      setPhotoDraft(null);
      setCategoryId('');
      setTagInput('');
      setSensitiveOverride(null);
      setExpiryOverride(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const activeCategoryId = categoryId || detected?.categoryId || 'inbox';
  const effectiveSensitive =
    sensitiveOverride !== null ? sensitiveOverride : Boolean(detected?.sensitive);
  const effectiveExpiry: ExpiryOption =
    expiryOverride !== null ? expiryOverride : detected?.sensitive ? '24h' : 'never';

  const handlePasteButton = async () => {
    try {
      if (typeof navigator.clipboard?.read === 'function') {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imgType = item.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            const draft = await compressImageBlobToDraft(blob);
            setPhotoDraft(draft);
            setText('');
            setCategoryId(draft.categoryId);
            setSensitiveOverride(null);
            setExpiryOverride(null);
            return;
          }
        }
      }
      if (typeof navigator.clipboard?.readText === 'function') {
        const pasted = await navigator.clipboard.readText();
        if (pasted) {
          setPhotoDraft(null);
          setText(pasted.slice(0, MAX_CONTENT_LENGTH));
          setSensitiveOverride(null);
          setExpiryOverride(null);
        } else {
          onError('Clipboard is empty.');
        }
      }
    } catch {
      onError('Clipboard permission blocked — tap inside the text field and choose Paste.');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onError('Please choose an image file.');
      return;
    }
    try {
      const draft = await compressImageBlobToDraft(file, file.name);
      setPhotoDraft(draft);
      setCategoryId(draft.categoryId);
    } catch {
      onError('Could not process that image.');
    }
  };

  const resetAndClose = () => {
    setText('');
    setPhotoDraft(null);
    setCategoryId('');
    setTagInput('');
    setSensitiveOverride(null);
    setExpiryOverride(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detected) return;
    setSaving(true);
    try {
      const extraTags = tagInput
        .split(/[,\s]+/)
        .map(sanitizeTag)
        .filter(Boolean);
      const mergedDraft: DetectedDraft = {
        ...detected,
        categoryId: activeCategoryId,
        tags: sanitizeTags([...detected.tags, ...extraTags]),
        sensitive: effectiveSensitive,
        expiresAtMs: expiryOptionToMs(effectiveExpiry),
      };
      await onSaveDraft(mergedDraft);
      resetAndClose();
    } catch {
      onError('Could not save clip. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs p-0 sm:p-4"
      onClick={resetAndClose}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-[#F2F2F7] dark:bg-[#141416] border border-black/10 dark:border-white/10 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pt-2.5 sm:hidden flex justify-center">
          <div className="w-10 h-1 rounded-full bg-black/20 dark:bg-white/25" />
        </div>

        <div className="flex items-center justify-between px-5 py-3.5 border-b border-black/[0.06] dark:border-white/[0.08]">
          <h2 className="font-display text-base font-semibold text-[#111827] dark:text-[#F5F5F7]">
            New Clip
          </h2>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Close"
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-full text-[#6B7280] dark:text-[#9CA3AF] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {/* Quick capture triggers */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => void handlePasteButton()}
              className="min-h-[44px] px-3 rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.1] text-xs font-semibold text-[#0A66FF] dark:text-[#60A5FA] inline-flex items-center justify-center gap-2 hover:bg-black/[0.02] dark:hover:bg-white/[0.05] cursor-pointer"
            >
              <ClipboardPaste className="w-4 h-4" />
              <span>Paste Clipboard</span>
            </button>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="min-h-[44px] px-3 rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.1] text-xs font-semibold text-[#111827] dark:text-[#F5F5F7] inline-flex items-center justify-center gap-2 hover:bg-black/[0.02] dark:hover:bg-white/[0.05] cursor-pointer"
            >
              <ImagePlus className="w-4 h-4" />
              <span>Add Photo</span>
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
          </div>

          {photoDraft ? (
            <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.1] p-3">
              <div className="relative rounded-xl overflow-hidden bg-[#F2F2F7] dark:bg-[#2C2C2E] aspect-[16/10]">
                <img
                  src={photoDraft.imageData}
                  alt={photoDraft.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
                <button
                  type="button"
                  onClick={() => setPhotoDraft(null)}
                  aria-label="Remove photo"
                  className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="mt-2 text-xs text-[#6B7280] dark:text-[#9CA3AF]">
                Photo detected · {photoDraft.imageMeta}
              </p>
              {photoDraft.ocrText && (
                <p className="mt-1.5 text-xs text-[#374151] dark:text-[#D1D5DB] bg-[#F2F2F7] dark:bg-[#2C2C2E] rounded-lg px-2.5 py-2 line-clamp-3">
                  Recognized text: {photoDraft.ocrText}
                </p>
              )}
            </div>
          ) : (
            <div>
              <textarea
                autoFocus
                rows={4}
                maxLength={MAX_CONTENT_LENGTH}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onPaste={async (e) => {
                  const items = Array.from(e.clipboardData?.items || []);
                  const imgItem = items.find((item) => item.type.startsWith('image/'));
                  if (imgItem) {
                    const file = imgItem.getAsFile();
                    if (file) {
                      e.preventDefault();
                      try {
                        const draft = await compressImageBlobToDraft(file, file.name || undefined);
                        setPhotoDraft(draft);
                        setCategoryId(draft.categoryId);
                      } catch {
                        onError('Could not read pasted image.');
                      }
                    }
                  }
                }}
                placeholder="Paste text, a link, code snippet, color hex, email, or use {{date}} / {{name}} templates..."
                className="w-full rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.1] p-3.5 text-sm text-[#111827] dark:text-[#F5F5F7] placeholder:text-[#9CA3AF] focus:outline-none focus:ring-2 focus:ring-[#0A66FF] resize-none"
              />
              {detected && (
                <div className="mt-1.5 space-y-1">
                  <p className="text-xs text-[#6B7280] dark:text-[#9CA3AF]">
                    Detected: {CLIP_TYPE_LABELS[detected.type]}
                    {detected.language ? ` (${detected.language})` : ''}
                    {detected.domain ? ` · ${detected.domain}` : ''}
                    {detected.sensitive ? ' · Sensitive auto-detected' : ''}
                    {detected.tags.length > 0
                      ? ` · ${detected.tags.map((t) => `#${t}`).join(' ')}`
                      : ''}
                  </p>
                  {templateInfo.all.length > 0 && (
                    <p className="text-xs font-mono text-[#0A66FF] dark:text-[#60A5FA]">
                      Template fields: {templateInfo.all.map((k) => `{{${k}}}`).join(', ')}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Privacy & expiry */}
          <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] divide-y divide-black/[0.06] dark:divide-white/[0.08]">
            <div className="flex items-center justify-between gap-3 px-3.5 py-3">
              <span className="inline-flex items-center gap-2 text-xs font-medium text-[#111827] dark:text-[#F5F5F7]">
                <EyeOff className="w-4 h-4 text-[#6B7280] dark:text-[#9CA3AF]" />
                <span>Mark as sensitive</span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={effectiveSensitive}
                onClick={() => setSensitiveOverride(!effectiveSensitive)}
                className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors cursor-pointer ${
                  effectiveSensitive ? 'bg-[#0A66FF]' : 'bg-black/15 dark:bg-white/20'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform mt-0.5 ${
                    effectiveSensitive ? 'translate-x-5.5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>
            <div className="px-3.5 py-3 space-y-2">
              <div className="flex items-center gap-2 text-xs font-medium text-[#111827] dark:text-[#F5F5F7]">
                <Clock className="w-4 h-4 text-[#6B7280] dark:text-[#9CA3AF]" />
                <span>Auto-expire</span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {EXPIRY_OPTIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setExpiryOverride(opt)}
                    className={`min-h-[34px] rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      effectiveExpiry === opt
                        ? 'bg-[#111827] dark:bg-[#F5F5F7] text-white dark:text-[#111827]'
                        : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-[#4B5563] dark:text-[#D1D5DB]'
                    }`}
                  >
                    {EXPIRY_LABELS[opt]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Category */}
          <div>
            <label className="block text-xs font-medium text-[#6B7280] dark:text-[#9CA3AF] mb-2">
              Category
            </label>
            <div className="flex flex-wrap gap-2">
              {categories.map((cat) => {
                const active = cat.id === activeCategoryId;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryId(cat.id)}
                    className={`min-h-[36px] px-3 rounded-xl text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#0A66FF] text-white'
                        : 'bg-white dark:bg-[#1C1C1E] text-[#374151] dark:text-[#D1D5DB] border border-black/[0.08] dark:border-white/[0.1]'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: active ? '#FFFFFF' : cat.color }}
                      aria-hidden="true"
                    />
                    <span>{cat.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Extra tags */}
          <div>
            <label className="block text-xs font-medium text-[#6B7280] dark:text-[#9CA3AF] mb-1.5">
              Additional tags (optional)
            </label>
            <input
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              placeholder="e.g. urgent, inspiration, ios"
              className="w-full min-h-[44px] rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.1] px-3.5 text-sm text-[#111827] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0A66FF]"
            />
          </div>
        </div>

        <div className="p-4 pb-safe border-t border-black/[0.06] dark:border-white/[0.08] bg-white/75 dark:bg-[#1C1C1E]/85 backdrop-blur-md">
          <button
            type="submit"
            disabled={!detected || saving}
            className="w-full min-h-[48px] rounded-xl bg-[#0A66FF] text-white text-sm font-semibold hover:bg-[#0052D6] disabled:opacity-40 transition-colors cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save to Clipnote'}
          </button>
        </div>
      </form>
    </div>
  );
};
