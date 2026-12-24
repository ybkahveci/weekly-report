/*
 * firstrun.spec: from an empty folder to a copied Report, with the mouse
 * alone, with the keyboard alone, without the helper and in a narrow window.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  answer, block, boardMenu, clipboard, denseWeek, editor, field, openBoardWith, openDays, openWith, place, strip,
  stubFolderPicker, summaryJson, writeStored,
} from './helpers.js';

const EVIDENCE = {
  'capture.txt': '2026-12-15 2h supplier call\n',
  '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
    commits: [{ repo: 'radio', date: '2026-12-14', hash: 'a1a1a1a', subject: 'Bring up the ADC' }],
  }),
};
const main = page => page.locator('#bmain');
const line = page => page.locator('#bline');
const copied = async page => {
  await expect(page.locator('#status')).toHaveText(/^Copied/);
  return (await clipboard(page)).html;
};

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T09:30:00Z'));
});

async function firstVisit(page) {
  await stubFolderPicker(page);
  await page.goto('/');
  await writeStored(page, EVIDENCE);
  await expect(page.locator('#gate h1')).toHaveText('Where are your weekly Reports?');
}

test('without a Report the menu says what is missing', async ({ page }) => {
  await openWith(page, {});
  await boardMenu(page, 'Refresh');
  await expect(page.locator('#status')).toHaveText('Open a Report first');
  await boardMenu(page, 'Agent prompt');
  await expect(page.locator('#status')).toHaveText('No Agent prompt: open a Report first');
});

test('with the mouse alone', async ({ page }) => {
  await firstVisit(page);
  await page.click('#open-folder');
  await expect(page.locator('#empty')).toBeVisible();
  await expect(page.locator('#bmissing')).toBeHidden();
  await page.click('#empty-new');
  await expect(page.locator('#bname')).toHaveText('Week 51');
  await page.locator('#bstrip .bp').hover();
  await page.click('#bstrip .bpmore');
  await page.locator('#bmenu button', { hasText: 'Rename' }).click();
  await page.keyboard.type('Alpha');
  await page.locator('#bdates').click();
  await expect(page.locator('#bstrip .bpn')).toHaveText('Alpha');

  await expect(main(page)).toHaveText('Place 2 things');
  await main(page).click();
  for (const asked of ['radio', 'supplier call']) {
    await answer(page, asked, 'Alpha');
  }
  await page.locator('#placeview button', { hasText: 'Done' }).click();
  await page.locator('#brecords h3 button').first().click();
  await page.locator('#brecords .brec', { hasText: 'Bring up the ADC' }).hover();
  await page.locator('#brecords .brec', { hasText: 'Bring up the ADC' }).locator('[data-put]').click();
  await expect(main(page)).toHaveText('Yes, that was my week');
  await main(page).click();
  await expect(main(page)).toHaveText('Copy email');
  await expect(page.locator('#dirty')).toBeHidden();
  await main(page).click();
  const html = await copied(page);
  expect(html).toContain('Alpha');
  expect(html).toContain('Bring up the ADC');
});

test('with the keyboard alone', async ({ page }) => {
  const press = async (...keys) => { for (const k of keys) await page.keyboard.press(k); };
  const tabTo = async selector => {
    for (let i = 0; i < 40; i++) {
      if (await page.locator(selector).first().evaluate(e => e === document.activeElement)) return;
      await press('Tab');
    }
    throw new Error(`Tab does not reach ${selector}`);
  };
  await firstVisit(page);
  await tabTo('#open-folder');
  await press('Enter');
  await expect(page.locator('#empty-new')).toBeFocused();
  await press('Enter');
  await expect(page.locator('#bname')).toHaveText('Week 51');
  await expect(field(page, 'this week')).toBeFocused();
  await page.keyboard.type('Receiver runs on the bench');

  await press('Escape');
  await tabTo('#bstrip .bpmore');
  await press('Enter');
  await tabTo('#bmenu button');
  await press('Enter');
  await page.keyboard.type('Alpha');
  await press('Enter');
  await expect(page.locator('#bstrip .bpn')).toHaveText('Alpha');

  await expect(page.locator('#bstrip .bpw')).toBeFocused();
  await press('Escape', 'Enter');
  await expect(place(page, 'radio')).toBeFocused();
  await press('1');
  await expect(place(page, 'supplier call')).toBeFocused();
  await press('1', 'Enter');
  await expect(main(page)).toHaveText('Yes, that was my week');
  await expect(main(page)).toBeFocused();
  await press('Enter');
  await expect(main(page)).toHaveText('Copy email');
  await expect(page.locator('#dirty')).toBeHidden();
  await press('Enter');
  const html = await copied(page);
  expect(html).toContain('Alpha');
  expect(html).toContain('Receiver runs on the bench');
});

test('without the helper the board works from Capture entries and says calmly what is missing', async ({ page }) => {
  await openBoardWith(page, {
    '2026-W51.md': '---\nweek: 51\n---\n\n## Alpha - _ days\nThis week:\n- Bench work\n',
    'capture.txt': '2026-12-15 @alpha 2h bench test\n',
  });
  await expect(block(page, '15', 'Alpha')).toContainText('bench test');
  await expect(line(page)).toContainText('Commits and sessions join in once the helper runs here');
  await expect(page.locator('#bread')).toHaveText(/^Records read [^·]+$/);
  await expect(page.locator('.warn:visible')).toHaveCount(0);
  await line(page).locator('button', { hasText: 'Set it up' }).click();
  await expect(page.locator('#set-helper')).toBeVisible();
  await page.keyboard.press('Escape');
  await main(page).click();
  expect(await strip(page)).toEqual([['Alpha', '0.25']]);
  await expect(page.locator('#dirty')).toBeHidden();
  await main(page).click();
  expect(await copied(page)).toContain('Bench work');
});

for (const [width, height] of [[390, 844], [768, 1024]]) {
  test(`at ${width} pixels nothing is cut off and every part can be reached`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openBoardWith(page, denseWeek());
    const outside = () => page.evaluate(() => {
      const wide = document.documentElement.clientWidth;
      return [...document.querySelectorAll('body *')].filter(e => {
        const box = e.getBoundingClientRect();
        return box.width && box.height && getComputedStyle(e).visibility !== 'hidden' &&
          !e.closest('[aria-hidden="true"]') && (box.right > wide + 1 || box.left < -1);
      }).map(e => `${e.tagName}#${e.id}.${e.className}`);
    });
    expect(await outside()).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    /* one day at a time, and each can be reached */
    await expect(page.locator('.bcol:visible')).toHaveCount(1);
    await page.locator('#bdays button', { hasText: 'Wed 16' }).click();
    await expect(page.locator('.bcol:visible')).toHaveAttribute('data-date', '2026-12-16');
    expect(await outside()).toEqual([]);
    await openDays(page);
    for (const part of ['#bname', '#bfold', '#bmain', '#bmore', '#bpadd', '#bread', '.bcol.here .bfree', '#timer-go', '#btabs button',
      '#bviews button', '#bfields textarea', '#brecords .brec [data-more]', '#bstrip .bpmore']) {
      await page.locator(part).first().click({ trial: true });
    }
    await page.locator('#btabs button', { hasText: 'Email' }).click();
    await page.locator('#beml').click({ trial: true });
    await page.locator('#bviews button', { hasText: 'Markdown' }).click();
    await editor(page).click({ trial: true });
    expect(await outside()).toEqual([]);
    await page.click('#bname');
    expect(await outside()).toEqual([]);
    await page.keyboard.press('Escape');
    await page.click('#bmore');
    expect(await outside()).toEqual([]);
  });
}
