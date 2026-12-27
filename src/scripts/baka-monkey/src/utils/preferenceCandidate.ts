export type CoverBlobFetcher = (url: string, timeoutMs?: number) => Promise<Blob | null>;

export interface ExtractedPreferenceCandidate {
  key: string;
  title: string;
  uploader?: string;
  tags: string[];
  coverUrl?: string;
  coverImg?: HTMLImageElement | null;
}

export interface PreferenceCandidatePayload {
  key: string;
  title: string;
  uploader?: string;
  tags?: string[];
  coverDataOrPath?: string;
}

const MAX_COVER_EDGE = 96;
const MAX_FALLBACK_BLOB_BYTES = 64 * 1024;
const COVER_FETCH_TIMEOUT_MS = 5_000;
const COVER_CACHE_LIMIT = 500;

const coverDataUrlCache = new Map<string, Promise<string | undefined>>();

export function isUsableCoverUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (/^data:image\/gif;/i.test(trimmed)) return false;
  if (/\/blank\.gif(?:[?#]|$)/i.test(trimmed)) return false;
  return /^https?:\/\//i.test(trimmed) || /^data:image\//i.test(trimmed);
}

export function extractCoverFromElement(element: HTMLElement, siteKey: string): {
  coverUrl?: string;
  coverImg?: HTMLImageElement | null;
} {
  const selectors = siteKey === 'exhentai'
    ? ['.gl3t img', '.gl1c img', '.gl1e img', '.glthumb img', 'img']
    : ['img'];

  for (const selector of selectors) {
    const img = element.querySelector<HTMLImageElement>(selector);
    if (!img) continue;
    const dataSrc = img.getAttribute('data-src')?.trim();
    const attrSrc = img.getAttribute('src')?.trim();
    const currentSrc = img.currentSrc?.trim();
    const candidate = [dataSrc, currentSrc, attrSrc].find(isUsableCoverUrl);
    if (candidate) {
      return { coverUrl: candidate, coverImg: img };
    }
  }

  return {};
}

export function extractUploaderFromElement(element: HTMLElement, siteKey: string): string | undefined {
  let raw = '';
  if (siteKey === 'exhentai') {
    const link =
      element.querySelector('a[href*="/uploader/"]') ??
      element.querySelector('.gl4m a') ??
      element.querySelector('.gl4c a');
    raw = link?.textContent?.trim() ?? '';
  } else if (siteKey === 'soulplus') {
    const link = element.querySelector('td.tal.y-style a.bl');
    raw = link?.textContent?.trim() ?? '';
  }

  if (!raw || raw.toLowerCase() === '(disowned)') return undefined;
  return raw;
}

export function extractPreferenceCandidate(
  element: HTMLElement,
  siteKey: string,
  id: string,
): ExtractedPreferenceCandidate {
  const titleEl =
    element.querySelector('.glink') ??
    element.querySelector('h3 a') ??
    element.querySelector('.section-title a') ??
    element.querySelector('a[href]');
  const title = titleEl?.textContent?.trim() ?? '';

  const tagSet = new Set<string>();
  for (const el of Array.from(element.querySelectorAll('.gt, .gtl, .gtw'))) {
    const raw = (el.getAttribute('title') || el.textContent || '').trim();
    if (raw) tagSet.add(raw);
  }

  const uploader = extractUploaderFromElement(element, siteKey);
  const { coverUrl, coverImg } = extractCoverFromElement(element, siteKey);

  return {
    key: `${siteKey}:${id}`,
    title,
    uploader,
    tags: Array.from(tagSet),
    coverUrl,
    coverImg,
  };
}

function encodeImageSourceToDataUrl(
  source: CanvasImageSource,
  naturalWidth: number,
  naturalHeight: number,
): string | undefined {
  if (naturalWidth <= 0 || naturalHeight <= 0 || typeof document === 'undefined') return undefined;
  const scale = Math.min(1, MAX_COVER_EDGE / Math.max(naturalWidth, naturalHeight));
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  ctx.drawImage(source, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', 0.75);
}

function tryEncodeLoadedImg(img: HTMLImageElement | null | undefined, expectedUrl: string): string | undefined {
  if (!img || !img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0) return undefined;
  const renderedSrc = (img.currentSrc || img.src || '').trim();
  if (renderedSrc && renderedSrc !== expectedUrl) return undefined;
  try {
    return encodeImageSourceToDataUrl(img, img.naturalWidth, img.naturalHeight);
  } catch {
    // Cross-origin thumbnails without CORS headers taint the canvas; fall back to GM_xmlhttpRequest.
    return undefined;
  }
}

function blobToRawDataUrl(blob: Blob): Promise<string | undefined> {
  return new Promise((resolve) => {
    if (blob.size <= 0 || blob.size > MAX_FALLBACK_BLOB_BYTES || typeof FileReader === 'undefined') {
      resolve(undefined);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const value = typeof reader.result === 'string' ? reader.result : undefined;
      resolve(value && /^data:image\//i.test(value) ? value : undefined);
    };
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(blob);
  });
}

async function blobToResizedDataUrl(blob: Blob): Promise<string | undefined> {
  if (blob.size <= 0) return undefined;
  try {
    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(blob);
      try {
        const encoded = encodeImageSourceToDataUrl(bitmap, bitmap.width, bitmap.height);
        if (encoded) return encoded;
      } finally {
        bitmap.close();
      }
    }
  } catch {
    // Fall through to Image / FileReader fallback.
  }

  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof Image !== 'undefined') {
    const objectUrl = URL.createObjectURL(blob);
    try {
      const loaded = await new Promise<HTMLImageElement | null>((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = objectUrl;
      });
      if (loaded) {
        const encoded = encodeImageSourceToDataUrl(loaded, loaded.naturalWidth, loaded.naturalHeight);
        if (encoded) return encoded;
      }
    } catch {
      // Fall through to raw data URL fallback.
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  return blobToRawDataUrl(blob);
}

export function resolveCoverDataUrl(
  coverUrl?: string,
  coverImg?: HTMLImageElement | null,
  fetchBlob?: CoverBlobFetcher,
): Promise<string | undefined> {
  if (!isUsableCoverUrl(coverUrl)) return Promise.resolve(undefined);
  if (/^data:image\//i.test(coverUrl)) return Promise.resolve(coverUrl);

  const cached = coverDataUrlCache.get(coverUrl);
  if (cached) return cached;

  const task = (async () => {
    const direct = tryEncodeLoadedImg(coverImg, coverUrl);
    if (direct) return direct;
    if (!fetchBlob) return undefined;
    const blob = await fetchBlob(coverUrl, COVER_FETCH_TIMEOUT_MS);
    if (!blob) return undefined;
    return blobToResizedDataUrl(blob);
  })().then((result) => {
    if (!result) coverDataUrlCache.delete(coverUrl);
    return result;
  });

  if (coverDataUrlCache.size >= COVER_CACHE_LIMIT) {
    const oldestKey = coverDataUrlCache.keys().next().value;
    if (oldestKey !== undefined) coverDataUrlCache.delete(oldestKey);
  }
  coverDataUrlCache.set(coverUrl, task);
  return task;
}

export async function enrichCandidatesWithCovers(
  candidates: ExtractedPreferenceCandidate[],
  fetchBlob?: CoverBlobFetcher,
  concurrency = 6,
): Promise<PreferenceCandidatePayload[]> {
  const results = new Array<PreferenceCandidatePayload>(candidates.length);
  let cursor = 0;

  const worker = async () => {
    while (cursor < candidates.length) {
      const idx = cursor++;
      const item = candidates[idx];
      const coverDataOrPath = await resolveCoverDataUrl(item.coverUrl, item.coverImg, fetchBlob);
      results[idx] = {
        key: item.key,
        title: item.title,
        ...(item.uploader ? { uploader: item.uploader } : {}),
        ...(item.tags.length > 0 ? { tags: item.tags } : {}),
        ...(coverDataOrPath ? { coverDataOrPath } : {}),
      };
    }
  };

  const workerCount = Math.max(1, Math.min(concurrency, candidates.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}
