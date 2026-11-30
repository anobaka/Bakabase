// A manages B. Both fixtures hold resource ID 1. All reads use production routes and local replicas.
const assert = require('node:assert/strict');
const { confine, assertStayedLocal } = require('./network.cjs');
const { runManagedSummaries } = require('./managed-summaries.cjs');

module.exports = async function dashboard({ browser, config, artifacts }) {
  const { unified: a, source: b } = config.hosts;
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'en-US' });
  const origins = new Set([a.window, a.base, b.base]);
  const blocked = await confine(context, url => origins.has(url.origin));
  await context.addInitScript(() => localStorage.setItem('bakabase-onboarding-completed', 'true'));
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  try {
    const sourceInfo = (await (await context.request.get(b.base + '/remote-access/server-info')).json()).data;
    const libraryName = 'Dashboard source library';
    const createdLibrary = await context.request.post(b.base + '/media-library-v2', { data: { name: libraryName, paths: [] } });
    assert.ok(createdLibrary.ok(), 'The source should accept the fixture media library');
    assert.equal((await createdLibrary.json()).code, 0);
    let sources;
    const deadline = Date.now() + 90_000;
    do {
      const response = await context.request.get(a.base + '/dashboard/overview');
      assert.ok(response.ok(), 'The manager should return its dashboard');
      sources = (await response.json()).data.sources;
      if (sources.some(s => s.source.serverId === sourceInfo.id &&
        s.overview?.mediaLibraries.some(library => library.name === libraryName))) break;
      await new Promise(resolve => setTimeout(resolve, 500));
    } while (Date.now() < deadline);
    const local = sources.find(s => s.source.isLocal);
    const remote = sources.find(s => s.source.serverId === sourceInfo.id);
    assert.ok(local?.overview && remote?.overview, 'Dashboard must have both complete owners');
    assert.ok(local.overview.totalResourceCount > 0 && remote.overview.totalResourceCount > 0);
    const total = local.overview.totalResourceCount + remote.overview.totalResourceCount;
    await page.goto(a.window + '/#/');
    const totalCard = page.getByRole('button', { name: /Total resources|资源总数/i });
    await totalCard.getByText(String(total), { exact: true }).waitFor();
    const scope = page.getByRole('group', { name: /Owner device|所属设备/ });
    const here = await scope.getByRole('button', { name: /^(This device|本机)$/i }).innerText();
    const breakdown = here + ' ' + local.overview.totalResourceCount + ' · ' +
      remote.source.name + ' ' + remote.overview.totalResourceCount;
    await totalCard.getByText(breakdown, { exact: true }).waitFor();
    const recent = page.locator('section[aria-labelledby="dashboard-recent-resources"]');
    await recent.locator('.resource').first().waitFor();
    await page.screenshot({ path: artifacts('dashboard-all-devices.png') });
    await scope.getByRole('button').filter({ hasText: remote.source.name }).click();
    await totalCard.getByText(String(remote.overview.totalResourceCount), { exact: true }).waitFor();
    const ownerNames = recent.getByText(remote.source.name, { exact: true });
    await ownerNames.first().waitFor({ state: 'visible' });
    const cardLabels = await ownerNames.count();
    assert.equal(cardLabels, await recent.locator('.resource').count(),
      'Each managed resource card must show its owner as text');
    const library = page.getByRole('button').filter({ hasText: libraryName });
    await library.getByText(remote.source.name, { exact: true }).waitFor({ state: 'visible' });
    await library.scrollIntoViewIfNeeded();
    await page.screenshot({ path: artifacts('dashboard-managed-library.png') });
    await totalCard.click();
    await page.waitForURL(/#\/resource(?:$|\?)/);
    // The resources tab can paint its previous search while applying the dashboard's pending filter.
    await page.waitForFunction(([serverId, epoch]) => {
      const displayed = Array.from(document.querySelectorAll('[data-resource-selection-key]'),
        node => JSON.parse(node.dataset.resourceSelectionKey));
      return displayed.length > 0 && displayed.every(key =>
        Array.isArray(key) && key[0] === serverId && key[1] === epoch);
    }, [remote.source.serverId, remote.source.libraryEpoch]);
    const summaries = await runManagedSummaries({ page, aUrl: a.base, bUrl: b.base, artifacts });
    await assertStayedLocal(context, blocked, 'Managed dashboard');
    return { local: local.overview.totalResourceCount, managed: remote.overview.totalResourceCount, total, breakdown, managedResourceLabels: cardLabels, managedLibraryLabel: remote.source.name, summaries };
  } catch (error) {
    await page.screenshot({ path: artifacts('dashboard-failed.png') }).catch(() => {});
    throw error;
  } finally {
    await context.close();
  }
};
