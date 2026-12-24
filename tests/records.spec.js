/*
 * records.spec: what the board makes of the Capture file and the machine
 * summaries, and which decisions last.
 *
 * Both are written straight into the stubbed Reports folder; the helper
 * never runs here, because the summary format is the contract between the two.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  answer, block, blocks, choose, copyEmail, editor, expectOpen, leaveOut, newWeek, openBoardWith, openDays, openFile,
  openWith, place, projectMenu, readStored, record, recordMenu, refreshBoard, reload, remembered, removeStored,
  showText, strip, summaryJson, writeStored,
} from './helpers.js';

/* 2026-W51 runs from Mon 14 Dec to Sun 20 Dec 2026 */
const report = (days = '_') => `---
week: 51
---

## Alpha receiver - ${days} days
This week:
- Bench bring-up

## Alpha jammer - ${days} days
This week:
-

## Beta - ${days} days
This week:
-

## Others - ${days} days
- Meetings
`;
const W50 = report().replace('week: 51', 'week: 50');

const main = page => page.locator('#bmain');
const line = page => page.locator('#bline');
const records = page => page.locator('#brecords .brec .brt');
const sources = async page => {
  await page.click('#bread');
  return page.locator('#bmenu p');
};
/* a read can meet the snapshot mid-write */
const decisions = async page =>
  JSON.parse(await readStored(page, '.weekly-report/snapshots/2026-W51.json').catch(() => 'null'))?.decisions;

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T09:30:00Z'));
});

test('a backdated entry appears in the Report covering its date on Refresh, not on reopening', async ({ page }) => {
  await openWith(page, {
    '2026-W51.md': report(), '2026-W50.md': W50,
    'capture.txt': '2026-12-15 @beta 2h reviewed the plan\n',
  });
  await expect(page.locator('#bread')).toHaveText('Records not read yet: read them');
  await refreshBoard(page);
  await expect(block(page, '15', 'Beta')).toContainText('reviewed the plan');

  await writeStored(page, { 'capture.txt': '2026-12-15 @beta 2h reviewed the plan\n2026-12-18 @alphar 3h bench test\n' });
  await reload(page);
  await expect(block(page, '15', 'Beta')).toContainText('reviewed the plan');
  await expect(page.locator('#bweek')).not.toContainText('bench test');

  await refreshBoard(page);
  await expect(block(page, '18', 'Alpha receiver')).toContainText('bench test');
  await expect(block(page, '18', 'Alpha receiver')).toContainText('3h');

  await openFile(page, '2026-W50.md');
  await expectOpen(page, '2026-W50.md');
  await refreshBoard(page);
  await expect(page.locator('#bweek .bk')).toHaveCount(0);
});

test('a hint matching two Projects is asked about, and a missing hint is never credited', async ({ page }) => {
  await openBoardWith(page, {
    '2026-W51.md': report(),
    'capture.txt': '2026-12-16 @alpha 2h tuned the filter\n2026-12-17 2h wrote the notes\n',
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
      commits: [{ repo: 'beta-fw', date: '2026-12-17', hash: 'b1b1b1b', subject: 'Fix the parser' }],
    }),
    '.weekly-report/associations.json': remembered({ 'beta-fw': 'Beta' }),
  });
  await expect(block(page, '17', 'Beta')).toHaveCount(1);
  await expect(page.locator('#bweek .bk')).toHaveCount(3);
  await expect(main(page)).toHaveText('Place 2 things');
  await main(page).click();
  await answer(page, 'tuned the filter', 'Alpha jammer');
  await answer(page, 'wrote the notes', 'Others');
  await page.keyboard.press('Escape');
  await expect(block(page, '16', 'Alpha jammer')).toContainText('tuned the filter');
  await expect(block(page, '17', 'Others')).toContainText('wrote the notes');
  await expect(main(page)).toHaveText('Yes, that was my week');
});

test('a session is shown by its title and keeps its decisions when that changes', async ({ page }) => {
  const evidence = (...titles) => ({
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
      sessions: titles.map(title => ({ tool: 'omp', repo: 'alpha', dates: ['2026-12-18'], first: 'hi', title })),
    }),
  });
  await openBoardWith(page, {
    '2026-W51.md': report(), ...evidence('Signing keys'), '.weekly-report/associations.json': remembered({ alpha: 'Alpha receiver' }),
  });
  await recordMenu(page, 'Signing keys', 'Others');
  await expect(block(page, '18', 'Others')).toBeVisible();
  /* two that began alike on one day are one record */
  await writeStored(page, evidence('Signing keys for each repo', 'Release archives'));
  await refreshBoard(page);
  await choose(page, 'Others');
  await openDays(page);
  await expect(records(page)).toHaveText(['Signing keys for each repo; Release archives']);
  await expect(records(page)).toHaveAttribute('title', 'It began with: hi');
});

test('an entry and a session are the same work only when said so', async ({ page }) => {
  await openBoardWith(page, {
    '2026-W51.md': report(),
    'capture.txt': '2026-12-18 @alphar 3h bench test of the receiver\n',
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
      sessions: [{ tool: 'claude', repo: 'alpha', dates: ['2026-12-18'], first: 'Debug the bench test' }],
    }),
    '.weekly-report/associations.json': remembered({ alpha: 'Alpha receiver' }),
  });
  await openDays(page);
  await expect(records(page)).toHaveText(['bench test of the receiver', 'Debug the bench test']);
  await expect(page.locator('#brecords')).not.toContainText('counted once');
  /* the session is untimed, so it fills the day beside the three hours */
  await expect(block(page, '18', 'Alpha receiver').locator('.bkt')).toHaveText(['3h', '≈5h']);

  await recordMenu(page, 'Debug the bench test', 'bench test of the receiver');
  await expect(record(page, 'Debug the bench test')).toContainText('counted once');
  await expect(record(page, 'bench test of the receiver')).toContainText('counted once');
  await expect(block(page, '18', 'Alpha receiver').locator('.bkt')).toHaveText(['3h']);
  await expect.poll(async () => (await decisions(page))?.same).toHaveLength(1);
  const [captureId, sessionId] = (await decisions(page)).same[0].sort();
  expect(captureId).toMatch(/^capture:/);
  expect(sessionId).toMatch(/^session:/);

  await recordMenu(page, 'Debug the bench test', 'Count it on its own');
  await expect(block(page, '18', 'Alpha receiver').locator('.bkt')).toHaveText(['3h', '≈5h']);
});

test('one of two records of the same work can go to another Project', async ({ page }) => {
  await openBoardWith(page, {
    '2026-W51.md': report(),
    'capture.txt': '2026-12-18 @beta 3h bench test\n',
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
      commits: [{ repo: 'tools', date: '2026-12-18', hash: 'b1b1b1b', subject: 'Log the bench test' }],
    }),
    '.weekly-report/associations.json': remembered({ tools: 'Beta' }),
  });
  await choose(page, 'Beta');
  await recordMenu(page, 'Log the bench test', 'bench test');
  await expect(block(page, '18', 'Beta').locator('.bkt')).toHaveText('3h');
  await recordMenu(page, 'Log the bench test', 'Others');
  expect(await blocks(page, '2026-12-18')).toEqual([['Beta', '3h'], ['Others', '≈5h']]);
  await choose(page, 'Others');
  await openDays(page);
  await expect(record(page, 'Log the bench test')).toBeVisible();
  await expect(record(page, 'Log the bench test')).not.toContainText('counted once');
});

test('answers, text links and what was left out survive reopening and Refresh', async ({ page }) => {
  const capture = '2026-12-14 met the vendor\n2026-12-15 sorted the lab shelf\n';
  await openBoardWith(page, {
    '2026-W51.md': report(),
    'capture.txt': capture,
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
      commits: [{ repo: 'rx-fw', date: '2026-12-16', hash: 'c0ffee1', subject: 'Bring up the ADC' }],
    }),
  });
  await main(page).click();
  for (const [asked, key] of [['rx-fw', '1'], ['met the vendor', '3'], ['sorted the lab shelf', 'x']]) {
    await expect(place(page, asked)).toBeFocused();
    await page.keyboard.press(key);
  }
  await page.keyboard.press('Escape');
  await expect(main(page)).toHaveText('Yes, that was my week');
  await choose(page, 'Alpha receiver');
  await openDays(page);
  await record(page, 'Bring up the ADC').hover();
  await record(page, 'Bring up the ADC').locator('[data-put]').click();

  const check = async () => {
    await expect(block(page, '14', 'Beta')).toContainText('met the vendor');
    await choose(page, 'Alpha receiver');
    await openDays(page);
    await expect(record(page, 'Bring up the ADC')).toContainText('in the text');
    await expect(page.locator('#brecords .bfold', { hasText: 'Left out' })).toHaveText('Left out1 record');
    await expect(main(page)).toHaveText('Yes, that was my week');
  };
  await check();
  await expect.poll(async () => (await decisions(page))?.links)
    .toEqual({ 'commit:rx-fw:c0ffee1': 'Bring up the ADC' });
  await reload(page);
  await check();
  await writeStored(page, { 'capture.txt': `${capture}2026-12-17 @beta wrote the test plan\n` });
  await refreshBoard(page);
  await check();
  await expect(block(page, '17', 'Beta')).toContainText('wrote the test plan');
  expect(JSON.parse(await readStored(page, '.weekly-report/associations.json')))
    .toMatchObject({ repos: { 'rx-fw': 'Alpha receiver' }, hints: {} });
});

test('records without a Project warn but do not block the Email once Days are confirmed', async ({ page }) => {
  await openBoardWith(page, { '2026-W51.md': report('1'), 'capture.txt': '2026-12-15 sorted the lab shelf\n' });
  await copyEmail(page);
  await expect(page.locator('#status')).toHaveText(/^Copied.*· 1 record without a Project$/);
});

test('a missing source keeps its records, with when they were last read', async ({ page }) => {
  await openBoardWith(page, {
    '2026-W51.md': report(),
    'capture.txt': '2026-12-15 @beta reviewed the plan\n',
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
      commits: [{ repo: 'alpha', date: '2026-12-16', hash: 'a1a1a1a', subject: 'Tune the AGC' }],
    }),
    '.weekly-report/associations.json': remembered({ alpha: 'Alpha receiver' }),
  });
  await removeStored(page, 'capture.txt');
  await removeStored(page, '.weekly-report/evidence/pc1.json');
  await refreshBoard(page);
  await expect(block(page, '15', 'Beta')).toContainText('reviewed the plan');
  await expect(block(page, '16', 'Alpha receiver')).toHaveCount(1);
  await expect(page.locator('#bread')).toHaveText(/ · 2 notices$/);
  const from = await sources(page);
  await expect(from.filter({ hasText: 'capture.txt is missing: its entries are as of ' })).toHaveCount(1);
  await expect(from.filter({ hasText: 'pc1 has no summary: its records are as of Mon 21 Dec 09:00' })).toHaveCount(1);
});

test('New week reads the records once, when it creates the Draft', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-18T09:00:00Z'));
  await openWith(page, {
    '2026-W50.md': W50,
    'capture.txt': '2026-12-16 @beta 2h reviewed the plan\n2026-12-09 @beta last week\n',
  });
  await newWeek(page);
  await page.fill('#wk-first', '51');
  await page.click('#wk-create');
  await expectOpen(page, '2026-W51.md');
  await expect(block(page, '16', 'Beta')).toContainText('reviewed the plan');
  await expect(page.locator('#bweek .bk')).toHaveCount(1);
});

test('the sources tell when each last wrote, and which helper stands still', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T12:00:00Z'));
  await openBoardWith(page, {
    '2026-W51.md': report(),
    'capture.txt': '2026-12-15 @beta reviewed the plan\nlast tuesday fixed the rig\n',
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
      written: '2026-12-21T11:55:00+00:00',
      commits: [{ repo: 'alpha', date: '2026-12-16', hash: 'a1a1a1a', subject: 'Tune the AGC' }],
      sources: [
        { name: 'alpha', kind: 'repo', status: 'ok', records: 1 },
        { name: 'beta', kind: 'repo', status: 'ok', records: 0 },
        { name: 'claude', kind: 'sessions', status: 'unreadable', reason: 'Permission denied: /home/x/.claude/projects' },
      ],
    }),
    '.weekly-report/evidence/pc2.json': summaryJson('pc2'),
  });
  await expect(await sources(page)).toHaveText([
    /^capture\.txt · changed .* · 1 entry in this period$/,
    'pc1 · written Mon 21 Dec 11:55',
    'alpha: 1 record · beta: no records in this period · claude: could not be read (Permission denied: /home/x/.claude/projects)',
    'pc2 · written Mon 21 Dec 09:00 · apparently not running: its summary is 3 hours old',
    'claude: no records in this period',
    'capture.txt line 2 has no readable date: "last tuesday fixed the rig"; fix it in the file',
  ]);
});

test('a period starting before a summary\'s window says so for that machine', async ({ page }) => {
  const w47 = report().replace('week: 51', 'week: 47');
  await openBoardWith(page, { '2026-W47.md': w47, '.weekly-report/evidence/pc1.json': summaryJson('pc1') });
  await expect((await sources(page)).filter({
    hasText: 'pc1 covers only from Sun 22 Nov: the dates before have no helper evidence, so complete them by hand',
  })).toHaveCount(1);
});

test('two identical Capture lines are two pieces of work', async ({ page }) => {
  await openBoardWith(page, {
    '2026-W51.md': report(),
    'capture.txt': '2026-12-15 @beta 1h supplier call\n2026-12-15 @beta 1h supplier call\n',
  });
  await choose(page, 'Beta');
  await openDays(page);
  await expect(record(page, 'supplier call')).toHaveCount(2);
  await expect(block(page, '15', 'Beta').locator('.bkt')).toHaveText(['1h', '1h']);
  await record(page, 'supplier call').first().hover();
  await record(page, 'supplier call').first().locator('[data-more]').click();
  await page.locator('#bmenu button', { hasText: 'Leave it out' }).click();
  await expect(block(page, '15', 'Beta').locator('.bkt')).toHaveText(['1h']);
  await refreshBoard(page);
  await expect(block(page, '15', 'Beta').locator('.bkt')).toHaveText(['1h']);
});

test('a session keeps its Project when its first day leaves the helper\'s window', async ({ page }) => {
  const session = dates => [{ tool: 'claude', repo: 'rx-fw', dates, first: 'Plan the bench test' }];
  await openBoardWith(page, {
    '2026-W51.md': report(),
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', { sessions: session(['2026-12-15', '2026-12-16']) }),
    '.weekly-report/associations.json': remembered({ 'rx-fw': 'Alpha receiver' }),
  });
  await block(page, '16', 'Alpha receiver').click();
  await line(page).locator('select').selectOption('Beta');
  await expect(block(page, '16', 'Beta')).toHaveCount(1);
  const later = JSON.parse(summaryJson('pc1', { sessions: session(['2026-12-16']) }));
  later.window = { first: '2026-12-16', last: '2027-01-14' };
  await writeStored(page, { '.weekly-report/evidence/pc1.json': JSON.stringify(later) });
  await refreshBoard(page);
  await expect(block(page, '16', 'Beta')).toHaveCount(1);
  await expect(block(page, '15', 'Alpha receiver')).toHaveCount(1);
});

test('a source read only in part shows what it gave and what it could not read', async ({ page }) => {
  await openBoardWith(page, {
    '2026-W51.md': report(),
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
      commits: [{ repo: 'gps', date: '2026-12-16', hash: 'c0ffee1', subject: 'Bring up the ADC' }],
      sources: [{ name: 'gps', kind: 'repo', status: 'unreadable', reason: 'broken: not a git repository' }],
    }),
    '.weekly-report/associations.json': remembered({ gps: 'Beta' }),
  });
  await expect(block(page, '16', 'Beta')).toHaveCount(1);
  await expect((await sources(page)).filter({
    hasText: 'gps: 1 record, but part could not be read (broken: not a git repository)',
  })).toHaveCount(1);
});

test('what was left out can count again', async ({ page }) => {
  await openBoardWith(page, { '2026-W51.md': report(), 'capture.txt': '2026-12-15 @beta 2h reviewed the plan\n' });
  await choose(page, 'Beta');
  await leaveOut(page, 'reviewed the plan');
  await expect(block(page, '15', 'Beta')).toHaveCount(0);
  await page.locator('#brecords .bfold', { hasText: 'Left out' }).click();
  await page.locator('#brecords button', { hasText: 'Count it again' }).click();
  await expect(block(page, '15', 'Beta').locator('.bkt')).toHaveText('2h');
});

/* the helper adds what was done since to its summary every hour */
const notes = (...commits) => ({
  '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
    commits: commits.map(([date, hash, subject, repo = 'notes']) => ({ repo, date, hash, subject })),
  }),
});
const MONDAY = ['2026-12-14', 'a1a1a1a', 'Sort the notes'];
const TUESDAY = ['2026-12-15', 'a2a2a2a', 'Rename the notes'];
const LATER = ['2026-12-16', 'a3a3a3a', 'Print the notes'];
const leftOut = page => page.locator('#brecords .bfold', { hasText: 'Left out' });
const newer = page => page.locator('#evnew');
const comeBack = page => page.evaluate(() => window.dispatchEvent(new Event('focus')));
const neverTrack = async (page, repo) => {
  await main(page).click();
  await answer(page, repo, 'Never track');
  await page.keyboard.press('Escape');
};
const repos = page => readStored(page, '.weekly-report/associations.json').then(t => JSON.parse(t).repos).catch(() => null);
const DONE = 'Yes, that was my week';

test('a place never tracked stays out with what is recorded there later', async ({ page }) => {
  await openBoardWith(page, { '2026-W51.md': report(), ...notes(MONDAY, TUESDAY) });
  await neverTrack(page, 'notes');
  await expect(leftOut(page)).toHaveText('Left out2 records');
  await expect.poll(() => repos(page)).toEqual({ notes: null });

  await writeStored(page, notes(MONDAY, TUESDAY, LATER));
  await reload(page);
  for (let i = 0; i < 2; i++) {
    await refreshBoard(page);
    await expect(leftOut(page)).toHaveText('Left out3 records');
    expect(await blocks(page, '2026-12-16')).toEqual([]);
    await expect(main(page)).toHaveText(DONE);
  }
});

test('new records are announced only when their place is tracked', async ({ page }) => {
  await openBoardWith(page, { '2026-W51.md': report(), ...notes(MONDAY) });
  await neverTrack(page, 'notes');
  await expect(main(page)).toHaveText(DONE);
  await writeStored(page, notes(MONDAY, LATER));
  await comeBack(page);
  /* long enough for the check to have answered */
  await page.waitForTimeout(400);
  await expect(newer(page)).toBeHidden();
  await writeStored(page, notes(MONDAY, LATER, ['2026-12-17', 'b1b1b1b', 'Bring up the ADC', 'rx-fw']));
  await comeBack(page);
  await expect(newer(page)).toBeVisible();
});

test('a place never tracked can be tracked again', async ({ page }) => {
  await openBoardWith(page, { '2026-W51.md': report(), ...notes(MONDAY, TUESDAY) });
  await neverTrack(page, 'notes');
  await leftOut(page).click();
  const row = page.locator('#brecords .brec', { hasText: 'never tracked · 2 records' });
  await expect(row.locator('.brt')).toHaveText('notes');
  await row.locator('button', { hasText: 'Track it again' }).click();
  await expect(leftOut(page)).toHaveCount(0);
  await expect.poll(() => repos(page)).toEqual({});
  await main(page).click();
  await expect(place(page, 'notes')).toContainText('2 commits');
  await page.keyboard.press('x');
  await page.keyboard.press('Escape');
  await expect(leftOut(page)).toHaveText('Left out2 records');
  await page.keyboard.press('Control+z');
  await expect(leftOut(page)).toHaveCount(0);
});

test('a place that has its Project can stop being tracked from one of its records', async ({ page }) => {
  await openBoardWith(page, {
    '2026-W51.md': report(), ...notes(MONDAY, TUESDAY), '.weekly-report/associations.json': remembered({ notes: 'Beta' }),
  });
  await choose(page, 'Beta');
  await recordMenu(page, 'Sort the notes', 'Never track notes');
  await expect(page.locator('#bweek .bk')).toHaveCount(0);
  expect((await strip(page))[2]).toEqual(['Beta', '0']);
  await expect.poll(() => repos(page)).toEqual({ notes: null });
});

test('a place never tracked is not asked about in another Report', async ({ page }) => {
  await openBoardWith(page, { '2026-W51.md': report(), '2026-W50.md': W50, ...notes(MONDAY, ['2026-12-08', 'c1c1c1c', 'File the notes']) });
  await neverTrack(page, 'notes');
  await expect(main(page)).toHaveText(DONE);
  await openFile(page, '2026-W50.md');
  await expectOpen(page, '2026-W50.md');
  await refreshBoard(page);
  await expect(leftOut(page)).toHaveText('Left out1 record');
  await expect(main(page)).toHaveText(DONE);
});

/* notes belongs to Alpha jammer, but one of its records was given to Beta */
async function withAnException(page) {
  page.on('dialog', d => d.accept());
  await openBoardWith(page, {
    '2026-W51.md': report(), ...notes(MONDAY, TUESDAY),
    '.weekly-report/associations.json': remembered({ notes: 'Alpha jammer' }),
  });
  await choose(page, 'Alpha jammer');
  await recordMenu(page, 'Sort the notes', 'Beta');
  await expect(block(page, '14', 'Beta')).toHaveCount(1);
}

/* removing a Project on the board would give its records back */
async function dropByHand(page, sections) {
  await showText(page);
  await editor(page).fill((await editor(page).inputValue()).replace(sections, ''));
}

test('a record given to a Project stays there when its place is never tracked', async ({ page }) => {
  await withAnException(page);
  await projectMenu(page, 'Alpha jammer', 'Remove');
  await neverTrack(page, 'notes');
  await expect(leftOut(page)).toHaveText('Left out1 record');
  await expect(block(page, '14', 'Beta')).toHaveCount(1);
});

test('one record without a Project is left out without the others of its place', async ({ page }) => {
  await withAnException(page);
  await dropByHand(page, /## Beta[\s\S]*?(?=## Others)/);
  /* the rest of it is at home in a Project, so this is about the one alone */
  await main(page).click();
  await answer(page, 'notes', 'Leave it out');
  await page.keyboard.press('Escape');
  await expect(leftOut(page)).toHaveText('Left out1 record');
  await expect(block(page, '15', 'Alpha jammer')).toHaveCount(1);
  await writeStored(page, notes(MONDAY, TUESDAY, LATER));
  await refreshBoard(page);
  await expect(block(page, '16', 'Alpha jammer')).toHaveCount(1);
});

test('one record without a Project is placed without the others of its place', async ({ page }) => {
  await withAnException(page);
  await dropByHand(page, /## Beta[\s\S]*?(?=## Others)/);
  await main(page).click();
  await answer(page, 'notes', 'Others');
  await page.keyboard.press('Escape');
  await expect(block(page, '14', 'Others')).toHaveCount(1);
  await expect(block(page, '15', 'Alpha jammer')).toHaveCount(1);
  await expect.poll(() => repos(page)).toEqual({ notes: 'Alpha jammer' });
});

test('a place never tracked is left out whole, also a record given to a Project that is gone', async ({ page }) => {
  await withAnException(page);
  await dropByHand(page, /## Alpha jammer[\s\S]*?(?=## Others)/);
  await neverTrack(page, 'notes');
  await expect(leftOut(page)).toHaveText('Left out2 records');
  await expect(main(page)).toHaveText(DONE);
});

const PC1 = '.weekly-report/evidence/pc1.json';
const ADC = { repo: 'gps', date: '2026-12-16', hash: 'c0ffee1', subject: 'Bring up the ADC' };

test('what was decided about a record holds once a source tells of it again', async ({ page }) => {
  const lines = '2026-12-15 @beta 2h bench test\n2026-12-15 @beta 1h field trial\n';
  const summary = summaryJson('pc1', { commits: [ADC] });
  await openBoardWith(page, {
    '2026-W51.md': report(), 'capture.txt': lines, [PC1]: summary,
    '.weekly-report/associations.json': remembered({ gps: 'Beta' }),
  });
  await choose(page, 'Beta');
  await leaveOut(page, 'field trial');
  await leaveOut(page, 'Bring up the ADC');
  await expect(leftOut(page)).toHaveText('Left out2 records');

  /* a file half synced, one without the repo, and one that says nothing */
  for (const files of [
    { 'capture.txt': lines.slice(0, -8) }, { 'capture.txt': '' },
    { [PC1]: summaryJson('pc1') }, { [PC1]: '{"format":1}' },
  ]) {
    await writeStored(page, files);
    await refreshBoard(page);
    await writeStored(page, { 'capture.txt': lines, [PC1]: summary });
    await refreshBoard(page);
    await expect(leftOut(page)).toHaveText('Left out2 records');
    expect(await blocks(page, '2026-12-15')).toEqual([['Beta', '2h']]);
    expect(await blocks(page, '2026-12-16')).toEqual([]);
  }
});

test('a summary says nothing about the days after its window', async ({ page }) => {
  await openBoardWith(page, {
    '2026-W51.md': report(), [PC1]: summaryJson('pc1', { commits: [ADC] }),
    '.weekly-report/associations.json': remembered({ gps: 'Beta' }),
  });
  /* an earlier version of the file that sync brings back */
  const old = JSON.parse(summaryJson('pc1', { commits: [{ ...ADC, date: '2026-12-14', hash: 'c0ffee0', subject: 'Order parts' }] }));
  old.window = { first: '2026-11-15', last: '2026-12-14' };
  await writeStored(page, { [PC1]: JSON.stringify(old) });
  await refreshBoard(page);
  await expect(block(page, '14', 'Beta')).toHaveCount(1);
  await expect(block(page, '16', 'Beta')).toHaveCount(1);
});

test('a commit is the same one when git writes its hash longer', async ({ page }) => {
  const files = hash => ({ [PC1]: summaryJson('pc1', { commits: [{ ...ADC, hash }] }) });
  await openBoardWith(page, {
    '2026-W51.md': report(), ...files('c0ffee1'), '.weekly-report/associations.json': remembered({ gps: 'Beta' }),
  });
  await choose(page, 'Beta');
  await leaveOut(page, 'Bring up the ADC');
  await writeStored(page, files('c0ffee1d00d'));
  await refreshBoard(page);
  await expect(leftOut(page)).toHaveText('Left out1 record');

  /* decided by a release that took the hash as it was */
  const path = '.weekly-report/snapshots/2026-W51.json';
  const whole = await readStored(page, path);
  await writeStored(page, { [path]: whole.replaceAll('commit:gps:c0ffee1', 'commit:gps:c0ffee1d00d') });
  await reload(page);
  await refreshBoard(page);
  await expect(leftOut(page)).toHaveText('Left out1 record');
});

test('records of the same work stay that while the one between them is away', async ({ page }) => {
  const lines = ['one', 'two', 'three'].map(w => `2026-12-15 @beta 2h ${w}\n`);
  await openBoardWith(page, { '2026-W51.md': report(), 'capture.txt': lines.join('') });
  await choose(page, 'Beta');
  await recordMenu(page, 'two', 'one');
  await recordMenu(page, 'three', 'one');
  await expect.poll(async () => (await strip(page))[2]).toEqual(['Beta', '0.25']);
  await writeStored(page, { 'capture.txt': lines.slice(1).join('') });
  await refreshBoard(page);
  expect((await strip(page))[2]).toEqual(['Beta', '0.25']);
});
