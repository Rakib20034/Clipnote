import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref as storageRef, uploadBytes } from 'firebase/storage';
import { auth, db, handleFirestoreError, OperationType, storage } from '../firebase';
import type { ClipCategory, ClipItem, DetectedDraft } from '../types';
import { DEFAULT_CATEGORIES } from '../types';
import {
  classifyTextPayload,
  generateId,
  MAX_CONTENT_LENGTH,
  MAX_IMAGE_DATA_LENGTH,
  MAX_OCR_TEXT_LENGTH,
  MAX_PREVIEW_LENGTH,
  MAX_TITLE_LENGTH,
  sanitizeId,
  sanitizeTag,
  sanitizeTags,
} from '../utils/classifier';

const LOCAL_CLIPS_KEY = 'clipnote_local_clips_v1';
const LOCAL_CATS_KEY = 'clipnote_local_categories_v1';
const LOCAL_AUTOSAVE_KEY = 'clipnote_autosave_v1';

function readLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocalJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage quota exceeded — non-fatal in memory.
  }
}

function tsToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return Date.now();
}

function buildDefaultCategories(ownerId: string): ClipCategory[] {
  const now = Date.now();
  return DEFAULT_CATEGORIES.map((c) => ({
    ...c,
    ownerId,
    createdAtMs: now,
    updatedAtMs: now,
  }));
}

function buildFirestoreClipPayload(
  id: string,
  ownerId: string,
  draft: DetectedDraft,
  pinned = false,
  storageUrl?: string,
  opened?: boolean,
) {
  const cleanId = sanitizeId(id, 128);
  const cleanContent = draft.content.slice(0, MAX_CONTENT_LENGTH);
  const cleanTitle = (draft.title.trim() || 'Copied item').slice(0, MAX_TITLE_LENGTH);
  const cleanPreview = (draft.preview || cleanContent).slice(0, MAX_PREVIEW_LENGTH);
  const payload: Record<string, unknown> = {
    id: cleanId,
    ownerId,
    type: draft.type,
    title: cleanTitle,
    content: cleanContent,
    preview: cleanPreview,
    categoryId: sanitizeId(draft.categoryId || 'inbox', 64),
    tags: sanitizeTags(draft.tags),
    pinned,
    sourceDevice: (draft.sourceDevice || 'Web').slice(0, 64),
    fingerprint: (draft.fingerprint || generateId('fp')).slice(0, 64),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (draft.url) payload.url = draft.url.slice(0, 2048);
  if (draft.domain) payload.domain = draft.domain.slice(0, 120);
  if (draft.language) payload.language = draft.language.slice(0, 32);
  if (typeof draft.sensitive === 'boolean') payload.sensitive = draft.sensitive;
  if (typeof opened === 'boolean') payload.opened = opened;
  if (typeof draft.expiresAtMs === 'number' && draft.expiresAtMs > 0) {
    payload.expiresAtMs = draft.expiresAtMs;
  }
  if (draft.ocrText) payload.ocrText = draft.ocrText.slice(0, MAX_OCR_TEXT_LENGTH);
  if (storageUrl) payload.storageUrl = storageUrl.slice(0, 2048);
  if (
    draft.type === 'photo' &&
    draft.imageData &&
    draft.imageData.length >= 22 &&
    draft.imageData.length <= MAX_IMAGE_DATA_LENGTH &&
    /^data:image\/(jpeg|jpg|png|webp|gif);base64,/.test(draft.imageData)
  ) {
    payload.imageData = draft.imageData;
    if (draft.imageMeta) payload.imageMeta = draft.imageMeta.slice(0, 80);
  }
  return payload;
}

async function tryUploadFullResPhoto(
  uid: string,
  clipId: string,
  blob?: Blob,
): Promise<string | undefined> {
  if (!blob) return undefined;
  try {
    const fileRef = storageRef(storage, `users/${uid}/photos/${clipId}.jpg`);
    await uploadBytes(fileRef, blob, { contentType: 'image/jpeg' });
    return await getDownloadURL(fileRef);
  } catch {
    // Gracefully fall back to the compressed Firestore thumbnail if Storage rules are not yet enabled.
    return undefined;
  }
}

export function useClipStore() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [localClips, setLocalClips] = useState<ClipItem[]>(() =>
    readLocalJson<ClipItem[]>(LOCAL_CLIPS_KEY, []),
  );
  const [localCustomCategories, setLocalCustomCategories] = useState<ClipCategory[]>(() =>
    readLocalJson<ClipCategory[]>(LOCAL_CATS_KEY, []),
  );
  const [cloudClips, setCloudClips] = useState<ClipItem[]>([]);
  const [cloudCustomCategories, setCloudCustomCategories] = useState<ClipCategory[]>([]);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [syncingLocal, setSyncingLocal] = useState(false);
  const [autoSaveClipboard, setAutoSaveClipboardState] = useState<boolean>(() =>
    readLocalJson<boolean>(LOCAL_AUTOSAVE_KEY, false),
  );
  const [nowTick, setNowTick] = useState(() => Date.now());

  // Periodically refresh current clock so auto-expired clips vanish automatically
  useEffect(() => {
    const interval = window.setInterval(() => setNowTick(Date.now()), 30_000);
    return () => window.clearInterval(interval);
  }, []);

  // Track Firebase auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Ensure user profile doc exists on sign-in and load autoSave preference
  useEffect(() => {
    if (!authReady || !user) return;
    const uid = user.uid;
    const profileRef = doc(db, 'users', uid);

    let cancelled = false;
    (async () => {
      try {
        const snap = await getDoc(profileRef);
        if (cancelled) return;
        if (!snap.exists()) {
          await setDoc(profileRef, {
            uid,
            displayName: (user.displayName || 'Clipnote User').slice(0, 80),
            ...(user.email ? { email: user.email.slice(0, 254) } : {}),
            ...(user.photoURL ? { photoURL: user.photoURL.slice(0, 500) } : {}),
            autoSaveClipboard: readLocalJson<boolean>(LOCAL_AUTOSAVE_KEY, false),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const data = snap.data();
          if (typeof data.autoSaveClipboard === 'boolean') {
            setAutoSaveClipboardState(data.autoSaveClipboard);
            writeLocalJson(LOCAL_AUTOSAVE_KEY, data.autoSaveClipboard);
          }
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Firestore profile init error:', err instanceof Error ? err.message : String(err));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  // Real-time Firestore listeners for clips & custom categories
  useEffect(() => {
    if (!authReady || !user) {
      setCloudClips([]);
      setCloudCustomCategories([]);
      setCloudLoading(false);
      return;
    }

    const uid = user.uid;
    setCloudLoading(true);

    const clipsPath = `users/${uid}/clips`;
    const clipsQuery = query(
      collection(db, clipsPath),
      where('ownerId', '==', uid),
      limit(150),
    );

    const unsubClips = onSnapshot(
      clipsQuery,
      (snapshot) => {
        const items: ClipItem[] = snapshot.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: String(d.id || docSnap.id),
            ownerId: String(d.ownerId || uid),
            type: (d.type || 'text') as ClipItem['type'],
            title: String(d.title || 'Untitled'),
            content: String(d.content || ''),
            preview: String(d.preview || ''),
            url: typeof d.url === 'string' ? d.url : undefined,
            domain: typeof d.domain === 'string' ? d.domain : undefined,
            imageData: typeof d.imageData === 'string' ? d.imageData : undefined,
            storageUrl: typeof d.storageUrl === 'string' ? d.storageUrl : undefined,
            imageMeta: typeof d.imageMeta === 'string' ? d.imageMeta : undefined,
            ocrText: typeof d.ocrText === 'string' ? d.ocrText : undefined,
            categoryId: String(d.categoryId || 'inbox'),
            tags: Array.isArray(d.tags) ? d.tags.map(String) : [],
            pinned: Boolean(d.pinned),
            sensitive: Boolean(d.sensitive),
            opened: typeof d.opened === 'boolean' ? d.opened : undefined,
            expiresAtMs: typeof d.expiresAtMs === 'number' ? d.expiresAtMs : undefined,
            sourceDevice: String(d.sourceDevice || 'Web'),
            fingerprint: String(d.fingerprint || ''),
            language: typeof d.language === 'string' ? d.language : undefined,
            createdAtMs: tsToMs(d.createdAt),
            updatedAtMs: tsToMs(d.updatedAt),
          };
        });
        setCloudClips(items);
        setCloudLoading(false);
      },
      (error) => {
        setCloudLoading(false);
        handleFirestoreError(error, OperationType.LIST, clipsPath);
      },
    );

    const catsPath = `users/${uid}/categories`;
    const catsQuery = query(
      collection(db, catsPath),
      where('ownerId', '==', uid),
      limit(50),
    );

    const unsubCats = onSnapshot(
      catsQuery,
      (snapshot) => {
        const cats: ClipCategory[] = snapshot.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: String(d.id || docSnap.id),
            ownerId: String(d.ownerId || uid),
            name: String(d.name || 'Category'),
            color: typeof d.color === 'string' ? d.color : '#0A66FF',
            order: typeof d.order === 'number' ? d.order : 10,
            createdAtMs: tsToMs(d.createdAt),
            updatedAtMs: tsToMs(d.updatedAt),
            isDefault: false,
          };
        });
        setCloudCustomCategories(cats);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, catsPath);
      },
    );

    return () => {
      unsubClips();
      unsubCats();
    };
  }, [authReady, user]);

  // Prune expired local clips cleanly
  useEffect(() => {
    setLocalClips((prev) => {
      const next = prev.filter((c) => !c.expiresAtMs || c.expiresAtMs > nowTick);
      return next.length === prev.length ? prev : next;
    });
  }, [nowTick]);

  // Persist local state
  useEffect(() => {
    writeLocalJson(LOCAL_CLIPS_KEY, localClips);
  }, [localClips]);

  useEffect(() => {
    writeLocalJson(LOCAL_CATS_KEY, localCustomCategories);
  }, [localCustomCategories]);

  const activeClips = useMemo(() => {
    const list = user ? cloudClips : localClips;
    return list
      .filter((c) => !c.expiresAtMs || c.expiresAtMs > nowTick)
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAtMs - a.updatedAtMs;
      });
  }, [user, cloudClips, localClips, nowTick]);

  const categories = useMemo(() => {
    const defaults = buildDefaultCategories(user?.uid || 'local');
    const custom = user ? cloudCustomCategories : localCustomCategories;
    return [...defaults, ...custom.sort((a, b) => a.order - b.order)];
  }, [user, cloudCustomCategories, localCustomCategories]);

  const existingFingerprints = useMemo(
    () => new Set(activeClips.map((c) => c.fingerprint)),
    [activeClips],
  );

  // Detect duplicate clips (same fingerprint, keeping pinned/newest)
  const duplicateIds = useMemo(() => {
    const seen = new Set<string>();
    const dupes: string[] = [];
    for (const clip of activeClips) {
      if (!clip.fingerprint) continue;
      if (seen.has(clip.fingerprint)) {
        dupes.push(clip.id);
      } else {
        seen.add(clip.fingerprint);
      }
    }
    return dupes;
  }, [activeClips]);

  const setAutoSaveClipboard = useCallback(
    async (enabled: boolean) => {
      setAutoSaveClipboardState(enabled);
      writeLocalJson(LOCAL_AUTOSAVE_KEY, enabled);
      if (user) {
        const uid = user.uid;
        try {
          await updateDoc(doc(db, 'users', uid), {
            autoSaveClipboard: enabled,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
        }
      }
    },
    [user],
  );

  const commitChunkedUpdates = useCallback(
    async (
      docsToUpdate: { ref: ReturnType<typeof doc>; data: Record<string, unknown> }[],
      extraDeleteRef?: ReturnType<typeof doc>,
    ) => {
      const CHUNK_SIZE = 400;
      const total = docsToUpdate.length;
      if (total === 0 && extraDeleteRef) {
        const batch = writeBatch(db);
        batch.delete(extraDeleteRef);
        await batch.commit();
        return;
      }
      for (let i = 0; i < total; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        if (i === 0 && extraDeleteRef) {
          batch.delete(extraDeleteRef);
        }
        const slice = docsToUpdate.slice(i, i + CHUNK_SIZE);
        for (const item of slice) {
          batch.update(item.ref, item.data);
        }
        await batch.commit();
      }
    },
    [],
  );

  const addClip = useCallback(
    async (draft: DetectedDraft) => {
      const id = generateId('clip');
      if (user) {
        const uid = user.uid;
        const path = `users/${uid}/clips/${id}`;
        const storageUrl =
          draft.type === 'photo'
            ? await tryUploadFullResPhoto(uid, id, draft.fullResBlob)
            : undefined;
        try {
          await setDoc(
            doc(db, path),
            buildFirestoreClipPayload(id, uid, draft, false, storageUrl, draft.type === 'link' ? false : undefined),
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      } else {
        const now = Date.now();
        const item: ClipItem = {
          id,
          ownerId: 'local',
          type: draft.type,
          title: draft.title.slice(0, MAX_TITLE_LENGTH),
          content: draft.content.slice(0, MAX_CONTENT_LENGTH),
          preview: draft.preview.slice(0, MAX_PREVIEW_LENGTH),
          url: draft.url,
          domain: draft.domain,
          imageData: draft.imageData,
          imageMeta: draft.imageMeta,
          ocrText: draft.ocrText,
          categoryId: draft.categoryId || 'inbox',
          tags: sanitizeTags(draft.tags),
          pinned: false,
          sensitive: Boolean(draft.sensitive),
          opened: draft.type === 'link' ? false : undefined,
          expiresAtMs: draft.expiresAtMs,
          sourceDevice: draft.sourceDevice,
          fingerprint: draft.fingerprint,
          language: draft.language,
          createdAtMs: now,
          updatedAtMs: now,
        };
        setLocalClips((prev) => [item, ...prev.slice(0, 199)]);
      }
    },
    [user],
  );

  const togglePin = useCallback(
    async (clip: ClipItem) => {
      const nextPinned = !clip.pinned;
      if (user) {
        const path = `users/${user.uid}/clips/${clip.id}`;
        try {
          await updateDoc(doc(db, path), {
            pinned: nextPinned,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      } else {
        setLocalClips((prev) =>
          prev.map((c) =>
            c.id === clip.id ? { ...c, pinned: nextPinned, updatedAtMs: Date.now() } : c,
          ),
        );
      }
    },
    [user],
  );

  const markLinkOpened = useCallback(
    async (clipId: string) => {
      const target = activeClips.find((c) => c.id === clipId);
      if (!target || target.type !== 'link' || target.opened) return;
      if (user) {
        const path = `users/${user.uid}/clips/${clipId}`;
        try {
          await updateDoc(doc(db, path), {
            opened: true,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Non-blocking UI hint update
        }
      } else {
        setLocalClips((prev) =>
          prev.map((c) => (c.id === clipId ? { ...c, opened: true } : c)),
        );
      }
    },
    [user, activeClips],
  );

  const updateClip = useCallback(
    async (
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
    ) => {
      const target = activeClips.find((c) => c.id === clipId);
      if (!target) return;

      const cleanTitle = updates.title.trim().slice(0, MAX_TITLE_LENGTH) || target.title;
      const cleanContent = updates.content.slice(0, MAX_CONTENT_LENGTH);
      const cleanOcr = updates.ocrText?.slice(0, MAX_OCR_TEXT_LENGTH);
      const cleanPreview =
        target.type === 'photo' && cleanOcr
          ? cleanOcr.slice(0, MAX_PREVIEW_LENGTH)
          : cleanContent.replace(/\s+/g, ' ').trim().slice(0, MAX_PREVIEW_LENGTH);
      const cleanCategoryId = sanitizeId(updates.categoryId || 'inbox', 64);
      const cleanTags = sanitizeTags(updates.tags);
      const reclassified = target.type === 'link' ? classifyTextPayload(cleanContent) : null;

      if (user) {
        const path = `users/${user.uid}/clips/${clipId}`;
        const payload: Record<string, unknown> = {
          title: cleanTitle,
          content: cleanContent,
          preview: cleanPreview,
          categoryId: cleanCategoryId,
          tags: cleanTags,
          pinned: updates.pinned,
          updatedAt: serverTimestamp(),
        };
        if (reclassified?.url) payload.url = reclassified.url;
        if (reclassified?.domain) payload.domain = reclassified.domain;
        if (typeof updates.sensitive === 'boolean') payload.sensitive = updates.sensitive;
        if (typeof updates.ocrText === 'string') payload.ocrText = cleanOcr || '';
        if (updates.expiresAtMs === null) {
          payload.expiresAtMs = 0;
        } else if (typeof updates.expiresAtMs === 'number' && updates.expiresAtMs > 0) {
          payload.expiresAtMs = updates.expiresAtMs;
        }
        try {
          await updateDoc(doc(db, path), payload);
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      } else {
        setLocalClips((prev) =>
          prev.map((c) =>
            c.id === clipId
              ? {
                  ...c,
                  title: cleanTitle,
                  content: cleanContent,
                  preview: cleanPreview,
                  url: reclassified?.url || c.url,
                  domain: reclassified?.domain || c.domain,
                  ocrText: typeof updates.ocrText === 'string' ? cleanOcr : c.ocrText,
                  categoryId: cleanCategoryId,
                  tags: cleanTags,
                  pinned: updates.pinned,
                  sensitive:
                    typeof updates.sensitive === 'boolean' ? updates.sensitive : c.sensitive,
                  expiresAtMs:
                    updates.expiresAtMs === null
                      ? undefined
                      : typeof updates.expiresAtMs === 'number'
                        ? updates.expiresAtMs
                        : c.expiresAtMs,
                  updatedAtMs: Date.now(),
                }
              : c,
          ),
        );
      }
    },
    [user, activeClips],
  );

  const deleteClip = useCallback(
    async (clipId: string) => {
      const target = activeClips.find((c) => c.id === clipId);
      if (user) {
        const uid = user.uid;
        const path = `users/${uid}/clips/${clipId}`;
        try {
          await deleteDoc(doc(db, path));
          if (target?.storageUrl) {
            deleteObject(storageRef(storage, `users/${uid}/photos/${clipId}.jpg`)).catch(() => {});
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      } else {
        setLocalClips((prev) => prev.filter((c) => c.id !== clipId));
      }
    },
    [user, activeClips],
  );

  const bulkDelete = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      if (user) {
        const uid = user.uid;
        try {
          const CHUNK_SIZE = 400;
          for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
            const batch = writeBatch(db);
            for (const id of ids.slice(i, i + CHUNK_SIZE)) {
              batch.delete(doc(db, `users/${uid}/clips/${id}`));
            }
            await batch.commit();
          }
          for (const clip of activeClips) {
            if (idSet.has(clip.id) && clip.storageUrl) {
              deleteObject(storageRef(storage, `users/${uid}/photos/${clip.id}.jpg`)).catch(() => {});
            }
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `users/${uid}/clips`);
        }
      } else {
        setLocalClips((prev) => prev.filter((c) => !idSet.has(c.id)));
      }
    },
    [user, activeClips],
  );

  const bulkMoveCategory = useCallback(
    async (ids: string[], categoryId: string) => {
      if (ids.length === 0) return;
      const cleanCat = sanitizeId(categoryId || 'inbox', 64);
      const idSet = new Set(ids);
      if (user) {
        const uid = user.uid;
        try {
          await commitChunkedUpdates(
            ids.map((id) => ({
              ref: doc(db, `users/${uid}/clips/${id}`),
              data: { categoryId: cleanCat, updatedAt: serverTimestamp() },
            })),
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/clips`);
        }
      } else {
        setLocalClips((prev) =>
          prev.map((c) =>
            idSet.has(c.id) ? { ...c, categoryId: cleanCat, updatedAtMs: Date.now() } : c,
          ),
        );
      }
    },
    [user, commitChunkedUpdates],
  );

  const bulkSetPin = useCallback(
    async (ids: string[], pinned: boolean) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      if (user) {
        const uid = user.uid;
        try {
          await commitChunkedUpdates(
            ids.map((id) => ({
              ref: doc(db, `users/${uid}/clips/${id}`),
              data: { pinned, updatedAt: serverTimestamp() },
            })),
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/clips`);
        }
      } else {
        setLocalClips((prev) =>
          prev.map((c) => (idSet.has(c.id) ? { ...c, pinned, updatedAtMs: Date.now() } : c)),
        );
      }
    },
    [user, commitChunkedUpdates],
  );

  const bulkAddTag = useCallback(
    async (ids: string[], rawTag: string) => {
      const tag = sanitizeTag(rawTag);
      if (!tag || ids.length === 0) return;
      const idSet = new Set(ids);
      const targets = activeClips.filter((c) => idSet.has(c.id));
      if (user) {
        const uid = user.uid;
        try {
          await commitChunkedUpdates(
            targets.map((c) => ({
              ref: doc(db, `users/${uid}/clips/${c.id}`),
              data: {
                tags: sanitizeTags([...c.tags, tag]),
                updatedAt: serverTimestamp(),
              },
            })),
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/clips`);
        }
      } else {
        setLocalClips((prev) =>
          prev.map((c) =>
            idSet.has(c.id)
              ? { ...c, tags: sanitizeTags([...c.tags, tag]), updatedAtMs: Date.now() }
              : c,
          ),
        );
      }
    },
    [user, activeClips, commitChunkedUpdates],
  );

  const removeDuplicates = useCallback(async () => {
    if (duplicateIds.length === 0) return 0;
    await bulkDelete(duplicateIds);
    return duplicateIds.length;
  }, [duplicateIds, bulkDelete]);

  const createCategory = useCallback(
    async (name: string, color: string) => {
      const cleanName = name.trim().slice(0, 40);
      if (!cleanName) return;
      const duplicate = categories.some(
        (c) => c.name.trim().toLowerCase() === cleanName.toLowerCase(),
      );
      if (duplicate) {
        throw new Error(`Category "${cleanName}" already exists.`);
      }
      const safeColor = /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#0A66FF';
      const id = sanitizeId(
        `cat_${cleanName.toLowerCase().replace(/\s+/g, '_')}_${Date.now().toString(36).slice(-4)}`,
        64,
      );
      const order = Math.min(999, categories.length);

      if (user) {
        const uid = user.uid;
        const path = `users/${uid}/categories/${id}`;
        try {
          await setDoc(doc(db, path), {
            id,
            ownerId: uid,
            name: cleanName,
            color: safeColor,
            order,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      } else {
        const now = Date.now();
        setLocalCustomCategories((prev) => [
          ...prev,
          {
            id,
            ownerId: 'local',
            name: cleanName,
            color: safeColor,
            order,
            createdAtMs: now,
            updatedAtMs: now,
            isDefault: false,
          },
        ]);
      }
    },
    [user, categories],
  );

  const renameCategory = useCallback(
    async (categoryId: string, newName: string) => {
      if (DEFAULT_CATEGORIES.some((d) => d.id === categoryId)) return;
      const cleanName = newName.trim().slice(0, 40);
      if (!cleanName) return;
      const duplicate = categories.some(
        (c) => c.id !== categoryId && c.name.trim().toLowerCase() === cleanName.toLowerCase(),
      );
      if (duplicate) {
        throw new Error(`Category "${cleanName}" already exists.`);
      }
      if (user) {
        const path = `users/${user.uid}/categories/${categoryId}`;
        try {
          await updateDoc(doc(db, path), {
            name: cleanName,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      } else {
        setLocalCustomCategories((prev) =>
          prev.map((c) =>
            c.id === categoryId ? { ...c, name: cleanName, updatedAtMs: Date.now() } : c,
          ),
        );
      }
    },
    [user, categories],
  );

  const deleteCategory = useCallback(
    async (categoryId: string) => {
      if (DEFAULT_CATEGORIES.some((d) => d.id === categoryId)) return;
      const affected = activeClips.filter((c) => c.categoryId === categoryId);
      if (user) {
        const uid = user.uid;
        const catPath = `users/${uid}/categories/${categoryId}`;
        try {
          await commitChunkedUpdates(
            affected.map((clip) => ({
              ref: doc(db, `users/${uid}/clips/${clip.id}`),
              data: {
                categoryId: 'inbox',
                updatedAt: serverTimestamp(),
              },
            })),
            doc(db, catPath),
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, catPath);
        }
      } else {
        setLocalCustomCategories((prev) => prev.filter((c) => c.id !== categoryId));
        setLocalClips((prev) =>
          prev.map((c) => (c.categoryId === categoryId ? { ...c, categoryId: 'inbox' } : c)),
        );
      }
    },
    [user, activeClips, commitChunkedUpdates],
  );

  const removeTagEverywhere = useCallback(
    async (tag: string) => {
      const affected = activeClips.filter((c) => c.tags.includes(tag));
      if (affected.length === 0) return;

      if (user) {
        const uid = user.uid;
        try {
          await commitChunkedUpdates(
            affected.map((clip) => ({
              ref: doc(db, `users/${uid}/clips/${clip.id}`),
              data: {
                tags: clip.tags.filter((t) => t !== tag),
                updatedAt: serverTimestamp(),
              },
            })),
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/clips`);
        }
      } else {
        setLocalClips((prev) =>
          prev.map((c) =>
            c.tags.includes(tag) ? { ...c, tags: c.tags.filter((t) => t !== tag) } : c,
          ),
        );
      }
    },
    [user, activeClips, commitChunkedUpdates],
  );

  const renameTagEverywhere = useCallback(
    async (oldTag: string, newTagRaw: string) => {
      const newTag = sanitizeTag(newTagRaw);
      if (!newTag || newTag === oldTag) return;
      const affected = activeClips.filter((c) => c.tags.includes(oldTag));
      if (affected.length === 0) return;

      if (user) {
        const uid = user.uid;
        try {
          await commitChunkedUpdates(
            affected.map((clip) => ({
              ref: doc(db, `users/${uid}/clips/${clip.id}`),
              data: {
                tags: sanitizeTags(clip.tags.map((t) => (t === oldTag ? newTag : t))),
                updatedAt: serverTimestamp(),
              },
            })),
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/clips`);
        }
      } else {
        setLocalClips((prev) =>
          prev.map((c) =>
            c.tags.includes(oldTag)
              ? { ...c, tags: sanitizeTags(c.tags.map((t) => (t === oldTag ? newTag : t))) }
              : c,
          ),
        );
      }
    },
    [user, activeClips, commitChunkedUpdates],
  );

  const syncLocalToCloud = useCallback(async () => {
    if (!user || (localClips.length === 0 && localCustomCategories.length === 0)) return 0;
    const uid = user.uid;
    setSyncingLocal(true);
    let uploadedClips = 0;
    try {
      const existingCatIds = new Set(cloudCustomCategories.map((c) => c.id));
      const catsToUpload = localCustomCategories.filter((c) => !existingCatIds.has(c.id));
      if (catsToUpload.length > 0) {
        const catBatch = writeBatch(db);
        for (const cat of catsToUpload.slice(0, 40)) {
          const catId = sanitizeId(cat.id, 64);
          catBatch.set(doc(db, `users/${uid}/categories/${catId}`), {
            id: catId,
            ownerId: uid,
            name: cat.name.trim().slice(0, 40) || 'Category',
            color: /^#[0-9a-fA-F]{6}$/.test(cat.color) ? cat.color : '#0A66FF',
            order: Math.max(0, Math.min(999, cat.order)),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await catBatch.commit();
      }
      setLocalCustomCategories([]);

      const existingFps = new Set(cloudClips.map((c) => c.fingerprint));
      const uniqueClips = localClips.filter((c) => {
        if (existingFps.has(c.fingerprint)) return false;
        existingFps.add(c.fingerprint);
        return true;
      });

      const CHUNK_SIZE = 200;
      for (let i = 0; i < uniqueClips.length; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        const slice = uniqueClips.slice(i, i + CHUNK_SIZE);
        for (const local of slice) {
          const id = sanitizeId(local.id, 128);
          const draft: DetectedDraft = {
            type: local.type,
            title: local.title,
            content: local.content,
            preview: local.preview,
            url: local.url,
            domain: local.domain,
            imageData: local.imageData,
            imageMeta: local.imageMeta,
            ocrText: local.ocrText,
            categoryId: local.categoryId,
            tags: local.tags,
            sensitive: local.sensitive,
            expiresAtMs: local.expiresAtMs,
            language: local.language,
            fingerprint: local.fingerprint,
            sourceDevice: local.sourceDevice,
          };
          batch.set(
            doc(db, `users/${uid}/clips/${id}`),
            buildFirestoreClipPayload(id, uid, draft, local.pinned, local.storageUrl, local.opened),
          );
          uploadedClips += 1;
        }
        await batch.commit();
      }

      setLocalClips([]);
      return uploadedClips;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}/clips`);
    } finally {
      setSyncingLocal(false);
    }
  }, [user, localClips, cloudClips, localCustomCategories, cloudCustomCategories]);

  const importBackup = useCallback(
    async (
      importedClips: ClipItem[],
      importedCats: { id: string; name: string; color: string; order: number }[],
    ) => {
      const existingCatIds = new Set(categories.map((c) => c.id));
      const newCats = importedCats.filter((c) => !existingCatIds.has(c.id));

      if (user) {
        const uid = user.uid;
        if (newCats.length > 0) {
          const catBatch = writeBatch(db);
          for (const cat of newCats.slice(0, 40)) {
            const catId = sanitizeId(cat.id, 64);
            catBatch.set(doc(db, `users/${uid}/categories/${catId}`), {
              id: catId,
              ownerId: uid,
              name: cat.name.trim().slice(0, 40) || 'Category',
              color: /^#[0-9a-fA-F]{6}$/.test(cat.color) ? cat.color : '#0A66FF',
              order: Math.max(0, Math.min(999, Number(cat.order) || 10)),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          await catBatch.commit();
        }

        const seen = new Set(existingFingerprints);
        const toAdd = importedClips.filter((c) => {
          const fp = c.fingerprint || generateId('fp');
          if (seen.has(fp)) return false;
          seen.add(fp);
          return true;
        });

        let count = 0;
        const CHUNK_SIZE = 200;
        for (let i = 0; i < toAdd.length; i += CHUNK_SIZE) {
          const batch = writeBatch(db);
          for (const c of toAdd.slice(i, i + CHUNK_SIZE)) {
            const id = generateId('clip');
            const draft: DetectedDraft = {
              type: c.type || 'text',
              title: c.title,
              content: c.content,
              preview: c.preview || c.content.slice(0, MAX_PREVIEW_LENGTH),
              url: c.url,
              domain: c.domain,
              imageData: c.imageData,
              imageMeta: c.imageMeta,
              ocrText: c.ocrText,
              categoryId: c.categoryId || 'inbox',
              tags: Array.isArray(c.tags) ? c.tags : [],
              sensitive: Boolean(c.sensitive),
              expiresAtMs: c.expiresAtMs,
              language: c.language,
              fingerprint: c.fingerprint || id,
              sourceDevice: c.sourceDevice || 'Import',
            };
            batch.set(
              doc(db, `users/${uid}/clips/${id}`),
              buildFirestoreClipPayload(id, uid, draft, Boolean(c.pinned), undefined, c.opened),
            );
            count += 1;
          }
          await batch.commit();
        }
        return count;
      }

      // Local import
      if (newCats.length > 0) {
        const now = Date.now();
        setLocalCustomCategories((prev) => [
          ...prev,
          ...newCats.map((c) => ({
            id: sanitizeId(c.id, 64),
            ownerId: 'local',
            name: c.name.trim().slice(0, 40) || 'Category',
            color: /^#[0-9a-fA-F]{6}$/.test(c.color) ? c.color : '#0A66FF',
            order: Math.max(0, Math.min(999, Number(c.order) || 10)),
            createdAtMs: now,
            updatedAtMs: now,
            isDefault: false,
          })),
        ]);
      }

      const seen = new Set(existingFingerprints);
      const additions: ClipItem[] = [];
      for (const c of importedClips) {
        const fp = c.fingerprint || generateId('fp');
        if (seen.has(fp)) continue;
        seen.add(fp);
        additions.push({
          ...c,
          id: generateId('clip'),
          ownerId: 'local',
          fingerprint: fp,
          createdAtMs: c.createdAtMs || Date.now(),
          updatedAtMs: c.updatedAtMs || Date.now(),
        });
      }
      if (additions.length > 0) {
        setLocalClips((prev) => [...additions, ...prev]);
      }
      return additions.length;
    },
    [user, categories, existingFingerprints],
  );

  return {
    user,
    authReady,
    clips: activeClips,
    categories,
    cloudLoading,
    localClipCount: localClips.length,
    localCategoryCount: localCustomCategories.length,
    duplicateCount: duplicateIds.length,
    syncingLocal,
    autoSaveClipboard,
    existingFingerprints,
    setAutoSaveClipboard,
    addClip,
    togglePin,
    markLinkOpened,
    updateClip,
    deleteClip,
    bulkDelete,
    bulkMoveCategory,
    bulkSetPin,
    bulkAddTag,
    removeDuplicates,
    createCategory,
    renameCategory,
    deleteCategory,
    renameTagEverywhere,
    removeTagEverywhere,
    syncLocalToCloud,
    importBackup,
  };
}
