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
  boardMenu, clipboard, leaveOut, openBoardWith, openWith, record, recordMenu, remembered, summaryJson,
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
