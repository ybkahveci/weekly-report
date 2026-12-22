/*
 * folder.spec: the editor works on the one Reports folder the author grants.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import { editor, openWith } from './helpers.js';

const REPORT = '---\nweek: 41\n---\n\n## Alpha receiver - 3 days\nThis week:\n- Bench work\n';

test('reloading reopens the granted folder without asking', async ({ page }) => {
  await openWith(page, { '2026-W41.md': REPORT });
  await page.reload();
  await expect(page.locator('#gate')).toBeHidden();
  await expect(editor(page)).toHaveValue(REPORT);
  await page.click('#storage');
  await expect(page.locator('#st-where')).toHaveText('Folder "granted-folder" on your disk.');
});
