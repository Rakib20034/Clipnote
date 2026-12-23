import React, { useState } from 'react';
import { Check, ChevronRight, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { ClipCategory, ClipItem } from '../types';
import { CATEGORY_COLOR_SWATCHES } from '../types';

interface CategoriesViewProps {
  categories: ClipCategory[];
  clips: ClipItem[];
  onSelectCategory: (categoryId: string) => void;
  onCreateCategory: (name: string, color: string) => Promise<void>;
  onRenameCategory: (categoryId: string, newName: string) => Promise<void>;
  onDeleteCategory: (categoryId: string) => Promise<void>;
  onNotify: (msg: string) => void;
}

export const CategoriesView: React.FC<CategoriesViewProps> = ({
  categories,
  clips,
  onSelectCategory,
  onCreateCategory,
  onRenameCategory,
  onDeleteCategory,
  onNotify,
}) => {
  const [name, setName] = useState('');
  const [color, setColor] = useState(CATEGORY_COLOR_SWATCHES[0]);
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const countByCategory = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const clip of clips) {
      map.set(clip.categoryId, (map.get(clip.categoryId) || 0) + 1);
    }
    return map;
  }, [clips]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    try {
      await onCreateCategory(name, color);
      setName('');
      onNotify('Category created');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not create category.');
    } finally {
      setCreating(false);
    }
  };

  const commitRename = async (categoryId: string) => {
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setEditingId(null);
      return;
    }
    try {
      await onRenameCategory(categoryId, trimmed);
      setEditingId(null);
      onNotify('Category renamed');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not rename category.');
    }
  };

  const handleDelete = async (cat: ClipCategory) => {
    try {
      await onDeleteCategory(cat.id);
      setConfirmDeleteId(null);
      onNotify(`Deleted "${cat.name}" — clips moved to Inbox`);
    } catch {
      onNotify('Could not delete category.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold tracking-tight text-[#111827] dark:text-[#F5F5F7]">
          Categories
        </h2>
        <p className="mt-1 text-sm text-[#6B7280] dark:text-[#9CA3AF]">
          Organize saved text, links, photos, and snippets into dedicated folders.
        </p>
      </div>

      {/* Create category form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-4 space-y-3"
      >
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            placeholder="New category name (e.g. Travel, Receipts)..."
            className="flex-1 min-h-[44px] rounded-xl bg-[#F2F2F7] dark:bg-[#111113] px-3.5 text-sm text-[#111827] dark:text-[#F5F5F7] placeholder:text-[#9CA3AF] focus:outline-none focus:ring-2 focus:ring-[#0A66FF]"
          />
          <button
            type="submit"
            disabled={!name.trim() || creating}
            className="min-h-[44px] px-5 rounded-xl bg-[#0A66FF] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#0052D6] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Create</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-[#6B7280] dark:text-[#9CA3AF]">Marker:</span>
          {CATEGORY_COLOR_SWATCHES.map((swatch) => (
            <button
              key={swatch}
              type="button"
              onClick={() => setColor(swatch)}
              aria-label={`Select color ${swatch}`}
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-transform cursor-pointer ${
                color === swatch ? 'ring-2 ring-offset-2 ring-[#0A66FF] dark:ring-offset-[#1C1C1E] scale-105' : ''
              }`}
              style={{ backgroundColor: swatch }}
            />
          ))}
        </div>
      </form>

      {/* Categories grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {categories.map((cat) => {
          const count = countByCategory.get(cat.id) || 0;
          const isEditing = editingId === cat.id;
          const isConfirming = confirmDeleteId === cat.id;
          return (
            <div
              key={cat.id}
              className="flex items-center justify-between rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] overflow-hidden"
            >
              {isEditing ? (
                <div className="flex-1 flex items-center gap-2 px-3 py-2.5 min-h-[64px]">
                  <input
                    autoFocus
                    type="text"
                    maxLength={40}
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void commitRename(cat.id);
                      if (e.key === 'Escape') setEditingId(null);
                    }}
                    className="flex-1 min-h-[40px] rounded-lg bg-[#F2F2F7] dark:bg-[#111113] px-3 text-sm text-[#111827] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#0A66FF]"
                  />
                  <button
                    type="button"
                    onClick={() => void commitRename(cat.id)}
                    aria-label="Save category rename"
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg bg-[#0A66FF] text-white cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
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
                    onClick={() => onSelectCategory(cat.id)}
                    className="flex-1 min-h-[64px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-black/[0.02] dark:hover:bg-white/[0.04] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: cat.color }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="font-display text-[15px] font-semibold text-[#111827] dark:text-[#F5F5F7] truncate">
                          {cat.name}
                        </div>
                        <div className="text-xs text-[#6B7280] dark:text-[#9CA3AF] tabular-nums">
                          {count} {count === 1 ? 'clip' : 'clips'}
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[#9CA3AF] shrink-0" />
                  </button>

                  {!cat.isDefault && (
                    <div className="flex items-center border-l border-black/[0.05] dark:border-white/[0.06]">
                      {isConfirming ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleDelete(cat)}
                            className="min-h-[64px] px-3 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            aria-label="Cancel delete"
                            className="min-w-[40px] min-h-[64px] flex items-center justify-center text-[#6B7280] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(cat.id);
                              setRenameValue(cat.name);
                              setConfirmDeleteId(null);
                            }}
                            aria-label={`Rename ${cat.name}`}
                            className="min-w-[44px] min-h-[64px] flex items-center justify-center text-[#9CA3AF] hover:text-[#111827] dark:hover:text-[#F5F5F7] cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(cat.id)}
                            aria-label={`Delete ${cat.name}`}
                            className="min-w-[44px] min-h-[64px] flex items-center justify-center text-[#9CA3AF] hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
