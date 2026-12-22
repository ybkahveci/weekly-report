/*
 * playwright.config: the editor test suite, in Chromium only.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

export default defineConfig({
  testDir: 'tests',
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://localhost:${PORT}/`,
    permissions: ['clipboard-read', 'clipboard-write'],
    /* New week reads the local calendar; tests fix the clock in UTC */
    timezoneId: 'UTC',
    /* the offline cache would answer for the server between tests */
    serviceWorkers: 'block',
  },
  webServer: {
    /* the staged, stamped package: exactly what a release publishes */
    command: `node tests/serve.js _site ${PORT}`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI,
  },
});
