/*
 * note.spec: empty time on the week board takes a typed note.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  block, blocks, editor, openBoardWith, readStored, refreshBoard, remembered, strip, summaryJson,
  writeStored,
} from './helpers.js';

const REPORT = `---\nweek: 51\n---\n\n## Alpha receiver - _ days\nThis week:\n- \n\nStatus:\n- Ongoing\n
## Beta - _ days\nThis week:\n- Work on Beta\n\n## Others - _ days\n- Weekly meeting\n`;
const CAPTURE = '2026-12-14 @beta 2h bench test\n';
const FILES = {
  '2026-W51.md': REPORT, 'capture.txt': CAPTURE,
  '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
    commits: [{ repo: 'alpha', date: '2026-12-15', hash: 'a1a1a1a', subject: 'Bring up the ADC' }],
  }),
  '.weekly-report/associations.json': remembered({ alpha: 'Alpha receiver' }),
};
const free = (page, day) => page.locator(`.bcol[data-date="2026-12-${day}"] .bfree`);
const capture = page => readStored(page, 'capture.txt');
const project = (page, name) => page.locator('#bstrip .bp', { hasText: name });

test.beforeEach(async ({ page }) => { await openBoardWith(page, FILES); });

test('a typed note becomes a Capture entry, a block and a bullet', async ({ page }) => {
  await free(page, '16').click();
  await expect(page.locator('#bwhat')).toBeFocused();
  await page.keyboard.type('1h30m planning meeting');
  await page.keyboard.press('Enter');
  await expect(block(page, '16', 'Others')).toContainText('planning meeting');
  expect(await blocks(page, '2026-12-16')).toEqual([['Others', '1h30m']]);
  await expect(free(page, '16')).toHaveText(/^6h30m empty/);
  expect(await capture(page)).toBe(`${CAPTURE}2026-12-16 @others 1h30m planning meeting\n`);
  await expect(editor(page)).toHaveValue(/## Others - ~0.25 days\n- Weekly meeting\n- planning meeting\n$/);

  /* a Project's name and no duration: all the empty time goes there */
  await free(page, '17').click();
  await page.keyboard.type('Field test');
  await project(page, 'Alpha receiver').click();
  await expect(block(page, '17', 'Alpha receiver')).toContainText('Field test');
  expect(await capture(page)).toContain('2026-12-17 @alphareceiver 8h Field test\n');
  await expect(editor(page)).toHaveValue(/This week:\n- Field test\n\nStatus:/);

  /* reading the file again adds nothing */
  await refreshBoard(page);
  await expect(page.locator('#status')).toHaveText('Evidence refreshed: 4 records');
  expect(await blocks(page, '2026-12-16')).toEqual([['Others', '1h30m']]);
  expect(await blocks(page, '2026-12-17')).toEqual([['Alpha receiver', '8h']]);
});

test('a line capture added meanwhile stays, and Undo takes back only the note', async ({ page }) => {
  await writeStored(page, { 'capture.txt': `${CAPTURE}2026-12-18 @beta 1h from the terminal` });
  await free(page, '16').click();
  await page.keyboard.type('@beta 1h supplier call');
  await page.keyboard.press('Enter');
  await expect(block(page, '16', 'Beta')).toBeVisible();
  expect(await capture(page)).toBe(
    `${CAPTURE}2026-12-18 @beta 1h from the terminal\n2026-12-16 @beta 1h supplier call\n`);
  await page.click('#btoast button');
  await expect(block(page, '16', 'Beta')).toHaveCount(0);
  await expect.poll(() => capture(page)).toBe(`${CAPTURE}2026-12-18 @beta 1h from the terminal\n`);
  await expect(editor(page)).not.toHaveValue(/supplier call/);
});

test('removing a note restores the file, the text and the empty time', async ({ page }) => {
  const before = await editor(page).inputValue();
  await free(page, '16').click();
  await page.keyboard.type('Planning');
  await page.keyboard.press('Enter');
  await block(page, '16', 'Others').click();
  await page.locator('#bline button', { hasText: 'Remove the note' }).click();
  await expect(free(page, '16')).toHaveText(/^8h empty/);
  await expect(editor(page)).toHaveValue(before);
  expect(await capture(page)).toBe(CAPTURE);

  /* gone from the file already: nothing changes */
  await free(page, '16').click();
  await page.keyboard.type('Planning');
  await page.keyboard.press('Enter');
  await expect(block(page, '16', 'Others')).toBeVisible();
  await writeStored(page, { 'capture.txt': CAPTURE });
  await block(page, '16', 'Others').click();
  await page.locator('#bline button', { hasText: 'Remove the note' }).click();
  await expect(page.locator('#status')).toHaveText(/no longer in capture\.txt/);
  await expect(block(page, '16', 'Others')).toBeVisible();
});

test('several empty days take one note, and a Project alone takes the time', async ({ page }) => {
  await free(page, '16').click();
  await free(page, '17').click();
  await expect(page.locator('#bline')).toContainText('Wed 16, Thu 17');
  await page.keyboard.type('Training');
  await page.locator('#bline button', { hasText: /^4h$/ }).click();
  await expect(page.locator('#bwhat')).toHaveValue('Training');
  await page.locator('#bwhat').press('Enter');
  await expect(block(page, '17', 'Others')).toBeVisible();
  expect(await blocks(page, '2026-12-16')).toEqual([['Others', '4h']]);
  expect(await capture(page)).toBe(
    `${CAPTURE}2026-12-16 @others 4h Training\n2026-12-17 @others 4h Training\n`);
  expect((await editor(page).inputValue()).match(/- Training/g)).toHaveLength(1);

  await free(page, '18').click();
  await project(page, 'Beta').click();
  await expect(block(page, '18', 'Beta')).toBeVisible();
  expect(await blocks(page, '2026-12-18')).toEqual([['Beta', '8h']]);
  expect(await capture(page)).not.toContain('2026-12-18');
  expect((await strip(page))[1]).toEqual(['Beta', '1.25']);
});
