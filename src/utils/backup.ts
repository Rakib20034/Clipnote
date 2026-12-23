import type { ClipCategory, ClipItem } from '../types';

export interface ClipnoteBackupV1 {
  app: 'Clipnote';
  version: 1;
  exportedAt: string;
  categories: { id: string; name: string; color: string; order: number }[];
  clips: ClipItem[];
}

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportClipsAsJson(clips: ClipItem[], categories: ClipCategory[]) {
  const payload: ClipnoteBackupV1 = {
    app: 'Clipnote',
    version: 1,
    exportedAt: new Date().toISOString(),
    categories: categories
      .filter((c) => !c.isDefault)
      .map((c) => ({ id: c.id, name: c.name, color: c.color, order: c.order })),
    clips,
  };
  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownload(
    `clipnote-backup-${stamp}.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8',
  );
}

function csvCell(value: unknown): string {
  const str = String(value ?? '').replace(/\r?\n/g, ' ');
  return `"${str.replace(/"/g, '""')}"`;
}

export function exportClipsAsCsv(clips: ClipItem[], categories: ClipCategory[]) {
  const catNames = new Map(categories.map((c) => [c.id, c.name]));
  const header = ['Title', 'Type', 'Category', 'Tags', 'Pinned', 'Sensitive', 'Source', 'Created', 'Content', 'URL'];
  const rows = clips.map((clip) => [
    csvCell(clip.title),
    csvCell(clip.type),
    csvCell(catNames.get(clip.categoryId) || clip.categoryId),
    csvCell(clip.tags.join(', ')),
    csvCell(clip.pinned ? 'yes' : 'no'),
    csvCell(clip.sensitive ? 'yes' : 'no'),
    csvCell(clip.sourceDevice),
    csvCell(new Date(clip.createdAtMs).toISOString()),
    csvCell(clip.type === 'photo' ? clip.ocrText || clip.imageMeta || clip.title : clip.content),
    csvCell(clip.url || clip.storageUrl || ''),
  ]);
  const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownload(`clipnote-clips-${stamp}.csv`, csv, 'text/csv;charset=utf-8');
}

export async function parseBackupFile(file: File): Promise<{
  clips: ClipItem[];
  categories: { id: string; name: string; color: string; order: number }[];
}> {
  const text = await file.text();
  const parsed = JSON.parse(text) as Partial<ClipnoteBackupV1>;
  if (!parsed || !Array.isArray(parsed.clips)) {
    throw new Error('Invalid Clipnote backup file.');
  }
  const categories = Array.isArray(parsed.categories)
    ? parsed.categories.filter(
        (c): c is { id: string; name: string; color: string; order: number } =>
          Boolean(c && typeof c.name === 'string' && typeof c.color === 'string'),
      )
    : [];
  const clips = parsed.clips.filter(
    (c): c is ClipItem => Boolean(c && typeof c.title === 'string' && typeof c.content === 'string'),
  );
  return { clips, categories };
}

export async function hashPasscode(pin: string): Promise<string> {
  const data = new TextEncoder().encode(`clipnote-pin:${pin}`);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Simple fallback if SubtleCrypto unavailable on non-HTTPS dev context
  let h = 2166136261;
  for (let i = 0; i < data.length; i++) {
    h ^= data[i];
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
