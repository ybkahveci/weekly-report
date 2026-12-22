/*
 * picker.spec: the list of weeks names each Reporting period by its dates.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  expectOpen, openFile, openWith, readStored,
} from './helpers.js';

const REPORT = `---
week: 41
productivity: steady
---

## Alpha receiver - 3 days
This week:
- Brought up the front end
`;

test('each Report shows its period from Monday to Sunday', async ({ page }) => {
  await openWith(page, {
    '2026-W41.md': REPORT,
    '2026-W44-45.md': REPORT,
    '2026-W53.md': REPORT,
  });
  await page.click('#bname');
  await expect(page.locator('#bweeks .bwrow:not(.missing)')).toHaveText([
    'Week 5328 Dec 2026 to 3 Jan 2027',
    'Weeks 44 & 4526 Oct to 8 Nov 2026',
    'Week 415 to 11 Oct 2026',
  ]);
  await page.keyboard.press('Escape');
  await openFile(page, '2026-W41.md');
  await expectOpen(page, '2026-W41.md');
  await expect(page.locator('#bdates')).toHaveAttribute('title', 'Mon 5 Oct 2026 to Sun 11 Oct 2026');
  expect(await readStored(page, '2026-W41.md')).toBe(REPORT);
});
