/*
 * pane.spec: the Evidence pane for one Project's Days, and the sidebar's
 * estimates.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  caretAfter, clipboard, editor, openEvidence, openWith, preview, refreshEvidence, remembered,
  summaryJson,
} from './helpers.js';

/* 2026-W51: Mon 14 Dec to Sun 20 Dec 2026. Tuesday: Alpha's 2h leave 6h
   for Beta and Gamma; Beta adds 6h on Wednesday. Report-wide rounding then
   gives Beta's 9h the last quarter, and Echo's 45m round to zero. */
const REPORT = `---
week: 51
---

## Alpha - _ days
This week:
- Bench bring-up

## Beta - _ days
This week:
- Integration

## Gamma - _ days
This week:
-

## Delta - 1 day
This week:
- Lab time

## Echo - _ days
This week:
-

## Foxtrot - 0 days
This week:
-
`;
const FILES = {
  '2026-W51.md': REPORT,
  'capture.txt': [
    '2026-12-14 @delta 6h lab time', '2026-12-15 @alpha 2h bench session',
    '2026-12-16 @beta 6h integration test', '2026-12-17 @echo 45m code review',
    '2026-12-17 @foxtrot 2h fixture repair', '2026-12-17 1h met the vendor',
    '2026-12-18 1h sorted the parts',
  ].join('\n') + '\n',
  '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
    commits: [
      { repo: 'beta-fw', date: '2026-12-15', hash: 'b1b1b1b', subject: 'Fix the parser' },
      { repo: 'gamma-ui', date: '2026-12-15', hash: 'c1c1c1c', subject: 'Draw the plot' },
      { repo: 'misc', date: '2026-12-19', hash: 'd1d1d1d', subject: 'Tidy notes' },
    ],
  }),
  '.weekly-report/associations.json': remembered({ 'beta-fw': 'Beta', 'gamma-ui': 'Gamma' }),
};

const pane = page => page.locator('#evpane');
async function openProject(page, name) {
  await page.locator('#olist .oname', { hasText: name }).click();
  await expect(pane(page).locator('h4').first()).toHaveText(new RegExp(`^${name} · `));
}

test.beforeEach(async ({ page }) => {
  await openWith(page, FILES);
  await openEvidence(page);
  await refreshEvidence(page);
});

test('a shared date names the Projects sharing it, with its records and reasons beneath', async ({ page }) => {
  await openProject(page, 'Beta');
  await expect(pane(page).locator('.evline')).toHaveText([
    'Beta · Tue · 3h · remaining 6h split between Beta and Gamma',
    'Beta · Wed · 6h · recorded',
  ]);
  await expect(pane(page).locator('.evdate').first().locator('.evtext'))
    .toHaveText(['commit b1b1b1b in beta-fw: Fix the parser · remembered for repo beta-fw']);
  await expect(pane(page).locator('.evdate').nth(1).locator('.evtext'))
    .toHaveText(['integration test · 6h · hint @beta · not in Report']);
  await expect(pane(page).locator('.evtotal'))
    .toHaveText('9h = 1.13 days → ~1.25: Report-wide rounding gave this Project the last quarter');
});

test('the caret picks the Project the pane shows', async ({ page }) => {
  await caretAfter(page, '## Gamma');
  await page.keyboard.press('End');
  await expect(pane(page).locator('.evline')).toHaveText([
    'Gamma · Tue · 3h · remaining 6h split between Beta and Gamma',
  ]);
  await expect(pane(page).locator('.evtotal')).toHaveText('3h = 0.38 days → ~0.25: Report-wide rounding gave the last quarter to another Project');
  await page.click('#ev-all');
  await expect(pane(page).locator('.evproj')).toHaveCount(6);
});

test('real work rounded to zero says so', async ({ page }) => {
  await openProject(page, 'Echo');
  await expect(pane(page).locator('.evtotal')).toHaveText('45m = 0.09 days → ~0: real work rounded to zero');
});

test('Confirmed Days are compared, and only a plain zero with work warns', async ({ page }) => {
  await openProject(page, 'Delta');
  await expect(pane(page).locator('.evtotal')).toHaveText('Evidence: 6h = 0.75 days · confirmed: 1 day');
  await expect(pane(page).locator('.evtotal')).not.toHaveClass(/warn/);
  await openProject(page, 'Foxtrot');
  await expect(pane(page).locator('.evtotal'))
    .toHaveText('Evidence: 2h = 0.25 days · confirmed: 0 days, but the Evidence shows work');
  await expect(pane(page).locator('.evtotal')).toHaveClass(/warn/);
});

test('the sidebar shows unrounded estimates and the unassigned Evidence', async ({ page }) => {
  await expect(page.locator('#olist .odays')).toHaveText([
    '~0.25 (0.25)', '~1.25 (1.13)', '~0.25 (0.38)', '1d', '~0 (0.09)', '0d',
  ]);
  await expect(page.locator('#ounassigned')).toHaveText('Unassigned: 3 records, 2h');
});

test('neither the Email preview nor the exported Email shows Evidence', async ({ page }) => {
  await page.click('#evidence');
  const hidden = ['bench session', 'Fix the parser', 'met the vendor', 'integration test'];
  for (const text of hidden) await expect(preview(page).locator('body')).not.toContainText(text);
  await page.locator('#opending button', { hasText: 'Accept unflagged' }).click();
  for (const b of await page.locator('#olist .oaccept').all()) await b.click();
  await expect(page.locator('#dirty')).toBeHidden();
  await page.click('#copy');
  await expect(page.locator('#status')).toHaveText(/^Copied/);
  const { html, plain } = await clipboard(page);
  for (const text of hidden) {
    expect(html).not.toContain(text);
    expect(plain).not.toContain(text);
  }
  expect(await editor(page).inputValue()).not.toContain('bench session');
});
