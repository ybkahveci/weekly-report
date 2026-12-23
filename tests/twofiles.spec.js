/*
 * twofiles.spec: the Report and the Backlog stay in step while writes are
 * slow or fail, while the author goes on typing, and when files change
 * outside the editor.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import { field, writeStored } from './helpers.js';
import { REPORT, backlog, files, finish, moveUp, open, plan, putOff, report, status, upcoming } from './plans.js';

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T09:30:00Z'));
});

test('a new heading is not written into an open code block', async ({ page }) => {
  const file = '## Others\n\n- Order shelves\n```\nmake\n';
  await open(page, { 'backlog.md': file });
  await putOff(page, 'Book the range');
  await expect(status(page)).toHaveText('Not moved: a code block in backlog.md is not closed');
  await expect(upcoming(page)).toHaveValue(/Book the range/);
  expect(await files(page)).toEqual([report(), file]);
});

test('Undo leaves an entry that only became a heading', async ({ page }) => {
  await open(page, { 'backlog.md': plan('- Field test:') });
  await putOff(page, 'Book the range');
  await expect(backlog(page)).toHaveValue('- Field test:\n    - Book the range');
  const [, file] = await files(page);
  await writeStored(page, { 'backlog.md': `${file}\n## Beta\n- By hand\n` });
  await page.keyboard.press('Control+z');
  await expect(upcoming(page)).toHaveValue(/Book the range/);
  expect((await files(page))[1]).toBe(`${plan('- Field test:')}\n## Beta\n- By hand\n`);
});

test('a line that reads like a section label stays with its entry', async ({ page }) => {
  await open(page, { 'backlog.md': plan('- Second prototype\n  Status: waits for parts\n- Paint it\n  Upcoming: red') });
  await moveUp(page, 'Second prototype');
  await expect(upcoming(page)).toHaveValue(/- Second prototype\n {2}- Status: waits for parts$/);
  await finish(page, 'backlog', 'Paint it');
  await expect(field(page, 'this week')).toHaveValue('- Bench work\n- Paint it\n  - Upcoming: red');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(backlog(page)).toHaveValue('- Second prototype\n  Status: waits for parts\n- Paint it\n  Upcoming: red');
});

test('a finished line is kept although This week has nearly the same', async ({ page }) => {
  await open(page, { [REPORT]: report().replace('Bench work', 'Test can'), 'backlog.md': plan('- Test CAN') });
  await finish(page, 'backlog', 'Test CAN');
  await expect(field(page, 'this week')).toHaveValue('- Test can\n- Test CAN');
});
