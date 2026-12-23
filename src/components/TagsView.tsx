import React, { useMemo, useState } from 'react';
import { Check, Pencil, Search, Trash2, X } from 'lucide-react';
import type { ClipItem } from '../types';
import { sanitizeTag } from '../utils/classifier';

interface TagsViewProps {
  clips: ClipItem[];
  onSelectTag: (tag: string) => void;
  onRenameTag: (oldTag: string, newTag: string) => Promise<void>;
  onDeleteTag: (tag: string) => Promise<void>;
  onNotify: (msg: string) => void;
}

export const TagsView: React.FC<TagsViewProps> = ({
  clips,
  onSelectTag,
  onRenameTag,
  onDeleteTag,
  onNotify,
}) => {
  const [filter, setFilter] = useState('');
  const [editingTag, setEditingTag] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeleteTag, setConfirmDeleteTag] = useState<string | null>(null);

  const tagEntries = useMemo(() => {
    const counts = new Map<string, number>();
    for (const clip of clips) {
      for (const tag of clip.tags) {
        counts.set(tag, (counts.get(tag) || 0) + 1);
      }
    }
    const q = filter.trim().toLowerCase();
    return Array.from(counts.entries())
      .filter(([tag]) => (!q ? true : tag.includes(q)))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [clips, filter]);

  const startRename = (tag: string) => {
    setEditingTag(tag);
    setRenameValue(tag);
  };

  const commitRename = async (oldTag: string) => {
    const cleaned = sanitizeTag(renameValue);
    if (cleaned && cleaned !== oldTag) {
      try {
        await onRenameTag(oldTag, cleaned);
        onNotify(`Renamed #${oldTag} → #${cleaned}`);
      } catch {
        onNotify('Could not rename tag.');
      }
    }
    setEditingTag(null);
  };

  const handleDelete = async (tag: string) => {
    try {
      await onDeleteTag(tag);
      setConfirmDeleteTag(null);
      onNotify(`Removed #${tag}`);
    } catch {
      onNotify('Could not remove tag.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold tracking-tight text-[#111827] dark:text-[#F5F5F7]">
          Tags
        </h2>
        <p className="mt-1 text-sm text-[#6B7280] dark:text-[#9CA3AF]">
          Filter, rename, or clean up tags across all saved clipboard items.
        </p>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-[#9CA3AF] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter tags..."
          className="w-full min-h-[44px] rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] pl-10 pr-4 text-sm text-[#111827] dark:text-[#F5F5F7] placeholder:text-[#9CA3AF] focus:outline-none focus:ring-2 focus:ring-[#0A66FF]"
        />
      </div>

      {tagEntries.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-10 text-center">
          <p className="text-sm font-medium text-[#111827] dark:text-[#F5F5F7]">
            {filter ? 'No matching tags' : 'No tags yet'}
          </p>
          <p className="mt-1 text-xs text-[#6B7280] dark:text-[#9CA3AF]">
            Tags are generated automatically when you capture clips, or added inside any item.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] divide-y divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
          {tagEntries.map(([tag, count]) => (
            <div key={tag} className="flex items-center justify-between gap-2 px-4 min-h-[56px]">
              {editingTag === tag ? (
                <div className="flex-1 flex items-center gap-2 py-2">
                  <input
                    autoFocus
                    type="text"
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void commitRename(tag);
                      if (e.key === 'Escape') setEditingTag(null);
                    }}
                    className="flex-1 min-h-[40px] rounded-lg bg-[#F2F2F7] dark:bg-[#111113] px-3 text-sm text-[#111827] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0A66FF]"
                  />
                  <button
                    type="button"
                    onClick={() => void commitRename(tag)}
                    aria-label="Save tag rename"
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg bg-[#0A66FF] text-white cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingTag(null)}
                    aria-label="Cancel rename"
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-[#6B7280] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onSelectTag(tag)}
                    className="flex-1 py-3 flex items-center justify-between gap-3 text-left min-w-0 cursor-pointer"
                  >
                    <span className="font-mono text-sm font-medium text-[#111827] dark:text-[#F5F5F7] truncate">
                      #{tag}
                    </span>
                    <span className="text-xs text-[#6B7280] dark:text-[#9CA3AF] tabular-nums shrink-0">
                      {count} {count === 1 ? 'clip' : 'clips'}
                    </span>
                  </button>
                  <div className="flex items-center">
                    {confirmDeleteTag === tag ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleDelete(tag)}
                          className="min-h-[44px] px-3 rounded-xl text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                        >
                          Remove
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteTag(null)}
                          aria-label="Cancel remove"
                          className="min-w-[40px] min-h-[44px] flex items-center justify-center rounded-xl text-[#6B7280] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteTag(null);
                            startRename(tag);
                          }}
                          aria-label={`Rename #${tag}`}
                          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#6B7280] hover:text-[#111827] dark:hover:text-[#F5F5F7] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteTag(tag)}
                          aria-label={`Remove #${tag}`}
                          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#6B7280] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
