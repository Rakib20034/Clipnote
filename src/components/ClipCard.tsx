import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Image as ImageIcon,
  Link2,
  Mail,
  Palette,
  Phone,
  Pin,
  Trash2,
} from 'lucide-react';
import type { ClipCategory, ClipItem } from '../types';
import { CLIP_TYPE_LABELS } from '../types';
import {
  extractTemplatePlaceholders,
  formatRelativeTime,
  safeExternalHref,
} from '../utils/classifier';

interface ClipCardProps {
  clip: ClipItem;
  category?: ClipCategory;
  copiedId: string | null;
  selectionMode?: boolean;
  selected?: boolean;
  onCopy: (clip: ClipItem) => void;
  onSelect: (clip: ClipItem) => void;
  onTogglePin: (clip: ClipItem) => void;
  onToggleSelect?: (clip: ClipItem) => void;
  onDeleteQuick?: (clip: ClipItem) => void;
  onLinkOpened?: (clipId: string) => void;
}

const TYPE_ICONS = {
  text: FileText,
  link: Link2,
  photo: ImageIcon,
  code: Code2,
  color: Palette,
  contact: Mail,
};

function formatRemainingExpiry(expiresAtMs?: number): string | null {
  if (!expiresAtMs || expiresAtMs <= 0) return null;
  const diffMin = Math.ceil((expiresAtMs - Date.now()) / 60_000);
  if (diffMin <= 0) return 'Expiring';
  if (diffMin < 60) return `Expires ${diffMin}m`;
  const diffHr = Math.ceil(diffMin / 60);
  if (diffHr < 48) return `Expires ${diffHr}h`;
  return `Expires ${Math.ceil(diffHr / 24)}d`;
}

export const ClipCard: React.FC<ClipCardProps> = ({
  clip,
  category,
  copiedId,
  selectionMode = false,
  selected = false,
  onCopy,
  onSelect,
  onTogglePin,
  onToggleSelect,
  onDeleteQuick,
  onLinkOpened,
}) => {
  const [imgSrc, setImgSrc] = useState<string | undefined>(clip.storageUrl || clip.imageData);
  const [imgFailed, setImgFailed] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [swipeX, setSwipeX] = useState(0);
  const [swiping, setSwiping] = useState(false);
  const [confirmSwipeDelete, setConfirmSwipeDelete] = useState(false);

  const touchStartRef = useRef<{ x: number; y: number; locked: 'h' | 'v' | null } | null>(null);

  useEffect(() => {
    setImgSrc(clip.storageUrl || clip.imageData);
    setImgFailed(false);
  }, [clip.storageUrl, clip.imageData]);

  useEffect(() => {
    if (selectionMode) {
      setSwipeX(0);
      setConfirmSwipeDelete(false);
    }
  }, [selectionMode]);

  const isCopied = copiedId === clip.id;
  const externalHref = safeExternalHref(clip.url, clip.type, clip.content);
  const isPhone = clip.type === 'contact' && !clip.content.includes('@');
  const Icon = isPhone ? Phone : TYPE_ICONS[clip.type];
  const isSensitiveHidden = Boolean(clip.sensitive && !revealed);

  const templateInfo = useMemo(
    () => (clip.type === 'photo' ? { all: [], custom: [] } : extractTemplatePlaceholders(clip.content)),
    [clip.type, clip.content],
  );
  const expiryLabel = formatRemainingExpiry(clip.expiresAtMs);

  const metaParts: string[] = [
    clip.type === 'code' && clip.language ? clip.language.toUpperCase() : CLIP_TYPE_LABELS[clip.type],
  ];
  if (category?.name) metaParts.push(category.name);
  if (clip.type === 'link' && clip.opened === false) metaParts.push('Unread');
  if (clip.sensitive) metaParts.push('Sensitive');
  if (expiryLabel) metaParts.push(expiryLabel);
  if (templateInfo.all.length > 0) metaParts.push(`Template · ${templateInfo.all.length}`);
  if (clip.type === 'photo' && clip.storageUrl) metaParts.push('HD');
  if (clip.type === 'photo' && clip.ocrText) metaParts.push('OCR');
  if (clip.sourceDevice) metaParts.push(clip.sourceDevice);
  metaParts.push(formatRelativeTime(clip.updatedAtMs || clip.createdAtMs));

  const handleImageError = () => {
    if (imgSrc && clip.imageData && imgSrc !== clip.imageData) {
      setImgSrc(clip.imageData);
    } else {
      setImgFailed(true);
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (selectionMode || e.touches.length !== 1) return;
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY, locked: null };
    setSwiping(true);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (selectionMode || !touchStartRef.current || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - touchStartRef.current.x;
    const dy = t.clientY - touchStartRef.current.y;

    if (!touchStartRef.current.locked) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        touchStartRef.current.locked = 'h';
      } else if (Math.abs(dy) > 10) {
        touchStartRef.current.locked = 'v';
        setSwiping(false);
        return;
      } else {
        return;
      }
    }
    if (touchStartRef.current.locked === 'h') {
      const clamped = Math.max(-104, Math.min(116, dx));
      setSwipeX(clamped);
    }
  };

  const handleTouchEnd = () => {
    if (!touchStartRef.current) return;
    touchStartRef.current = null;
    setSwiping(false);
    if (swipeX > 64) {
      setSwipeX(112);
      setConfirmSwipeDelete(false);
    } else if (swipeX < -58 && onDeleteQuick) {
      setSwipeX(-92);
    } else {
      setSwipeX(0);
      setConfirmSwipeDelete(false);
    }
  };

  const resetSwipe = () => {
    setSwipeX(0);
    setConfirmSwipeDelete(false);
  };

  const handleBodyClick = () => {
    if (swipeX !== 0) {
      resetSwipe();
      return;
    }
    if (selectionMode && onToggleSelect) {
      onToggleSelect(clip);
      return;
    }
    onSelect(clip);
  };

  return (
    <div className="relative rounded-2xl overflow-hidden bg-[#E5E5EA] dark:bg-[#111113]">
      {/* Swipe-revealed background actions (touch devices) */}
      {!selectionMode && swipeX > 0 && (
        <div className="absolute inset-y-0 left-0 flex items-stretch">
          <button
            type="button"
            onClick={() => {
              onCopy(clip);
              resetSwipe();
            }}
            className="w-14 flex flex-col items-center justify-center gap-1 bg-[#0A66FF] text-white text-[10px] font-semibold cursor-pointer"
            aria-label="Copy clip"
          >
            <Copy className="w-4 h-4" />
            <span>Copy</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onTogglePin(clip);
              resetSwipe();
            }}
            className="w-14 flex flex-col items-center justify-center gap-1 bg-[#0F766E] text-white text-[10px] font-semibold cursor-pointer"
            aria-label={clip.pinned ? 'Unpin clip' : 'Pin clip'}
          >
            <Pin className={`w-4 h-4 ${clip.pinned ? 'fill-current' : ''}`} />
            <span>{clip.pinned ? 'Unpin' : 'Pin'}</span>
          </button>
        </div>
      )}

      {!selectionMode && swipeX < 0 && onDeleteQuick && (
        <div className="absolute inset-y-0 right-0 flex items-stretch">
          <button
            type="button"
            onClick={() => {
              if (confirmSwipeDelete) {
                onDeleteQuick(clip);
                resetSwipe();
              } else {
                setConfirmSwipeDelete(true);
              }
            }}
            className="w-[92px] flex flex-col items-center justify-center gap-1 bg-red-600 text-white text-[10px] font-semibold cursor-pointer"
            aria-label={confirmSwipeDelete ? 'Confirm delete clip' : 'Delete clip'}
          >
            <Trash2 className="w-4 h-4" />
            <span>{confirmSwipeDelete ? 'Confirm' : 'Delete'}</span>
          </button>
        </div>
      )}

      <article
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={{
          transform: swipeX !== 0 ? `translateX(${swipeX}px)` : undefined,
          transition: swiping ? 'none' : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className={`group relative flex flex-col rounded-2xl bg-white dark:bg-[#1C1C1E] border transition-colors overflow-hidden h-full ${
          selected
            ? 'border-[#0A66FF] ring-1 ring-[#0A66FF]'
            : 'border-black/[0.06] dark:border-white/[0.08] hover:border-black/[0.14] dark:hover:border-white/[0.18]'
        }`}
      >
        {/* Main clickable body */}
        <button
          type="button"
          onClick={handleBodyClick}
          className="flex-1 text-left p-4 pb-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0A66FF] cursor-pointer"
        >
          {/* Top quiet metadata line (zero pills) */}
          <div className="flex items-center justify-between gap-2 text-xs text-[#6B7280] dark:text-[#9CA3AF]">
            <div className="flex items-center gap-1.5 min-w-0 truncate">
              {selectionMode ? (
                <span
                  className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                    selected
                      ? 'bg-[#0A66FF] border-[#0A66FF] text-white'
                      : 'border-black/25 dark:border-white/30'
                  }`}
                  aria-hidden="true"
                >
                  {selected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                </span>
              ) : (
                <Icon className="w-3.5 h-3.5 shrink-0 opacity-75" />
              )}
              <span className="truncate">{metaParts.join(' · ')}</span>
            </div>
            {clip.pinned && (
              <Pin
                className="w-3.5 h-3.5 shrink-0 text-[#0A66FF] dark:text-[#60A5FA] fill-current"
                aria-label="Pinned"
              />
            )}
          </div>

          {/* Visual preview tailored to clip type */}
          {clip.type === 'photo' && (
            <div className="mt-3 rounded-xl overflow-hidden bg-[#F2F2F7] dark:bg-[#2C2C2E] aspect-[16/10] flex items-center justify-center">
              {imgSrc && !imgFailed ? (
                <img
                  src={imgSrc}
                  alt={clip.title}
                  referrerPolicy="no-referrer"
                  onError={handleImageError}
                  className={`w-full h-full object-cover transition-[filter] ${
                    isSensitiveHidden ? 'blur-xl scale-105 select-none' : ''
                  }`}
                />
              ) : (
                <div className="flex flex-col items-center justify-center gap-1.5 text-[#6B7280] dark:text-[#9CA3AF] p-4 text-center">
                  <ImageIcon className="w-6 h-6 opacity-60" />
                  <span className="text-xs">{clip.imageMeta || 'Image preview unavailable'}</span>
                </div>
              )}
            </div>
          )}

          {clip.type === 'color' && (
            <div className="mt-3 flex items-center gap-3">
              <div
                className="w-12 h-12 rounded-xl shrink-0 border border-black/10 dark:border-white/15"
                style={{ backgroundColor: clip.content }}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <div className="font-mono text-base font-medium text-[#111827] dark:text-[#F5F5F7] truncate tabular-nums">
                  {clip.content}
                </div>
                <div className="text-xs text-[#6B7280] dark:text-[#9CA3AF] mt-0.5">
                  Tap to inspect swatch
                </div>
              </div>
            </div>
          )}

          {clip.type !== 'color' && (
            <h3 className="mt-2 font-display text-[15px] font-semibold text-[#111827] dark:text-[#F5F5F7] leading-snug line-clamp-2 break-words">
              {clip.title}
            </h3>
          )}

          {clip.type === 'code' && (
            <pre
              className={`mt-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#111113] p-3 text-[12px] leading-relaxed font-mono text-[#1F2937] dark:text-[#E5E7EB] overflow-hidden max-h-28 whitespace-pre-wrap break-all ${
                isSensitiveHidden ? 'blur-md select-none' : ''
              }`}
            >
              {clip.content.slice(0, 260)}
            </pre>
          )}

          {clip.type === 'link' && clip.url && (
            <p
              className={`mt-1.5 text-[13px] font-mono text-[#0A66FF] dark:text-[#60A5FA] truncate ${
                isSensitiveHidden ? 'blur-sm select-none' : ''
              }`}
            >
              {clip.domain || clip.url}
            </p>
          )}

          {clip.type === 'text' && (clip.content !== clip.title || isSensitiveHidden) && (
            <p
              className={`mt-1.5 text-[13.5px] leading-relaxed text-[#4B5563] dark:text-[#A1A1AA] line-clamp-3 break-words ${
                isSensitiveHidden ? 'blur-md select-none' : ''
              }`}
            >
              {clip.content}
            </p>
          )}

          {clip.type === 'photo' && clip.ocrText && !isSensitiveHidden && (
            <p className="mt-2 text-xs text-[#6B7280] dark:text-[#9CA3AF] line-clamp-2 break-words">
              {clip.ocrText}
            </p>
          )}

          {clip.type === 'contact' && (
            <p
              className={`mt-1 text-[13px] font-mono text-[#4B5563] dark:text-[#A1A1AA] truncate ${
                isSensitiveHidden ? 'blur-sm select-none' : ''
              }`}
            >
              {clip.content}
            </p>
          )}

          {/* Quiet inline tags (zero pills) */}
          {clip.tags.length > 0 && (
            <div className="mt-3 text-xs text-[#6B7280] dark:text-[#9CA3AF] truncate">
              {clip.tags
                .slice(0, 4)
                .map((tag) => `#${tag}`)
                .join('  ')}
              {clip.tags.length > 4 ? `  +${clip.tags.length - 4}` : ''}
            </div>
          )}
        </button>

        {/* Bottom tactile action bar */}
        <div className="flex items-center justify-between border-t border-black/[0.06] dark:border-white/[0.08] px-2 py-1">
          <div className="flex items-center">
            <button
              type="button"
              disabled={selectionMode}
              onClick={() => onCopy(clip)}
              className={`inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                isCopied
                  ? 'text-[#0F766E] dark:text-[#2DD4BF]'
                  : 'text-[#0A66FF] dark:text-[#60A5FA] hover:bg-[#0A66FF]/[0.07]'
              }`}
            >
              {isCopied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>
                {isCopied
                  ? 'Copied'
                  : templateInfo.custom.length > 0
                    ? 'Fill & Copy'
                    : 'Copy'}
              </span>
            </button>

            {clip.sensitive && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRevealed((r) => !r);
                }}
                aria-label={revealed ? 'Hide sensitive content' : 'Reveal sensitive content'}
                className="min-h-[44px] px-2.5 inline-flex items-center gap-1 rounded-xl text-xs font-medium text-[#6B7280] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-[#F5F5F7] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{revealed ? 'Hide' : 'Reveal'}</span>
              </button>
            )}
          </div>

          <div className="flex items-center">
            {externalHref && (
              <a
                href={externalHref}
                target={clip.type === 'link' ? '_blank' : undefined}
                rel={clip.type === 'link' ? 'noopener noreferrer' : undefined}
                onClick={(e) => {
                  e.stopPropagation();
                  onLinkOpened?.(clip.id);
                }}
                aria-label={
                  clip.type === 'link' ? 'Open link' : isPhone ? 'Call number' : 'Send email'
                }
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#6B7280] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-[#F5F5F7] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
              >
                <ExternalLink className="w-4 h-4" />
              </a>
            )}
            <button
              type="button"
              disabled={selectionMode}
              onClick={() => onTogglePin(clip)}
              aria-label={clip.pinned ? 'Unpin clip' : 'Pin clip'}
              className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl transition-colors cursor-pointer disabled:opacity-40 ${
                clip.pinned
                  ? 'text-[#0A66FF] dark:text-[#60A5FA] hover:bg-[#0A66FF]/10'
                  : 'text-[#6B7280] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-[#F5F5F7] hover:bg-black/5 dark:hover:bg-white/10'
              }`}
            >
              <Pin className={`w-4 h-4 ${clip.pinned ? 'fill-current' : ''}`} />
            </button>
          </div>
        </div>
      </article>
    </div>
  );
};
