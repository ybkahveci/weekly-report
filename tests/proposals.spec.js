/*
 * proposals.spec: Proposed Days from the Draft's Evidence, and Accept
 * unflagged proposals.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  caretAfter, editor, openEvidence, openWith, refreshEvidence, remembered, removeStored, summaryJson,
} from './helpers.js';

/* 2026-W51: Mon 14 Dec to Sun 20 Dec 2026 */
const report = heads => `---\nweek: 51\n---\n\n${heads.map(h => `## ${h}\nThis week:\n- \n`).join('\n')}`;
const commit = (repo, date, hash) => ({ repo, date, hash, subject: `Work in ${repo}` });

const heads = async page => (await editor(page).inputValue())
  .split('\n').filter(l => l.startsWith('## ')).map(l => l.slice(3));
const accept = page => page.locator('#opending button', { hasText: 'Accept unflagged' });

async function propose(page, files) {
  await openWith(page, files);
  await openEvidence(page);
  await refreshEvidence(page);
}

test('two hours on one Project and untimed work on another propose a quarter and three', async ({ page }) => {
  await propose(page, {
    '2026-W51.md': report(['Alpha - _ days', 'Beta - _ days']),
    'capture.txt': '2026-12-15 @alpha 2h bench session\n',
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', { commits: [commit('beta', '2026-12-15', 'b1')] }),
    '.weekly-report/associations.json': remembered({ beta: 'Beta' }),
  });
  expect(await heads(page)).toEqual(['Alpha - ~0.25 days', 'Beta - ~0.75 days']);
});

test('a lone timed session counts its duration only; ten hours stay 1.25 days, flagged', async ({ page }) => {
  await propose(page, {
    '2026-W51.md': report(['Alpha - _ days', 'Beta - _ days']),
    'capture.txt': '2026-12-14 @alpha 2h bench session\n2026-12-16 @beta 10h integration test\n',
  });
  expect(await heads(page)).toEqual(['Alpha - ~0.25 days', 'Beta - ~1.25 days']);
  await expect(page.locator('#olist .oreason')).toHaveText([
    'Proposed Days need review: no warnings',
    'Proposed Days need review: Wed 16 Dec has 10h recorded, more than a working day',
  ]);
});

test('three equal shares of one day propose 0.5, 0.25 and 0.25', async ({ page }) => {
  await propose(page, {
    '2026-W51.md': report(['Alpha - _ days', 'Beta - _ days', 'Gamma - _ days']),
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
      commits: [commit('alpha', '2026-12-15', 'a1'), commit('beta', '2026-12-15', 'b1'),
        commit('gamma', '2026-12-15', 'c1')],
    }),
    '.weekly-report/associations.json': remembered({ alpha: 'Alpha', beta: 'Beta', gamma: 'Gamma' }),
  });
  expect(await heads(page)).toEqual(['Alpha - ~0.5 days', 'Beta - ~0.25 days', 'Gamma - ~0.25 days']);
});

test('a lone weekday commit supports a provisional day, flagged as thin', async ({ page }) => {
  await propose(page, {
    '2026-W51.md': report(['Alpha - _ days']),
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', { commits: [commit('alpha', '2026-12-17', 'a1')] }),
    '.weekly-report/associations.json': remembered({ alpha: 'Alpha' }),
  });
  expect(await heads(page)).toEqual(['Alpha - ~1 day']);
  await expect(page.locator('#olist .oreason'))
    .toHaveText('Proposed Days need review: thin evidence: a lone commit on Thu 17 Dec');
});

test('Confirmed Days are left out of rounding and never shared out', async ({ page }) => {
  await propose(page, {
    '2026-W51.md': report(['Alpha - 1 days', 'Beta - _ days', 'Gamma - _ days']),
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
      commits: [commit('alpha', '2026-12-15', 'a1'), commit('beta', '2026-12-15', 'b1'),
        commit('gamma', '2026-12-15', 'c1')],
    }),
    '.weekly-report/associations.json': remembered({ alpha: 'Alpha', beta: 'Beta', gamma: 'Gamma' }),
  });
  expect(await heads(page)).toEqual(['Alpha - 1 days', 'Beta - ~0.5 days', 'Gamma - ~0.25 days']);
});

/* the Accept criterion's Report: three inactive Projects, an unflagged 1.5,
   a partial subtotal, real work rounded to zero, unknown and unfilled */
const MIXED = {
  '2026-W51.md': report(['Idle one - _ days', 'Idle two - _ days', 'Idle three - _ days',
    'Delta - _ days', 'Echo - _ days', 'Fox - _ days', 'Golf - _ days', 'Hotel - _ days']),
  'capture.txt': ['2026-12-15 @delta 6h', '2026-12-16 @delta 6h', '2026-12-14 @echo 6h',
    '2026-12-17 @fox 45m'].map(l => `${l} lab work\n`).join(''),
  '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
    sessions: [{ tool: 'claude', repo: 'echo', dates: ['2026-12-19'], first: 'Weekend debugging' },
      { tool: 'claude', repo: 'golf', dates: ['2026-12-20'], first: 'Sunday reading' }],
  }),
  '.weekly-report/associations.json': remembered({ echo: 'Echo', golf: 'Golf' }),
};

test('Accept unflagged proposals takes only proposals known to be clear', async ({ page }) => {
  await propose(page, MIXED);
  await editor(page).fill((await editor(page).inputValue()).replace('## Hotel - ~0 days', '## Hotel - _ days'));
  expect(await heads(page)).toEqual(['Idle one - ~0 days', 'Idle two - ~0 days', 'Idle three - ~0 days',
    'Delta - ~1.5 days', 'Echo - ~0.75 days', 'Fox - ~0 days', 'Golf - ? days', 'Hotel - _ days']);
  await expect(accept(page)).toHaveText('Accept unflagged proposals (4)');
  await accept(page).click();
  expect(await heads(page)).toEqual(['Idle one - 0 days', 'Idle two - 0 days', 'Idle three - 0 days',
    'Delta - 1.5 days', 'Echo - ~0.75 days', 'Fox - ~0 days', 'Golf - ? days', 'Hotel - _ days']);
  await expect(page.locator('#olist .oreason')).toHaveText([
    'Proposed Days need review: Sat 19 Dec has weekend work without a duration, which is not counted',
    'Proposed Days need review: 45m of real work rounded to zero',
    'Unknown Days need a number',
    'Days not assessed yet',
  ]);
  await expect(accept(page)).toHaveCount(0);
});

test('after reopening, a proposal is accepted only while its heading shows the snapshot\'s', async ({ page }) => {
  const w50 = report(['Alpha - ~0 days', 'Beta - ~1 day']).replace('week: 51', 'week: 50');
  await propose(page, { ...MIXED, '2026-W50.md': w50 });
  await page.reload();
  await expect(accept(page)).toHaveText('Accept unflagged proposals (5)');
  await editor(page).fill((await editor(page).inputValue()).replace('## Delta - ~1.5 days', '## Delta - ~1.25 days'));
  await expect(accept(page)).toHaveText('Accept unflagged proposals (4)');

  /* a Report without a snapshot has no known warning status */
  await page.selectOption('#file', '2026-W50.md');
  await expect(page.locator('#olist .oreason')).toHaveText(['Proposed Days need review', 'Proposed Days need review']);
  await expect(accept(page)).toHaveCount(0);
});

test('a missing source keeps its proposals, marked stale, never zero', async ({ page }) => {
  await propose(page, {
    '2026-W51.md': report(['Alpha - _ days', 'Beta - _ days']),
    'capture.txt': '2026-12-15 @alpha 4h bench session\n',
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
      commits: [commit('beta', '2026-12-16', 'b1'), commit('beta', '2026-12-16', 'b2')],
    }),
    '.weekly-report/associations.json': remembered({ beta: 'Beta' }),
  });
  expect(await heads(page)).toEqual(['Alpha - ~0.5 days', 'Beta - ~1 day']);
  await removeStored(page, 'capture.txt');
  await refreshEvidence(page);
  expect(await heads(page)).toEqual(['Alpha - ~0.5 days', 'Beta - ~1 day']);
  await expect(page.locator('#olist .oreason').first())
    .toHaveText(/^Proposed Days need review: stale: capture\.txt is missing, so this is as of /);
  await expect(accept(page)).toHaveText('Accept unflagged proposals (1)');
});

test('writing proposals leaves the caret where the author was typing', async ({ page }) => {
  await openWith(page, {
    '2026-W51.md': report(['Alpha - _ days', 'Beta - _ days']),
    'capture.txt': '2026-12-15 @alpha 2h bench session\n2026-12-16 @beta 1h review\n',
  });
  await openEvidence(page);
  await caretAfter(page, 'Beta - _ days\nThis week:\n- ');
  await refreshEvidence(page);
  await page.keyboard.type('Reviewed the plan');
  await expect(editor(page)).toHaveValue(/## Beta - ~0\.25 days\nThis week:\n- Reviewed the plan\n/);
});
