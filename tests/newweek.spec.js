/*
 * newweek.spec: New week creates the Draft from the nearest earlier Report.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import { editor, listStored, openWith, readStored } from './helpers.js';

const W40 = `---
week: 40
productivity: steady
---

## Alpha receiver - 3 days
> Bench prototype

This week:
- Brought up the front end

Status:
- Waiting for parts

Upcoming:
- Field trial

## Others - 2 days
- Weekly meeting
`;

const W42 = `---
week: 42
productivity: busy
---

## Gamma docs - 5 days
This week:
- Wrote the manual
`;

/* Thursday of ISO week 41, 2026 */
const THU_W41 = new Date('2026-10-08T09:00:00Z');

async function newWeek(page) {
  await page.click('#new');
  await expect(page.locator('#file')).toHaveValue(/W41/);
}

test('filling in week 41 starts from week 40, not the latest file', async ({ page }) => {
  await page.clock.setFixedTime(THU_W41);
  await openWith(page, {
    '2026-W40.md': W40,
    '2026-W42.md': W42,
    '2026-W40-pc-conflict.md': W42,
  });
  await newWeek(page);
  const text = await readStored(page, '2026-W41.md');
  expect(text).toBe(`---
week: 41
productivity:
---

## Alpha receiver - _ days
> Bench prototype

This week:
- 

Status:
- Waiting for parts

Upcoming:
- Field trial

## Others - _ days

- 
`);
  expect(text).not.toMatch(/no activit/i);
  expect(await listStored(page)).toContain('2026-W41.md');
});

test('the caret lands in the first Project\'s work section', async ({ page }) => {
  await page.clock.setFixedTime(THU_W41);
  await openWith(page, { '2026-W40.md': W40 });
  await newWeek(page);
  await page.keyboard.type('Measured the filter');
  await expect(editor(page)).toHaveValue(/This week:\n- Measured the filter\n/);
});

test('the first Report starts from an empty structure', async ({ page }) => {
  await page.clock.setFixedTime(THU_W41);
  await openWith(page, {});
  await page.click('#empty-new');
  await expect(page.locator('#file')).toHaveValue('2026-W41.md');
  const text = await readStored(page, '2026-W41.md');
  expect(text.match(/^## .*$/gm)).toEqual(['## Project name - _ days']);
  await expect(page.locator('#opending .ocount')).toHaveText('1 Project needs Confirmed Days');
});
