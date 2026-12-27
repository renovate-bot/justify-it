/// <reference types="node" />

import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import {
  after,
  afterEach,
  before,
  beforeEach,
  describe,
  test,
} from 'node:test';

import { By, Key, until } from 'selenium-webdriver';

import {
  clickAddressBarButton,
  getPopupUrl,
  openExtensionPage,
  startFirefox,
} from './firefox';

import type { AddressInfo } from 'node:net';
import type { Driver } from 'selenium-webdriver/firefox';
import type { Browser } from 'webextension-polyfill';
import type { ChangeSelectorMessage } from '../src/common/messages';

// Only exists in the pages of the extension.
declare const browser: Browser;

// 153 is the strict_min_version in the manifest.
const FIREFOX_VERSIONS = process.env.FIREFOX_VERSION
  ? [process.env.FIREFOX_VERSION]
  : ['153', 'esr', 'stable'];

const TIMEOUT_MS = 10_000;

const STRICT_CSP_PATH = '/strict-csp';

// The extension only runs on http(s) pages, so the page cannot be opened from a file.
const server = createServer((request, response) => {
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (request.url === STRICT_CSP_PATH) {
    response.setHeader('Content-Security-Policy', "style-src 'self'");
  }
  response.end('<!doctype html><article><p>duck</p></article>');
});

before(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
});

after(() => {
  server.close();
});

for (const version of FIREFOX_VERSIONS) {
  describe(`Firefox ${version}`, () => {
    let driver: Driver;

    beforeEach(async () => {
      driver = await startFirefox(version);
    });

    afterEach(async () => {
      await driver.quit();
    });

    async function openArticle(path = '/') {
      const { port } = server.address() as AddressInfo;
      await driver.get(`http://127.0.0.1:${String(port)}${path}`);
    }

    async function waitForTextAlign(selector: string, textAlign: string) {
      const element = await driver.findElement(By.css(selector));
      await driver.wait(
        async () => (await element.getCssValue('text-align')) === textAlign,
        TIMEOUT_MS,
        `${selector} did not become ${textAlign}`,
      );
    }

    test('cycles through the built-in selectors and remembers them', async () => {
      await openArticle();
      await waitForTextAlign('p', 'start');

      await clickAddressBarButton(driver);
      await waitForTextAlign('p', 'justify');
      await waitForTextAlign('article', 'start');

      await clickAddressBarButton(driver);
      await waitForTextAlign('article', 'justify');

      await openArticle();
      await waitForTextAlign('article', 'justify');

      await clickAddressBarButton(driver);
      await waitForTextAlign('article', 'start');
    });

    test('opens the panel with a middle click', async () => {
      await openArticle();
      await clickAddressBarButton(driver, 1);
      await driver.wait(
        async () => (await getPopupUrl(driver))?.endsWith('/panel.html'),
        TIMEOUT_MS,
      );
    });

    test('saves and clears the selector from the panel', async () => {
      const getSelectorInput = () =>
        driver.wait(until.elementLocated(By.id('selector')), TIMEOUT_MS);
      const getStoredSelectors = () =>
        driver.executeScript(async () =>
          Object.values(await browser.storage.sync.get(null)),
        );

      await openExtensionPage(driver, 'panel.html');
      await (await getSelectorInput()).sendKeys('main');
      await driver.wait(
        async () =>
          JSON.stringify(await getStoredSelectors()) ===
          '[{"selector":"main"}]',
        TIMEOUT_MS,
      );

      await openExtensionPage(driver, 'panel.html');
      assert.equal(
        await (await getSelectorInput()).getAttribute('value'),
        'main',
      );
      await (
        await getSelectorInput()
      ).sendKeys(Key.chord(Key.CONTROL, 'a'), Key.BACK_SPACE);
      await driver.wait(
        async () => JSON.stringify(await getStoredSelectors()) === '[]',
        TIMEOUT_MS,
      );
    });

    test('replaces the previous selector when typing quickly in the panel', async () => {
      await openExtensionPage(driver, 'panel.html');
      await driver.wait(until.elementLocated(By.id('selector')), TIMEOUT_MS);

      const messages = await driver.executeScript(() => {
        const sent: unknown[] = [];
        browser.runtime.sendMessage = (message: unknown) => {
          sent.push(message);
          return Promise.resolve();
        };
        const input = document.getElementById('selector') as HTMLInputElement;
        input.value = 'd';
        input.dispatchEvent(new Event('input'));
        input.value = 'di';
        input.dispatchEvent(new Event('input'));
        return sent.map((message) => {
          const { oldSelector, newSelector } = message as ChangeSelectorMessage;
          return [oldSelector, newSelector];
        });
      });

      assert.deepEqual(messages, [
        ['', 'd'],
        ['d', 'di'],
      ]);
    });

    test('removes the toast on a page that blocks inline styles', async () => {
      await openArticle(STRICT_CSP_PATH);
      await clickAddressBarButton(driver);
      const toast = await driver.wait(
        until.elementLocated(By.css('justify-it-toast')),
        TIMEOUT_MS,
      );
      await driver.wait(until.stalenessOf(toast), TIMEOUT_MS);
    });

    test('hides the toast when it is turned off in the options page', async () => {
      await openArticle();
      await clickAddressBarButton(driver);
      await driver.wait(
        until.elementLocated(By.css('justify-it-toast')),
        TIMEOUT_MS,
      );

      await openExtensionPage(driver, 'options.html');
      const checkbox = await driver.wait(
        until.elementLocated(By.id('displayToast')),
        TIMEOUT_MS,
      );
      assert.equal(await checkbox.isSelected(), true);
      await checkbox.click();
      await driver.wait(
        () =>
          driver.executeScript(
            async () =>
              JSON.stringify(await browser.storage.sync.get('#options')) ===
              '{"#options":{"displayToast":false}}',
          ),
        TIMEOUT_MS,
      );

      await openArticle();
      await waitForTextAlign('p', 'justify');
      await clickAddressBarButton(driver);
      await waitForTextAlign('article', 'justify');
      assert.deepEqual(
        await driver.findElements(By.css('justify-it-toast')),
        [],
      );
    });
  });
}
