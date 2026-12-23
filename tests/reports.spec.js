/*
 * reports.spec: only a Report's name makes a file a Report, everywhere in
 * the editor.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  boardMenu, clipboard, copyEmail, editor, expectOpen, failWrite, holdRead, holdWrite, insertAfter, leaveOut, listStored,
  newWeek, openBoardWith, openFile, openText, openWith, preview, readStored, removeStored, renameReport, setClipboard,
  showEmail, writeStored,
} from './helpers.js';

const ALPHA = `---
week: 41
productivity: steady
---

## Alpha receiver - 3 days
This week:
- Brought up the front end
`;

const GAMMA = `---
week: 53
productivity: busy
---

## Gamma docs - 5 days
This week:
- Wrote the manual
`;

const status = page => page.locator('#status');
const row = (page, name) => page.locator('#bweeks .bwrow').filter({ has: page.locator('b', { hasText: name }) }).first();

test('the list of weeks says why a file is not a Report', async ({ page }) => {
  const reasons = {
    '2025-W53.md': '2025 has no week 53',
    '2026-W00.md': '2026 has no week 00',
    '2026-W42-41.md': 'week 41 does not come after week 42',
    '2026-W41 (1).md': 'looks like a copy of 2026-W41.md',
    '2026-W41-pc-conflict.md': 'looks like a copy of 2026-W41.md',
    'notes.md': 'Reports are named like 2026-W41.md',
  };
  const files = { '2026-W41.md': ALPHA };
  for (const name of Object.keys(reasons)) files[name] = ALPHA;
  await openWith(page, files);
  await page.click('#bname');
  for (const [name, reason] of Object.entries(reasons)) {
    await expect(row(page, name)).toHaveText(`${name}not a Report: ${reason}`);
  }
  expect(await listStored(page)).toEqual(Object.keys(files).sort());
});

test('export refuses a copy and still sends its Report', async ({ page }) => {
  await openWith(page, { '2026-W41.md': ALPHA, '2026-W41 (1).md': ALPHA });
  await openFile(page, '2026-W41 (1).md');
  await expect(editor(page)).toHaveValue(ALPHA);
  const reason = 'not a Report: looks like a copy of 2026-W41.md';
  await setClipboard(page, 'nothing copied');
  await copyEmail(page);
  await expect(status(page)).toHaveText(`Not copied: ${reason}`);
  expect((await clipboard(page)).plain).toBe('nothing copied');
  await expect(page.locator('#beml')).toHaveCount(0);

  await openFile(page, '2026-W41.md');
  await expect(editor(page)).toHaveValue(ALPHA);
  /* the text is the same, the Email is not: only a Report's has its dates */
  await expect(preview(page).locator('body')).not.toContainText('looks like a copy');
  await copyEmail(page);
  await expect(status(page)).toHaveText(/^Copied/);
});

test('a name for a week its year lacks never seeds the next Draft', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-01-01T09:00:00Z'));
  await openWith(page, { '2025-W52.md': ALPHA, '2025-W53.md': GAMMA });
  await newWeek(page);
  await page.fill('#wk-year', '2026');
  await page.fill('#wk-first', '1');
  await page.locator('#wk-create').click();
  await expectOpen(page, '2026-W01.md');
  const text = await readStored(page, '2026-W01.md');
  expect(text).toContain('## Alpha receiver');
  expect(text).not.toContain('Gamma');
});

test('a copy covers no week, and New week names it', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-08T09:00:00Z'));
  await openWith(page, { '2026-W41-pc-conflict.md': ALPHA });
  await newWeek(page);
  await page.fill('#wk-first', '41');
  await expect(page.locator('#wk-create')).toBeEnabled();
  await expect(page.locator('#wk-cover')).toHaveText(
    '2026-W41-pc-conflict.md: not a Report: looks like a copy of 2026-W41.md');
});

test('History counts a Report once beside its conflict copy', async ({ page }) => {
  await openWith(page, {
    '2026-W41.md': ALPHA,
    '2026-W41-pc-conflict.md': ALPHA,
    'notes.md': GAMMA,
  });
  await boardMenu(page, 'History');
  await expect(page.locator('#hv-meta')).toHaveText('1 report · 3 days total');
  await expect(page.locator('#hrange option')).toHaveText(['All time', '2026', '2026 Q4']);
});

const report = (week, body = '## Alpha receiver - 3 days\nThis week:\n- Brought up the front end\n') =>
  `---\n${week === null ? '' : `week: ${week}\n`}productivity: steady\n---\n\n${body}`;

test('overlapping Reports name each other and refuse export', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-15T09:00:00Z'));
  const both = { '2026-W41-42.md': report('41 & 42'), '2026-W42.md': report(42) };
  await openWith(page, both);
  await page.click('#bname');
  await expect(row(page, 'Weeks 41 & 42')).toContainText('week 42 is also covered by 2026-W42.md');
  await expect(row(page, 'Week 42')).toContainText('week 42 is also covered by 2026-W41-42.md');
  await page.keyboard.press('Escape');
  await openFile(page, '2026-W42.md');
  await expect(preview(page).getByText('week 42 is also covered by 2026-W41-42.md')).toBeVisible();
  await copyEmail(page);
  await expect(status(page)).toHaveText('Not copied: week 42 is also covered by 2026-W41-42.md');
  await newWeek(page);
  await page.fill('#wk-first', '42');
  await expect(page.locator('#wk-create')).toBeDisabled();
  await expect(page.locator('#wk-cover'))
    .toContainText('Week 42 is covered by 2026-W41-42.md and 2026-W42.md: remove or rename one');
  for (const [name, text] of Object.entries(both)) expect(await readStored(page, name)).toBe(text);
});

test('export checks the folder for overlaps at export time', async ({ page }) => {
  await openWith(page, { '2026-W41-42.md': report('41 & 42') });
  await expect(preview(page).getByText('Brought up the front end')).toBeVisible();
  await writeStored(page, { '2026-W42.md': report(42) });
  await copyEmail(page);
  await expect(status(page)).toHaveText('Not copied: week 42 is also covered by 2026-W42.md');
  await removeStored(page, '2026-W42.md');
  await copyEmail(page);
  await expect(status(page)).toHaveText(/^Copied/);
});

test('a week: that disagrees with the name refuses export but saves', async ({ page }) => {
  await openWith(page, { '2026-W41.md': report(40), '2026-W43.md': report(null) });
  await openFile(page, '2026-W41.md');
  const wrong = 'week: 40 does not match the name 2026-W41.md, which says 41';
  await expect(preview(page).getByText(wrong)).toBeVisible();
  await copyEmail(page);
  await expect(status(page)).toHaveText(`Not copied: ${wrong}`);
  await insertAfter(page, '- Brought up the front end', '\n- Tuned the filter');
  await showEmail(page);
  await expect.poll(() => readStored(page, '2026-W41.md')).toContain('- Tuned the filter');
  await editor(page).evaluate(ed => {
    const at = ed.value.indexOf('week: 40') + 'week: '.length;
    ed.focus();
    ed.setSelectionRange(at, at + 2);
    document.execCommand('insertText', false, '41');
  });
  await expect(preview(page).getByText(wrong)).toBeHidden();
  await copyEmail(page);
  await expect(status(page)).toHaveText(/^Copied/);

  await openFile(page, '2026-W43.md');
  const none = 'week: is missing; the name 2026-W43.md says 43';
  await expect(preview(page).getByText(none)).toBeVisible();
  await copyEmail(page);
  await expect(status(page)).toHaveText(`Not copied: ${none}`);
  expect(await readStored(page, '2026-W43.md')).toBe(report(null));
});

/* answers Rename's prompt with name and any confirmation with confirmAnswer */
function renameTo(page, name, confirmAnswer = true) {
  const asked = [];
  page.on('dialog', d => {
    asked.push(d.message());
    if (d.type() === 'prompt') return d.accept(name);
    return confirmAnswer ? d.accept() : d.dismiss();
  });
  return asked;
}

test('Rename to a Report name sets week: to match and says so', async ({ page }) => {
  await openWith(page, { 'notes.md': report(7), '2026-W40.md': report(40) });
  await openFile(page, 'notes.md');
  await expect(editor(page)).toHaveValue(report(7));
  renameTo(page, '2026-W41.md');
  await renameReport(page);
  await expect(status(page)).toHaveText('Renamed; week: set to 41');
  expect(await listStored(page)).toEqual(['2026-W40.md', '2026-W41.md']);
  expect(await readStored(page, '2026-W41.md')).toBe(report(41));
});

test('Rename to a range writes the two-week week:', async ({ page }) => {
  await openWith(page, { '2026-W41.md': report(41) });
  renameTo(page, '2026-W41-42.md');
  await renameReport(page);
  await expect(status(page)).toHaveText('Renamed; week: set to 41 & 42');
  expect(await readStored(page, '2026-W41-42.md')).toBe(report('41 & 42'));
});

test('Rename away from a Report name asks first', async ({ page }) => {
  await openWith(page, { '2026-W41.md': report(41) });
  const asked = renameTo(page, 'draft.md', false);
  await renameReport(page);
  await expect.poll(() => asked).toEqual(['New file name:',
    'draft.md is not a Report, so week 41 will no longer be covered. Rename anyway?']);
  expect(await listStored(page)).toEqual(['2026-W41.md']);
  page.removeAllListeners('dialog');
  renameTo(page, 'draft.md', true);
  await renameReport(page);
  await expect(status(page)).toHaveText('Renamed');
  expect(await listStored(page)).toEqual(['draft.md']);
  expect(await readStored(page, 'draft.md')).toBe(report(41));
});

test('another Report opened during a Rename stays, and is open afterwards', async ({ page }) => {
  await openWith(page, { '2026-W40.md': report(40), '2026-W41.md': report(41) });
  renameTo(page, '2026-W42.md');
  const resume = await holdWrite(page, '2026-W42.md');
  await renameReport(page);
  await page.waitForFunction(() => window.letWrite);
  await page.click('#bprev');
  await resume();
  await expectOpen(page, '2026-W40.md');
  await expect(editor(page)).toHaveValue(report(40));
  expect(await listStored(page)).toEqual(['2026-W40.md', '2026-W42.md']);
  expect(await readStored(page, '2026-W40.md')).toBe(report(40));
  expect(await readStored(page, '2026-W42.md')).toBe(report(42));
});

test('what is typed during a Rename goes along', async ({ page }) => {
  await openText(page, { '2026-W41.md': report(41) });
  renameTo(page, '2026-W42.md');
  const resume = await holdWrite(page, '2026-W42.md');
  await renameReport(page);
  await page.waitForFunction(() => window.letWrite);
  await insertAfter(page, 'Alpha receiver - 3 days', ' and a half');
  await resume();
  const typed = report(42).replace('3 days', '3 days and a half');
  await expect(editor(page)).toHaveValue(typed);
  await expect.poll(() => readStored(page, '2026-W42.md')).toBe(typed);
  expect(await listStored(page)).toEqual(['2026-W42.md']);
});

test('a Rename stops for a change synced meanwhile', async ({ page }) => {
  await openWith(page, { '2026-W41.md': report(41) });
  renameTo(page, '2026-W42.md');
  const resume = await holdWrite(page, '2026-W42.md');
  await renameReport(page);
  await page.waitForFunction(() => window.letWrite);
  await writeStored(page, { '2026-W41.md': `${report(41)}- Synced\n` });
  await resume();
  await expect(status(page)).toHaveText('Rename failed: the Report was updated from disk, look at it first');
  expect(await listStored(page)).toEqual(['2026-W41.md']);
  await expect(editor(page)).toHaveValue(/- Synced/);
});

test('a Rename does not replace a Report that takes the name meanwhile', async ({ page }) => {
  await openWith(page, { '2026-W41.md': report(41) });
  renameTo(page, '2026-W42.md');
  const resume = await holdWrite(page, '2026-W42.md');
  await renameReport(page);
  await page.waitForFunction(() => window.letWrite);
  const theirs = `${report(42)}- From the other machine\n`;
  await writeStored(page, { '2026-W42.md': theirs });
  await resume();
  await expect(status(page)).toHaveText('Rename failed: 2026-W42.md has just appeared in the folder');
  expect(await listStored(page)).toEqual(['2026-W41.md', '2026-W42.md']);
  expect(await readStored(page, '2026-W42.md')).toBe(theirs);
  expect(await readStored(page, '2026-W41.md')).toBe(report(41));
});

test('a Rename that cannot take the decisions along leaves all as it was', async ({ page }) => {
  await openBoardWith(page, {
    '2026-W41.md': report(41), 'capture.txt': '2026-10-06 @alphar 2h bench\n2026-10-07 @alphar 1h trial\n',
  });
  await leaveOut(page, 'bench');
  const snapshot = week => readStored(page, `.weekly-report/snapshots/2026-W${week}.json`).then(JSON.parse);
  await expect.poll(async () => (await snapshot(41)).decisions.ignore).toHaveLength(1);
  renameTo(page, '2026-W42.md');
  await failWrite(page, '2026-W42.json');
  await renameReport(page);
  await expect(status(page)).toHaveText('Rename failed: disk full');
  expect(await listStored(page)).toContain('2026-W41.md');
  expect(await listStored(page)).not.toContain('2026-W42.md');
  await expectOpen(page, '2026-W41.md');
  expect((await snapshot(41)).decisions.ignore).toHaveLength(1);

  await renameReport(page);
  await expect(status(page)).toHaveText(/^Renamed/);
  expect((await snapshot(42)).decisions.ignore).toHaveLength(1);
  await expect(snapshot(41)).rejects.toThrow();
});

test('what is typed while another Report is read is saved', async ({ page }) => {
  await openText(page, { '2026-W40.md': report(40), '2026-W41.md': report(41) });
  const resume = await holdRead(page, '2026-W40.md');
  await page.click('#bprev');
  await page.waitForFunction(() => window.letRead);
  await insertAfter(page, 'Alpha receiver - 3 days', ' and a half');
  await resume();
  await expectOpen(page, '2026-W40.md');
  await expect(editor(page)).toHaveValue(report(40));
  expect(await readStored(page, '2026-W41.md')).toContain('3 days and a half');
});

test('a look at the last Report that ends late leaves the next one alone', async ({ page }) => {
  await openWith(page, { '2026-W40.md': report(40), '2026-W41.md': report(41) });
  const resume = await holdRead(page, '2026-W41.md');
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await page.click('#bprev');
  await expectOpen(page, '2026-W40.md');
  await resume();
  await page.evaluate(() => diskQueue);
  await expect(editor(page)).toHaveValue(report(40));
  await expect(status(page)).toHaveText('');
});
