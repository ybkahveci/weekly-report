/*
 * timer.spec: the running timer becomes an entry when it is stopped.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  blocks, boardMenu, choose, editor, expectOpen, failWrite, field, holdWrite, openBoardWith, openWeek, readStored,
  refreshBoard, removeStored, strip, tile, writeStored,
} from './helpers.js';

const report = week => `---\nweek: ${week}\n---\n\n${['Alpha receiver', 'Beta', 'Others'].map(n =>
  `## ${n} - _ days\nThis week:\n- Work on ${n}\n`).join('\n')}`;
const LINE = '2026-12-16 13:00-13:30 @others stand-up';
const FILES = { '2026-W50.md': report(50), '2026-W51.md': report(51), 'capture.txt': `${LINE}\n` };
const TIMER = '.weekly-report/timer.json';
const capture = page => readStored(page, 'capture.txt');
/* undefined before the file is there in full */
const timer = page => readStored(page, TIMER).then(JSON.parse).catch(() => undefined);
const clock = page => page.locator('#timer-clock');
const words = page => page.locator('#timer-text');
const go = page => page.locator('#timer-go');
const entry = (page, text) => page.locator('.bhours .bk.entry[data-id]', { hasText: text });
/* the clock on the wall */
const time = (page, hour, day = 16) => page.clock.setFixedTime(new Date(`2026-12-${day}T${hour}Z`));

test.beforeEach(async ({ page }) => {
  await time(page, '14:00:00');
  await openBoardWith(page, FILES);
});

test('started and stopped it is an entry with its hours and a bullet', async ({ page }) => {
  await words(page).fill('@beta range test');
  await words(page).press('Enter');
  await expect.poll(() => timer(page)).toEqual({ from: '2026-12-16T14:00:00.000Z', project: 'Beta', text: 'range test' });
  await expect(words(page)).toHaveValue('range test');
  await time(page, '14:42:07');
  await expect(clock(page)).toHaveText('0:42:07');
  await expect(page).toHaveTitle('0:42:07 · range test');
  await expect(page.locator('.bk.live')).toHaveText('range testsince 14:00');
  /* it counts once it is stopped */
  expect(await blocks(page, '2026-12-16')).toEqual([['Others', '30m']]);

  await go(page).click();
  await expect(entry(page, 'range test')).toBeVisible();
  expect(await capture(page)).toBe(`${LINE}\n2026-12-16 14:00-14:42 @beta range test\n`);
  expect(await timer(page))?.toBe(null);
  await expect(page.locator('.bk.live')).toHaveCount(0);
  await expect(clock(page)).toHaveText('0:00:00');
  await expect(page).toHaveTitle('Weekly Report');
  await expect(editor(page)).toHaveValue(/- Work on Beta\n- range test\n/);

  /* Undo of the stop lets it run on */
  await page.keyboard.press('Control+z');
  await expect(entry(page, 'range test')).toHaveCount(0);
  await expect.poll(() => timer(page)).toEqual({ from: '2026-12-16T14:00:00.000Z', project: 'Beta', text: 'range test' });
  await expect(clock(page)).toHaveText('0:42:07');
  expect(await capture(page)).toBe(`${LINE}\n`);
  await page.keyboard.press('Control+y');
  await expect(entry(page, 'range test')).toBeVisible();
  await expect.poll(() => timer(page)).toBe(null);
});

test('it runs on through a reload and in another Report', async ({ page }) => {
  await page.keyboard.press('s');
  await page.keyboard.type('bench test');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await timer(page))?.text).toBe('bench test');
  await page.reload();
  await time(page, '15:00:00');
  await expect(clock(page)).toHaveText('1:00:00');
  await expect(words(page)).toHaveValue('bench test');

  /* stopped under last week's Report it is this week's entry all the same */
  await openWeek(page, 50);
  const before = await editor(page).inputValue();
  await go(page).click();
  await expect(page.locator('#status')).toHaveText(/^Kept in capture\.txt/);
  expect(await capture(page)).toBe(`${LINE}\n2026-12-16 14:00-15:00 @alphareceiver bench test\n`);
  await expect(editor(page)).toHaveValue(before);
  await openWeek(page, 51);
  await refreshBoard(page);
  await expect(entry(page, 'bench test')).toBeVisible();
});

test('without words it asks what it was and runs until that is said', async ({ page }) => {
  await go(page).click();
  await page.keyboard.press('Escape');
  await time(page, '14:30:00');
  await expect(clock(page)).toHaveText('0:30:00');
  await go(page).click();
  await expect(page.locator('#note-text')).toBeFocused();
  await expect(page.locator('#note-end')).toHaveValue('14:30');
  await page.keyboard.press('Escape');
  expect((await timer(page))?.from).toBe('2026-12-16T14:00:00.000Z');
  expect(await capture(page)).toBe(`${LINE}\n`);

  await go(page).click();
  await page.keyboard.type('supplier call');
  await page.keyboard.press('Enter');
  await expect(entry(page, 'supplier call')).toBeVisible();
  await expect.poll(() => timer(page)).toBe(null);
  expect(await capture(page)).toBe(`${LINE}\n2026-12-16 14:00-14:30 @alphareceiver supplier call\n`);
});

test('left running overnight it asks when the work ended', async ({ page }) => {
  await words(page).fill('bench test');
  await words(page).press('Enter');
  await time(page, '08:30:00', 17);
  await expect(clock(page)).toHaveText('18:30:00');
  await go(page).click();
  await expect(page.locator('#note-end')).toBeFocused();
  await expect(page.locator('#note-start')).toHaveValue('14:00');
  await page.keyboard.type('17:15');
  await page.keyboard.press('Enter');
  await expect(entry(page, 'bench test')).toBeVisible();
  expect(await capture(page)).toBe(`${LINE}\n2026-12-16 14:00-17:15 @alphareceiver bench test\n`);
  await expect.poll(() => timer(page)).toBe(null);
});

test('started late it can count from earlier', async ({ page }) => {
  await words(page).fill('bench test');
  await words(page).press('Enter');
  await words(page).click();
  await page.locator('#timer-earlier', { hasText: 'from 13:30' }).click();
  await expect(clock(page)).toHaveText('0:30:00');
  await page.locator('#timer-from').fill('13:45');
  await page.locator('#timer-from').press('Enter');
  await expect(clock(page)).toHaveText('0:15:00');
  await expect.poll(async () => (await timer(page))?.from).toBe('2026-12-16T13:45:00.000Z');
  /* a time still to come is none it could have started at */
  await words(page).click();
  await page.locator('#timer-from').fill('16:00');
  await page.locator('#timer-from').press('Enter');
  await expect(clock(page)).toHaveText('0:15:00');
});

test('its words and Project can change while it runs, and it can be discarded', async ({ page }) => {
  await words(page).fill('bench test');
  await words(page).press('Enter');
  await words(page).click();
  await page.locator('#timer-names button', { hasText: 'Beta' }).click();
  await words(page).fill('range test');
  await words(page).press('Enter');
  await expect.poll(() => timer(page)).toEqual({ from: '2026-12-16T14:00:00.000Z', project: 'Beta', text: 'range test' });
  await words(page).click();
  await page.click('#timer-drop');
  await expect.poll(() => timer(page)).toBe(null);
  expect(await capture(page)).toBe(`${LINE}\n`);
  await page.click('#btoast button');
  await expect.poll(async () => (await timer(page))?.text).toBe('range test');
});

test('a hint half typed gives the Project back, and one picked by hand stays', async ({ page }) => {
  await words(page).fill('mast');
  await words(page).press('Enter');
  await expect.poll(async () => (await timer(page))?.project).toBe('Alpha receiver');
  await words(page).focus();
  await page.keyboard.press('End');
  await page.keyboard.type(' with @b');
  await expect(page.locator('#timer-names [aria-pressed="true"]')).toHaveText('Beta');
  await page.keyboard.type('ob');
  await expect(page.locator('#timer-names [aria-pressed="true"]')).toHaveText('Alpha receiver');
  await page.keyboard.type(' @beta');
  await page.locator('#timer-names button', { hasText: 'Others' }).click();
  await page.keyboard.type(' again');
  await page.keyboard.press('Enter');
  await expect.poll(() => timer(page)).toEqual({ from: '2026-12-16T14:00:00.000Z', project: 'Others', text: 'mast with @bob again' });
  await expect(words(page)).toHaveValue('mast with @bob again');
});

test('started again from an entry it takes over, and what ran is kept', async ({ page }) => {
  await words(page).fill('@beta range test');
  await words(page).press('Enter');
  await time(page, '14:20:00');
  await entry(page, 'stand-up').hover();
  await page.locator('[data-again]').click();
  await expect(entry(page, 'range test')).toBeVisible();
  await expect.poll(() => timer(page)).toEqual({ from: '2026-12-16T14:20:00.000Z', project: 'Others', text: 'stand-up' });
  expect(await capture(page)).toBe(`${LINE}\n2026-12-16 14:00-14:20 @beta range test\n`);
});

test('stopped on another machine it is not written twice', async ({ page }) => {
  await words(page).fill('bench test');
  await words(page).press('Enter');
  await expect.poll(async () => (await timer(page))?.text).toBe('bench test');
  await time(page, '14:20:00');
  await writeStored(page, { [TIMER]: 'null\n', 'capture.txt': `${LINE}\n2026-12-16 14:00-14:15 @alphareceiver bench test\n` });
  await go(page).click();
  await expect(page.locator('#status')).toHaveText('Not written: the timer was stopped elsewhere');
  await expect(page.locator('#timer')).not.toHaveClass(/run/);
  expect((await capture(page)).match(/bench test/g)).toHaveLength(1);

  /* started there it shows here when the author comes back */
  await writeStored(page, { [TIMER]: JSON.stringify({ from: '2026-12-16T14:10:00.000Z', project: 'Beta', text: 'range test' }) });
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await expect(clock(page)).toHaveText('0:10:00');
  await expect(words(page)).toHaveValue('range test');
});

test('words typed after it was stopped elsewhere do not start it again', async ({ page }) => {
  await words(page).fill('bench test');
  await words(page).press('Enter');
  await expect.poll(async () => (await timer(page))?.text).toBe('bench test');
  await writeStored(page, { [TIMER]: 'null\n' });
  await words(page).fill('bench test of the receiver');
  await expect(page.locator('#timer')).not.toHaveClass(/run/);
  expect(await timer(page)).toBe(null);
});

test('a file that says no timer is none', async ({ page }) => {
  for (const text of ['', '{"from":', '{"from":"soon"}', '[]', '7']) {
    await writeStored(page, { [TIMER]: text });
    await page.evaluate(() => dispatchEvent(new Event('focus')));
    await expect(page.locator('#timer')).not.toHaveClass(/run/);
  }
  await go(page).click();
  await expect(page.locator('#timer')).toHaveClass(/run/);
});

test('less than a minute is a minute', async ({ page }) => {
  await words(page).fill('quick question');
  await words(page).press('Enter');
  await time(page, '14:00:20');
  await go(page).click();
  await expect(entry(page, 'quick question')).toBeVisible();
  expect(await capture(page)).toContain('2026-12-16 14:00-14:01 @alphareceiver quick question\n');
});

test('the Project chosen below is the one it starts under', async ({ page }) => {
  await choose(page, 'Others');
  await words(page).fill('stock taking');
  await words(page).press('Enter');
  await expect.poll(async () => (await timer(page))?.project).toBe('Others');
  /* looking at another one meanwhile changes nothing */
  await tile(page, 'Beta').locator('.bpw').click();
  await time(page, '16:00:00');
  await go(page).click();
  await expect(entry(page, 'stock taking')).toBeVisible();
  expect((await strip(page))[2]).toEqual(['Others', '0.25']);
  await expectOpen(page, '2026-W51.md');
});

/* a timer since 14:00, as the clock says 14:20 */
async function running(page, text = 'bench test') {
  await words(page).fill(text);
  await words(page).press('Enter');
  await expect.poll(async () => (await timer(page))?.text).toBe(text);
  await time(page, '14:20:00');
}
/* whether the page asks before it is left */
const warns = page => page.evaluate(() => !dispatchEvent(new Event('beforeunload', { cancelable: true })));
const elsewhere = { from: '2026-12-16T14:19:00.000Z', project: 'Beta', text: 'range test' };

test('a stop that fails lets it run on, and the next one makes one entry', async ({ page }) => {
  await running(page);
  for (const file of ['timer.json', 'capture.txt']) {
    await page.locator('#status').evaluate(el => { el.textContent = ''; });
    await failWrite(page, file);
    await go(page).click();
    await expect(page.locator('#status')).toHaveText('Not written: disk full');
    expect(await capture(page)).toBe(`${LINE}\n`);
    expect((await timer(page)).text).toBe('bench test');
  }
  await page.reload();
  await expect(clock(page)).toHaveText('0:20:00');
  await go(page).click();
  await expect(entry(page, 'bench test')).toBeVisible();
  expect((await capture(page)).match(/bench test/g)).toHaveLength(1);
});

test('one that could not be kept still becomes an entry, and leaving warns', async ({ page }) => {
  await failWrite(page, 'timer.json');
  await words(page).fill('bench test');
  await words(page).press('Enter');
  await expect(page.locator('#status')).toHaveText('Timer not kept: disk full');
  expect(await warns(page)).toBe(true);
  await time(page, '14:20:00');
  await go(page).click();
  await expect(entry(page, 'bench test')).toBeVisible();
  await expect.poll(() => timer(page)).toBe(null);
  await expect.poll(() => warns(page)).toBe(false);
});

test('leaving warns while a stopped timer is not an entry yet', async ({ page }) => {
  await running(page);
  expect(await warns(page)).toBe(false);
  const release = await holdWrite(page, 'capture.txt');
  await go(page).click();
  await page.waitForFunction(() => window.letWrite);
  expect(await timer(page)).toBe(null);
  expect(await warns(page)).toBe(true);
  await release();
  await expect(entry(page, 'bench test')).toBeVisible();
  await expect.poll(() => warns(page)).toBe(false);
});

test('Undo of a stop gives way to a timer started since, here or elsewhere', async ({ page }) => {
  await running(page);
  await go(page).click();
  await expect(entry(page, 'bench test')).toBeVisible();
  await writeStored(page, { [TIMER]: JSON.stringify(elsewhere) });
  await page.keyboard.press('Control+z');
  await expect(page.locator('#status')).toHaveText('Not undone: another timer runs now');
  await expect(words(page)).toHaveValue('range test');
  expect(await timer(page)).toEqual(elsewhere);
  await expect(entry(page, 'bench test')).toBeVisible();
  expect(await capture(page)).toContain('bench test');
});

test('a timer started elsewhere is not replaced', async ({ page }) => {
  await writeStored(page, { [TIMER]: JSON.stringify(elsewhere) });
  await words(page).fill('bench test');
  await words(page).press('Enter');
  await expect(page.locator('#status')).toHaveText('Not started: another timer runs already');
  expect(await timer(page)).toEqual(elsewhere);
});

test('stopped here it has the words it was given elsewhere', async ({ page }) => {
  await running(page);
  await writeStored(page, { [TIMER]: JSON.stringify({ ...elsewhere, from: '2026-12-16T14:00:00.000Z' }) });
  await go(page).click();
  await expect(entry(page, 'range test')).toBeVisible();
  expect(await capture(page)).toBe(`${LINE}\n2026-12-16 14:00-14:20 @beta range test\n`);
});

test('Undo right after a stop waits for it', async ({ page }) => {
  await running(page);
  await words(page).fill('antenna test');
  const release = await holdWrite(page, 'timer.json');
  await words(page).press('Enter');
  await go(page).click();
  await page.keyboard.press('Control+z');
  await release();
  /* the timer runs before the stop as well as after the Undo */
  await expect.poll(() => warns(page)).toBe(false);
  expect((await timer(page)).text).toBe('antenna test');
  await expect(page.locator('#timer')).toHaveClass(/run/);
  await expect(entry(page, 'antenna test')).toHaveCount(0);
  expect(await capture(page)).toBe(`${LINE}\n`);
});

test('stopped outside the week of the open Report, it is still what Undo takes back', async ({ page }) => {
  await openWeek(page, 50);
  await field(page, 'this week').fill('- Edited');
  await words(page).fill('@beta range test');
  await words(page).press('Enter');
  const running = { from: '2026-12-16T14:00:00.000Z', project: 'Beta', text: 'range test' };
  await expect.poll(() => timer(page)).toEqual(running);
  await time(page, '14:30:00');
  await go(page).click();
  const written = `${LINE}\n2026-12-16 14:00-14:30 @beta range test\n`;
  await expect.poll(() => capture(page)).toBe(written);
  await expect(page.locator('#status')).toHaveText(/^Kept in capture\.txt/);

  await page.keyboard.press('Control+z');
  await expect.poll(() => capture(page)).toBe(`${LINE}\n`);
  await expect.poll(() => timer(page)).toEqual(running);
  await expect(field(page, 'this week')).toHaveValue('- Edited');
  await page.keyboard.press('Control+y');
  await expect.poll(() => capture(page)).toBe(written);
  await expect.poll(() => timer(page)).toBe(null);
});

test('Undo right after a discard waits for it', async ({ page }) => {
  await field(page, 'this week').fill('- Edited');
  await words(page).fill('@beta range test');
  await words(page).press('Enter');
  await expect.poll(async () => (await timer(page))?.text).toBe('range test');
  await words(page).click();
  const resume = await holdWrite(page, 'timer.json');
  await page.click('#timer-drop');
  await page.keyboard.press('Control+z');
  await resume();
  /* only a discard taken back can be done again */
  await page.keyboard.press('Control+y');
  await expect.poll(() => timer(page)).toBe(null);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await timer(page))?.text).toBe('range test');
  await expect(field(page, 'this week')).toHaveValue('- Edited');
});

test('another folder has its own timer and none of these words', async ({ page }) => {
  await running(page);
  await writeStored(page, { '2026-W51.md': report(51) }, 'second');
  await page.evaluate(() => {
    window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('second');
  });
  await words(page).fill('antenna test');
  await boardMenu(page, 'Storage');
  await page.click('#st-folder');
  await expect(page.locator('#storeview')).toBeHidden();
  await expect(page.locator('#timer')).not.toHaveClass(/run/);
  await expect(words(page)).toHaveValue('');
  expect((await timer(page)).text).toBe('antenna test');
  await go(page).click();
  await expect.poll(() => readStored(page, TIMER, 'second').catch(() => '')).toContain('"text":""');
});

test('a backup brings it back where none runs', async ({ page }) => {
  await running(page);
  const kept = await timer(page);
  await boardMenu(page, 'Storage');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#st-export')]);
  page.on('dialog', dialog => dialog.accept());
  const bring = async () => {
    await page.locator('#st-msg').evaluate(e => { e.textContent = ''; });
    await page.setInputFiles('#importzip', await download.path());
    await expect(page.locator('#st-msg')).toHaveText(/^Imported/);
  };
  await removeStored(page, TIMER);
  await bring();
  expect(await timer(page)).toEqual(kept);
  await writeStored(page, { [TIMER]: JSON.stringify(elsewhere) });
  await bring();
  expect(await timer(page)).toEqual(elsewhere);
});

test.describe('where the clocks change', () => {
  test.use({ timezoneId: 'America/New_York' });
  for (const [change, week, from, until] of [
    ['forward', '10', '2026-03-08T06:30:00Z', '2026-03-08T07:30:00Z'],
    ['back', '44', '2026-11-01T05:30:00Z', '2026-11-01T06:30:00Z'],
  ]) {
    test(`an hour is an hour when they go ${change}`, async ({ page }) => {
      await page.clock.setFixedTime(new Date(from));
      for (const name of ['2026-W50.md', '2026-W51.md']) await removeStored(page, name);
      await writeStored(page, { [`2026-W${week}.md`]: report(week), 'capture.txt': '' });
      await page.reload();
      await expectOpen(page, `2026-W${week}.md`);
      await words(page).fill('night run');
      await words(page).press('Enter');
      await expect.poll(async () => (await timer(page))?.text).toBe('night run');
      await page.clock.setFixedTime(new Date(until));
      await go(page).click();
      await expect(entry(page, 'night run')).toBeVisible();
      expect(await capture(page)).toBe(`${from.slice(0, 10)} 01:30-02:30 @alphareceiver night run\n`);
    });
  }
});
