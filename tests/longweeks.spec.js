/*
 * longweeks.spec: a Report of several weeks on the week board.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  block, blocks, editor, openBoardWith, readStored, reload, remembered, strip, summaryJson,
} from './helpers.js';

const commit = (repo, day, hash) => ({ repo, date: `2026-12-${day}`, hash, subject: `Work ${hash}` });
const FILES = {
  '2026-W50-51.md': `---\nweek: 50 & 51\n---\n\n${['Alpha', 'Beta', 'Others'].map(n =>
    `## ${n} - _ days\nThis week:\n- Work on ${n}\n`).join('\n')}`,
  '.weekly-report/evidence/pc1.json': summaryJson('pc1', { commits: [
    commit('alpha', '07', 'a1a1a1a'), commit('alpha', '08', 'a2a2a2a'), commit('beta', '08', 'b1b1b1b'),
    commit('beta', '15', 'b2b2b2b'), commit('stray', '16', 'c1c1c1c'), commit('stray', '17', 'c2c2c2c'),
    commit('stray', '18', 'c3c3c3c')] }),
  '.weekly-report/associations.json': remembered({ alpha: 'Alpha', beta: 'Beta' }),
};
const week = (page, n) => page.locator('#bspan button', { hasText: `Week ${n}` });
const dates = page => page.locator('.bcol').evaluateAll(all => all.map(c => c.dataset.date.slice(8)));

test('one week shows at a time, and the figures cover both', async ({ page }) => {
  await openBoardWith(page, FILES);
  await expect(page.locator('#bname')).toHaveText('Weeks 50 & 51');
  expect(await dates(page)).toEqual(['07', '08', '09', '10', '11']);
  await expect(page.locator('#btotal')).toHaveText('3 of 10 days');
  expect(await strip(page)).toEqual([['Alpha', '1.5'], ['Beta', '1.5'], ['Others', '0']]);
  await expect(week(page, 51)).toHaveText('Week 51 · 3 open');
  await expect(week(page, 50)).toHaveText('Week 50');
  await week(page, 51).click();
  expect(await dates(page)).toEqual(['14', '15', '16', '17', '18']);

  /* the question about the other week brings that week up */
  await week(page, 50).click();
  await page.click('#bmain');
  expect(await dates(page)).toEqual(['14', '15', '16', '17', '18']);
  await page.keyboard.press('3');
  await expect(block(page, '17', 'Others')).toBeVisible();
  await expect(week(page, 51)).toHaveText('Week 51');
  expect(await strip(page)).toEqual([['Alpha', '1.5'], ['Beta', '1.5'], ['Others', '3']]);
});

test('what is set in the second week stays, and one press confirms both', async ({ page }) => {
  await openBoardWith(page, FILES);
  await week(page, 51).click();
  await page.locator('.bfree[data-free="2026-12-14"]').click();
  await page.locator('#bline [data-leave]', { hasText: 'Sick leave' }).click();
  await block(page, '15', 'Beta').click();
  for (let i = 0; i < 4; i++) await page.keyboard.press('-');
  await page.locator('.bfree[data-free="2026-12-15"]').click();
  await page.keyboard.type('Planning');
  await page.keyboard.press('Enter');
  await expect(block(page, '15', 'Others')).toBeVisible();
  await week(page, 50).click();
  await week(page, 51).click();
  const seen = [['Beta', '7h'], ['Others', '1h']];
  expect(await blocks(page, '2026-12-15')).toEqual(seen);
  await expect.poll(() => readStored(page, '2026-W50-51.md')).toContain('- Planning');
  await expect.poll(async () => JSON.parse(await readStored(page, '.weekly-report/snapshots/2026-W50-51.json')).decisions.time)
    .toEqual({ '2026-12-15': { Beta: 420 } });
  await reload(page);
  await expect(week(page, 51)).toBeVisible();
  await week(page, 51).click();
  expect(await blocks(page, '2026-12-14')).toEqual([['Sick leave', '8h']]);
  expect(await blocks(page, '2026-12-15')).toEqual(seen);
  /* 12h, 11h and 9h are 16 quarters: the tie for the last one goes by Report order */
  await page.click('#bconfirm');
  expect((await editor(page).inputValue()).match(/^## .*/gm)).toEqual(
    ['## Alpha - 1.5 days', '## Beta - 1.5 days', '## Others - 1 day']);
  await expect(page.locator('#bband span')).toHaveCount(10);
});
