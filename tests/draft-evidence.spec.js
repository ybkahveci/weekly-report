/*
 * draft-evidence.spec: Evidence grouped under the Draft's Projects.
 *
 * The Capture file, machine summaries and remembered associations are
 * written straight into the stubbed Reports folder; the helper never runs
 * here, because the summary format is the contract between the two.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  openEvidence, openWith, readStored, refreshEvidence, remembered as remember, removeStored,
  summaryJson as summary, writeStored,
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


const pane = page => page.locator('#evpane');
const project = (page, name) => page.locator(`.evproj[data-project="${name}"]`);
const unassigned = page => page.locator('#ev-unassigned');
/* by the record's own words: another row's choices can name it too */
const record = (page, text) => pane(page).locator('.evrec')
  .filter({ has: page.locator('.evtext', { hasText: text }) });

const snapshot = async page => JSON.parse(await readStored(page, '.weekly-report/snapshots/2026-W51.json'));
/* a read can meet the snapshot mid-write */
const settled = page => snapshot(page).catch(() => null);

test('a backdated entry appears in the Report covering its date on Refresh, not on reopening', async ({ page }) => {
  await openWith(page, {
    '2026-W51.md': report(), '2026-W50.md': W50,
    'capture.txt': '2026-12-15 @beta 1h reviewed the plan\n',
  });
  await openEvidence(page);
  await expect(pane(page)).toContainText('No Evidence read for this Report yet');
  await refreshEvidence(page);
  await expect(project(page, 'Beta')).toContainText('Tue 15 Dec');
  await expect(project(page, 'Beta').locator('.evrec')).toHaveText([/reviewed the plan · 1h · hint @beta/]);

  await writeStored(page, { 'capture.txt': '2026-12-15 @beta 1h reviewed the plan\n2026-12-18 @alphar 3h bench test\n' });
  await page.reload();
  await expect(pane(page)).toBeVisible();
  await expect(project(page, 'Beta')).toContainText('reviewed the plan');
  await expect(pane(page)).not.toContainText('bench test');

  await refreshEvidence(page);
  const friday = project(page, 'Alpha receiver').locator('.evdate', { hasText: 'Fri 18 Dec' });
  await expect(friday.locator('.evrec')).toHaveText([/bench test · 3h · hint @alphar/]);
  await expect(record(page, 'bench test')).toHaveClass(/new/);
  await expect(record(page, 'reviewed the plan')).not.toHaveClass(/new/);

  await page.selectOption('#file', '2026-W50.md');
  await refreshEvidence(page);
  await expect(pane(page)).not.toContainText('bench test');
  await expect(pane(page)).not.toContainText('reviewed the plan');
});

test('a hint matching two Projects is not guessed and a missing hint is never credited', async ({ page }) => {
  await openWith(page, {
    '2026-W51.md': report(),
    'capture.txt': '2026-12-16 @alpha 2h tuned the filter\n2026-12-17 1h wrote the notes\n',
    '.weekly-report/evidence/pc1.json': summary('pc1', {
      commits: [{ repo: 'beta-fw', date: '2026-12-17', hash: 'b1b1b1b', subject: 'Fix the parser' }],
    }),
    '.weekly-report/associations.json': remember({ 'beta-fw': 'Beta' }),
  });
  await openEvidence(page);
  await refreshEvidence(page);

  await expect(project(page, 'Beta')).toContainText('Fix the parser');
  await expect(project(page, 'Beta')).not.toContainText('wrote the notes');
  await expect(project(page, 'Others')).not.toContainText('wrote the notes');
  await expect(unassigned(page).locator('.evrec')).toHaveText([
    /Wed 16 Dec · tuned the filter · 2h · hint @alpha · candidates: Alpha receiver, Alpha jammer/,
    /Thu 17 Dec · wrote the notes · 1h/,
  ]);

  await record(page, 'tuned the filter').locator('select.ev-assign').selectOption('Alpha jammer');
  await expect(project(page, 'Alpha jammer').locator('.evrec')).toHaveText([/tuned the filter · 2h · your assignment/]);
  await expect(unassigned(page).locator('.evrec')).toHaveCount(1);
});

test('an outcome also in a session shows with its Capture entry and is the same work only when said so', async ({ page }) => {
  await openWith(page, {
    '2026-W51.md': report(),
    'capture.txt': '2026-12-18 @alphar 3h bench test of the receiver\n',
    '.weekly-report/evidence/pc1.json': summary('pc1', {
      sessions: [{ tool: 'claude', repo: 'alpha', dates: ['2026-12-18'], first: 'Debug the bench test' }],
    }),
    '.weekly-report/associations.json': remember({ alpha: 'Alpha receiver' }),
  });
  await openEvidence(page);
  await refreshEvidence(page);
  const friday = project(page, 'Alpha receiver').locator('.evdate', { hasText: 'Fri 18 Dec' });
  await expect(friday.locator('.evrec')).toHaveText([
    /bench test of the receiver · 3h · hint @alphar/,
    /claude session in alpha: Debug the bench test · remembered for repo alpha/,
  ]);
  await expect(pane(page)).not.toContainText('same work');

  const session = record(page, 'session in alpha: Debug the bench test');
  const capture = record(page, 'bench test of the receiver · 3h');
  await session.locator('select.ev-same').selectOption({ label: 'bench test of the receiver' });
  await expect(session).toContainText('same work as "bench test of the receiver": counted once');
  await expect(capture).toContainText('same work as "Debug the bench test": counted once');
  await expect.poll(async () => (await settled(page))?.decisions.same).toHaveLength(1);
  const [captureId, sessionId] = (await snapshot(page)).decisions.same[0].sort();
  expect(captureId).toMatch(/^capture:/);
  expect(sessionId).toMatch(/^session:/);
});

test('assignments, links and ignored records survive reopening and Refresh', async ({ page }) => {
  const capture = '2026-12-14 met the vendor\n2026-12-15 sorted the lab shelf\n';
  await openWith(page, {
    '2026-W51.md': report(),
    'capture.txt': capture,
    '.weekly-report/evidence/pc1.json': summary('pc1', {
      commits: [{ repo: 'rx-fw', date: '2026-12-16', hash: 'c0ffee1', subject: 'Bring up the ADC' }],
    }),
  });
  await openEvidence(page);
  await refreshEvidence(page);
  await record(page, 'met the vendor').locator('select.ev-assign').selectOption('Beta');
  await record(page, 'sorted the lab shelf').locator('button.ev-ignore').click();
  await record(page, 'Bring up the ADC').locator('select.ev-assign').selectOption('Alpha receiver');
  await record(page, 'Bring up the ADC').locator('button.ev-remember').click();
  await expect(record(page, 'Bring up the ADC').locator('button.ev-remember')).toBeHidden();
  await record(page, 'Bring up the ADC').locator('select.ev-link').selectOption('Bench bring-up');

  const check = async () => {
    await expect(project(page, 'Beta')).toContainText('met the vendor · your assignment');
    await expect(project(page, 'Alpha receiver')).toContainText('Bring up the ADC');
    await expect(record(page, 'Bring up the ADC')).toContainText('supports "Bench bring-up"');
    await expect(page.locator('#ev-ignored summary')).toHaveText('Ignored (1)');
    await expect(page.locator('#ev-ignored')).not.toHaveAttribute('open');
    await expect(unassigned(page).locator('.evrec')).toHaveCount(0);
  };
  await check();
  await expect.poll(async () => (await settled(page))?.decisions.links)
    .toEqual({ 'commit:rx-fw:c0ffee1': 'Bench bring-up' });
  await page.reload();
  await check();

  await writeStored(page, { 'capture.txt': `${capture}2026-12-17 @beta wrote the test plan\n` });
  await refreshEvidence(page);
  await check();
  await expect(record(page, 'wrote the test plan')).toHaveClass(/new/);
  await expect(pane(page).locator('.evrec.new')).toHaveCount(1);
  expect(JSON.parse(await readStored(page, '.weekly-report/associations.json')))
    .toEqual({ repos: { 'rx-fw': 'Alpha receiver' }, hints: {} });
});

test('unassigned Evidence warns but does not block export once Days are confirmed', async ({ page }) => {
  await openWith(page, { '2026-W51.md': report('1'), 'capture.txt': '2026-12-15 sorted the lab shelf\n' });
  await openEvidence(page);
  await refreshEvidence(page);
  await expect(page.locator('#ev-count')).toHaveText('1 record unassigned');
  await page.click('#copy');
  await expect(page.locator('#status')).toHaveText(/^Copied.*· 1 Evidence record unassigned$/);
});

test('a missing source keeps its records, with when they were last available', async ({ page }) => {
  await openWith(page, {
    '2026-W51.md': report(),
    'capture.txt': '2026-12-15 @beta reviewed the plan\n',
    '.weekly-report/evidence/pc1.json': summary('pc1', {
      commits: [{ repo: 'alpha', date: '2026-12-16', hash: 'a1a1a1a', subject: 'Tune the AGC' }],
    }),
    '.weekly-report/associations.json': remember({ alpha: 'Alpha receiver' }),
  });
  await openEvidence(page);
  await refreshEvidence(page);
  await removeStored(page, 'capture.txt');
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await (await (await root.getDirectoryHandle('granted-folder'))
      .getDirectoryHandle('.weekly-report')).getDirectoryHandle('evidence');
    await dir.removeEntry('pc1.json');
  });
  await refreshEvidence(page);

  await expect(project(page, 'Beta')).toContainText('reviewed the plan');
  await expect(project(page, 'Alpha receiver')).toContainText('Tune the AGC');
  await expect(page.locator('#ev-stale')).toContainText('capture.txt is missing: its entries are as of ');
  await expect(page.locator('#ev-stale')).toContainText('pc1 has no summary: its records are as of Mon 21 Dec 09:00');
  await expect(record(page, 'Tune the AGC')).toHaveClass(/stale/);
});

test('New week reads the Evidence once, when it creates the Draft', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-18T09:00:00Z'));
  await openWith(page, {
    '2026-W50.md': W50,
    'capture.txt': '2026-12-16 @beta 2h reviewed the plan\n2026-12-09 @beta last week\n',
  });
  await openEvidence(page);
  await page.click('#new');
  await page.fill('#wk-first', '51');
  await page.click('#wk-create');
  await expect(page.locator('#file')).toHaveValue('2026-W51.md');
  await expect(project(page, 'Beta').locator('.evrec')).toHaveText([/reviewed the plan · 2h · hint @beta/]);
  await expect.poll(async () => (await settled(page))?.records.map(r => r.text))
    .toEqual(['reviewed the plan']);
});

const fresh = page => page.locator('#ev-fresh');
const written = (json, at) => JSON.stringify({ ...JSON.parse(json), written: at });

test('Refresh tells when each machine and source last wrote, and flags a stalled helper', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T12:00:00Z'));
  await openWith(page, {
    '2026-W51.md': report(),
    'capture.txt': '2026-12-15 @beta reviewed the plan\nlast tuesday fixed the rig\n',
    '.weekly-report/evidence/pc1.json': written(summary('pc1', {
      commits: [{ repo: 'alpha', date: '2026-12-16', hash: 'a1a1a1a', subject: 'Tune the AGC' }],
      sources: [
        { name: 'alpha', kind: 'repo', status: 'ok', records: 1 },
        { name: 'beta', kind: 'repo', status: 'ok', records: 0 },
        { name: 'claude', kind: 'sessions', status: 'unreadable', reason: 'Permission denied: /home/x/.claude/projects' },
      ],
    }), '2026-12-21T11:55:00+00:00'),
    '.weekly-report/evidence/pc2.json': summary('pc2'),
  });
  await openEvidence(page);
  await refreshEvidence(page);
  await expect(fresh(page).locator('div')).toHaveText([
    /^capture\.txt · changed .* · 1 entry in this period$/,
    'pc1 · written Mon 21 Dec 11:55',
    'alpha: 1 record · beta: no records in this period · claude: could not be read (Permission denied: /home/x/.claude/projects)',
    'pc2 · written Mon 21 Dec 09:00 · apparently not running: its summary is 3 hours old',
    'claude: no records in this period',
  ]);
  await expect(page.locator('#ev-bad')).toHaveText(
    'capture.txt line 2 has no readable date: "last tuesday fixed the rig"; fix it in the file');
});

test('a period starting before a summary\'s window says so for that machine', async ({ page }) => {
  const w47 = report().replace('week: 51', 'week: 47');
  await openWith(page, { '2026-W47.md': w47, '.weekly-report/evidence/pc1.json': summary('pc1') });
  await openEvidence(page);
  await refreshEvidence(page);
  await expect(fresh(page)).toContainText(
    'pc1 covers only from Sun 22 Nov: the dates before have no helper evidence, so complete them by hand');
});

test('without any summary the Draft says so and still exports', async ({ page }) => {
  await openWith(page, { '2026-W51.md': report('1') });
  await openEvidence(page);
  await refreshEvidence(page);
  await expect(fresh(page)).toContainText(
    'No helper evidence: no machine has written a summary into this folder, so commits and sessions are completed by hand');
  await expect(fresh(page)).toContainText('capture.txt · not found');
  await page.click('#copy');
  await expect(page.locator('#status')).toHaveText(/^Copied/);
});

test('two identical Capture lines are two pieces of work', async ({ page }) => {
  await openWith(page, {
    '2026-W51.md': report(),
    'capture.txt': '2026-12-15 @beta 1h supplier call\n2026-12-15 @beta 1h supplier call\n',
  });
  await openEvidence(page);
  await refreshEvidence(page);
  await expect(record(page, 'supplier call')).toHaveCount(2);
  await record(page, 'supplier call').first().locator('button.ev-ignore').click();
  await expect(project(page, 'Beta').locator('.evrec')).toHaveCount(1);
  await refreshEvidence(page);
  await expect(project(page, 'Beta').locator('.evrec')).toHaveCount(1);
});

test('a session keeps its assignment when its first day leaves the helper\'s window', async ({ page }) => {
  const session = dates => [{ tool: 'claude', repo: 'rx-fw', dates, first: 'Plan the bench test' }];
  await openWith(page, {
    '2026-W51.md': report(),
    '.weekly-report/evidence/pc1.json': summary('pc1', { sessions: session(['2026-12-15', '2026-12-16']) }),
  });
  await openEvidence(page);
  await refreshEvidence(page);
  await record(page, 'Wed 16 Dec').locator('select.ev-assign').selectOption('Beta');
  await expect(project(page, 'Beta')).toContainText('your assignment');
  const later = JSON.parse(summary('pc1', { sessions: session(['2026-12-16']) }));
  later.window = { first: '2026-12-16', last: '2027-01-14' };
  await writeStored(page, { '.weekly-report/evidence/pc1.json': JSON.stringify(later) });
  await refreshEvidence(page);
  await expect(project(page, 'Beta')).toContainText('your assignment');
  await expect(unassigned(page).locator('.evrec')).toHaveCount(1);
});

test('a source read only in part shows what it gave and what it could not read', async ({ page }) => {
  await openWith(page, {
    '2026-W51.md': report(),
    '.weekly-report/evidence/pc1.json': summary('pc1', {
      commits: [{ repo: 'gps', date: '2026-12-16', hash: 'c0ffee1', subject: 'Bring up the ADC' }],
      sources: [{ name: 'gps', kind: 'repo', status: 'unreadable', reason: 'broken: not a git repository' }],
    }),
    '.weekly-report/associations.json': remember({ gps: 'Beta' }),
  });
  await openEvidence(page);
  await refreshEvidence(page);
  await expect(project(page, 'Beta')).toContainText('commit c0ffee1 in gps: Bring up the ADC');
  await expect(page.locator('#ev-fresh'))
    .toContainText('gps: 1 record, but part could not be read (broken: not a git repository)');
  await expect(page.locator('#olist')).toContainText('stale: pc1 could not read all of gps');
});
