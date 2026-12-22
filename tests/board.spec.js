/*
 * board.spec: the week board shows the open Report's time as blocks.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  blocks, openBoard, openBoardWith, openWith, readStored, remembered, strip, summaryJson,
} from './helpers.js';

const report = (week, names) => `---\nweek: ${week}\n---\n\n${names.map(n =>
  `## ${n} - _ days\nThis week:\n- Work on ${n}\n`).join('\n')}`;
/* 2026-W51: Mon 14 Dec to Sun 20 Dec 2026 */
const FILES = {
  '2026-W50.md': report(50, ['Others', 'Beta', 'Alpha']),
  '2026-W51.md': report(51, ['Alpha', 'Beta', 'Others']),
  'capture.txt': '2026-12-15 @alpha 2h bench bring-up\n2026-12-17 1h shelf order\n',
  '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
    commits: [
      { repo: 'alpha', date: '2026-12-15', hash: 'a1a1a1a', subject: 'Bring up the ADC' },
      { repo: 'beta', date: '2026-12-15', hash: 'b1b1b1b', subject: 'Fix the parser' },
      { repo: 'alpha', date: '2026-12-16', hash: 'a2a2a2a', subject: 'Tune the AGC' },
      { repo: 'stray', date: '2026-12-16', hash: 'c1c1c1c', subject: 'Try an idea' },
      { repo: 'beta', date: '2026-12-19', hash: 'b2b2b2b', subject: 'Fix it on Saturday' },
    ],
  }),
  '.weekly-report/associations.json': remembered({ alpha: 'Alpha', beta: 'Beta' }),
};
const project = (page, name) => page.locator('#bstrip .bp', { hasText: name });

test('the board stacks each day\'s time in the estimate\'s own figures', async ({ page }) => {
  await openBoardWith(page, FILES);
  await expect(page.locator('#bname')).toHaveText('Week 51');
  await expect(page.locator('#bhead')).toContainText('Mon 14 Dec 2026 to Sun 20 Dec 2026');
  await expect(page.locator('#bfolder')).toHaveText('granted-folder');

  /* Tue: 2h recorded, the other 6h shared by two; Wed: 8h shared by two */
  expect(await page.locator('.bcol').evaluateAll(all => all.map(c => c.dataset.date))).toEqual(
    ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19']);
  expect(await blocks(page, '2026-12-14')).toEqual([]);
  expect((await blocks(page, '2026-12-15')).map(b => b[0])).toEqual(['Alpha', 'Beta']);
  await expect(page.locator('.bcol[data-date="2026-12-15"] .bkt')).toHaveText([/5h$/, /3h$/]);
  await expect(page.locator('.bcol[data-date="2026-12-16"] .bkt')).toHaveText([/4h$/, /4h$/]);
  await expect(page.locator('.bcol[data-date="2026-12-16"] .bk.raw .bkn')).toHaveText('stray');
  await expect(page.locator('.bcol[data-date="2026-12-17"] .bk.raw .bkn')).toHaveText('shelf order');

  const heads = (await page.locator('#editor').inputValue()).match(/^## .*/gm);
  expect(heads).toEqual(['## Alpha - ~1.25 days', '## Beta - ~0.25 days', '## Others - ~0 days']);
  expect(await strip(page)).toEqual([['Alpha', '1.25'], ['Beta', '0.25'], ['Others', '0']]);
  await expect(page.locator('#btotal')).toHaveText('1.5 of 5 days');
});

test('a Project keeps its color wherever a Report lists it', async ({ page }) => {
  await openWith(page, FILES);
  await openBoard(page);
  const seen = {};
  for (const name of ['Alpha', 'Beta', 'Others']) {
    seen[name] = await project(page, name).evaluate(b => getComputedStyle(b).borderTopColor);
  }
  expect(new Set(Object.values(seen)).size).toBe(3);
  await page.selectOption('#file', '2026-W50.md');
  await expect(page.locator('#bname')).toHaveText('Week 50');
  for (const [name, color] of Object.entries(seen)) {
    await expect(project(page, name)).toHaveCSS('border-top-color', color);
  }
  await page.reload();
  await expect(page.locator('#board')).toBeVisible();
  for (const [name, color] of Object.entries(seen)) {
    await expect(project(page, name)).toHaveCSS('border-top-color', color);
  }
});

test('switching layouts leaves the Report as it was', async ({ page }) => {
  await openWith(page, FILES);
  await openBoard(page);
  await expect(page.locator('#outline')).toBeHidden();
  await page.click('#layout');
  await expect(page.locator('#board')).toBeHidden();
  await expect(page.locator('#outline')).toBeVisible();
  expect(await readStored(page, '2026-W51.md')).toBe(FILES['2026-W51.md']);
});
