/*
 * release.spec: moving from one published release to the next.
 *
 * Two copies of the editor are staged with different commit IDs and served
 * from one origin by a server the test switches between releases, a
 * release with a required file missing or still served from the previous
 * release, and no network at all.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { expect, test } from '@playwright/test';
import { fileFor, TYPES } from './serve.js';
import { editor, openWith } from './helpers.js';

/* one server per worker, so repeated runs can share the machine */
const PORT = 4174 + Number(process.env.TEST_PARALLEL_INDEX ?? 0);
const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const REPORT = '---\nweek: 48\n---\n\n## Alpha receiver - 5 days\n- Bench work\n';

/* root: the release being served; missing: a path answered with 404;
   stale: paths answered from another root, as a CDN edge right after a
   deploy; offline: every connection is dropped, as without a network */
const net = { root: null, missing: null, stale: null, offline: false };
const roots = {};
let server;

test.use({ baseURL: `http://localhost:${PORT}/`, serviceWorkers: 'allow' });

test.beforeAll(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'weekly-report-release-'));
  for (const [name, id] of [['a', A], ['b', B]]) {
    roots[name] = join(dir, name);
    execFileSync('scripts/stage.sh', [roots[name], id]);
  }
  server = createServer(async (req, res) => {
    if (net.offline) {
      req.socket.destroy();
      return;
    }
    const path = new URL(req.url, 'http://x').pathname;
    const root = net.stale?.paths.includes(path) ? net.stale.root : net.root;
    const file = fileFor(root, req.url);
    try {
      if (path === net.missing) throw new Error('missing');
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise(ok => server.listen(PORT, 'localhost', ok));
});

test.afterAll(() => new Promise(ok => server.close(ok)));

/* the browser checks for a new worker on navigation; asking directly lets
   the test do it without reloading the open tab */
const checkForUpdate = page => page.evaluate(async () => {
  const reg = await navigator.serviceWorker.getRegistration();
  await reg.update().catch(() => {});
  const w = reg.installing || reg.waiting;
  if (w) {
    await new Promise(ok => {
      const done = () => ['activated', 'redundant'].includes(w.state) && ok();
      w.addEventListener('statechange', done);
      done();
    });
  }
});
const caches = page => page.evaluate(() => globalThis.caches.keys());

test('an interrupted update keeps the last complete release', async ({ page }) => {
  net.root = roots.a;
  await openWith(page, { '2026-W48.md': REPORT });
  await expect(page.locator('#appver')).toHaveText('aaaaaaa');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => caches(page)).toEqual([`weekly-report-${A}`]);
  await page.evaluate(() => { window.openTab = true; });

  net.root = roots.b;
  net.missing = '/app.js';
  await checkForUpdate(page);
  expect(await page.evaluate(() => window.openTab)).toBe(true);
  expect(await caches(page)).toEqual([`weekly-report-${A}`]);
  await expect(editor(page)).toHaveValue(REPORT);

  net.offline = true;
  await page.reload();
  await expect(page.locator('#appver')).toHaveText('aaaaaaa');
  await expect(editor(page)).toHaveValue(REPORT);
  /* the board and its typefaces are part of the release */
  await page.click('#layout');
  await expect(page.locator('#bstrip .bp')).toHaveCount(1);
  expect(await page.evaluate(async () => {
    const faces = await Promise.all(['400 14px Barlow', '600 14px Barlow', '600 28px "Barlow Condensed"']
      .map(f => document.fonts.load(f)));
    return faces.map(f => f.map(x => x.status));
  })).toEqual([['loaded'], ['loaded'], ['loaded']]);

  net.offline = false;
  net.missing = null;
  await page.evaluate(() => { window.openTab = true; });
  await checkForUpdate(page);
  await expect.poll(() => caches(page)).toEqual([`weekly-report-${B}`]);
  expect(await page.evaluate(() => window.openTab)).toBe(true);
  await expect(page.locator('#appver')).toHaveText('aaaaaaa');

  await page.reload();
  await expect(page.locator('#appver')).toHaveText('bbbbbbb');
  await expect(editor(page)).toHaveValue(REPORT);
});

test('an update served with the previous page waits for its own', async ({ page }) => {
  Object.assign(net, { root: roots.a, missing: null, stale: null, offline: false });
  await openWith(page, { '2026-W48.md': REPORT });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => caches(page)).toEqual([`weekly-report-${A}`]);

  net.root = roots.b;
  for (const paths of [['/', '/index.html'], ['/evidence.js'], ['/zip.js'], ['/board.js'], ['/prompt.js']]) {
    net.stale = { root: roots.a, paths };
    await checkForUpdate(page);
    expect(await caches(page)).toEqual([`weekly-report-${A}`]);
  }

  net.stale = null;
  await checkForUpdate(page);
  await expect.poll(() => caches(page)).toEqual([`weekly-report-${B}`]);
  await page.reload();
  await expect(page.locator('#appver')).toHaveText('bbbbbbb');
});

test('offline, the Agent prompt embeds its own release\'s Report format', async ({ page }) => {
  Object.assign(net, { root: roots.a, missing: null, stale: null, offline: false });
  await openWith(page, { '2026-W48.md': REPORT });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => caches(page)).toEqual([`weekly-report-${A}`]);
  net.offline = true;
  await page.reload();
  await page.click('#evidence');
  await page.click('#ev-prompt');
  const format = await readFile(join(roots.a, 'REPORT-FORMAT.md'), 'utf8');
  await expect(page.locator('#prompt-text')).toHaveValue(/Report: 2026-W48\.md/);
  expect(await page.locator('#prompt-text').inputValue())
    .toContain(`<report-format release="${A}">\n${format}`);
});

test('Settings offers the evidence helper of its own release', async ({ page }) => {
  Object.assign(net, { root: roots.a, missing: null, stale: null, offline: false });
  await openWith(page, { '2026-W48.md': REPORT });
  await page.click('#settings');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#set-helper')]);
  expect(download.suggestedFilename()).toBe('weekly-evidence.py');
  const helper = await readFile(await download.path(), 'utf8');
  expect(helper).toContain(`RELEASE = "${A}"`);
  expect(helper).not.toContain('RELEASE = "dev"');
});
