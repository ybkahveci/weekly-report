/*
 * folder.spec: the editor works on the one Reports folder the author grants.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  boardMenu, editor, listStored, OLD_BROWSER_STORAGE, openWith, PNG, readStored, reload, removeStored,
  stubFolderPicker, writeStored,
} from './helpers.js';

const REPORT = '---\nweek: 41\n---\n\n## Alpha receiver - 3 days\nThis week:\n- Bench work\n';

test('reloading reopens the granted folder without asking', async ({ page }) => {
  await openWith(page, { '2026-W41.md': REPORT });
  await reload(page);
  await expect(page.locator('#gate')).toBeHidden();
  await expect(editor(page)).toHaveValue(REPORT);
  await boardMenu(page, 'Storage');
  await expect(page.locator('#st-where')).toHaveText('Folder "granted-folder" on your disk.');
});

test('the gate offers a folder only', async ({ page }) => {
  await stubFolderPicker(page);
  await page.goto('/');
  await expect(page.locator('#open-folder')).toBeVisible();
  await expect(page.locator('#use-browser')).toHaveCount(0);
  await expect(page.locator('#gate')).toContainText('nothing is uploaded anywhere');
  await expect(page.locator('#gate')).not.toContainText('browser storage');
});

test('a browser that cannot open a folder is told so', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', { value: undefined });
  });
  await page.goto('/');
  await expect(page.locator('#open-folder')).toBeHidden();
  await expect(page.locator('#gate-err'))
    .toHaveText('This browser cannot open a folder: use a current Chrome or Edge.');
});

const OLD = '---\nweek: 40\n---\n\n## Alpha receiver - 3 days\n';
const THEIRS = '---\nweek: 41\n---\n\n## Alpha receiver - 2 days\n';
const MINE = '---\nweek: 41\n---\n\n## Alpha receiver - 4 days\n';

async function withOldReports(page) {
  await stubFolderPicker(page);
  await page.goto('/');
  await writeStored(page, { '2026-W40.md': OLD, '2026-W41.md': THEIRS, 'images/plot.png': PNG },
    OLD_BROWSER_STORAGE);
  await writeStored(page, { '2026-W41.md': MINE });
  const asked = [];
  return asked;
}

test('Reports left in browser storage are offered once and copied', async ({ page }) => {
  const asked = await withOldReports(page);
  page.on('dialog', d => { asked.push(d.message()); d.accept(); });
  await page.click('#open-folder');
  await expect(page.locator('#status')).toHaveText(
    'Copied 2 files from browser storage; kept the folder\'s own 2026-W41.md');
  expect(asked).toEqual(['This browser\'s storage still holds 2 Reports from before. ' +
    'Copy them into "granted-folder"? Nothing is overwritten or deleted.']);
  expect(await listStored(page)).toEqual(['2026-W40.md', '2026-W41.md']);
  expect(await readStored(page, '2026-W40.md')).toBe(OLD);
  expect(await readStored(page, '2026-W41.md')).toBe(MINE);
  expect(await readStored(page, 'images/plot.png')).toBe(PNG.toString());
  expect(await listStored(page, OLD_BROWSER_STORAGE)).toEqual(['2026-W40.md', '2026-W41.md']);
  await reload(page);
  await expect(editor(page)).not.toHaveValue('');
  expect(asked).toHaveLength(1);
});

test('declined, the offer does not come back', async ({ page }) => {
  const asked = await withOldReports(page);
  page.on('dialog', d => { asked.push(d.message()); d.dismiss(); });
  await page.click('#open-folder');
  await expect(editor(page)).toHaveValue(MINE);
  /* the Report is shown before the offer is made */
  await expect.poll(() => asked).toHaveLength(1);
  expect(await listStored(page)).toEqual(['2026-W41.md']);
  await reload(page);
  await expect(editor(page)).toHaveValue(MINE);
  expect(asked).toHaveLength(1);
});

test('a zip export imports back into the folder', async ({ page }) => {
  await openWith(page, { '2026-W40.md': OLD, '2026-W41.md': MINE });
  await boardMenu(page, 'Storage');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#st-export')]);
  const zip = await dl.path();
  await removeStored(page, '2026-W40.md');
  page.on('dialog', d => d.accept());
  await page.setInputFiles('#importzip', zip);
  await expect(page.locator('#st-msg')).toHaveText(/^Imported/);
  expect(await readStored(page, '2026-W40.md')).toBe(OLD);
});
