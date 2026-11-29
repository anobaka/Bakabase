// A manages B in the disposable browser fixture. A draft records intent only; no download is started.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

async function runManagedSummaries({ page, aUrl, bUrl }) {
  const request = page.request;
  const get = async (url, method = 'GET', data) => {
    const response = await request.fetch(url, { method, data });
    assert.ok(response.ok(), `${method} ${new URL(url).pathname}: ${response.status()}`);
    const body = await response.json();
    if (body.code !== undefined) assert.equal(body.code, 0, body.message);
    return body;
  };
  const b = (await get(bUrl + '/remote-access/server-info')).data;
  const managed = await get(aUrl + '/federation/local/management/sources');
  const owner = managed.sources.find(source => !source.isLocal && source.serverId === b.id);
  assert.ok(owner?.libraryEpoch, 'The manager must be paired to the source before testing summaries');
  const run = randomUUID();
  const title = `Managed summary fixture task ${run}`;
  const memo = `Managed summary fixture memo ${run}`;
  const note = 'Range recorded on the source device';
  await get(bUrl + '/acquisition/plans/drafts', 'POST', { title });
  await get(bUrl + '/collection-memo', 'POST', { name: memo });
  const targets = (await get(bUrl + '/collection-memo')).data;
  const target = targets.find(row => row.name === memo);
  assert.ok(target);
  await get(bUrl + '/collection-memo/' + target.id + '/ranges', 'POST', {
    startAt: '2025-01-01T00:00:00Z', endAt: '2025-02-01T00:00:00Z', note,
  });

  const operationUrl = aUrl + '/federation/local/management/' + encodeURIComponent(b.id) + '/request';
  const read = operation => get(operationUrl, 'POST', {
    operation, libraryEpoch: owner.libraryEpoch, query: { pageIndex: ['1'], pageSize: ['25'] },
  });
  // Existing replicas catch up in the background. Wait for data rather than a host's polling timer.
  let summaries, memos;
  const deadline = Date.now() + 90_000;
  do {
    summaries = (await read('acquisitionTaskSummaries')).data;
    memos = (await read('collectionMemoSummaries')).data;
    if (summaries.some(task => task.title === title) &&
        memos.some(item => item.name === memo && item.ranges.some(range => range.note === note))) break;
    await new Promise(resolve => setTimeout(resolve, 1000));
  } while (Date.now() < deadline);
  const task = summaries.find(row => row.title === title);
  assert.ok(task && memos.some(item => item.name === memo && item.ranges.some(range => range.note === note)),
    'Task and memo changes must reach the manager replica');
  const allowed = ['id', 'title', 'status', 'waitReason', 'createdAt', 'updatedAt', 'completedAt'];
  assert.ok(Object.keys(task).every(key => allowed.includes(key)), 'Task results must contain display fields only');
  for (const operation of ['createAcquisition', 'acquireMissingCollectionMembers']) {
    const forbidden = await request.post(operationUrl, {
      data: { operation, libraryEpoch: owner.libraryEpoch, id: task.id },
    });
    assert.equal(forbidden.status(), 400, operation);
  }
  const scope = new URLSearchParams({ serverId: b.id, libraryEpoch: owner.libraryEpoch });
  const managerWindow = new URL(page.url()).origin;
  await page.goto(`${managerWindow}/#/acquisitions?${scope}`);
  await page.getByRole('heading', { name: title, exact: true }).waitFor();
  assert.equal(await page.getByRole('checkbox').count(), 0, 'A foreign task is never selectable for bulk actions');
  assert.equal(await page.getByText(/Read only · Manage tasks|只读 · 请在来源设备上管理任务/).count(), 1);
  await page.goto(`${managerWindow}/#/collection-memo?${scope}`);
  await page.getByRole('heading', { name: memo, exact: true }).waitFor();
  await page.getByText(note, { exact: true }).first().waitFor();
  assert.equal(await page.getByRole('slider').count(), 0, 'Read-only memo boundaries cannot be resized');
  assert.equal(await page.getByRole('button', { name: /Add collected range|添加已收集时间段/ }).count(), 0);
  return { passed: true, source: b.id, taskId: task.id, memoTargetId: target.id };
}
module.exports = { runManagedSummaries };
