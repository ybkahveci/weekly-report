/*
 * reports.spec: only a Report's name makes a file a Report, everywhere in
 * the editor.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  clipboard, editor, insertAfter, listStored, openWith, preview, readStored, removeStored,
  setClipboard, writeStored,
} from './helpers.js';

const ALPHA = `---
week: 41
productivity: steady
---

## Alpha receiver - 3 days
This week:
- Brought up the front end
`;

const GAMMA = `---
week: 53
productivity: busy
---

## Gamma docs - 5 days
This week:
- Wrote the manual
`;

const label = (page, file) => page.locator(`#file option[value="${file}"]`);
const status = page => page.locator('#status');

test('the picker says why a file is not a Report', async ({ page }) => {
  const reasons = {
    '2025-W53.md': '2025 has no week 53',
    '2026-W00.md': '2026 has no week 00',
    '2026-W42-41.md': 'week 41 does not come after week 42',
    '2026-W41 (1).md': 'looks like a copy of 2026-W41.md',
    '2026-W41-pc-conflict.md': 'looks like a copy of 2026-W41.md',
    'notes.md': 'Reports are named like 2026-W41.md',
  };
  const files = { '2026-W41.md': ALPHA };
  for (const name of Object.keys(reasons)) files[name] = ALPHA;
  await openWith(page, files);
  for (const [name, reason] of Object.entries(reasons)) {
    await expect(label(page, name)).toHaveText(`${name} · not a Report: ${reason}`);
  }
  expect(await listStored(page)).toEqual(Object.keys(files).sort());
});

test('export refuses a copy and still sends its Report', async ({ page }) => {
  await openWith(page, { '2026-W41.md': ALPHA, '2026-W41 (1).md': ALPHA });
  await page.selectOption('#file', '2026-W41 (1).md');
  await expect(editor(page)).toHaveValue(ALPHA);
  const reason = 'not a Report: looks like a copy of 2026-W41.md';
  await setClipboard(page, 'nothing copied');
  await page.click('#copy');
  await expect(status(page)).toHaveText(`Not copied: ${reason}`);
  expect((await clipboard(page)).plain).toBe('nothing copied');
  let downloads = 0;
  page.on('download', () => downloads++);
  await page.click('#eml');
  await expect(status(page)).toHaveText(`Not downloaded: ${reason}`);
  expect(downloads).toBe(0);

  await page.selectOption('#file', '2026-W41.md');
  await expect(editor(page)).toHaveValue(ALPHA);
  await page.click('#copy');
  await expect(status(page)).toHaveText(/^Copied/);
});

test('a name for a week its year lacks never seeds the next Draft', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-01-01T09:00:00Z'));
  await openWith(page, { '2025-W52.md': ALPHA, '2025-W53.md': GAMMA });
  await page.click('#new');
  await expect(page.locator('#wk-first')).toHaveValue('1');
  await page.locator('#wk-create').click();
  await expect(page.locator('#file')).toHaveValue('2026-W01.md');
  const text = await readStored(page, '2026-W01.md');
  expect(text).toContain('## Alpha receiver');
  expect(text).not.toContain('Gamma');
});

test('a copy covers no week, and New week names it', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-08T09:00:00Z'));
  await openWith(page, { '2026-W41-pc-conflict.md': ALPHA });
  await page.click('#new');
  await expect(page.locator('#wk-first')).toHaveValue('41');
  await expect(page.locator('#wk-create')).toBeEnabled();
  await expect(page.locator('#wk-cover')).toHaveText(
    '2026-W41-pc-conflict.md: not a Report: looks like a copy of 2026-W41.md');
});

test('History counts a Report once beside its conflict copy', async ({ page }) => {
  await openWith(page, {
    '2026-W41.md': ALPHA,
    '2026-W41-pc-conflict.md': ALPHA,
    'notes.md': GAMMA,
  });
  await page.click('#history');
  await expect(page.locator('#hv-meta')).toHaveText('1 report · 3 days total');
  await expect(page.locator('#hrange option')).toHaveText(['All time', '2026', '2026 Q4']);
});

const report = (week, body = '## Alpha receiver - 3 days\nThis week:\n- Brought up the front end\n') =>
  `---\n${week === null ? '' : `week: ${week}\n`}productivity: steady\n---\n\n${body}`;

test('overlapping Reports name each other and refuse export', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-15T09:00:00Z'));
  const both = { '2026-W41-42.md': report('41 & 42'), '2026-W42.md': report(42) };
  await openWith(page, both);
  await expect(label(page, '2026-W41-42.md')).toContainText('week 42 is also covered by 2026-W42.md');
  await expect(label(page, '2026-W42.md')).toContainText('week 42 is also covered by 2026-W41-42.md');
  await page.selectOption('#file', '2026-W42.md');
  await expect(preview(page).getByText('week 42 is also covered by 2026-W41-42.md')).toBeVisible();
  await page.click('#copy');
  await expect(status(page)).toHaveText('Not copied: week 42 is also covered by 2026-W41-42.md');
  await page.click('#new');
  await expect(page.locator('#wk-first')).toHaveValue('42');
  await expect(page.locator('#wk-create')).toBeDisabled();
  await expect(page.locator('#wk-cover'))
    .toContainText('Week 42 is covered by 2026-W41-42.md and 2026-W42.md: remove or rename one');
  for (const [name, text] of Object.entries(both)) expect(await readStored(page, name)).toBe(text);
});

test('export checks the folder for overlaps at export time', async ({ page }) => {
  await openWith(page, { '2026-W41-42.md': report('41 & 42') });
  await expect(preview(page).getByText('Brought up the front end')).toBeVisible();
  await writeStored(page, { '2026-W42.md': report(42) });
  await page.click('#copy');
  await expect(status(page)).toHaveText('Not copied: week 42 is also covered by 2026-W42.md');
  await removeStored(page, '2026-W42.md');
  await page.click('#copy');
  await expect(status(page)).toHaveText(/^Copied/);
});

test('a week: that disagrees with the name refuses export but saves', async ({ page }) => {
  await openWith(page, { '2026-W41.md': report(40), '2026-W43.md': report(null) });
  await page.selectOption('#file', '2026-W41.md');
  const wrong = 'week: 40 does not match the name 2026-W41.md, which says 41';
  await expect(preview(page).getByText(wrong)).toBeVisible();
  await page.click('#copy');
  await expect(status(page)).toHaveText(`Not copied: ${wrong}`);
  await insertAfter(page, '- Brought up the front end', '\n- Tuned the filter');
  await expect.poll(() => readStored(page, '2026-W41.md')).toContain('- Tuned the filter');
  await editor(page).evaluate(ed => {
    const at = ed.value.indexOf('week: 40') + 'week: '.length;
    ed.focus();
    ed.setSelectionRange(at, at + 2);
    document.execCommand('insertText', false, '41');
  });
  await expect(preview(page).getByText(wrong)).toBeHidden();
  await page.click('#copy');
  await expect(status(page)).toHaveText(/^Copied/);

  await page.selectOption('#file', '2026-W43.md');
  const none = 'week: is missing; the name 2026-W43.md says 43';
  await expect(preview(page).getByText(none)).toBeVisible();
  await page.click('#copy');
  await expect(status(page)).toHaveText(`Not copied: ${none}`);
  expect(await readStored(page, '2026-W43.md')).toBe(report(null));
});

/* answers Rename's prompt with name and any confirmation with confirmAnswer */
function renameTo(page, name, confirmAnswer = true) {
  const asked = [];
  page.on('dialog', d => {
    asked.push(d.message());
    if (d.type() === 'prompt') return d.accept(name);
    return confirmAnswer ? d.accept() : d.dismiss();
  });
  return asked;
}

test('Rename to a Report name sets week: to match and says so', async ({ page }) => {
  await openWith(page, { 'notes.md': report(7), '2026-W40.md': report(40) });
  await page.selectOption('#file', 'notes.md');
  await expect(editor(page)).toHaveValue(report(7));
  renameTo(page, '2026-W41.md');
  await page.click('#rename');
  await expect(status(page)).toHaveText('Renamed; week: set to 41');
  expect(await listStored(page)).toEqual(['2026-W40.md', '2026-W41.md']);
  expect(await readStored(page, '2026-W41.md')).toBe(report(41));
});

test('Rename to a range writes the two-week week:', async ({ page }) => {
  await openWith(page, { '2026-W41.md': report(41) });
  renameTo(page, '2026-W41-42.md');
  await page.click('#rename');
  await expect(status(page)).toHaveText('Renamed; week: set to 41 & 42');
  expect(await readStored(page, '2026-W41-42.md')).toBe(report('41 & 42'));
});

test('Rename away from a Report name asks first', async ({ page }) => {
  await openWith(page, { '2026-W41.md': report(41) });
  const asked = renameTo(page, 'draft.md', false);
  await page.click('#rename');
  await expect.poll(() => asked).toEqual(['New file name:',
    'draft.md is not a Report, so week 41 will no longer be covered. Rename anyway?']);
  expect(await listStored(page)).toEqual(['2026-W41.md']);
  page.removeAllListeners('dialog');
  renameTo(page, 'draft.md', true);
  await page.click('#rename');
  await expect(status(page)).toHaveText('Renamed');
  expect(await listStored(page)).toEqual(['draft.md']);
  expect(await readStored(page, 'draft.md')).toBe(report(41));
});
