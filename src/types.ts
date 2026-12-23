export type ClipType = 'text' | 'link' | 'photo' | 'code' | 'color' | 'contact';

export type AppTab = 'clips' | 'categories' | 'tags' | 'sync';

export type ExpiryOption = 'never' | '1h' | '24h' | '7d';

export interface ClipItem {
  id: string;
  ownerId: string;
  type: ClipType;
  title: string;
  content: string;
  preview: string;
  url?: string;
  domain?: string;
  imageData?: string;
  storageUrl?: string;
  imageMeta?: string;
  ocrText?: string;
  categoryId: string;
  tags: string[];
  pinned: boolean;
  sensitive?: boolean;
  opened?: boolean;
  expiresAtMs?: number;
  sourceDevice: string;
  fingerprint: string;
  language?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ClipCategory {
  id: string;
  ownerId: string;
  name: string;
  color: string;
  order: number;
  createdAtMs: number;
  updatedAtMs: number;
  isDefault?: boolean;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email?: string;
  photoURL?: string;
  autoSaveClipboard: boolean;
}

export interface DetectedDraft {
  type: ClipType;
  title: string;
  content: string;
  preview: string;
  url?: string;
  domain?: string;
  imageData?: string;
  imageMeta?: string;
  ocrText?: string;
  fullResBlob?: Blob;
  categoryId: string;
  tags: string[];
  sensitive?: boolean;
  expiresAtMs?: number;
  language?: string;
  fingerprint: string;
  sourceDevice: string;
}

export const DEFAULT_CATEGORIES: Omit<ClipCategory, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>[] = [
  { id: 'inbox', name: 'Inbox', color: '#0A66FF', order: 0, isDefault: true },
  { id: 'work', name: 'Work', color: '#0F766E', order: 1, isDefault: true },
  { id: 'reading', name: 'Reading', color: '#B45309', order: 2, isDefault: true },
  { id: 'design', name: 'Design', color: '#BE185D', order: 3, isDefault: true },
  { id: 'dev', name: 'Code', color: '#4338CA', order: 4, isDefault: true },
  { id: 'personal', name: 'Personal', color: '#475569', order: 5, isDefault: true },
];

export const CATEGORY_COLOR_SWATCHES = [
  '#0A66FF',
  '#0F766E',
  '#4338CA',
  '#BE185D',
  '#B45309',
  '#DC2626',
  '#15803D',
  '#475569',
];

export const CLIP_TYPE_LABELS: Record<ClipType, string> = {
  text: 'Text',
  link: 'Link',
  photo: 'Photo',
  code: 'Code',
  color: 'Color',
  contact: 'Contact',
};

export const EXPIRY_LABELS: Record<ExpiryOption, string> = {
  never: 'Never',
  '1h': '1 hour',
  '24h': '24 hours',
  '7d': '7 days',
};

export function expiryOptionToMs(option: ExpiryOption): number | undefined {
  const now = Date.now();
  if (option === '1h') return now + 60 * 60 * 1000;
  if (option === '24h') return now + 24 * 60 * 60 * 1000;
  if (option === '7d') return now + 7 * 24 * 60 * 60 * 1000;
  return undefined;
}
