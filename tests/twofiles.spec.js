/*
 * twofiles.spec: the Report and the Backlog stay in step while writes are
 * slow or fail, while the author goes on typing, and when files change
 * outside the editor.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  caretAt, choose, editor, field, holdWrite, listStored, newWeek, openWeek, projectMenu, readStored, removeStored, showText, tile,
  writeStored,
} from './helpers.js';
import {
  PLANNED, REPORT, backlog, files, finish, moveUp, open, plan, putOff, refuse, rename, report, status, upcoming,
} from './plans.js';

const comeBack = page => page.evaluate(() => window.dispatchEvent(new Event('focus')));
/* the folder takes its time to write one file, as a synced one can */
const slow = (page, name, ms = 300) => page.evaluate(([name, ms]) => {
  const original = FileSystemFileHandle.prototype.createWritable;
  FileSystemFileHandle.prototype.createWritable = async function (...args) {
    if (this.name === name) {
      window.writing = true;
      await new Promise(done => setTimeout(done, ms));
    }
    return original.apply(this, args);
  };
}, [name, ms]);
const writing = page => page.waitForFunction(() => window.writing);

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T09:30:00Z'));
});

/* ------------------------------------------------- typing meanwhile */

test('what is typed while the Backlog is written is kept', async ({ page }) => {
  await open(page, { 'backlog.md': plan('- One') });
  await slow(page, 'backlog.md');
  await caretAt(backlog(page), 'One');
  await page.keyboard.type(' two');
  await writing(page);
  await page.keyboard.type(' three');
  expect((await files(page))[1]).toBe(plan('- One two three'));
  await expect(backlog(page)).toHaveValue('- One two three');
});

test('what is typed while Undo writes the Backlog is kept', async ({ page }) => {
  await open(page);
  await moveUp(page, 'Second prototype');
  await expect(backlog(page)).not.toHaveValue(/Second/);
  await files(page);
  await slow(page, 'backlog.md');
  await caretAt(field(page, 'status'), 'Ongoing');
  await page.keyboard.press('Control+z');
  await writing(page);
  await page.keyboard.type(' until May');
  await page.keyboard.press('Enter');
  await expect(field(page, 'status')).toHaveValue(/^- Ongoing until May\n/);
  await expect(backlog(page)).toHaveValue(PLANNED);
  await page.keyboard.press('Control+z');
  await expect(field(page, 'status')).toHaveValue('- Ongoing');
  expect(await files(page)).toEqual([report(), plan()]);
});

for (const [name, from, line, next] of [
  [REPORT, backlog, 'Charge the batteries', '- Field test:\n    - soon Pack the masts\n- Second prototype'],
  ['backlog.md', upcoming, 'Book the range', '- soon Write the driver\n    - with DMA'],
]) {
  test(`typing goes on in the next line while a move waits for ${name}`, async ({ page }) => {
    await open(page);
    await slow(page, name);
    await caretAt(from(page), line);
    await page.keyboard.press('Alt+Enter');
    await writing(page);
    await page.keyboard.type('soon ');
    await expect(from(page)).toHaveValue(next);
    const both = await files(page);
    await expect(page.locator('.bldisk')).toHaveCount(0);
    expect(both.filter(text => text.includes(line))).toHaveLength(1);
  });
}

test('what is typed during a move is kept when the focus leaves the field', async ({ page }) => {
  await open(page);
  await slow(page, 'backlog.md');
  await caretAt(upcoming(page), 'Book the range');
  await page.keyboard.press('Alt+Enter');
  await writing(page);
  await page.keyboard.type('soon ');
  await page.evaluate(() => document.activeElement.blur());
  await expect(upcoming(page)).toHaveValue('- soon Write the driver\n    - with DMA');
});

test('what is typed in two fields during a move goes to each of them', async ({ page }) => {
  await open(page);
  await slow(page, 'backlog.md', 1000);
  await caretAt(field(page, 'status'), 'Ongoing');
  await putOff(page, 'Book the range');
  await writing(page);
  await page.keyboard.type(' in public');
  await backlog(page).click();
  await page.keyboard.type(' in private');
  await field(page, 'status').click();
  await page.keyboard.type(' again');
  await expect(field(page, 'status')).toHaveValue('- Ongoing in public again');
  await expect(backlog(page)).toHaveValue(/ in private/);
  const [week, planned] = await files(page);
  expect(week).not.toContain('private');
  expect(planned).toContain(' in private');
});

test('what is typed wrong during a move can be corrected', async ({ page }) => {
  await open(page);
  await slow(page, 'backlog.md', 1000);
  await caretAt(field(page, 'status'), 'Ongoing');
  await putOff(page, 'Book the range');
  await writing(page);
  await page.keyboard.type(' tX');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('est');
  await expect(field(page, 'status')).toHaveValue('- Ongoing test');
});

test('another Project is chosen once what was typed during a move is in its text', async ({ page }) => {
  await open(page);
  await slow(page, 'backlog.md');
  await caretAt(upcoming(page), 'Book the range');
  await page.keyboard.press('Alt+Enter');
  await writing(page);
  await page.keyboard.type('soon ');
  await choose(page, 'Others');
  await expect(field(page, 'text')).toHaveValue('- Weekly meeting');
  const [week] = await files(page);
  expect(week).toBe(report({ upcoming: '- soon Write the driver\n    - with DMA\n' }));
});

test('what is typed in a Project while it is removed does not go into another', async ({ page }) => {
  /* the same fields in both, so that it could */
  const rest = '## Beta - _ days\nThis week:\n- Other work\n\nStatus:\n- Fine\n\nUpcoming:\n- Audit\n';
  await open(page, { [REPORT]: report().replace(/## Others[\s\S]*/, rest) });
  page.on('dialog', d => d.accept());
  await slow(page, 'backlog.md');
  await projectMenu(page, 'Alpha receiver', 'Remove');
  await writing(page);
  await caretAt(upcoming(page), 'with DMA');
  await page.keyboard.type(' soon');
  await expect(tile(page, 'Alpha receiver')).toHaveCount(0);
  expect((await files(page))[0]).toBe(`---\nweek: 51\n---\n\n${rest}`);
});

test('a move is about the line the caret was in when the key was pressed', async ({ page }) => {
  await open(page);
  await slow(page, 'backlog.md');
  await backlog(page).fill('- Share this\n- Confidential\n- Private');
  await caretAt(backlog(page), 'Share');
  await page.keyboard.press('Alt+Enter');
  await writing(page);
  await page.keyboard.press('Control+End');
  await backlog(page).click({ position: { x: 60, y: 60 } });
  await page.keyboard.press('Alt+Enter');
  await expect(backlog(page)).toHaveValue('- Private');
  await expect(upcoming(page)).toHaveValue(/- Share this\n- Confidential$/);
});

test('a Project is not taken for another one while its removal is written', async ({ page }) => {
  const rest = '## Beta - _ days\n- Other work\n\n## Others - _ days\n- Weekly meeting\n';
  await open(page, { [REPORT]: report().replace(/## Others[\s\S]*/, rest) });
  page.on('dialog', d => d.accept());
  await slow(page, 'backlog.md');
  await projectMenu(page, 'Alpha receiver', 'Remove');
  await writing(page);
  await page.keyboard.press('Alt+ArrowRight');
  await expect(tile(page, 'Alpha receiver')).toHaveCount(0);
  expect((await files(page))[0]).toBe(`---\nweek: 51\n---\n\n${rest}`);
});

test('a move stops when the Report was replaced from disk meanwhile', async ({ page }) => {
  const oneField = report().replace('Status:\n- Ongoing', 'Status: Ongoing');
  await open(page);
  await page.evaluate(oneField => {
    /* as another program would, just before the editor has read the Backlog */
    const read = FileSystemFileHandle.prototype.getFile;
    FileSystemFileHandle.prototype.getFile = async function () {
      if (this.name === 'backlog.md' && bd.holding) {
        FileSystemFileHandle.prototype.getFile = read;
        await writeFile(state.current, oneField);
        await checkDisk();
      }
      return read.call(this);
    };
  }, oneField);
  await moveUp(page, 'Second prototype');
  await expect(status(page)).toHaveText('Not moved: there is no Upcoming to write in');
  expect(await files(page)).toEqual([oneField, plan()]);
});

test('what is clicked while Undo writes the Backlog comes after it', async ({ page }) => {
  await open(page);
  await moveUp(page, 'Second prototype');
  await expect(backlog(page)).not.toHaveValue(/Second/);
  await files(page);
  await slow(page, 'backlog.md');
  await page.keyboard.press('Control+z');
  await writing(page);
  await page.click('#bmain');
  await expect(page.locator('#btoast')).toContainText('Week confirmed');
  await expect(backlog(page)).toHaveValue(PLANNED);
  await expect(upcoming(page)).not.toHaveValue(/Second/);
  expect((await files(page))[1]).toBe(plan());
});

test('Undo gives way to an edit that came in while it wrote the Backlog', async ({ page }) => {
  await open(page);
  await moveUp(page, 'Second prototype');
  await expect(backlog(page)).not.toHaveValue(/Second/);
  const [, moved] = await files(page);
  await showText(page);
  await slow(page, 'backlog.md');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await writing(page);
  await page.locator('[data-act="project"]').click();
  const both = await files(page);
  expect(both[0]).toMatch(/- Second prototype[\s\S]*## New project/);
  expect(both[1]).toBe(moved);
});

test('typing in the Report after a move is a step of its own', async ({ page }) => {
  await open(page);
  await backlog(page).fill(`${PLANNED}\n- Typed`);
  await field(page, 'status').fill('- In review');
  await page.keyboard.press('Control+z');
  await expect(field(page, 'status')).toHaveValue('- Ongoing');
  await expect(backlog(page)).toHaveValue(`${PLANNED}\n- Typed`);
  await page.keyboard.press('Control+z');
  await expect(backlog(page)).toHaveValue(PLANNED);
});

/* ------------------------------------------- leaving with text unsaved */

/* ------------------------------------------- another machine meanwhile */

const THEIRS = '- Plan from the other machine\n';
for (const [what, act, mine] of [
  ['typed', async page => {
    await caretAt(backlog(page), 'Second prototype');
    await page.keyboard.type(' in May');
  }, '- Second prototype in May'],
  ['put off', page => putOff(page, 'Book the range'), '- Book the range'],
  ['finished', page => finish(page, 'backlog', 'Second prototype'), null],
]) {
  test(`a line synced for another Project stays beside what is ${what}`, async ({ page }) => {
    await open(page);
    const resume = await holdWrite(page, 'backlog.md');
    await act(page);
    await page.waitForFunction(() => window.letWrite);
    await writeStored(page, { 'backlog.md': plan() + THEIRS });
    await resume();
    const [, planned] = await files(page);
    expect(planned).toContain(`- Order shelves\n${THEIRS}`);
    if (mine) expect(planned).toContain(mine);
    else expect(planned).not.toContain('Second prototype');
  });
}

test('Undo of a move keeps a line synced while it is written', async ({ page }) => {
  await open(page);
  await putOff(page, 'Book the range');
  await files(page);
  const resume = await holdWrite(page, 'backlog.md');
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => window.letWrite);
  await writeStored(page, { 'backlog.md': await readStored(page, 'backlog.md') + THEIRS });
  await resume();
  const [week, planned] = await files(page);
  expect(week).toBe(report());
  expect(planned).toBe(plan() + THEIRS);
});

test('what is synced for the same Project while the Backlog is written is a choice', async ({ page }) => {
  await open(page);
  const resume = await holdWrite(page, 'backlog.md');
  await caretAt(backlog(page), 'Second prototype');
  await page.keyboard.type(' in May');
  await page.waitForFunction(() => window.letWrite);
  const theirs = plan(`${PLANNED} in June`);
  await writeStored(page, { 'backlog.md': theirs });
  await resume();
  await expect(page.locator('.bldisk')).toBeVisible();
  await expect(backlog(page)).toHaveValue(`${PLANNED} in May`);
  expect(await readStored(page, 'backlog.md')).toBe(theirs);
});

test('leaving the page asks while the Backlog is not saved', async ({ page }) => {
  await open(page);
  const asks = () => page.evaluate(() => !dispatchEvent(new Event('beforeunload', { cancelable: true })));
  expect(await asks()).toBe(false);
  await refuse(page, 'backlog.md');
  await backlog(page).fill('- Mine');
  await expect(status(page)).toHaveText('Save failed: the disk is full');
  expect(await asks()).toBe(true);
  await expect(page.locator('#dirty')).toBeVisible();
});

test('leaving the page asks while a move is under way', async ({ page }) => {
  await open(page);
  await page.evaluate(name => {
    const original = FileSystemFileHandle.prototype.getFile;
    FileSystemFileHandle.prototype.getFile = async function () {
      if (this.name === name) {
        window.reading = true;
        await new Promise(done => setTimeout(done, 300));
      }
      return original.apply(this);
    };
  }, REPORT);
  await putOff(page, 'Book the range');
  await page.waitForFunction(() => window.reading);
  expect(await page.evaluate(() => !dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(true);
  expect((await files(page))[1]).toContain('Book the range');
});

test('another folder and a new week wait for what is typed in the Backlog', async ({ page }) => {
  await open(page);
  await backlog(page).fill('- Mine');
  await page.click('#bmore');
  await page.locator('#bmenu button', { hasText: 'Storage' }).click();
  await page.click('#st-folder');
  await expect(page.locator('#storeview')).toBeHidden();
  expect((await files(page))[1]).toBe(plan('- Mine'));

  await refuse(page, 'backlog.md');
  await backlog(page).fill('- Mine too');
  await newWeek(page);
  await page.fill('#wk-first', '52');
  await page.click('#wk-create');
  await expect(status(page)).toContainText('the disk is full');
  await expect(page.locator('#bname')).toHaveText('Week 51');
  await expect(backlog(page)).toHaveValue('- Mine too');
  expect(await listStored(page)).not.toContain('2026-W52.md');
});

test('another Report waits for what is typed while the Backlog is saved', async ({ page }) => {
  await open(page, { '2026-W50.md': report({ week: 50 }) });
  await slow(page, 'backlog.md');
  await backlog(page).fill('- Mine');
  await page.click('#bprev');
  await writing(page);
  await field(page, 'status').fill('- Just typed');
  await expect(page.locator('#bname')).toHaveText('Week 50');
  expect(await files(page)).toEqual([report().replace('- Ongoing', '- Just typed'), plan('- Mine')]);
});

test('another Report waits for a move', async ({ page }) => {
  await open(page, { '2026-W50.md': report({ week: 50 }) });
  await slow(page, REPORT);
  await moveUp(page, 'Second prototype');
  await writing(page);
  await openWeek(page, 50);
  const both = await files(page);
  expect(both.map(text => text.includes('Second prototype'))).toEqual([true, false]);
  expect(await readStored(page, '2026-W50.md')).toBe(report({ week: 50 }));
});

test('a new heading is not written into an open code block', async ({ page }) => {
  const file = '## Others\n\n- Order shelves\n```\nmake\n';
  await open(page, { 'backlog.md': file });
  await putOff(page, 'Book the range');
  await expect(status(page)).toHaveText('Not moved: a code block in backlog.md is not closed');
  await expect(upcoming(page)).toHaveValue(/Book the range/);
  expect(await files(page)).toEqual([report(), file]);
});

/* ------------------------------------------------ choices and conflicts */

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

test('a choice about the Backlog can still be made when its Project has left the text', async ({ page }) => {
  await open(page, { '2026-W50.md': report({ week: 50 }) });
  await backlog(page).fill('- Mine');
  await writeStored(page, { 'backlog.md': plan('- Theirs') });
  await expect(page.locator('.bldisk')).toBeVisible();
  await showText(page);
  await editor(page).fill('---\nweek: 51\n---\n\n## Others - _ days\n- Weekly meeting\n');
  await page.locator('#bviews button', { hasText: 'Fields' }).click();
  await expect(page.locator('.bldisk')).toContainText('The Backlog of Alpha receiver changed on disk too');
  await expect(page.locator('.bldisk pre')).toHaveText(['- Mine', '- Theirs']);
  await page.click('[data-plan="mine"]');
  await expect(page.locator('.bldisk')).toHaveCount(0);
  await openWeek(page, 50);
  expect(await readStored(page, 'backlog.md')).toBe(plan('- Mine'));
});

test('an older Report offers the choice and nothing else of the Backlog', async ({ page }) => {
  await open(page);
  await backlog(page).fill('- Mine');
  await writeStored(page, { 'backlog.md': plan('- Theirs'), '2026-W52.md': report({ week: 52 }) });
  await expect(page.locator('.bldisk')).toBeVisible();
  await comeBack(page);
  await expect(backlog(page)).toHaveCount(0);
  await choose(page, 'Others');
  await expect(page.locator('.bldisk pre')).toHaveText(['- Mine', '- Theirs']);
  await expect(backlog(page)).toHaveCount(0);
  await page.click('[data-plan="disk"]');
  await expect(page.locator('#bbacklog')).toBeEmpty();
  expect(await readStored(page, 'backlog.md')).toBe(plan('- Theirs'));
});

test('Undo returns to the version that was chosen, not to one before it', async ({ page }) => {
  await open(page);
  await backlog(page).fill('- Mine');
  await writeStored(page, { 'backlog.md': plan('- Chosen') });
  await page.click('[data-plan="disk"]');
  await expect(backlog(page)).toHaveValue('- Chosen');
  await backlog(page).fill('- Chosen and more');
  await page.keyboard.press('Control+z');
  await expect(backlog(page)).toHaveValue('- Chosen');
  await page.keyboard.press('Control+z');
  await expect(status(page)).toHaveText('Not undone: the Backlog of Alpha receiver has changed since');
  expect((await files(page))[1]).toBe(plan('- Chosen'));
});

test('a Report in conflict is settled before the Backlog follows it', async ({ page }) => {
  await open(page);
  page.on('dialog', d => d.accept());
  await field(page, 'status').fill('- In review');
  await writeStored(page, { [REPORT]: report().replace('Bench work', 'Work from the laptop') });
  await rename(page, 'Alpha receiver', 'Beta');
  await expect(status(page)).toHaveText('Not renamed: resolve the change on disk first');
  await page.click('#disk-use');
  await expect(tile(page, 'Alpha receiver')).toBeVisible();
  await expect(backlog(page)).toHaveValue(PLANNED);
  expect(await readStored(page, 'backlog.md')).toBe(plan());
});

/* --------------------------------------------------- a newer Report */

test('Undo leaves the Backlog alone once a newer Report has it', async ({ page }) => {
  await open(page);
  await moveUp(page, 'Second prototype');
  await expect(backlog(page)).not.toHaveValue(/Second/);
  const moved = await files(page);
  await writeStored(page, { '2026-W52.md': report({ week: 52 }) });
  await comeBack(page);
  await expect(page.locator('#bbacklog')).toBeEmpty();
  await page.keyboard.press('Control+z');
  await expect(status(page)).toHaveText('Not undone: a newer Report has the Backlog now');
  expect(await files(page)).toEqual(moved);
});

test('the Backlog goes as soon as the editor knows of a newer Report', async ({ page }) => {
  await open(page, { [REPORT]: report().replaceAll('_ days', '2 days') });
  await writeStored(page, { '2026-W52.md': report({ week: 52 }) });
  await page.keyboard.press('Control+Shift+c');
  await expect(status(page)).toHaveText(/^Copied/);
  await expect(page.locator('#bbacklog')).toBeEmpty();
});

/* ------------------------------------------------- edits by hand */

test('a rename takes along a heading written by hand since the file was read', async ({ page }) => {
  await open(page, { 'backlog.md': '## Others\n\n- Order shelves\n' });
  await writeStored(page, { 'backlog.md': plan() });
  await rename(page, 'Alpha receiver', 'Beta');
  await expect(tile(page, 'Beta')).toBeVisible();
  await expect(backlog(page)).toHaveValue(PLANNED);
});

test('a rename takes along the first entry before it is saved', async ({ page }) => {
  await open(page);
  await removeStored(page, 'backlog.md');
  await comeBack(page);
  await expect(backlog(page)).toHaveValue('- ');
  await backlog(page).fill('- First');
  await rename(page, 'Alpha receiver', 'Beta');
  await expect(tile(page, 'Beta')).toBeVisible();
  await expect(backlog(page)).toHaveValue('- First');
  expect((await files(page))[1]).toBe('## Beta\n\n- First\n');
});

test('Undo of a rename does not guess between headings written by hand', async ({ page }) => {
  await open(page);
  await rename(page, 'Alpha receiver', 'Beta');
  await expect(tile(page, 'Beta')).toBeVisible();
  const byHand = `## Beta\n- By hand\n\n${(await files(page))[1]}`;
  await writeStored(page, { 'backlog.md': byHand });
  await page.keyboard.press('Control+z');
  await expect(status(page)).toHaveText('Not undone: the headings of Beta in backlog.md have changed since');
  expect((await files(page))[1]).toBe(byHand);
});

test('Undo leaves an entry that only became a heading', async ({ page }) => {
  await open(page, { 'backlog.md': plan('- Field test:') });
  await putOff(page, 'Book the range');
  await expect(backlog(page)).toHaveValue('- Field test:\n    - Book the range');
  const [, file] = await files(page);
  await writeStored(page, { 'backlog.md': `${file}\n## Beta\n- By hand\n` });
  await page.keyboard.press('Control+z');
  await expect(upcoming(page)).toHaveValue(/Book the range/);
  expect((await files(page))[1]).toBe(`${plan('- Field test:')}\n## Beta\n- By hand\n`);
});

test('typing that was redone and then changed by hand does not hold up Undo', async ({ page }) => {
  await open(page);
  await field(page, 'status').fill('- In review');
  await backlog(page).fill('- Mine');
  await files(page);
  await page.keyboard.press('Control+z');
  await expect(backlog(page)).toHaveValue(PLANNED);
  await page.keyboard.press('Control+y');
  await expect(backlog(page)).toHaveValue('- Mine');
  await files(page);
  await writeStored(page, { 'backlog.md': plan('- By hand') });
  await page.keyboard.press('Control+z');
  await expect(status(page)).toHaveText('Not undone: the Backlog of Alpha receiver has changed since');
  await page.keyboard.press('Control+z');
  await expect(field(page, 'status')).toHaveValue('- Ongoing');
  expect((await files(page))[1]).toBe(plan('- By hand'));
});

test('typing that could not be undone yet is undone at the next try', async ({ page }) => {
  await open(page);
  await backlog(page).fill('- Mine');
  await files(page);
  await refuse(page, 'backlog.md');
  await page.keyboard.press('Control+z');
  await expect(status(page)).toHaveText('Not undone: the disk is full');
  await refuse(page, null);
  await page.keyboard.press('Control+z');
  await expect(backlog(page)).toHaveValue(PLANNED);
});

/* --------------------------------------------- what is hard to tell apart */

test('two Projects with one name: a line goes to the one it is moved in', async ({ page }) => {
  const twice = first => `${first}\n${report().replace(/^---[\s\S]*?---\n\n/, '')}`;
  await open(page, { [REPORT]: twice('---\nweek: 51\n---\n\n## Alpha receiver - 1 day\n- Loose work\n') });
  await page.locator('#bstrip .bpw').nth(1).click();
  await moveUp(page, 'Second prototype');
  await expect(upcoming(page)).toHaveValue(/Second prototype/);
  expect((await files(page)).map(text => text.includes('Second prototype'))).toEqual([true, false]);
});

test('names that differ only in case share one Backlog, and a new name leaves it to the other', async ({ page }) => {
  await open(page, { [REPORT]: `${report()}\n## alpha receiver - 1 day\n- Loose work\n` });
  await page.locator('#bstrip .bpw').nth(2).click();
  await caretAt(backlog(page), 'Second prototype');
  await page.keyboard.type(' typed here');
  expect((await files(page))[1]).toBe(plan(`${PLANNED} typed here`));
  await expect(backlog(page)).toHaveValue(`${PLANNED} typed here`);
  await rename(page, 'alpha receiver', 'Beta');
  await expect(tile(page, 'Beta')).toBeVisible();
  expect((await files(page))[1]).toBe(plan(`${PLANNED} typed here`));
});

test('a line that reads like a section label stays with its entry', async ({ page }) => {
  await open(page, { 'backlog.md': plan('- Second prototype\n  Status: waits for parts\n- Paint it\n  Upcoming: red') });
  await moveUp(page, 'Second prototype');
  await expect(upcoming(page)).toHaveValue(/- Second prototype\n {2}- Status: waits for parts$/);
  await finish(page, 'backlog', 'Paint it');
  await expect(field(page, 'this week')).toHaveValue('- Bench work\n- Paint it\n  - Upcoming: red');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(backlog(page)).toHaveValue('- Second prototype\n  Status: waits for parts\n- Paint it\n  Upcoming: red');
});

test('a finished line is kept although This week has nearly the same', async ({ page }) => {
  await open(page, { [REPORT]: report().replace('Bench work', 'Test can'), 'backlog.md': plan('- Test CAN') });
  await finish(page, 'backlog', 'Test CAN');
  await expect(field(page, 'this week')).toHaveValue('- Test can\n- Test CAN');
});
