/*
 * place.spec: records without a Project are placed from the week board.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  block, denseWeek, editor, openBoardWith, readStored, strip, summaryJson,
} from './helpers.js';

const report = (week, more = '') => `---\nweek: ${week}\n---\n\n${['Alpha', 'Beta', 'Others'].map(n =>
  `## ${n} - _ days\nThis week:\n- Work on ${n}\n`).join('\n')}${more}`;
const commit = (repo, day, hash, subject) => ({ repo, date: `2026-12-${day}`, hash, subject });
const FILES = {
  '2026-W50.md': report(50), '2026-W51.md': report(51),
  'capture.txt': '2026-12-16 1h supplier call\n',
  '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
    commits: [
      commit('radio', '08', 'a0a0a0a', 'Start the driver'),
      commit('radio', '15', 'a1a1a1a', 'Bring up the ADC'), commit('radio', '16', 'a2a2a2a', 'Tune the AGC'),
      commit('radio', '17', 'a3a3a3a', 'Log the noise figure'), commit('tools', '15', 'b1b1b1b', 'Fix the parser'),
      commit('tools', '17', 'b2b2b2b', 'Add a sweep'), commit('tools', '18', 'b3b3b3b', 'Plot the sweep'),
    ],
  }),
};
const main = page => page.locator('#bmain');
const line = page => page.locator('#bline');
const project = (page, name) => page.locator('#bstrip .bp', { hasText: name });
const json = (page, path) => readStored(page, `.weekly-report/${path}`).then(JSON.parse).catch(() => null);

test('one answer files a whole repo, here and in the other Reports', async ({ page }) => {
  await openBoardWith(page, FILES);
  await expect(main(page)).toHaveText('Place 3 things');
  await main(page).click();
  await expect(line(page)).toContainText('Where does radio belong?');
  await expect(line(page)).toContainText('3 records');
  await project(page, 'Alpha').click();
  await expect(block(page, '17', 'Alpha')).toBeVisible();
  await expect(page.locator('.bk.raw .bkn', { hasText: 'radio' })).toHaveCount(0);
  /* the next question follows by itself */
  await expect(line(page)).toContainText('Where does tools belong?');
  await expect(main(page)).toHaveText('Place 2 things');
  await expect.poll(async () => (await json(page, 'associations.json'))?.repos).toEqual({ radio: 'Alpha' });
  await expect(editor(page)).toHaveValue(/## Alpha - ~2 days/);

  await page.selectOption('#file', '2026-W50.md');
  await expect(page.locator('#bname')).toHaveText('Week 50');
  await page.click('#brefresh');
  await expect(block(page, '08', 'Alpha')).toBeVisible();
});

test('a number key and a drop on the Project give the same answer as a click', async ({ page }) => {
  await openBoardWith(page, FILES);
  await main(page).click();
  await page.keyboard.press('1');
  await expect(block(page, '15', 'Alpha')).toBeVisible();

  await page.keyboard.press('Escape');
  const from = await block(page, '15', 'tools').boundingBox();
  const to = await project(page, 'Beta').boundingBox();
  await page.mouse.move(from.x + 30, from.y + 12);
  await page.mouse.down();
  await page.mouse.move(to.x + 60, to.y + 20, { steps: 6 });
  await expect(project(page, 'Beta')).toHaveClass(/hot/);
  await page.mouse.up();
  await expect(block(page, '18', 'Beta')).toBeVisible();
  await expect.poll(async () => (await json(page, 'associations.json'))?.repos).toEqual({ radio: 'Alpha', tools: 'Beta' });

  /* a note belongs to this Report only, and x leaves it out */
  await expect(line(page)).toContainText('Where does “supplier call” belong?');
  await page.keyboard.press('x');
  await expect(main(page)).toHaveText('Yes, that was my week');
  const left = page.locator('#brecords .bfold', { hasText: 'Left out' });
  await expect(left).toHaveText(/1 record/);
  await left.click();
  await page.locator('#brecords .bin .brec', { hasText: 'supplier call' }).locator('button').click();
  await expect(main(page)).toHaveText('Place 1 thing');
});

test('several places with a record or two are one question', async ({ page }) => {
  await openBoardWith(page, denseWeek());
  await expect(page.locator('.bcol[data-date="2026-12-14"] .bk.raw .bkn')).toHaveText('6 other places');
  await main(page).click();
  await expect(line(page)).toContainText('Where do these 7 belong?');
  await line(page).locator('button', { hasText: 'dotfiles' }).click();
  await expect(line(page)).toContainText('Where does dotfiles belong?');
  await page.keyboard.press('x');
  await expect(line(page)).toContainText('Where do these 6 belong?');
  await project(page, 'Others').click();
  await expect(main(page)).toHaveText('Yes, that was my week');
  await expect.poll(async () => Object.keys((await json(page, 'associations.json'))?.repos ?? {}).sort()).toEqual(
    ['adc-study', 'filter-ideas', 'gateway', 'lab-inventory', 'pin-map', 'radio', 'scratch', 'tools', 'usb-notes']);
});

test('one day\'s work and one record can go elsewhere without changing the rule', async ({ page }) => {
  await openBoardWith(page, FILES);
  await main(page).click();
  await page.keyboard.press('1');
  await page.keyboard.press('2');
  await page.keyboard.press('3');
  await expect(main(page)).toHaveText('Yes, that was my week');
  await block(page, '17', 'Alpha').click();
  await line(page).locator('select').selectOption('Others');
  await expect(block(page, '17', 'Others')).toBeVisible();
  await expect(block(page, '16', 'Alpha')).toBeVisible();

  await block(page, '15', 'Beta').click();
  const row = page.locator('#brecords .brec', { hasText: 'Fix the parser' });
  await row.locator('[data-more]').click();
  await page.locator('#bmenu button', { hasText: /^Alpha$/ }).click();
  await expect(block(page, '15', 'Beta')).toHaveCount(0);
  expect((await json(page, 'associations.json')).repos).toEqual({ radio: 'Alpha', tools: 'Beta' });

  /* two records of a day can be the same work */
  await block(page, '15', 'Alpha').click();
  await page.locator('#brecords .brec', { hasText: 'Fix the parser' }).locator('[data-more]').click();
  await page.locator('#bmenu button', { hasText: 'Bring up the ADC' }).click();
  await expect(page.locator('#brecords .brec', { hasText: 'Fix the parser' })).toContainText('counted once');
});

test('Undo takes back the records, the rule and the Days', async ({ page }) => {
  await openBoardWith(page, FILES);
  const before = await strip(page);
  await main(page).click();
  await page.keyboard.press('1');
  await expect(block(page, '15', 'Alpha')).toBeVisible();
  await expect(page.locator('#btoast')).toContainText('radio goes to Alpha from now on');
  await page.click('#btoast button');
  await expect(main(page)).toHaveText('Place 3 things');
  expect(await strip(page)).toEqual(before);
  await expect.poll(async () => (await json(page, 'associations.json'))?.repos).toEqual({});
  await page.keyboard.press('Control+Shift+z');
  await expect(block(page, '15', 'Alpha')).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(block(page, '15', 'Alpha')).toHaveCount(0);
});
