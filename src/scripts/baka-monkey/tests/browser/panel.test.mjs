// Run "pnpm test:browser" with the repository's isolated Playwright install.
// Exercise the actual single-file build without contacting websites or a server.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(new URL('../../../../tests/federation-browser-smoke/package.json', import.meta.url))('playwright');
const script = fileURLToPath(new URL('../../dist/bakabase.user.js', import.meta.url));
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function mount(t, { layout = 'gallery', width = 900, prefs = {}, offline = false } = {}) {
  const context = await browser.newContext({
    viewport: { width, height: 520 }, colorScheme: 'dark', reducedMotion: 'reduce', timezoneId: 'UTC',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(async () => {
    await context.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(3200);
  const sample = {
    wall: '<ul id="thread_img"><li><div class="inner"><div class="section-title"><a href="/read.php?tid=1">Post</a></div>' +
      '<div class="section-intro"><table><tr><td>2026-10-01</td></tr></table></div></div></li></ul>',
    list: '<table><tr class="tr3 t_one"><td><h3><a href="/read.php?tid=1">Post</a></h3></td>' +
      '<td class="tal y-style"><span class="f10 gray2">2026-10-01</span></td></tr></table>',
    gallery: '<div class="itg gld"><div class="gl1t"><div class="gl4t glname"><a href="/g/1/sample/"><span class="glink">[FavCircle] Sample Work</span></a></div>' +
      '<div class="gl3t"><a href="/g/1/sample/"><img alt="" width="150" height="180" data-src="https://s.exhentai.org/t/01/cover.png"></a></div>' +
      '<div class="gl5t"><div><a href="https://exhentai.org/uploader/Alice">Alice</a></div><div id="posted_1">2026-10-01 10:00</div></div>' +
      '<div class="gt" title="artist:fav_artist">fav_artist</div></div></div>',
  }[layout];
  await context.route('**/*', route => route.request().isNavigationRequest()
    ? route.fulfill({ contentType: 'text/html', body: `<!doctype html><style>
        html{font-size:10px} body{height:1200px} .gl1t,li{width:160px;height:240px}
        button{height:78px!important;color:red!important} .hidden{display:block}
      </style>${sample}<button class="hidden" id="host">Site</button>` })
    : route.abort());
  await page.goto(layout === 'gallery' ? 'https://exhentai.org/' : 'https://www.north-plus.net/');
  await page.evaluate(({ prefs, offline }) => {
    const storage = window.prefs = { api_base_url: 'http://localhost:34567', locale: 'zh', ...prefs };
    window.offline = offline;
    window.calls = [];
    window.GM_getValue = (key, fallback) => storage[key] ?? fallback;
    window.GM_setValue = (key, value) => { storage[key] = value; };
    window.GM_addStyle = css => {
      const style = document.createElement('style');
      style.textContent = css;
      document.head.appendChild(style);
      return style;
    };
    let queued = false;
    window.GM_xmlhttpRequest = request => {
      const url = new URL(request.url);
      const path = url.pathname;
      if (request.responseType === 'blob') {
        const timeout = setTimeout(() => {
          if (window.offline) return request.onerror({ error: 'net::ERR_CONNECTION_REFUSED' });
          const canvas = document.createElement('canvas');
          canvas.width = 16;
          canvas.height = 24;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#3366cc';
          ctx.fillRect(0, 0, 16, 24);
          canvas.toBlob(blob => {
            request.onload({ status: 200, response: blob, responseText: '' });
          }, 'image/png');
        }, 10);
        return { abort: () => clearTimeout(timeout) };
      }
      const body = JSON.parse(request.data || '{}');
      window.calls.push({ path, method: request.method, body });
      const timeout = setTimeout(() => {
        if (window.offline) return request.onerror({ error: 'net::ERR_CONNECTION_REFUSED' });
        let data = {};
        if (path.endsWith('/summary')) data = { completed: 4, failed: 1, total: 12 };
        if (body.contentIds) data = body.contentIds.map(contentId => ({ contentId, isViewed: true, viewedAt: '2026-10-02T12:30:00Z' }));
        if (path.endsWith('/page-boundaries')) data = { older: null, newer: null };
        if (body.centerDay) data = { days: Array.from({ length: 31 }, (_, i) => ({
          date: new Date(Date.parse(body.centerDay) + (i - 15) * 86400000).toISOString().slice(0, 10), count: i,
        })) };
        if (path.endsWith('/keys/query')) data = body.keys.map(key => ({ key, taskIds: queued ? [9] : [] }));
        if (path.endsWith('/preference/evaluate-batch')) data = {
          thresholds: { stronglyRecommended: 68, recommended: 50, maybe: 32 },
          results: (body.candidates || []).map(c => ({ key: c.key, score: 88, tier: 4, recommended: true, liked: false, dismissed: false })),
        };
        if (path.endsWith('/exhentai')) queued = true;
        if (request.method === 'DELETE') queued = false;
        if (path.endsWith('/soulplus')) data = { autoBuyThreshold: 5 };
        request.onload({ status: 200, responseText: JSON.stringify({ data, code: window.failed === path ? 400 : 0 }) });
      }, 30);
      return { abort: () => clearTimeout(timeout) };
    };
  }, { prefs, offline });
  await page.addScriptTag({ path: script });
  // Late registration must work after the first render as well.
  const slug = layout === 'gallery' ? 'exhentai' : 'soulplus';
  await page.addScriptTag({ path: fileURLToPath(new URL(
    `../../../../../plugins/Bakabase.Plugins.External/${slug}/userscript.js`, import.meta.url)) });
  await page.locator('.bm-dock').waitFor();
  return page;
}

test('shadow styles, keyboard controls, drag, minimize and per-site preferences', async t => {
  const p = await mount(t);
  const dock = p.locator('.bm-dock');
  const settings = p.locator('[data-action=settings]');
  const anchor = p.locator('.bm-handle');
  await p.locator('.bm-progress').waitFor();
  assert.equal(await p.locator('.bm-summary a').getAttribute('href'), 'http://localhost:34567/#/downloader');
  assert.equal(await p.locator('#host').evaluate(el => getComputedStyle(el).display), 'block');
  assert.equal((await p.locator('#host').boundingBox()).height, 78);
  assert.equal((await settings.boundingBox()).height, 30);
  assert.ok(await p.evaluate(() => !document.documentElement.style.cssText));
  const r = await anchor.boundingBox();
  await p.mouse.move(r.x + 5, r.y + 5);
  await p.mouse.down();
  await p.mouse.move(70, 60, { steps: 4 });
  await p.mouse.up();
  assert.equal(await dock.getAttribute('data-corner'), 'top-left');
  await settings.press('Enter');
  await p.locator('.bm-settings').waitFor();
  const markers = p.getByRole('switch', { name: '页面标记' });
  await markers.click();
  assert.equal(await p.locator('.bm-action').isVisible(), false);
  await markers.press('Space');
  await p.locator('.bm-action').waitFor();
  await p.keyboard.press('Escape');
  await p.locator('.bm-progress').waitFor();
  assert.ok(await settings.evaluate(el => el.matches(':focus')));
  await p.keyboard.press('Escape');
  await p.locator('[data-action=expand]').waitFor();
  const saved = await p.evaluate(() => window.prefs);
  assert.equal(saved['dock_collapsed.exhentai'], true);
  assert.equal(saved['dock_corner.exhentai'], 'top-left');
  assert.equal(saved['dock_corner.soulplus'], undefined);
  await p.locator('[data-action=expand]').click();
  await p.locator('.bm-summary .bm-icon').click();
  assert.equal(await p.evaluate(() => window.prefs['task_summary_visible.exhentai']), false);
  await settings.click();
  await p.getByRole('switch', { name: '任务概览' }).click();
  await settings.click();
  await p.locator('.bm-progress').waitFor();
});

test('history windows, timestamps, cover opt-in, full-cover keys and download undo', async t => {
  const p = await mount(t);
  const chart = p.locator('.bm-plot');
  await p.locator('.bm-bar').first().waitFor();
  assert.equal(await p.locator('.bm-bar').count(), 31);
  assert.equal(await p.locator('.bm-bar[data-page]').count(), 1);
  await chart.press('ArrowRight');
  await p.waitForFunction(() => window.calls.some(c => c.body.centerDay === '2026-10-08'));
  await p.locator('.bm-range button').nth(1).click();
  await p.waitForFunction(() => window.calls.filter(c => c.body.centerDay === '2026-10-01').length === 2);
  await p.locator('.bm-badge').hover();
  await p.locator('.bm-tooltip').waitFor();
  const add = p.getByRole('button', { name: '创建下载任务' });
  await add.click();
  await p.getByRole('button', { name: '取消下载任务' }).click();
  await add.waitFor();
  assert.deepEqual(await p.evaluate(() => window.calls.find(c => c.method === 'DELETE').body.ids), [9]);
  await p.locator('[data-action=settings]').click();
  await p.getByRole('switch', { name: '点击封面下载' }).click();
  await p.locator('[data-action=settings]').click();
  const cover = p.locator('.bk-cover-overlay');
  await cover.waitFor();
  assert.equal(await p.locator('.bm-action').count(), 0);
  await p.evaluate(() => { window.open = url => { window.opened = url; }; });
  await cover.click({ modifiers: ['ControlOrMeta'] });
  assert.equal(await p.evaluate(() => window.opened), 'https://exhentai.org/g/1/sample/');
  assert.equal(await p.evaluate(() => window.calls.filter(c => c.path.endsWith('/exhentai')).length), 1);
  await cover.press('Enter');
  await p.getByRole('button', { name: '取消下载任务' }).waitFor();
});

test('small screen, connection recovery, locale, theme and nested dismissals', async t => {
  const p = await mount(t, { width: 340, offline: true });
  const dock = p.locator('.bm-dock');
  await p.locator('[data-action=expand]').click();
  await p.getByRole('button', { name: '设置连接' }).click();
  const input = p.locator('input[type=url]');
  await input.fill('bad url');
  await input.press('Enter');
  await p.locator('.bm-error').waitFor();
  assert.equal(await input.inputValue(), 'bad url');
  assert.equal(await p.evaluate(() => window.prefs.api_base_url), 'http://localhost:34567');
  await p.evaluate(() => { window.offline = false; });
  await input.fill('http://localhost:3000/');
  await p.getByRole('button', { name: '保存并连接' }).click();
  await p.locator('[data-state="connected"]').waitFor();
  assert.equal(await p.evaluate(() => window.prefs.api_base_url), 'http://localhost:3000');
  await p.getByRole('button', { name: '偏好' }).click();
  await p.getByRole('button', { name: 'English' }).click();
  await p.getByRole('button', { name: 'Light', exact: true }).click();
  await p.getByRole('button', { name: 'Roomy' }).click();
  assert.equal(await p.locator('.bm-actions').first().getAttribute('data-bk-theme'), 'light');
  assert.ok(await dock.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().bottom <= innerHeight));
  const zone = p.locator('.bm-zone-trigger');
  await zone.click();
  await p.getByRole('listbox').waitFor();
  await p.keyboard.press('Escape');
  await p.getByRole('listbox').waitFor({ state: 'hidden' });
  assert.equal(await dock.getAttribute('data-view'), 'appearance');
  await zone.press('Enter');
  await p.getByRole('option', { name: 'UTC', exact: true }).click();
  assert.equal(await p.evaluate(() => window.prefs.timezone), 'UTC');
  await p.waitForFunction(() => document.querySelector('#bk-app').shadowRoot.activeElement?.matches('.bm-zone-trigger'));
  await p.keyboard.press('Escape');
  await p.locator('.bm-progress').waitFor();
});

test('post parsing, cancellation and explicit saving of a valid purchase limit', async t => {
  const p = await mount(t, { layout: 'wall' });
  await p.locator('.bm-progress').waitFor();
  assert.equal(await p.locator('.bm-summary a').getAttribute('href'), 'http://localhost:34567/#/post-parser');
  const parse = p.getByRole('button', { name: '立即提取下载地址' });
  await parse.click();
  await p.getByRole('button', { name: '取消解析任务' }).click();
  await parse.waitFor();
  await p.locator('[data-action=settings]').click();
  const amount = p.locator('input[type=number]');
  await p.waitForFunction(() => document.querySelector('#bk-app').shadowRoot.querySelector('input[type=number]')?.value === '5');
  await amount.fill('2.5');
  await amount.press('Enter');
  await p.locator('.bm-error').waitFor();
  assert.equal(await p.evaluate(() => window.calls.some(c => c.method === 'PATCH')), false);
  await amount.fill('8');
  await p.evaluate(() => { window.failed = '/options/soulplus'; });
  await amount.press('Enter');
  await p.getByText('请求失败').waitFor();
  assert.equal(await amount.inputValue(), '8');
  await p.evaluate(() => { window.failed = ''; });
  await amount.press('Enter');
  await p.getByText('自动购买阈值已保存').waitFor();
  assert.deepEqual(await p.evaluate(() => window.calls.filter(c => c.method === 'PATCH').map(c => c.body.autoBuyThreshold)), [8, 8]);
});

test('North Plus list keeps its inline action and dismisses the narrow-screen queue notice', async t => {
  const p = await mount(t, { layout: 'list', width: 668, prefs: { 'cover_overlay_enabled.soulplus': true } });
  const action = p.locator('h3 + .bk-marker').getByRole('button', { name: '立即提取下载地址' });
  await action.click();
  await p.mouse.move(2, 300);
  const notice = p.getByText('已添加到解析队列');
  await notice.waitFor();
  assert.equal(await p.locator('.bk-cover-overlay').count(), 0);
  assert.deepEqual(await p.evaluate(() => window.calls.find(c => c.path === '/post-parser/task').body), {
    sourceLinksMap: { 5: ['https://www.north-plus.net/read.php?tid=1'] }, targets: [1],
  });
  await notice.waitFor({ state: 'detached', timeout: 5500 });
  await p.getByRole('button', { name: '取消解析任务' }).click();
  await action.waitFor();
});

test('preference triage sends title, uploader, tags and cover data URL and propagates dislike/undo feedback', async t => {
  const p = await mount(t, { layout: 'gallery', prefs: { 'preference_triage_enabled.exhentai': true } });
  await p.getByText('强烈推荐 · 88%').waitFor();
  const evalCall = await p.evaluate(() => window.calls.find(c => c.path === '/preference/evaluate-batch'));
  assert.ok(evalCall, 'evaluate-batch should be called when preference triage is enabled');
  assert.equal(evalCall.body.candidates.length, 1);
  assert.equal(evalCall.body.candidates[0].key, 'exhentai:1');
  assert.equal(evalCall.body.candidates[0].title, '[FavCircle] Sample Work');
  assert.equal(evalCall.body.candidates[0].uploader, 'Alice');
  assert.deepEqual(evalCall.body.candidates[0].tags, ['artist:fav_artist']);
  assert.match(evalCall.body.candidates[0].coverDataOrPath, /^data:image\/jpeg;base64,/);

  await p.getByRole('button', { name: '不感兴趣' }).click();
  await p.getByRole('button', { name: '撤销' }).waitFor();
  const fbCall = await p.evaluate(() => window.calls.find(c => c.path === '/preference/feedback'));
  assert.ok(fbCall, 'feedback should be sent when dismissing an item');
  assert.equal(fbCall.body.externalTargetKey, 'exhentai:1');
  assert.equal(fbCall.body.uploader, 'Alice');
  assert.deepEqual(fbCall.body.tags, ['artist:fav_artist']);
  assert.match(fbCall.body.coverDataOrPath, /^data:image\/jpeg;base64,/);
  assert.equal(fbCall.body.verdict, -1);

  await p.getByRole('button', { name: '撤销' }).click();
  await p.getByRole('button', { name: '不感兴趣' }).waitFor();
  const revokeCall = await p.evaluate(() => window.calls.find(c => c.path === '/preference/feedback/revoke-target'));
  assert.deepEqual(revokeCall.body, { externalTargetKey: 'exhentai:1' });
});
