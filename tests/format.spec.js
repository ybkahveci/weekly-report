/*
 * format.spec: the editor reads REPORT-FORMAT.md's examples as it defines.
 *
 * The examples are taken from the document itself, so the document and the
 * editor cannot drift apart without a failing test.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import {
  caretAfter, clipboard, downloadEml, editor, openWith, preview, readStored,
  setClipboard,
} from './helpers.js';

const FORMAT = await readFile(new URL('../REPORT-FORMAT.md', import.meta.url), 'utf8');

function example(title) {
  const m = FORMAT.match(new RegExp(`### ${title}\\n\\n\`\`\`markdown\\n([\\s\\S]*?)\`\`\``));
  if (!m) throw new Error(`no example "${title}" in REPORT-FORMAT.md`);
  return m[1];
}

const names = page => page.locator('#olist .oname');
const badges = page => page.locator('#olist .oitem > span:not(.oname)');
const status = page => page.locator('#status');

async function expectRefused(page, reason) {
  await setClipboard(page, 'nothing copied');
  await page.click('#copy');
  await expect(status(page)).toHaveText(`Not copied: ${reason}`);
  expect((await clipboard(page)).plain).toBe('nothing copied');
  let downloads = 0;
  page.on('download', () => downloads++);
  await page.click('#eml');
  await expect(status(page)).toHaveText(`Not downloaded: ${reason}`);
  expect(downloads).toBe(0);
}

test('a confirmed Report reads and exports', async ({ page }) => {
  await openWith(page, { '2026-W41.md': example('Confirmed Report') });
  await expect(names(page)).toHaveText(['Alpha receiver', 'Beta tooling', 'Others']);
  await expect(badges(page)).toHaveText(['2.5d', '1d', '1.5d']);
  await expect(page.locator('#ototal')).toHaveText('Total: 5 days of 5');
  await expect(preview(page).getByText('Bench prototype')).toBeVisible();
  await page.click('#copy');
  await expect(status(page)).toHaveText(/^Copied/);
  const { html } = await clipboard(page);
  expect(html).not.toContain('review');
  expect(html).not.toContain('~');
});

test('a Draft under review shows every state and refuses export', async ({ page }) => {
  await openWith(page, { '2026-W42.md': example('Draft under review') });
  await expect(names(page)).toHaveText(
    ['Alpha receiver', 'Beta tooling', 'Gamma docs', 'Delta lab', 'Others']);
  await expect(badges(page)).toHaveText(['~1.25d', '?d', '_d', '~0d', '0d']);
  await expect(badges(page).nth(1)).toHaveAttribute('title', /^Unknown Days need a number/);
  await expect(badges(page).nth(2)).toHaveAttribute('title', /^Days not assessed yet/);
  await expect(page.locator('#ototal')).toHaveText(/\(not all confirmed\)$/);
  const frame = preview(page);
  await expect(frame.getByText('Copy email and .eml wait for Confirmed Days')).toBeVisible();
  await expect(frame.getByText('Gamma docs: Days not assessed yet')).toBeVisible();
  await expect(frame.getByText('~1.25 days: review')).toBeVisible();
  await expectRefused(page, 'Alpha receiver: Proposed Days need review (and 3 more)');
});

test('older spellings read the same and Tidy writes one spelling', async ({ page }) => {
  await openWith(page, { '2026-W39.md': example('Older spellings') });
  await expect(names(page)).toHaveText(['Alpha receiver', 'Beta tooling', 'Gamma docs']);
  await expect(badges(page)).toHaveText(['2.5d', '1d', '~0.5d']);
  await page.click('[data-act="tidy"]');
  await expect(editor(page)).toHaveValue(/## Alpha receiver - 2\.5 days\n/);
  const text = await editor(page).inputValue();
  expect(text).toContain('## Beta tooling - 1 day\n');
  expect(text).toContain('## Gamma docs - ~0.5 days\n');
  await expect(badges(page)).toHaveText(['2.5d', '1d', '~0.5d']);
});

test('a missing or malformed suffix is an error that still saves', async ({ page }) => {
  await openWith(page, { '2026-W43.md': example('Errors') });
  await expect(names(page)).toHaveText(['Alpha receiver', 'Beta tooling - ~ days', 'Others']);
  await expect(badges(page)).toHaveText(['!', '!', '1d']);
  await expect(preview(page).getByText(
    'heading "## Beta tooling - ~ days" has no valid Days suffix')).toBeVisible();
  await page.click('[data-act="tidy"]');
  const text = await editor(page).inputValue();
  expect(text).toContain('## Alpha receiver\n');
  expect(text).toContain('## Beta tooling - ~ days\n');
  await caretAfter(page, '## Others - 1 day');
  await page.keyboard.type('\n- Weekly meeting');
  await expect(status(page)).toHaveText('Saved');
  expect(await readStored(page, '2026-W43.md')).toContain('## Beta tooling - ~ days\n');
  await expectRefused(page,
    'heading "## Alpha receiver" has no valid Days suffix (" - N days") (and 1 more)');
});

test('~0 still needs review after saving and reopening; 0 does not', async ({ page }) => {
  await openWith(page, { '2026-W44.md': '---\nweek: 44\ndays: 0\n---\n\n' +
    '## Delta lab - ~0 days\n\n## Others - 0 days\n' });
  await caretAfter(page, '## Others - 0 days');
  await page.keyboard.type('\n- Nothing this week');
  await expect(status(page)).toHaveText('Saved');
  await page.reload();
  await expect(badges(page)).toHaveText(['~0d', '0d']);
  await expectRefused(page, 'Delta lab: Proposed Days need review');
  await editor(page).evaluate(ed => {
    const at = ed.value.indexOf('~0 days');
    ed.focus();
    ed.setSelectionRange(at, at + 1);
  });
  await page.keyboard.press('Delete');
  await expect(badges(page)).toHaveText(['0d', '0d']);
  await expect(status(page)).toHaveText('Saved');
  await page.click('#copy');
  await expect(status(page)).toHaveText(/^Copied/);
});

for (const suffix of [' - _ days', ' - ? days', ' - ~1 day', '', ' - ~ days']) {
  test(`export refuses "## Beta tooling${suffix}" even after a valid preview`, async ({ page }) => {
    await openWith(page, { '2026-W45.md':
      '---\nweek: 45\n---\n\n## Alpha receiver - 4 days\n\n## Beta tooling - 1 day\n- Work\n' });
    await expect(preview(page).getByText('Alpha receiver')).toBeVisible();
    await editor(page).evaluate((ed, suffix) => {
      const at = ed.value.indexOf('## Beta tooling - 1 day');
      ed.focus();
      ed.setSelectionRange(at, at + '## Beta tooling - 1 day'.length);
      document.execCommand('insertText', false, `## Beta tooling${suffix}`);
    }, suffix);
    await setClipboard(page, 'nothing copied');
    await page.click('#copy');
    await expect(status(page)).toHaveText(/^Not copied: /);
    expect((await clipboard(page)).plain).toBe('nothing copied');
  });
}

test('+ Project starts with unfilled Days', async ({ page }) => {
  await openWith(page, { '2026-W41.md': example('Confirmed Report') });
  await caretAfter(page, '- Added a capture parser');
  await page.click('[data-act="project"]');
  await expect(editor(page)).toHaveValue(/## New project - _ days\n/);
  await expect(badges(page).nth(2)).toHaveText('_d');
});

test('a Report with every Project confirmed exports through .eml', async ({ page }) => {
  await openWith(page, { '2026-W41.md': example('Confirmed Report') });
  const eml = await downloadEml(page);
  expect(eml.html).toContain('Alpha receiver');
  expect(eml.html).not.toContain(': review');
});
