/// <reference types="node" />

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { fakeBrowser } from '@webext-core/fake-browser';

import {
  getOptions,
  getSelectorForHostname,
  removeSelectorForHostname,
  setOptions,
  setSelectorForHostname,
} from '../src/common/options';

const { sync } = fakeBrowser.storage;
Object.assign(globalThis, {
  browser: {
    publicSuffix: {
      getDomain: (hostname: string) => hostname.split('.').slice(-2).join('.'),
    },
    storage: { sync },
  },
});

beforeEach(async () => {
  await sync.clear();
});

test('displays toasts by default', async () => {
  assert.deepEqual(await getOptions(), { displayToast: true });
});

test('stores options under a key that cannot be a hostname', async () => {
  await setOptions({ displayToast: false });

  assert.deepEqual(await getOptions(), { displayToast: false });
  assert.deepEqual(await sync.get(null), {
    '#options': { displayToast: false },
  });
});

test('shares selectors between subdomains', async () => {
  await setSelectorForHostname('www.example.com', 'p');

  assert.equal(await getSelectorForHostname('blog.example.com'), 'p');
  assert.deepEqual(await sync.get(null), { 'example.com': { selector: 'p' } });
});

test('removes the entry instead of storing an empty selector', async () => {
  await setSelectorForHostname('example.com', 'p');
  await setSelectorForHostname('www.example.com', '');

  assert.deepEqual(await sync.get(null), {});
});

test('removes only the selector of the given site', async () => {
  await setSelectorForHostname('example.com', 'p');
  await setSelectorForHostname('example.org', 'article');
  await removeSelectorForHostname('www.example.com');

  assert.deepEqual(await sync.get(null), {
    'example.org': { selector: 'article' },
  });
});
