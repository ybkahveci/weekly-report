/*
 * projects.spec: Projects are added, renamed, moved and removed on the board.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  block, blocks, boardMenu, editor, field, openBoardWith, openWeek, preview, readStored, refreshBoard,
  remembered, strip, summaryJson,
} from './helpers.js';

const report = (week, names) => `---\nweek: ${week}\n---\n\n${names.map(n =>
  `## ${n} - _ days\nThis week:\n- Work on ${n}\n`).join('\n')}`;
const commit = (repo, day, hash) => ({ repo, date: `2026-12-${day}`, hash, subject: `Work ${hash}` });
const FILES = {
  '2026-W50.md': report(50, ['Alpha', 'Beta']), '2026-W51.md': report(51, ['Alpha', 'Beta', 'Others']),
  'capture.txt': '2026-12-16 @alpha 2h bench test\n',
  '.weekly-report/evidence/pc1.json': summaryJson('pc1', { commits: [
    commit('alpha', '08', 'a0a0a0a'), commit('alpha', '15', 'a1a1a1a'), commit('beta', '15', 'b1b1b1b')] }),
  '.weekly-report/associations.json': remembered({ alpha: 'Alpha', beta: 'Beta' }),
};
const tile = (page, name) => page.locator('#bstrip .bp').filter({ has: page.locator('.bpn', { hasText: new RegExp(`^${name}$`) }) });
const names = async page => (await strip(page)).map(p => p[0]);
async function act(page, name, item) {
  await tile(page, name).hover();
  await tile(page, name).locator('.bpmore').click();
  await page.locator('#bmenu button', { hasText: item }).click();
}

test.beforeEach(async ({ page }) => { await openBoardWith(page, FILES); });

test('a renamed Project keeps its records, its color and its rule', async ({ page }) => {
  await block(page, '15', 'Alpha').click();
  for (let i = 0; i < 4; i++) await page.keyboard.press('+');
  const color = await tile(page, 'Alpha').evaluate(b => getComputedStyle(b).borderTopColor);
  await act(page, 'Alpha', 'Rename');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Alpha receiver');
  await page.keyboard.press('Enter');
  expect(await names(page)).toEqual(['Alpha receiver', 'Beta', 'Others']);
  await expect(tile(page, 'Alpha receiver')).toHaveCSS('border-top-color', color);
  expect(await blocks(page, '2026-12-15')).toEqual([['Alpha receiver', '5h'], ['Beta', '3h']]);
  expect(await blocks(page, '2026-12-16')).toEqual([['Alpha receiver', '2h']]);
  await refreshBoard(page);
  expect(await blocks(page, '2026-12-15')).toEqual([['Alpha receiver', '5h'], ['Beta', '3h']]);
  await expect.poll(async () => JSON.parse(await readStored(page, '.weekly-report/associations.json')).repos)
    .toEqual({ alpha: 'Alpha receiver', beta: 'Beta' });

  /* an earlier Report still knows it by its old name */
  await openWeek(page, 50);
  await refreshBoard(page);
  await expect(block(page, '08', 'Alpha')).toBeVisible();
});

test('History follows a rename, and a rename taken back', async ({ page }) => {
  const rename = async (from, to) => {
    await act(page, from, 'Rename');
    await page.keyboard.press('Control+a');
    await page.keyboard.type(to);
    await page.keyboard.press('Enter');
    await expect(tile(page, to)).toBeVisible();
  };
  const listed = async () => {
    await boardMenu(page, 'History');
    await expect(page.locator('#histview')).toHaveClass(/open/);
    const names = await page.locator('#hsum-body .hname').allTextContents();
    await page.keyboard.press('Escape');
    await expect(page.locator('#histview')).not.toHaveClass(/open/);
    return names.filter(n => ['Alpha', 'Gamma'].includes(n));
  };
  await rename('Alpha', 'Gamma');
  await expect.poll(listed).toEqual(['Gamma']);
  await page.keyboard.press('Control+z');
  await expect.poll(listed).toEqual(['Alpha']);
  await page.keyboard.press('Control+y');
  await expect.poll(listed).toEqual(['Gamma']);
  await rename('Gamma', 'Alpha');
  await expect.poll(listed).toEqual(['Alpha']);
});

test('a name that is taken or empty changes nothing', async ({ page }) => {
  const before = await editor(page).inputValue();
  await act(page, 'Alpha', 'Rename');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('beta');
  await page.keyboard.press('Enter');
  await expect(page.locator('#status')).toHaveText('There is already a Project named Beta');
  await act(page, 'Alpha', 'Rename');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Enter');
  await expect(editor(page)).toHaveValue(before);
});

test('moving a Project changes its place and not its text', async ({ page }) => {
  await tile(page, 'Alpha').locator('.bpw').click();
  await page.keyboard.press('Alt+ArrowRight');
  expect(await names(page)).toEqual(['Beta', 'Alpha', 'Others']);
  await expect(page.locator('#bstrip .bp.on .bpn')).toHaveText('Alpha');
  await expect(field(page, 'this week')).toHaveValue('- Work on Alpha');
  await act(page, 'Others', 'Move left');
  expect(await names(page)).toEqual(['Beta', 'Others', 'Alpha']);
  await page.locator('#btabs button', { hasText: 'Email' }).click();
  await expect.poll(async () => (await preview(page).locator('body').textContent()).match(/Work on \w+/g))
    .toEqual(['Work on Beta', 'Work on Others', 'Work on Alpha']);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(editor(page)).toHaveValue(/Alpha[\s\S]*Beta[\s\S]*Others/);
});

test('a removed Project gives its records back, and Undo brings it back', async ({ page }) => {
  const before = await editor(page).inputValue();
  const asked = [];
  page.on('dialog', d => { asked.push(d.message()); (asked.length === 1 ? d.dismiss() : d.accept()); });
  await act(page, 'Beta', 'Remove');
  await expect(editor(page)).toHaveValue(before);
  await act(page, 'Beta', 'Remove');
  expect(asked[0]).toContain('its text and 1 record');
  expect(await names(page)).toEqual(['Alpha', 'Others']);
  await expect(page.locator('.bk.raw .bkn')).toHaveText('beta');
  await page.keyboard.press('Control+z');
  await expect(editor(page)).toHaveValue(before);
  await expect(block(page, '15', 'Beta')).toBeVisible();
});

test('new Projects join at the end, and ten of them fit', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  for (const n of ['Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta', 'Iota with a rather long name']) {
    await page.click('#bpadd');
    await page.keyboard.type(n);
    await page.keyboard.press('Enter');
    await expect(page.locator('#bstrip .bp.on .bpn')).toHaveText(n);
  }
  await expect(editor(page)).toHaveValue(/## Gamma - ~0 days\n\nThis week:\n- \n/);
  const boxes = await page.locator('#bstrip .bp').evaluateAll(all => all.map(b => {
    const r = b.getBoundingClientRect();
    return [r.left >= 0 && r.right <= innerWidth, r.width >= 120, b.scrollWidth <= b.clientWidth + 1];
  }));
  expect(boxes).toHaveLength(10);
  expect(boxes.flat()).not.toContain(false);
  await page.keyboard.press('Escape');
  await page.keyboard.press('9');
  await expect(page.locator('#bstrip .bp.on .bpn')).toHaveText('Theta');
  await page.click('#bpadd');
  await page.keyboard.type('Never');
  await page.keyboard.press('Escape');
  await expect(page.locator('#bstrip .bp')).toHaveCount(10);
});
