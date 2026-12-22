/*
 * leave.spec: days off are entered on the week board and reported as leave.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  blocks, boardMenu, editor, field, openBoardWith, readStored, remembered, showText, strip, summaryJson,
} from './helpers.js';

const report = (week, others = 'Others', more = '') => `---\nweek: ${week}\n---\n\n## Alpha - _ days\nThis week:\n- Bench work\n
## ${others} - _ days\n- Weekly meeting\n${more}`;
const FILES = {
  '2026-W51.md': report(51),
  '2026-W44.md': report(44, 'Others', '- Family escort leave [2 days]\n- Catching up after annual leave\n'),
  'capture.txt': '2026-12-18 @alpha 4h bench test\n',
  '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
    commits: ['14', '15'].map(day =>
      ({ repo: 'alpha', date: `2026-12-${day}`, hash: `a${day}a${day}a`, subject: `Work ${day}` })),
  }),
  '.weekly-report/associations.json': remembered({ alpha: 'Alpha' }),
};
const free = (page, day) => page.locator(`.bcol[data-date="2026-12-${day}"] .bfree`);
const kind = (page, name) => page.locator('#bline [data-leave]', { hasText: name });
const text = page => editor(page).inputValue();

test('leave fills empty days, counts under Others and writes its line', async ({ page }) => {
  await openBoardWith(page, FILES);
  await free(page, '16').click();
  await free(page, '17').click();
  await expect(page.locator('#bline [data-leave]')).toHaveText(
    ['Family escort leave', 'Sick leave', 'Annual leave', 'Public holiday']);
  await kind(page, 'Sick leave').click();
  expect(await blocks(page, '2026-12-16')).toEqual([['Sick leave', '8h']]);
  expect(await strip(page)).toEqual([['Alpha', '2.5'], ['Others', '2']]);
  expect(await text(page)).toContain('- Weekly meeting\n- Sick leave [2 days]\n');
  await expect(page.locator('#btotal')).toHaveText('4.5 of 5 days');
  await expect(page.locator('#brecords')).not.toContainText('Sick leave');
  expect(await readStored(page, 'capture.txt')).not.toContain('leave');

  /* half a day beside recorded work is another kind and another line */
  await free(page, '18').click();
  await kind(page, 'Annual leave').click();
  expect(await blocks(page, '2026-12-18')).toEqual([['Alpha', '4h'], ['Annual leave', '4h']]);
  expect(await text(page)).toContain('- Sick leave [2 days]\n- Annual leave [0.5 days]\n');

  /* taking one day back changes its line, taking both removes it */
  const remove = async day => {
    await page.locator(`.bcol[data-date="2026-12-${day}"] .bk.away .bhit`).click();
    await page.locator('#bline button', { hasText: 'Remove the leave' }).click();
    await expect(free(page, day)).toBeVisible();
  };
  await remove('17');
  expect(await text(page)).toContain('- Sick leave [1 day]\n');
  await remove('16');
  expect(await text(page)).not.toContain('Sick leave');
  await page.keyboard.press('Control+z');
  expect(await text(page)).toContain('- Sick leave [1 day]\n');

  await boardMenu(page, 'Agent prompt');
  await expect(page.locator('#prompt-text')).toHaveValue(/## Evidence/);
  const prompt = await page.locator('#prompt-text').inputValue();
  expect(prompt.slice(prompt.indexOf('## Evidence'), prompt.indexOf('## Report format'))).not.toMatch(/leave/i);
});

test('a line the author reworded is left alone', async ({ page }) => {
  await openBoardWith(page, FILES);
  await free(page, '16').click();
  await kind(page, 'Sick leave').click();
  await field(page, 'text').fill('- Weekly meeting\n- Sick leave, with a doctor\'s note [1 day]');
  await free(page, '17').click();
  await kind(page, 'Sick leave').click();
  await expect.poll(() => strip(page)).toEqual([['Alpha', '2.5'], ['Others', '2']]);
  expect((await text(page)).match(/^- Sick.*/gm)).toEqual(['- Sick leave, with a doctor\'s note [1 day]']);
});

test('leave can be entered for days still to come', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-16T12:00:00Z'));
  await openBoardWith(page, { ...FILES, 'capture.txt': '' });
  await expect(page.locator('#btotal')).toHaveText('2 of 3 days so far');
  await free(page, '17').click();
  await free(page, '18').click();
  await expect(page.locator('#bwhat')).toHaveCount(0);
  await kind(page, 'Annual leave').click();
  expect(await text(page)).toContain('- Annual leave [2 days]\n');
  await expect(page.locator('#btotal')).toHaveText('4 of 5 days');
});

test('without Others the author chooses once where leave counts', async ({ page }) => {
  await openBoardWith(page, { ...FILES, '2026-W51.md': report(51, 'Department') });
  await free(page, '16').click();
  await kind(page, 'Sick leave').click();
  await expect(page.locator('#bline')).toContainText('Which Project does leave count under?');
  await page.locator('#bstrip .bp', { hasText: 'Department' }).click();
  expect(await text(page)).toContain('- Weekly meeting\n- Sick leave [1 day]\n');
  await free(page, '17').click();
  await kind(page, 'Sick leave').click();
  await expect.poll(() => text(page)).toContain('- Sick leave [2 days]\n');
});

const act = async (page, name, item) => {
  const tile = page.locator('#bstrip .bp', { hasText: name });
  await tile.hover();
  await tile.locator('.bpmore').click();
  await page.locator('#bmenu button', { hasText: item }).click();
};

test('leave stays with the Project it counts under when that is renamed', async ({ page }) => {
  await openBoardWith(page, FILES);
  await free(page, '16').click();
  await kind(page, 'Sick leave').click();
  await act(page, 'Others', 'Rename');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('General');
  await page.keyboard.press('Enter');
  await expect.poll(() => strip(page)).toEqual([['Alpha', '2.5'], ['General', '1']]);
  await page.locator('.bcol[data-date="2026-12-16"] .bk.away .bhit').click();
  await page.locator('#bline button', { hasText: 'Remove the leave' }).click();
  await expect(free(page, '16')).toBeVisible();
  expect(await text(page)).not.toContain('Sick leave');
  expect(await strip(page)).toEqual([['Alpha', '2.5'], ['General', '0']]);
});

test('removing the Project leave counts under says so and takes the leave along', async ({ page }) => {
  await openBoardWith(page, FILES);
  await free(page, '16').click();
  await free(page, '17').click();
  await kind(page, 'Sick leave').click();
  let asked = '';
  page.on('dialog', d => { asked = d.message(); d.accept(); });
  await act(page, 'Others', 'Remove');
  expect(asked).toContain('its text and the leave of 2 days');
  await expect(free(page, '16')).toBeVisible();
  await page.keyboard.press('Control+z');
  expect(await blocks(page, '2026-12-16')).toEqual([['Sick leave', '8h']]);
  expect(await text(page)).toContain('- Sick leave [2 days]\n');
});

test('leave without a Project to count under can still be removed', async ({ page }) => {
  await openBoardWith(page, FILES);
  await free(page, '16').click();
  await kind(page, 'Sick leave').click();
  await showText(page);
  await editor(page).fill((await text(page)).replace('## Others', '## General'));
  await page.locator('.bcol[data-date="2026-12-16"] .bk.away .bhit').click();
  await page.locator('#bline button', { hasText: 'Remove the leave' }).click();
  await expect(free(page, '16')).toBeVisible();
  await expect.poll(async () => JSON.parse(
    await readStored(page, '.weekly-report/snapshots/2026-W51.json')).decisions.leave).toEqual({});
});
