/*
 * missing.spec: New week catches up Missing weeks one at a time, oldest first.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { openWith, readStored } from './helpers.js';

const report = (week, project) =>
  `---\nweek: ${week}\nproductivity: steady\n---\n\n## ${project} - 5 days\n` +
  'This week:\n- Did the work\n\nStatus:\n- Going\n';

/* Thursday of ISO week 44, 2026: week 44 is the suggested week */
const THU_W44 = new Date('2026-10-29T09:00:00Z');

const button = page => page.locator('#new');
const rows = page => page.locator('#wk-missing button');
const first = page => page.locator('#wk-first');
const create = page => page.locator('#wk-create');

const GAP = {
  '2026-W36.md': report(36, 'Alpha receiver'),
  '2026-W37.md': report(37, 'Alpha receiver'),
  '2026-W38.md': report(38, 'Alpha receiver'),
  '2026-W39.md': report(39, 'Alpha receiver'),
  '2026-W42.md': report(42, 'Gamma docs'),
};

test('the button counts Missing weeks and the dialog lists them oldest first', async ({ page }) => {
  await page.clock.setFixedTime(THU_W44);
  await openWith(page, GAP);
  await expect(button(page)).toHaveText('New week · 3 missing');
  await button(page).click();
  await expect(rows(page)).toHaveText([
    'Week 40 · Mon 28 Sep 2026 to Sun 4 Oct 2026',
    'Week 41 · Mon 5 Oct 2026 to Sun 11 Oct 2026',
    'Week 43 · Mon 19 Oct 2026 to Sun 25 Oct 2026',
  ]);
  await expect(first(page)).toHaveValue('40');
  await rows(page).nth(2).click();
  await expect(first(page)).toHaveValue('43');
  await expect(page.locator('#wk-dates')).toHaveText('Mon 19 Oct 2026 to Sun 25 Oct 2026');
});

test('catching up starts each week from the Report just written', async ({ page }) => {
  await page.clock.setFixedTime(THU_W44);
  await openWith(page, GAP);
  for (const [week, from] of [['40', 'Alpha receiver'], ['41', 'Alpha receiver'],
    ['43', 'Gamma docs']]) {
    await button(page).click();
    await expect(first(page)).toHaveValue(week);
    await create(page).click();
    await expect(page.locator('#file')).toHaveValue(`2026-W${week}.md`);
    expect(await readStored(page, `2026-W${week}.md`)).toContain(`## ${from} - _ days`);
  }
  await expect(button(page)).toHaveText('New week');
  await button(page).click();
  await expect(rows(page)).toHaveCount(0);
  await expect(first(page)).toHaveValue('44');
});

test('only the 8 weeks before the suggested week can be missing', async ({ page }) => {
  await page.clock.setFixedTime(THU_W44);
  await openWith(page, { '2026-W20.md': report(20, 'Alpha receiver') });
  await expect(button(page)).toHaveText('New week · 8 missing');
  await button(page).click();
  await expect(rows(page)).toHaveCount(8);
  await expect(rows(page).first()).toHaveText(/^Week 36 /);
  await expect(rows(page).last()).toHaveText(/^Week 43 /);
});

test('early January lists the previous ISO week-year in order', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-07T09:00:00Z'));
  await openWith(page, { '2026-W46-50.md': report('46, 47, 48, 49 & 50', 'Alpha receiver') });
  await button(page).click();
  await expect(rows(page)).toHaveText([
    'Week 51 · Mon 14 Dec 2026 to Sun 20 Dec 2026',
    'Week 52 · Mon 21 Dec 2026 to Sun 27 Dec 2026',
    'Week 53 · Mon 28 Dec 2026 to Sun 3 Jan 2027',
  ]);
  await expect(page.locator('#wk-year')).toHaveValue('2026');
  await expect(first(page)).toHaveValue('51');
});

test('a copy leaves its week missing; an overlapping Report does not', async ({ page }) => {
  await page.clock.setFixedTime(THU_W44);
  await openWith(page, {
    ...GAP,
    '2026-W40-41.md': report('40 & 41', 'Alpha receiver'),
    '2026-W41.md': report(41, 'Alpha receiver'),
    '2026-W43 (1).md': report(43, 'Gamma docs'),
  });
  await expect(button(page)).toHaveText('New week · 1 missing');
  await button(page).click();
  await expect(rows(page)).toHaveText(['Week 43 · Mon 19 Oct 2026 to Sun 25 Oct 2026']);
});

test('New week creates one week; a multi-week Report still covers and seeds', async ({ page }) => {
  await page.clock.setFixedTime(THU_W44);
  await openWith(page, { '2026-W36-43.md': report('36 to 43', 'Alpha receiver') });
  await expect(button(page)).toHaveText('New week');
  await button(page).click();
  await expect(page.locator('#wk-count')).toHaveCount(0);
  await expect(first(page)).toHaveValue('44');
  await create(page).click();
  await expect(page.locator('#file')).toHaveValue('2026-W44.md');
  const text = await readStored(page, '2026-W44.md');
  expect(text).toMatch(/^---\nweek: 44\n/);
  expect(text).toContain('## Alpha receiver - _ days');
});

const leave = page => page.locator('#wk-leave');
const cover = page => page.locator('#wk-cover');

test('Leave marks a Missing week and Unmark removes only its line', async ({ page }) => {
  await page.clock.setFixedTime(THU_W44);
  await openWith(page, { ...GAP, 'leave.txt': '# trip\n2026-W30\n' });
  await button(page).click();
  await rows(page).nth(1).click();
  await expect(leave(page)).toHaveText('Leave');
  await leave(page).click();
  await expect(button(page)).toHaveText('New week · 2 missing');
  await expect(rows(page)).toHaveText([/^Week 40 /, /^Week 43 /]);
  expect(await readStored(page, 'leave.txt')).toBe('# trip\n2026-W30\n2026-W41\n');
  await expect(cover(page)).toContainText('Week 41 is a Leave week: no Report is due');
  await expect(leave(page)).toHaveText('Unmark');
  await leave(page).click();
  await expect(button(page)).toHaveText('New week · 3 missing');
  expect(await readStored(page, 'leave.txt')).toBe('# trip\n2026-W30\n');
});

test('a future week can be marked as a Leave week', async ({ page }) => {
  await page.clock.setFixedTime(THU_W44);
  await openWith(page, GAP);
  await button(page).click();
  await first(page).fill('47');
  await leave(page).click();
  await expect(leave(page)).toHaveText('Unmark');
  expect(await readStored(page, 'leave.txt')).toBe('2026-W47\n');
  await first(page).fill('46');
  await first(page).fill('47');
  await expect(cover(page)).toContainText('Week 47 is a Leave week: no Report is due');
});

test('a Report for a marked week covers it and the mark stays', async ({ page }) => {
  await page.clock.setFixedTime(THU_W44);
  await openWith(page, { ...GAP, 'leave.txt': '2026-W43\n' });
  await expect(button(page)).toHaveText('New week · 2 missing');
  await button(page).click();
  await first(page).fill('42');
  await expect(leave(page)).toBeHidden();
  await first(page).fill('43');
  await create(page).click();
  await expect(page.locator('#file')).toHaveValue('2026-W43.md');
  expect(await readStored(page, 'leave.txt')).toBe('2026-W43\n');
  await button(page).click();
  await first(page).fill('43');
  await expect(leave(page)).toBeHidden();
  await expect(page.locator('#wk-cover .wkopen code')).toHaveText(['2026-W43.md']);
});

test('a line that is not an ISO week is reported and ignored', async ({ page }) => {
  await page.clock.setFixedTime(THU_W44);
  await openWith(page, { ...GAP, 'leave.txt': '2026-W41\nweek 43\n\n' });
  await expect(button(page)).toHaveText('New week · 2 missing');
  await button(page).click();
  await expect(rows(page)).toHaveText([/^Week 40 /, /^Week 43 /]);
  await expect(page.locator('#wk-missing'))
    .toContainText('leave.txt: "week 43" is not an ISO week like 2026-W41, so it is ignored');
});

test('the format\'s Leave file example marks its weeks', async ({ page }) => {
  const format = await readFile(new URL('../REPORT-FORMAT.md', import.meta.url), 'utf8');
  const example = format.match(/### Leave file\n\n```text\n([\s\S]*?)```/)[1];
  await page.clock.setFixedTime(new Date('2026-08-20T09:00:00Z'));
  await openWith(page, {
    '2026-W26-30.md': report('26, 27, 28, 29 & 30', 'Alpha receiver'),
    '2026-W33.md': report(33, 'Alpha receiver'),
    'leave.txt': example,
  });
  await expect(button(page)).toHaveText('New week');
});

test('zip export carries the Leave file', async ({ page }) => {
  await openWith(page, { ...GAP, 'leave.txt': '2026-W41\n' });
  await page.click('#storage');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#st-export')]);
  const zip = await readFile(await dl.path());
  expect(zip.includes('weekly-reports/leave.txt')).toBe(true);
  expect(zip.includes('2026-W41\n')).toBe(true);
});
