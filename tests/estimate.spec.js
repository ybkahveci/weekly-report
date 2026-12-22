/*
 * estimate.spec: the Proposed Days of the board, worked by hand.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  block, blocks, caretAfter, editor, openBoardWith, openWith, refreshBoard, remembered, removeStored, strip,
  summaryJson,
} from './helpers.js';

/* 2026-W51: Mon 14 Dec to Sun 20 Dec 2026 */
const report = heads => `---\nweek: 51\n---\n\n${heads.map(h => `## ${h}\nThis week:\n- \n`).join('\n')}`;
const commit = (repo, day, hash) => ({ repo, date: `2026-12-${day}`, hash, subject: `Work in ${repo}` });
const SAME_NAME = remembered({ alpha: 'Alpha', beta: 'Beta', gamma: 'Gamma' });

const heads = async page => (await editor(page).inputValue())
  .split('\n').filter(l => l.startsWith('## ')).map(l => l.slice(3));
const notes = page => page.locator('#bstrip .bp small');

test('two hours on one Project and untimed work on another make a quarter and three', async ({ page }) => {
  await openBoardWith(page, {
    '2026-W51.md': report(['Alpha - _ days', 'Beta - _ days']),
    'capture.txt': '2026-12-15 @alpha 2h bench session\n',
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', { commits: [commit('beta', '15', 'b1')] }),
    '.weekly-report/associations.json': SAME_NAME,
  });
  expect(await strip(page)).toEqual([['Alpha', '0.25'], ['Beta', '0.75']]);
  expect(await blocks(page, '2026-12-15')).toEqual([['Alpha', '2h'], ['Beta', '≈6h']]);
  /* the Report holds the same figures, still to be confirmed */
  expect(await heads(page)).toEqual(['Alpha - ~0.25 days', 'Beta - ~0.75 days']);
});

test('recorded time alone counts as it is, even past a working day', async ({ page }) => {
  await openBoardWith(page, {
    '2026-W51.md': report(['Alpha - _ days', 'Beta - _ days']),
    'capture.txt': '2026-12-14 @alpha 2h bench session\n2026-12-16 @beta 10h integration test\n',
  });
  expect(await strip(page)).toEqual([['Alpha', '0.25'], ['Beta', '1.25']]);
  await expect(page.locator('.bcol[data-date="2026-12-16"] .bover')).toHaveText('10h');
});

test('three equal shares of one day make 0.5, 0.25 and 0.25', async ({ page }) => {
  await openBoardWith(page, {
    '2026-W51.md': report(['Alpha - _ days', 'Beta - _ days', 'Gamma - _ days']),
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
      commits: [commit('alpha', '15', 'a1'), commit('beta', '15', 'b1'), commit('gamma', '15', 'c1')],
    }),
    '.weekly-report/associations.json': SAME_NAME,
  });
  expect(await strip(page)).toEqual([['Alpha', '0.5'], ['Beta', '0.25'], ['Gamma', '0.25']]);
});

test('a lone commit fills its day, and the block says it is an estimate', async ({ page }) => {
  await openBoardWith(page, {
    '2026-W51.md': report(['Alpha - _ days']),
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', { commits: [commit('alpha', '17', 'a1')] }),
    '.weekly-report/associations.json': SAME_NAME,
  });
  expect(await strip(page)).toEqual([['Alpha', '1']]);
  expect(await blocks(page, '2026-12-17')).toEqual([['Alpha', '≈8h']]);
  await block(page, '17', 'Alpha').click();
  await expect(page.locator('#bline')).toContainText('estimated from 1 record');
});

test('Confirmed Days are left out of rounding and never shared out', async ({ page }) => {
  await openBoardWith(page, {
    '2026-W51.md': report(['Alpha - 1 days', 'Beta - _ days', 'Gamma - _ days']),
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
      commits: [commit('alpha', '15', 'a1'), commit('beta', '15', 'b1'), commit('gamma', '15', 'c1')],
    }),
    '.weekly-report/associations.json': SAME_NAME,
  });
  expect(await strip(page)).toEqual([['Alpha', '1'], ['Beta', '0.5'], ['Gamma', '0.25']]);
  expect(await heads(page)).toEqual(['Alpha - 1 days', 'Beta - ~0.5 days', 'Gamma - ~0.25 days']);
});

test('no record makes zero, and weekend work without a duration stays unknown', async ({ page }) => {
  await openBoardWith(page, {
    '2026-W51.md': report(['Idle - _ days', 'Alpha - _ days', 'Beta - _ days']),
    'capture.txt': '2026-12-17 @alpha 45m lab work\n',
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', { commits: [commit('beta', '20', 'b1')] }),
    '.weekly-report/associations.json': SAME_NAME,
  });
  expect(await strip(page)).toEqual([['Idle', '0'], ['Alpha', '0'], ['Beta', '?']]);
  /* work too short for a quarter day still shows its time */
  await expect(notes(page).nth(1)).toHaveText(/^45m · not confirmed/);
  expect(await heads(page)).toEqual(['Idle - ~0 days', 'Alpha - ~0 days', 'Beta - ? days']);
});

test('a source that goes missing keeps its records and Days, and is named', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T09:30:00Z'));
  await openBoardWith(page, {
    '2026-W51.md': report(['Alpha - _ days', 'Beta - _ days']),
    'capture.txt': '2026-12-15 @alpha 4h bench session\n',
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', { commits: [commit('beta', '16', 'b1')] }),
    '.weekly-report/associations.json': SAME_NAME,
  });
  const days = [['Alpha', '0.5'], ['Beta', '1']];
  expect(await strip(page)).toEqual(days);
  await removeStored(page, 'capture.txt');
  await refreshBoard(page);
  expect(await strip(page)).toEqual(days);
  await expect(page.locator('#bread')).toHaveText(/ · 1 notice$/);
  await page.click('#bread');
  await expect(page.locator('#bmenu')).toContainText(/capture\.txt is missing: its entries are as of /);
});

test('an estimate leaves the caret where the author was typing', async ({ page }) => {
  await openWith(page, {
    '2026-W51.md': report(['Alpha - _ days', 'Beta - _ days']),
    'capture.txt': '2026-12-15 @alpha 2h bench session\n2026-12-16 @beta 1h review\n',
  });
  await caretAfter(page, 'Beta - _ days\nThis week:\n- ');
  await page.evaluate(() => refreshNow());
  await expect(editor(page)).toHaveValue(/## Beta - ~0\.25 days/);
  await page.keyboard.type('Reviewed the plan');
  await expect(editor(page)).toHaveValue(/## Beta - ~0\.25 days\nThis week:\n- Reviewed the plan\n/);
});
