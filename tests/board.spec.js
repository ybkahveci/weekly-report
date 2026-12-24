/*
 * board.spec: the week board shows the open Report's time as blocks.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  block, blocks, caretAfter, denseWeek, openBoardWith, openText, openWeek, openWith, readStored, reload,
  remembered, strip, summaryJson,
} from './helpers.js';

const report = (week, names) => `---\nweek: ${week}\n---\n\n${names.map(n =>
  `## ${n} - _ days\nThis week:\n- Work on ${n}\n`).join('\n')}`;
/* 2026-W51: Mon 14 Dec to Sun 20 Dec 2026 */
const FILES = {
  '2026-W50.md': report(50, ['Others', 'Beta', 'Alpha']),
  '2026-W51.md': report(51, ['Alpha', 'Beta', 'Others']),
  'capture.txt': '2026-12-15 @alpha 2h bench bring-up\n2026-12-17 1h shelf order\n',
  '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
    commits: [
      { repo: 'alpha', date: '2026-12-15', hash: 'a1a1a1a', subject: 'Bring up the ADC' },
      { repo: 'beta', date: '2026-12-15', hash: 'b1b1b1b', subject: 'Fix the parser' },
      { repo: 'alpha', date: '2026-12-16', hash: 'a2a2a2a', subject: 'Tune the AGC' },
      { repo: 'stray', date: '2026-12-16', hash: 'c1c1c1c', subject: 'Try an idea' },
      { repo: 'beta', date: '2026-12-19', hash: 'b2b2b2b', subject: 'Fix it on Saturday' },
    ],
  }),
  '.weekly-report/associations.json': remembered({ alpha: 'Alpha', beta: 'Beta' }),
};
const project = (page, name) => page.locator('#bstrip .bp', { hasText: name });

test('the board shows each day\'s time in the estimate\'s own figures', async ({ page }) => {
  await openBoardWith(page, FILES);
  await expect(page.locator('#bname')).toHaveText('Week 51');
  await expect(page.locator('#bhead')).toContainText('14 to 20 Dec 2026');
  await expect(page.locator('#bfolder')).toHaveText('granted-folder');

  /* Tue: 2h recorded, the other 6h shared by two; Wed: what has no Project takes nothing */
  expect(await page.locator('.bcol').evaluateAll(all => all.map(c => c.dataset.date))).toEqual(
    ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19']);
  expect(await blocks(page, '2026-12-14')).toEqual([]);
  expect(await blocks(page, '2026-12-15')).toEqual([['Alpha', '2h'], ['Alpha', '≈3h'], ['Beta', '≈3h']]);
  expect(await blocks(page, '2026-12-16')).toEqual([['Alpha', '≈8h']]);
  await expect(page.locator('#bline')).toContainText('1 place without a Project: not counted');
  await expect(page.locator('.bcol[data-date="2026-12-17"] .bk.raw .bkn')).toHaveText('shelf order');

  const heads = (await page.locator('#editor').inputValue()).match(/^## .*/gm);
  expect(heads).toEqual(['## Alpha - ~1.75 days', '## Beta - ~0.25 days', '## Others - ~0 days']);
  expect(await strip(page)).toEqual([['Alpha', '1.75'], ['Beta', '0.25'], ['Others', '0']]);
  await expect(page.locator('#btotal')).toHaveText('2 of 5 days');
});

test('a Project keeps its color wherever a Report lists it', async ({ page }) => {
  /* a synced folder can take its time, and the next Report opens meanwhile */
  await page.addInitScript(() => {
    const original = FileSystemFileHandle.prototype.createWritable;
    FileSystemFileHandle.prototype.createWritable = async function (...args) {
      await new Promise(ok => setTimeout(ok, 300));
      return original.apply(this, args);
    };
  });
  await openWith(page, FILES);
  const seen = {};
  for (const name of ['Alpha', 'Beta', 'Others']) {
    seen[name] = await project(page, name).evaluate(b => getComputedStyle(b).borderTopColor);
  }
  expect(new Set(Object.values(seen)).size).toBe(3);
  await openWeek(page, 50);
  for (const [name, color] of Object.entries(seen)) {
    await expect(project(page, name)).toHaveCSS('border-top-color', color);
  }
  await reload(page);
  await expect(page.locator('#board')).toBeVisible();
  for (const [name, color] of Object.entries(seen)) {
    await expect(project(page, name)).toHaveCSS('border-top-color', color);
  }
});

test('a name still being typed takes no color', async ({ page }) => {
  await openText(page, FILES);
  await caretAfter(page, '- Work on Others');
  await page.keyboard.type('\n\n\n## Gamma - 1 day');
  await expect(project(page, 'Gamma')).toBeVisible();
  await page.locator('#bname').focus();
  const colors = () => readStored(page, '.weekly-report/associations.json').then(t => Object.keys(JSON.parse(t).colors ?? {}));
  await expect.poll(colors).toEqual(['Alpha', 'Beta', 'Others', 'Gamma']);
});

const column = (page, day) => page.locator(`.bcol[data-date="2026-12-${day}"]`);

test('a day with more than fifty records stays readable', async ({ page }) => {
  await openBoardWith(page, denseWeek());
  /* only the author's own words are in sight */
  await expect(block(page, '14', 'Alpha receiver').locator('.bkl')).toHaveText(['Bench test of the receiver']);
  await expect(block(page, '15', 'Alpha receiver').locator('.bkl')).toHaveCount(0);

  /* no line is cut through and no block covers another */
  const cut = await page.locator('.bk').evaluateAll(all => all.filter(b => {
    const box = b.getBoundingClientRect();
    return [...b.querySelectorAll('.bkn, .bkl')].some(l => l.getBoundingClientRect().bottom > box.bottom + 1);
  }).map(b => b.textContent));
  expect(cut).toEqual([]);
  const overlaps = await page.locator('.bcol').evaluateAll(all => all.some(c => {
    const boxes = [...c.querySelectorAll('.bk')].map(b => b.getBoundingClientRect());
    return boxes.some((b, i) => i && b.top < boxes[i - 1].bottom);
  }));
  expect(overlaps).toBe(false);
  await expect(block(page, '15', 'Long range').locator('.bkn')).toHaveText('Long range telemetry gateway firmware');
  /* what a row is about is in its tooltip: commits by area with their count, then the rest counted */
  await expect(block(page, '14', 'Alpha receiver').last().locator('.bhit')).toHaveAttribute('title',
    /^Alpha receiver\nBench test of the receiver, lib: parser 11, and 28 more\n/);
});

test('the chosen Project\'s days are listed, and a row opens its own', async ({ page }) => {
  await openBoardWith(page, denseWeek());
  const list = page.locator('#brecords');
  await expect(page.locator('#btabs .on')).toHaveText('Records 43');
  await expect(list.locator('h3')).toHaveText([/^Mon 14 Dec\s*≈3h15m · 40 records$/, /^Tue 15 Dec\s*≈4h · 2 records$/, /^Thu 17 Dec\s*≈4h · 1 record$/]);
  await expect(list.locator('.brec')).toHaveCount(0);
  await list.locator('h3 button').first().click();
  await expect(list.locator('.bday').first().locator('.brec, .bfold:not(h3 *)')).toHaveText([
    /^Bench test of the receiver\s*1h/, /^lib: parser\s*11 commits$/, /^lib: settings\s*4 commits$/,
    /^Rework step 1/, /^Rework step 2/, /^Rework step 3/, /^Rework step 4/, /^20 more$/]);
  await list.locator('.bfold', { hasText: 'lib: parser' }).click();
  await expect(list.locator('.bin .brec')).toHaveCount(11);
  await expect(list.locator('.bin .brec').first()).toHaveText(/^lib: parser: handle case 1Put in$/);

  /* a block leads to its Project and its day */
  await block(page, '17', 'Beta tooling').click();
  await expect(page.locator('#bstrip .bp.on .bpn')).toHaveText('Beta tooling');
  await expect(list.locator('.bday.on h3')).toContainText('Thu 17 Dec');
  await expect(list.locator('.brec .brt')).toHaveText('Add a sweep command');
  await block(page, '17', 'Beta tooling').click();
  await expect(list.locator('.brec')).toHaveCount(0);
});

test('an estimate looks like one, and empty time shows', async ({ page }) => {
  await openBoardWith(page, denseWeek());
  await expect(block(page, '17', 'Beta tooling').locator('.bkt')).toHaveText('≈4h');
  await expect(block(page, '17', 'Beta tooling')).not.toHaveClass(/sure/);
  await expect(column(page, '16').locator('.bfree')).toHaveText(/^8h empty/);
  await expect(column(page, '17').locator('.bfree')).toHaveCount(0);
  await expect(page.locator('#btotal')).toHaveText(/ of 5 days$/);
});

test('recorded time is solid and exact', async ({ page }) => {
  await openBoardWith(page, { ...FILES, 'capture.txt': '2026-12-17 @beta 1h20m supplier call\n' });
  await expect(block(page, '17', 'Beta')).toHaveClass(/sure/);
  await expect(block(page, '17', 'Beta').locator('.bkt')).toHaveText('1h20m');
  await expect(column(page, '17').locator('.bfree')).toHaveText(/^6h40m empty/);
});

test('days still to come are neither empty nor due', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-17T12:00:00Z'));
  await openBoardWith(page, FILES);
  await expect(column(page, '14').locator('.bfree')).toHaveText(/^8h empty/);
  await expect(column(page, '18').locator('.bfree')).toHaveText(/^Still to come/);
  await expect(page.locator('#btotal')).toHaveText(/ of 4 days so far$/);
});
