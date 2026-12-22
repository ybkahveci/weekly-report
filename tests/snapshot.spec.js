/*
 * snapshot.spec: a Report's Evidence snapshot across reopening, renaming
 * and a zip round trip.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  boardMenu, caretAfter, editor, field, insertAfter, leaveOut, openBoardWith, openFile, openText, openWith,
  readStored, record, refreshBoard, reload, remembered, removeStored, renameReport, summaryJson, writeStored,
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

const list = page => page.locator('#brecords');
const leftOut = page => list(page).locator('.bfold', { hasText: 'Left out' });
/* a read can meet the snapshot mid-write */
const stored = (page, path) => readStored(page, path).then(JSON.parse).catch(() => null);

async function refreshedWithADecision(page) {
  await openBoardWith(page, FILES);
  await leaveOut(page, 'Bring up the ADC');
  await expect.poll(async () => (await stored(page, SNAPSHOT))?.decisions.ignore).toHaveLength(1);
}

test('reopened, the board shows the last Refresh at once, and newer Evidence waits for one', async ({ page }) => {
  await refreshedWithADecision(page);
  const when = await page.locator('#bread').textContent();
  expect((await readStored(page, '2026-W51.md')).replace(/ - ~[\d.]+ days?/g, ' - _ days')).toBe(REPORT);

  await removeStored(page, 'capture.txt');
  await removeStored(page, SUMMARY);
  await reload(page);
  await expect(page.locator('#bread')).toHaveText(when);
  await expect(record(page, 'bench bring-up')).toBeVisible();
  await expect(leftOut(page)).toHaveText('Left out1 record');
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
  await expect(list(page)).not.toContainText('Tune the AGC');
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
  await renameReport(page);
  await expect(page.locator('#status')).toHaveText(/^Renamed/);
  await expect(leftOut(page)).toHaveText('Left out1 record');
  await expect(readStored(page, SNAPSHOT)).rejects.toThrow();
  const moved = await readStored(page, '.weekly-report/snapshots/2026-W51-52.json');
  expect(JSON.parse(moved).decisions.ignore).toHaveLength(1);

  await boardMenu(page, 'Storage');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#st-export')]);
  const zip = await dl.path();
  await removeStored(page, '.weekly-report/snapshots/2026-W51-52.json');
  await page.setInputFiles('#importzip', zip);
  await expect(page.locator('#st-msg')).toHaveText(/^Imported/);
  expect(await readStored(page, '.weekly-report/snapshots/2026-W51-52.json')).toBe(moved);
});

const focus = page => page.evaluate(() => window.dispatchEvent(new Event('focus')));
/* long enough for the check a focus starts to have answered */
const settle = page => page.waitForTimeout(400);

test('the helper\'s hourly rewrite alone is not new Evidence', async ({ page }) => {
  await refreshedWithADecision(page);
  await writeStored(page, {
    'capture.txt': FILES['capture.txt'],
    [SUMMARY]: summaryJson('pc1', {
      commits: [ADC, { repo: 'alpha', date: '2026-12-21', hash: 'c3c3c3c', subject: 'Next week' }],
      written: '2026-12-22T09:00:00+00:00',
    }),
  });
  await focus(page);
  await settle(page);
  await expect(page.locator('#evnew')).toBeHidden();
});

test('a snapshot that loads slowly never lands under the Report opened after it', async ({ page }) => {
  await openWith(page, {
    ...FILES, '2026-W50.md': REPORT.replace('week: 51', 'week: 50'),
    'capture.txt': '2026-12-15 @alpha 2h bench bring-up\n2026-12-08 @beta 1h older work\n',
  });
  await openFile(page, '2026-W50.md');
  await expect(editor(page)).toHaveValue(/week: 50/);
  await refreshBoard(page);
  await openFile(page, '2026-W51.md');
  await expect(editor(page)).toHaveValue(/week: 51/);
  await refreshBoard(page);

  await page.evaluate(() => {
    const original = FileSystemFileHandle.prototype.getFile;
    FileSystemFileHandle.prototype.getFile = async function () {
      if (this.name === '2026-W50.json') await new Promise(ok => setTimeout(ok, 300));
      return original.call(this);
    };
  });
  await openFile(page, '2026-W50.md');
  await expect(editor(page)).toHaveValue(/week: 50/);
  await openFile(page, '2026-W51.md');
  await expect(editor(page)).toHaveValue(/week: 51/);
  await settle(page);
  /* the mix-up would not show until a decision writes it to disk */
  await leaveOut(page, 'bench bring-up');
  await expect.poll(async () => (await stored(page, SNAPSHOT))?.decisions.ignore).toHaveLength(1);
  expect((await stored(page, SNAPSHOT)).records.map(r => r.text)).toContain('bench bring-up');
  await expect(list(page)).not.toContainText('older work');
});

test('a decision is kept when its Report cannot be saved', async ({ page }) => {
  await openBoardWith(page, FILES);
  await insertAfter(page, '- Integration', ' run');
  await writeStored(page, { '2026-W51.md': REPORT.replace('- Integration', '- Changed elsewhere') });
  await leaveOut(page, 'Bring up the ADC');
  await expect(page.locator('#diskbar')).toBeVisible();
  await expect.poll(async () => (await stored(page, SNAPSHOT))?.decisions.ignore).toHaveLength(1);
  await expect(page.locator('#status')).toHaveText(/resolve the change on disk first/);
});

test('decisions another machine synced are shown, not overwritten', async ({ page }) => {
  await openBoardWith(page, FILES);
  const theirs = await stored(page, SNAPSHOT);
  const adc = theirs.records.find(r => r.kind === 'commit').id;
  theirs.decisions.ignore.push(adc);
  await writeStored(page, { [SNAPSHOT]: JSON.stringify(theirs) });
  await focus(page);
  await expect(leftOut(page)).toHaveText('Left out1 record');
});

test('a Report renamed to another week drops the old week\'s records on Refresh', async ({ page }) => {
  await openBoardWith(page, FILES);
  page.on('dialog', d => d.accept('2026-W50.md'));
  await renameReport(page);
  await expect(page.locator('#status')).toHaveText(/^Renamed/);
  await removeStored(page, 'capture.txt');
  await refreshBoard(page);
  await expect(list(page)).not.toContainText('bench bring-up');
});

/* a synced folder can take its time with a file */
const slow = (page, name) => page.evaluate(name => {
  const original = FileSystemFileHandle.prototype.getFile;
  FileSystemFileHandle.prototype.getFile = async function () {
    if (this.name === name) await new Promise(ok => setTimeout(ok, 500));
    return original.call(this);
  };
}, name);

test('nothing done before the next Report is read reaches it', async ({ page }) => {
  const w50 = REPORT.replace('week: 51', 'week: 50');
  await openBoardWith(page, { ...FILES, '2026-W50.md': w50 });
  await openFile(page, '2026-W50.md');
  await refreshBoard(page);
  await openFile(page, '2026-W51.md');
  await expect(page.locator('#bmain')).toHaveText('Yes, that was my week');
  await insertAfter(page, '- Integration', ' done');
  await page.locator('#bviews button', { hasText: 'Fields' }).click();
  await expect(page.locator('#dirty')).toBeHidden();
  const [text, snapshot] = [await readStored(page, '2026-W50.md'),
    await readStored(page, '.weekly-report/snapshots/2026-W50.json')];
  await slow(page, '2026-W50.json');
  await page.locator('#bprev').click();
  await expect(editor(page)).toHaveValue(text);
  await page.click('#bmain');
  await field(page, 'this week').click();
  await page.keyboard.type('typed too early');
  await page.keyboard.press('Control+z');
  await expect(page.locator('#bname')).toHaveText('Week 50');
  await settle(page);
  await expect(editor(page)).toHaveValue(text);
  expect(await readStored(page, '2026-W50.md')).toBe(text);
  expect(await readStored(page, '.weekly-report/snapshots/2026-W50.json')).toBe(snapshot);
});

test('a half synced snapshot is never replaced by an empty one', async ({ page }) => {
  await refreshedWithADecision(page);
  const whole = await readStored(page, SNAPSHOT);
  const half = whole.slice(0, whole.length / 2);
  await writeStored(page, { [SNAPSHOT]: half });
  await reload(page);
  await page.click('#bmain');
  await expect(page.locator('#status')).toHaveText(/^The decisions about this Report cannot be read/);
  await caretAfter(page, '- Integration');
  await page.keyboard.type(' done');
  await page.keyboard.press('Control+z');
  await expect(page.locator('#dirty')).toBeHidden();
  expect(await readStored(page, SNAPSHOT)).toBe(half);

  /* the rest arrives */
  await writeStored(page, { [SNAPSHOT]: whole });
  await focus(page);
  await expect(leftOut(page)).toHaveText('Left out1 record');
});

test('typing and undoing in a Report never read leaves no snapshot behind', async ({ page }) => {
  await openText(page, { '2026-W51.md': REPORT });
  await expect(page.locator('#bstrip .bp').first()).toBeVisible();
  await caretAfter(page, '- Integration');
  await page.keyboard.type(' done');
  await page.keyboard.press('Control+z');
  await expect(editor(page)).toHaveValue(REPORT);
  await settle(page);
  await expect(readStored(page, SNAPSHOT)).rejects.toThrow();
});
