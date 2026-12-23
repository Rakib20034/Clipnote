import type { ClipType, DetectedDraft } from '../types';

export const MAX_CONTENT_LENGTH = 16000;
export const MAX_TITLE_LENGTH = 160;
export const MAX_PREVIEW_LENGTH = 320;
export const MAX_TAGS = 10;
export const MAX_TAG_LENGTH = 32;
export const MAX_IMAGE_DATA_LENGTH = 180000;
export const MAX_OCR_TEXT_LENGTH = 4000;

export function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Web';
  const ua = navigator.userAgent;
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac';
  if (/Android/i.test(ua)) return 'Android';
  if (/Windows/i.test(ua)) return 'Windows';
  return 'Web';
}

export function sanitizeId(raw: string, maxLen = 128): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, maxLen);
  return cleaned || `clip_${Date.now().toString(36)}`;
}

export function generateId(prefix = 'clip'): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 12);
  return sanitizeId(`${prefix}_${Date.now().toString(36)}_${rand}`, 64);
}

export function computeFingerprint(value: string): string {
  let h1 = 0xdeadbeef ^ value.length;
  let h2 = 0x41c6ce57 ^ value.length;
  const sample = value.length > 4000 ? `${value.slice(0, 2000)}:${value.slice(-2000)}` : value;
  for (let i = 0; i < sample.length; i++) {
    const ch = sample.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`.slice(0, 64);
}

export function sanitizeTag(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, MAX_TAG_LENGTH);
}

export function sanitizeTags(tags: string[]): string[] {
  const unique = new Set<string>();
  for (const tag of tags) {
    const cleaned = sanitizeTag(tag);
    if (cleaned) unique.add(cleaned);
    if (unique.size >= MAX_TAGS) break;
  }
  return Array.from(unique);
}

const COMMON_TLDS = new Set([
  'com', 'org', 'net', 'io', 'dev', 'app', 'co', 'ai', 'edu', 'gov', 'me',
  'info', 'xyz', 'so', 'gg', 'tv', 'uk', 'de', 'jp', 'fr', 'ca', 'au',
  'in', 'sg', 'ch', 'nl', 'se', 'to', 'ly', 'tech', 'design', 'cloud',
  'studio', 'page', 'site', 'online', 'blog', 'store', 'shop', 'news',
]);

function safeDecodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function tryParseUrl(text: string): URL | null {
  const trimmed = text.trim();
  if (trimmed.includes('\n') || /\s/.test(trimmed)) return null;
  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    try {
      return new URL(trimmed);
    } catch {
      return null;
    }
  }
  const bareMatch = /^(www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)*)\.([a-z]{2,})(\/\S*)?$/i.exec(trimmed);
  if (bareMatch && !trimmed.includes('@')) {
    const hasWww = Boolean(bareMatch[1]);
    const tld = bareMatch[3].toLowerCase();
    const hasPath = Boolean(bareMatch[4]);
    // Avoid classifying filenames like index.ts, notes.md, app.js, or main.py as links.
    if (hasWww || COMMON_TLDS.has(tld) || hasPath) {
      try {
        return new URL(`https://${trimmed}`);
      } catch {
        return null;
      }
    }
  }
  return null;
}

function detectColor(text: string): string | null {
  const trimmed = text.trim();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*(0|1|0?\.\d+))?\s*\)$/i.exec(trimmed);
  if (rgbMatch) {
    const [r, g, b] = [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
    if (r <= 255 && g <= 255 && b <= 255) return trimmed;
  }
  const hslMatch = /^hsla?\(\s*(\d{1,3})(?:deg)?\s*,\s*(\d{1,3})%\s*,\s*(\d{1,3})%(?:\s*,\s*(0|1|0?\.\d+))?\s*\)$/i.exec(trimmed);
  if (hslMatch) {
    const [h, s, l] = [Number(hslMatch[1]), Number(hslMatch[2]), Number(hslMatch[3])];
    if (h <= 360 && s <= 100 && l <= 100) return trimmed;
  }
  return null;
}

function detectContact(text: string): { kind: 'email' | 'phone'; value: string } | null {
  const trimmed = text.trim();
  if (trimmed.includes('\n')) return null;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) {
    return { kind: 'email', value: trimmed };
  }
  if (/^\+?[\d\s().-]{7,20}$/.test(trimmed) && (trimmed.match(/\d/g)?.length || 0) >= 7) {
    return { kind: 'phone', value: trimmed };
  }
  return null;
}

function detectCodeLanguage(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed.length < 10) return null;

  // JSON
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      JSON.parse(trimmed);
      return 'json';
    } catch {
      // keep checking
    }
  }

  // SQL
  if (/\b(SELECT|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+TABLE)\b/i.test(trimmed) && /\b(FROM|WHERE|VALUES|INTO|TABLE)\b/i.test(trimmed)) {
    return 'sql';
  }

  // HTML / JSX / XML
  if (/^\s*<\/?[a-zA-Z][\w-]*(\s+[^>]*)?>/.test(trimmed) && /<\/[a-zA-Z][\w-]*>|\/?>/.test(trimmed)) {
    return 'html';
  }

  // Shell / CLI
  if (/^(npm|pnpm|yarn|npx|git|curl|docker|brew|cd|ls|mkdir|ssh|python3?|node)\s+/m.test(trimmed) && !/[{};]/.test(trimmed.slice(0, 60))) {
    return 'bash';
  }

  // TypeScript / JavaScript
  if (/\b(const|let|var|function|import|export|interface|type|return|async|await)\b/.test(trimmed) && (/[{}();=>]/.test(trimmed) || trimmed.includes('from '))) {
    return /\b(interface|type\s+\w+\s*=|:\s*(string|number|boolean))\b/.test(trimmed) ? 'typescript' : 'javascript';
  }

  // Python
  if (/^\s*(def|class|import|from)\s+\w+/m.test(trimmed) && /:\s*$/m.test(trimmed)) {
    return 'python';
  }

  // CSS
  if (/[.#]?[\w-]+\s*\{[^}]*:[^}]+;[^}]*\}/.test(trimmed)) {
    return 'css';
  }

  return null;
}

function buildTitle(raw: string, fallback: string): string {
  const firstLine = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  const candidate = (firstLine || fallback).slice(0, MAX_TITLE_LENGTH).trim();
  return candidate || fallback;
}

function buildPreview(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_PREVIEW_LENGTH);
}

function passesLuhn(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (Number.isNaN(d)) return false;
    if (shouldDouble) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

export function detectSensitiveContent(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;

  // Common API keys & secret tokens
  if (
    /\b(sk-[a-zA-Z0-9_-]{20,}|ghp_[a-zA-Z0-9]{25,}|gho_[a-zA-Z0-9]{25,}|AIza[0-9A-Za-z_-]{32,}|xox[baprs]-[a-zA-Z0-9-]{16,}|AKIA[0-9A-Z]{16})\b/.test(trimmed)
  ) {
    return true;
  }

  // Private key blocks
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(trimmed)) return true;

  // Standalone OTP / verification codes (4–8 digits)
  if (/^\d{4,8}$/.test(trimmed)) return true;

  // Password / secret labeled text
  if (/\b(password|passcode|otp|verification code|2fa code|recovery code|api[_ -]?key|secret)\s*[:=]\s*\S+/i.test(trimmed)) {
    return true;
  }

  // Credit/debit card-like number (Luhn valid)
  const digitsOnly = trimmed.replace(/[\s-]/g, '');
  if (/^\d{13,19}$/.test(digitsOnly) && passesLuhn(digitsOnly)) return true;

  return false;
}

const BUILTIN_TEMPLATE_VARS = new Set(['date', 'time', 'datetime', 'day', 'clipboard']);

export function extractTemplatePlaceholders(content: string): {
  all: string[];
  custom: string[];
} {
  const matches = content.matchAll(/\{\{\s*([a-zA-Z0-9_ -]{1,32})\s*\}\}/g);
  const all = new Set<string>();
  const custom = new Set<string>();
  for (const m of matches) {
    const key = m[1].trim();
    if (!key) continue;
    all.add(key);
    if (!BUILTIN_TEMPLATE_VARS.has(key.toLowerCase())) {
      custom.add(key);
    }
  }
  return { all: Array.from(all), custom: Array.from(custom) };
}

export function expandTemplate(
  content: string,
  customValues: Record<string, string> = {},
  clipboardText = '',
): string {
  const now = new Date();
  const builtins: Record<string, string> = {
    date: now.toLocaleDateString(),
    time: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    datetime: now.toLocaleString(),
    day: now.toLocaleDateString(undefined, { weekday: 'long' }),
    clipboard: clipboardText,
  };
  return content.replace(/\{\{\s*([a-zA-Z0-9_ -]{1,32})\s*\}\}/g, (match, rawKey: string) => {
    const key = rawKey.trim();
    const lower = key.toLowerCase();
    if (lower in builtins) return builtins[lower];
    if (key in customValues) return customValues[key];
    return match;
  });
}

export function classifyTextPayload(rawInput: string): DetectedDraft | null {
  const normalized = rawInput.trim().slice(0, MAX_CONTENT_LENGTH);
  if (!normalized) return null;

  const sourceDevice = detectDeviceLabel();
  const fingerprint = computeFingerprint(normalized);
  const sensitive = detectSensitiveContent(normalized);
  const defaultExpiryMs = sensitive ? Date.now() + 24 * 60 * 60 * 1000 : undefined;

  // 1. Color
  const color = detectColor(normalized);
  if (color) {
    return {
      type: 'color',
      title: color,
      content: color,
      preview: `Color swatch ${color}`,
      categoryId: 'design',
      tags: sanitizeTags(['color', 'palette']),
      sensitive: false,
      fingerprint,
      sourceDevice,
    };
  }

  // 2. Link / URL
  const parsedUrl = tryParseUrl(normalized);
  if (parsedUrl) {
    const domain = parsedUrl.hostname.replace(/^www\./, '').slice(0, 120);
    const pathSegment = parsedUrl.pathname
      .split('/')
      .filter(Boolean)
      .pop();
    const readableTitle = pathSegment
      ? `${domain} — ${safeDecodeSegment(pathSegment).replace(/[-_]+/g, ' ').slice(0, 90)}`
      : domain;
    const domainTag = sanitizeTag(domain.split('.')[0] || 'link');
    const isDev = /github|gitlab|stackoverflow|developer\.apple|developer\.mozilla|npmjs|docs\.|vercel|firebase/i.test(domain);
    const isDesign = /figma|dribbble|behance|coolors|fonts\.google|linear/i.test(domain);
    return {
      type: 'link',
      title: readableTitle.slice(0, MAX_TITLE_LENGTH),
      content: parsedUrl.toString().slice(0, MAX_CONTENT_LENGTH),
      preview: parsedUrl.toString().slice(0, MAX_PREVIEW_LENGTH),
      url: parsedUrl.toString().slice(0, 2048),
      domain,
      categoryId: isDev ? 'dev' : isDesign ? 'design' : 'reading',
      tags: sanitizeTags(['link', domainTag]),
      sensitive: false,
      fingerprint,
      sourceDevice,
    };
  }

  // 3. Contact (Email / Phone)
  const contact = detectContact(normalized);
  if (contact) {
    return {
      type: 'contact',
      title: contact.kind === 'email' ? contact.value : `Phone: ${contact.value}`,
      content: contact.value,
      preview: contact.kind === 'email' ? `Email address · ${contact.value}` : `Phone number · ${contact.value}`,
      categoryId: 'personal',
      tags: sanitizeTags([contact.kind, 'contact']),
      sensitive: false,
      fingerprint,
      sourceDevice,
    };
  }

  // 4. Code snippet
  const language = detectCodeLanguage(normalized);
  if (language) {
    return {
      type: 'code',
      title: buildTitle(normalized, `${language.toUpperCase()} snippet`),
      content: normalized,
      preview: buildPreview(normalized),
      categoryId: 'dev',
      tags: sanitizeTags(sensitive ? ['code', language, 'sensitive'] : ['code', language]),
      language,
      sensitive,
      expiresAtMs: defaultExpiryMs,
      fingerprint,
      sourceDevice,
    };
  }

  // 5. Plain text (or sensitive / template note)
  const wordCount = normalized.split(/\s+/).filter(Boolean).length;
  const templateInfo = extractTemplatePlaceholders(normalized);
  const tags: string[] = [];
  if (sensitive) tags.push('sensitive');
  if (templateInfo.all.length > 0) tags.push('template');
  if (tags.length === 0) tags.push(wordCount > 20 ? 'note' : 'text');

  return {
    type: 'text',
    title: sensitive && /^\d{4,8}$/.test(normalized)
      ? 'Verification code'
      : buildTitle(normalized, 'Copied note'),
    content: normalized,
    preview: sensitive ? 'Protected sensitive item' : buildPreview(normalized),
    categoryId: sensitive ? 'personal' : 'inbox',
    tags: sanitizeTags(tags),
    sensitive,
    expiresAtMs: defaultExpiryMs,
    fingerprint,
    sourceDevice,
  };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

interface NativeTextDetector {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

async function tryNativeOcr(img: HTMLImageElement): Promise<string | undefined> {
  try {
    const DetectorCtor = (
      window as unknown as { TextDetector?: new () => NativeTextDetector }
    ).TextDetector;
    if (!DetectorCtor) return undefined;
    const detector = new DetectorCtor();
    const results = await detector.detect(img);
    const text = results
      .map((r) => r.rawValue?.trim() || '')
      .filter(Boolean)
      .join(' ')
      .slice(0, MAX_OCR_TEXT_LENGTH);
    return text || undefined;
  } catch {
    return undefined;
  }
}

export async function compressImageBlobToDraft(
  blob: Blob,
  suggestedName?: string,
): Promise<DetectedDraft> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image from clipboard.'));
      el.src = objectUrl;
    });

    const maxEdge = 680;
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const canvas = document.createElement('canvas');
    let width = Math.max(1, Math.round(img.naturalWidth * scale));
    let height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable.');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    let quality = 0.72;
    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    while (dataUrl.length > MAX_IMAGE_DATA_LENGTH - 2000 && quality > 0.35) {
      quality -= 0.1;
      dataUrl = canvas.toDataURL('image/jpeg', quality);
    }

    // Iteratively downscale until the complete base64 data URI fits without truncation.
    let attempt = 0;
    while (dataUrl.length > MAX_IMAGE_DATA_LENGTH - 2000 && attempt < 5 && width > 80 && height > 80) {
      attempt += 1;
      width = Math.max(1, Math.round(width * 0.72));
      height = Math.max(1, Math.round(height * 0.72));
      canvas.width = width;
      canvas.height = height;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      dataUrl = canvas.toDataURL('image/jpeg', Math.max(0.35, quality));
    }

    if (dataUrl.length > MAX_IMAGE_DATA_LENGTH) {
      throw new Error('Image is too large to sync after compression.');
    }

    // Run native OCR if available in the browser (zero bundle bloat)
    const ocrText = await tryNativeOcr(img);

    // Prepare higher-resolution JPEG blob for Firebase Cloud Storage (max 1600px)
    let fullResBlob: Blob | undefined;
    try {
      const hiScale = Math.min(1, 1600 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const hiCanvas = document.createElement('canvas');
      hiCanvas.width = Math.max(1, Math.round(img.naturalWidth * hiScale));
      hiCanvas.height = Math.max(1, Math.round(img.naturalHeight * hiScale));
      const hiCtx = hiCanvas.getContext('2d');
      if (hiCtx) {
        hiCtx.fillStyle = '#ffffff';
        hiCtx.fillRect(0, 0, hiCanvas.width, hiCanvas.height);
        hiCtx.drawImage(img, 0, 0, hiCanvas.width, hiCanvas.height);
        fullResBlob = await new Promise<Blob | undefined>((resolve) =>
          hiCanvas.toBlob((b) => resolve(b || undefined), 'image/jpeg', 0.86),
        );
      }
    } catch {
      fullResBlob = undefined;
    }

    const approxBytes = Math.round((dataUrl.length * 3) / 4);
    const stamp = new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const title = (suggestedName?.replace(/\.[^/.]+$/, '') || `Photo · ${stamp}`).slice(0, MAX_TITLE_LENGTH);
    const imageMeta = `${img.naturalWidth}×${img.naturalHeight} · ${formatBytes(fullResBlob?.size || approxBytes)}`.slice(0, 80);

    return {
      type: 'photo',
      title,
      content: title,
      preview: ocrText ? ocrText.slice(0, MAX_PREVIEW_LENGTH) : `Image · ${imageMeta}`,
      imageData: dataUrl,
      imageMeta,
      ocrText,
      fullResBlob,
      categoryId: 'design',
      tags: sanitizeTags(['photo', 'image']),
      fingerprint: computeFingerprint(dataUrl),
      sourceDevice: detectDeviceLabel(),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function dataUrlToPngBlob(dataUrl: string): Promise<Blob> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to decode image for copy.'));
    el.src = dataUrl;
  });
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || 1;
  canvas.height = img.naturalHeight || 1;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  ctx.drawImage(img, 0, 0);
  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('PNG conversion failed.'));
    }, 'image/png');
  });
}

export function formatRelativeTime(timestampMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(timestampMs).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function safeExternalHref(url?: string, type?: ClipType, content?: string): string | null {
  if (type === 'link' && url) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
    } catch {
      return null;
    }
  }
  if (type === 'contact' && content) {
    if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(content.trim())) {
      return `mailto:${encodeURIComponent(content.trim())}`;
    }
    const digits = content.replace(/[^\d+]/g, '');
    if (digits.length >= 7) return `tel:${digits}`;
  }
  return null;
}
