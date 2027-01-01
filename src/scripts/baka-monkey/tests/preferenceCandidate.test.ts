import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import type { SiteConfig } from '../src/types.ts';
import {
  extractCoverFromElement,
  extractPreferenceCandidate,
  extractUploaderFromElement,
  isUsableCoverUrl,
} from '../src/utils/preferenceCandidate.ts';

function site(slug: string) {
  const module = readFileSync(new URL(
    `../../../../plugins/Bakabase.Plugins.External/${slug}/userscript.js`, import.meta.url), 'utf8');
  let loaded!: SiteConfig;
  vm.runInNewContext(module, {
    __BAKABASE_MONKEY__: { registerSite: (config: SiteConfig) => { loaded = config; } },
  });
  return loaded;
}
const gallery = site('exhentai');
const board = site('soulplus');

function fakeElement({
  selectors = {},
  selectorAll = {},
}: {
  selectors?: Record<string, any>;
  selectorAll?: Record<string, any[]>;
} = {}) {
  return {
    querySelector: (selector: string) => selectors[selector] ?? null,
    querySelectorAll: (selector: string) => selectorAll[selector] ?? [],
  } as unknown as HTMLElement;
}

function fakeImg({
  src = '',
  dataSrc = '',
  currentSrc = '',
}: {
  src?: string;
  dataSrc?: string;
  currentSrc?: string;
} = {}) {
  return {
    src,
    currentSrc,
    getAttribute: (name: string) => (name === 'data-src' ? dataSrc || null : name === 'src' ? src || null : null),
  } as unknown as HTMLImageElement;
}

test('isUsableCoverUrl filters blank GIF placeholders and accepts real http/data cover URLs', () => {
  assert.equal(isUsableCoverUrl(''), false);
  assert.equal(isUsableCoverUrl('https://ehgt.org/g/blank.gif'), false);
  assert.equal(isUsableCoverUrl('data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), false);
  assert.equal(isUsableCoverUrl('https://s.exhentai.org/t/ab/cd/12345_l.jpg'), true);
  assert.equal(isUsableCoverUrl('data:image/jpeg;base64,/9j/4AAQ'), true);
});

test('extractPreferenceCandidate pulls ExHentai title, uploader, tags (including watched) and lazy data-src cover', () => {
  const lazyImg = fakeImg({
    src: 'https://ehgt.org/g/blank.gif',
    dataSrc: 'https://s.exhentai.org/t/12/34/cover_l.jpg',
  });
  const el = fakeElement({
    selectors: {
      '.glink': { textContent: '  [Circle A] Sample Title  ' },
      'a[href*="/uploader/"]': { textContent: '  UploaderOne  ' },
      '.glthumb img': lazyImg,
    },
    selectorAll: {
      '.gt, .gtl, .gtw': [
        { getAttribute: () => 'artist:foo', textContent: 'foo' },
        { getAttribute: () => 'female:glasses', textContent: 'glasses' },
        { getAttribute: () => 'artist:foo', textContent: 'foo' },
      ],
    },
  });

  const cand = extractPreferenceCandidate(el, gallery, '999');
  assert.equal(cand.key, 'exhentai:999');
  assert.equal(cand.title, '[Circle A] Sample Title');
  assert.equal(cand.uploader, 'UploaderOne');
  assert.deepEqual(cand.tags, ['artist:foo', 'female:glasses']);
  assert.equal(cand.coverUrl, 'https://s.exhentai.org/t/12/34/cover_l.jpg');
  assert.equal(cand.coverImg, lazyImg);
});

test('extractUploaderFromElement ignores (Disowned) and supports SoulPlus list authors', () => {
  const disowned = fakeElement({
    selectors: { 'a[href*="/uploader/"]': { textContent: '(Disowned)' } },
  });
  assert.equal(extractUploaderFromElement(disowned, gallery.preferenceSelectors), undefined);

  const soulplusRow = fakeElement({
    selectors: { 'td.tal.y-style a.bl': { textContent: '  ForumAuthor  ' } },
  });
  assert.equal(extractUploaderFromElement(soulplusRow, board.preferenceSelectors), 'ForumAuthor');
});

test('extractCoverFromElement returns empty when only blank.gif is present', () => {
  const el = fakeElement({
    selectors: {
      '.gl3t img': fakeImg({ src: 'https://ehgt.org/g/blank.gif' }),
    },
  });
  assert.deepEqual(extractCoverFromElement(el, gallery.preferenceSelectors), {});
});
