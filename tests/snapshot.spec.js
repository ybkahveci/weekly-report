/*
 * snapshot.spec: a Report's Evidence snapshot across reopening, renaming
 * and a zip round trip.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  boardMenu, caretAfter, editor, expectOpen, failWrite, field, holdWrite, insertAfter, leaveOut, openBoardWith,
  openDays, openFile, openText, openWith, readStored, record, refreshBoard, reload, remembered, removeStored,
  renameReport, summaryJson, writeStored,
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
  await openDays(page);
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
  await openDays(page);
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

const ignored = async page => (await stored(page, SNAPSHOT))?.decisions.ignore;
const ADC_ID = 'commit:alpha:a1a1a1a';
const NOTE_ID = 'capture:2026-12-15 @alpha 2h bench bring-up';
/* as another machine does it while this one is not looked at */
async function decideElsewhere(page, change) {
  const theirs = await stored(page, SNAPSHOT);
  change(theirs);
  await writeStored(page, { [SNAPSHOT]: JSON.stringify(theirs) });
}
const canLeave = page => page.evaluate(() => dispatchEvent(new Event('beforeunload', { cancelable: true })));

test('a decision joins those another machine made meanwhile, and Undo takes back only it', async ({ page }) => {
  await openBoardWith(page, FILES);
  await decideElsewhere(page, ({ decisions }) => decisions.ignore.push(ADC_ID));
  await leaveOut(page, 'bench bring-up');
  await expect(leftOut(page)).toHaveText('Left out2 records');
  await expect.poll(() => ignored(page)).toEqual([NOTE_ID, ADC_ID]);
  await page.keyboard.press('Control+z');
  await expect(leftOut(page)).toHaveText('Left out1 record');
  await expect.poll(() => ignored(page)).toEqual([ADC_ID]);
});

test('Undo of typing keeps what another machine decided', async ({ page }) => {
  await openBoardWith(page, FILES);
  await field(page, 'this week').fill('- Something else');
  await decideElsewhere(page, ({ decisions }) => {
    decisions.ignore.push(ADC_ID);
    decisions.time['2026-12-16'] = { Beta: 120 };
  });
  await page.keyboard.press('Control+z');
  await expect(leftOut(page)).toHaveText('Left out1 record');
  await expect.poll(() => ignored(page)).toEqual([ADC_ID]);
  expect((await stored(page, SNAPSHOT)).decisions.time).toEqual({ '2026-12-16': { Beta: 120 } });
});

test('what another machine read later comes with its decisions', async ({ page }) => {
  await openBoardWith(page, FILES);
  await decideElsewhere(page, theirs => {
    theirs.refreshed = '2099-01-01T00:00:00.000Z';
    theirs.records.push({ ...theirs.records.find(r => r.id === ADC_ID), id: 'commit:alpha:b2b2b2b', hash: 'b2b2b2b', text: 'Tune the AGC' });
  });
  await leaveOut(page, 'bench bring-up');
  await expect(record(page, 'Tune the AGC')).toBeVisible();
  await expect.poll(() => ignored(page)).toEqual([NOTE_ID]);
  expect((await stored(page, SNAPSHOT)).records).toHaveLength(3);
});

test('a decision that could not be written stays, warns who leaves and is written later', async ({ page }) => {
  await openBoardWith(page, { ...FILES, '2026-W50.md': REPORT.replace('week: 51', 'week: 50') });
  await failWrite(page, '2026-W51.json');
  await leaveOut(page, 'Bring up the ADC');
  await expect(page.locator('#status')).toHaveText('Save failed: disk full');
  expect(await ignored(page)).toEqual([]);
  expect(await canLeave(page)).toBe(false);

  /* another Report opens once it is written */
  await failWrite(page, '2026-W51.json');
  await page.locator('#bprev').click();
  await expect(page.locator('#status')).toHaveText('Open failed: disk full');
  await expectOpen(page, '2026-W51.md');
  await expect(leftOut(page)).toHaveText('Left out1 record');

  await focus(page);
  await expect.poll(() => ignored(page)).toEqual([ADC_ID]);
  await expect.poll(() => canLeave(page)).toBe(true);
  await expect(leftOut(page)).toHaveText('Left out1 record');
});

test('a Refresh before the decisions are read waits for them', async ({ page }) => {
  await openBoardWith(page, { ...FILES, '2026-W50.md': REPORT.replace('week: 51', 'week: 50') });
  await leaveOut(page, 'Bring up the ADC');
  await expect.poll(() => ignored(page)).toEqual([ADC_ID]);
  await page.locator('#bprev').click();
  await expectOpen(page, '2026-W50.md');
  await slow(page, '2026-W51.json');
  await page.locator('#bnext').click();
  await expectOpen(page, '2026-W51.md');
  await refreshBoard(page);
  await expect(leftOut(page)).toHaveText('Left out1 record');
  expect(await ignored(page)).toEqual([ADC_ID]);
});

test('a backup has the decision that is still being written', async ({ page }) => {
  await openBoardWith(page, FILES);
  const resume = await holdWrite(page, '2026-W51.json');
  await leaveOut(page, 'Bring up the ADC');
  await boardMenu(page, 'Storage');
  const download = page.waitForEvent('download');
  await page.click('#st-export');
  await resume();
  const zip = await (await download).path();
  await expect.poll(() => ignored(page)).toEqual([ADC_ID]);
  const kept = await readStored(page, SNAPSHOT);
  await removeStored(page, SNAPSHOT);
  page.on('dialog', d => d.accept());
  await page.setInputFiles('#importzip', zip);
  await expect(page.locator('#st-msg')).toHaveText(/^Imported/);
  expect(await readStored(page, SNAPSHOT)).toBe(kept);
});

test('a decision on its way stays in its own folder', async ({ page }) => {
  await openBoardWith(page, FILES);
  const resume = await holdWrite(page, '2026-W51.json');
  await leaveOut(page, 'Bring up the ADC');
  await leaveOut(page, 'bench bring-up');
  await writeStored(page, { '2026-W51.md': REPORT.replace('Alpha', 'Gamma') }, 'other-folder');
  await page.evaluate(() => {
    window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('other-folder');
  });
  await boardMenu(page, 'Storage');
  await page.click('#st-folder');
  await resume();
  await expect(editor(page)).toHaveValue(/Gamma/);
  expect((await ignored(page)).toSorted()).toEqual([NOTE_ID, ADC_ID].toSorted());
  await expect(readStored(page, SNAPSHOT, 'other-folder')).rejects.toThrow();
});
