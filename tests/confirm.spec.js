/*
 * confirm.spec: the week board confirms a Report's Days as a whole.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  block, clipboard, copyEmail, editor, leaveOut, openBoardWith, openText, openWith, preview, readStored,
  refreshBoard, remembered, setClipboard, strip, summaryJson,
} from './helpers.js';

const report = days => `---\nweek: 51\n---\n\n${['Alpha', 'Beta', 'Others'].map((n, i) =>
  `## ${n} - ${days[i]}\nThis week:\n- Work on ${n}\n`).join('\n')}`;
const commit = (repo, day, hash) => ({ repo, date: `2026-12-${day}`, hash, subject: `Work ${hash}` });
const evidence = more => ({
  '.weekly-report/evidence/pc1.json': summaryJson('pc1', { commits: [
    commit('alpha', '14', 'a1a1a1a'), commit('beta', '14', 'b1b1b1b'), commit('alpha', '15', 'a2a2a2a'),
    commit('beta', '16', 'b2b2b2b'), ...more] }),
  '.weekly-report/associations.json': remembered({ alpha: 'Alpha', beta: 'Beta' }),
});
const FILES = { '2026-W51.md': report(['_ days', '_ days', '_ days']), ...evidence([]) };
const heads = async page => (await editor(page).inputValue()).match(/^## .*/gm).map(h => h.slice(3));
const main = page => page.locator('#bmain');

test('one press confirms the week, folds the board and leads to the Email', async ({ page }) => {
  await openBoardWith(page, FILES);
  expect(await heads(page)).toEqual(['Alpha - ~1.5 days', 'Beta - ~1.5 days', 'Others - ~0 days']);
  await expect(main(page)).toHaveText('Yes, that was my week');
  await main(page).click();
  expect(await heads(page)).toEqual(['Alpha - 1.5 days', 'Beta - 1.5 days', 'Others - 0 days']);
  await expect(page.locator('#bweek')).toBeHidden();
  await expect(page.locator('#bband span')).toHaveCount(5);
  await expect(main(page)).toHaveText('Copy email');
  await expect.poll(() => readStored(page, '2026-W51.md')).toContain('## Alpha - 1.5 days');
  await main(page).click();
  await expect(page.locator('#status')).toHaveText(/^Copied/);
  expect((await clipboard(page)).html).toContain('Alpha');

  await page.keyboard.press('Control+z');
  expect(await heads(page)).toEqual(['Alpha - ~1.5 days', 'Beta - ~1.5 days', 'Others - ~0 days']);
  await expect(page.locator('#bweek')).toBeVisible();
});

test('leftover records and unanswered time warn and never block', async ({ page }) => {
  await openBoardWith(page, { ...FILES, ...evidence([commit('stray', '17', 'c1c1c1c'), commit('stray', '18', 'c2c2c2c'),
    commit('beta', '19', 'b3b3b3b')]) });
  await expect(main(page)).toHaveText('Place 1 thing');
  await expect(page.locator('#bnote')).toHaveText('The work on Sat 19 Dec will not count');
  await expect(page.locator('#bline')).toContainText('1 place without a Project: not counted');
  await page.locator('#bconfirm').click();
  expect(await heads(page)).toEqual(['Alpha - 1.5 days', 'Beta - 1.5 days', 'Others - 0 days']);
  await expect(page.locator('#btoast')).toContainText('Week confirmed');
});

test('changing time after confirming reopens only the Projects it touches', async ({ page }) => {
  await openBoardWith(page, FILES);
  await main(page).click();
  await page.locator('#bfold').click();
  await expect(page.locator('#bweek')).toBeVisible();
  await block(page, '15', 'Alpha').click();
  for (let i = 0; i < 8; i++) await page.keyboard.press('-');
  expect(await heads(page)).toEqual(['Alpha - ~1.25 days', 'Beta - 1.5 days', 'Others - 0 days']);
  await expect(main(page)).toHaveText('Yes, that was my week');

  await page.keyboard.press('Control+Shift+c');
  await expect(page.locator('#status')).toHaveText('Not copied: Alpha: Proposed Days need review');
  await expect(page.locator('#bstrip .bp.on .bpn')).toHaveText('Alpha');
  await main(page).click();
  expect(await heads(page)).toEqual(['Alpha - 1.25 days', 'Beta - 1.5 days', 'Others - 0 days']);
});

test('whatever moves work after confirming reopens the Projects it touches', async ({ page }) => {
  await openBoardWith(page, { ...FILES, ...evidence([commit('stray', '16', 'c1c1c1c')]) });
  await page.locator('#bconfirm').click();
  const confirmed = ['Alpha - 1.5 days', 'Beta - 1.5 days', 'Others - 0 days'];
  expect(await heads(page)).toEqual(confirmed);
  await page.locator('#bfold').click();

  /* a rule given late */
  await page.click('#bline [data-places]');
  await page.keyboard.press('3');
  await page.keyboard.press('Escape');
  await expect.poll(() => heads(page)).toEqual(['Alpha - 1.5 days', 'Beta - ~1 day', 'Others - ~0.5 days']);
  await page.keyboard.press('Control+z');
  await expect.poll(() => heads(page)).toEqual(confirmed);

  /* a day given to another Project */
  await page.locator('#bfold').click();
  await block(page, '16', 'Beta').click();
  await page.locator('#bline select').selectOption('Alpha');
  await expect.poll(() => heads(page)).toEqual(['Alpha - ~2.5 days', 'Beta - ~0.5 days', 'Others - 0 days']);
  await page.keyboard.press('Control+z');
  await expect.poll(() => heads(page)).toEqual(confirmed);

  /* a record left out */
  await page.locator('#bfold').click();
  await block(page, '15', 'Alpha').click();
  await leaveOut(page, 'Work a2a2a2a');
  await expect.poll(() => heads(page)).toEqual(['Alpha - ~0.5 days', 'Beta - 1.5 days', 'Others - 0 days']);
});

test('a typed figure is the author\'s and stays', async ({ page }) => {
  await openBoardWith(page, FILES);
  await page.locator('#bstrip .bp', { hasText: 'Beta' }).locator('.bpd').click();
  await page.keyboard.type('2,25');
  await page.keyboard.press('Enter');
  expect(await heads(page)).toEqual(['Alpha - ~1.5 days', 'Beta - 2.25 days', 'Others - ~0 days']);
  await main(page).click();
  await page.locator('#bfold').click();
  await block(page, '14', 'Alpha').click();
  for (let i = 0; i < 8; i++) await page.keyboard.press('+');
  expect(await heads(page)).toEqual(['Alpha - ~1.75 days', 'Beta - 2.25 days', 'Others - 0 days']);
  await expect(page.locator('#bstrip .bp', { hasText: 'Beta' })).toContainText('estimate 1.25');
});

test('a figure is typed in place: leaving keeps it, Escape drops it', async ({ page }) => {
  await openBoardWith(page, FILES);
  const days = name => page.locator('#bstrip .bp', { hasText: name }).locator('.bpd');
  await days('Beta').click();
  await page.keyboard.type('3');
  await page.keyboard.press('Escape');
  await days('Alpha').click();
  await page.keyboard.type('2');
  await page.locator('#bdates').click();
  expect(await heads(page)).toEqual(['Alpha - 2 days', 'Beta - ~1.5 days', 'Others - ~0 days']);
  /* looked at and left as it was, a figure is not confirmed */
  await days('Beta').click();
  await page.locator('#bdates').click();
  expect((await heads(page))[1]).toBe('Beta - ~1.5 days');
});

test('a refused Email leads to the first Project it waits for', async ({ page }) => {
  await openWith(page, { '2026-W51.md': report(['2 days', '~1 day', '? days']) });
  await setClipboard(page, 'nothing copied');
  await copyEmail(page);
  await expect(page.locator('#status')).toHaveText('Not copied: Beta: Proposed Days need review (and 1 more)');
  await expect(page.locator('#bstrip .bp.on .bpn')).toHaveText('Beta');
  expect((await clipboard(page)).plain).toBe('nothing copied');
});

test('a heading without Days is selected for repair', async ({ page }) => {
  await openWith(page, { '2026-W51.md': report(['2 days', '1 day', '1 day']).replace('## Beta - 1 day', '## Beta') });
  await copyEmail(page);
  await expect(page.locator('#status')).toHaveText(/^Not copied: heading "## Beta" has no valid Days suffix/);
  await expect(editor(page)).toBeFocused();
  expect(await editor(page).evaluate(e => e.value.slice(e.selectionStart, e.selectionEnd))).toBe('## Beta');
});

test('Tidy and saving confirm nothing', async ({ page }) => {
  await openText(page, { '2026-W51.md': report(['~2 days', '_ days', '0.125 days']) });
  await page.click('[data-act="tidy"]');
  await page.keyboard.press('Control+s');
  await expect(page.locator('#status')).toHaveText('Saved');
  expect(await heads(page)).toEqual(['Alpha - ~2 days', 'Beta - _ days', 'Others - 0.125 days']);
});

test('records stay out of the Email', async ({ page }) => {
  await openBoardWith(page, FILES);
  await main(page).click();
  await expect(preview(page).locator('body')).toContainText('Work on Alpha');
  await expect(preview(page).locator('body')).not.toContainText('Work a1a1a1a');
  await expect(page.locator('#dirty')).toBeHidden();
  await main(page).click();
  await expect(page.locator('#status')).toHaveText(/^Copied/);
  const { html, plain } = await clipboard(page);
  expect(html + plain).not.toContain('Work a1a1a1a');
});

test('an older Report opens folded, with its own figures beside the estimate', async ({ page }) => {
  const mine = report(['1 day', '2 days', '2 days']);
  await openWith(page, { ...FILES, '2026-W51.md': mine });
  await expect(page.locator('#bweek')).toBeHidden();
  await expect(main(page)).toHaveText('Copy email');
  await refreshBoard(page);
  await expect(page.locator('#status')).toHaveText(/^Evidence refreshed/);
  await page.locator('#bfold').click();
  await expect(block(page, '15', 'Alpha')).toBeVisible();
  expect(await strip(page)).toEqual([['Alpha', '1'], ['Beta', '2'], ['Others', '2']]);
  await expect(page.locator('#bstrip .bp').first()).toContainText('estimate 1.5');
  await page.locator('#bfold').click();
  await expect(page.locator('#bweek')).toBeHidden();
  expect(await readStored(page, '2026-W51.md')).toBe(mine);
});
