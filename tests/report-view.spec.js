/*
 * report-view.spec: the Evidence pane for one outcome and for the whole
 * Report.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  caretAfter, editor, openEvidence, openWith, readStored, refreshEvidence, remembered, summaryJson,
} from './helpers.js';

/* 2026-W51: Mon 14 Dec to Sun 20 Dec 2026 */
const REPORT = `---
week: 51
---

## Alpha - _ days
This week:
- Bench bring-up
- Calibration

## Alfa tools - _ days
This week:
-

## Beta - _ days
This week:
- Integration
`;
const FILES = {
  '2026-W51.md': REPORT,
  'capture.txt': ['2026-12-15 @alpha 2h bench bring-up', '2026-12-16 @alpha 1h calibration notes',
    '2026-12-17 @al 1h shelf order', '2026-12-18 @beta 3h integration run'].join('\n') + '\n',
  '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
    commits: [
      { repo: 'alpha', date: '2026-12-15', hash: 'a1a1a1a', subject: 'Bring up the ADC' },
      { repo: 'alpha', date: '2026-12-16', hash: 'a2a2a2a', subject: 'Tune the AGC' },
      { repo: 'beta', date: '2026-12-18', hash: 'b1b1b1b', subject: 'Fix the parser' },
    ],
  }),
  '.weekly-report/associations.json': remembered({ alpha: 'Alpha', beta: 'Beta' }),
};

const pane = page => page.locator('#evpane');
const record = (page, text) => pane(page).locator('.evrec')
  .filter({ has: page.locator('.evtext', { hasText: text }) });

test.beforeEach(async ({ page }) => {
  await openWith(page, FILES);
  await openEvidence(page);
  await refreshEvidence(page);
});

test('the caret on an item highlights the records that support it, counted once', async ({ page }) => {
  await record(page, 'bench bring-up · 2h').locator('select.ev-link').selectOption('Bench bring-up');
  await record(page, 'Bring up the ADC').locator('select.ev-link').selectOption('Bench bring-up');
  await record(page, 'Bring up the ADC').locator('select.ev-same').selectOption({ label: 'bench bring-up' });

  await caretAfter(page, '- Bench bring-up');
  await page.keyboard.press('End');
  const linked = pane(page).locator('.evrec.linked');
  await expect(linked).toHaveCount(2);
  await expect(linked.locator('.evtext')).toHaveText([
    'bench bring-up · 2h · hint @alpha · same work as "Bring up the ADC": counted once · supports "Bench bring-up"',
    'commit a1a1a1a in alpha: Bring up the ADC · remembered for repo alpha · same work as "bench bring-up": counted once · supports "Bench bring-up"',
  ]);
  await expect(pane(page).locator('.evdate', { has: page.locator('.evrec.linked') }).locator('.evline'))
    .toHaveText(/^Alpha · Tue · /);

  /* an unlinked Capture entry is an outcome missing from the Report; a commit is not */
  await expect(record(page, 'calibration notes')).toContainText('calibration notes · 1h · hint @alpha · not in Report');
  await expect(record(page, 'Tune the AGC').locator('.evtext')).not.toContainText('not in Report');
});

test('the whole Report lists every date, with hours, short days, time off and empty dates', async ({ page }) => {
  await page.click('#ototal');
  await expect(pane(page).locator('.evperiod .evline')).toHaveText([
    'Mon 14 Dec · empty',
    'Tue 15 Dec · Alpha 8h',
    'Wed 16 Dec · Alpha 8h',
    'Thu 17 Dec · unassigned 1h',
    'Fri 18 Dec · Beta 8h',
    'Sat 19 Dec · empty',
    'Sun 20 Dec · empty',
  ]);
  await pane(page).locator('.evperiod select.ev-hours').nth(4).selectOption('240');
  await pane(page).locator('.evperiod select.ev-hours').nth(0).selectOption('0');
  await expect(pane(page).locator('.evperiod .evline').nth(4)).toHaveText('Fri 18 Dec · short day: 4h · Beta 4h');
  await expect(pane(page).locator('.evperiod .evline').nth(0)).toHaveText('Mon 14 Dec · time off · empty');
  /* a read can meet the snapshot mid-write */
  const stored = () => readStored(page, '.weekly-report/snapshots/2026-W51.json')
    .then(JSON.parse).catch(() => null);
  await expect.poll(async () => (await stored())?.decisions.hours)
    .toEqual({ '2026-12-14': 0, '2026-12-18': 240 });
});

test('unassigned records are resolved in the whole Report, and ignored ones stay folded away', async ({ page }) => {
  await page.click('#ototal');
  const loose = pane(page).locator('#ev-unassigned .evrec');
  await expect(loose.locator('.evtext')).toHaveText(
    ['Thu 17 Dec · shelf order · 1h · hint @al · candidates: Alpha, Alfa tools · not in Report']);
  await loose.locator('select.ev-link').selectOption({ label: 'Beta: Integration' });
  await expect(pane(page).locator('#ev-unassigned .evrec')).toHaveCount(0);
  await expect(page.locator('#ounassigned')).toHaveText('');

  await page.locator('#olist .oname', { hasText: 'Beta' }).click();
  await expect(record(page, 'shelf order')).toContainText('your assignment · supports "Integration"');
  await record(page, 'Fix the parser').locator('button.ev-ignore').click();
  await page.click('#ototal');
  await expect(page.locator('#ev-ignored summary')).toHaveText('Ignored (1)');
  await expect(page.locator('#ev-ignored')).not.toHaveAttribute('open');
  await expect(editor(page)).not.toHaveValue(/shelf order|Fix the parser/);
});
