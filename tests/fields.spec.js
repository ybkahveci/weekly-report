/*
 * fields.spec: one Project's text is written in fields beside its records.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import {
  caretAt, editor, field, openBoardWith, openDays, openFile, openText, openWeek, openWith, PNG, readStored,
  reload, remembered, strip, summaryJson,
} from './helpers.js';

const FORMAT = await readFile(new URL('../REPORT-FORMAT.md', import.meta.url), 'utf8');
const EXAMPLES = [...FORMAT.matchAll(/```markdown\n([\s\S]*?)```/g)].map(m => m[1]).filter(t => t.includes('\n## '));
const ODD = `---
week: 45
---

## Loose text - 1 day

First a sentence before any label.

This week:
- Work

## No labels - 1 day
> With a subtitle

- One
    - Nested
        1. Deeper

![](images/plot.png)

\`\`\`c
Status:
int x;
\`\`\`

## Twice - 1 day
Status:
- One
Status:
- Two

## Inline - 1 day
Status: all good

## Spread out - 1 day


This week:


- A [link](https://example.com)   


Upcoming:
-

`;
const FILES = {
  '2026-W51.md': `---\nweek: 51\n---\n\n## Alpha - _ days\n> Bench prototype\n\nThis week:\n- \n\nStatus:\n- Ongoing\n
## Beta - _ days\n- Weekly meeting\n- Planning\n`,
  'capture.txt': '2026-12-15 @alpha 1h Bench test of the receiver\n',
  '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
    commits: [{ repo: 'alpha', date: '2026-12-15', hash: 'a1a1a1a', subject: 'Bring up the ADC' }],
  }),
  '.weekly-report/associations.json': remembered({ alpha: 'Alpha' }),
};
const project = (page, name) => page.locator('#bstrip .bp', { hasText: name });
const labels = page => page.locator('#bfields label > span').allTextContents();

test('a Report looked at in the fields and saved is the same to the byte', async ({ page }) => {
  const texts = [...EXAMPLES, ODD];
  expect(EXAMPLES.length).toBeGreaterThan(3);
  const files = Object.fromEntries(texts.map((t, i) => [`2026-W${30 + i}.md`, t.replace(/^week: .*/m, `week: ${30 + i}`)]));
  await openWith(page, files);
  for (const [name, text] of Object.entries(files)) {
    await openWeek(page, Number(name.slice(6, 8)));
    await expect(editor(page)).toHaveValue(text);
    const projects = page.locator('#bstrip .bpw');
    for (let i = 0; i < await projects.count(); i++) {
      await projects.nth(i).click();
      for (const f of await page.locator('#bfields textarea').all()) { await f.focus(); await f.blur(); }
    }
    /* a change and its undo leave no trace either */
    await page.locator('#bfields textarea').first().focus();
    await page.keyboard.type('x');
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+s');
    await expect(page.locator('#dirty')).toBeHidden();
    /* a read can meet the file mid-write */
    await expect.poll(() => readStored(page, name).catch(() => null)).toBe(text);
  }
});

test('text that does not split cleanly shows in one field, all of it', async ({ page }) => {
  await openWith(page, { '2026-W45.md': ODD });
  expect(await labels(page)).toEqual(['Text']);
  await expect(field(page, 'text')).toHaveValue('First a sentence before any label.\n\nThis week:\n- Work');
  await project(page, 'No labels').click();
  await expect(field(page, 'text')).toHaveValue(/^- One\n {4}- Nested[\s\S]*int x;\n```$/);
  await expect(page.locator('#bfields')).toContainText('With a subtitle');
  for (const name of ['Twice', 'Inline']) {
    await project(page, name).click();
    expect(await labels(page)).toEqual(['Text']);
  }
  await project(page, 'Spread out').click();
  expect(await labels(page)).toEqual(['This week', 'Status', 'Upcoming']);
  await expect(field(page, 'this week')).toHaveValue('- A [link](https://example.com)   ');
  await expect(field(page, 'upcoming')).toHaveValue('');

  /* an edit touches its own lines only */
  await field(page, 'upcoming').click();
  await page.keyboard.type('Field trial');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Report');
  await expect(editor(page)).toHaveValue(ODD.replace(/Upcoming:\n-\n/, 'Upcoming:\n- Field trial\n- Report\n'));
  await field(page, 'status').click();
  await page.keyboard.type('In review');
  await expect(editor(page)).toHaveValue(/ {3}\n\n\nStatus:\n- In review\n\nUpcoming:\n- Field trial/);
});

test('fields keep the list keys and the strip counts what is written', async ({ page }) => {
  await openBoardWith(page, FILES);
  await expect(project(page, 'Alpha')).toContainText('no text yet');
  await field(page, 'this week').click();
  await page.keyboard.type('Receiver runs');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.type('on the bench');
  await expect(field(page, 'this week')).toHaveValue('- Receiver runs\n    - on the bench');
  await expect(project(page, 'Alpha')).not.toContainText('no text yet');
  await expect(editor(page)).toHaveValue(/This week:\n- Receiver runs\n {4}- on the bench\n\nStatus:\n- Ongoing\n/);
  await expect.poll(() => readStored(page, '2026-W51.md')).toContain('    - on the bench');
});

test('a record put in stays marked after its bullet is reworded', async ({ page }) => {
  await openBoardWith(page, FILES);
  await openDays(page);
  const row = page.locator('#brecords .brec', { hasText: 'Bring up the ADC' });
  await row.hover();
  await row.locator('button', { hasText: 'Put in' }).click();
  await expect(field(page, 'this week')).toHaveValue('- Bring up the ADC');
  await expect(row).toContainText('in the text');
  await field(page, 'this week').fill('- The converter answers over SPI');
  await expect(row).toContainText('in the text');
  await expect.poll(() => readStored(page, '2026-W51.md')).toContain('- The converter answers over SPI');
  await reload(page);
  await openDays(page);
  await expect(row).toContainText('in the text');
  await row.hover();
  await row.locator('[data-more]').click();
  await page.locator('#bmenu button', { hasText: 'Not in the text' }).click();
  await expect(row).not.toContainText('in the text');
});

test('Enter opens a new line in a field, whatever stands there', async ({ page }) => {
  await openBoardWith(page, FILES);
  await field(page, 'status').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Ongoing');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Parts arrive on Monday');
  await expect(field(page, 'status')).toHaveValue('Ongoing\n\nParts arrive on Monday');
  await expect(editor(page)).toHaveValue(/Status:\nOngoing\n\nParts arrive on Monday\n/);

  /* Enter on an empty bullet ends the list */
  await field(page, 'status').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('- Ongoing');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('No blockers');
  await expect(field(page, 'status')).toHaveValue('- Ongoing\nNo blockers');
  /* blank lines at the end are the author's to type, not the file's to keep */
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(editor(page)).toHaveValue(/- Ongoing\nNo blockers\n(\n[^\n]|$)/);
});

test('a code block opened in a field stays in it', async ({ page }) => {
  await openBoardWith(page, FILES);
  const before = await strip(page);
  await field(page, 'this week').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('- Measured');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('```c');
  await page.keyboard.press('Enter');
  await page.keyboard.type('int gain = 4;');
  expect((await strip(page)).map(p => p[0])).toEqual(before.map(p => p[0]));
  await expect(field(page, 'this week')).toHaveValue('- Measured\n```c\nint gain = 4;');
  await expect(editor(page)).toHaveValue(/- Measured\n```c\nint gain = 4;\n```\n/);
  await page.keyboard.press('Enter');
  await page.keyboard.type('```');
  await expect(field(page, 'this week')).toHaveValue('- Measured\n```c\nint gain = 4;\n```');
  await expect(editor(page)).toHaveValue(/- Measured\n```c\nint gain = 4;\n```\n(?!```)/);
});

const pasteImage = page => page.evaluate(bytes => {
  const data = new DataTransfer();
  data.items.add(new File([Uint8Array.from(bytes)], 'plot.png', { type: 'image/png' }));
  document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
}, [...PNG]);
/* a pasted image waits to be written for the function returned */
async function holdImage(page) {
  await page.evaluate(() => {
    const original = FileSystemFileHandle.prototype.createWritable;
    FileSystemFileHandle.prototype.createWritable = async function (...args) {
      if (this.name.startsWith('img-')) {
        FileSystemFileHandle.prototype.createWritable = original;
        await new Promise(resolve => { window.letImage = resolve; });
      }
      return original.apply(this, args);
    };
  });
  return async () => {
    await page.waitForFunction(() => window.letImage);
    await page.evaluate(() => window.letImage());
  };
}

test('an image goes where it was pasted, and nowhere once that is gone', async ({ page }) => {
  const copy = '---\nweek: 51\n---\n\n## Alpha - 1 day\nThis week:\n- Text of the copy\n';
  await openBoardWith(page, { ...FILES, '2026-W51 (1).md': copy });
  /* another Project is chosen while the file is written */
  const before = await editor(page).inputValue();
  await field(page, 'this week').click();
  const resume = await holdImage(page);
  await pasteImage(page);
  await page.locator('#bstrip .bpw').nth(1).click();
  await resume();
  await expect(page.locator('#status')).toHaveText(/^Image kept as images\/img-/);
  await expect(editor(page)).toHaveValue(before);

  await openFile(page, '2026-W51 (1).md');
  await expect(editor(page)).toHaveValue(copy);
  await editor(page).click();
  await page.keyboard.press('Control+End');
  await pasteImage(page);
  await expect(editor(page)).toHaveValue(new RegExp(`^${copy}!\\[\\]\\(images/img-`));
});

test('an image goes where it was pasted while the author writes on elsewhere', async ({ page }) => {
  await openText(page, FILES);
  const before = await editor(page).inputValue();
  const resume = await holdImage(page);
  await caretAt(editor(page), '- Ongoing');
  await pasteImage(page);
  await page.keyboard.type(' until May');
  await caretAt(editor(page), '- Weekly meeting');
  await page.keyboard.press('Shift+Home');
  await resume();
  await expect(editor(page)).toHaveValue(/!\[\]\(images\/img-/);
  const text = (await editor(page).inputValue()).replace(/!\[\]\(images\/img-\d+\.png\)\n/, '<image>');
  expect(text).toBe(before.replace('- Ongoing', '- Ongoing<image> until May'));
  expect(await editor(page).evaluate(ed => ed.value.slice(ed.selectionStart, ed.selectionEnd))).toBe('- Weekly meeting');
});

test('an image does not take the place of what replaced its own', async ({ page }) => {
  await openText(page, FILES);
  const resume = await holdImage(page);
  await caretAt(editor(page), '- Ongoing');
  await page.keyboard.press('Shift+Home');
  await pasteImage(page);
  await page.keyboard.type('- Done');
  const typed = await editor(page).inputValue();
  await resume();
  await expect(page.locator('#status')).toHaveText(/^Image kept as images\/img-/);
  await expect(editor(page)).toHaveValue(typed);
});

test('two images pasted at once are two files', async ({ page }) => {
  await openText(page, FILES);
  await caretAt(editor(page), '- Ongoing');
  await Promise.all([pasteImage(page), pasteImage(page)]);
  const names = async () => [...(await editor(page).inputValue()).matchAll(/images\/(img-[\d-]+\.png)/g)].map(m => m[1]);
  await expect.poll(async () => new Set(await names()).size).toBe(2);
  for (const name of await names()) expect(await readStored(page, `images/${name}`)).toBe(PNG.toString());
});
