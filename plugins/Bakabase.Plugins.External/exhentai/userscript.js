// The server appends this site module in its own scope after the userscript host.
const { registerSite, findThumbnailBox, t, postDownload } = globalThis.__BAKABASE_MONKEY__;

function extractGalleryUrl(element) {
  // Try all view mode link selectors
  const link =
    element.querySelector('.gl3t a') ?? // Thumbnail
    element.querySelector('.gl3m.glname > a') ?? // Minimal
    element.querySelector('.gl3c.glname > a') ?? // Compact
    element.querySelector('.gl1e a'); // Extended
  return link?.href ?? '';
}

const exhentaiDownloadTask = {
  thirdPartyId: 2, // ThirdPartyId.ExHentai
  extractUrl: extractGalleryUrl,
  createTask: (url) => postDownload('exhentai', { type: 1, link: url }),
};

function detectViewMode(doc) {
  const container = doc.querySelector('.itg');
  if (!container) return null;
  for (const cls of Array.from(container.classList)) {
    if (cls === 'gld' || cls === 'gltm' || cls === 'gltc' || cls === 'glte') {
      return cls;
    }
  }
  return null;
}

function findContentsByMode(doc, mode) {
  switch (mode) {
    case 'gld':
      // Thumbnail: direct children of .itg.gld
      return Array.from(doc.querySelectorAll('.itg.gld > .gl1t'));
    case 'gltm':
    case 'gltc':
      // Minimal / Compact: table rows, skip first (header)
      return Array.from(doc.querySelectorAll(`.itg.${mode} > tbody > tr`)).slice(1);
    case 'glte':
      // Extended: table rows, no header
      return Array.from(doc.querySelectorAll('.itg.glte > tbody > tr'));
  }
}

function extractGalleryLink(element, mode) {
  switch (mode) {
    case 'gld':
      return element.querySelector('.gl3t a');
    case 'gltm':
      return element.querySelector('.gl3m.glname > a');
    case 'gltc':
      return element.querySelector('.gl3c.glname > a');
    case 'glte':
      return element.querySelector('.gl1e a');
  }
}

/** ExHentai's posted timestamps are UTC, never the time at which we visited the page. */
function parsePostedTime(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(text.trim());
  if (!match) return null;
  const [year, month, day, hour, minute, second = 0] = match.slice(1).map((part) => Number(part ?? 0));
  const date = new Date(`${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6] ?? '00'}Z`);
  if (
    year < 1 ||
    !Number.isFinite(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() + 1 !== month ||
    date.getUTCDate() !== day ||
    date.getUTCHours() !== hour ||
    date.getUTCMinutes() !== minute ||
    date.getUTCSeconds() !== second
  )
    return null;
  return date;
}

function extractExhentaiContentDate(element, mode, galleryId) {
  // Read this item's posted element, so another row/document cannot supply its date.
  if (!/^\d+$/.test(galleryId)) return null;
  const postedEl = element.querySelector(`[id="posted_${galleryId}"]`);
  const postedDate = parsePostedTime(postedEl?.textContent ?? '');
  if (postedDate) return postedDate;

  // Fallback: parse from mode-specific location
  let dateText = '';
  switch (mode) {
    case 'gld': {
      const cells = element.querySelectorAll('.gl5t > div:first-child > div');
      dateText = cells[1]?.textContent?.trim() ?? '';
      break;
    }
    case 'gltm': {
      const divs = element.querySelectorAll('.gl2m > div');
      dateText = divs[divs.length - 1]?.textContent?.trim() ?? '';
      break;
    }
    case 'gltc': {
      const last = element.querySelector('.gl2c > div:last-child');
      dateText = last?.firstElementChild?.textContent?.trim() ?? '';
      break;
    }
    case 'glte': {
      const divs = element.querySelectorAll('.gl3e > div');
      dateText = divs[1]?.textContent?.trim() ?? '';
      break;
    }
  }
  return parsePostedTime(dateText);
}

// Cell holding the gallery thumbnail, per view mode. Minimal shows no thumbnail,
// so there is no cover to turn into a button there.
const COVER_CELL_SELECTORS = {
  gld: '.gl3t',
  gltm: null,
  gltc: '.gl1c',
  glte: '.gl1e',
};

function findGalleryCover(element) {
  const mode = getMode(document);
  if (!mode) return null;
  const selector = COVER_CELL_SELECTORS[mode];
  if (!selector) return null;
  return findThumbnailBox(element.querySelector(selector));
}

// Cache detected mode so all functions use the same value
let cachedMode = null;

function getMode(doc) {
  if (cachedMode === null) {
    cachedMode = detectViewMode(doc);
  }
  return cachedMode;
}

const exhentaiConfig = {
  key: 'exhentai',
  displayName: 'ExHentai',
  domains: ['exhentai.org', 'e-hentai.org'],
  preferenceSelectors: {
    title: ['.glink', 'a[href]'],
    uploader: ['a[href*="/uploader/"]', '.gl4m a', '.gl4c a'],
    ignoredUploader: '(disowned)',
    tags: '.gt, .gtl, .gtw',
    cover: ['.gl3t img', '.gl1c img', '.gl1e img', '.glthumb img', 'img'],
  },

  extractFilter: () => null,

  findContents: (doc) => {
    const mode = getMode(doc);
    if (!mode) return [];
    return findContentsByMode(doc, mode);
  },

  extractContentInfo: (element) => {
    const mode = getMode(document);
    if (!mode) return { id: null, updateTime: null };

    const link = extractGalleryLink(element, mode);
    if (!link) return { id: null, updateTime: null };

    const u = new URL(link.href);
    const galleryId = u.pathname.split('/g/')[1]?.split('/')[0] || '';
    if (!galleryId) return { id: null, updateTime: null };

    const updateTime = extractExhentaiContentDate(element, mode, galleryId);
    return { id: galleryId, updateTime };
  },

  onMarkViewed: (markVisibleFn) => {
    let markTimeout;
    window.addEventListener('scroll', () => {
      clearTimeout(markTimeout);
      markTimeout = setTimeout(markVisibleFn, 500);
    });
    setTimeout(markVisibleFn, 1000);
  },

  createContainer: (element) => {
    const container = document.createElement('div');
    container.className = 'bk-marker';
    container.style.cssText = 'position:absolute;bottom:2px;right:2px;z-index:98;';
    if (getComputedStyle(element).position === 'static') {
      element.style.position = 'relative';
    }
    element.appendChild(container);
    return container;
  },

  downloadTask: exhentaiDownloadTask,

  coverOverlay: {
    findCover: findGalleryCover,
    label: () => t('bigDownloadButton'),
    description: () => t('bigDownloadButtonDescription'),
  },
};

registerSite(exhentaiConfig);
