import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SiteConfig } from '../src/types.ts';
import {
  getRegisteredSiteConfigs,
  installGlobalMonkeyRegistry,
  registerSiteConfig,
  subscribeSiteConfigs,
} from '../src/registry.ts';

function createStubSite(key: string, domain: string): SiteConfig {
  return {
    key,
    domains: [domain],
    extractFilter: () => null,
    findContents: () => [],
    extractContentInfo: () => ({ id: null, updateTime: null }),
    onMarkViewed: () => {},
    createContainer: (el) => el,
  };
}

test('global monkey registry exposes registerSite and notifies subscribers dynamically', () => {
  const registry = installGlobalMonkeyRegistry();
  assert.equal(globalThis.__BAKABASE_MONKEY__, registry);

  let notifications = 0;
  const unsub = subscribeSiteConfigs(() => {
    notifications++;
  });

  const remove = registerSiteConfig(createStubSite('plugin.demo', 'demo.example.test'));
  assert.equal(notifications, 1);
  assert.equal(getRegisteredSiteConfigs().some((s) => s.key === 'plugin.demo'), true);

  remove();
  assert.equal(notifications, 2);
  assert.equal(getRegisteredSiteConfigs().some((s) => s.key === 'plugin.demo'), false);
  unsub();
});

test('a registration before subscription is visible, and stale cleanup preserves replacements', () => {
  const empty = getRegisteredSiteConfigs();
  const cleanup = registerSiteConfig(createStubSite('plugin.demo', 'first.example.test'));
  const before = getRegisteredSiteConfigs();
  assert.notEqual(empty, before);
  assert.equal(before, getRegisteredSiteConfigs());
  const remove = registerSiteConfig(createStubSite('plugin.demo', 'next.example.test'));
  cleanup();
  assert.deepEqual(getRegisteredSiteConfigs().map(s => s.domains), [['next.example.test']]);
  remove();
  assert.equal(getRegisteredSiteConfigs().length, 0);
});
