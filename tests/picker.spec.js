/*
 * picker.spec: the Report picker names each Reporting period by its dates.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import { openWith, readStored } from './helpers.js';

const REPORT = `---
week: 41
productivity: steady
---

## Alpha receiver - 3 days
This week:
- Brought up the front end
`;

const label = (page, file) => page.locator(`#file option[value="${file}"]`);

test('each Report shows its period from Monday to Sunday', async ({ page }) => {
  await openWith(page, {
    '2026-W41.md': REPORT,
    '2026-W44-45.md': REPORT,
    '2026-W53.md': REPORT,
  });
  await expect(label(page, '2026-W41.md'))
    .toHaveText('2026-W41.md · Mon 5 Oct 2026 to Sun 11 Oct 2026');
  await expect(label(page, '2026-W44-45.md'))
    .toHaveText('2026-W44-45.md · Mon 26 Oct 2026 to Sun 8 Nov 2026');
  await expect(label(page, '2026-W53.md'))
    .toHaveText('2026-W53.md · Mon 28 Dec 2026 to Sun 3 Jan 2027');
  await page.selectOption('#file', '2026-W41.md');
  await expect(page.locator('#file')).toHaveValue('2026-W41.md');
  expect(await readStored(page, '2026-W41.md')).toBe(REPORT);
});

test('a name with no period shows no dates', async ({ page }) => {
  const names = ['2026-W41-pc-conflict.md', 'notes.md', '2025-W53.md', '2026-W00.md'];
  await openWith(page, Object.fromEntries(names.map(n => [n, REPORT])));
  for (const name of names) await expect(label(page, name)).toHaveText(name);
});
