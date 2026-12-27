/// <reference types="node" />

import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

import { fakeBrowser } from '@webext-core/fake-browser';

let onInstalled: (details: {
  previousVersion?: string;
}) => Promise<void> = () => Promise.resolve();

const { sync } = fakeBrowser.storage;
Object.assign(globalThis, {
  browser: {
    pageAction: { onClicked: { addListener: mock.fn() } },
    permissions: { contains: () => Promise.resolve(true) },
    publicSuffix: {
      getDomain: (hostname: string) => {
        if (hostname === 'invalid') {
          throw new Error('Invalid hostname');
        }
        return hostname.split('.').slice(-2).join('.');
      },
    },
    runtime: {
      onInstalled: {
        addListener: (listener: typeof onInstalled) => {
          onInstalled = listener;
        },
      },
      onMessage: { addListener: mock.fn() },
    },
    storage: { sync },
  },
});
mock.method(console, 'warn', () => undefined);

await import('../src/background');

const p = { selector: 'p' };
const article = { selector: 'article' };

for (const { name, previousVersion, before, after } of [
  {
    name: 'moves the toast setting of versions before 1.0.11',
    previousVersion: '1.0.10',
    before: { displayToast: false },
    after: { '#options': { displayToast: false } },
  },
  {
    name: 'moves the options of versions before 1.1.0',
    previousVersion: '1.0.11',
    before: { options: { displayToast: false } },
    after: { '#options': { displayToast: false } },
  },
  {
    name: 'moves selectors to their registrable domains',
    previousVersion: '1.0.11',
    before: { 'www.example.com': p, 'example.org': article },
    after: { 'example.com': p, 'example.org': article },
  },
  {
    name: 'keeps the last selector when hostnames share a domain',
    previousVersion: '1.0.11',
    before: { 'www.example.com': p, 'blog.example.com': article },
    after: { 'example.com': article },
  },
  {
    name: 'drops empty selectors',
    previousVersion: '1.0.11',
    before: { 'example.com': { selector: '' }, 'example.org': p },
    after: { 'example.org': p },
  },
  {
    name: 'keeps selectors whose domain cannot be found',
    previousVersion: '1.0.11',
    before: { invalid: p },
    after: { invalid: p },
  },
  {
    name: 'changes nothing when updating from 1.1.0',
    previousVersion: '1.1.0',
    before: { 'www.example.com': p },
    after: { 'www.example.com': p },
  },
  {
    name: 'changes nothing on a new installation',
    previousVersion: undefined,
    before: { 'www.example.com': p },
    after: { 'www.example.com': p },
  },
]) {
  test(name, async () => {
    await sync.clear();
    await sync.set<Record<string, unknown>>(before);

    await onInstalled({ previousVersion });

    assert.deepEqual(await sync.get(null), after);
  });
}
