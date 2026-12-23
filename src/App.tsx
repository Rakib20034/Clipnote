import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckSquare,
  ClipboardPaste,
  Cloud,
  FolderInput,
  FolderOpen,
  Hash,
  ImagePlus,
  Layers,
  Moon,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Sun,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { ClipCard } from './components/ClipCard';
import { ClipDetailSheet } from './components/ClipDetailSheet';
import { QuickAddSheet } from './components/QuickAddSheet';
import { CategoriesView } from './components/CategoriesView';
import { TagsView } from './components/TagsView';
import { SyncView } from './components/SyncView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { PasscodeLockScreen, SetPasscodeModal, useAppLock } from './components/PasscodeLock';
import { TemplateFillModal } from './components/TemplateFillModal';
import { useClipStore } from './hooks/useClipStore';
import { useClipboardWatcher } from './hooks/useClipboardWatcher';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { signInWithGoogle, signOutUser } from './firebase';
import type { AppTab, ClipItem, ClipType, DetectedDraft } from './types';
import { CLIP_TYPE_LABELS } from './types';
import {
  classifyTextPayload,
  compressImageBlobToDraft,
  dataUrlToPngBlob,
  expandTemplate,
  extractTemplatePlaceholders,
} from './utils/classifier';
import { exportClipsAsCsv, exportClipsAsJson, parseBackupFile } from './utils/backup';

type SmartFilter = 'all' | 'pinned' | 'unread' | 'sensitive' | 'today' | ClipType;

const TYPE_FILTERS: { id: SmartFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'pinned', label: 'Pinned' },
  { id: 'unread', label: 'Unread' },
  { id: 'today', label: 'Today' },
  { id: 'sensitive', label: 'Sensitive' },
  { id: 'text', label: 'Text' },
  { id: 'link', label: 'Links' },
  { id: 'photo', label: 'Photos' },
  { id: 'code', label: 'Code' },
  { id: 'color', label: 'Colors' },
  { id: 'contact', label: 'Contacts' },
];

export default function App() {
  const store = useClipStore();
  const isOnline = useOnlineStatus();
  const appLock = useAppLock();

  const [tab, setTab] = useState<AppTab>('clips');
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<SmartFilter>('all');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [activeClipId, setActiveClipId] = useState<string | null>(null);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [setPinOpen, setSetPinOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  // Template fill modal state
  const [templateModal, setTemplateModal] = useState<{
    clip: ClipItem;
    clipboardText: string;
  } | null>(null);

  // Multi-select bulk mode state
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkMoveOpen, setBulkMoveOpen] = useState(false);
  const [bulkTagOpen, setBulkTagOpen] = useState(false);
  const [bulkTagValue, setBulkTagValue] = useState('');
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined'
      ? document.documentElement.classList.contains('dark')
      : false,
  );

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const dragDepthRef = useRef(0);
  const shareHandledRef = useRef(false);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const toggleTheme = useCallback(() => {
    setIsDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      try {
        localStorage.setItem('clipnote-theme', next ? 'dark' : 'light');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const { addClip } = store;
  const handleSaveDraft = useCallback(
    async (draft: DetectedDraft) => {
      try {
        await addClip(draft);
        showToast(`Saved ${CLIP_TYPE_LABELS[draft.type]}`);
      } catch {
        showToast('Could not save clip. Please check your connection.');
      }
    },
    [addClip, showToast],
  );

  const clipboard = useClipboardWatcher({
    existingFingerprints: store.existingFingerprints,
    autoSave: store.autoSaveClipboard,
    onAutoSave: handleSaveDraft,
    onMessage: showToast,
  });

  // Handle incoming iOS Shortcut / PWA Share Target URL parameters once
  useEffect(() => {
    if (!store.authReady || shareHandledRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const capture = params.get('capture');
    const urlParam = params.get('url');
    const textParam = params.get('text');
    const titleParam = params.get('title');

    const raw = (capture || urlParam || textParam || '').trim();
    if (!raw) return;

    shareHandledRef.current = true;
    const combined =
      !capture && !urlParam && titleParam && textParam && !textParam.includes(titleParam)
        ? `${titleParam}\n${textParam}`
        : raw;

    // Strip query params immediately so reload never re-saves
    window.history.replaceState({}, document.title, window.location.pathname);

    const draft = classifyTextPayload(combined);
    if (!draft) return;
    if (titleParam && !draft.url) {
      draft.title = titleParam.trim().slice(0, 160) || draft.title;
    }

    if (store.existingFingerprints.has(draft.fingerprint)) {
      showToast('Already saved in Clipnote');
      return;
    }
    void handleSaveDraft(draft);
  }, [store.authReady, store.existingFingerprints, handleSaveDraft, showToast]);

  // Keyboard shortcuts: Cmd/Ctrl+K or / focuses quick search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (appLock.isLocked) return;
      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setTab('clips');
        window.setTimeout(() => searchInputRef.current?.focus(), 0);
        return;
      }

      if (!isEditing && e.key === '/') {
        e.preventDefault();
        setTab('clips');
        window.setTimeout(() => searchInputRef.current?.focus(), 0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [appLock.isLocked]);

  // Drag-and-drop photo capture anywhere on window
  useEffect(() => {
    const onDragEnter = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        dragDepthRef.current += 1;
        setIsDraggingFile(true);
      }
    };
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        e.preventDefault();
      }
    };
    const onDragLeave = () => {
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setIsDraggingFile(false);
    };
    const onDrop = async (e: DragEvent) => {
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsDraggingFile(false);
      const file = Array.from(e.dataTransfer?.files || []).find((f) =>
        f.type.startsWith('image/'),
      );
      if (!file) return;
      try {
        const draft = await compressImageBlobToDraft(file, file.name);
        await handleSaveDraft(draft);
      } catch {
        showToast('Could not import dropped image.');
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [handleSaveDraft, showToast]);

  const categoryMap = useMemo(
    () => new Map(store.categories.map((c) => [c.id, c])),
    [store.categories],
  );

  const countByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const clip of store.clips) {
      map.set(clip.categoryId, (map.get(clip.categoryId) || 0) + 1);
    }
    return map;
  }, [store.clips]);

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const clip of store.clips) {
      for (const tag of clip.tags) {
        counts.set(tag, (counts.get(tag) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([tag]) => tag);
  }, [store.clips]);

  const filteredClips = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayMs = startOfToday.getTime();

    return store.clips.filter((clip) => {
      if (typeFilter === 'pinned' && !clip.pinned) return false;
      if (typeFilter === 'unread' && !(clip.type === 'link' && clip.opened === false)) {
        return false;
      }
      if (typeFilter === 'sensitive' && !clip.sensitive) return false;
      if (typeFilter === 'today' && (clip.createdAtMs || clip.updatedAtMs) < todayMs) {
        return false;
      }
      if (
        typeFilter !== 'all' &&
        typeFilter !== 'pinned' &&
        typeFilter !== 'unread' &&
        typeFilter !== 'sensitive' &&
        typeFilter !== 'today' &&
        clip.type !== typeFilter
      ) {
        return false;
      }
      if (selectedCategoryId && clip.categoryId !== selectedCategoryId) return false;
      if (selectedTag && !clip.tags.includes(selectedTag)) return false;

      if (!q) return true;
      const categoryName = categoryMap.get(clip.categoryId)?.name.toLowerCase() || '';
      return (
        clip.title.toLowerCase().includes(q) ||
        clip.content.toLowerCase().includes(q) ||
        (clip.ocrText?.toLowerCase().includes(q) ?? false) ||
        (clip.domain?.toLowerCase().includes(q) ?? false) ||
        (clip.language?.toLowerCase().includes(q) ?? false) ||
        clip.type.toLowerCase().includes(q) ||
        categoryName.includes(q) ||
        clip.tags.some((t) => t.includes(q.replace(/^#/, '')))
      );
    });
  }, [store.clips, searchQuery, typeFilter, selectedCategoryId, selectedTag, categoryMap]);

  const activeClip = useMemo(
    () => store.clips.find((c) => c.id === activeClipId) || null,
    [store.clips, activeClipId],
  );

  useEffect(() => {
    if (activeClipId && !store.clips.some((c) => c.id === activeClipId)) {
      setActiveClipId(null);
    }
  }, [activeClipId, store.clips]);

  // Keep selectedIds synced with existing clips
  useEffect(() => {
    if (!selectionMode) return;
    const valid = new Set(store.clips.map((c) => c.id));
    setSelectedIds((prev) => {
      const next = new Set(Array.from(prev).filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [selectionMode, store.clips]);

  const exitSelectionMode = useCallback(() => {
    setSelectionMode(false);
    setSelectedIds(new Set());
    setBulkMoveOpen(false);
    setBulkTagOpen(false);
    setBulkTagValue('');
    setConfirmBulkDelete(false);
  }, []);

  const toggleSelectClip = useCallback((clip: ClipItem) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(clip.id)) next.delete(clip.id);
      else next.add(clip.id);
      return next;
    });
    setConfirmBulkDelete(false);
  }, []);

  const markCopiedFeedback = useCallback(
    (clipId: string, label: string) => {
      if (typeof navigator.vibrate === 'function') navigator.vibrate(10);
      setCopiedId(clipId);
      showToast(label);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === clipId ? null : prev));
      }, 1600);
    },
    [showToast],
  );

  const handleCopyTextDirect = useCallback(
    async (text: string, clipId: string, label = 'Copied to clipboard') => {
      try {
        await navigator.clipboard.writeText(text);
        markCopiedFeedback(clipId, label);
      } catch {
        showToast('Copy blocked by browser permissions.');
      }
    },
    [markCopiedFeedback, showToast],
  );

  const handleCopyClip = useCallback(
    async (clip: ClipItem) => {
      try {
        if (
          clip.type === 'photo' &&
          clip.imageData &&
          typeof ClipboardItem !== 'undefined' &&
          navigator.clipboard?.write
        ) {
          // Pass a Promise<Blob> synchronously inside the click gesture so iOS Safari keeps activation.
          const pngPromise = dataUrlToPngBlob(clip.imageData);
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngPromise })]);
          markCopiedFeedback(clip.id, 'Photo copied');
          return;
        }

        if (clip.type !== 'photo') {
          const placeholders = extractTemplatePlaceholders(clip.content);
          if (placeholders.all.length > 0) {
            let clipboardText = '';
            if (placeholders.all.some((k) => k.toLowerCase() === 'clipboard')) {
              try {
                if (typeof navigator.clipboard?.readText === 'function') {
                  clipboardText = await navigator.clipboard.readText();
                }
              } catch {
                clipboardText = '';
              }
            }
            if (placeholders.custom.length > 0) {
              setTemplateModal({ clip, clipboardText });
              return;
            }
            const expanded = expandTemplate(clip.content, {}, clipboardText);
            await navigator.clipboard.writeText(expanded);
            markCopiedFeedback(clip.id, 'Template expanded & copied');
            return;
          }
        }

        await navigator.clipboard.writeText(clip.content);
        markCopiedFeedback(clip.id, 'Copied to clipboard');
      } catch {
        showToast('Copy blocked by browser permissions.');
      }
    },
    [markCopiedFeedback, showToast],
  );

  const handleShareClip = useCallback(
    async (clip: ClipItem) => {
      if (navigator.share) {
        try {
          await navigator.share({
            title: clip.title,
            text: clip.type === 'link' ? undefined : clip.content,
            url: clip.type === 'link' ? clip.url : undefined,
          });
          return;
        } catch {
          return;
        }
      }
      await handleCopyClip(clip);
    },
    [handleCopyClip],
  );

  const handleDeleteQuick = useCallback(
    async (clip: ClipItem) => {
      try {
        await store.deleteClip(clip.id);
        showToast('Clip deleted');
      } catch {
        showToast('Could not delete clip.');
      }
    },
    [store, showToast],
  );

  const handleSignIn = useCallback(async () => {
    setAuthBusy(true);
    try {
      await signInWithGoogle();
      showToast('Signed in — cloud sync enabled');
    } catch {
      showToast('Sign-in was canceled or blocked.');
    } finally {
      setAuthBusy(false);
    }
  }, [showToast]);

  const handleSignOut = useCallback(async () => {
    setAuthBusy(true);
    try {
      await signOutUser();
      setTab('clips');
      exitSelectionMode();
      showToast('Signed out — using local storage');
    } finally {
      setAuthBusy(false);
    }
  }, [showToast, exitSelectionMode]);

  const handleSyncLocal = useCallback(async () => {
    try {
      const count = await store.syncLocalToCloud();
      if (typeof count === 'number') {
        showToast(
          count > 0
            ? `Synced ${count} ${count === 1 ? 'clip' : 'clips'} to cloud`
            : 'Local categories & clips synced',
        );
      }
    } catch {
      showToast('Could not upload local data. Please try again.');
    }
  }, [store, showToast]);

  const handleExportJson = useCallback(() => {
    exportClipsAsJson(store.clips, store.categories);
    showToast('JSON backup downloaded');
  }, [store.clips, store.categories, showToast]);

  const handleExportCsv = useCallback(() => {
    exportClipsAsCsv(store.clips, store.categories);
    showToast('CSV export downloaded');
  }, [store.clips, store.categories, showToast]);

  const handleImportJson = useCallback(
    async (file: File) => {
      try {
        const parsed = await parseBackupFile(file);
        const added = await store.importBackup(parsed.clips, parsed.categories);
        showToast(
          added > 0
            ? `Imported ${added} ${added === 1 ? 'clip' : 'clips'}`
            : 'No new clips found in backup',
        );
      } catch {
        showToast('Invalid Clipnote backup file.');
      }
    },
    [store, showToast],
  );

  const handleRemoveDuplicates = useCallback(async () => {
    try {
      const removed = await store.removeDuplicates();
      showToast(
        removed > 0
          ? `Removed ${removed} duplicate ${removed === 1 ? 'clip' : 'clips'}`
          : 'No duplicates found',
      );
    } catch {
      showToast('Could not remove duplicates.');
    }
  }, [store, showToast]);

  const clearFilters = () => {
    setSearchQuery('');
    setTypeFilter('all');
    setSelectedCategoryId(null);
    setSelectedTag(null);
  };

  const hasActiveFilter = Boolean(
    searchQuery.trim() || typeFilter !== 'all' || selectedCategoryId || selectedTag,
  );

  const selectedArray = Array.from(selectedIds);
  const allFilteredSelected =
    filteredClips.length > 0 && filteredClips.every((c) => selectedIds.has(c.id));

  const navItems: { id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'clips', label: 'Clips', icon: Layers },
    { id: 'categories', label: 'Categories', icon: FolderOpen },
    { id: 'tags', label: 'Tags', icon: Hash },
    { id: 'sync', label: 'Sync', icon: Cloud },
  ];

  const activeCategoryName = selectedCategoryId ? categoryMap.get(selectedCategoryId)?.name : null;
  const headingTitle = activeCategoryName
    ? activeCategoryName
    : selectedTag
      ? `#${selectedTag}`
      : typeFilter === 'pinned'
        ? 'Pinned'
        : typeFilter === 'unread'
          ? 'Unread Links'
          : typeFilter === 'sensitive'
            ? 'Sensitive'
            : typeFilter === 'today'
              ? 'Today'
              : 'Clipboard';

  if (appLock.isLocked) {
    return <PasscodeLockScreen onUnlock={appLock.unlock} />;
  }

  return (
    <div className="min-h-screen bg-[#F2F2F7] dark:bg-[#000000] text-[#111827] dark:text-[#F5F5F7] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 xl:w-72 shrink-0 border-r border-black/[0.06] dark:border-white/[0.08] bg-white/80 dark:bg-[#111113]/90 backdrop-blur-md sticky top-0 h-screen">
        <div className="px-6 pt-6 pb-4 flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              setTab('clips');
              clearFilters();
            }}
            className="font-display text-xl font-bold tracking-tight text-[#111827] dark:text-[#F5F5F7] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Clipnote
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[#6B7280] dark:text-[#9CA3AF] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        {/* Primary nav */}
        <nav className="px-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  if (item.id !== 'clips') exitSelectionMode();
                }}
                className={`w-full min-h-[42px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#0A66FF]/10 text-[#0A66FF] dark:text-[#60A5FA]'
                    : 'text-[#374151] dark:text-[#D1D5DB] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
                {item.id === 'clips' && (
                  <span className="ml-auto text-xs tabular-nums opacity-70">
                    {store.clips.length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Scrollable Categories & Tags */}
        <div className="flex-1 overflow-y-auto px-3 py-5 space-y-6 no-scrollbar">
          <div>
            <div className="px-3 mb-2 text-xs font-medium text-[#6B7280] dark:text-[#9CA3AF]">
              Categories
            </div>
            <div className="space-y-0.5">
              {store.categories.map((cat) => {
                const active = tab === 'clips' && selectedCategoryId === cat.id;
                const count = countByCategory.get(cat.id) || 0;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setTab('clips');
                      setSelectedTag(null);
                      setSelectedCategoryId((prev) => (prev === cat.id ? null : cat.id));
                    }}
                    className={`w-full min-h-[36px] px-3 rounded-lg flex items-center gap-2.5 text-[13px] transition-colors cursor-pointer ${
                      active
                        ? 'bg-black/[0.06] dark:bg-white/[0.1] font-semibold text-[#111827] dark:text-[#F5F5F7]'
                        : 'text-[#4B5563] dark:text-[#A1A1AA] hover:bg-black/[0.03] dark:hover:bg-white/[0.05]'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: cat.color }}
                      aria-hidden="true"
                    />
                    <span className="truncate">{cat.name}</span>
                    <span className="ml-auto text-xs tabular-nums opacity-60">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {allTags.length > 0 && (
            <div>
              <div className="px-3 mb-2 text-xs font-medium text-[#6B7280] dark:text-[#9CA3AF]">
                Tags
              </div>
              <div className="px-3 flex flex-wrap gap-x-3 gap-y-1.5">
                {allTags.slice(0, 12).map((tag) => {
                  const active = tab === 'clips' && selectedTag === tag;
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => {
                        setTab('clips');
                        setSelectedCategoryId(null);
                        setSelectedTag((prev) => (prev === tag ? null : tag));
                      }}
                      className={`text-xs font-mono transition-colors cursor-pointer ${
                        active
                          ? 'text-[#0A66FF] dark:text-[#60A5FA] font-semibold underline underline-offset-4'
                          : 'text-[#6B7280] dark:text-[#9CA3AF] hover:text-[#111827] dark:hover:text-[#F5F5F7]'
                      }`}
                    >
                      #{tag}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Bottom sync / install slot */}
        <div className="p-4 border-t border-black/[0.06] dark:border-white/[0.08] space-y-2.5">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={() => {
              setTab('sync');
              exitSelectionMode();
            }}
            className="w-full px-3 py-2.5 rounded-xl bg-[#F2F2F7] dark:bg-[#1C1C1E] flex items-center gap-2.5 text-left hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <Cloud className="w-4 h-4 text-[#0A66FF] dark:text-[#60A5FA] shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#111827] dark:text-[#F5F5F7] truncate">
                {store.user ? store.user.displayName || 'Synced' : 'Local Mode'}
              </div>
              <div className="text-[11px] text-[#6B7280] dark:text-[#9CA3AF] truncate">
                {store.user
                  ? isOnline
                    ? 'Cloud sync on'
                    : 'Offline'
                  : 'Sign in to sync devices'}
              </div>
            </div>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact Sticky Header */}
        <header className="sticky top-0 z-30 pt-safe bg-[#F2F2F7]/85 dark:bg-[#000000]/85 backdrop-blur-md border-b border-black/[0.06] dark:border-white/[0.08]">
          <div className="max-w-7xl mx-auto px-4 lg:px-8 h-14 flex items-center justify-between gap-3">
            <span className="lg:hidden font-display text-lg font-bold tracking-tight whitespace-nowrap shrink-0">
              Clipnote
            </span>

            {/* Desktop Quick Search in header */}
            <div className="hidden lg:block flex-1 max-w-xl relative">
              <Search className="w-4 h-4 text-[#9CA3AF] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (tab !== 'clips') setTab('clips');
                }}
                placeholder="Search clips, photo text, links, tags... (⌘K)"
                className="w-full h-10 rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] pl-10 pr-9 text-sm text-[#111827] dark:text-[#F5F5F7] placeholder:text-[#9CA3AF] focus:outline-none focus:ring-2 focus:ring-[#0A66FF]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-full text-[#9CA3AF] hover:text-[#111827] dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Header actions */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void clipboard.readClipboard(true)}
                disabled={clipboard.isReading}
                className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-xs font-semibold text-[#0A66FF] dark:text-[#60A5FA] inline-flex items-center gap-1.5 hover:bg-black/[0.03] dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {clipboard.isReading ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ClipboardPaste className="w-3.5 h-3.5" />
                )}
                <span>Paste</span>
              </button>

              <button
                type="button"
                onClick={() => setQuickAddOpen(true)}
                aria-label="Add new clip"
                className="min-w-[40px] min-h-[40px] px-3 rounded-xl bg-[#0A66FF] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#0052D6] active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span className="hidden sm:inline">New Clip</span>
              </button>
            </div>
          </div>
        </header>

        {/* Scrollable page body */}
        <main
          className={`flex-1 max-w-7xl w-full mx-auto px-4 lg:px-8 pt-4 space-y-5 ${
            selectionMode ? 'pb-40 lg:pb-28' : 'pb-24 lg:pb-12'
          }`}
        >
          {/* Auto-detected clipboard prompt banner */}
          {clipboard.detectedDraft && (
            <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-[#0A66FF]/30 p-3.5 flex items-center gap-3">
              {clipboard.detectedDraft.type === 'photo' && clipboard.detectedDraft.imageData ? (
                <img
                  src={clipboard.detectedDraft.imageData}
                  alt="Detected clipboard photo"
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-xl object-cover shrink-0 bg-[#F2F2F7]"
                />
              ) : clipboard.detectedDraft.type === 'color' ? (
                <div
                  className="w-12 h-12 rounded-xl shrink-0 border border-black/10"
                  style={{ backgroundColor: clipboard.detectedDraft.content }}
                />
              ) : (
                <div className="w-11 h-11 rounded-xl bg-[#0A66FF]/10 text-[#0A66FF] dark:text-[#60A5FA] flex items-center justify-center shrink-0">
                  <ClipboardPaste className="w-5 h-5" />
                </div>
              )}

              <div className="flex-1 min-w-0">
                <p className="text-xs text-[#0A66FF] dark:text-[#60A5FA] font-medium">
                  Detected on clipboard · {CLIP_TYPE_LABELS[clipboard.detectedDraft.type]}
                  {clipboard.detectedDraft.sensitive ? ' · Sensitive' : ''}
                </p>
                <p className="text-sm font-medium text-[#111827] dark:text-[#F5F5F7] truncate">
                  {clipboard.detectedDraft.sensitive
                    ? 'Protected content ready to save'
                    : clipboard.detectedDraft.title}
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void clipboard.acceptDetected()}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#0A66FF] text-white text-xs font-semibold hover:bg-[#0052D6] cursor-pointer"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={clipboard.dismissDetected}
                  aria-label="Dismiss detected clip"
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#6B7280] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Clips Feed View */}
          {tab === 'clips' && (
            <>
              {/* Mobile Quick Search Bar */}
              <div className="lg:hidden relative">
                <Search className="w-4 h-4 text-[#9CA3AF] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search clips, photo text, tags..."
                  className="w-full min-h-[44px] rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] pl-10 pr-10 text-sm text-[#111827] dark:text-[#F5F5F7] placeholder:text-[#9CA3AF] focus:outline-none focus:ring-2 focus:ring-[#0A66FF]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-[#9CA3AF] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Heading + Segmented Type Filter */}
              <div className="space-y-3">
                <div className="flex items-end justify-between gap-3">
                  <div className="min-w-0">
                    <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[#111827] dark:text-[#F5F5F7] truncate">
                      {headingTitle}
                    </h1>
                    <p className="text-xs text-[#6B7280] dark:text-[#9CA3AF] mt-0.5 tabular-nums">
                      {filteredClips.length} {filteredClips.length === 1 ? 'item' : 'items'}
                      {!store.user ? ' · Local mode' : ' · Cloud synced'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {hasActiveFilter && (
                      <button
                        type="button"
                        onClick={clearFilters}
                        className="min-h-[36px] px-2.5 rounded-lg text-xs font-medium text-[#0A66FF] dark:text-[#60A5FA] hover:bg-[#0A66FF]/10 whitespace-nowrap cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                    {filteredClips.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          selectionMode ? exitSelectionMode() : setSelectionMode(true)
                        }
                        className={`min-h-[36px] px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                          selectionMode
                            ? 'bg-[#0A66FF] text-white'
                            : 'bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-[#374151] dark:text-[#D1D5DB]'
                        }`}
                      >
                        <CheckSquare className="w-3.5 h-3.5" />
                        <span>{selectionMode ? 'Done' : 'Select'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Horizontal Smart & Type Filter Bar */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {TYPE_FILTERS.map((f) => {
                    const active = typeFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setTypeFilter(f.id)}
                        className={`min-h-[36px] px-3.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#111827] dark:bg-[#F5F5F7] text-white dark:text-[#111827]'
                            : 'bg-white dark:bg-[#1C1C1E] text-[#4B5563] dark:text-[#A1A1AA] border border-black/[0.06] dark:border-white/[0.08] hover:text-[#111827] dark:hover:text-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Loading / Empty / Grid */}
              {store.cloudLoading ? (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className="h-36 rounded-2xl bg-white/70 dark:bg-[#1C1C1E]/70 border border-black/[0.05] dark:border-white/[0.06] animate-pulse"
                    />
                  ))}
                </div>
              ) : filteredClips.length === 0 ? (
                <div className="rounded-3xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-8 sm:p-12 text-center max-w-xl mx-auto mt-4">
                  <div className="w-12 h-12 rounded-2xl bg-[#0A66FF]/10 text-[#0A66FF] dark:text-[#60A5FA] flex items-center justify-center mx-auto">
                    <ClipboardPaste className="w-6 h-6" />
                  </div>
                  <h2 className="mt-4 font-display text-lg font-semibold text-[#111827] dark:text-[#F5F5F7]">
                    {hasActiveFilter ? 'No clips match your filter' : 'Your clipboard vault is empty'}
                  </h2>
                  <p className="mt-1.5 text-sm text-[#6B7280] dark:text-[#9CA3AF] leading-relaxed">
                    {hasActiveFilter
                      ? 'Try a different search term or clear your active category and tag filters.'
                      : 'Copy any text, link, code snippet, color, or photo and tap Paste — or press ⌘V anywhere to save instantly.'}
                  </p>
                  {!hasActiveFilter && clipboard.permissionBlocked && (
                    <p className="mt-2 text-xs text-[#6B7280] dark:text-[#9CA3AF]">
                      Automatic background read is blocked by this browser — tap Paste anytime to read your clipboard.
                    </p>
                  )}
                  <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-2.5">
                    {hasActiveFilter ? (
                      <button
                        type="button"
                        onClick={clearFilters}
                        className="w-full sm:w-auto min-h-[44px] px-5 rounded-xl bg-[#0A66FF] text-white text-sm font-semibold hover:bg-[#0052D6] cursor-pointer"
                      >
                        Reset Filters
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => void clipboard.readClipboard(true)}
                          className="w-full sm:w-auto min-h-[44px] px-5 rounded-xl bg-[#0A66FF] text-white text-sm font-semibold hover:bg-[#0052D6] inline-flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <ClipboardPaste className="w-4 h-4" />
                          <span>Paste from Clipboard</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setQuickAddOpen(true)}
                          className="w-full sm:w-auto min-h-[44px] px-5 rounded-xl border border-black/10 dark:border-white/15 text-sm font-medium text-[#111827] dark:text-[#F5F5F7] hover:bg-black/5 dark:hover:bg-white/10 inline-flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <ImagePlus className="w-4 h-4" />
                          <span>Add Photo or Note</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {filteredClips.map((clip) => (
                    <ClipCard
                      key={clip.id}
                      clip={clip}
                      category={categoryMap.get(clip.categoryId)}
                      copiedId={copiedId}
                      selectionMode={selectionMode}
                      selected={selectedIds.has(clip.id)}
                      onCopy={(c) => void handleCopyClip(c)}
                      onSelect={(c) => setActiveClipId(c.id)}
                      onTogglePin={(c) => void store.togglePin(c)}
                      onToggleSelect={toggleSelectClip}
                      onDeleteQuick={(c) => void handleDeleteQuick(c)}
                      onLinkOpened={(id) => void store.markLinkOpened(id)}
                    />
                  ))}
                </div>
              )}
            </>
          )}

          {tab === 'categories' && (
            <CategoriesView
              categories={store.categories}
              clips={store.clips}
              onSelectCategory={(catId) => {
                setSelectedCategoryId(catId);
                setSelectedTag(null);
                setTypeFilter('all');
                setTab('clips');
              }}
              onCreateCategory={store.createCategory}
              onRenameCategory={store.renameCategory}
              onDeleteCategory={store.deleteCategory}
              onNotify={showToast}
            />
          )}

          {tab === 'tags' && (
            <TagsView
              clips={store.clips}
              onSelectTag={(tag) => {
                setSelectedTag(tag);
                setSelectedCategoryId(null);
                setTypeFilter('all');
                setTab('clips');
              }}
              onRenameTag={store.renameTagEverywhere}
              onDeleteTag={store.removeTagEverywhere}
              onNotify={showToast}
            />
          )}

          {tab === 'sync' && (
            <SyncView
              user={store.user}
              authBusy={authBusy}
              isOnline={isOnline}
              clipCount={store.clips.length}
              localClipCount={store.localClipCount}
              localCategoryCount={store.localCategoryCount}
              duplicateCount={store.duplicateCount}
              syncingLocal={store.syncingLocal}
              autoSaveClipboard={store.autoSaveClipboard}
              isDark={isDark}
              hasAppLock={appLock.hasLock}
              onSignIn={() => void handleSignIn()}
              onSignOut={() => void handleSignOut()}
              onSyncLocal={() => void handleSyncLocal()}
              onToggleAutoSave={(next) => void store.setAutoSaveClipboard(next)}
              onToggleTheme={toggleTheme}
              onSetupLock={() => setSetPinOpen(true)}
              onDisableLock={() => {
                appLock.disablePin();
                showToast('App Lock disabled');
              }}
              onLockNow={() => appLock.lockNow()}
              onExportJson={handleExportJson}
              onExportCsv={handleExportCsv}
              onImportJson={handleImportJson}
              onRemoveDuplicates={handleRemoveDuplicates}
              onNotify={showToast}
            />
          )}
        </main>
      </div>

      {/* Sticky Bulk Action Bar when selecting */}
      {selectionMode && tab === 'clips' && (
        <div className="fixed bottom-16 lg:bottom-4 left-0 right-0 lg:left-64 xl:left-72 z-40 px-3 lg:px-8 pb-safe pointer-events-none">
          <div className="max-w-3xl mx-auto pointer-events-auto rounded-2xl bg-[#111827] dark:bg-[#1C1C1E] text-white border border-white/15 shadow-xl p-3 space-y-2.5">
            {bulkMoveOpen && (
              <div className="flex flex-wrap gap-1.5 pb-2 border-b border-white/10">
                {store.categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={async () => {
                      await store.bulkMoveCategory(selectedArray, cat.id);
                      showToast(`Moved ${selectedArray.length} to ${cat.name}`);
                      setBulkMoveOpen(false);
                      exitSelectionMode();
                    }}
                    className="min-h-[34px] px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium cursor-pointer"
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            )}

            {bulkTagOpen && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!bulkTagValue.trim()) return;
                  await store.bulkAddTag(selectedArray, bulkTagValue);
                  showToast(`Tagged ${selectedArray.length} clips`);
                  setBulkTagValue('');
                  setBulkTagOpen(false);
                  exitSelectionMode();
                }}
                className="flex gap-2 pb-2 border-b border-white/10"
              >
                <input
                  type="text"
                  autoFocus
                  value={bulkTagValue}
                  onChange={(e) => setBulkTagValue(e.target.value)}
                  placeholder="Add tag to selected..."
                  className="flex-1 min-h-[36px] rounded-lg bg-white/10 px-3 text-xs text-white placeholder:text-white/50 focus:outline-none focus:ring-1 focus:ring-[#60A5FA]"
                />
                <button
                  type="submit"
                  className="min-h-[36px] px-3 rounded-lg bg-[#0A66FF] text-xs font-semibold cursor-pointer"
                >
                  Apply
                </button>
              </form>
            )}

            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (allFilteredSelected) {
                      setSelectedIds(new Set());
                    } else {
                      setSelectedIds(new Set(filteredClips.map((c) => c.id)));
                    }
                  }}
                  className="min-h-[36px] px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium cursor-pointer"
                >
                  {allFilteredSelected ? 'None' : 'All'}
                </button>
                <span className="text-xs text-white/80 tabular-nums">
                  {selectedArray.length} selected
                </span>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={selectedArray.length === 0}
                  onClick={async () => {
                    await store.bulkSetPin(selectedArray, true);
                    showToast(`Pinned ${selectedArray.length} clips`);
                    exitSelectionMode();
                  }}
                  aria-label="Pin selected"
                  className="min-w-[38px] min-h-[38px] rounded-lg hover:bg-white/15 flex items-center justify-center disabled:opacity-35 cursor-pointer"
                >
                  <Pin className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={selectedArray.length === 0}
                  onClick={() => {
                    setBulkTagOpen(false);
                    setBulkMoveOpen((v) => !v);
                  }}
                  aria-label="Move selected to category"
                  className="min-w-[38px] min-h-[38px] rounded-lg hover:bg-white/15 flex items-center justify-center disabled:opacity-35 cursor-pointer"
                >
                  <FolderInput className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={selectedArray.length === 0}
                  onClick={() => {
                    setBulkMoveOpen(false);
                    setBulkTagOpen((v) => !v);
                  }}
                  aria-label="Tag selected"
                  className="min-w-[38px] min-h-[38px] rounded-lg hover:bg-white/15 flex items-center justify-center disabled:opacity-35 cursor-pointer"
                >
                  <Tag className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={selectedArray.length === 0}
                  onClick={async () => {
                    if (!confirmBulkDelete) {
                      setConfirmBulkDelete(true);
                      return;
                    }
                    await store.bulkDelete(selectedArray);
                    showToast(`Deleted ${selectedArray.length} clips`);
                    exitSelectionMode();
                  }}
                  className={`min-h-[38px] px-2.5 rounded-lg inline-flex items-center gap-1 text-xs font-semibold disabled:opacity-35 cursor-pointer ${
                    confirmBulkDelete
                      ? 'bg-red-600 text-white'
                      : 'text-red-300 hover:bg-red-500/20'
                  }`}
                >
                  <Trash2 className="w-4 h-4" />
                  {confirmBulkDelete && <span>Confirm</span>}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav
        aria-label="Primary navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/90 dark:bg-[#111113]/92 backdrop-blur-md border-t border-black/[0.08] dark:border-white/[0.1] pb-safe"
      >
        <div className="grid grid-cols-4 h-16 items-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  if (item.id !== 'clips') exitSelectionMode();
                }}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                  active
                    ? 'text-[#0A66FF] dark:text-[#60A5FA]'
                    : 'text-[#6B7280] dark:text-[#9CA3AF]'
                }`}
              >
                <Icon className="w-[21px] h-[21px]" />
                <span className="text-[10px] font-medium tracking-tight">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Drag & drop overlay */}
      {isDraggingFile && (
        <div className="fixed inset-0 z-50 bg-[#0A66FF]/15 backdrop-blur-sm flex items-center justify-center p-6 pointer-events-none">
          <div className="rounded-3xl bg-white dark:bg-[#1C1C1E] border-2 border-dashed border-[#0A66FF] px-10 py-8 text-center">
            <ImagePlus className="w-8 h-8 text-[#0A66FF] mx-auto" />
            <p className="mt-3 font-display text-base font-semibold text-[#111827] dark:text-[#F5F5F7]">
              Drop photo to save to Clipnote
            </p>
          </div>
        </div>
      )}

      {/* Offline banner */}
      {!isOnline && (
        <div className="fixed bottom-20 lg:bottom-5 left-4 z-40 rounded-xl bg-amber-600 text-white px-3.5 py-2 text-xs font-medium shadow-md">
          Offline — showing cached clips
        </div>
      )}

      {/* Toast notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 rounded-xl bg-[#111827] dark:bg-[#F5F5F7] text-white dark:text-[#111827] px-4 py-2.5 text-xs font-semibold inline-flex items-center gap-2 shadow-lg whitespace-nowrap"
        >
          <Check className="w-3.5 h-3.5 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Detail / Edit Sheet */}
      <ClipDetailSheet
        clip={activeClip}
        categories={store.categories}
        allTags={allTags}
        copiedId={copiedId}
        onClose={() => setActiveClipId(null)}
        onCopy={(c) => void handleCopyClip(c)}
        onLinkOpened={(id) => void store.markLinkOpened(id)}
        onSave={async (id, updates) => {
          try {
            await store.updateClip(id, updates);
            showToast('Saved changes');
          } catch (err) {
            showToast('Could not save changes.');
            throw err;
          }
        }}
        onDelete={async (id) => {
          try {
            await store.deleteClip(id);
            showToast('Clip deleted');
          } catch (err) {
            showToast('Could not delete clip.');
            throw err;
          }
        }}
        onShare={(c) => void handleShareClip(c)}
      />

      {/* Quick Add / Photo Upload Sheet */}
      <QuickAddSheet
        open={quickAddOpen}
        categories={store.categories}
        onClose={() => setQuickAddOpen(false)}
        onSaveDraft={handleSaveDraft}
        onError={showToast}
      />

      {/* Template Variable Fill Modal */}
      <TemplateFillModal
        clip={templateModal?.clip || null}
        clipboardText={templateModal?.clipboardText || ''}
        onClose={() => setTemplateModal(null)}
        onCopyExpanded={(text, clipId) =>
          void handleCopyTextDirect(text, clipId, 'Template expanded & copied')
        }
      />

      {/* Set 4-Digit App Lock PIN Modal */}
      <SetPasscodeModal
        open={setPinOpen}
        onClose={() => setSetPinOpen(false)}
        onSavePin={async (pin) => {
          await appLock.setPin(pin);
          showToast('App Lock PIN enabled');
        }}
      />
    </div>
  );
}
