/*
 * fields.spec: one Project's text is written in fields beside its records.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import {
  editor, field, openBoard, openBoardWith, openWeek, openWith, readStored, remembered, summaryJson,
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
  await openBoard(page);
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
  await openBoard(page);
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
  const row = page.locator('#brecords .brec', { hasText: 'Bring up the ADC' });
  await row.hover();
  await row.locator('button', { hasText: 'Put in' }).click();
  await expect(field(page, 'this week')).toHaveValue('- Bring up the ADC');
  await expect(row).toContainText('in the text');
  await field(page, 'this week').fill('- The converter answers over SPI');
  await expect(row).toContainText('in the text');
  await expect.poll(() => readStored(page, '2026-W51.md')).toContain('- The converter answers over SPI');
  await page.reload();
  await expect(row).toContainText('in the text');
  await row.hover();
  await row.locator('[data-more]').click();
  await page.locator('#bmenu button', { hasText: 'Not in the text' }).click();
  await expect(row).not.toContainText('in the text');
});
