/*
 * agent-prompt.spec: the Agent prompt the editor offers for an open Report.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import {
  block, boardMenu, clipboard, field, leaveOut, openBacklog, openBoardWith, openDays, openWeek, openWith,
  projectMenu, readStored, record, recordMenu, remembered, renameReport, summaryJson, writeStored,
} from './helpers.js';

/* npm test stages the editor at HEAD, the release this prompt names */
const RELEASE = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const FORMAT = await readFile(new URL('../REPORT-FORMAT.md', import.meta.url), 'utf8');

const REPORT = `---
week: 51
---

## Alpha - _ days
This week:
- Bench bring-up

## Beta - _ days
This week:
-
`;
const FILES = {
  '2026-W51.md': REPORT,
  'capture.txt': '2026-12-15 @alpha 2h bench bring-up\n2026-12-16 1h shelf order\n',
  '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
    commits: [
      { repo: 'alpha', date: '2026-12-15', hash: 'a1a1a1a', subject: 'Bring up the ADC' },
      { repo: 'alpha', date: '2026-12-17', hash: 'a2a2a2a', subject: 'Tidy the notes' },
    ],
    sessions: [{ tool: 'claude', repo: 'beta', dates: ['2026-12-18'], first: 'Plan the integration' }],
  }),
  '.weekly-report.json': JSON.stringify({ labels: { upcoming: 'Next' } }),
  '.weekly-report/associations.json': remembered({ alpha: 'Alpha', beta: 'Beta' }),
};

async function prompt(page) {
  await boardMenu(page, 'Agent prompt');
  await expect(page.locator('#promptview')).toHaveClass(/open/);
  await expect(page.locator('#prompt-text')).not.toHaveValue('');
  return page.locator('#prompt-text').inputValue();
}

test('the Agent prompt carries the Report, its Evidence with the decisions, and its release\'s format', async ({ page }) => {
  await openBoardWith(page, FILES);
  await openDays(page);
  await record(page, 'bench bring-up').hover();
  await record(page, 'bench bring-up').locator('[data-put]').click();
  await recordMenu(page, 'Bring up the ADC', 'bench bring-up');
  await leaveOut(page, 'Tidy the notes');

  const text = await prompt(page);
  expect(text).toContain('- Report: 2026-W51.md');
  expect(text).toContain('- Reporting period: Mon 14 Dec 2026 to Sun 20 Dec 2026, ISO week 51 of 2026');
  expect(text).toContain('- Projects, in Report order:\n  - Alpha\n  - Beta\n');
  expect(text).toContain([
    '### Alpha',
    '- Tue 15 Dec · Capture entry: bench bring-up · 2h · same work as "Bring up the ADC" · already in the text',
    '- Tue 15 Dec · commit a1a1a1a in alpha, from pc1: Bring up the ADC · same work as "bench bring-up"',
    '',
    '### Beta',
    '- Fri 18 Dec · claude session in beta, from pc1: Plan the integration',
    '',
    '### Unassigned',
    '- Wed 16 Dec · Capture entry: shelf order · 1h · candidates: none',
  ].join('\n'));
  expect(text).not.toContain('Tidy the notes');
  expect(text).toContain('bullets under This week, Status and Next');
  expect(text).toContain(`<report-format release="${RELEASE}">\n${FORMAT}`);

  await page.click('#prompt-copy');
  await expect(page.locator('#status')).toHaveText(/^Agent prompt copied/);
  expect((await clipboard(page)).plain).toBe(text);
});

test('the prompt adds lines only, names no paths of this machine and reads no calendar, mail or chat', async ({ page }) => {
  await openWith(page, { '2026-W51.md': REPORT });
  /* where the template's lines wrap means nothing */
  const text = (await prompt(page)).replace(/\s+/g, ' ');
  expect(text).toContain('No Evidence has been read for this Report yet');
  for (const rule of [
    'Only add lines: bullets under This week, Status and Upcoming',
    'Never delete or rewrite a line',
    'Never touch the frontmatter, the Project headings',
    'Write no unassigned record into the Report, and no Days figure',
    'Re-read the Report right before writing',
    'If the Report is missing, write nothing and never create one',
    'Read only sources listed as `on`',
    'Never read calendar, mail or chat, even when you are connected to them',
  ]) expect(text).toContain(rule);
  const template = text.slice(0, text.indexOf('<report-format'));
  expect(template).not.toMatch(/\/home\/|OneDrive|~\/work|\.claude\/projects|sessions\//);
});

test('decisions made before any record was read are no Evidence', async ({ page }) => {
  await openWith(page, FILES);
  await page.locator('#bmain').click();
  await expect(page.locator('#btoast')).toContainText('Week confirmed');
  const text = await prompt(page);
  expect(text).toContain('No Evidence has been read for this Report yet');
  expect(text).not.toContain('As the author left it');
});

test('the prompt names the Backlog as the author\'s private list, without its entries', async ({ page }) => {
  await openWith(page, { ...FILES, 'backlog.md': '## Alpha\n- Secret antenna\n' });
  await openBacklog(page);
  await field(page, 'backlog').fill('- Secret antenna\n- Secret mast');
  const text = (await prompt(page)).replace(/\s+/g, ' ');
  for (const part of [
    '`backlog.md` in the Reports folder is the Backlog, the author\'s private list of work planned for later. It may be missing.',
    'Copy nothing from the Backlog into the Report, and never change that file.',
    'A line you would add under Next that the Backlog already has, in whatever words, stays out of the Report too.',
    'Backlog entries that look finished, each with the record that suggests it.',
    '6. A reminder to review the Report in the editor.',
  ]) expect(text).toContain(part);
  expect(text).not.toContain('Secret');
  /* the agent reads the file, so it holds what was typed */
  expect(await readStored(page, 'backlog.md')).toBe('## Alpha\n- Secret antenna\n- Secret mast\n');
});

test('in an older Report the prompt does not mention the Backlog', async ({ page }) => {
  await openWith(page, { ...FILES, '2026-W50.md': REPORT.replace('51', '50'), 'backlog.md': '## Alpha\n- Secret antenna\n' });
  await openWeek(page, 50);
  const text = await prompt(page);
  expect(text).toContain('- Report: 2026-W50.md');
  expect(text).not.toMatch(/backlog/i);
  expect(text).toContain('5. A reminder to review the Report in the editor.');
  /* the rest of the format is all there */
  const headings = md => md.match(/^#{2,3} .*$/gm);
  expect(headings(text.slice(text.indexOf('<report-format'))))
    .toEqual(headings(FORMAT.replace(/^## Backlog\n[\s\S]*?(?=^## Examples)/m, '')));
});

/* -------------------------------------------- what the author left out */

const SNAPSHOT = '.weekly-report/snapshots/2026-W51.json';
const evidence = text => text.slice(text.indexOf('## Evidence\n'), text.indexOf('## Report format'));
const status = page => page.locator('#status');

test('a repo never tracked is not quoted by a record of the same work', async ({ page }) => {
  await openBoardWith(page, FILES);
  await recordMenu(page, 'Bring up the ADC', 'bench bring-up');
  page.on('dialog', d => d.accept());
  await projectMenu(page, 'Alpha', 'Remove');
  await page.click('#bmain');
  await page.keyboard.press('x');
  await expect(page.locator('#btoast')).toContainText('alpha never tracked from now on');
  await page.keyboard.press('Escape');
  const text = evidence(await prompt(page));
  expect(text).toContain('Capture entry: bench bring-up');
  expect(text).not.toContain('Bring up the ADC');
});

test('without the decisions there is no prompt', async ({ page }) => {
  await openWith(page, { ...FILES, [SNAPSHOT]: '{"format":' });
  await boardMenu(page, 'Agent prompt');
  await expect(status(page)).toHaveText(/^No Agent prompt: the decisions about this Report cannot be read yet/);
  await expect(page.locator('#promptview')).toBeHidden();
});

test('an entry left out before any Refresh keeps the agent from capture.txt', async ({ page }) => {
  await openWith(page, { '2026-W51.md': REPORT });
  await page.locator('.bcol[data-date="2026-12-16"] .bfree').click();
  await page.keyboard.type('@alpha 2h quiet audit');
  await page.keyboard.press('Enter');
  await leaveOut(page, 'quiet audit');
  await boardMenu(page, 'Agent prompt');
  await expect(status(page)).toHaveText('No Agent prompt: Refresh the records first, as some are left out');
  await expect(page.locator('#promptview')).toBeHidden();
});

test('the prompt follows what a sync changed since the author looked', async ({ page }) => {
  await openBoardWith(page, FILES);
  const snapshot = JSON.parse(await readStored(page, SNAPSHOT));
  snapshot.decisions.ignore.push(snapshot.records.find(r => r.text === 'Tidy the notes').id);
  await writeStored(page, { [SNAPSHOT]: JSON.stringify(snapshot), '2026-W52.md': REPORT.replace('week: 51', 'week: 52') });
  const text = await prompt(page);
  expect(evidence(text)).not.toContain('Tidy the notes');
  expect(text).not.toContain('backlog.md');
  await page.click('#prompt-close');

  await writeStored(page, { '2026-W51.md': REPORT.replace('## Beta', '## Gamma') });
  await boardMenu(page, 'Agent prompt');
  await expect(status(page)).toHaveText('No Agent prompt: the Report was updated from disk, look at it first');
  await expect(page.locator('#promptview')).toBeHidden();
  expect(await prompt(page)).toContain('  - Gamma\n');
});

test('the prompt tells of no work outside the Reporting period', async ({ page }) => {
  await openBoardWith(page, {
    '2026-W50-51.md': REPORT.replace('week: 51', 'week: 50 & 51'),
    'capture.txt': '2026-12-09 @alpha 1h early meeting\n2026-12-16 @alpha 2h late meeting\n',
  });
  page.on('dialog', d => d.accept('2026-W51.md'));
  await renameReport(page);
  await expect(status(page)).toHaveText(/^Renamed/);
  const text = evidence(await prompt(page));
  expect(text).toContain('late meeting');
  expect(text).not.toContain('early meeting');
});
