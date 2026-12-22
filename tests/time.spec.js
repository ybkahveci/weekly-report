/*
 * time.spec: the time of a day is corrected on the week board.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  block, blocks, openBoardWith, readStored, refreshBoard, reload, remembered, strip, summaryJson, writeStored,
} from './helpers.js';

const REPORT = `---\nweek: 51\n---\n\n${['Alpha', 'Beta', 'Gamma'].map(n =>
  `## ${n} - _ days\nThis week:\n- Work on ${n}\n`).join('\n')}`;
const commit = (repo, day, hash) => ({ repo, date: `2026-12-${day}`, hash, subject: `Work ${hash}` });
const COMMITS = [
  commit('alpha', '14', 'a1a1a1a'), commit('beta', '14', 'b1b1b1b'),
  commit('alpha', '15', 'a2a2a2a'), commit('beta', '19', 'b2b2b2b'),
];
const summary = commits => summaryJson('pc1', { commits });
const FILES = {
  '2026-W51.md': REPORT,
  '.weekly-report/evidence/pc1.json': summary(COMMITS),
  '.weekly-report/associations.json': remembered({ alpha: 'Alpha', beta: 'Beta', gamma: 'Gamma' }),
};
const decisions = page => readStored(page, '.weekly-report/snapshots/2026-W51.json')
  .then(t => JSON.parse(t).decisions).catch(() => null);
const time = async page => (await decisions(page))?.time;
const line = page => page.locator('#bline');

test.beforeEach(async ({ page }) => {
  await openBoardWith(page, FILES);
  expect(await blocks(page, '2026-12-14')).toEqual([['Alpha', '≈4h'], ['Beta', '≈4h']]);
});

async function drag(page, day, name, dy) {
  const b = block(page, day, name);
  await b.hover();
  const grip = await b.locator('.bgrip').boundingBox();
  await page.mouse.move(grip.x + 40, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + 40, grip.y + grip.height / 2 + dy, { steps: 8 });
  await page.mouse.up();
}

test('dragging an edge moves time to the neighbour and the Days follow', async ({ page }) => {
  await drag(page, '14', 'Alpha', 60);   /* two pixels a quarter hour and more: 2h */
  expect(await blocks(page, '2026-12-14')).toEqual([['Alpha', '6h'], ['Beta', '2h']]);
  await expect(block(page, '14', 'Alpha')).toHaveClass(/sure/);
  expect((await strip(page)).slice(0, 2)).toEqual([['Alpha', '1.75'], ['Beta', '0.25']]);
  await expect(page.locator('#bstrip .bp').first()).toContainText('14h');
  await expect.poll(() => time(page)).toEqual({ '2026-12-14': { Alpha: 360, Beta: 120 } });

  /* one drag is one step */
  await page.keyboard.press('Control+z');
  expect(await blocks(page, '2026-12-14')).toEqual([['Alpha', '≈4h'], ['Beta', '≈4h']]);
  await expect.poll(() => time(page)).toEqual({});
});

test('buttons and keys do what the drag does', async ({ page }) => {
  await block(page, '14', 'Alpha').click();
  await line(page).locator('button', { hasText: '+ 15m' }).click();
  expect(await blocks(page, '2026-12-14')).toEqual([['Alpha', '4h15m'], ['Beta', '3h45m']]);
  await page.keyboard.press('+');
  await page.keyboard.press('-');
  await page.keyboard.press('-');
  await page.keyboard.press('-');
  expect(await blocks(page, '2026-12-14')).toEqual([['Alpha', '3h45m'], ['Beta', '4h15m']]);
  /* alone on its day, a block leaves empty time behind and takes it back */
  await block(page, '15', 'Alpha').click();
  for (let i = 0; i < 4; i++) await page.keyboard.press('-');
  expect(await blocks(page, '2026-12-15')).toEqual([['Alpha', '7h']]);
  await expect(page.locator('.bcol[data-date="2026-12-15"] .bfree')).toHaveText(/^1h empty/);
});

test('set time stays when a Refresh brings new records, which share the rest', async ({ page }) => {
  await drag(page, '14', 'Alpha', -60);
  expect(await blocks(page, '2026-12-14')).toEqual([['Alpha', '2h'], ['Beta', '6h']]);
  await block(page, '15', 'Alpha').click();
  for (let i = 0; i < 12; i++) await page.keyboard.press('-');
  await writeStored(page, {
    '.weekly-report/evidence/pc1.json': summary([...COMMITS,
      commit('gamma', '14', 'c1c1c1c'), commit('gamma', '15', 'c2c2c2c')]),
  });
  await refreshBoard(page);
  await expect(block(page, '15', 'Gamma')).toBeVisible();
  expect(await blocks(page, '2026-12-15')).toEqual([['Alpha', '5h'], ['Gamma', '≈3h']]);
  /* nothing is left of Monday, so Gamma's block asks */
  await expect(block(page, '14', 'Gamma')).toContainText('How long was it?');
  await expect.poll(() => time(page)).toEqual({ '2026-12-14': { Alpha: 120, Beta: 360 }, '2026-12-15': { Alpha: 300 } });
  await reload(page);
  await expect(block(page, '15', 'Gamma')).toBeVisible();
  expect((await blocks(page, '2026-12-14')).slice(0, 2)).toEqual([['Alpha', '2h'], ['Beta', '6h']]);
});

test('a day given to another Project adds its time to what is there', async ({ page }) => {
  await writeStored(page, { '.weekly-report/evidence/pc1.json': summary([...COMMITS, commit('gamma', '14', 'c1c1c1c')]) });
  await refreshBoard(page);
  await block(page, '14', 'Alpha').click();
  await page.keyboard.press('+');
  expect(await blocks(page, '2026-12-14')).toEqual([['Alpha', '3h'], ['Beta', '2h20m'], ['Gamma', '≈2h45m']]);
  await line(page).locator('select').selectOption('Gamma');
  await expect(block(page, '14', 'Alpha')).toHaveCount(0);
  expect(await blocks(page, '2026-12-14')).toEqual([['Beta', '2h20m'], ['Gamma', '5h40m']]);
});

test('weekend work asks how long it took', async ({ page }) => {
  expect((await strip(page))[1]).toEqual(['Beta', '0.5']);
  const saturday = block(page, '19', 'Beta');
  await expect(saturday).toContainText('How long was it?');
  await saturday.locator('button', { hasText: /^2h$/ }).click();
  expect(await blocks(page, '2026-12-19')).toEqual([['Beta', '2h']]);
  expect((await strip(page))[1]).toEqual(['Beta', '0.75']);
});

test('a shortened day shares less and lowers the Days due', async ({ page }) => {
  await expect(page.locator('#btotal')).toHaveText('2 of 5 days');
  await page.locator('.bcol[data-date="2026-12-14"] select').selectOption('240');
  expect(await blocks(page, '2026-12-14')).toEqual([['Alpha', '≈2h'], ['Beta', '≈2h']]);
  await expect(page.locator('#btotal')).toHaveText('1.5 of 4.5 days');
  await expect.poll(async () => (await decisions(page))?.hours).toEqual({ '2026-12-14': 240 });
  await reload(page);
  await expect(page.locator('#btotal')).toHaveText('1.5 of 4.5 days');
});

test('a day with more than its hours recorded says so', async ({ page }) => {
  await writeStored(page, { 'capture.txt': '2026-12-15 @gamma 10h long test\n' });
  await refreshBoard(page);
  await expect(page.locator('.bcol[data-date="2026-12-15"] .bover')).toHaveText('10h');
});
