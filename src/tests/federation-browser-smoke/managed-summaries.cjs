// A manages B in the disposable browser fixture. A draft records intent only; no download is started.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

async function runManagedSummaries({ page, aUrl, bUrl, artifacts }) {
  const request = page.request;
  const get = async (url, method = 'GET', data) => {
    const response = await request.fetch(url, { method, data });
    assert.ok(response.ok(), `${method} ${new URL(url).pathname}: ${response.status()}`);
    const body = await response.json();
    if (body.code !== undefined) assert.equal(body.code, 0, body.message);
    return body;
  };
  const b = (await get(bUrl + '/remote-access/server-info')).data;
  let owner, localOwner;
  const sourceDeadline = Date.now() + 90_000;
  do {
    const managed = await get(aUrl + '/federation/local/management/sources');
    owner = managed.sources.find(source => !source.isLocal && source.serverId === b.id);
    localOwner = managed.sources.find(source => source.isLocal);
    if (owner?.libraryEpoch && localOwner) break;
    await new Promise(resolve => setTimeout(resolve, 500));
  } while (Date.now() < sourceDeadline);
  assert.ok(owner?.libraryEpoch && localOwner, 'The manager must identify both libraries before testing summaries');
  const run = randomUUID();
  const title = `Managed summary fixture task ${run}`;
  const memo = `Managed summary fixture memo ${run}`;
  const note = 'Range recorded on the source device';
  const localTitle = 'Local task ' + run;
  const localMemo = 'Local memo ' + run;
  const localTask = (await get(aUrl + '/acquisition/plans/drafts', 'POST', { title: localTitle })).data;
  await get(aUrl + '/collection-memo', 'POST', { name: localMemo });
  await get(bUrl + '/acquisition/plans/drafts', 'POST', { title });
  await get(bUrl + '/collection-memo', 'POST', { name: memo });
  const targets = (await get(bUrl + '/collection-memo')).data;
  const target = targets.find(row => row.name === memo);
  assert.ok(target);
  const startAt = '2025-01-01T00:00:00.1234567Z';
  const endAt = '2025-02-01T00:00:00.7654321Z';
  await get(bUrl + '/collection-memo/' + target.id + '/ranges', 'POST', {
    startAt, endAt, note,
  });
  const localTarget = (await get(aUrl + '/collection-memo')).data.find(row => row.name === localMemo);
  assert.equal(localTarget?.id, target.id, 'Both memo rows must share the same numeric ID');
  const localNote = 'Local range ' + run;
  await get(aUrl + '/collection-memo/' + localTarget.id + '/ranges', 'POST', {
    startAt, endAt, note: localNote,
  });
  const rangeOn = async (base, id) => (await get(base + '/collection-memo')).data
    .find(item => item.id === id).ranges[0];
  const originalRange = await rangeOn(bUrl, target.id);
  const localRange = await rangeOn(aUrl, localTarget.id);
  assert.equal(originalRange.id, localRange.id, 'Both ranges must share the same numeric ID');
  assert.ok(originalRange.startAt.includes('.1234567') && originalRange.endAt.includes('.7654321'),
    'The source must store both boundaries with full precision');

  const operationUrl = aUrl + '/federation/local/management/' + encodeURIComponent(b.id) + '/request';
  const read = async operation => {
    const response = await request.post(operationUrl, { data: {
      operation, libraryEpoch: owner.libraryEpoch, query: { pageIndex: ['1'], pageSize: ['25'] },
    } });
    const body = await response.json();
    if (response.status() === 503 && body.code === 'MetadataSyncPending') return [];
    assert.ok(response.ok(), operation + ': ' + response.status());
    assert.equal(body.code, 0);
    return body.data;
  };
  // Existing replicas catch up in the background. Wait for data rather than a host's polling timer.
  let summaries, memos;
  const deadline = Date.now() + 90_000;
  do {
    summaries = await read('acquisitionTaskSummaries');
    memos = await read('collectionMemoSummaries');
    if (summaries.some(task => task.title === title) &&
        memos.some(item => item.name === memo && item.ranges.some(range => range.note === note))) break;
    await new Promise(resolve => setTimeout(resolve, 1000));
  } while (Date.now() < deadline);
  const task = summaries.find(row => row.title === title);
  assert.ok(task && memos.some(item => item.name === memo && item.ranges.some(range => range.note === note)),
    'Task and memo changes must reach the manager replica');
  const allowed = ['id', 'title', 'stage', 'editableTitleRevision', 'status', 'waitReason', 'createdAt', 'updatedAt', 'completedAt'];
  assert.ok(Object.keys(task).every(key => allowed.includes(key)), 'Task results must contain display fields only');
  for (const operation of ['createAcquisition', 'acquireMissingCollectionMembers']) {
    const forbidden = await request.post(operationUrl, {
      data: { operation, libraryEpoch: owner.libraryEpoch, id: task.id },
    });
    assert.equal(forbidden.status(), 400, operation);
  }
  const scope = new URLSearchParams({ serverId: b.id, libraryEpoch: owner.libraryEpoch });
  const managerWindow = new URL(page.url()).origin;
  const sourceLabel = name => new RegExp('^(?:Source device:|来源设备[：:])\\s*' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i');
  assert.equal(localTask.id, task.id, 'Both task rows must share the same numeric ID');
  await page.goto(`${managerWindow}/#/acquisitions`);
  const localTaskRow = page.locator('article').filter({ has: page.getByText(localTitle, { exact: true }) });
  await localTaskRow.getByLabel(sourceLabel(localOwner.name)).waitFor();
  const taskRow = page.locator('article').filter({ has: page.getByText(title, { exact: true }) });
  await taskRow.getByLabel(sourceLabel(owner.name)).waitFor();
  assert.equal(await taskRow.getByRole('checkbox').count(), 0);
  if (artifacts) await page.screenshot({ path: artifacts('mixed-acquisition-list.png') });
  await taskRow.getByRole('button', { name: /Rename draft|重命名草稿/ }).click();
  const renamedTask = title + ' edited';
  await taskRow.getByRole('textbox').fill(renamedTask);
  const commitFromPage = async (operation, click) => {
    const [response] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/request') &&
        response.request().postDataJSON()?.operation === operation),
      click(),
    ]);
    assert.ok(response.ok(), operation + ' failed: ' + response.status());
    const body = await response.json();
    assert.equal(body.code ?? 0, 0, body.message);
  };
  await commitFromPage('renameAcquisitionDraft', () => taskRow.getByRole('button', { name: /^(Save|保存)$/ }).click());
  assert.equal((await get(bUrl + '/acquisition/' + task.id)).data.title, renamedTask);
  assert.equal((await get(aUrl + '/acquisition/' + task.id)).data.title, localTitle);
  await page.getByText(localTitle, { exact: true }).waitFor();

  await page.goto(`${managerWindow}/#/collection-memo`);
  await page.getByRole('heading', { name: localMemo, exact: true }).locator('..').getByLabel(sourceLabel(localOwner.name)).waitFor();
  const memoHeader = page.getByRole('heading', { name: memo, exact: true }).locator('..');
  await memoHeader.getByLabel(sourceLabel(owner.name)).waitFor();
  await page.getByText(note, { exact: true }).first().waitFor();
  if (artifacts) await page.screenshot({ path: artifacts('mixed-memo-list.png') });
  await memoHeader.getByRole('button', { name: /Edit collection target|编辑收集目标/ }).click();
  const dialog = page.getByRole('dialog');
  const renamedMemo = memo + ' edited';
  await dialog.getByRole('textbox').fill(renamedMemo);
  await commitFromPage('renameMemoTarget', () => dialog.getByRole('button', { name: /^(OK|Save|Confirm|确定|确认|保存)$/i }).click());
  assert.ok((await get(bUrl + '/collection-memo')).data.some(row => row.id === target.id && row.name === renamedMemo));
  assert.ok((await get(aUrl + '/collection-memo')).data.some(row => row.id === target.id && row.name === localMemo));
  await page.getByRole('heading', { name: renamedMemo, exact: true }).waitFor({ timeout: 90000 });
  const rangeRow = page.getByRole('listitem').filter({ has: page.getByText(note, { exact: true }) });
  await rangeRow.getByRole('button', { name: /Edit collected range|编辑已收集时间段/ }).click();
  const newNote = note + ' edited';
  await dialog.getByRole('textbox', { name: /Note|备注/i }).fill(newNote);
  await commitFromPage('editMemoRange', () => dialog.getByRole('button', { name: /^(Save|保存)$/ }).click());
  const savedRange = await rangeOn(bUrl, target.id);
  assert.equal(savedRange.id, originalRange.id);
  assert.equal(savedRange.note, newNote);
  assert.equal(savedRange.startAt, originalRange.startAt);
  assert.equal(savedRange.endAt, originalRange.endAt);
  assert.deepEqual(await rangeOn(aUrl, localTarget.id), localRange);
  // An old owner-scoped dashboard link still selects that owner, within the same page.
  await page.goto(`${managerWindow}/#/collection-memo?${scope}`);
  await page.getByRole('heading', { name: renamedMemo, exact: true }).waitFor({ timeout: 90000 });
  assert.equal(await page.getByRole('heading', { name: localMemo, exact: true }).count(), 0);
  return { passed: true, source: b.id, taskId: task.id, memoTargetId: target.id, rangeId: savedRange.id,
    rangeStartAt: savedRange.startAt, rangeEndAt: savedRange.endAt };
}
module.exports = { runManagedSummaries };
