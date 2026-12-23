/*
 * capture.spec: the Capture command, through its command line.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const DAY = 86400000;
const iso = t => new Date(t).toISOString().slice(0, 10);

/* each test gets its own home, config directory and Reports folder */
let home, config, reports, file;
test.beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'weekly-report-capture-'));
  config = join(home, 'config');
  reports = join(home, 'Reports folder');
  file = join(reports, 'capture.txt');
  await mkdir(reports);
  await setting(`# this machine\nreports = ${reports}\n`);
});

async function setting(text, dir = config) {
  await mkdir(join(dir, 'weekly-report'), { recursive: true });
  await writeFile(join(dir, 'weekly-report', 'config'), text);
}

/* run in UTC so "today" here and in the command agree */
const capture = (args, env = { XDG_CONFIG_HOME: config }) => spawnSync('bin/capture', args, {
  encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home, TZ: 'UTC', ...env },
});
const lines = async () => (await readFile(file, 'utf8')).split('\n').slice(0, -1);

test('an outcome is recorded under today and echoed', async () => {
  const run = capture(['fixed', 'the', 'bench  rig']);
  expect(run.status).toBe(0);
  const today = iso(Date.now());
  expect(run.stdout).toBe(`${today} fixed the bench rig\n`);
  expect(await lines()).toEqual([`${today} fixed the bench rig`]);
});

test('a hint, a duration and a work date are kept', async () => {
  expect(capture(['-d', '2026-12-18', '@alpha', '3h', 'bench test']).status).toBe(0);
  expect(capture(['-d', 'yesterday', 'reviewed a parser', '20m']).status).toBe(0);
  expect(await lines()).toEqual([
    '2026-12-18 @alpha 3h bench test',
    `${iso(Date.now() - DAY)} reviewed a parser 20m`,
  ]);
});

test('"last fri" files Friday\'s work under that Friday', async () => {
  expect(capture(['-d', 'last fri', 'lab session']).status).toBe(0);
  const [line] = await lines();
  const day = new Date(`${line.slice(0, 10)}T00:00:00Z`);
  expect(day.getUTCDay()).toBe(5);
  expect(Date.now() - day.getTime()).toBeLessThan(8 * DAY);
  expect(line.slice(11)).toBe('lab session');
});

test('the hours of the work are kept', async () => {
  expect(capture(['-d', '2026-12-18', '14:00-15:30', '@alpha', 'bench test']).status).toBe(0);
  expect(capture(['-d', '2026-12-18', 'night run', '08:08-09:09']).status).toBe(0);
  expect(await lines()).toEqual(['2026-12-18 14:00-15:30 @alpha bench test', '2026-12-18 night run 08:08-09:09']);
});

test('hours that end before they start or name no time record nothing', async () => {
  for (const range of ['23:00-01:00', '14:00-14:00', '25:00-26:00', '23:00-24:01', '13:75-15:08']) {
    const run = capture([range, '@alpha', 'bench test']);
    expect(run.status).toBe(1);
    expect(run.stderr).toContain(range);
  }
  expect(existsSync(file)).toBe(false);
});

test('a future date or a missing outcome records nothing', async () => {
  for (const args of [['-d', 'tomorrow', 'planned work'], ['@alpha', '30m'], ['@alpha', '14:00-15:30'], []]) {
    const run = capture(args);
    expect(run.status).not.toBe(0);
    expect(run.stderr).not.toBe('');
  }
  expect(existsSync(file)).toBe(false);
});

test('a date after the text or a second line records nothing', async () => {
  for (const args of [['fixed the rig', '-d', 'yesterday'], ['fixed the rig\nand the scope']]) {
    const run = capture(args);
    expect(run.status).not.toBe(0);
    expect(run.stderr).not.toBe('');
  }
  expect(existsSync(file)).toBe(false);
});

test('a missing Reports folder fails loudly and is not created', async () => {
  const gone = join(home, 'gone');
  await setting(`reports = ${gone}\n`);
  const run = capture(['fixed the bench rig']);
  expect(run.status).toBe(1);
  expect(run.stderr).toBe(`capture: Reports folder ${gone} does not exist; nothing recorded\n`);
  expect(existsSync(gone)).toBe(false);
});

test('without the setting nothing is recorded and the message names it', async () => {
  const path = join(home, 'elsewhere', 'weekly-report', 'config');
  const none = capture(['fixed the bench rig'], { XDG_CONFIG_HOME: join(home, 'elsewhere') });
  expect(none.status).toBe(1);
  expect(none.stderr).toContain(`capture: no setting file ${path}`);
  await setting('work = ~/work\n');
  const nokey = capture(['fixed the bench rig']);
  expect(nokey.status).toBe(1);
  expect(nokey.stderr).toContain(`${join(config, 'weekly-report', 'config')} names no Reports folder`);
  expect(existsSync(file)).toBe(false);
});

test('a comment after the folder is no part of its name', async () => {
  await setting(`# reports = /nowhere\nreports = ${reports}   # synced\n`);
  expect(capture(['Bench', 'work']).status).toBe(0);
  expect(await readFile(file, 'utf8')).toMatch(/ Bench work\n$/);
});

test('the setting lives in ~/.config unless XDG_CONFIG_HOME moves it', async () => {
  await setting('reports = ~/Reports folder\n', join(home, '.config'));
  const run = capture(['fixed the bench rig'], {});
  expect(run.status).toBe(0);
  expect(await lines()).toEqual([`${iso(Date.now())} fixed the bench rig`]);
});

test('an entry never joins a last line saved without a newline', async () => {
  await writeFile(file, '2026-12-14 edited by hand');
  expect(capture(['-d', '2026-12-15', 'bench test']).status).toBe(0);
  expect(await lines()).toEqual(['2026-12-14 edited by hand', '2026-12-15 bench test']);
});
