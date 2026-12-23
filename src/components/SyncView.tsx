import React, { useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  Cloud,
  CloudOff,
  Copy,
  Download,
  FileSpreadsheet,
  Lock,
  LogOut,
  Moon,
  RefreshCw,
  Smartphone,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { firebaseProjectId } from '../firebase';
import { PWAInstallButton } from './PWAInstallButton';

interface SyncViewProps {
  user: User | null;
  authBusy: boolean;
  isOnline: boolean;
  clipCount: number;
  localClipCount: number;
  localCategoryCount: number;
  duplicateCount: number;
  syncingLocal: boolean;
  autoSaveClipboard: boolean;
  isDark: boolean;
  hasAppLock: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onSyncLocal: () => void;
  onToggleAutoSave: (next: boolean) => void;
  onToggleTheme: () => void;
  onSetupLock: () => void;
  onDisableLock: () => void;
  onLockNow: () => void;
  onExportJson: () => void;
  onExportCsv: () => void;
  onImportJson: (file: File) => Promise<void>;
  onRemoveDuplicates: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export const SyncView: React.FC<SyncViewProps> = ({
  user,
  authBusy,
  isOnline,
  clipCount,
  localClipCount,
  localCategoryCount,
  duplicateCount,
  syncingLocal,
  autoSaveClipboard,
  isDark,
  hasAppLock,
  onSignIn,
  onSignOut,
  onSyncLocal,
  onToggleAutoSave,
  onToggleTheme,
  onSetupLock,
  onDisableLock,
  onLockNow,
  onExportJson,
  onExportCsv,
  onImportJson,
  onRemoveDuplicates,
  onNotify,
}) => {
  const importRef = useRef<HTMLInputElement | null>(null);
  const [copiedShortcut, setCopiedShortcut] = useState(false);
  const [deduping, setDeduping] = useState(false);
  const [importing, setImporting] = useState(false);

  const shortcutUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/?capture=` : '/?capture=';

  const hasLocalToSync = localClipCount > 0 || localCategoryCount > 0;

  const handleCopyShortcutUrl = async () => {
    try {
      await navigator.clipboard.writeText(shortcutUrl);
      setCopiedShortcut(true);
      onNotify('Shortcut capture URL copied');
      window.setTimeout(() => setCopiedShortcut(false), 1800);
    } catch {
      onNotify('Could not copy URL.');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImporting(true);
    try {
      await onImportJson(file);
    } finally {
      setImporting(false);
    }
  };

  const handleDedupe = async () => {
    if (deduping) return;
    setDeduping(true);
    try {
      await onRemoveDuplicates();
    } finally {
      setDeduping(false);
    }
  };

  const syncSummaryParts: string[] = [];
  if (localClipCount > 0) {
    syncSummaryParts.push(`${localClipCount} ${localClipCount === 1 ? 'clip' : 'clips'}`);
  }
  if (localCategoryCount > 0) {
    syncSummaryParts.push(
      `${localCategoryCount} ${localCategoryCount === 1 ? 'category' : 'categories'}`,
    );
  }

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h2 className="font-display text-2xl font-bold tracking-tight text-[#111827] dark:text-[#F5F5F7]">
          Cloud Sync & Settings
        </h2>
        <p className="mt-1 text-sm text-[#6B7280] dark:text-[#9CA3AF]">
          Synchronize across devices, protect sensitive clips, automate iOS capture, and back up your vault.
        </p>
      </div>

      {/* Account & Sync card */}
      <section className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-5 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#0A66FF]/10 text-[#0A66FF] dark:text-[#60A5FA] flex items-center justify-center shrink-0">
              {user && isOnline ? <Cloud className="w-5 h-5" /> : <CloudOff className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-base font-semibold text-[#111827] dark:text-[#F5F5F7] truncate">
                {user ? user.displayName || 'Google Account' : 'Local Mode'}
              </h3>
              <p className="text-xs text-[#6B7280] dark:text-[#9CA3AF] truncate">
                {user
                  ? `${user.email || 'Signed in'} · ${isOnline ? 'Sync active' : 'Offline — queued'}`
                  : `Firebase project: ${firebaseProjectId}`}
              </p>
            </div>
          </div>
          <span className="text-xs text-[#6B7280] dark:text-[#9CA3AF] tabular-nums shrink-0 mt-1">
            {clipCount} {clipCount === 1 ? 'clip' : 'clips'}
          </span>
        </div>

        {user ? (
          <div className="space-y-3 pt-1">
            {hasLocalToSync && (
              <button
                type="button"
                disabled={syncingLocal}
                onClick={onSyncLocal}
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#0A66FF] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#0052D6] disabled:opacity-50 cursor-pointer"
              >
                {syncingLocal ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4" />
                )}
                <span>
                  {syncingLocal
                    ? 'Uploading local data...'
                    : `Upload ${syncSummaryParts.join(' and ')} to cloud`}
                </span>
              </button>
            )}
            <button
              type="button"
              disabled={authBusy}
              onClick={onSignOut}
              className="w-full min-h-[44px] px-4 rounded-xl border border-black/10 dark:border-white/15 text-sm font-medium text-[#111827] dark:text-[#F5F5F7] inline-flex items-center justify-center gap-2 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign out</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <button
              type="button"
              disabled={authBusy}
              onClick={onSignIn}
              className="w-full min-h-[46px] px-4 rounded-xl bg-[#0A66FF] text-white text-sm font-semibold hover:bg-[#0052D6] disabled:opacity-50 transition-colors cursor-pointer"
            >
              {authBusy ? 'Signing in...' : 'Sign in with Google to Sync'}
            </button>
            <p className="text-[11px] leading-relaxed text-[#6B7280] dark:text-[#9CA3AF]">
              Connected to <span className="font-mono">{firebaseProjectId}</span>. In your Firebase Console, make sure Google Sign-In, Firestore (default DB), and Storage are enabled with your app domain authorized, and apply the project&apos;s security rules before syncing widely.
            </p>
          </div>
        )}
      </section>

      {/* Preferences & Security */}
      <section className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] divide-y divide-black/[0.06] dark:divide-white/[0.08]">
        <div className="flex items-center justify-between gap-4 p-4">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[#111827] dark:text-[#F5F5F7]">
              Auto-save detected clipboard
            </p>
            <p className="text-xs text-[#6B7280] dark:text-[#9CA3AF] mt-0.5 leading-relaxed">
              Save new text, links, and photos automatically when Clipnote reads your clipboard on open.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoSaveClipboard}
            onClick={() => onToggleAutoSave(!autoSaveClipboard)}
            className={`relative inline-flex h-7 w-12 shrink-0 rounded-full transition-colors cursor-pointer ${
              autoSaveClipboard ? 'bg-[#0A66FF]' : 'bg-black/15 dark:bg-white/20'
            }`}
          >
            <span
              className={`inline-block h-6 w-6 rounded-full bg-white shadow transform transition-transform mt-0.5 ${
                autoSaveClipboard ? 'translate-x-5.5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between gap-4 p-4">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[#111827] dark:text-[#F5F5F7]">
              App Lock (4-digit PIN)
            </p>
            <p className="text-xs text-[#6B7280] dark:text-[#9CA3AF] mt-0.5">
              {hasAppLock
                ? 'Locks automatically when reopened or inactive for 30s.'
                : 'Require a local passcode to view your clipboard vault.'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {hasAppLock && (
              <button
                type="button"
                onClick={onLockNow}
                className="min-h-[40px] px-3 rounded-xl border border-black/10 dark:border-white/15 text-xs font-medium text-[#111827] dark:text-[#F5F5F7] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                Lock
              </button>
            )}
            <button
              type="button"
              onClick={hasAppLock ? onDisableLock : onSetupLock}
              className={`min-h-[40px] px-3.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                hasAppLock
                  ? 'border border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10'
                  : 'border border-black/10 dark:border-white/15 text-[#111827] dark:text-[#F5F5F7] hover:bg-black/5 dark:hover:bg-white/10'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{hasAppLock ? 'Disable' : 'Set PIN'}</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 p-4">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[#111827] dark:text-[#F5F5F7]">
              Appearance
            </p>
            <p className="text-xs text-[#6B7280] dark:text-[#9CA3AF] mt-0.5">
              {isDark ? 'Dark theme active' : 'Light theme active'}
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="min-h-[40px] px-3.5 rounded-xl border border-black/10 dark:border-white/15 text-xs font-medium text-[#111827] dark:text-[#F5F5F7] inline-flex items-center gap-2 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span>{isDark ? 'Light' : 'Dark'}</span>
          </button>
        </div>

        {duplicateCount > 0 && (
          <div className="flex items-center justify-between gap-4 p-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#111827] dark:text-[#F5F5F7]">
                Duplicate cleanup
              </p>
              <p className="text-xs text-[#6B7280] dark:text-[#9CA3AF] mt-0.5">
                {duplicateCount} duplicate {duplicateCount === 1 ? 'clip' : 'clips'} detected. Keeps pinned and newest copies.
              </p>
            </div>
            <button
              type="button"
              disabled={deduping}
              onClick={() => void handleDedupe()}
              className="min-h-[40px] px-3.5 rounded-xl border border-red-500/30 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{deduping ? 'Cleaning...' : 'Remove'}</span>
            </button>
          </div>
        )}
      </section>

      {/* Export & Backup */}
      <section className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-5 space-y-3">
        <div>
          <h3 className="font-display text-sm font-semibold text-[#111827] dark:text-[#F5F5F7]">
            Export & Backup
          </h3>
          <p className="mt-1 text-xs text-[#6B7280] dark:text-[#9CA3AF] leading-relaxed">
            Download a full JSON backup (includes custom categories and tags), export a spreadsheet CSV, or restore from a previous backup.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <button
            type="button"
            disabled={clipCount === 0}
            onClick={onExportJson}
            className="min-h-[44px] px-3 rounded-xl border border-black/10 dark:border-white/15 text-xs font-semibold text-[#111827] dark:text-[#F5F5F7] inline-flex items-center justify-center gap-2 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Export JSON</span>
          </button>
          <button
            type="button"
            disabled={clipCount === 0}
            onClick={onExportCsv}
            className="min-h-[44px] px-3 rounded-xl border border-black/10 dark:border-white/15 text-xs font-semibold text-[#111827] dark:text-[#F5F5F7] inline-flex items-center justify-center gap-2 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            disabled={importing}
            onClick={() => importRef.current?.click()}
            className="min-h-[44px] px-3 rounded-xl bg-[#111827] dark:bg-[#F5F5F7] text-white dark:text-[#111827] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-40 cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>{importing ? 'Importing...' : 'Import JSON'}</span>
          </button>
          <input
            ref={importRef}
            type="file"
            accept="application/json,.json"
            onChange={(e) => void handleImportFile(e)}
            className="hidden"
          />
        </div>
      </section>

      {/* iOS Shortcuts & Share Sheet */}
      <section className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-5 space-y-3">
        <div className="flex items-center gap-2.5">
          <Smartphone className="w-4 h-4 text-[#0A66FF] dark:text-[#60A5FA]" />
          <h3 className="font-display text-sm font-semibold text-[#111827] dark:text-[#F5F5F7]">
            iOS Shortcuts & Share Sheet
          </h3>
        </div>
        <p className="text-xs leading-relaxed text-[#6B7280] dark:text-[#9CA3AF]">
          Create a 2-action Apple Shortcut for Back Tap or Share Sheet capture: (1) <span className="font-medium text-[#111827] dark:text-[#F5F5F7]">Get Clipboard</span> (URL-encoded) and (2) <span className="font-medium text-[#111827] dark:text-[#F5F5F7]">Open URL</span> appending your text to the capture endpoint below.
        </p>
        <div className="flex items-center gap-2">
          <code className="flex-1 min-w-0 truncate rounded-xl bg-[#F2F2F7] dark:bg-[#111113] px-3 py-2.5 text-[11px] font-mono text-[#374151] dark:text-[#D1D5DB]">
            {shortcutUrl}
          </code>
          <button
            type="button"
            onClick={() => void handleCopyShortcutUrl()}
            className="min-h-[40px] px-3 rounded-xl border border-black/10 dark:border-white/15 text-xs font-medium text-[#111827] dark:text-[#F5F5F7] inline-flex items-center gap-1.5 hover:bg-black/5 dark:hover:bg-white/10 shrink-0 cursor-pointer"
          >
            {copiedShortcut ? <Check className="w-3.5 h-3.5 text-[#0F766E]" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedShortcut ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </section>

      {/* Install on iPhone */}
      <section className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-5 space-y-3">
        <h3 className="font-display text-sm font-semibold text-[#111827] dark:text-[#F5F5F7]">
          iPhone & Home Screen App
        </h3>
        <p className="text-xs leading-relaxed text-[#6B7280] dark:text-[#9CA3AF]">
          Install Clipnote to your iPhone Home Screen for full-screen launch, offline access, Share Target support, and one-tap clipboard capture. Swipe right on any card to copy or pin; swipe left to delete.
        </p>
        <PWAInstallButton />
      </section>
    </div>
  );
};
