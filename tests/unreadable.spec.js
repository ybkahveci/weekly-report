/*
 * unreadable.spec: a file that cannot be read yet is not taken for missing.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  answer, boardMenu, choose, failRead, leaveOut, newWeek, OLD_BROWSER_STORAGE, openBoardWith, openDays, openWith,
  readStored, record, reload, removeStored, stubFolderPicker, summaryJson, writeStored,
} from './helpers.js';

const report = (week, name = 'Alpha') => `---\nweek: ${week}\n---\n\n## ${name} - 5 days\nThis week:\n- Bench work\n`;
const FILES = { '2026-W50.md': report(50, 'Beta'), '2026-W51.md': report(51) };
const DRAFT = report(51).replace('5 days', '_ days');
const ASSOCIATIONS = '.weekly-report/associations.json';
const ALIASES = '.project-aliases.json';
const SETTINGS = '.weekly-report.json';
const SNAPSHOT = '.weekly-report/snapshots/2026-W51.json';
const status = page => page.locator('#status');
/* nothing waits to be written */
const idle = page => page.waitForFunction(() => dispatchEvent(new Event('beforeunload', { cancelable: true })));

test('half of the associations is not replaced by the colors of a Report', async ({ page }) => {
  const half = '{"repos":{"radio":"Alpha"},"hints":{';
  await openWith(page, { ...FILES, [ASSOCIATIONS]: half });
  await expect(status(page)).toHaveText(/^Colors not kept: .*associations\.json is not complete/);
  await idle(page);
  expect(await readStored(page, ASSOCIATIONS)).toBe(half);
});

test('an answer waits for the associations that are there, and holds until then', async ({ page }) => {
  const half = '{"repos":{"tools":"Beta"},"hints":{';
  await openBoardWith(page, {
    '2026-W51.md': DRAFT, [ASSOCIATIONS]: half, '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
      commits: [{ repo: 'radio', date: '2026-12-15', hash: 'a1a1a1a', subject: 'Bring up the ADC' }],
    }),
  });
  await page.click('#bmain');
  await answer(page, 'radio', 'Alpha');
  await page.keyboard.press('Escape');
  await expect(status(page)).toHaveText(/^Save failed: .*associations\.json is not complete/);
  await openDays(page);
  await expect(record(page, 'Bring up the ADC')).toBeVisible();
  expect(await readStored(page, ASSOCIATIONS)).toBe(half);

  await writeStored(page, { [ASSOCIATIONS]: `${half}}}` });
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await expect.poll(async () => JSON.parse(await readStored(page, ASSOCIATIONS)).repos).toEqual({ tools: 'Beta', radio: 'Alpha' });
  await expect(record(page, 'Bring up the ADC')).toBeVisible();
});

test('a merge in History waits for the earlier ones', async ({ page }) => {
  const half = '{"Previous name":"Alpha",';
  await openWith(page, { ...FILES, [ALIASES]: half });
  await boardMenu(page, 'History');
  await page.click('#mergebtn');
  await expect(page.locator('#merge-msg')).toHaveText(/^Merge failed: .*aliases\.json is not complete/);
  expect(await readStored(page, ALIASES)).toBe(half);
});

test('a Leave week is not marked over those that cannot be read', async ({ page }) => {
  await openWith(page, { ...FILES, 'leave.txt': '# summer\n2026-W31\n' });
  await newWeek(page);
  await page.fill('#wk-year', '2026');
  await page.fill('#wk-first', '35');
  await failRead(page, 'leave.txt');
  await page.click('#wk-leave');
  await expect(page.locator('#wk-msg')).toHaveText(/^Leave failed: leave\.txt cannot be read/);
  expect(await readStored(page, 'leave.txt')).toBe('# summer\n2026-W31\n');
  await page.click('#wk-leave');
  await expect.poll(() => readStored(page, 'leave.txt')).toBe('# summer\n2026-W31\n2026-W35\n');
});

test('settings are not saved over those that cannot be read', async ({ page }) => {
  const half = '{"to":"team@example.com",';
  await openWith(page, { ...FILES, [SETTINGS]: half });
  await boardMenu(page, 'Settings');
  await page.fill('#set-name', 'Ada Example');
  await page.click('#set-form [type=submit]');
  await expect(page.locator('#set-msg')).toHaveText(/^Save failed: .*is not complete/);
  expect(await readStored(page, SETTINGS)).toBe(half);
});

test('an import asks before it replaces a file that cannot be read', async ({ page }) => {
  await openWith(page, FILES);
  await boardMenu(page, 'Storage');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#st-export')]);
  const zip = await dl.path();
  await writeStored(page, { '2026-W50.md': report(50, 'Newer') });
  await removeStored(page, '2026-W51.md');
  await failRead(page, '2026-W50.md');
  const asked = [];
  page.on('dialog', d => { asked.push(d.message()); d.dismiss(); });
  await page.setInputFiles('#importzip', zip);
  await expect.poll(() => asked).toEqual([expect.stringMatching(/^2 of 3 files already exist/)]);
  expect(await readStored(page, '2026-W50.md')).toBe(report(50, 'Newer'));
});

test('a copy from browser storage leaves a file that cannot be read alone', async ({ page }) => {
  await stubFolderPicker(page);
  await page.goto('/');
  await writeStored(page, { '2026-W49.md': report(49), 'images/plot.png': 'old' }, OLD_BROWSER_STORAGE);
  await writeStored(page, { 'images/plot.png': 'new' });
  /* the one to be copied is read before */
  await failRead(page, 'plot.png', 1);
  page.on('dialog', d => d.accept());
  await page.click('#open-folder');
  await expect(status(page)).toHaveText(/kept the folder's own images\/plot\.png/);
  expect(await readStored(page, 'images/plot.png')).toBe('new');
});

test('decisions that cannot be read are not taken for none', async ({ page }) => {
  await openBoardWith(page, {
    '2026-W51.md': DRAFT, 'capture.txt': '2026-12-15 @alpha 2h bench\n',
  });
  await leaveOut(page, 'bench');
  await expect.poll(async () => JSON.parse(await readStored(page, SNAPSHOT)).decisions.ignore).toHaveLength(1);
  const kept = await readStored(page, SNAPSHOT);
  await page.addInitScript(() => {
    const original = FileSystemFileHandle.prototype.getFile;
    FileSystemFileHandle.prototype.getFile = async function () {
      if (this.name === '2026-W51.json') throw new DOMException('offline file', 'NotReadableError');
      return original.call(this);
    };
    window.readAgain = () => { FileSystemFileHandle.prototype.getFile = original; };
  });
  await reload(page);
  await page.click('#bmain');
  await expect(status(page)).toHaveText(/^The decisions about this Report cannot be read/);
  const asked = page.waitForEvent('dialog');
  await boardMenu(page, 'Refresh');
  await (await asked).dismiss();
  await page.evaluate(() => { window.readAgain(); dispatchEvent(new Event('focus')); });
  await expect(page.locator('#brecords')).toContainText('Left out');
  expect(await readStored(page, SNAPSHOT)).toBe(kept);
});

test('a folder whose Report cannot be read shows nothing of the last one', async ({ page }) => {
  await openWith(page, FILES);
  await writeStored(page, { '2026-W51.md': report(51, 'Gamma') }, 'other-folder');
  await page.evaluate(() => {
    window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('other-folder');
  });
  await failRead(page, '2026-W51.md');
  await boardMenu(page, 'Storage');
  await page.click('#st-folder');
  await expect(page.locator('#st-msg')).not.toHaveText('');
  await page.click('#st-close');
  await expect(page.locator('#bname')).toHaveText('No Report open');
  await expect(page.locator('#bstrip')).toBeEmpty();
  await expect(page.locator('#editor')).toHaveValue('');

  await page.click('#bname');
  await page.locator('#bweeks .bwopen', { hasText: 'Week 51' }).click();
  await expect(page.locator('#editor')).toHaveValue(report(51, 'Gamma'));
  expect(await readStored(page, '2026-W51.md')).toBe(report(51));
});
