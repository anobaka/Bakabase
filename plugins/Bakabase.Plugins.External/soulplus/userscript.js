// The server appends this site module in its own scope after the userscript host.
const { registerSite, findThumbnailBox, t } = globalThis.__BAKABASE_MONKEY__;

function extractPostUrl(element) {
  // Image wall mode: .inner element
  const wallLink =
    element.querySelector('.section-title > a') || element.querySelector('.section-text div > a');
  if (wallLink) {
    return new URL(wallLink.getAttribute('href') || '', window.location.origin).href;
  }

  // List mode: tr element - find link inside h3 > a
  const listLink = element.querySelector('td h3 > a[href*="read.php"]');
  if (listLink) {
    return new URL(listLink.getAttribute('href') || '', window.location.origin).href;
  }

  return '';
}

const soulplusParseTask = {
  source: 5, // PostParserSource.SoulPlus
  targets: [1], // PostParseTarget.DownloadInfo
  extractPostUrl,
};

function isListModeTr(el) {
  return el.tagName === 'TR';
}

/** The author column/image-wall footer exposes the original post date, without a time. */
function extractSoulplusPostDate(element) {
  const dateElement = isListModeTr(element)
    ? element.querySelector('td.tal.y-style .f10.gray2')
    : element.querySelector('.section-intro table tr td:last-child');
  const text = dateElement?.textContent?.trim() ?? '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const calendarDate = new Date(`${text}T00:00:00Z`);
  if (
    year < 1 ||
    !Number.isFinite(calendarDate.getTime()) ||
    calendarDate.getUTCFullYear() !== year ||
    calendarDate.getUTCMonth() + 1 !== month ||
    calendarDate.getUTCDate() !== day
  )
    return null;
  // Keep the site's date in its own timezone; midnight is a day anchor, not a known posting time.
  return new Date(`${text}T00:00:00+08:00`);
}

function findPostCover(element) {
  // List mode rows show no thumbnail; only the image wall has a cover.
  if (isListModeTr(element)) return null;
  return findThumbnailBox(element);
}

const soulplusConfig = {
  key: 'soulplus',
  displayName: 'North Plus',
  domains: ['north-plus.net', 'south-plus.net', 'soul-plus.net'],
  preferenceSelectors: {
    title: ['h3 a', '.section-title a', 'a[href]'],
    uploader: ['td.tal.y-style a.bl'],
  },
  numericSetting: {
    endpoint: 'soulplus',
    field: 'autoBuyThreshold',
    defaultValue: 10,
    labels: {
      zh: {
        title: 'SoulPlus 设置',
        name: '自动购买阈值（SP）',
        description: '低于此金额的付费内容将自动购买。也可以在 Bakabase 中修改此设置。',
        saved: '自动购买阈值已保存',
      },
      en: {
        title: 'SoulPlus Settings',
        name: 'Auto-buy threshold (SP)',
        description:
          'Paid content below this amount will be auto-purchased. You can also change this in Bakabase.',
        saved: 'Auto-buy threshold saved',
      },
    },
  },
  contentTimePrecision: 'day',

  extractFilter: () => null,

  findContents: (doc) => {
    // Image wall mode
    const wallItems = Array.from(doc.querySelectorAll('#thread_img .inner'));
    if (wallItems.length > 0) return wallItems;

    // List mode: select tr.tr3.t_one that contain a read.php link (actual posts, not announcements/ads)
    const listRows = Array.from(doc.querySelectorAll('tr.tr3.t_one')).filter((tr) => {
      const link = tr.querySelector('td h3 > a[href*="read.php"]');
      return link != null;
    });
    return listRows;
  },

  extractContentInfo: (element) => {
    const url = extractPostUrl(element);
    if (!url) return { id: null, updateTime: null };
    return { id: url, updateTime: extractSoulplusPostDate(element) };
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

    if (isListModeTr(element)) {
      // List mode: insert inline after the h3 in the title td, scaled down to avoid expanding the row
      container.style.cssText =
        'display:inline-flex;margin-left:8px;vertical-align:middle;transform:scale(0.75);transform-origin:left center;';
      const h3 = element.querySelector('td h3');
      if (h3) {
        h3.parentElement.insertBefore(container, h3.nextSibling);
      } else {
        element.appendChild(container);
      }
    } else {
      // Image wall mode: position at bottom-right of the <li> wrapper
      container.style.cssText = 'position:absolute;bottom:0;right:0;z-index:98;padding:2px 4px;';
      const li = element.closest('li');
      if (li) {
        if (getComputedStyle(li).position === 'static') {
          li.style.position = 'relative';
        }
        li.appendChild(container);
      } else {
        element.appendChild(container);
      }
    }

    return container;
  },

  parseTask: soulplusParseTask,

  coverOverlay: {
    findCover: findPostCover,
    label: () => t('bigParseButton'),
    description: () => t('bigParseButtonDescription'),
  },
};

registerSite(soulplusConfig);
