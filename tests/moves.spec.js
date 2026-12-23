/*
 * moves.spec: planned lines move between Upcoming, the Backlog and the work.
 *
 * Every test follows lines of text: after each action a line is in exactly
 * one of the two files, under its heading.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  caretAt, choose, editor, field, listStored, newWeek, openBacklog, openWeek, openWith, projectMenu, readStored, record,
  refreshBoard, remembered, strip, summaryJson, tile, writeStored,
} from './helpers.js';

const report = ({ week = 51, upcoming = '- Field test:\n    - Book the range\n- Write the driver\n    - with DMA\n' } = {}) =>
  `---\nweek: ${week}\n---\n\n## Alpha receiver - _ days\nThis week:\n- Bench work\n\nStatus:\n- Ongoing\n\nUpcoming:\n${upcoming}
## Others - _ days\n- Weekly meeting\n`;
const PLANNED = '- Field test:\n    - Charge the batteries\n    - Pack the masts\n- Second prototype';
const plan = (text = PLANNED) => `## Alpha receiver\n\n${text}\n\n## Others\n\n- Order shelves\n`;
const REPORT = '2026-W51.md';
const FILES = { [REPORT]: report(), 'backlog.md': plan() };
const status = page => page.locator('#status');
const upcoming = page => field(page, 'upcoming');
const backlog = page => field(page, 'backlog');
const ways = (page, role) => page.locator(`.bfa:has(textarea[data-role="${role}"]) button`);
/* a button beside a line, found by what it does and the line's words */
const beside = (page, role, does, text) =>
  page.locator(`.bfa:has(textarea[data-role="${role}"]) button[aria-label^="${does}"][aria-label$=": ${text}"]`);
const putOff = (page, text) => beside(page, 'upcoming', 'Put it off', text).click();
const moveUp = (page, text) => beside(page, 'backlog', 'Move it up', text).click();
const finish = (page, role, text) => beside(page, role, 'Finished', text).click();
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T09:30:00Z'));
});
/* both files, once nothing waits to be written */
async function files(page) {
  await page.waitForFunction(() => dispatchEvent(new Event('beforeunload', { cancelable: true })));
  return [await readStored(page, REPORT), await readStored(page, 'backlog.md')];
}
async function open(page, more = {}) {
  await openWith(page, { ...FILES, ...more });
  await openBacklog(page);
}
/* the folder refuses to write one file until told otherwise */
const refuse = (page, name) => page.evaluate(name => {
  const original = window.realWritable ??= FileSystemFileHandle.prototype.createWritable;
  FileSystemFileHandle.prototype.createWritable = async function (...args) {
    if (this.name === name) throw new Error('the disk is full');
    return original.apply(this, args);
  };
}, name);

test('one nested line moves alone, and its heading stands on both sides', async ({ page }) => {
  await open(page);
  await moveUp(page, 'Charge the batteries');
  await expect(upcoming(page)).toHaveValue(
    '- Field test:\n    - Book the range\n    - Charge the batteries\n- Write the driver\n    - with DMA');
  await expect(backlog(page)).toHaveValue('- Field test:\n    - Pack the masts\n- Second prototype');
  await expect(page.locator('#bbacklog .brm')).toHaveText('2');
  expect(await files(page)).toEqual([
    report({ upcoming: '- Field test:\n    - Book the range\n    - Charge the batteries\n- Write the driver\n    - with DMA\n' }),
    plan('- Field test:\n    - Pack the masts\n- Second prototype')]);

  /* the last one takes the heading with it */
  await moveUp(page, 'Pack the masts');
  await expect(backlog(page)).toHaveValue('- Second prototype');
  await putOff(page, 'Book the range');
  await expect(backlog(page)).toHaveValue('- Second prototype\n- Field test:\n    - Book the range');

  /* and back again it joins the heading that is there */
  await putOff(page, 'Pack the masts');
  await moveUp(page, 'Pack the masts');
  await expect(upcoming(page)).toHaveValue(
    '- Field test:\n    - Charge the batteries\n    - Pack the masts\n- Write the driver\n    - with DMA');
  await expect(backlog(page)).toHaveValue('- Second prototype\n- Field test:\n    - Book the range');
  /* no Days are proposed because a line moved */
  expect(await strip(page)).toEqual([['Alpha receiver', '?'], ['Others', '?']]);
  expect((await files(page))[0]).toContain('## Alpha receiver - _ days');
});

test('a line takes along what is nested under it', async ({ page }) => {
  await open(page, { 'backlog.md': plan('* field TEST:\n\t* Charge the batteries') });
  await putOff(page, 'Write the driver');
  await expect(upcoming(page)).toHaveValue('- Field test:\n    - Book the range');
  await expect(backlog(page)).toHaveValue('* field TEST:\n\t* Charge the batteries\n- Write the driver\n    - with DMA');
  /* a heading with its lines joins the same one there: in another case, and
     a tab is an indentation too */
  await putOff(page, 'Field test:');
  await expect(upcoming(page)).toHaveValue('');
  await expect(backlog(page)).toHaveValue(
    '* field TEST:\n\t* Charge the batteries\n    - Book the range\n- Write the driver\n    - with DMA');
  await moveUp(page, 'field TEST:');
  await expect(upcoming(page)).toHaveValue('* field TEST:\n    * Charge the batteries\n    - Book the range');
  await expect(backlog(page)).toHaveValue('- Write the driver\n    - with DMA');
  await page.keyboard.press('Control+z');
  await expect(backlog(page)).toHaveValue(
    '* field TEST:\n\t* Charge the batteries\n    - Book the range\n- Write the driver\n    - with DMA');
});

test('what is written in the lines below a heading is not lost when its lines join another', async ({ page }) => {
  await open(page, { 'backlog.md': plan('- Field test:\n  only when it is dry\n    - Pack the masts\nLater:\n    - Paint it') });
  await moveUp(page, 'Pack the masts');
  await expect(upcoming(page)).toHaveValue(/driver\n {4}- with DMA\n- Field test:\n {2}only when it is dry\n {4}- Pack the masts$/);
  await moveUp(page, 'Later:');
  await expect(upcoming(page)).toHaveValue(/Pack the masts\n- Later:\n {4}- Paint it$/);
  await expect(backlog(page)).toHaveValue('- ');
  expect((await files(page))[1]).toBe('## Alpha receiver\n\n## Others\n\n- Order shelves\n');
});

test('the first line takes the place of an empty bullet, and a label that is missing is written', async ({ page }) => {
  await open(page, { [REPORT]: report({ upcoming: '- \n' }) });
  await moveUp(page, 'Second prototype');
  await expect(upcoming(page)).toHaveValue('- Second prototype');
  expect((await files(page))[0]).toBe(report({ upcoming: '- Second prototype\n' }));
  /* nothing left in the Report is an empty bullet again, not a missing section */
  await putOff(page, 'Second prototype');
  await expect(upcoming(page)).toHaveValue('');
  expect((await files(page))[0]).toBe(report({ upcoming: '- \n' }));

  await writeStored(page, { [REPORT]: report().replace(/Upcoming:[\s\S]*?\n\n/, '') });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(editor(page)).not.toHaveValue(/Upcoming/);
  await moveUp(page, 'Second prototype');
  await expect(editor(page)).toHaveValue(/- Ongoing\n\nUpcoming:\n- Second prototype\n\n## Others/);
});

test('a line without a bullet becomes one, so it does not join the line above', async ({ page }) => {
  await open(page, { 'backlog.md': plan('Parts arrive on Monday\n  or Tuesday\n- Second prototype') });
  await moveUp(page, 'Parts arrive on Monday');
  await expect(upcoming(page)).toHaveValue(/ {4}- with DMA\n- Parts arrive on Monday\n {2}or Tuesday$/);
  await expect(backlog(page)).toHaveValue('- Second prototype');
});

test('a moved line stands beside the others, however they are indented', async ({ page }) => {
  await open(page, { 'backlog.md': plan('    - Pack the masts\n- Second prototype') });
  await putOff(page, 'Write the driver');
  await expect(backlog(page)).toHaveValue('    - Pack the masts\n- Second prototype\n- Write the driver\n    - with DMA');
});

test('Undo finds a line again that was written with tabs', async ({ page }) => {
  await open(page, { [REPORT]: report({ upcoming: '- Paint it\n\tin red\n' }), 'backlog.md': plan('  - Pack the masts') });
  await putOff(page, 'Paint it');
  await expect(backlog(page)).toHaveValue('  - Pack the masts\n  - Paint it\n      in red');
  const [, file] = await files(page);
  await writeStored(page, { 'backlog.md': `${file}- By hand\n` });
  await page.keyboard.press('Control+z');
  await expect(upcoming(page)).toHaveValue('- Paint it\n\tin red');
  expect((await files(page))[1]).toBe(`${plan('  - Pack the masts')}- By hand\n`);
});

test('keys move the line with the caret, one line for every press', async ({ page }) => {
  await open(page);
  const before = await files(page);
  await caretAt(backlog(page), 'Pack the');
  await page.keyboard.press('Alt+Enter');
  await expect(upcoming(page)).toHaveValue(/ {4}- Pack the masts/);
  await expect(backlog(page)).toBeFocused();
  await page.keyboard.press('Control+z');
  await expect(backlog(page)).toHaveValue(PLANNED);

  await caretAt(backlog(page), 'Charge the');
  await page.keyboard.press('Alt+Enter');
  await page.keyboard.press('Alt+Enter');
  await expect(backlog(page)).toHaveValue('- Second prototype');
  await expect(upcoming(page)).toHaveValue(
    '- Field test:\n    - Book the range\n    - Charge the batteries\n    - Pack the masts\n- Write the driver\n    - with DMA');
  await caretAt(upcoming(page), 'with DMA');
  await page.keyboard.press('Alt+Enter');
  await expect(backlog(page)).toHaveValue('- Second prototype\n- Write the driver\n    - with DMA');
  await expect(upcoming(page)).toBeFocused();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Control+z');
  await expect(backlog(page)).toHaveValue(PLANNED);
  expect(await files(page)).toEqual(before);

  /* an empty bullet and other fields have nothing to move */
  await caretAt(field(page, 'this week'), 'Bench');
  await page.keyboard.press('Alt+Enter');
  await caretAt(upcoming(page), 'with DMA');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Alt+Enter');
  await page.keyboard.press('Control+z');
  await expect(upcoming(page)).toHaveValue(/with DMA$/);
  expect(await files(page)).toEqual(before);

  await page.keyboard.press('Escape');
  await page.keyboard.press('?');
  await expect(page.locator('#helpview tr', { hasText: 'Alt+Enter' })).toContainText('Upcoming');
});

test('Undo and redo restore both files', async ({ page }) => {
  await open(page);
  const before = await files(page);
  await moveUp(page, 'Charge the batteries');
  await expect(upcoming(page)).toHaveValue(/Charge/);
  const moved = await files(page);
  await page.locator('#btoast button').click();
  await expect(backlog(page)).toHaveValue(PLANNED);
  expect(await files(page)).toEqual(before);
  await page.keyboard.press('Control+y');
  await expect(upcoming(page)).toHaveValue(/Charge/);
  expect(await files(page)).toEqual(moved);

  await putOff(page, 'Write the driver');
  await expect(backlog(page)).toHaveValue(/driver/);
  await page.keyboard.press('Control+z');
  await expect(backlog(page)).not.toHaveValue(/driver/);
  await page.keyboard.press('Control+z');
  await expect(backlog(page)).toHaveValue(PLANNED);
  expect(await files(page)).toEqual(before);

  /* the first entry's file goes as it came */
  await page.evaluate(async () => (await (await navigator.storage.getDirectory())
    .getDirectoryHandle('granted-folder')).removeEntry('backlog.md'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(backlog(page)).toHaveValue('');
  await putOff(page, 'Book the range');
  await expect(backlog(page)).toHaveValue('- Field test:\n    - Book the range');
  await page.keyboard.press('Control+z');
  await expect.poll(() => listStored(page)).toEqual([REPORT]);
  await expect(editor(page)).toHaveValue(report());
});

test('Undo takes out only its own lines, and nothing once they are gone', async ({ page }) => {
  await open(page);
  await putOff(page, 'Write the driver');
  await expect(backlog(page)).toHaveValue(/driver/);
  await putOff(page, 'Book the range');
  await expect(backlog(page)).toHaveValue(/range/);
  /* by hand: a line under the heading, and another Project */
  const [, written] = await files(page);
  await writeStored(page, { 'backlog.md': `${written.replace('    - Book', '    - By hand\n    - Book')}\n## Beta\n- Also by hand\n` });
  await page.keyboard.press('Control+z');
  await expect(upcoming(page)).toHaveValue('- Field test:\n    - Book the range');
  expect((await files(page))[1]).toBe(
    `${plan(`- Field test:\n    - Charge the batteries\n    - Pack the masts\n    - By hand\n- Second prototype\n- Write the driver\n    - with DMA`)}\n## Beta\n- Also by hand\n`);

  await writeStored(page, { 'backlog.md': plan() });
  const [shown] = await files(page);
  await page.keyboard.press('Control+z');
  await expect(status(page)).toHaveText('Not undone: "Write the driver" is no longer in backlog.md');
  expect(await files(page)).toEqual([shown, plan()]);
});

test('Undo puts a line back although the Backlog has changed since', async ({ page }) => {
  await open(page);
  await moveUp(page, 'Charge the batteries');
  await expect(upcoming(page)).toHaveValue(/Charge/);
  await files(page);
  await writeStored(page, { 'backlog.md': plan('- By hand\n- Field test:\n    - Pack the masts') });
  await page.keyboard.press('Control+z');
  await expect(upcoming(page)).not.toHaveValue(/Charge/);
  expect(await files(page)).toEqual([report(), plan('- By hand\n- Field test:\n    - Pack the masts\n    - Charge the batteries')]);
});

test('a write that fails halfway leaves the line in both files', async ({ page }) => {
  await open(page);
  const both = async text => (await Promise.all([REPORT, 'backlog.md'].map(f => readStored(page, f)))).map(t => t.includes(text));
  /* up: the Report comes first */
  await refuse(page, 'backlog.md');
  await moveUp(page, 'Second prototype');
  await expect(status(page)).toHaveText('Save failed: the disk is full');
  expect(await both('Second prototype')).toEqual([true, true]);
  await refuse(page, null);
  await page.keyboard.press('Control+z');
  await expect(upcoming(page)).not.toHaveValue(/Second prototype/);
  expect(await files(page)).toEqual([report(), plan()]);

  /* down: the Backlog comes first */
  await refuse(page, REPORT);
  await putOff(page, 'Book the range');
  await expect(status(page)).toHaveText('Save failed: the disk is full');
  expect(await both('Book the range')).toEqual([true, true]);
  await refuse(page, null);
  await page.keyboard.press('Control+s');
  await expect(status(page)).toHaveText('Saved');
  expect(await both('Book the range')).toEqual([false, true]);

  /* the first write fails: nothing has moved */
  const before = await files(page);
  await refuse(page, 'backlog.md');
  await putOff(page, 'with DMA');
  await expect(status(page)).toHaveText('Not moved: the disk is full');
  await expect(upcoming(page)).toHaveValue(/with DMA/);
  expect(await files(page)).toEqual(before);
});

test('a Report changed on disk keeps the line in the Backlog', async ({ page }) => {
  await open(page);
  await field(page, 'status').fill('- In review');
  await writeStored(page, { [REPORT]: report().replace('Bench work', 'Work from the laptop') });
  await moveUp(page, 'Second prototype');
  await expect(status(page)).toHaveText('Save failed: resolve the change on disk first');
  await page.click('#disk-use');
  await expect(upcoming(page)).not.toHaveValue(/Second prototype/);
  expect(await readStored(page, 'backlog.md')).toBe(plan());
});

test('what is typed in the Backlog is saved before a line of it moves', async ({ page }) => {
  await open(page);
  await backlog(page).fill('- Second prototype\n- Typed just now');
  await moveUp(page, 'Typed just now');
  await expect(upcoming(page)).toHaveValue(/- Typed just now$/);
  expect((await files(page))[1]).toBe(plan('- Second prototype'));
  await page.keyboard.press('Control+z');
  await expect(backlog(page)).toHaveValue('- Second prototype\n- Typed just now');
  await page.keyboard.press('Control+z');
  await expect(backlog(page)).toHaveValue(PLANNED);
  expect(await files(page)).toEqual([report(), plan()]);
});

test('a Project shown as one field has no Upcoming to move to, nor has an older Report', async ({ page }) => {
  await open(page, { '2026-W50.md': report({ week: 50 }) });
  await expect(beside(page, 'backlog', 'Move it up', 'Second prototype')).toBeVisible();
  await choose(page, 'Others');
  await expect(backlog(page)).toHaveValue('- Order shelves');
  await expect(beside(page, 'backlog', 'Move it up', 'Order shelves')).toHaveCount(0);
  await caretAt(backlog(page), 'Order');
  await page.keyboard.press('Alt+Enter');
  await expect(backlog(page)).toHaveValue('- Order shelves');
  expect(await files(page)).toEqual([report(), plan()]);

  await openWeek(page, 50);
  await expect(upcoming(page)).toHaveValue(/Book the range/);
  await expect(ways(page, 'upcoming')).toHaveCount(0);
  await caretAt(upcoming(page), 'Book');
  await page.keyboard.press('Alt+Enter');
  await expect(upcoming(page)).toHaveValue(/Book the range/);
  expect((await files(page))[1]).toBe(plan());
});

test('a finished line becomes a This week bullet, without the headings it was under', async ({ page }) => {
  await open(page);
  const before = await files(page);
  await finish(page, 'upcoming', 'Book the range');
  await expect(field(page, 'this week')).toHaveValue('- Bench work\n- Book the range');
  await expect(upcoming(page)).toHaveValue('- Write the driver\n    - with DMA');
  await finish(page, 'upcoming', 'Write the driver');
  await expect(field(page, 'this week')).toHaveValue('- Bench work\n- Book the range\n- Write the driver\n    - with DMA');
  await expect(upcoming(page)).toHaveValue('');
  expect((await files(page))[1]).toBe(before[1]);

  await finish(page, 'backlog', 'Pack the masts');
  await expect(field(page, 'this week')).toHaveValue(/ {4}- with DMA\n- Pack the masts$/);
  await expect(backlog(page)).toHaveValue('- Field test:\n    - Charge the batteries\n- Second prototype');
  await finish(page, 'backlog', 'Field test:');
  await expect(field(page, 'this week')).toHaveValue(/- Pack the masts\n- Field test:\n {4}- Charge the batteries$/);
  await expect(backlog(page)).toHaveValue('- Second prototype');
  const after = await files(page);
  expect(after).toEqual([
    report({ upcoming: '- \n' }).replace('- Bench work', '- Bench work\n- Book the range\n- Write the driver\n' +
      '    - with DMA\n- Pack the masts\n- Field test:\n    - Charge the batteries'),
    plan('- Second prototype')]);

  for (let i = 0; i < 4; i++) await page.keyboard.press('Control+z');
  await expect(upcoming(page)).toHaveValue(/Book the range/);
  expect(await files(page)).toEqual(before);
  for (let i = 0; i < 4; i++) await page.keyboard.press('Control+y');
  await expect(backlog(page)).toHaveValue('- Second prototype');
  expect(await files(page)).toEqual(after);
});

test('a finished line takes the place of an empty bullet', async ({ page }) => {
  await open(page, {
    [REPORT]: report().replace('- Bench work', '- '),
    'backlog.md': plan('* Second prototype\n  * Order the parts\n1. Paint it\nCall the supplier'),
  });
  await finish(page, 'backlog', 'Second prototype');
  await expect(field(page, 'this week')).toHaveValue('- Second prototype\n  * Order the parts');
  /* whatever its bullet was, it is one of the list now */
  await finish(page, 'backlog', 'Paint it');
  await finish(page, 'backlog', 'Call the supplier');
  await expect(field(page, 'this week')).toHaveValue(
    '- Second prototype\n  * Order the parts\n- Paint it\n- Call the supplier');
  await expect(backlog(page)).toHaveValue('- ');
  expect((await files(page))[1]).toBe('## Alpha receiver\n\n## Others\n\n- Order shelves\n');
});

test('in Others a finished line joins the list, by key too', async ({ page }) => {
  await open(page);
  await choose(page, 'Others');
  await caretAt(backlog(page), 'Order');
  await page.keyboard.press('Control+Enter');
  await expect(field(page, 'text')).toHaveValue('- Weekly meeting\n- Order shelves');
  await expect(backlog(page)).toHaveValue('- ');
  expect(await files(page)).toEqual([
    `${report()}- Order shelves\n`, `## Alpha receiver\n\n${PLANNED}\n\n## Others\n`]);
  await page.keyboard.press('Control+z');
  await expect(field(page, 'text')).toHaveValue('- Weekly meeting');
  expect(await files(page)).toEqual([report(), plan()]);

  await choose(page, 'Alpha receiver');
  await caretAt(upcoming(page), 'Book');
  await page.keyboard.press('Control+Enter');
  await expect(field(page, 'this week')).toHaveValue('- Bench work\n- Book the range');
  await expect(upcoming(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press('?');
  await expect(page.locator('#helpview tr', { hasText: 'Ctrl+Enter' })).toContainText('This week');
});

test('finishing marks no record and changes no Days', async ({ page }) => {
  const decisions = async () =>
    JSON.parse(await readStored(page, '.weekly-report/snapshots/2026-W51.json').catch(() => 'null'))?.decisions;
  await open(page, {
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
      commits: [{ repo: 'alpha', date: '2026-12-15', hash: 'a1a1a1a', subject: 'Second prototype' }],
    }),
    '.weekly-report/associations.json': remembered({ alpha: 'Alpha receiver' }),
  });
  await refreshBoard(page);
  await expect(record(page, 'Second prototype')).toBeVisible();
  const days = await strip(page);
  const decided = await decisions();
  await finish(page, 'backlog', 'Second prototype');
  await expect(field(page, 'this week')).toHaveValue('- Bench work\n- Second prototype');
  await expect(record(page, 'Second prototype')).not.toContainText('in the text');
  expect(await strip(page)).toEqual(days);
  await files(page);
  expect(await decisions()).toEqual(decided);
});

test('the buttons stand beside their lines, also where a line wraps', async ({ page }) => {
  const long = 'Compare the second antenna with the first one over the whole band and write down what changed since the spring campaign';
  await open(page, { 'backlog.md': plan(`- ${long}\n    - ${long}\n\n- Averyveryveryveryveryveryveryveryveryveryveryveryveryveryverylongword_${'x'.repeat(60)}\n- Last`) });
  for (const width of [1366, 1000, 700]) {
    await page.setViewportSize({ width, height: 900 });
    const [text, layer, last, right] = await page.evaluate(() => {
      const area = document.querySelector('textarea[data-role="backlog"]');
      const over = area.nextElementSibling;
      const box = area.getBoundingClientRect();
      const button = [...over.querySelectorAll('button')].at(-1).getBoundingClientRect();
      return [box.height, over.getBoundingClientRect().height, box.bottom - button.bottom, box.right - button.right];
    });
    expect(layer).toBe(text);
    expect(last).toBeLessThan(14);
    expect(last).toBeGreaterThan(0);
    expect(right).toBeGreaterThanOrEqual(0);
  }
});

/* ------------------------------------------------------ whole Projects */

const rename = async (page, from, to) => {
  await projectMenu(page, from, 'Rename');
  await page.keyboard.press('Control+a');
  await page.keyboard.type(to);
  await page.keyboard.press('Enter');
};
/* answers every question with yes and keeps what was asked */
const asked = page => {
  const questions = [];
  page.on('dialog', d => { questions.push(d.message()); d.accept(); });
  return questions;
};

test('a removed Project leaves its Upcoming in the Backlog', async ({ page }) => {
  await open(page);
  const questions = asked(page);
  const before = await files(page);
  await projectMenu(page, 'Alpha receiver', 'Remove');
  await expect(tile(page, 'Alpha receiver')).toHaveCount(0);
  expect(questions).toEqual(['Remove Alpha receiver from this Report, with its text? ' +
    'Its Upcoming moves to the Backlog. Undo brings it back.']);
  await expect.poll(() => files(page)).toEqual([
    '---\nweek: 51\n---\n\n## Others - _ days\n- Weekly meeting\n',
    plan('- Field test:\n    - Charge the batteries\n    - Pack the masts\n    - Book the range\n- Second prototype\n' +
      '- Write the driver\n    - with DMA')]);
  const after = await files(page);
  await page.keyboard.press('Control+z');
  await expect(upcoming(page)).toHaveValue(/Book the range/);
  await expect(backlog(page)).toHaveValue(PLANNED);
  expect(await files(page)).toEqual(before);
  await page.keyboard.press('Control+y');
  await expect(tile(page, 'Alpha receiver')).toHaveCount(0);
  await expect.poll(() => files(page)).toEqual(after);
});

test('an Upcoming in any shape goes to the Backlog with its Project', async ({ page }) => {
  await open(page, {
    [REPORT]: '---\nweek: 51\n---\n\n## Beta - _ days\nUpcoming: Paint it\n\nStatus:\n- Ongoing\n\nUpcoming:\n\n' +
      '- \n- Sell it\n\n## Others - _ days\n- Weekly meeting\n',
  });
  const questions = asked(page);
  await projectMenu(page, 'Beta', 'Remove');
  await expect(tile(page, 'Beta')).toHaveCount(0);
  expect(questions).toEqual(['Remove Beta from this Report? Its Upcoming moves to the Backlog. Undo brings it back.']);
  await expect.poll(async () => (await files(page))[1]).toBe(`${plan()}\n## Beta\n\n- Paint it\n- Sell it\n`);
});

test('a Project stays when the Backlog cannot take its Upcoming', async ({ page }) => {
  await open(page);
  asked(page);
  const before = await files(page);
  await refuse(page, 'backlog.md');
  await projectMenu(page, 'Alpha receiver', 'Remove');
  await expect(status(page)).toHaveText('Not removed: the disk is full');
  await expect(tile(page, 'Alpha receiver')).toBeVisible();
  expect(await files(page)).toEqual(before);
});

test('in an older Report the question names the Upcoming that would be lost', async ({ page }) => {
  await open(page, { '2026-W50.md': report({ week: 50 }).replace('- Bench work', '- ') });
  await openWeek(page, 50);
  const questions = asked(page);
  await projectMenu(page, 'Alpha receiver', 'Remove');
  await expect(tile(page, 'Alpha receiver')).toHaveCount(0);
  expect(questions).toEqual(['Remove Alpha receiver from this Report, with its Upcoming? Undo brings it back.']);
  expect((await files(page))[1]).toBe(plan());
});

test('+ offers the Projects that have entries and are not in the Report', async ({ page }) => {
  const file = `${plan()}\n## Gamma - 2 days\n- Order parts\n- Paint it\n\n## Delta\n\n## gamma\n- Sell it\n\n## Old name\n- Once more\n`;
  await open(page, {
    'backlog.md': file,
    '.project-aliases.json': JSON.stringify({ 'old name': 'New name' }),
  });
  const before = await files(page);
  await page.click('#bpadd');
  await expect(page.locator('#bmenu button')).toHaveText(['Gamma · 3', 'New name · 1', 'Another name…']);
  await page.locator('#bmenu button', { hasText: 'Gamma' }).click();
  await expect(page.locator('#bstrip .bp.on .bpn')).toHaveText('Gamma');
  await expect(backlog(page)).toHaveValue('- Order parts\n- Paint it\n- Sell it');
  expect((await files(page))[1]).toBe(file);
  await moveUp(page, 'Paint it');
  await expect(upcoming(page)).toHaveValue('- Paint it');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(tile(page, 'Gamma')).toHaveCount(0);
  expect(await files(page)).toEqual(before);

  /* its Backlog opens although it was folded and the Markdown was shown */
  await page.keyboard.press('Escape');
  await page.keyboard.press('b');
  await page.locator('#bviews button', { hasText: 'Markdown' }).click();
  await page.click('#bpadd');
  await page.locator('#bmenu button', { hasText: 'New name' }).click();
  await expect(backlog(page)).toHaveValue('- Once more');

  await page.click('#bpadd');
  await page.locator('#bmenu button', { hasText: 'Another name' }).click();
  await page.keyboard.type('Epsilon');
  await page.keyboard.press('Enter');
  await expect(page.locator('#bstrip .bp.on .bpn')).toHaveText('Epsilon');
});

test('+ asks for the name at once when there is nothing to offer', async ({ page }) => {
  await open(page, { '2026-W50.md': report({ week: 50 }), 'backlog.md': `${plan()}\n## Gamma\n- \n` });
  await page.click('#bpadd');
  await expect(page.locator('.bpname')).toBeFocused();
  await page.keyboard.press('Escape');
  await writeStored(page, { 'backlog.md': `${plan()}\n## Gamma\n- Order parts\n` });
  await openWeek(page, 50);
  await page.click('#bpadd');
  await expect(page.locator('.bpname')).toBeFocused();
});

test('a renamed Project keeps its entries', async ({ page }) => {
  const file = `Mine.\n\n${plan().replace('## Alpha receiver', '## alpha receiver - 3 days')}`;
  await open(page, { 'backlog.md': file });
  const before = await files(page);
  await backlog(page).fill(`${PLANNED}\n- Typed just now`);
  await rename(page, 'Alpha receiver', 'Beta');
  await expect(tile(page, 'Beta')).toBeVisible();
  await expect(tile(page, 'Beta').locator('.bpw')).toBeFocused();
  await expect(backlog(page)).toHaveValue(`${PLANNED}\n- Typed just now`);
  await expect.poll(() => files(page)).toEqual([
    report().replace('Alpha receiver', 'Beta'),
    file.replace('alpha receiver', 'Beta').replace(PLANNED, `${PLANNED}\n- Typed just now`)]);
  await page.keyboard.press('Control+z');
  await expect(tile(page, 'Alpha receiver')).toBeVisible();
  await expect(backlog(page)).toHaveValue(`${PLANNED}\n- Typed just now`);
  await page.keyboard.press('Control+z');
  await expect(backlog(page)).toHaveValue(PLANNED);
  expect(await files(page)).toEqual(before);
});

test('a renamed Project keeps its entries when the new name has some already', async ({ page }) => {
  const file = `## Beta\n- Of old\n\n${plan()}`;
  await open(page, { 'backlog.md': file });
  await rename(page, 'Alpha receiver', 'Beta');
  await expect(backlog(page)).toHaveValue(`- Of old\n${PLANNED}`);
  await expect.poll(async () => (await files(page))[1]).toBe(file.replace('Alpha receiver', 'Beta'));
  /* by hand, before Undo: only the heading that was renamed gets its name back */
  await writeStored(page, { 'backlog.md': file.replace('Alpha receiver', 'Beta').replace('- Of old', '- Of old\n- By hand') });
  await page.keyboard.press('Control+z');
  await expect(tile(page, 'Alpha receiver')).toBeVisible();
  await expect(backlog(page)).toHaveValue(PLANNED);
  expect(await files(page)).toEqual([report(), file.replace('- Of old', '- Of old\n- By hand')]);
  await page.keyboard.press('Control+y');
  await expect(backlog(page)).toHaveValue(`- Of old\n- By hand\n${PLANNED}`);
});

test('History follows a rename that Undo and redo meet at once, or that failed halfway', async ({ page }) => {
  const aliases = async () => JSON.parse(await readStored(page, '.project-aliases.json').catch(() => '{}'));
  await open(page, { '2026-W50.md': report({ week: 50 }) });
  const before = await files(page);
  await rename(page, 'Alpha receiver', 'Beta');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+y');
  await expect(tile(page, 'Beta')).toBeVisible();
  await expect.poll(aliases).toEqual({ 'Alpha receiver': 'Beta' });

  for (const name of ['.project-aliases.json', 'backlog.md']) {
    await refuse(page, name);
    await page.keyboard.press('Control+z');
    await expect(status(page)).toHaveText('Not undone: the disk is full');
    await expect(tile(page, 'Beta')).toBeVisible();
  }
  await refuse(page, null);
  await page.keyboard.press('Control+z');
  await expect(tile(page, 'Alpha receiver')).toBeVisible();
  expect(await files(page)).toEqual(before);
  expect(await aliases()).toEqual({});
});

test('in an older Report a new name leaves the Backlog alone', async ({ page }) => {
  await open(page, { '2026-W50.md': report({ week: 50 }) });
  await openWeek(page, 50);
  await rename(page, 'Alpha receiver', 'Beta');
  await expect(tile(page, 'Beta')).toBeVisible();
  expect((await files(page))[1]).toBe(plan());
});

test('a Project whose Backlog waits for a choice is neither removed nor renamed', async ({ page }) => {
  await open(page);
  asked(page);
  await backlog(page).fill('- Mine');
  await writeStored(page, { 'backlog.md': plan('- Theirs') });
  await rename(page, 'Alpha receiver', 'Beta');
  await expect(status(page)).toHaveText('Not renamed: choose which Backlog of Alpha receiver stays first');
  await projectMenu(page, 'Alpha receiver', 'Remove');
  await expect(status(page)).toHaveText('Not removed: choose which Backlog of Alpha receiver stays first');
  await expect(tile(page, 'Alpha receiver')).toBeVisible();
  expect(await readStored(page, REPORT)).toBe(report());
  await page.click('[data-plan="mine"]');
  await expect.poll(() => readStored(page, 'backlog.md')).toBe(plan('- Mine'));
});

test('a new week takes over no Project because of its entries', async ({ page }) => {
  await open(page, { 'backlog.md': `${plan()}\n## Gamma\n- Order parts\n` });
  await newWeek(page);
  await page.fill('#wk-first', '52');
  await page.click('#wk-create');
  await expect(page.locator('#bname')).toHaveText('Week 52');
  expect((await strip(page)).map(p => p[0])).toEqual(['Alpha receiver', 'Others']);
  await openBacklog(page);
  await expect(backlog(page)).toHaveValue(PLANNED);
});

test('a choice about the Backlog can still be made when a newer Report arrives', async ({ page }) => {
  await open(page);
  await backlog(page).fill('- Mine');
  await writeStored(page, { 'backlog.md': plan('- Theirs'), '2026-W52.md': report({ week: 52 }) });
  await expect(status(page)).toHaveText(/choose which text stays/);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.locator('#bnext:enabled').click();
  await expect(status(page)).toContainText('choose which Backlog of Alpha receiver stays first');
  await page.click('[data-plan="mine"]');
  await expect.poll(() => readStored(page, 'backlog.md')).toBe(plan('- Mine'));
  await expect(page.locator('#bbacklog')).toBeEmpty();
  await page.click('#bnext');
  await expect(page.locator('#bname')).toHaveText('Week 52');
});
