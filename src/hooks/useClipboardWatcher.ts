import { useCallback, useEffect, useRef, useState } from 'react';
import type { DetectedDraft } from '../types';
import { classifyTextPayload, compressImageBlobToDraft } from '../utils/classifier';

interface UseClipboardWatcherOptions {
  existingFingerprints: Set<string>;
  autoSave: boolean;
  onAutoSave: (draft: DetectedDraft) => Promise<void> | void;
  onMessage?: (msg: string) => void;
}

export function useClipboardWatcher({
  existingFingerprints,
  autoSave,
  onAutoSave,
  onMessage,
}: UseClipboardWatcherOptions) {
  const [detectedDraft, setDetectedDraft] = useState<DetectedDraft | null>(null);
  const [permissionBlocked, setPermissionBlocked] = useState(false);
  const [isReading, setIsReading] = useState(false);
  const dismissedRef = useRef<Set<string>>(new Set());
  const busyRef = useRef(false);
  const existingRef = useRef(existingFingerprints);
  const autoSaveRef = useRef(autoSave);
  const onAutoSaveRef = useRef(onAutoSave);

  useEffect(() => {
    existingRef.current = existingFingerprints;
  }, [existingFingerprints]);

  useEffect(() => {
    autoSaveRef.current = autoSave;
  }, [autoSave]);

  useEffect(() => {
    onAutoSaveRef.current = onAutoSave;
  }, [onAutoSave]);

  const pendingRef = useRef<Set<string>>(new Set());

  const handleDraft = useCallback(
    async (draft: DetectedDraft, userInitiated: boolean) => {
      if (existingRef.current.has(draft.fingerprint) || pendingRef.current.has(draft.fingerprint)) {
        if (userInitiated) {
          onMessage?.('Already saved in your clipboard history.');
        }
        return false;
      }
      if (!userInitiated && dismissedRef.current.has(draft.fingerprint)) {
        return false;
      }
      if (autoSaveRef.current || userInitiated) {
        dismissedRef.current.add(draft.fingerprint);
        pendingRef.current.add(draft.fingerprint);
        setDetectedDraft(null);
        try {
          await onAutoSaveRef.current(draft);
        } finally {
          pendingRef.current.delete(draft.fingerprint);
        }
        return true;
      }
      setDetectedDraft(draft);
      return true;
    },
    [onMessage],
  );

  const readClipboard = useCallback(
    async (userInitiated: boolean) => {
      if (busyRef.current) return;
      if (typeof navigator === 'undefined' || !navigator.clipboard) {
        if (userInitiated) {
          onMessage?.('Clipboard access unavailable — press Paste (⌘V) or upload a photo.');
        }
        return;
      }

      busyRef.current = true;
      if (userInitiated) setIsReading(true);

      try {
        // 1. Try rich Clipboard API first to detect copied images/photos.
        if (typeof navigator.clipboard.read === 'function') {
          try {
            const items = await navigator.clipboard.read();
            for (const item of items) {
              const imageType = item.types.find((t) => t.startsWith('image/'));
              if (imageType) {
                const blob = await item.getType(imageType);
                const draft = await compressImageBlobToDraft(blob);
                setPermissionBlocked(false);
                await handleDraft(draft, userInitiated);
                return;
              }
            }
            for (const item of items) {
              if (item.types.includes('text/plain')) {
                const blob = await item.getType('text/plain');
                const text = await blob.text();
                const draft = classifyTextPayload(text);
                setPermissionBlocked(false);
                if (draft) {
                  await handleDraft(draft, userInitiated);
                } else if (userInitiated) {
                  onMessage?.('Your clipboard is empty.');
                }
                return;
              }
            }
          } catch {
            // Fall through to readText() when rich read() is unavailable or blocked.
          }
        }

        // 2. Fallback to readText()
        if (typeof navigator.clipboard.readText === 'function') {
          const text = await navigator.clipboard.readText();
          const draft = classifyTextPayload(text);
          setPermissionBlocked(false);
          if (draft) {
            await handleDraft(draft, userInitiated);
          } else if (userInitiated) {
            onMessage?.('No text or photo found on your clipboard.');
          }
        }
      } catch {
        setPermissionBlocked(true);
        if (userInitiated) {
          onMessage?.('Allow clipboard access when prompted, or press ⌘V / Ctrl+V anywhere.');
        }
      } finally {
        busyRef.current = false;
        if (userInitiated) setIsReading(false);
      }
    },
    [handleDraft, onMessage],
  );

  // Automatic clipboard detection on open and whenever returning to the app
  useEffect(() => {
    const initialTimer = window.setTimeout(() => {
      void readClipboard(false);
    }, 350);

    const onFocus = () => {
      void readClipboard(false);
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void readClipboard(false);
      }
    };

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearTimeout(initialTimer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [readClipboard]);

  // Global paste event (works across desktop & iOS even when async Clipboard.read is blocked)
  useEffect(() => {
    const onPaste = async (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (isEditing) return;

      const data = e.clipboardData;
      if (!data) return;

      // Check image files first
      const items = Array.from(data.items || []);
      const imgItem = items.find((item) => item.type.startsWith('image/'));
      if (imgItem) {
        const file = imgItem.getAsFile();
        if (file) {
          e.preventDefault();
          try {
            const draft = await compressImageBlobToDraft(file, file.name || undefined);
            await handleDraft(draft, true);
          } catch {
            onMessage?.('Could not read pasted image.');
          }
          return;
        }
      }

      const text = data.getData('text/plain');
      if (text) {
        const draft = classifyTextPayload(text);
        if (draft) {
          e.preventDefault();
          await handleDraft(draft, true);
        }
      }
    };

    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleDraft, onMessage]);

  const dismissDetected = useCallback(() => {
    if (detectedDraft) {
      dismissedRef.current.add(detectedDraft.fingerprint);
    }
    setDetectedDraft(null);
  }, [detectedDraft]);

  const acceptDetected = useCallback(async () => {
    if (!detectedDraft) return;
    const draft = detectedDraft;
    dismissedRef.current.add(draft.fingerprint);
    setDetectedDraft(null);
    await onAutoSaveRef.current(draft);
  }, [detectedDraft]);

  return {
    detectedDraft,
    permissionBlocked,
    isReading,
    readClipboard,
    dismissDetected,
    acceptDetected,
  };
}
