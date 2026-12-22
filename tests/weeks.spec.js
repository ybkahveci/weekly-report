/*
 * weeks.spec: the board's header, its list of weeks and its menu.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import { boardMenu, listStored, openBoard, openWith, readStored, summaryJson, writeStored } from './helpers.js';

const report = week => `---\nweek: ${week}\n---\n\n## Alpha - 5 days\nThis week:\n- Work of ${week}\n`;
/* Tuesday of W52: W51 is due and there, W49 and W47 are missing */
const FILES = {
  ...Object.fromEntries(['44', '45', '46', '48', '50', '51'].map(w => [`2026-W${w}.md`, report(w)])),
  '2026-W50 (1).md': report(50), 'notes.md': '# Notes\n', 'leave.txt': '2026-W43\n',
};
const name = page => page.locator('#bname');
const list = page => page.locator('#bweeks');
const row = (page, text) => list(page).locator('.bwrow', { hasText: text });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-22T09:00:00Z'));
  await openWith(page, FILES);
  await openBoard(page);
});

test('the arrows step through the periods and stop at the ends', async ({ page }) => {
  await expect(page.locator('body > header')).toBeHidden();
  await expect(name(page)).toHaveText('Week 51');
  await expect(page.locator('#bnext')).toBeDisabled();
  for (const w of ['50', '48', '46', '45', '44']) {
    await page.click('#bprev');
    await expect(name(page)).toHaveText(`Week ${w}`);
  }
  await expect(page.locator('#bprev')).toBeDisabled();
  await page.click('#bnext');
  await expect(name(page)).toHaveText('Week 45');
  await expect(page.locator('#editor')).toHaveValue(/Work of 45/);
});

test('the list holds Reports, missing weeks and what is not a Report', async ({ page }) => {
  await expect(page.locator('#bmissing')).toHaveText('2 missing');
  await name(page).click();
  await expect(row(page, 'Week 51')).toHaveClass(/on/);
  await expect(row(page, 'Week 49')).toContainText('30 Nov to 6 Dec 2026');
  await expect(row(page, '2026-W50 (1).md')).toContainText('not a Report: looks like a copy of 2026-W50.md');
  await expect(row(page, 'notes.md')).toContainText('not a Report');

  await row(page, 'Week 49').locator('button', { hasText: 'Leave' }).click();
  await expect(row(page, 'Week 49')).toHaveCount(0);
  await expect(page.locator('#bmissing')).toHaveText('1 missing');
  expect(await readStored(page, 'leave.txt')).toBe('2026-W43\n2026-W49\n');

  await row(page, 'Week 47').locator('button', { hasText: 'Create' }).click();
  await expect(name(page)).toHaveText('Week 47');
  await expect(page.locator('#bmissing')).toBeHidden();
  expect(await listStored(page)).toContain('2026-W47.md');

  await name(page).click();
  await row(page, 'Week 45').locator('.bwopen').click();
  await expect(name(page)).toHaveText('Week 45');
  await expect(list(page)).toBeHidden();
  page.on('dialog', d => d.accept('2026-W43.md'));
  await name(page).click();
  await list(page).locator('button', { hasText: 'Rename' }).click();
  await expect(name(page)).toHaveText('Week 43');

  await name(page).click();
  await list(page).locator('button', { hasText: 'New week' }).click();
  await expect(page.locator('#weekview')).toHaveClass(/open/);
});

test('every action of the old header is in the menu', async ({ page }) => {
  for (const [item, dialog] of [['History', '#histview'], ['Settings', '#setview'], ['Storage', '#storeview'],
    ['Agent prompt', '#promptview'], ['Keyboard shortcuts', '#helpview']]) {
    await boardMenu(page, item);
    await expect(page.locator(dialog)).toHaveClass(/open/);
    await page.keyboard.press('Escape');
    await expect(page.locator(dialog)).not.toHaveClass(/open/);
  }
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme ?? 'auto');
  await boardMenu(page, 'Theme');
  expect(await theme()).not.toBe('auto');
  await boardMenu(page, 'Earlier layout');
  await expect(page.locator('#board')).toBeHidden();
  await expect(page.locator('body > header')).toBeVisible();
});

test('Refresh says what it read and where the records come from', async ({ page }) => {
  await page.click('#bfold');
  await expect(page.locator('#bread')).toHaveText('Records not read yet: read them');
  await writeStored(page, {
    'capture.txt': '2026-12-15 @alpha 2h bench test\nno date here\n',
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', { written: '2026-12-22T08:50:00+00:00' }),
  });
  await page.click('#bread');
  await expect(page.locator('#status')).toHaveText('Evidence refreshed: 1 record');
  await expect(page.locator('#status')).toBeVisible();
  await expect(page.locator('#bread')).toHaveText('Records read Tue 22 Dec 09:00 · 1 notice');
  await page.click('#bread');
  await expect(page.locator('#bmenu')).toContainText('capture.txt · changed');
  await expect(page.locator('#bmenu')).toContainText('pc1 · written Tue 22 Dec 08:50');
  await expect(page.locator('#bmenu')).toContainText('capture.txt line 2 has no readable date');
  await page.keyboard.press('Escape');

  await writeStored(page, { 'capture.txt': '2026-12-15 @alpha 2h bench test\n2026-12-16 @alpha 1h more\n' });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('#evnew')).toBeVisible();
  await boardMenu(page, 'Refresh');
  await expect(page.locator('#status')).toHaveText('Evidence refreshed: 2 records');
});
