/*
 * sides.spec: the Email and the records beside the text on the week board.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  clipboard, downloadEml, field, openBoard, openBoardWith, openWith, preview, remembered, setClipboard, summaryJson,
} from './helpers.js';

const report = days => `---\nweek: 51\nproductivity: steady\n---\n\n## Alpha - ${days}\n> Bench prototype\n\nThis week:\n- Brought up the **front end**
    - Tuned the bias\n\nStatus:\n- Ongoing\n\nUpcoming:\n- [Field trial](https://example.com)\n\n## Beta - ${days}\n- Weekly meeting\n`;
const FILES = {
  '2026-W51.md': report('_ days'),
  '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
    commits: ['14', '15'].map(day =>
      ({ repo: 'alpha', date: `2026-12-${day}`, hash: `a${day}a${day}a`, subject: `Work ${day}` })),
  }),
  '.weekly-report/associations.json': remembered({ alpha: 'Alpha' }),
};
const width = async (page, id) => Math.round((await page.locator(id).boundingBox()).width);
const side = (page, name) => page.locator('#btabs button', { hasText: name });

async function dragSplit(page, dx) {
  const s = await page.locator('#split').boundingBox();
  await page.mouse.move(s.x + s.width / 2, s.y + 60);
  await page.mouse.down();
  await page.mouse.move(s.x + s.width / 2 + dx, s.y + 60, { steps: 6 });
  await page.mouse.up();
}

test('what is typed in a field shows in the Email beside it', async ({ page }) => {
  await openBoardWith(page, FILES);
  await side(page, 'Email').click();
  await expect(page.locator('#brecords')).toBeHidden();
  await expect(preview(page).locator('body')).toContainText('Field trial');
  await field(page, 'status').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Waiting for parts');
  await expect(preview(page).locator('body')).toContainText('Waiting for parts');
  await expect(preview(page).locator('body')).toContainText('wait for Confirmed Days');

  /* once the week is confirmed the Email is there by itself, the records below the text */
  await side(page, 'Records').click();
  await page.click('#bmain');
  await expect(page.locator('#preview')).toBeVisible();
  await expect(page.locator('#btext #brecords')).toBeVisible();
  await expect(side(page, 'Records')).toHaveCount(0);
  await page.locator('#btext #brecords .brec', { hasText: 'Work 14' }).hover();
  await page.locator('#btext #brecords .brec', { hasText: 'Work 14' }).locator('[data-put]').click();
  await expect(preview(page).locator('body')).toContainText('Work 14');
});

test('the divider moves by pointer and keys, and each side remembers its place', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await openBoardWith(page, FILES);
  const records = await width(page, '#pwrap');
  await side(page, 'Email').click();
  const email = await width(page, '#pwrap');
  expect(email).toBeGreaterThan(records + 100);
  await dragSplit(page, -120);
  expect(await width(page, '#pwrap')).toBeGreaterThan(email + 100);
  const wide = await width(page, '#pwrap');
  await side(page, 'Records').click();
  expect(await width(page, '#pwrap')).toBe(records);
  await page.reload();
  await side(page, 'Email').click();
  expect(await width(page, '#pwrap')).toBe(wide);

  await page.locator('#split').focus();
  await page.keyboard.press('ArrowRight');
  expect(await width(page, '#pwrap')).toBeLessThan(wide);
  await page.locator('#split').dblclick();
  expect(await width(page, '#pwrap')).toBe(email);
  /* neither side can be squeezed away */
  await dragSplit(page, -2000);
  expect(await width(page, '#ewrap')).toBeGreaterThan(280);
  await dragSplit(page, 2000);
  expect(await width(page, '#pwrap')).toBeGreaterThan(280);
});

test('both layouts give the same Email', async ({ page }) => {
  await openWith(page, { ...FILES, '2026-W51.md': report('2.5 days') });
  const both = [];
  for (const click of ['#copy', '#bmain']) {
    if (click === '#bmain') await openBoard(page);
    await setClipboard(page, '');
    await page.click(click);
    await expect(page.locator('#status')).toHaveText(/^Copied/);
    both.push({ copied: (await clipboard(page)).html, eml: await downloadEml(page, click === '#bmain' ? '#beml' : '#eml') });
  }
  expect(both[0].copied).toContain('front end');
  expect(both[1].copied).toBe(both[0].copied);
  expect(both[1].eml).toEqual(both[0].eml);
  await page.click('#bsubject');
  await expect(page.locator('#status')).toHaveText(/^Subject copied/);
});
