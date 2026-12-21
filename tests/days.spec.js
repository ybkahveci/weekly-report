/*
 * days.spec: reaching Confirmed Days in the sidebar during Edit.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import { clipboard, editor, openWith, setClipboard } from './helpers.js';

const report = (...heads) => '---\nweek: 46\ndays: 5\n---\n\n' +
  heads.map(h => `## ${h}\n- Work\n`).join('\n');

const row = (page, name) => page.locator('#olist .oitem', {
  has: page.locator('.oname', { hasText: new RegExp(`^${name}$`) }),
});
const badge = (page, name) => row(page, name).locator('.odays, .obadge');
const count = page => page.locator('#opending .ocount');
const heading = async page => (await editor(page).inputValue())
  .split('\n').filter(l => l.startsWith('## '));

test('rows show state and reason, and the count counts Projects', async ({ page }) => {
  await openWith(page, { '2026-W46.md':
    report('Alpha - 5 days', 'Beta - ~0 days', 'Gamma - ? days', 'Delta - _ days') });
  await expect(page.locator('#ototal')).toHaveText('Total: 5 days of 5 (not all confirmed)');
  await expect(count(page)).toHaveText('3 Projects need Confirmed Days');
  await expect(page.locator('#olist .oreason'))
    .toHaveText(['Proposed Days need review', 'Unknown Days need a number', 'Days not assessed yet']);
});

test('Accept confirms a proposal as shown', async ({ page }) => {
  await openWith(page, { '2026-W46.md': report('Alpha - ~1.5 days', 'Beta - 3.5 days') });
  await row(page, 'Alpha').getByRole('button', { name: 'Accept' }).click();
  expect(await heading(page)).toEqual(['## Alpha - 1.5 days', '## Beta - 3.5 days']);
  await expect(count(page)).toHaveText('All Days confirmed');
  await expect(row(page, 'Alpha').getByRole('button', { name: 'Accept' })).toHaveCount(0);
});

test('one + on ~0.75 gives 1 day; − and + step by a quarter', async ({ page }) => {
  await openWith(page, { '2026-W46.md': report('Alpha - ~0.75 days', 'Beta - 1 day') });
  await row(page, 'Alpha').hover();
  await row(page, 'Alpha').getByRole('button', { name: '+' }).click();
  expect((await heading(page))[0]).toBe('## Alpha - 1 day');
  await row(page, 'Beta').hover();
  await row(page, 'Beta').getByRole('button', { name: '−' }).click();
  expect((await heading(page))[1]).toBe('## Beta - 0.75 days');
});

test('Accept, typing and Tidy keep a figure exactly as written', async ({ page }) => {
  await openWith(page, { '2026-W46.md':
    report('Alpha - ~0.125 days', 'Beta - ? days', 'Gamma - 0.125 days') });
  await expect(badge(page, 'Alpha')).toHaveText('~0.125d');
  await row(page, 'Alpha').getByRole('button', { name: 'Accept' }).click();
  await badge(page, 'Beta').click();
  await page.keyboard.type('0.375');
  await page.keyboard.press('Enter');
  await page.click('[data-act="tidy"]');
  expect(await heading(page))
    .toEqual(['## Alpha - 0.125 days', '## Beta - 0.375 days', '## Gamma - 0.125 days']);
});

test('− and + are unavailable on unknown and unfilled Days', async ({ page }) => {
  await openWith(page, { '2026-W46.md': report('Alpha - ? days', 'Beta - _ days') });
  for (const name of ['Alpha', 'Beta']) {
    await row(page, name).hover();
    await expect(row(page, name).getByRole('button', { name: '+' })).toBeDisabled();
    await expect(row(page, name).getByRole('button', { name: '−' })).toBeDisabled();
  }
});

test('typing a number confirms it; Escape cancels', async ({ page }) => {
  await openWith(page, { '2026-W46.md': report('Alpha - ? days', 'Beta - _ days') });
  await badge(page, 'Alpha').click();
  await page.keyboard.type('2.25');
  await page.keyboard.press('Enter');
  expect((await heading(page))[0]).toBe('## Alpha - 2.25 days');
  await badge(page, 'Beta').click();
  await page.keyboard.type('3');
  await page.keyboard.press('Escape');
  expect((await heading(page))[1]).toBe('## Beta - _ days');
  await badge(page, 'Beta').click();
  await page.keyboard.type('0');
  await page.keyboard.press('Enter');
  expect((await heading(page))[1]).toBe('## Beta - 0 days');
});

test('Set selected to 0 confirms exactly the ticked unfilled Projects', async ({ page }) => {
  const names = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6'];
  await openWith(page, { '2026-W46.md': report(...names.map(n => `${n} - _ days`)) });
  const zero = page.getByRole('button', { name: /^Set selected to 0/ });
  await expect(zero).toBeDisabled();
  await expect(page.locator('#olist .opick:checked')).toHaveCount(0);
  for (const n of ['A1', 'A3', 'A4', 'A6']) await row(page, n).locator('.opick').check();
  await expect(zero).toHaveText('Set selected to 0 (4)');
  await zero.click();
  expect(await heading(page)).toEqual(['## A1 - 0 days', '## A2 - _ days', '## A3 - 0 days',
    '## A4 - 0 days', '## A5 - _ days', '## A6 - 0 days']);
  await expect(count(page)).toHaveText('2 Projects need Confirmed Days');
});

test('two unfilled Projects of one name are ticked apart', async ({ page }) => {
  await openWith(page, { '2026-W46.md': report('New project - _ days', 'New project - _ days') });
  await row(page, 'New project').first().locator('.opick').check();
  await expect(page.locator('#olist .opick:checked')).toHaveCount(1);
  await page.getByRole('button', { name: 'Set selected to 0 (1)' }).click();
  expect(await heading(page)).toEqual(['## New project - 0 days', '## New project - _ days']);
});

test('Tidy and saving confirm nothing', async ({ page }) => {
  await openWith(page, { '2026-W46.md': report('Alpha - ~2 days', 'Beta - _ days') });
  await page.click('[data-act="tidy"]');
  await page.keyboard.press('Control+s');
  await expect(page.locator('#status')).toHaveText('Saved');
  await expect(count(page)).toHaveText('2 Projects need Confirmed Days');
});

test('a refused export goes to the first outstanding Project, then Next', async ({ page }) => {
  await openWith(page, { '2026-W46.md':
    report('Alpha - 2 days', 'Beta - ~1 day', 'Gamma - 1 day', 'Delta - ? days') });
  await setClipboard(page, 'nothing copied');
  await page.click('#copy');
  await expect(page.locator('#status'))
    .toHaveText('Not copied: Beta: Proposed Days need review (and 1 more)');
  const caret = () => editor(page).evaluate(ed => {
    const line = ed.value.slice(0, ed.selectionStart).split('\n').length - 1;
    return ed.value.split('\n')[line];
  });
  expect(await caret()).toBe('## Beta - ~1 day');
  await expect(row(page, 'Beta')).toHaveClass(/ocur/);
  await page.getByRole('button', { name: 'Next' }).click();
  expect(await caret()).toBe('## Delta - ? days');

  await row(page, 'Beta').getByRole('button', { name: 'Accept' }).click();
  await badge(page, 'Delta').click();
  await page.keyboard.type('1');
  await page.keyboard.press('Enter');
  await expect(count(page)).toHaveText('All Days confirmed');
  expect((await clipboard(page)).plain).toBe('nothing copied');
  await page.click('#copy');
  await expect(page.locator('#status')).toHaveText(/click Copy email again|^Copied/);
});

test('a malformed heading is selected for repair on export', async ({ page }) => {
  await openWith(page, { '2026-W46.md': report('Alpha - 5 days', 'Beta tooling') });
  await page.click('#eml');
  await expect(page.locator('#status')).toHaveText(/^Not downloaded: heading "## Beta tooling"/);
  const selected = await editor(page).evaluate(ed =>
    ed.value.slice(ed.selectionStart, ed.selectionEnd));
  expect(selected).toBe('## Beta tooling');
});
