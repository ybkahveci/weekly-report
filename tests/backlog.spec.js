/*
 * backlog.spec: planned work waits in backlog.md, under the Upcoming field.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import {
  boardMenu, choose, clipboard, copyEmail, downloadEml, editor, field, listStored, openBacklog, openWeek, openWith,
  preview, readStored, reload, removeStored, renameReport, showText, writeStored,
} from './helpers.js';

const FORMAT = await readFile(new URL('../REPORT-FORMAT.md', import.meta.url), 'utf8');
const EXAMPLE = FORMAT.match(/### Backlog file\n\n```text\n([\s\S]*?)```/)[1];

const report = week => `---\nweek: ${week}\n---\n
## Alpha receiver - 3 days\nThis week:\n- Bench work\n\nStatus:\n- Ongoing\n\nUpcoming:\n- Field trial\n
## Gamma docs - 1 day\nThis week:\n- Wrote the manual\n\nStatus:\n- Ongoing\n\nUpcoming:\n- \n
## Others - 1 day\n- Weekly meeting\n`;
const FILES = { '2026-W50.md': report(50), '2026-W51.md': report(51) };
const fold = page => page.locator('#bbacklog .bfold');
const count = page => page.locator('#bbacklog .bfold .brm');
const status = page => page.locator('#status');
const stored = page => readStored(page, 'backlog.md');
const comeBack = page => page.evaluate(() => window.dispatchEvent(new Event('focus')));
/* the browser's own save pause, over and nothing left to write */
const saved = page => expect(page.locator('#dirty')).toBeHidden();

test('the first entry creates the file with the heading of its Project', async ({ page }) => {
  await openWith(page, FILES);
  await expect(count(page)).toHaveText('0');
  await expect(field(page, 'backlog')).toHaveCount(0);
  await fold(page).click();
  await expect(fold(page)).toHaveAttribute('aria-expanded', 'true');
  await field(page, 'backlog').click();
  expect(await listStored(page)).not.toContain('backlog.md');
  await page.keyboard.type('Field test:');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Book the range');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Charge the batteries');
  await expect(field(page, 'backlog')).toHaveValue('- Field test:\n    - Book the range\n    - Charge the batteries');
  await expect(count(page)).toHaveText('2');
  await expect.poll(() => stored(page).catch(() => null)).toBe(
    '## Alpha receiver\n\n- Field test:\n    - Book the range\n    - Charge the batteries\n');
  await saved(page);
  expect(await readStored(page, '2026-W51.md')).toBe(report(51));

  /* before the week is confirmed as after it, and for a Project shown as one field */
  await showText(page);
  await editor(page).fill(report(51).replace('3 days', '_ days'));
  await page.locator('#bviews button', { hasText: 'Fields' }).click();
  await expect(page.locator('#bmain')).toHaveText('Yes, that was my week');
  await expect(count(page)).toHaveText('2');
  await choose(page, 'Others');
  await expect(count(page)).toHaveText('0');
  await field(page, 'backlog').click();
  await page.keyboard.type('Order shelves');
  await expect.poll(() => stored(page)).toMatch(/batteries\n\n## Others\n\n- Order shelves\n$/);
});

test('the example of the Report format reads as it says', async ({ page }) => {
  await openWith(page, { ...FILES, 'backlog.md': EXAMPLE });
  await expect(count(page)).toHaveText('3');
  await openBacklog(page);
  await expect(field(page, 'backlog')).toHaveValue(
    '- Field test:\n    - Book the range\n    - Charge the batteries\n- Second prototype');
  await choose(page, 'Gamma docs');
  await expect(count(page)).toHaveText('1');
  await expect(field(page, 'backlog')).toHaveValue('- Installation guide');
  await choose(page, 'Others');
  await expect(field(page, 'backlog')).toHaveValue('');
});

test('a Backlog only looked at stays the same to the byte', async ({ page }) => {
  const odd = 'Notes to myself\n- [ ] not a Project\n\n\n## Beta tooling – 2,5 Days\n\n\n* Star\n\t* Tab\n   \n\n' +
    '## ALPHA receiver\n1. One\n```md\n## In code\n```\n\n\n\n## Gamma docs\n-\n## Others - _ days\n\n   Loose text   ';
  await openWith(page, FILES);
  for (const text of [odd, odd.replace(/\n/g, '\r\n'), EXAMPLE, '', '## Alpha receiver']) {
    await writeStored(page, { 'backlog.md': text });
    await reload(page);
    await openBacklog(page);
    for (const name of ['Alpha receiver', 'Gamma docs', 'Others']) {
      await choose(page, name);
      await field(page, 'backlog').focus();
      await field(page, 'backlog').blur();
    }
    await page.keyboard.press('Control+s');
    await comeBack(page);
    /* a change and its undo leave no trace either */
    await field(page, 'backlog').focus();
    await page.keyboard.type('x');
    await expect.poll(() => stored(page)).not.toBe(text);
    await saved(page);
    await page.keyboard.press('Control+z');
    await expect.poll(() => stored(page)).toBe(text);
  }
});

test('an edit rewrites its own Project and keeps what was added by hand', async ({ page }) => {
  await openWith(page, { ...FILES, 'backlog.md': EXAMPLE });
  await openBacklog(page);
  await field(page, 'backlog').fill('- Second prototype');
  await writeStored(page, { 'backlog.md': `${EXAMPLE}- From the train\n` });
  await expect.poll(() => stored(page)).toBe(`${EXAMPLE}- From the train\n`
    .replace(/- Field test:[\s\S]*batteries\n/, ''));
  await choose(page, 'Gamma docs');
  await expect(field(page, 'backlog')).toHaveValue('- Installation guide\n- From the train');

  /* a file with Windows line endings keeps them */
  await writeStored(page, { 'backlog.md': EXAMPLE.replace(/\n/g, '\r\n') });
  await comeBack(page);
  await expect(field(page, 'backlog')).toHaveValue('- Installation guide');
  await field(page, 'backlog').fill('- Installation guide\n- Index');
  await expect.poll(() => stored(page)).toBe(`${EXAMPLE}- Index\n`.replace(/\n/g, '\r\n'));
});

test('a changed list is taken over, and the author chooses when both changed', async ({ page }) => {
  await openWith(page, { ...FILES, 'backlog.md': EXAMPLE });
  await openBacklog(page);
  const byHand = text => EXAMPLE.replace('- Second prototype', `- Second prototype\n- ${text}`);
  await writeStored(page, { 'backlog.md': byHand('Third prototype') });
  await comeBack(page);
  await expect(field(page, 'backlog')).toHaveValue(/- Second prototype\n- Third prototype$/);

  const disk = page.locator('#bbacklog .bldisk');
  const conflict = async (mine, theirs) => {
    await field(page, 'backlog').fill(mine);
    await writeStored(page, { 'backlog.md': byHand(theirs) });
    await expect(disk).toContainText(theirs);
    await expect(status(page)).toHaveText('The Backlog of Alpha receiver changed on disk too: choose which text stays');
  };
  await conflict('- Mine', 'Theirs');
  /* the caret stays where the author types */
  await expect(field(page, 'backlog')).toBeFocused();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(', still typing');
  await page.waitForTimeout(800);
  expect(await stored(page)).toBe(byHand('Theirs'));
  /* nothing leaves for another Report or folder while a text waits */
  await page.locator('#bprev').click();
  await expect(status(page)).toHaveText(/^Open failed: choose which Backlog of Alpha receiver stays/);
  await expect(page.locator('#bname')).toHaveText('Week 51');

  /* the choice is for the version that was shown */
  await writeStored(page, { 'backlog.md': byHand('Newer') });
  await disk.locator('button', { hasText: 'Save my text' }).click();
  await expect(disk).toContainText('Newer');
  expect(await stored(page)).toBe(byHand('Newer'));
  await disk.locator('button', { hasText: 'Save my text' }).click();
  await expect(disk).toHaveCount(0);
  await expect.poll(() => stored(page)).toBe(EXAMPLE.replace(/- Field test:[\s\S]*prototype/, '- Mine, still typing'));

  await writeStored(page, { 'backlog.md': EXAMPLE });
  await comeBack(page);
  await conflict('- Mine again', 'Kept');
  await disk.locator('button', { hasText: 'Use disk' }).click();
  await expect(disk).toHaveCount(0);
  await expect(field(page, 'backlog')).toHaveValue(/- Second prototype\n- Kept$/);
  expect(await stored(page)).toBe(byHand('Kept'));
  await saved(page);
});

test('a heading finds its Project by case, alias and with Days, and two are one list', async ({ page }) => {
  await openWith(page, {
    ...FILES, '.project-aliases.json': JSON.stringify({ 'Old receiver': 'Alpha receiver' }),
    'backlog.md': '## old Receiver - 2 days\n- One\n\n## Beta\n- Not this\n\n## ALPHA RECEIVER\n\n- Two\n\n## Gamma docs\n- Three\n',
  });
  await expect(count(page)).toHaveText('2');
  await openBacklog(page);
  await expect(field(page, 'backlog')).toHaveValue('- One\n- Two');
  await field(page, 'backlog').fill('- One\n- Two and a half');
  await expect.poll(() => stored(page)).toBe(
    '## old Receiver - 2 days\n- One\n- Two and a half\n\n## Beta\n- Not this\n\n## Gamma docs\n- Three\n');
});

test('a heading or a code block typed in it stays in its Project', async ({ page }) => {
  await openWith(page, { ...FILES, 'backlog.md': EXAMPLE });
  await openBacklog(page);
  await field(page, 'backlog').fill('- One\n## Gamma docs\n- Two\n```\nint x;');
  await expect.poll(() => stored(page)).toContain('int x;\n```\n\n## Gamma docs\n\n- Installation guide\n');
  await saved(page);
  await field(page, 'backlog').blur();
  await reload(page);
  await expect(count(page)).toHaveText('3');
  await choose(page, 'Gamma docs');
  await expect(count(page)).toHaveText('1');
});

test('only the newest Report shows the Backlog or writes it', async ({ page }) => {
  await openWith(page, { ...FILES, 'backlog.md': EXAMPLE });
  await expect(fold(page)).toBeVisible();
  await openWeek(page, 50);
  await expect(field(page, 'upcoming')).toBeVisible();
  await expect(fold(page)).toBeHidden();
  await field(page, 'upcoming').fill('- Changed');
  await expect.poll(() => readStored(page, '2026-W50.md')).toContain('- Changed');
  expect(await stored(page)).toBe(EXAMPLE);

  /* a newer Report arrives by sync */
  await openWeek(page, 51);
  await expect(fold(page)).toBeVisible();
  await writeStored(page, { '2026-W52.md': report(52) });
  await comeBack(page);
  await expect(fold(page)).toBeHidden();
  await openWeek(page, 52);
  await expect(count(page)).toHaveText('3');
});

test('the week list names a sync conflict copy, not the file itself', async ({ page }) => {
  const copies = ['backlog (1).md', 'backlog-pc-conflict.md', 'backlog.sync-conflict-20261223-101010-ABCDEFG.md'];
  await openWith(page, { ...FILES, 'backlog.md': EXAMPLE, ...Object.fromEntries(copies.map(f => [f, EXAMPLE])) });
  await page.click('#bname');
  await expect(page.locator('#bweeks .bwrow.other')).toHaveText(
    copies.map(f => `${f}not a Report: looks like a copy of backlog.md`).sort().reverse());
});

test('a folder with only a Backlog has no Report yet', async ({ page }) => {
  await openWith(page, { 'backlog.txt': '' });
  await writeStored(page, { 'backlog.md': EXAMPLE });
  await reload(page);
  await expect(page.locator('#empty')).toBeVisible();
  await page.locator('#empty-new').click();
  await expect(page.locator('#bname')).toHaveText(/^Week/);
  await expect(count(page)).toHaveText('0');
  expect(await stored(page)).toBe(EXAMPLE);
});

test('nothing of the Backlog is in the Email', async ({ page }) => {
  await openWith(page, { ...FILES, 'backlog.md': EXAMPLE });
  await openBacklog(page);
  await field(page, 'backlog').focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' in secret');
  await expect(preview(page).getByText('Weekly meeting')).toBeVisible();
  await copyEmail(page);
  await expect(status(page)).toHaveText(/^Copied/);
  const { html, plain } = await clipboard(page);
  const eml = await downloadEml(page);
  for (const text of [html, plain, eml.html]) {
    expect(text).toContain('Field trial');
    expect(text).not.toMatch(/Second prototype|secret|Book the range|Installation|Backlog/i);
  }
});

test('Storage carries the Backlog out and in again', async ({ page }) => {
  await openWith(page, { ...FILES, 'backlog.md': EXAMPLE });
  await openBacklog(page);
  await field(page, 'backlog').fill('- Second prototype\n- Typed just now');
  await boardMenu(page, 'Storage');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#st-export')]);
  const zip = await dl.path();
  await removeStored(page, 'backlog.md');
  page.on('dialog', d => d.accept());
  await page.setInputFiles('#importzip', zip);
  await expect(page.locator('#st-msg')).toHaveText(/^Imported/);
  expect(await stored(page)).toContain('- Second prototype\n- Typed just now\n\n## Gamma docs');
  await page.click('#st-close');
  await expect(count(page)).toHaveText('2');
});

test('Undo takes typing back and leaves what another hand changed', async ({ page }) => {
  await openWith(page, FILES);
  await openBacklog(page);
  await field(page, 'backlog').click();
  await page.keyboard.type('Second prototype');
  await expect.poll(() => stored(page).catch(() => null)).toContain('Second prototype');
  await saved(page);
  await page.keyboard.press('Control+z');
  await expect.poll(() => listStored(page)).not.toContain('backlog.md');
  await expect(count(page)).toHaveText('0');
  await page.keyboard.press('Control+y');
  await expect.poll(() => stored(page).catch(() => null)).toBe('## Alpha receiver\n\n- Second prototype\n');
  await expect(editor(page)).toHaveValue(report(51));

  /* another Project changed by hand does not stand in the way; the same one does */
  await writeStored(page, { 'backlog.md': '## Beta\n- By hand\n\n## Alpha receiver\n\n- Second prototype\n' });
  await page.keyboard.press('Control+z');
  await expect.poll(() => stored(page)).toBe('## Beta\n- By hand\n\n## Alpha receiver\n');
  await page.keyboard.press('Control+y');
  await expect.poll(() => stored(page)).toContain('- Second prototype');
  await saved(page);
  const byHand = '## Alpha receiver\n\n- Second prototype, reworded\n';
  await writeStored(page, { 'backlog.md': byHand });
  await page.keyboard.press('Control+z');
  await expect(status(page)).toHaveText('Not undone: the Backlog of Alpha receiver has changed since');
  expect(await stored(page)).toBe(byHand);

  /* nor is it in the way of what was done before it */
  await field(page, 'status').fill('- In review');
  await page.waitForTimeout(1100);
  await field(page, 'backlog').fill('- Mine');
  await saved(page);
  await writeStored(page, { 'backlog.md': byHand });
  await page.keyboard.press('Control+z');
  await expect(status(page)).toHaveText(/^Not undone/);
  await page.keyboard.press('Control+z');
  await expect(field(page, 'status')).toHaveValue('- Ongoing');
  expect(await stored(page)).toBe(byHand);
});

test('a key opens the Backlog to write in it, and folds it again', async ({ page }) => {
  await openWith(page, { ...FILES, 'backlog.md': EXAMPLE });
  await expect(page.locator('#bmain')).toHaveText('Copy email');
  await page.keyboard.press('b');
  await expect(field(page, 'backlog')).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press('b');
  await expect(field(page, 'backlog')).toHaveCount(0);
  await page.keyboard.press('?');
  await expect(page.locator('#helpview')).toContainText('Backlog');
});

test('a write the folder refuses keeps the typed text', async ({ page }) => {
  await openWith(page, { ...FILES, 'backlog.md': EXAMPLE });
  await openBacklog(page);
  await page.evaluate(() => {
    window.refuse = true;
    const original = FileSystemFileHandle.prototype.createWritable;
    FileSystemFileHandle.prototype.createWritable = async function (...args) {
      if (window.refuse && this.name === 'backlog.md') throw new Error('the disk is full');
      return original.apply(this, args);
    };
  });
  await field(page, 'backlog').fill('- Second prototype');
  await expect(status(page)).toHaveText('Save failed: the disk is full');
  await expect(field(page, 'backlog')).toHaveValue('- Second prototype');
  await expect(page.locator('#dirty')).toBeVisible();
  expect(await stored(page)).toBe(EXAMPLE);
  await page.evaluate(() => { window.refuse = false; });
  await comeBack(page);
  await expect.poll(() => stored(page)).not.toBe(EXAMPLE);
  await saved(page);
});

test('a Report cannot take the Backlog\'s name, in any case', async ({ page }) => {
  await openWith(page, FILES);
  /* some folders take both spellings for one file */
  for (const name of ['backlog.md', 'Backlog']) {
    const said = [];
    const answer = d => { said.push(d.message()); d.accept(name); };
    page.on('dialog', answer);
    await renameReport(page);
    await expect.poll(() => said.at(-1)).toBe('Invalid file name');
    page.off('dialog', answer);
  }
  expect((await listStored(page)).filter(f => f.endsWith('.md'))).toEqual(['2026-W50.md', '2026-W51.md']);
});
