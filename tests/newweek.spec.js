/*
 * newweek.spec: New week creates the Draft from the nearest earlier Report.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import { editor, listStored, openWith, readStored, writeStored } from './helpers.js';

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

const dates = page => page.locator('#wk-dates');
const create = page => page.locator('#wk-create');

async function newWeek(page) {
  await page.click('#new');
  await create(page).click();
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

test('a Project without Status gets an empty one, not a claim', async ({ page }) => {
  await page.clock.setFixedTime(THU_W41);
  await openWith(page, { '2026-W40.md':
    '---\nweek: 40\n---\n\n## Beta tools - 5 days\nThis week:\n- Parser\n\nUpcoming:\n- Release\n' });
  await newWeek(page);
  expect(await readStored(page, '2026-W41.md'))
    .toContain('This week:\n- \n\nStatus:\n- \n\nUpcoming:\n- Release\n');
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
  await create(page).click();
  await expect(page.locator('#file')).toHaveValue('2026-W41.md');
  const text = await readStored(page, '2026-W41.md');
  expect(text.match(/^## .*$/gm)).toEqual(['## Project name - _ days']);
  await expect(page.locator('#opending .ocount')).toHaveText('1 Project needs Confirmed Days');
});

test('Wednesday suggests the previous week, Thursday the current one', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-07T21:00:00Z'));
  await openWith(page, { '2026-W38.md': W40 });
  await page.click('#new');
  await expect(page.locator('#wk-first')).toHaveValue('40');
  await expect(dates(page)).toHaveText('Mon 28 Sep 2026 to Sun 4 Oct 2026');
  await page.click('#wk-cancel');
  await page.clock.setFixedTime(new Date('2026-10-08T00:30:00Z'));
  await page.click('#new');
  await expect(page.locator('#wk-first')).toHaveValue('41');
  await expect(dates(page)).toHaveText('Mon 5 Oct 2026 to Sun 11 Oct 2026');
});

test('early January suggests the last ISO week of the previous year', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-06T10:00:00Z'));
  await openWith(page, { '2026-W51.md': W40 });
  await page.click('#new');
  await expect(page.locator('#wk-year')).toHaveValue('2026');
  await expect(page.locator('#wk-first')).toHaveValue('53');
  await expect(dates(page)).toHaveText('Mon 28 Dec 2026 to Sun 3 Jan 2027');
  await create(page).click();
  await expect(page.locator('#file')).toHaveValue('2026-W53.md');
  expect(await readStored(page, '2026-W53.md')).toMatch(/^---\nweek: 53\n/);
});

test('two weeks make one Report named and labelled for both', async ({ page }) => {
  await page.clock.setFixedTime(THU_W41);
  await openWith(page, { '2026-W40.md': W40 });
  await page.click('#new');
  await page.fill('#wk-first', '41');
  await page.fill('#wk-count', '2');
  await expect(dates(page)).toHaveText('Mon 5 Oct 2026 to Sun 18 Oct 2026');
  await create(page).click();
  await expect(page.locator('#file')).toHaveValue('2026-W41-42.md');
  expect(await readStored(page, '2026-W41-42.md')).toMatch(/^---\nweek: 41 & 42\n/);
});

test('a selection touching Covered weeks creates nothing', async ({ page }) => {
  await page.clock.setFixedTime(THU_W41);
  await openWith(page, { '2026-W41.md': W40, '2026-W44-45.md': W42 });
  await page.click('#new');
  await page.fill('#wk-first', '40');
  await page.fill('#wk-count', '3');
  await expect(create(page)).toBeDisabled();
  await expect(page.locator('#wk-cover .wkopen code')).toHaveText(['2026-W41.md']);
  await expect(page.locator('#wk-cover')).toContainText('Not yet covered: weeks 40, 42');
  await page.fill('#wk-first', '45');
  await page.fill('#wk-count', '1');
  await expect(page.locator('#wk-cover .wkopen code')).toHaveText(['2026-W44-45.md']);
  await page.keyboard.press('Enter');
  expect(await listStored(page)).toEqual(['2026-W41.md', '2026-W44-45.md']);
});

test('a Report synced in while the dialog is open blocks Create', async ({ page }) => {
  await page.clock.setFixedTime(THU_W41);
  await openWith(page, { '2026-W40.md': W40 });
  await page.click('#new');
  await expect(create(page)).toBeEnabled();
  await writeStored(page, { '2026-W41-42.md': W42 });
  await create(page).click();
  await expect(page.locator('#status'))
    .toHaveText('New week failed: week 41 is already covered by 2026-W41-42.md');
  expect(await listStored(page)).toEqual(['2026-W40.md', '2026-W41-42.md']);
});

test('Rename refuses a Report name whose weeks are covered', async ({ page }) => {
  await openWith(page, { '2026-W40-41.md': W40, 'notes.md': W42 });
  await page.selectOption('#file', 'notes.md');
  await expect(editor(page)).toHaveValue(W42);
  const dialogs = [];
  page.on('dialog', d => {
    dialogs.push(d.message());
    return d.type() === 'prompt' ? d.accept('2026-W41.md') : d.accept();
  });
  await page.click('#rename');
  await expect.poll(() => dialogs).toEqual(['New file name:',
    'Not renamed: week 41 is already covered by 2026-W40-41.md']);
  expect(await listStored(page)).toEqual(['2026-W40-41.md', 'notes.md']);
});

test('Open existing opens the covering Report unchanged', async ({ page }) => {
  await page.clock.setFixedTime(THU_W41);
  await openWith(page, { '2026-W41.md': W40, '2026-W42.md': W42 });
  await expect(page.locator('#file')).toHaveValue('2026-W42.md');
  await page.click('#new');
  const open = page.getByRole('button', { name: 'Open existing' });
  await expect(open).toHaveClass(/primary/);
  await open.click();
  await expect(page.locator('#file')).toHaveValue('2026-W41.md');
  await expect(editor(page)).toHaveValue(W40);
  expect(await readStored(page, '2026-W41.md')).toBe(W40);
});

test('a period spanning two ISO week-years is refused', async ({ page }) => {
  await page.clock.setFixedTime(THU_W41);
  await openWith(page, { '2026-W40.md': W40 });
  await page.click('#new');
  await page.fill('#wk-first', '52');
  await page.fill('#wk-count', '3');
  await expect(page.locator('#wk-msg')).toHaveText('A Report\'s weeks must be in one ISO week-year');
  await expect(create(page)).toBeDisabled();
});
