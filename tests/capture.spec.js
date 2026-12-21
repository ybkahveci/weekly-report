/*
 * capture.spec: the Capture command, through its command line.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const DAY = 86400000;
const iso = t => new Date(t).toISOString().slice(0, 10);

let file;
test.beforeEach(async () => {
  file = join(await mkdtemp(join(tmpdir(), 'weekly-report-capture-')), 'capture.txt');
});

/* run in UTC so "today" here and in the command agree */
const capture = (...args) => spawnSync('bin/capture', args, {
  encoding: 'utf8', env: { ...process.env, TZ: 'UTC', WEEKLY_CAPTURE_FILE: file },
});
const lines = async () => (await readFile(file, 'utf8')).split('\n').slice(0, -1);

test('an outcome is recorded under today and echoed', async () => {
  const run = capture('fixed', 'the', 'bench  rig');
  expect(run.status).toBe(0);
  const today = iso(Date.now());
  expect(run.stdout).toBe(`${today} fixed the bench rig\n`);
  expect(await lines()).toEqual([`${today} fixed the bench rig`]);
});

test('a hint, a duration and a work date are kept', async () => {
  expect(capture('-d', '2026-12-18', '@alpha', '3h', 'bench test').status).toBe(0);
  expect(capture('-d', 'yesterday', 'reviewed a parser', '20m').status).toBe(0);
  expect(await lines()).toEqual([
    '2026-12-18 @alpha 3h bench test',
    `${iso(Date.now() - DAY)} reviewed a parser 20m`,
  ]);
});

test('"last fri" files Friday\'s work under that Friday', async () => {
  expect(capture('-d', 'last fri', 'lab session').status).toBe(0);
  const [line] = await lines();
  const day = new Date(`${line.slice(0, 10)}T00:00:00Z`);
  expect(day.getUTCDay()).toBe(5);
  expect(Date.now() - day.getTime()).toBeLessThan(8 * DAY);
  expect(line.slice(11)).toBe('lab session');
});

test('a future date or a missing outcome records nothing', async () => {
  for (const args of [['-d', 'tomorrow', 'planned work'], ['@alpha', '30m'], []]) {
    const run = capture(...args);
    expect(run.status).not.toBe(0);
    expect(run.stderr).not.toBe('');
  }
  expect(existsSync(file)).toBe(false);
});

test('a date after the text or a second line records nothing', async () => {
  for (const args of [['fixed the rig', '-d', 'yesterday'], ['fixed the rig\nand the scope']]) {
    const run = capture(...args);
    expect(run.status).not.toBe(0);
    expect(run.stderr).not.toBe('');
  }
  expect(existsSync(file)).toBe(false);
});

test('a missing Capture directory fails loudly and is not created', async () => {
  file = join(tmpdir(), `weekly-report-missing-${process.pid}`, 'capture.txt');
  const run = capture('fixed the bench rig');
  expect(run.status).toBe(1);
  expect(run.stderr).toContain('does not exist');
  expect(existsSync(join(file, '..'))).toBe(false);
});
