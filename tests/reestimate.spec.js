/*
 * reestimate.spec: decisions in the Evidence pane re-estimate the
 * proposals the author has not touched.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  editor, openEvidence, openWith, readStored, refreshEvidence, summaryJson, writeStored,
} from './helpers.js';

const REPORT = `---
week: 51
---

## Alpha - _ days
This week:
- Bench bring-up

## Beta - _ days
This week:
- Integration

## Gamma - 1 day
This week:
- Review
`;
/* 7h is 3.5 quarters: alone Alpha takes the Report's fourth quarter, but
   Beta's 0.75 quarter outbids it once the 1h30m is Beta's */
const FILES = {
  '2026-W51.md': REPORT,
  'capture.txt': '2026-12-15 @alpha 7h bench bring-up\n2026-12-16 1h30m shelf order\n',
  '.weekly-report/evidence/pc1.json': summaryJson('pc1'),
};

const pane = page => page.locator('#evpane');
const record = (page, text) => pane(page).locator('.evrec')
  .filter({ has: page.locator('.evtext', { hasText: text }) });
const heads = async page => (await editor(page).inputValue()).match(/^## .*/gm).map(h => h.slice(3));
const snapshot = page => readStored(page, '.weekly-report/snapshots/2026-W51.json')
  .then(JSON.parse).catch(() => null);
const assignShelf = page => record(page, 'shelf order').locator('select.ev-assign').selectOption('Beta');

test.beforeEach(async ({ page }) => {
  await openWith(page, FILES);
  await openEvidence(page);
  await refreshEvidence(page);
  expect(await heads(page)).toEqual(['Alpha - ~1 day', 'Beta - ~0 days', 'Gamma - 1 day']);
});

test('assigning a record re-estimates every untouched proposal it moves, and Undo restores them', async ({ page }) => {
  await assignShelf(page);
  await expect.poll(() => heads(page)).toEqual(['Alpha - ~0.75 days', 'Beta - ~0.25 days', 'Gamma - 1 day']);
  await expect(page.locator('#olist .ochange')).toHaveText(['changed: ~1 → ~0.75', 'changed: ~0 → ~0.25']);

  await page.click('#ev-undo');
  await expect.poll(() => heads(page)).toEqual(['Alpha - ~1 day', 'Beta - ~0 days', 'Gamma - 1 day']);
  await expect(pane(page).locator('#ev-unassigned .evrec')).toHaveCount(1);
  await expect.poll(async () => (await snapshot(page))?.decisions.assign).toEqual({});
  await expect(page.locator('#ev-undo')).toBeDisabled();

  await assignShelf(page);
  await expect.poll(async () => Object.keys((await snapshot(page))?.decisions.assign ?? {})).toHaveLength(1);
  await expect.poll(() => readStored(page, '2026-W51.md')).toContain('## Beta - ~0.25 days');
  await page.reload();
  await expect(editor(page)).not.toHaveValue('');
  expect(await heads(page)).toEqual(['Alpha - ~0.75 days', 'Beta - ~0.25 days', 'Gamma - 1 day']);
  await expect(record(page, 'shelf order')).toContainText('your assignment');
  await expect(page.locator('#olist .oreason').first()).toHaveText('Proposed Days need review: no warnings');
});

test('a proposal edited by hand is flagged with the new estimate and left as written', async ({ page }) => {
  await editor(page).fill((await editor(page).inputValue()).replace('## Alpha - ~1 day', '## Alpha - ~1.5 days'));
  await assignShelf(page);
  await expect.poll(() => heads(page)).toEqual(['Alpha - ~1.5 days', 'Beta - ~0.25 days', 'Gamma - 1 day']);
  await expect(page.locator('#olist .oreason').first())
    .toHaveText('Proposed Days need review: your proposal differs: ~1.5 → ~0.75');
});

test('editing a linked item so it no longer matches flags the link for review', async ({ page }) => {
  await record(page, 'bench bring-up').locator('select.ev-link').selectOption('Bench bring-up');
  await expect(record(page, 'bench bring-up')).toContainText('supports "Bench bring-up"');
  await editor(page).fill((await editor(page).inputValue()).replace('- Bench bring-up', '- Bench bring-up and calibration'));
  await expect(record(page, 'bench bring-up'))
    .toContainText('supports "Bench bring-up", which is no longer an item: review the link');
});

test('remembering an association re-estimates the records it moves', async ({ page }) => {
  await writeStored(page, {
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
      commits: [
        { repo: 'beta-fw', date: '2026-12-17', hash: 'b1b1b1b', subject: 'Fix the parser' },
        { repo: 'beta-fw', date: '2026-12-18', hash: 'b2b2b2b', subject: 'Test the parser' },
      ],
    }),
  });
  await refreshEvidence(page);
  await record(page, 'Fix the parser').locator('select.ev-assign').selectOption('Beta');
  await expect.poll(async () => (await heads(page))[1]).toBe('Beta - ~1 day');
  await record(page, 'Fix the parser').locator('button.ev-remember').click();
  await expect.poll(async () => (await heads(page))[1]).toBe('Beta - ~2 days');
});

test('ignored records stay findable behind a count beside one Project', async ({ page }) => {
  await record(page, 'shelf order').locator('button.ev-ignore').click();
  await page.locator('#olist .oname', { hasText: 'Alpha' }).click();
  await expect(page.locator('#ev-all')).toBeVisible();
  await expect(page.locator('#ev-ignored summary')).toHaveText('Ignored (1)');
  await expect(page.locator('#ev-ignored')).not.toHaveAttribute('open');
});
