import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  EyeOff,
  Pin,
  Plus,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import type { ClipCategory, ClipItem, ExpiryOption } from '../types';
import { CLIP_TYPE_LABELS, EXPIRY_LABELS, expiryOptionToMs } from '../types';
import {
  extractTemplatePlaceholders,
  MAX_CONTENT_LENGTH,
  MAX_OCR_TEXT_LENGTH,
  MAX_TAGS,
  MAX_TITLE_LENGTH,
  safeExternalHref,
  sanitizeTag,
  sanitizeTags,
} from '../utils/classifier';

interface ClipDetailSheetProps {
  clip: ClipItem | null;
  categories: ClipCategory[];
  allTags: string[];
  onClose: () => void;
  onCopy: (clip: ClipItem) => void;
  onSave: (
    clipId: string,
    updates: {
      title: string;
      content: string;
      categoryId: string;
      tags: string[];
      pinned: boolean;
      sensitive?: boolean;
      expiresAtMs?: number | null;
      ocrText?: string;
    },
  ) => Promise<void>;
  onDelete: (clipId: string) => Promise<void>;
  onShare: (clip: ClipItem) => void;
  onLinkOpened?: (clipId: string) => void;
  copiedId: string | null;
}

const EXPIRY_OPTIONS: ExpiryOption[] = ['never', '1h', '24h', '7d'];

export const ClipDetailSheet: React.FC<ClipDetailSheetProps> = ({
  clip,
  categories,
  allTags,
  onClose,
  onCopy,
  onSave,
  onDelete,
  onShare,
  onLinkOpened,
  copiedId,
}) => {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [ocrText, setOcrText] = useState('');
  const [categoryId, setCategoryId] = useState('inbox');
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState('');
  const [pinned, setPinned] = useState(false);
  const [sensitive, setSensitive] = useState(false);
  const [expiryChange, setExpiryChange] = useState<ExpiryOption | 'unchanged'>('unchanged');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!clip) return;
    setTitle(clip.title);
    setContent(clip.content);
    setOcrText(clip.ocrText || '');
    setCategoryId(clip.categoryId);
    setTags(clip.tags);
    setPinned(clip.pinned);
    setSensitive(Boolean(clip.sensitive));
    setExpiryChange('unchanged');
    setTagDraft('');
    setConfirmDelete(false);
    setDeleting(false);
  }, [clip]);

  useEffect(() => {
    if (!clip) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDelete) {
          setConfirmDelete(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [clip, confirmDelete, onClose]);

  const templateInfo = useMemo(
    () => (clip && clip.type !== 'photo' ? extractTemplatePlaceholders(content) : { all: [], custom: [] }),
    [clip, content],
  );

  if (!clip) return null;

  const isCopied = copiedId === clip.id;
  const externalHref = safeExternalHref(clip.url, clip.type, content);
  const photoPreviewSrc = clip.storageUrl || clip.imageData;
  const hasExpirySet = Boolean(clip.expiresAtMs && clip.expiresAtMs > 0);
  const dirty =
    title.trim() !== clip.title ||
    content !== clip.content ||
    ocrText !== (clip.ocrText || '') ||
    categoryId !== clip.categoryId ||
    pinned !== clip.pinned ||
    sensitive !== Boolean(clip.sensitive) ||
    expiryChange !== 'unchanged' ||
    tags.join(',') !== clip.tags.join(',');

  const addTag = (raw: string) => {
    const cleaned = sanitizeTag(raw);
    if (!cleaned || tags.includes(cleaned) || tags.length >= MAX_TAGS) return;
    setTags((prev) => sanitizeTags([...prev, cleaned]));
    setTagDraft('');
  };

  const removeTag = (target: string) => {
    setTags((prev) => prev.filter((t) => t !== target));
  };

  const suggestedTags = allTags.filter((t) => !tags.includes(t)).slice(0, 6);

  const handleSave = async () => {
    const cleanTitle = title.trim().slice(0, MAX_TITLE_LENGTH) || clip.title;
    const cleanContent = content.slice(0, MAX_CONTENT_LENGTH);
    const updates: {
      title: string;
      content: string;
      categoryId: string;
      tags: string[];
      pinned: boolean;
      sensitive?: boolean;
      expiresAtMs?: number | null;
      ocrText?: string;
    } = {
      title: cleanTitle,
      content: cleanContent,
      categoryId,
      tags: sanitizeTags(tags),
      pinned,
      sensitive,
    };
    if (clip.type === 'photo') {
      updates.ocrText = ocrText.slice(0, MAX_OCR_TEXT_LENGTH);
    }
    if (expiryChange === 'never') {
      updates.expiresAtMs = null;
    } else if (expiryChange !== 'unchanged') {
      updates.expiresAtMs = expiryOptionToMs(expiryChange) ?? null;
    }
    setSaving(true);
    try {
      await onSave(clip.id, updates);
      onClose();
    } catch {
      // Error surfaced via parent toast handler
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      await onDelete(clip.id);
      onClose();
    } catch {
      // Error surfaced via parent toast handler
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end lg:items-stretch lg:justify-end bg-black/40 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Clip details"
        className="w-full lg:w-[460px] max-h-[92vh] lg:max-h-full rounded-t-3xl lg:rounded-none lg:border-l border-black/10 dark:border-white/10 bg-[#F2F2F7] dark:bg-[#141416] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle for mobile */}
        <div className="pt-2.5 lg:hidden flex justify-center">
          <div className="w-10 h-1 rounded-full bg-black/20 dark:bg-white/25" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-black/[0.06] dark:border-white/[0.08]">
          <div className="min-w-0">
            <p className="text-xs text-[#6B7280] dark:text-[#9CA3AF]">
              {CLIP_TYPE_LABELS[clip.type]} · {clip.sourceDevice}
              {clip.storageUrl ? ' · Full HD' : ''}
              {clip.imageMeta ? ` · ${clip.imageMeta}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPinned((p) => !p)}
              aria-label={pinned ? 'Unpin clip' : 'Pin clip'}
              className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full transition-colors cursor-pointer ${
                pinned
                  ? 'text-[#0A66FF] dark:text-[#60A5FA] bg-[#0A66FF]/10'
                  : 'text-[#6B7280] dark:text-[#9CA3AF] hover:bg-black/5 dark:hover:bg-white/10'
              }`}
            >
              <Pin className={`w-4 h-4 ${pinned ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[#6B7280] dark:text-[#9CA3AF] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {clip.type === 'photo' && photoPreviewSrc && (
            <div className="rounded-2xl overflow-hidden bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08]">
              <img
                src={photoPreviewSrc}
                alt={title}
                referrerPolicy="no-referrer"
                className="w-full max-h-72 object-contain bg-black/5 dark:bg-black/30"
              />
              <div className="px-3.5 py-2 border-t border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between text-xs text-[#6B7280] dark:text-[#9CA3AF]">
                <span>{clip.storageUrl ? 'Full-resolution cloud photo' : 'Compressed preview'}</span>
                <a
                  href={photoPreviewSrc}
                  download={`${(title || 'clipnote-photo').replace(/[^a-zA-Z0-9_-]/g, '_')}.jpg`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-[#0A66FF] dark:text-[#60A5FA] hover:underline"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Save</span>
                </a>
              </div>
            </div>
          )}

          {clip.type === 'color' && (
            <div className="rounded-2xl overflow-hidden border border-black/[0.08] dark:border-white/[0.1]">
              <div className="h-28 w-full" style={{ backgroundColor: content }} />
              <div className="bg-white dark:bg-[#1C1C1E] px-4 py-3 flex items-center justify-between">
                <span className="font-mono text-sm font-medium text-[#111827] dark:text-[#F5F5F7]">
                  {content}
                </span>
                <span className="text-xs text-[#6B7280] dark:text-[#9CA3AF]">Color swatch</span>
              </div>
            </div>
          )}

          {/* Quick action strip */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onCopy(clip)}
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0A66FF] text-white text-sm font-semibold hover:bg-[#0052D6] transition-colors cursor-pointer"
            >
              {isCopied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{isCopied ? 'Copied' : clip.type === 'photo' ? 'Copy Photo' : 'Copy'}</span>
            </button>
            {externalHref && (
              <a
                href={externalHref}
                target={clip.type === 'link' ? '_blank' : undefined}
                rel={clip.type === 'link' ? 'noopener noreferrer' : undefined}
                onClick={() => onLinkOpened?.(clip.id)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.1] text-[#111827] dark:text-[#F5F5F7] hover:bg-black/5 dark:hover:bg-white/10"
                aria-label="Open"
              >
                <ExternalLink className="w-4 h-4" />
              </a>
            )}
            <button
              type="button"
              onClick={() => onShare(clip)}
              aria-label="Share clip"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.1] text-[#111827] dark:text-[#F5F5F7] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
            </button>
          </div>

          {/* Title */}
          <div>
            <label className="block text-xs font-medium text-[#6B7280] dark:text-[#9CA3AF] mb-1.5">
              Title
            </label>
            <input
              type="text"
              value={title}
              maxLength={MAX_TITLE_LENGTH}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full min-h-[44px] rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.1] px-3.5 text-sm text-[#111827] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0A66FF]"
            />
          </div>

          {/* Content / Caption */}
          <div>
            <label className="block text-xs font-medium text-[#6B7280] dark:text-[#9CA3AF] mb-1.5">
              {clip.type === 'photo' ? 'Caption' : 'Content'}
            </label>
            <textarea
              value={content}
              maxLength={MAX_CONTENT_LENGTH}
              rows={clip.type === 'photo' ? 2 : clip.type === 'code' ? 7 : 5}
              onChange={(e) => setContent(e.target.value)}
              className={`w-full rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.1] p-3.5 text-sm text-[#111827] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0A66FF] resize-y ${
                clip.type === 'code' || clip.type === 'color' || clip.type === 'link'
                  ? 'font-mono text-[13px]'
                  : ''
              }`}
            />
            {templateInfo.all.length > 0 && (
              <p className="mt-1.5 text-xs text-[#6B7280] dark:text-[#9CA3AF] font-mono">
                Template placeholders: {templateInfo.all.map((k) => `{{${k}}}`).join(', ')}
              </p>
            )}
          </div>

          {/* Searchable OCR text for photos */}
          {clip.type === 'photo' && (
            <div>
              <label className="block text-xs font-medium text-[#6B7280] dark:text-[#9CA3AF] mb-1.5">
                Searchable photo text (OCR)
              </label>
              <textarea
                value={ocrText}
                maxLength={MAX_OCR_TEXT_LENGTH}
                rows={3}
                onChange={(e) => setOcrText(e.target.value)}
                placeholder="Type or edit text recognized inside this photo so you can find it via instant search..."
                className="w-full rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.1] p-3 text-sm text-[#111827] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0A66FF] resize-y"
              />
            </div>
          )}

          {/* Privacy & Auto-expiry */}
          <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] divide-y divide-black/[0.06] dark:divide-white/[0.08]">
            <div className="flex items-center justify-between gap-3 p-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <EyeOff className="w-4 h-4 text-[#6B7280] dark:text-[#9CA3AF] shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#111827] dark:text-[#F5F5F7]">
                    Sensitive clip
                  </p>
                  <p className="text-[11px] text-[#6B7280] dark:text-[#9CA3AF]">
                    Blur preview until you tap Reveal
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={sensitive}
                onClick={() => setSensitive((s) => !s)}
                className={`relative inline-flex h-7 w-12 shrink-0 rounded-full transition-colors cursor-pointer ${
                  sensitive ? 'bg-[#0A66FF]' : 'bg-black/15 dark:bg-white/20'
                }`}
              >
                <span
                  className={`inline-block h-6 w-6 rounded-full bg-white shadow transform transition-transform mt-0.5 ${
                    sensitive ? 'translate-x-5.5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            <div className="p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-2 font-semibold text-[#111827] dark:text-[#F5F5F7]">
                  <Clock className="w-4 h-4 text-[#6B7280] dark:text-[#9CA3AF]" />
                  <span>Auto-expire</span>
                </span>
                <span className="text-[11px] text-[#6B7280] dark:text-[#9CA3AF]">
                  {expiryChange === 'unchanged'
                    ? hasExpirySet && clip.expiresAtMs
                      ? `Current: ${new Date(clip.expiresAtMs).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`
                      : 'Never expires'
                    : `Set to ${EXPIRY_LABELS[expiryChange]}`}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {EXPIRY_OPTIONS.map((opt) => {
                  const active =
                    expiryChange === opt ||
                    (expiryChange === 'unchanged' && opt === 'never' && !hasExpirySet);
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setExpiryChange(opt)}
                      className={`min-h-[36px] rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#111827] dark:bg-[#F5F5F7] text-white dark:text-[#111827]'
                          : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-[#4B5563] dark:text-[#D1D5DB]'
                      }`}
                    >
                      {EXPIRY_LABELS[opt]}
                    </button>
                  );
                })}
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
                const active = cat.id === categoryId;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryId(cat.id)}
                    className={`min-h-[38px] px-3 rounded-xl text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#0A66FF] text-white'
                        : 'bg-white dark:bg-[#1C1C1E] text-[#374151] dark:text-[#D1D5DB] border border-black/[0.08] dark:border-white/[0.1] hover:bg-black/5 dark:hover:bg-white/10'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: active ? '#FFFFFF' : cat.color }}
                      aria-hidden="true"
                    />
                    <span>{cat.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tags */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-medium text-[#6B7280] dark:text-[#9CA3AF]">
                Tags ({tags.length}/{MAX_TAGS})
              </label>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    addTag(tagDraft);
                  }
                }}
                placeholder="Add a tag..."
                disabled={tags.length >= MAX_TAGS}
                className="flex-1 min-h-[44px] rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.1] px-3.5 text-sm text-[#111827] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0A66FF] disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() => addTag(tagDraft)}
                disabled={!sanitizeTag(tagDraft) || tags.length >= MAX_TAGS}
                className="min-h-[44px] px-4 rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.1] text-[#111827] dark:text-[#F5F5F7] hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40 inline-flex items-center gap-1.5 text-sm font-medium cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add</span>
              </button>
            </div>

            {tags.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-2">
                {tags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => removeTag(tag)}
                    className="min-h-[34px] px-2.5 rounded-lg bg-[#0A66FF]/10 text-[#0A66FF] dark:text-[#60A5FA] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#0A66FF]/20 cursor-pointer"
                  >
                    <span>#{tag}</span>
                    <X className="w-3 h-3" />
                  </button>
                ))}
              </div>
            )}

            {suggestedTags.length > 0 && tags.length < MAX_TAGS && (
              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#6B7280] dark:text-[#9CA3AF]">
                <span>Quick add:</span>
                {suggestedTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => addTag(tag)}
                    className="hover:text-[#0A66FF] dark:hover:text-[#60A5FA] underline-offset-2 hover:underline cursor-pointer"
                  >
                    #{tag}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer actions */}
        <div className="p-4 pb-safe border-t border-black/[0.06] dark:border-white/[0.08] bg-white/70 dark:bg-[#1C1C1E]/80 backdrop-blur-md flex items-center justify-between gap-3">
          {confirmDelete ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleDelete()}
                className="min-h-[44px] px-4 rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-700 disabled:opacity-50 cursor-pointer"
              >
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDelete(false)}
                className="min-h-[44px] px-3 rounded-xl text-sm font-medium text-[#4B5563] dark:text-[#9CA3AF] hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              aria-label="Delete clip"
              className="min-h-[44px] px-3 rounded-xl text-red-600 dark:text-red-400 hover:bg-red-500/10 inline-flex items-center gap-1.5 text-sm font-medium cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>Delete</span>
            </button>
          )}

          <button
            type="button"
            disabled={!dirty || saving}
            onClick={() => void handleSave()}
            className="min-h-[44px] px-6 rounded-xl bg-[#111827] dark:bg-[#F5F5F7] text-white dark:text-[#111827] text-sm font-semibold disabled:opacity-35 hover:opacity-90 transition-opacity cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>
    </div>
  );
};
