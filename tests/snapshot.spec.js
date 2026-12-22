/*
 * snapshot.spec: a Report's Evidence snapshot across reopening, renaming
 * and a zip round trip.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  editor, openEvidence, openWith, readStored, refreshEvidence, remembered, removeStored,
  summaryJson, writeStored,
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
`;
const SUMMARY = '.weekly-report/evidence/pc1.json';
const ADC = { repo: 'alpha', date: '2026-12-15', hash: 'a1a1a1a', subject: 'Bring up the ADC' };
const FILES = {
  '2026-W51.md': REPORT,
  'capture.txt': '2026-12-15 @alpha 2h bench bring-up\n',
  [SUMMARY]: summaryJson('pc1', { commits: [ADC] }),
  '.weekly-report/associations.json': remembered({ alpha: 'Alpha' }),
};
const SNAPSHOT = '.weekly-report/snapshots/2026-W51.json';

const pane = page => page.locator('#evpane');
const record = (page, text) => pane(page).locator('.evrec')
  .filter({ has: page.locator('.evtext', { hasText: text }) });
/* a read can meet the snapshot mid-write */
const stored = (page, path) => readStored(page, path).then(JSON.parse).catch(() => null);

async function refreshedWithADecision(page) {
  await openWith(page, FILES);
  await openEvidence(page);
  await refreshEvidence(page);
  await record(page, 'Bring up the ADC').locator('button.ev-ignore').click();
  await expect.poll(async () => (await stored(page, SNAPSHOT))?.decisions.ignore).toHaveLength(1);
}

test('reopened, the pane shows the last Refresh at once, and newer Evidence waits for one', async ({ page }) => {
  await refreshedWithADecision(page);
  const when = await page.locator('#ev-when').textContent();
  expect((await readStored(page, '2026-W51.md')).replace(/ - ~[\d.]+ days?/g, ' - _ days')).toBe(REPORT);

  await removeStored(page, 'capture.txt');
  await removeStored(page, SUMMARY);
  await page.reload();
  await expect(page.locator('#ev-when')).toHaveText(when);
  await expect(record(page, 'bench bring-up')).toBeVisible();
  await expect(page.locator('#ev-ignored summary')).toHaveText('Ignored (1)');
  await expect(page.locator('#ev-stale')).toBeEmpty();
  await expect(page.locator('#evnew')).toBeHidden();

  const text = await editor(page).inputValue();
  const snapshot = await readStored(page, SNAPSHOT);
  await writeStored(page, {
    [SUMMARY]: summaryJson('pc1', {
      commits: [ADC, { repo: 'alpha', date: '2026-12-16', hash: 'a2a2a2a', subject: 'Tune the AGC' }],
      written: '2026-12-22T09:00:00+00:00',
    }),
  });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('#evnew')).toHaveText(/New Evidence since last Refresh/);
  await expect(pane(page)).not.toContainText('Tune the AGC');
  await expect(editor(page)).toHaveValue(text);
  expect(await readStored(page, SNAPSHOT)).toBe(snapshot);

  await page.click('#evnew-refresh');
  await expect(page.locator('#status')).toHaveText(/^Evidence refreshed/);
  await expect(record(page, 'Tune the AGC')).toBeVisible();
  await expect(page.locator('#evnew')).toBeHidden();
});

test('a renamed Report keeps its snapshot, and so does a zip round trip', async ({ page }) => {
  await refreshedWithADecision(page);
  page.on('dialog', d => d.accept(d.type() === 'prompt' ? '2026-W51-52.md' : undefined));
  await page.click('#rename');
  await expect(page.locator('#status')).toHaveText(/^Renamed/);
  await expect(page.locator('#ev-ignored summary')).toHaveText('Ignored (1)');
  await expect(readStored(page, SNAPSHOT)).rejects.toThrow();
  const moved = await readStored(page, '.weekly-report/snapshots/2026-W51-52.json');
  expect(JSON.parse(moved).decisions.ignore).toHaveLength(1);

  await page.click('#storage');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#st-export')]);
  const zip = await dl.path();
  await removeStored(page, '.weekly-report/snapshots/2026-W51-52.json');
  await page.setInputFiles('#importzip', zip);
  await expect(page.locator('#st-msg')).toHaveText(/^Imported/);
  expect(await readStored(page, '.weekly-report/snapshots/2026-W51-52.json')).toBe(moved);
});
