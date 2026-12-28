/*
 * disk.spec: the open Report changing on disk, as folder sync would do it.
 *
 * The page clock is installed so autosave runs only when a test advances
 * time, which makes "unsaved edits" a state the test controls.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  caretAfter, clickEml, clipboard, copyEmail, editor, expectOpen, holdWrite, insertAfter, listStored, openFile, openWith,
  preview, readStored, removeStored, setClipboard, writeStored,
} from './helpers.js';

const MINE = '---\nweek: 47\n---\n\n## Alpha receiver - 5 days\n- Bench work\n';
const THEIRS = MINE.replace('- Bench work', '- Bench work\n- Synced from the laptop');
const status = page => page.locator('#status');
const bar = page => page.locator('#diskbar');
/* the browser fires this when the author comes back to the window */
const comeBack = page => page.evaluate(() => window.dispatchEvent(new Event('focus')));

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-19T09:00:00Z') });
});

test('a change on disk reloads a clean editor in place', async ({ page }) => {
  await openWith(page, { '2026-W47.md': MINE, '2026-W46.md': MINE });
  await writeStored(page, { '2026-W47.md': THEIRS });
  await comeBack(page);
  await expect(status(page)).toHaveText('Updated from disk');
  await expect(editor(page)).toHaveValue(THEIRS);
  await expect(preview(page).getByText('Synced from the laptop')).toBeVisible();
  await page.clock.runFor(2000);
  expect(await readStored(page, '2026-W47.md')).toBe(THEIRS);
  await expect(bar(page)).toBeHidden();
});

test('Undo stops at a reload from disk, so it never brings the older text back', async ({ page }) => {
  await openWith(page, { '2026-W47.md': MINE });
  await expect(page.locator('#bstrip .bp')).toHaveCount(1);
  await caretAfter(page, '- Bench work');
  await page.keyboard.type(' done');
  await page.clock.runFor(1000);
  await expect(status(page)).toHaveText('Saved');
  const synced = MINE.replace('- Bench work', '- Bench work done\n- Synced from the laptop');
  await writeStored(page, { '2026-W47.md': synced });
  await comeBack(page);
  await expect(editor(page)).toHaveValue(synced);
  await page.keyboard.press('Control+z');
  await expect(editor(page)).toHaveValue(synced);
});

test('a Report with Windows line endings reloads like any other', async ({ page }) => {
  const crlf = text => text.replace(/\n/g, '\r\n');
  await openWith(page, { '2026-W47.md': crlf(MINE) });
  await writeStored(page, { '2026-W47.md': crlf(THEIRS) });
  await comeBack(page);
  await expect(status(page)).toHaveText('Updated from disk');
  await expect(editor(page)).toHaveValue(THEIRS);
  await expect(bar(page)).toBeHidden();
});

test('a file that matches the editor text is in sync', async ({ page }) => {
  await openWith(page, { '2026-W47.md': MINE });
  await insertAfter(page, '- Bench work', '\n- Synced from the laptop');
  await writeStored(page, { '2026-W47.md': THEIRS });
  await comeBack(page);
  await page.clock.runFor(1000);
  await expect(status(page)).toHaveText('Saved');
  await expect(bar(page)).toBeHidden();
  expect(await readStored(page, '2026-W47.md')).toBe(THEIRS);
});

test('diverging edits pause autosave until the author chooses', async ({ page }) => {
  await openWith(page, { '2026-W47.md': MINE });
  await caretAfter(page, '- Bench work');
  await page.keyboard.type('\n- My own line');
  await writeStored(page, { '2026-W47.md': THEIRS });
  await comeBack(page);
  await expect(bar(page)).toContainText('Changed on disk: autosave paused');
  await expect(page.locator('#diskview')).toHaveValue(THEIRS);
  await expect(editor(page)).toHaveValue(/- My own line/);
  await page.keyboard.type(' still typing');
  await page.clock.runFor(2000);
  expect(await readStored(page, '2026-W47.md')).toBe(THEIRS);

  await page.click('#disk-mine');
  await expect(status(page)).toHaveText('Saved my text');
  await expect(bar(page)).toBeHidden();
  expect(await readStored(page, '2026-W47.md')).toContain('- My own line still typing');
});

/* OneDrive does this when the editor saves again while the last save is
   uploaded: it downloads what it uploaded over the newer file */
async function syncBringsBackMyOlderText(page) {
  await openWith(page, { '2026-W47.md': MINE });
  await caretAfter(page, '- Bench work');
  await page.keyboard.type('\n- First');
  await page.clock.runFor(1000);
  await expect(status(page)).toHaveText('Saved');
  const uploaded = await readStored(page, '2026-W47.md');
  await page.keyboard.type('\n- Second');
  await page.clock.runFor(1000);
  await expect.poll(() => readStored(page, '2026-W47.md')).toContain('Second');
  await writeStored(page, { '2026-W47.md': uploaded });
}

test('an older copy of my own text from the sync is written over, not a conflict', async ({ page }) => {
  await syncBringsBackMyOlderText(page);
  await page.keyboard.type('\n- Third');
  await page.clock.runFor(1000);
  await expect(status(page)).toHaveText('Saved');
  await expect(bar(page)).toBeHidden();
  expect(await readStored(page, '2026-W47.md')).toBe(await editor(page).inputValue());
  await expect(editor(page)).toHaveValue(/First[^]*Second[^]*Third/);
});

test('an older copy of my own text from the sync does not take back what was saved', async ({ page }) => {
  await syncBringsBackMyOlderText(page);
  await comeBack(page);
  await page.clock.runFor(1000);
  await expect(status(page)).toHaveText('Saved');
  await expect(editor(page)).toHaveValue(/First[^]*Second/);
  await expect(bar(page)).toBeHidden();
  expect(await readStored(page, '2026-W47.md')).toBe(await editor(page).inputValue());
});

test('Use disk discards the unsaved edits', async ({ page }) => {
  await openWith(page, { '2026-W47.md': MINE });
  await caretAfter(page, '- Bench work');
  await page.keyboard.type('\n- My own line');
  await writeStored(page, { '2026-W47.md': THEIRS });
  await comeBack(page);
  await page.click('#disk-use');
  await expect(editor(page)).toHaveValue(THEIRS);
  await page.clock.runFor(2000);
  expect(await readStored(page, '2026-W47.md')).toBe(THEIRS);
});

test('a choice is rechecked and a newer disk version is shown instead', async ({ page }) => {
  await openWith(page, { '2026-W47.md': MINE });
  await caretAfter(page, '- Bench work');
  await page.keyboard.type('\n- My own line');
  await writeStored(page, { '2026-W47.md': THEIRS });
  await comeBack(page);
  await expect(bar(page)).toBeVisible();
  const newer = THEIRS + '- And a third machine\n';
  await writeStored(page, { '2026-W47.md': newer });
  await page.click('#disk-mine');
  await expect(status(page)).toHaveText('Changed on disk again: review the new version');
  await expect(page.locator('#diskview')).toHaveValue(newer);
  expect(await readStored(page, '2026-W47.md')).toBe(newer);
});

test('a change synced while an autosave is written is a choice, not lost', async ({ page }) => {
  await openWith(page, { '2026-W47.md': MINE });
  await caretAfter(page, '- Bench work');
  await page.keyboard.type('\n- My own line');
  const resume = await holdWrite(page, '2026-W47.md');
  await page.clock.runFor(1000);
  await page.waitForFunction(() => window.letWrite);
  await writeStored(page, { '2026-W47.md': THEIRS });
  await resume();
  await expect(bar(page)).toContainText('Changed on disk: autosave paused');
  await expect(page.locator('#diskview')).toHaveValue(THEIRS);
  await expect(editor(page)).toHaveValue(/- My own line/);
  expect(await readStored(page, '2026-W47.md')).toBe(THEIRS);
});

test('a change synced while my text is saved over the disk version is shown first', async ({ page }) => {
  await openWith(page, { '2026-W47.md': MINE });
  await caretAfter(page, '- Bench work');
  await page.keyboard.type('\n- My own line');
  await writeStored(page, { '2026-W47.md': THEIRS });
  await comeBack(page);
  await expect(bar(page)).toBeVisible();
  const resume = await holdWrite(page, '2026-W47.md');
  await page.click('#disk-mine');
  await page.waitForFunction(() => window.letWrite);
  const newer = THEIRS + '- And a third machine\n';
  await writeStored(page, { '2026-W47.md': newer });
  await resume();
  await expect(status(page)).toHaveText('Changed on disk again: review the new version');
  await expect(page.locator('#diskview')).toHaveValue(newer);
  expect(await readStored(page, '2026-W47.md')).toBe(newer);
  await page.click('#disk-mine');
  await expect(status(page)).toHaveText('Saved my text');
  expect(await readStored(page, '2026-W47.md')).toContain('- My own line');
});

test('switching Reports is refused while a conflict is open', async ({ page }) => {
  await openWith(page, { '2026-W47.md': MINE, '2026-W46.md': MINE });
  await caretAfter(page, '- Bench work');
  await page.keyboard.type('\n- My own line');
  await writeStored(page, { '2026-W47.md': THEIRS });
  await comeBack(page);
  await expect(bar(page)).toBeVisible();
  await openFile(page, '2026-W46.md');
  await expect(status(page)).toHaveText('Open failed: resolve the change on disk first');
  await expectOpen(page, '2026-W47.md');
  await expect(editor(page)).toHaveValue(/- My own line/);
});

test('a missing file pauses writes and is never recreated', async ({ page }) => {
  await openWith(page, { '2026-W47.md': MINE, '2026-W46.md': MINE });
  await removeStored(page, '2026-W47.md');
  await caretAfter(page, '- Bench work');
  await page.keyboard.type('\n- Keep me');
  await page.clock.runFor(1000);
  await expect(bar(page)).toContainText('cannot be read on disk');
  expect(await listStored(page)).toEqual(['2026-W46.md']);
  await expect(editor(page)).toHaveValue(/- Keep me/);
  await page.click('#disk-retry');
  await expect(bar(page)).toBeVisible();
  await writeStored(page, { '2026-W47.md': MINE });
  await page.click('#disk-retry');
  await expect(bar(page)).toBeHidden();
  await page.clock.runFor(1000);
  await expect(status(page)).toHaveText('Saved');
  expect(await readStored(page, '2026-W47.md')).toContain('- Keep me');
});

test('Copy email stops after a reload and while a conflict is open', async ({ page }) => {
  await openWith(page, { '2026-W47.md': MINE });
  await setClipboard(page, 'nothing copied');
  await writeStored(page, { '2026-W47.md': THEIRS });
  await copyEmail(page);
  await expect(status(page)).toHaveText('Updated from disk: review and try again');
  expect((await clipboard(page)).plain).toBe('nothing copied');
  await expect(editor(page)).toHaveValue(THEIRS);
  await copyEmail(page);
  await expect(status(page)).toHaveText(/^Copied/);
  expect((await clipboard(page)).html).toContain('Synced from the laptop');

  await caretAfter(page, '- Synced from the laptop');
  await page.keyboard.type('\n- My own line');
  await writeStored(page, { '2026-W47.md': MINE });
  await setClipboard(page, 'nothing copied');
  await copyEmail(page);
  await expect(status(page)).toHaveText('Not copied: resolve the change on disk first');
  let downloads = 0;
  page.on('download', () => downloads++);
  await clickEml(page);
  await expect(status(page)).toHaveText('Not downloaded: resolve the change on disk first');
  expect(downloads).toBe(0);
  expect((await clipboard(page)).plain).toBe('nothing copied');
});

test('starting a Missing week never drops text that waits for a conflict', async ({ page }) => {
  await openWith(page, { '2026-W45.md': MINE.replace('47', '45'), '2026-W47.md': MINE });
  await caretAfter(page, '- Bench work');
  await page.keyboard.type('\n- My own line');
  await writeStored(page, { '2026-W47.md': THEIRS });
  await comeBack(page);
  await expect(bar(page)).toBeVisible();
  await page.click('#bname');
  await page.locator('#bweeks .bwrow', { hasText: 'Week 46' }).locator('button', { hasText: 'Create' }).click();
  await expect(status(page)).toHaveText('New week failed: resolve the change on disk first');
  await expectOpen(page, '2026-W47.md');
  await expect(editor(page)).toHaveValue(/- My own line/);
  expect(await listStored(page)).toEqual(['2026-W45.md', '2026-W47.md']);
});
