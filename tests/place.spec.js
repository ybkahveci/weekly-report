/*
 * place.spec: records without a Project are placed from the week board.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  answer, block, blocks, denseWeek, editor, openBoardWith, openDays, openWeek, place, readStored, refreshBoard, strip,
  summaryJson,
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

const view = page => page.locator('#placeview');
const rows = page => view(page).locator('.place');
const pressed = (page, name) => place(page, name).locator('[aria-pressed="true"]');
const done = page => view(page).locator('button', { hasText: 'Done' });

test('every place is asked about in one window, with what it holds and its answers', async ({ page }) => {
  await openBoardWith(page, FILES);
  await expect(main(page)).toHaveText('Place 3 things');
  await main(page).click();
  await expect(rows(page).locator('.pname')).toHaveText(['radio', 'tools', 'supplier call']);
  await expect(place(page, 'radio')).toContainText('3 commits');
  await expect(place(page, 'radio')).toContainText('Bring up the ADC · Tune the AGC · Log the noise figure');
  await expect(place(page, 'radio').locator('.hnames button')).toHaveText([/Alpha$/, /Beta$/, /Others$/, 'Never track']);
  await expect(place(page, 'supplier call').locator('.hnames button').last()).toHaveText('Leave it out');

  await answer(page, 'radio', 'Alpha');
  await expect(pressed(page, 'radio')).toHaveText(/Alpha$/);
  await expect(rows(page)).toHaveCount(3);
  await expect.poll(async () => (await json(page, 'associations.json'))?.repos).toEqual({ radio: 'Alpha' });
  /* an answer can be given again while the window is there */
  await answer(page, 'radio', 'Never track');
  await expect(pressed(page, 'radio')).toHaveText('Never track');
  await answer(page, 'radio', 'Alpha');
  await answer(page, 'tools', 'Beta');
  await answer(page, 'supplier call', 'Leave it out');
  await expect(pressed(page, 'supplier call')).toHaveText('Leave it out');
  await answer(page, 'supplier call', 'Others');
  await expect(pressed(page, 'supplier call')).toHaveText(/Others$/);
  await expect(done(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(view(page)).toBeHidden();
  await expect(main(page)).toBeFocused();
  await expect(main(page)).toHaveText('Yes, that was my week');
  await expect(block(page, '17', 'Alpha')).toBeVisible();
  await expect(block(page, '16', 'Others')).toBeVisible();
  await expect(editor(page)).toHaveValue(/## Alpha - ~2 days/);

  /* a repo's answer holds in the other Reports */
  await openWeek(page, 50);
  await refreshBoard(page);
  await expect(block(page, '08', 'Alpha')).toBeVisible();
});

test('merges do not stand for what a repo holds', async ({ page }) => {
  await openBoardWith(page, {
    '2026-W51.md': report(51), '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
      commits: [commit('radio', '15', 'a1a1a1a', 'Merge branch bench'), commit('radio', '16', 'a2a2a2a', 'Tune the AGC')],
    }),
  });
  await main(page).click();
  await expect(place(page, 'radio').locator('.pwhat')).toHaveText('Tune the AGC · Merge branch bench');
});

test('the keyboard answers from the first open place to the last', async ({ page }) => {
  await openBoardWith(page, FILES);
  await main(page).click();
  await expect(place(page, 'radio')).toBeFocused();
  await page.keyboard.press('1');
  await expect(pressed(page, 'radio')).toHaveText(/Alpha$/);
  await expect(place(page, 'tools')).toBeFocused();
  await page.keyboard.press('x');
  await expect(pressed(page, 'tools')).toHaveText('Never track');
  await page.keyboard.press('Control+z');
  await expect(pressed(page, 'tools')).toHaveCount(0);
  await expect(place(page, 'tools')).toBeFocused();
  await page.keyboard.press('2');
  await expect(place(page, 'supplier call')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(view(page)).toBeHidden();
  await expect(main(page)).toHaveText('Place 1 thing');
  await expect(main(page)).toBeFocused();
});

test('a note on its day opens its question or is dropped on a Project', async ({ page }) => {
  await openBoardWith(page, { ...FILES, 'capture.txt': '2026-12-16 supplier call\n' });
  await block(page, '16', 'supplier call').click();
  await expect(place(page, 'supplier call')).toBeFocused();
  await page.keyboard.press('Escape');
  const from = await block(page, '16', 'supplier call').boundingBox();
  const to = await project(page, 'Beta').boundingBox();
  await page.mouse.move(from.x + 30, from.y + 12);
  await page.mouse.down();
  await page.mouse.move(to.x + 60, to.y + 20, { steps: 6 });
  await expect(project(page, 'Beta')).toHaveClass(/hot/);
  await page.mouse.up();
  await expect(block(page, '16', 'Beta')).toBeVisible();
  await expect(main(page)).toHaveText('Place 2 things');
});

test('a note left out is listed with what is left out', async ({ page }) => {
  await openBoardWith(page, FILES);
  await main(page).click();
  await answer(page, 'supplier call', 'Leave it out');
  await done(page).click();
  const left = page.locator('#brecords .bfold', { hasText: 'Left out' });
  await expect(left).toHaveText(/1 record/);
  await left.click();
  await page.locator('#brecords .bin .brec', { hasText: 'supplier call' }).locator('button').click();
  await expect(main(page)).toHaveText('Place 3 things');
});

test('places without a Project are one line under the week and take no time', async ({ page }) => {
  await openBoardWith(page, denseWeek());
  const open = line(page).locator('[data-places]');
  await expect(open).toHaveText('7 places without a Project: not counted');
  await expect(page.locator('.bk.raw')).toHaveCount(0);
  /* a session is all of Monday that has no Project here, so the three others share it */
  expect(await blocks(page, '2026-12-14')).toEqual([['Alpha receiver', '1h'], ['Alpha receiver', '≈2h15m'],
    ['Long range telemetry gateway firmware', '≈2h15m'], ['Beta tooling', '≈2h15m']]);

  await open.click();
  await expect(rows(page)).toHaveCount(7);
  await answer(page, 'dotfiles', 'Others');
  await view(page).locator('button', { hasText: 'Never track the other 6' }).click();
  await expect(view(page).locator('button', { hasText: 'Never track the other' })).toBeHidden();
  await done(page).click();
  await expect(main(page)).toHaveText('Yes, that was my week');
  await expect(open).toHaveCount(0);
  await expect.poll(async () => (await json(page, 'associations.json'))?.repos).toMatchObject({
    dotfiles: 'Others', 'pin-map': null, 'adc-study': null, 'filter-ideas': null, 'lab-inventory': null, scratch: null, 'usb-notes': null,
  });
  await page.keyboard.press('Control+z');
  await expect(open).toHaveText('6 places without a Project: not counted');
});

test('one day\'s work and one record can go elsewhere without changing the rule', async ({ page }) => {
  await openBoardWith(page, FILES);
  await main(page).click();
  await page.keyboard.press('1');
  await page.keyboard.press('2');
  await page.keyboard.press('3');
  await page.keyboard.press('Escape');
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
  await expect.poll(async () => (await json(page, 'associations.json'))?.repos).toEqual({ radio: 'Alpha', tools: 'Beta' });

  /* two records of a day can be the same work */
  await block(page, '15', 'Alpha').click();
  await openDays(page);
  await page.locator('#brecords .brec', { hasText: 'Fix the parser' }).locator('[data-more]').click();
  await page.locator('#bmenu button', { hasText: 'Bring up the ADC' }).click();
  await expect(page.locator('#brecords .brec', { hasText: 'Fix the parser' })).toContainText('counted once');
});

test('the records of a place are listed on request, and one can go elsewhere by itself', async ({ page }) => {
  await openBoardWith(page, FILES);
  await main(page).click();
  const tools = place(page, 'tools');
  await tools.locator('.pname').click();
  await expect(tools.locator('h3')).toHaveText(['Tue 15 Dec', 'Thu 17 Dec', 'Fri 18 Dec']);
  await expect(tools.locator('.brt')).toHaveText(['Fix the parser', 'Add a sweep', 'Plot the sweep']);
  /* it goes into no text before it has a Project */
  await expect(tools.locator('[data-put]')).toHaveCount(0);
  await tools.locator('.brec', { hasText: 'Add a sweep' }).hover();
  await tools.locator('.brec', { hasText: 'Add a sweep' }).locator('[data-more]').click();
  await page.locator('#bmenu button', { hasText: /^Others$/ }).click();
  await expect(tools.locator('.brt')).toHaveText(['Fix the parser', 'Plot the sweep']);
  /* the answer for the rest leaves it there */
  await answer(page, 'tools', 'Beta');
  await done(page).click();
  await expect(block(page, '17', 'Others')).toBeVisible();
  await expect(block(page, '18', 'Beta')).toBeVisible();
  await expect(block(page, '17', 'Beta')).toHaveCount(0);
});

for (const [width, height] of [[390, 844], [768, 1024]]) {
  test(`the window fits ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openBoardWith(page, denseWeek());
    await main(page).click();
    const box = await view(page).locator('.dialog').boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(await view(page).locator('.dialog').evaluate(d => d.scrollWidth - d.clientWidth)).toBe(0);
    await expect(done(page)).toBeInViewport();
  });
}

test('Undo takes back the records, the rule and the Days', async ({ page }) => {
  await openBoardWith(page, FILES);
  const before = await strip(page);
  await main(page).click();
  await page.keyboard.press('1');
  await expect(block(page, '15', 'Alpha')).toBeVisible();
  await expect(page.locator('#btoast')).toContainText('radio goes to Alpha from now on');
  await page.click('#btoast button');
  await page.keyboard.press('Escape');
  await expect(main(page)).toHaveText('Place 3 things');
  expect(await strip(page)).toEqual(before);
  await expect.poll(async () => (await json(page, 'associations.json'))?.repos).toEqual({});
  await page.keyboard.press('Control+Shift+z');
  await expect(block(page, '15', 'Alpha')).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(block(page, '15', 'Alpha')).toHaveCount(0);
});
