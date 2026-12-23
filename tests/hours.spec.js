/*
 * hours.spec: entries are read, added and changed at their hours of the day.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  block, blocks, choose, editor, expectOpen, failWrite, holdWrite, openBoardWith, readStored, record, recordMenu,
  refreshBoard, remembered, strip, summaryJson, tile, writeStored,
} from './helpers.js';

/* 2026-W51: Mon 14 Dec to Sun 20 Dec 2026 */
const REPORT = `---\nweek: 51\n---\n\n${['Alpha receiver', 'Beta', 'Others'].map(n =>
  `## ${n} - _ days\nThis week:\n- Work on ${n}\n`).join('\n')}`;
const commit = (repo, day, time, subject, hash = `${day}${time.replace(':', '')}a`) =>
  ({ repo, date: `2026-12-${day}`, time, hash, subject });
const LINES = [
  '2026-12-14 09:30-10:00 @others week planning',
  '2026-12-14 13:00-15:00 @alpha bench test',
  '2026-12-15 @beta 1h review',
];
const file = lines => `${lines.join('\n')}\n`;
const FILES = {
  '2026-W51.md': REPORT,
  'capture.txt': file(LINES),
  '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
    commits: [
      commit('alpha', '14', '14:10', 'bench: log the noise floor'),
      commit('alpha', '15', '10:20', 'lib: parser: handle case'), commit('alpha', '15', '11:25', 'lib: parser: keep the rest'),
    ],
    sessions: [{ tool: 'claude', repo: 'beta', dates: ['2026-12-16'], first: 'Plan the sweep', times: { '2026-12-16': ['15:00', '15:45'] } }],
  }),
  '.weekly-report/associations.json': remembered({ alpha: 'Alpha receiver', beta: 'Beta' }),
};
const HOUR = 52;
const capture = page => readStored(page, 'capture.txt');
const decisions = page => readStored(page, '.weekly-report/snapshots/2026-W51.json').then(t => JSON.parse(t).decisions);
const hours = (page, day) => page.locator(`.bcol[data-date="2026-12-${day}"] .bhours`);
const entry = (page, text) => page.locator('.bhours .bk.entry[data-id]', { hasText: text });
const form = page => page.locator('#note');
const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/* scrolls the hour into the middle and returns its place on the page */
async function at(page, day, time) {
  await page.locator('#bweek').evaluate((week, top) => { week.scrollTop = top; }, minutes(time) * HOUR / 60 - 120);
  const box = await hours(page, day).boundingBox();
  return { x: box.x + box.width * 0.6, y: box.y + minutes(time) * HOUR / 60 };
}
const click = async (page, day, time) => {
  const { x, y } = await at(page, day, time);
  await page.mouse.click(x, y);
};
async function drag(page, from, to, key = null) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  if (key) await page.keyboard.down(key);
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  if (key) await page.keyboard.up(key);
}
/* from one time to another of the same view */
async function dragHours(page, [day, from], [toDay, to], key) {
  const start = await at(page, day, from);
  const end = await hours(page, toDay).boundingBox();
  await drag(page, start, { x: end.x + end.width * 0.6, y: end.y + minutes(to) * HOUR / 60 }, key);
}
/* where a block stands, as hours */
const span = b => b.evaluate((el, hour) => {
  const clock = y => new Date(Math.round(y * 60 / hour) * 60000).toISOString().slice(11, 16);
  return `${clock(el.offsetTop)}-${clock(el.offsetTop + el.offsetHeight + 1)}`;
}, HOUR);

test.beforeEach(async ({ page }) => { await openBoardWith(page, FILES); });

test('what has hours stands at them, and the rest above', async ({ page }) => {
  expect(await span(entry(page, 'bench test'))).toBe('13:00-15:00');
  await expect(entry(page, 'bench test').locator('.bks')).toHaveText('13:00–15:002h');
  /* a commit made during an entry of its Project is that entry's work */
  expect(await blocks(page, '2026-12-14')).toEqual([['Others', '30m'], ['Alpha receiver', '2h']]);
  await expect(hours(page, '14').locator('.bmark')).toHaveAttribute('title', '14:10 alpha\nbench: log the noise floor');
  await expect(page.locator('.bcol[data-date="2026-12-14"] .bfree')).toHaveText('5h30m empty');

  /* two commits an hour apart are one stretch, a session another */
  const run = hours(page, '15').locator('.bk.run');
  await expect(run).toHaveText(/^≈ lib: parser2 commits in alpha/);
  expect(await span(run)).toBe('10:00-11:30');
  expect(await span(hours(page, '16').locator('.bk.run'))).toBe('15:00-16:00');
  await expect(page.locator('.bcol[data-date="2026-12-15"] .bstack .bk')).toHaveText(/^1hBetareview/);
  expect(await strip(page)).toEqual([['Alpha receiver', '1.25'], ['Beta', '1'], ['Others', '0']]);
});

test('a click on an empty hour adds an entry, a line, a block and a bullet', async ({ page }) => {
  await click(page, '16', '10:10');
  await expect(page.locator('#note-text')).toBeFocused();
  await expect(page.locator('#note-start')).toHaveValue('10:00');
  await expect(page.locator('#note-end')).toHaveValue('11:00');
  await page.keyboard.type('@beta supplier call');
  await expect(form(page).locator('[aria-pressed="true"]')).toHaveText('Beta');
  await page.keyboard.press('Enter');
  await expect(entry(page, 'supplier call')).toBeVisible();
  await expect(form(page)).toBeHidden();
  expect(await capture(page)).toBe(file([...LINES, '2026-12-16 10:00-11:00 @beta supplier call']));
  await expect(editor(page)).toHaveValue(/- Work on Beta\n- supplier call\n/);

  /* the file says the same after a Refresh */
  await refreshBoard(page);
  expect(await span(entry(page, 'supplier call'))).toBe('10:00-11:00');

  await click(page, '17', '09:10');
  await page.keyboard.type('field trip');
  await page.keyboard.press('Enter');
  await expect(entry(page, 'field trip')).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(entry(page, 'field trip')).toHaveCount(0);
  await expect.poll(() => capture(page)).toBe(file([...LINES, '2026-12-16 10:00-11:00 @beta supplier call']));
  await expect(editor(page)).not.toHaveValue(/field trip/);
});

test('an entry takes the gap it is put in, and never one that is taken', async ({ page }) => {
  await writeStored(page, { 'capture.txt': file([...LINES, '2026-12-14 10:45-12:00 @beta link review']) });
  await refreshBoard(page);
  await click(page, '14', '10:20');
  await expect(page.locator('#note-start')).toHaveValue('10:00');
  await expect(page.locator('#note-end')).toHaveValue('10:45');
  await page.keyboard.press('Escape');
  await expect(page.locator('.bk.draft')).toHaveCount(0);
  expect(await capture(page)).not.toContain('10:00-10:45');
});

test('typed hours, lengths and times of day set the entry', async ({ page }) => {
  await click(page, '17', '09:10');
  await page.keyboard.type('field trip 13:15-16:00');
  await expect(page.locator('#note-start')).toHaveValue('13:15');
  await expect(page.locator('#note-long')).toHaveText('2h45m');
  await page.locator('#note-start').fill('14');
  await page.locator('#note-end').fill('1530');
  await page.locator('#note-end').press('Enter');
  await expect(entry(page, 'field trip')).toBeVisible();
  expect(await capture(page)).toContain('2026-12-17 14:00-15:30 @alphareceiver field trip\n');
});

test('what only looks like a hint or a length stays in the words', async ({ page }) => {
  await click(page, '17', '09:10');
  await page.keyboard.type('call @bob about the mast @beta');
  await page.keyboard.press('Enter');
  await expect(entry(page, 'call @bob about the mast')).toBeVisible();
  expect(await capture(page)).toContain('2026-12-17 09:00-10:00 @beta call @bob about the mast\n');

  await writeStored(page, { 'capture.txt': '2026-12-17 13:00-14:00 @beta 2h soak test, started at 12:00-12:30\n' });
  await refreshBoard(page);
  await entry(page, '2h soak test').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' again');
  await expect(page.locator('#note-end')).toHaveValue('14:00');
  await page.keyboard.press('Enter');
  await expect(entry(page, 'again')).toBeVisible();
  expect(await capture(page)).toBe('2026-12-17 13:00-14:00 @beta 2h soak test, started at 12:00-12:30 again\n');
});

test('a word half typed leaves nothing behind when it becomes another', async ({ page }) => {
  await click(page, '17', '09:10');
  await page.keyboard.type('gap of 5m');
  await expect(page.locator('#note-end')).toHaveValue('09:05');
  await page.keyboard.type('m, for @b');
  await expect(page.locator('#note-end')).toHaveValue('10:00');
  await expect(form(page).locator('[aria-pressed="true"]')).toHaveText('Beta');
  await page.keyboard.type('ob');
  await expect(form(page).locator('[aria-pressed="true"]')).toHaveText('Alpha receiver');
  /* a Project picked by hand stays while the words go on */
  await page.keyboard.type(' @beta');
  await form(page).locator('#note-names button', { hasText: 'Others' }).click();
  await page.keyboard.type(' today');
  await page.keyboard.press('Enter');
  await expect(entry(page, 'gap of 5mm, for @bob today')).toBeVisible();
  expect(await capture(page)).toContain('2026-12-17 09:00-10:00 @others gap of 5mm, for @bob today\n');
});

test('a click or a drag elsewhere keeps what the form holds', async ({ page }) => {
  await entry(page, 'bench test').click();
  await page.keyboard.type('antenna test');
  await entry(page, 'week planning').click();
  await expect(page.locator('#note-text')).toHaveValue('week planning');
  await expect.poll(() => capture(page)).toBe(file([LINES[0], '2026-12-14 13:00-15:00 @alpha antenna test', LINES[2]]));
  await expect(form(page)).toBeVisible();
  await expect(page.locator('#note-text')).toHaveValue('week planning');

  await page.keyboard.press('End');
  await page.keyboard.type(' again');
  await dragHours(page, ['14', '14:00'], ['17', '14:00']);
  await expect(hours(page, '17').locator('.bk.entry[data-id]')).toHaveText(/^antenna test/);
  await expect(form(page)).toBeHidden();
  expect(await capture(page)).toBe(file(['2026-12-14 09:30-10:00 @others week planning again',
    '2026-12-17 13:00-15:00 @alpha antenna test', LINES[2]]));
});

test('what could not be written stays in the form and is written the next time', async ({ page }) => {
  await entry(page, 'bench test').click();
  await page.keyboard.type('antenna test');
  await failWrite(page, 'capture.txt');
  await page.keyboard.press('Enter');
  await expect(page.locator('#status')).toContainText('Not written: disk full');
  await expect(page.locator('#note-text')).toHaveValue('antenna test');
  await page.keyboard.press('Enter');
  await expect(entry(page, 'antenna test')).toBeVisible();
  expect(await capture(page)).toContain('2026-12-14 13:00-15:00 @alpha antenna test\n');
});

test('a drag over empty hours is as long as the drag', async ({ page }) => {
  await choose(page, 'Beta');
  await dragHours(page, ['17', '13:05'], ['17', '15:40']);
  await expect(page.locator('#note-text')).toBeFocused();
  await page.keyboard.type('range test');
  /* leaving the form keeps what is in it */
  await page.locator('#bname').hover();
  await choose(page, 'Others');
  await expect(entry(page, 'range test')).toBeVisible();
  expect(await capture(page)).toContain('2026-12-17 13:00-15:45 @beta range test\n');
});

test('an entry moves, stretches and changes hands in its own line', async ({ page }) => {
  await dragHours(page, ['14', '14:00'], ['17', '16:00']);
  await expect(hours(page, '17').locator('.bk.entry[data-id]')).toHaveText(/^bench test/);
  expect(await capture(page)).toBe(file([LINES[0], '2026-12-17 15:00-17:00 @alpha bench test', LINES[2]]));
  /* the commit of Monday is no part of it any more */
  expect((await blocks(page, '2026-12-14'))[1]).toEqual(['Alpha receiver', null]);

  await dragHours(page, ['17', '16:57'], ['17', '17:42']);
  await expect.poll(() => capture(page)).toContain('2026-12-17 15:00-17:45 @alpha bench test\n');
  await dragHours(page, ['17', '15:03'], ['17', '14:33']);
  await expect.poll(() => capture(page)).toContain('2026-12-17 14:30-17:45 @alpha bench test\n');

  const to = await tile(page, 'Beta').boundingBox();
  await drag(page, await at(page, '17', '16:00'), { x: to.x + 60, y: to.y + 20 });
  await expect.poll(() => capture(page)).toBe(file([LINES[0], '2026-12-17 14:30-17:45 @beta bench test', LINES[2]]));
  await expect(entry(page, 'bench test').locator('.bkn')).toHaveText('Beta');

  for (let i = 0; i < 4; i++) await page.keyboard.press('Control+z');
  await expect.poll(() => capture(page)).toBe(file(LINES));
  expect(await span(entry(page, 'bench test'))).toBe('13:00-15:00');
  for (let i = 0; i < 4; i++) await page.keyboard.press('Control+y');
  await expect.poll(() => capture(page)).toContain('2026-12-17 14:30-17:45 @beta bench test\n');
});

test('held at the lower edge a drag brings later hours into view', async ({ page }) => {
  const from = await at(page, '14', '14:00');
  const week = await page.locator('#bweek').boundingBox();
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, week.y + week.height - 60, { steps: 4 });
  await page.mouse.move(from.x, week.y + week.height - 4, { steps: 2 });
  await expect(page.locator('.bk.draft .bkc')).toHaveText('22:00–24:00');
  await page.mouse.up();
  await expect.poll(() => capture(page)).toBe(file([LINES[0], '2026-12-14 22:00-24:00 @alpha bench test', LINES[2]]));
});

test('Escape gives a drag up, and letting go chooses nothing', async ({ page }) => {
  const from = await at(page, '14', '14:00');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y + 60, { steps: 4 });
  await expect(page.locator('.bk.draft')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.bk.draft')).toHaveCount(0);
  await page.mouse.move(from.x, from.y + 20, { steps: 2 });
  await page.mouse.up();
  await expect(form(page)).toBeHidden();
  await expect(entry(page, 'bench test')).toBeVisible();
  expect(await capture(page)).toBe(file(LINES));
  /* the next click counts again */
  await entry(page, 'bench test').click();
  await expect(page.locator('#note-text')).toHaveValue('bench test');
});

test('a click that only leaves the form does not cost the next key', async ({ page }) => {
  await click(page, '17', '09:10');
  await expect(form(page)).toBeVisible();
  await click(page, '18', '16:10');
  await expect(form(page)).toBeHidden();
  await entry(page, 'bench test').locator('.bhit').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#note-text')).toHaveValue('bench test');
});

test('a quarter hour is the least a key leaves, and lines keep their endings', async ({ page }) => {
  await writeStored(page, { 'capture.txt': '2026-12-17 13:00-13:30 @beta stand-up\r\n2026-12-17   @beta  1h  review' });
  await refreshBoard(page);
  await entry(page, 'stand-up').click();
  await page.keyboard.press('Escape');
  for (let i = 0; i < 3; i++) await page.keyboard.press('-');
  await expect.poll(() => capture(page)).toBe('2026-12-17 13:00-13:15 @beta stand-up\r\n2026-12-17   @beta  1h  review');
  await click(page, '18', '09:10');
  await page.keyboard.type('stock taking');
  await page.keyboard.press('Enter');
  await expect(entry(page, 'stock taking')).toBeVisible();
  expect(await capture(page)).toBe(
    '2026-12-17 13:00-13:15 @beta stand-up\r\n2026-12-17   @beta  1h  review\n2026-12-18 09:00-10:00 @beta stock taking\n');
});

test('a drag let go where it began, or outside the days, changes nothing', async ({ page }) => {
  const from = await at(page, '14', '14:00');
  const edge = (await page.locator('#bweek').boundingBox()).x;
  await drag(page, from, { x: edge + 10, y: from.y + 60 });
  await expect(page.locator('.bk.draft')).toHaveCount(0);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y + 40, { steps: 3 });
  await page.mouse.move(from.x, from.y, { steps: 3 });
  await page.mouse.up();
  await expect(form(page)).toBeHidden();
  await expect(page.locator('#btoast')).toBeHidden();
  expect(await capture(page)).toBe(file(LINES));
  expect(await span(entry(page, 'bench test'))).toBe('13:00-15:00');
});

test('Alt leaves the original where it is', async ({ page }) => {
  await dragHours(page, ['14', '14:00'], ['17', '14:00'], 'Alt');
  await expect(entry(page, 'bench test')).toHaveCount(2);
  expect(await capture(page)).toBe(file([...LINES, '2026-12-17 13:00-15:00 @alpha bench test']));
});

test('the form changes an entry and its bullet, but not one the author reworded', async ({ page }) => {
  await click(page, '16', '10:10');
  await page.keyboard.type('supplier call');
  await page.keyboard.press('Enter');
  await expect(editor(page)).toHaveValue(/- supplier call\n/);
  await entry(page, 'supplier call').click();
  await page.keyboard.type('call with the lab');
  await page.locator('#note-names button', { hasText: 'Beta' }).click();
  await page.keyboard.press('Enter');
  await expect(entry(page, 'call with the lab')).toBeVisible();
  await expect(editor(page)).toHaveValue(/- Work on Alpha receiver\n\n[^]*- Work on Beta\n- call with the lab\n/);
  expect(await capture(page)).toBe(file([...LINES, '2026-12-16 10:00-11:00 @beta call with the lab']));

  await page.locator('#bfields textarea').first().fill('- Work on Beta\n- Agreed a date with the lab\n');
  await entry(page, 'call with the lab').click();
  await page.keyboard.type('lab call');
  await page.keyboard.press('Enter');
  await expect(entry(page, 'lab call')).toBeVisible();
  await expect(editor(page)).toHaveValue(/- Agreed a date with the lab\n/);
  await expect(editor(page)).not.toHaveValue(/lab call/);
});

test('an estimate becomes an entry at its hours without a word in the text', async ({ page }) => {
  const before = await editor(page).inputValue();
  await hours(page, '15').locator('.bk.run').hover();
  await hours(page, '15').locator('[data-keep]').click();
  await expect(entry(page, 'lib: parser')).toBeVisible();
  expect(await capture(page)).toContain('2026-12-15 10:00-11:30 @alphareceiver lib: parser\n');
  await expect(hours(page, '15').locator('.bk.run')).toHaveCount(0);
  expect((await editor(page).inputValue()).replace(/~[\d.]+ days?/g, '')).toBe(before.replace(/~[\d.]+ days?/g, ''));

  await page.locator('.bcol[data-date="2026-12-16"] .bkeep').click();
  await expect(entry(page, 'Plan the sweep')).toBeVisible();
  expect(await capture(page)).toContain('2026-12-16 15:00-16:00 @beta Plan the sweep\n');
});

test('an estimate opened in the form is named before it is kept', async ({ page }) => {
  await hours(page, '15').locator('.bk.run').click();
  await expect(page.locator('#note-text')).toHaveValue('lib: parser');
  await page.keyboard.type('parser survives bad input');
  await page.keyboard.press('Enter');
  await expect(entry(page, 'parser survives bad input')).toBeVisible();
  await expect(editor(page)).toHaveValue(/- Work on Alpha receiver\n- parser survives bad input\n/);
});

test('an entry without hours gets them where it is dropped', async ({ page }) => {
  const chip = await block(page, '15', 'Beta').boundingBox();
  await at(page, '15', '15:00');
  const day = await hours(page, '15').boundingBox();
  await drag(page, { x: chip.x + 30, y: chip.y + 10 }, { x: day.x + 80, y: day.y + 15 * HOUR });
  await expect(entry(page, 'review')).toBeVisible();
  expect(await capture(page)).toBe(file([LINES[0], LINES[1], '2026-12-15 15:00-16:00 @beta review']));
});

test('an entry without hours gets them in the form too, and the hours in view stay', async ({ page }) => {
  const week = page.locator('#bweek');
  await week.evaluate(w => { w.scrollTop = 600; });
  /* by the mouse alone: a click of the test would scroll by itself */
  const chip = await block(page, '15', 'Beta').boundingBox();
  await page.mouse.click(chip.x + 30, chip.y + 10);
  await expect(page.locator('#note-text')).toHaveValue('review');
  expect(await week.evaluate(w => w.scrollTop)).toBe(600);
  await page.locator('#note-start').fill('9:30');
  await page.locator('#note-start').press('Enter');
  await expect(entry(page, 'review')).toBeVisible();
  expect(await capture(page)).toBe(file([LINES[0], LINES[1], '2026-12-15 09:30-10:30 @beta review']));
});

test('the keys move, stretch, give and remove the chosen entry', async ({ page }) => {
  await entry(page, 'bench test').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#bline')).toContainText('Mon 14 Dec, Alpha receiver: 2h');
  const now = async line => expect.poll(async () => (await capture(page)).split('\n')[1]).toBe(line);
  await page.keyboard.press('Shift+ArrowDown');
  await now('2026-12-14 13:15-15:15 @alpha bench test');
  await page.keyboard.press('Shift+ArrowRight');
  await now('2026-12-15 13:15-15:15 @alpha bench test');
  await page.keyboard.press('+');
  await now('2026-12-15 13:15-15:30 @alpha bench test');
  await page.keyboard.press('3');
  await now('2026-12-15 13:15-15:30 @others bench test');
  await page.keyboard.press('Enter');
  await expect(page.locator('#note-text')).toHaveValue('bench test');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Delete');
  await now(LINES[2]);
  for (let i = 0; i < 5; i++) await page.keyboard.press('u');
  await expect.poll(async () => (await capture(page)).split('\n').sort()).toEqual(file(LINES).split('\n').sort());
});

test('quick keys are all kept, one after the other', async ({ page }) => {
  await entry(page, 'bench test').click();
  await page.keyboard.press('Escape');
  for (let i = 0; i < 6; i++) await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(() => capture(page)).toBe(file([LINES[0], '2026-12-14 14:30-16:30 @alpha bench test', LINES[2]]));
});

test('a line the capture command adds meanwhile is not lost', async ({ page }) => {
  await page.evaluate(() => {
    const original = FileSystemFileHandle.prototype.createWritable;
    let once = true;
    FileSystemFileHandle.prototype.createWritable = async function (...args) {
      const w = await original.apply(this, args);
      if (this.name !== 'capture.txt' || !once) return w;
      once = false;
      const { size } = await this.getFile();
      const other = await original.call(this, { keepExistingData: true });
      await other.write({ type: 'write', position: size, data: '2026-12-18 @beta 1h from the terminal\n' });
      await other.close();
      return w;
    };
  });
  await dragHours(page, ['14', '14:00'], ['16', '14:00']);
  await expect(hours(page, '16').locator('.bk.entry[data-id]')).toBeVisible();
  expect(await capture(page)).toBe(file([LINES[0], '2026-12-16 13:00-15:00 @alpha bench test', LINES[2],
    '2026-12-18 @beta 1h from the terminal']));
});

test('what cannot be written stays in the form', async ({ page }) => {
  await page.evaluate(() => {
    const original = FileSystemFileHandle.prototype.createWritable;
    FileSystemFileHandle.prototype.createWritable = async function (...args) {
      if (this.name === 'capture.txt') throw new Error('disk full');
      return original.apply(this, args);
    };
  });
  await click(page, '16', '10:10');
  await page.keyboard.type('supplier call');
  await page.keyboard.press('Enter');
  await expect(page.locator('#status')).toHaveText('Not written: disk full');
  await expect(page.locator('#note-text')).toHaveValue('supplier call');
  expect(await capture(page)).toBe(file(LINES));
  await expect(editor(page)).not.toHaveValue(/supplier call/);
});

test('a line is not written again when the file cannot be read back', async ({ page }) => {
  await click(page, '16', '10:10');
  await page.keyboard.type('supplier call');
  await page.evaluate(() => {
    const { createWritable, getFile } = FileSystemFileHandle.prototype;
    FileSystemFileHandle.prototype.createWritable = async function (...args) {
      const w = await createWritable.apply(this, args);
      if (this.name !== 'capture.txt') return w;
      const close = w.close.bind(w);
      w.close = async () => {
        await close();
        FileSystemFileHandle.prototype.getFile = async function () {
          if (this.name === 'capture.txt') throw new Error('locked by the sync');
          return getFile.apply(this);
        };
      };
      return w;
    };
  });
  await page.keyboard.press('Enter');
  await expect(entry(page, 'supplier call')).toBeVisible();
  await expect(form(page)).toBeHidden();
});

test('an entry gone from the file is not written anew', async ({ page }) => {
  await writeStored(page, { 'capture.txt': file([LINES[0], LINES[2]]) });
  await dragHours(page, ['14', '14:00'], ['16', '14:00']);
  await expect(page.locator('#status')).toHaveText(/^Not written: "2026-12-14 13:00-15:00 @alpha bench test" is no longer in/);
  expect(await capture(page)).toBe(file([LINES[0], LINES[2]]));
  expect(await span(entry(page, 'bench test'))).toBe('13:00-15:00');
});

test('of two equal lines one changes and the other keeps what was decided about it', async ({ page }) => {
  const twice = '2026-12-17 09:00-10:00 @beta supplier call';
  await writeStored(page, { 'capture.txt': file([...LINES, twice, twice]) });
  await refreshBoard(page);
  await choose(page, 'Beta');
  await record(page, 'supplier call').last().hover();
  await record(page, 'supplier call').last().locator('[data-more]').click();
  await page.locator('#bmenu button', { hasText: 'Others' }).click();
  await expect(record(page, 'supplier call')).toHaveCount(1);
  /* the first, which is still Beta's */
  await block(page, '17', 'Beta').click();
  await page.keyboard.type('call with the lab');
  await page.keyboard.press('Enter');
  await expect(entry(page, 'call with the lab')).toBeVisible();
  await expect.poll(async () => (await decisions(page)).assign).toEqual({ [`capture:${twice}`]: 'Others' });
  await refreshBoard(page);
  expect((await blocks(page, '2026-12-17')).map(b => b[0]).sort()).toEqual(['Beta', 'Others']);
  expect(await capture(page)).toBe(file([...LINES, twice, '2026-12-17 09:00-10:00 @beta call with the lab']));
});

test('time set for a Project grows and shrinks with its entries', async ({ page }) => {
  await page.locator('.bcol[data-date="2026-12-17"] .bfree').click();
  await page.locator('#bline button', { hasText: /^2h$/ }).click();
  await tile(page, 'Beta').locator('.bpw').click();
  expect(await blocks(page, '2026-12-17')).toEqual([['Beta', '2h']]);
  await click(page, '17', '09:10');
  await page.keyboard.type('@beta range test');
  await page.keyboard.press('Enter');
  await expect(entry(page, 'range test')).toBeVisible();
  expect(await blocks(page, '2026-12-17')).toEqual([['Beta', '2h'], ['Beta', '1h']]);
  await expect.poll(async () => (await decisions(page)).time).toEqual({ '2026-12-17': { Beta: 180 } });
  await recordMenu(page, 'range test', 'Remove');
  await expect(entry(page, 'range test')).toHaveCount(0);
  await expect.poll(async () => (await decisions(page)).time).toEqual({ '2026-12-17': { Beta: 120 } });
});

/* the machine's records in place of those above */
async function records(page, commits, lines) {
  await writeStored(page, {
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', { commits }), 'capture.txt': lines.length ? file(lines) : '',
  });
  await refreshBoard(page);
}

test('what a Project did apart from its entry counts beside it', async ({ page }) => {
  /* the second is soon enough after the entry to be its work, the third is not */
  await records(page, [commit('alpha', '14', '12:50', 'one'), commit('alpha', '14', '13:15', 'two'),
    commit('alpha', '14', '14:30', 'three'), commit('beta', '14', '16:00', 'other')], ['2026-12-14 09:00-13:00 @alpha bench test']);
  expect(await strip(page)).toEqual([['Alpha receiver', '0.75'], ['Beta', '0.25'], ['Others', '0']]);
  await expect(hours(page, '14').locator('.bk.run', { hasText: 'alpha' })).toHaveText(/three1 commit in alpha/);

  /* a day off has no time to give it, so the author is asked */
  await records(page, [commit('alpha', '19', '15:30', 'debug')], ['2026-12-19 09:00-11:00 @alpha bench test']);
  expect((await strip(page))[0]).toEqual(['Alpha receiver', '0.25']);
  await expect(hours(page, '19').locator('.bk.run.asks')).toHaveText(/debug/);
});

test('sessions with the same first words are one record with the hours of all', async ({ page }) => {
  const session = (...times) => ({ tool: 'claude', repo: 'beta', dates: ['2026-12-16'], first: '/implement', times: { '2026-12-16': times } });
  await writeStored(page, {
    'capture.txt': '2026-12-16 09:00-10:00 @beta bench test\n',
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', { sessions: [session('09:15'), session('15:15', '15:30')] }),
  });
  await refreshBoard(page);
  expect((await strip(page))[1]).toEqual(['Beta', '1']);
  await expect(hours(page, '16').locator('.bk.run')).toHaveCount(1);
  expect(await span(hours(page, '16').locator('.bk.run'))).toMatch(/^15:15-/);
});

test('of two estimates at one hour only the one asked for is kept', async ({ page }) => {
  await records(page, [commit('alpha', '14', '10:20', 'one'), commit('beta', '14', '10:20', 'two')], []);
  await hours(page, '14').locator('.bk.run', { hasText: 'two' }).hover();
  await hours(page, '14').locator('.bk.run', { hasText: 'two' }).locator('[data-keep]').click();
  await expect(entry(page, 'two')).toBeVisible();
  expect(await capture(page)).toBe('2026-12-14 10:00-10:30 @beta two\n');
});

test('the keys reach each stretch of a Project on a day', async ({ page }) => {
  await records(page, [commit('alpha', '14', '09:20', 'one'), commit('alpha', '14', '13:20', 'two')], []);
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.bk.on')).toHaveText(/one/);
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.bk.on')).toHaveText(/two/);
  await page.keyboard.press('Enter');
  await expect(page.locator('#note-start')).toHaveValue('13:00');
});

test('Undo gives a line back as it was and where it was', async ({ page }) => {
  const raw = '  2026-12-14\t13:00-15:00  @alpha  bench test  \r\n2026-12-15 @beta 1h review\n';
  await writeStored(page, { 'capture.txt': raw });
  await refreshBoard(page);
  for (const [key, line] of [['Delete', ''], ['Shift+ArrowDown', '2026-12-14 13:15-15:15 @alpha bench test\r\n']]) {
    await entry(page, 'bench test').click();
    await page.keyboard.press('Escape');
    await page.keyboard.press(key);
    await expect.poll(() => capture(page)).toBe(`${line}2026-12-15 @beta 1h review\n`);
    await page.keyboard.press('Control+z');
    await expect.poll(() => capture(page)).toBe(raw);
    await expect(entry(page, 'bench test')).toBeVisible();
  }
});

test('Delete takes the entry out that was just moved', async ({ page }) => {
  await entry(page, 'bench test').click();
  await page.keyboard.press('Escape');
  const release = await holdWrite(page, 'capture.txt');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Delete');
  await release();
  await expect(entry(page, 'bench test')).toHaveCount(0);
  await expect.poll(() => capture(page)).toBe(file([LINES[0], LINES[2]]));
});

test('another Report opens once the entry in the form is kept', async ({ page }) => {
  await writeStored(page, { '2026-W50.md': REPORT.replace('51', '50') });
  await page.reload();
  await click(page, '17', '09:10');
  await page.keyboard.type('field trip');
  const release = await holdWrite(page, 'capture.txt');
  await page.click('#bprev');
  await release();
  await expectOpen(page, '2026-W50.md');
  expect(await capture(page)).toContain('2026-12-17 09:00-10:00 @alphareceiver field trip\n');
  expect(await readStored(page, '2026-W51.md')).toContain('- field trip\n');
  await expect(editor(page)).not.toHaveValue(/field trip/);
});

test('a line the author wrote stays whatever becomes of an entry that says the same', async ({ page }) => {
  await click(page, '17', '09:10');
  await page.keyboard.type('Work on Beta @beta');
  await page.keyboard.press('Enter');
  await entry(page, 'Work on Beta').click();
  await page.keyboard.type('link budget');
  await page.keyboard.press('Enter');
  await expect(entry(page, 'link budget')).toBeVisible();
  await expect(editor(page)).toHaveValue(/This week:\n- Work on Beta\n\n/);
  await page.keyboard.press('Delete');
  await expect(entry(page, 'link budget')).toHaveCount(0);
  await expect(editor(page)).toHaveValue(/This week:\n- Work on Beta\n\n/);
});

test('equal lines counted once are still that after one of them changes', async ({ page }) => {
  const twice = '2026-12-17 09:00-10:00 @beta supplier call';
  await writeStored(page, { 'capture.txt': file([twice, twice]) });
  await refreshBoard(page);
  await choose(page, 'Beta');
  await record(page, 'supplier call').first().hover();
  await record(page, 'supplier call').first().locator('[data-more]').click();
  await page.locator('#bmenu button', { hasText: 'supplier call' }).click();
  await expect.poll(async () => (await decisions(page)).same).toHaveLength(1);
  await entry(page, 'supplier call').first().click();
  await page.keyboard.type('call with the lab');
  await page.keyboard.press('Enter');
  await expect(entry(page, 'call with the lab')).toBeVisible();
  await expect.poll(async () => (await decisions(page)).same.map(ids => ids.toSorted())).toEqual(
    [['capture:2026-12-17 09:00-10:00 @beta call with the lab', `capture:${twice}`]]);
});

test('time set for a Project is not doubled when it gets its hours', async ({ page }) => {
  await page.locator('.bcol[data-date="2026-12-17"] .bfree').click();
  await page.locator('#bline button', { hasText: /^2h$/ }).click();
  await tile(page, 'Beta').locator('.bpw').click();
  const chip = await block(page, '17', 'Beta').boundingBox();
  await at(page, '17', '10:00');
  const day = await hours(page, '17').boundingBox();
  await drag(page, { x: chip.x + 30, y: chip.y + 10 }, { x: day.x + 60, y: day.y + 10 * HOUR });
  await page.keyboard.type('range test');
  await page.keyboard.press('Enter');
  await expect(entry(page, 'range test')).toBeVisible();
  expect(await capture(page)).toContain('2026-12-17 10:00-12:00 @beta range test\n');
  expect(await blocks(page, '2026-12-17')).toEqual([['Beta', '2h']]);
});

test('an entry goes to a Project whose hint reads the same', async ({ page }) => {
  await writeStored(page, { '2026-W51.md': REPORT.replace('## Others', '## Be-ta') });
  await page.reload();
  await click(page, '17', '09:10');
  await page.keyboard.type('range test');
  await form(page).locator('#note-names button', { hasText: /^Beta$/ }).click();
  await page.keyboard.press('Enter');
  await expect(entry(page, 'range test').locator('.bkn')).toHaveText('Beta');
  await entry(page, 'range test').click();
  await form(page).locator('#note-names button', { hasText: 'Be-ta' }).click();
  await page.keyboard.press('Enter');
  await expect(entry(page, 'range test').locator('.bkn')).toHaveText('Be-ta');
  await refreshBoard(page);
  await expect(entry(page, 'range test').locator('.bkn')).toHaveText('Be-ta');
});

test('a drag at midnight is still a quarter hour of that day', async ({ page }) => {
  await page.locator('#bweek').evaluate(week => { week.scrollTop = week.scrollHeight; });
  const day = await hours(page, '17').boundingBox();
  const y = day.y + day.height - 2;
  await drag(page, { x: day.x + 40, y }, { x: day.x + 60, y });
  await page.keyboard.type('night shift');
  await page.keyboard.press('Enter');
  await expect(entry(page, 'night shift')).toBeVisible();
  expect(await capture(page)).toContain('2026-12-17 23:45-24:00 @alphareceiver night shift\n');
});

test('a narrow window reaches the weekend, and its keys only the day it shows', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#bdays button', { hasText: 'Mon' }).click();
  await entry(page, 'bench test').click();
  await page.keyboard.press('Escape');
  await page.locator('#bdays button', { hasText: 'Sat' }).click();
  await expect(page.locator('.bcol:visible')).toHaveAttribute('data-date', '2026-12-19');
  await page.keyboard.press('Delete');
  await click(page, '19', '10:10');
  await page.keyboard.type('weekend run');
  await page.keyboard.press('Enter');
  await expect(entry(page, 'weekend run')).toBeVisible();
  expect(await capture(page)).toBe(file([...LINES, '2026-12-19 10:00-11:00 @alphareceiver weekend run']));
});

test('Confirmed Days whose time an entry changes go up for confirmation again', async ({ page }) => {
  await page.click('#bmain');
  await expect(page.locator('#bmain')).toHaveText('Copy email');
  await page.click('#bfold');
  await click(page, '17', '09:10');
  await page.keyboard.type('@others stock taking');
  await page.keyboard.press('Enter');
  await expect(entry(page, 'stock taking')).toBeVisible();
  await expect(editor(page)).toHaveValue(/## Others - ~0.25 days/);
  await expect(editor(page)).toHaveValue(/## Beta - 1 day\n/);
});

test('an hour of a day that has not come yet cannot be filled', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-16T12:00:00Z'));
  await page.reload();
  await expect(page.locator('.bcol.late').first()).toBeVisible();
  await click(page, '17', '10:00');
  await expect(form(page)).toBeHidden();
  await expect(page.locator('.bnowtag')).toHaveText('12:00');
  await page.keyboard.press('n');
  await expect(page.locator('#note-start')).toHaveValue('11:00');
  await expect(page.locator('#note-end')).toHaveValue('12:00');
});

test('an empty weekend is folded until it is needed', async ({ page }) => {
  await expect(hours(page, '19')).toHaveCount(0);
  await page.locator('.bshut').first().click();
  await click(page, '19', '10:10');
  await page.keyboard.type('@beta weekend run');
  await page.keyboard.press('Enter');
  await expect(entry(page, 'weekend run')).toBeVisible();
  expect(await capture(page)).toContain('2026-12-19 10:00-11:00 @beta weekend run\n');
});

test('earlier words are offered, with their Project', async ({ page }) => {
  await click(page, '16', '10:10');
  await page.keyboard.type('rev');
  await expect(page.locator('#note-list button')).toHaveText(['reviewBeta']);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('#note-text')).toHaveValue('review');
  await page.keyboard.press('Enter');
  await expect(entry(page, 'review')).toBeVisible();
  expect(await capture(page)).toContain('2026-12-16 10:00-11:00 @beta review\n');
});
