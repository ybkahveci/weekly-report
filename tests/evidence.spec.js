/*
 * evidence.spec: the evidence helper, through its command line.
 *
 * Each test gets its own home, setting file, work directory of git repos
 * and Reports folder, and reads the summary the helper writes there.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const HELPER = 'docs/weekly-evidence.py';
const DAY = 86400000;
const ME = 'me@example.com';
const COLLEAGUE = 'colleague@example.com';

/* the calendar date n days ago where the clock runs `hours` ahead of UTC */
const ago = (n, hours = 0) => new Date(Date.now() + hours * 3600000 - n * DAY)
  .toISOString().slice(0, 10);
const noon = n => `${ago(n)}T12:00:00+00:00`;

let home, config, reports, work;
test.beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'weekly-report-evidence-'));
  config = join(home, '.config');
  reports = join(home, 'Reports folder');
  work = join(home, 'work');
  await mkdir(reports);
  await mkdir(work);
  await setting();
});

async function setting(extra = '', text = `reports = ${reports}\nwork = ${work}\n`) {
  await mkdir(join(config, 'weekly-report'), { recursive: true });
  await writeFile(join(config, 'weekly-report', 'config'), text + extra);
}

const env = more => ({ PATH: process.env.PATH, HOME: home, TZ: 'UTC', ...more });
const helper = (args = [], more = {}) =>
  spawnSync('python3', [HELPER, ...args], { encoding: 'utf8', env: env(more) });
const git = (dir, args, more = {}) =>
  execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: env(more) }).trim();

async function repo(name, email = ME) {
  const dir = join(work, name);
  await mkdir(dir);
  git(dir, ['init', '-q', '-b', 'main']);
  git(dir, ['config', 'user.name', 'Someone']);
  if (email) git(dir, ['config', 'user.email', email]);
  return dir;
}

/* returns the short hash, as git itself abbreviates it */
function commit(dir, subject, when, by = ME) {
  const dates = { GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when };
  git(dir, ['-c', `user.email=${by}`, 'commit', '-q', '--allow-empty', '-m', subject], dates);
  return git(dir, ['rev-parse', '--short', 'HEAD']);
}

const evidence = join('.weekly-report', 'evidence');
const summary = async () =>
  JSON.parse(await readFile(join(reports, evidence, `${hostname()}.json`), 'utf8'));

test('only the author\'s own commits, with local date, short hash and subject', async () => {
  const alpha = await repo('alpha');
  const first = commit(alpha, 'Bring up the receiver', noon(5));
  git(alpha, ['checkout', '-q', '-b', 'topic']);
  const topic = commit(alpha, 'Try a wider filter', noon(4));
  git(alpha, ['checkout', '-q', 'main']);
  commit(alpha, 'Colleague fixes the build', noon(3), COLLEAGUE);
  /* 22:30 UTC is already the next day in Dubai */
  const late = commit(alpha, 'Calibrate the bench', `${ago(3)}T22:30:00+00:00`);

  const run = helper([], { TZ: 'Asia/Dubai' });
  expect(run.stderr).toBe('');
  expect(run.status).toBe(0);
  const s = await summary();
  expect(s.written).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+04:00$/);
  expect(s).toEqual({
    format: 1,
    machine: hostname(),
    release: 'dev',
    written: s.written,
    window: { first: ago(29, 4), last: ago(0, 4) },
    sources: [{ name: 'alpha', kind: 'repo', status: 'ok', records: 3 }],
    commits: [
      { repo: 'alpha', date: ago(5), hash: first, subject: 'Bring up the receiver' },
      { repo: 'alpha', date: ago(4), hash: topic, subject: 'Try a wider filter' },
      { repo: 'alpha', date: ago(2), hash: late, subject: 'Calibrate the bench' },
    ],
  });
});

test('the summary covers 30 days and each run rewrites it', async () => {
  const alpha = await repo('alpha');
  commit(alpha, 'Too old to count', noon(30));
  const old = commit(alpha, 'Oldest that counts', noon(29));
  expect(helper().status).toBe(0);
  expect((await summary()).commits.map(c => c.hash)).toEqual([old]);

  const today = commit(alpha, 'New today', `${ago(0)}T00:00:00+00:00`);
  expect(helper().status).toBe(0);
  const s = await summary();
  expect(s.window).toEqual({ first: ago(29), last: ago(0) });
  expect(s.commits.map(c => c.hash)).toEqual([old, today]);
  expect(s.sources).toEqual([{ name: 'alpha', kind: 'repo', status: 'ok', records: 2 }]);
});

test('a repo turned off is neither read nor listed in the summary', async () => {
  commit(await repo('alpha'), 'Bench work', noon(1));
  commit(await repo('secret'), 'Private subject', noon(1));
  await setting('off = secret, gone\n');

  expect(helper().status).toBe(0);
  const text = await readFile(join(reports, evidence, `${hostname()}.json`), 'utf8');
  expect(text).not.toContain('secret');
  expect(text).not.toContain('Private');
  expect(JSON.parse(text).sources.map(s => s.name)).toEqual(['alpha']);

  const listed = helper(['sources']);
  expect(listed.status).toBe(0);
  expect(listed.stdout).toBe('on   repo  alpha\noff  repo  secret\noff  ?     gone: no such source\n');
});

test('an unreadable repo says why; a repo without the author\'s commits has no records', async () => {
  await mkdir(join(work, 'broken'));
  await writeFile(join(work, 'broken', '.git'), 'gitdir: /nowhere\n');
  commit(await repo('nameless', null), 'Who wrote this', noon(1), COLLEAGUE);
  commit(await repo('quiet'), 'Colleague only', noon(1), COLLEAGUE);
  await repo('fresh');

  const run = helper();
  expect(run.status).toBe(0);
  expect(run.stderr).toContain('broken: unreadable: ');
  const s = await summary();
  expect(s.sources).toEqual([
    { name: 'broken', kind: 'repo', status: 'unreadable', reason: expect.stringContaining('not a git repository') },
    { name: 'fresh', kind: 'repo', status: 'ok', records: 0 },
    { name: 'nameless', kind: 'repo', status: 'unreadable', reason: 'user.email is not set' },
    { name: 'quiet', kind: 'repo', status: 'ok', records: 0 },
  ]);
  expect(s.commits).toEqual([]);
});

test('each machine writes only its own summary', async () => {
  commit(await repo('alpha'), 'Bench work', noon(1));
  const theirs = '{"machine": "other-machine"}\n';
  await mkdir(join(reports, evidence), { recursive: true });
  await writeFile(join(reports, evidence, 'other-machine.json'), theirs);

  expect(helper().status).toBe(0);
  expect(helper().status).toBe(0);
  expect(await readFile(join(reports, evidence, 'other-machine.json'), 'utf8')).toBe(theirs);
  expect((await readdir(join(reports, evidence))).sort())
    .toEqual([`${hostname()}.json`, 'other-machine.json'].sort());
});

test('without the setting or the Reports folder nothing is written', async () => {
  const file = join(config, 'weekly-report', 'config');
  for (const text of [null, `work = ${work}\n`, `reports = ${join(home, 'nowhere')}\n`]) {
    if (text === null) await rm(file);
    else await setting('', text);
    for (const args of [[], ['sources']]) {
      const run = helper(args);
      expect(run.status).toBe(1);
      expect(run.stderr).toContain(file);
    }
  }
  expect(existsSync(join(reports, '.weekly-report'))).toBe(false);
});
