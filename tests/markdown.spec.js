/*
 * markdown.spec: the whole Report as Markdown, a second view on the board.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  caretAfter, editor, field, openWith, PNG, preview, readStored, reload, showEmail, writeStored,
} from './helpers.js';

const REPORT = `---\nweek: 51\n---\n\n## Alpha - 1 day\nThis week:\n- Bench work\n\nStatus:\n- Ongoing\n
## Beta - 1 day\nThis week:\n- Parser\n`;
const view = (page, name) => page.locator('#bviews button', { hasText: name });
const chosen = page => page.locator('#bstrip .bp.on .bpn');

test.beforeEach(async ({ page }) => {
  await openWith(page, { '2026-W51.md': REPORT });
});

test('an edit in one view is in the other, with one history', async ({ page }) => {
  await expect(editor(page)).toBeHidden();
  await field(page, 'this week').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' done');
  await view(page, 'Markdown').click();
  await expect(editor(page)).toHaveValue(REPORT.replace('- Bench work', '- Bench work done'));
  await caretAfter(page, '- Ongoing');
  await page.keyboard.type(' still');
  await view(page, 'Fields').click();
  await expect(field(page, 'status')).toHaveValue('- Ongoing still');
  await page.keyboard.press('Control+z');
  await expect(field(page, 'status')).toHaveValue('- Ongoing');
  await page.keyboard.press('Control+z');
  await expect(field(page, 'this week')).toHaveValue('- Bench work');
  await page.keyboard.press('Control+y');
  await expect(field(page, 'this week')).toHaveValue('- Bench work done');

  await view(page, 'Markdown').click();
  await reload(page);
  await expect(editor(page)).toBeVisible();
});

test('the caret and the strip choose the same Project', async ({ page }) => {
  await view(page, 'Markdown').click();
  await caretAfter(page, '- Parser');
  await page.keyboard.press('End');
  await expect(chosen(page)).toHaveText('Beta');
  await page.locator('#bstrip .bpw', { hasText: 'Alpha' }).click();
  await expect(editor(page)).toBeFocused();
  expect(await editor(page).evaluate(e => e.value.slice(0, e.selectionStart).split('\n').length)).toBe(5);
  await caretAfter(page, '- Parser');
  await page.keyboard.press('End');
  await view(page, 'Fields').click();
  await expect(chosen(page)).toHaveText('Beta');
  await expect(field(page, 'this week')).toHaveValue('- Parser');
});

test('toolbar, lists, Tidy and images work in the Markdown view', async ({ page }) => {
  await view(page, 'Markdown').click();
  await editor(page).evaluate(e => {
    const at = e.value.indexOf('Bench');
    e.focus();
    e.setSelectionRange(at, at + 5);
  });
  await page.click('[data-act="bold"]');
  await expect(editor(page)).toHaveValue(/- \*\*Bench\*\* work/);
  await caretAfter(page, '** work');
  await page.keyboard.press('Enter');
  await page.keyboard.type('More');
  await expect(editor(page)).toHaveValue(/\*\* work\n- More\n/);
  await page.click('[data-act="tidy"]');
  await expect(editor(page)).toHaveValue(/## Alpha - 1 day\n\nThis week:\n/);
  await page.keyboard.press('Control+z');
  await expect(editor(page)).toHaveValue(/## Alpha - 1 day\nThis week:\n/);

  await view(page, 'Fields').click();
  await page.locator('#bstrip .bpw', { hasText: 'Alpha' }).click();
  await field(page, 'status').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.evaluate(async bytes => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(bytes)], 'plot.png', { type: 'image/png' }));
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, [...PNG]);
  await expect(field(page, 'status')).toHaveValue(/- Ongoing\n- !\[\]\(images\/img-\d+\.png\)/);
});

test('a change on disk offers both versions in either view', async ({ page }) => {
  for (const name of ['Fields', 'Markdown']) {
    await view(page, name).click();
    const text = await editor(page).inputValue();
    if (name === 'Fields') await field(page, 'status').fill('- Mine');
    else {
      await caretAfter(page, '- Parser');
      await page.keyboard.type(' mine');
    }
    await writeStored(page, { '2026-W51.md': REPORT.replace('- Ongoing', `- From elsewhere, ${name}`) });
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.locator('#diskbar')).toBeVisible();
    await expect(page.locator('#diskview')).toBeVisible();
    await expect(page.locator('#diskview')).toHaveValue(new RegExp(`From elsewhere, ${name}`));
    expect(await readStored(page, '2026-W51.md')).toContain('From elsewhere');
    await page.click('#disk-use');
    await expect(page.locator('#diskbar')).toBeHidden();
    await expect(editor(page)).not.toHaveValue(text);
    await expect(editor(page)).toHaveValue(new RegExp(`From elsewhere, ${name}`));
  }
});

test('in a narrow window the Markdown is high enough to write in', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1000 });
  await view(page, 'Markdown').click();
  expect((await editor(page).boundingBox()).height).toBeGreaterThan(400);
  await caretAfter(page, '- Bench work');
  await page.keyboard.type(' done');
  await expect(editor(page)).toHaveValue(/- Bench work done/);
});

test('a link followed in the preview opens beside the editor, which goes on', async ({ page, context }) => {
  await context.route('https://example.com/**', route => route.fulfill({ contentType: 'text/html', body: 'The notes' }));
  await view(page, 'Markdown').click();
  await caretAfter(page, '- Bench work');
  await page.keyboard.type(' [notes](https://example.com/notes)');
  await showEmail(page);
  const opened = context.waitForEvent('page');
  await preview(page).locator('a', { hasText: 'notes' }).click();
  await expect((await opened).locator('body')).toHaveText('The notes');

  await view(page, 'Markdown').click();
  await caretAfter(page, '- Parser');
  await page.keyboard.type(' and lexer');
  await expect(page.locator('#status')).toHaveText('Saved');
  await expect(preview(page).locator('body')).toContainText('Parser and lexer');
});

test('a preview that cannot be drawn is not a failed save', async ({ page }) => {
  await view(page, 'Markdown').click();
  await page.evaluate(() => { marked.parse = () => { throw new Error('no such token'); }; });
  await caretAfter(page, '- Bench work');
  await page.keyboard.type(' done');
  await expect(page.locator('#status')).toHaveText('Saved, but the Email cannot be shown: no such token');
  expect(await readStored(page, '2026-W51.md')).toContain('- Bench work done');
});
