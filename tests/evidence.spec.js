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
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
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
  await mkdir(join(home, 'tmp'));
  await setting();
});

async function setting(extra = '', text = `reports = ${reports}\nwork = ${work}\n`) {
  await mkdir(join(config, 'weekly-report'), { recursive: true });
  await writeFile(join(config, 'weekly-report', 'config'), text + extra);
}

/* the home of these tests is in the real temporary directory */
const env = more => ({ PATH: process.env.PATH, HOME: home, TZ: 'UTC', TMPDIR: join(home, 'tmp'), ...more });
const helper = (args = [], more = {}) =>
  spawnSync('python3', [HELPER, ...args], { encoding: 'utf8', env: env(more) });
const git = (dir, args, more = {}) =>
  execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: env(more) }).trim();

async function repo(name, email = ME) {
  const dir = join(work, name);
  await mkdir(dir, { recursive: true });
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

/* each line one entry, as the tools append them */
async function session(path, entries) {
  await mkdir(join(home, path, '..'), { recursive: true });
  await writeFile(join(home, path), entries.map(e => JSON.stringify(e) + '\n').join(''));
}
const at = (n, time = '09:00') => `${ago(n)}T${time}:00.000Z`;
const claudeSaid = (n, content, more = {}) => ({
  type: 'user', message: { role: 'user', content }, timestamp: at(n),
  cwd: join(work, 'alpha', 'host'), isSidechain: false, origin: { kind: 'human' }, ...more,
});
const piSaid = (n, text) => ({
  type: 'message', timestamp: at(n), message: { role: 'user', content: [{ type: 'text', text }] },
});
const piReplied = n => ({
  type: 'message', timestamp: at(n),
  message: { role: 'assistant', content: [{ type: 'text', text: 'Assistant reply' }] },
});
const NO_SESSIONS = ['claude', 'omp', 'pi'].map(name =>
  ({ name, kind: 'sessions', status: 'ok', records: 0 }));

const evidence = join('.weekly-report', 'evidence');
const summary = async () =>
  JSON.parse(await readFile(join(reports, evidence, `${hostname()}.json`), 'utf8'));

test('only the author\'s own commits, with local date and time, short hash and subject', async () => {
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
    sources: [{ name: 'alpha', kind: 'repo', status: 'ok', records: 3 }, ...NO_SESSIONS],
    commits: [
      { repo: 'alpha', date: ago(5), time: '16:00', hash: first, subject: 'Bring up the receiver' },
      { repo: 'alpha', date: ago(4), time: '16:00', hash: topic, subject: 'Try a wider filter' },
      { repo: 'alpha', date: ago(2), time: '02:30', hash: late, subject: 'Calibrate the bench' },
    ],
    sessions: [],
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
  expect(s.sources.filter(x => x.kind === 'repo'))
    .toEqual([{ name: 'alpha', kind: 'repo', status: 'ok', records: 2 }]);
});

test('a repo turned off is neither read nor listed in the summary', async () => {
  commit(await repo('alpha'), 'Bench work', noon(1));
  commit(await repo('secret'), 'Private subject', noon(1));
  await setting('off = secret, gone\n');

  expect(helper().status).toBe(0);
  const text = await readFile(join(reports, evidence, `${hostname()}.json`), 'utf8');
  expect(text).not.toContain('secret');
  expect(text).not.toContain('Private');
  expect(JSON.parse(text).sources.map(s => s.name)).toEqual(['alpha', 'claude', 'omp', 'pi']);

  const listed = helper(['sources']);
  expect(listed.status).toBe(0);
  /* the Agent prompt names no location, so an agent finds each enabled source here */
  expect(listed.stdout).toBe([
    `on   repo     alpha at ${work}/alpha`, 'off  repo     secret',
    `on   sessions claude at ${home}/.claude/projects`, `on   sessions omp at ${home}/.omp/agent/sessions`,
    `on   sessions pi at ${home}/.pi/agent/sessions`, 'off  ?        gone: no such source', '',
  ].join('\n'));
});

test('a comment after a value is no part of it', async () => {
  commit(await repo('alpha'), 'Bench work', noon(1));
  await session('.pi/agent/sessions/-work-alpha/2026_a.jsonl', [piSaid(1, 'Private pi work')]);
  await setting('off = gone, pi      # sources never read\n',
    `reports = ${reports} # synced\nwork = ${work}\t# where the repos live\n`);
  const run = helper();
  expect(run.stderr).toBe('');
  expect(run.status).toBe(0);
  const s = await summary();
  expect(s.sources.map(x => x.name)).toEqual(['alpha', 'claude', 'omp']);
  expect(s.sessions).toEqual([]);
});

/* newer git versions word it differently */
const NO_REPO = /not a git repository|gitfile does not point to a valid repository/;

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
  expect(s.sources.filter(x => x.kind === 'repo')).toEqual([
    { name: 'broken', kind: 'repo', status: 'unreadable', reason: expect.stringMatching(NO_REPO) },
    { name: 'fresh', kind: 'repo', status: 'ok', records: 0 },
    { name: 'nameless', kind: 'repo', status: 'unreadable', reason: 'user.email is not set' },
    { name: 'quiet', kind: 'repo', status: 'ok', records: 0 },
  ]);
  expect(s.commits).toEqual([]);
});

test('the repos in one work directory are one source, each commit counted once', async () => {
  const radio = await repo('gps/radio');
  const first = commit(radio, 'Bring up the ADC', noon(3));
  git(radio, ['worktree', 'add', '-q', '-b', 'chain', join(work, 'gps', 'radio-chain')]);
  const lib = commit(await repo('gps/modules/lib'), 'Add the driver', noon(2));
  commit(await repo('gps/a/b/too-deep'), 'Vendored copy', noon(2));
  /* a rebased branch holds the same work under another hash */
  const second = commit(radio, 'Tune the AGC', noon(1));
  git(radio, ['checkout', '-q', '-b', 'rebased', first]);
  git(radio, ['cherry-pick', '--allow-empty', second],
    { GIT_COMMITTER_NAME: 'Someone', GIT_COMMITTER_DATE: noon(0) });

  expect(helper().status).toBe(0);
  const s = await summary();
  expect(s.sources.filter(x => x.kind === 'repo'))
    .toEqual([{ name: 'gps', kind: 'repo', status: 'ok', records: 3 }]);
  expect(s.commits).toEqual([
    { repo: 'gps', date: ago(3), time: '12:00', hash: first, subject: 'Bring up the ADC' },
    { repo: 'gps', date: ago(2), time: '12:00', hash: lib, subject: 'Add the driver' },
    { repo: 'gps', date: ago(1), time: '12:00', hash: second, subject: 'Tune the AGC' },
  ]);
});

test('an unreadable repo is named without hiding the others beside it', async () => {
  const hash = commit(await repo('gps/radio'), 'Bench work', noon(1));
  await mkdir(join(work, 'gps', 'broken'));
  await writeFile(join(work, 'gps', 'broken', '.git'), 'gitdir: /nowhere\n');

  const run = helper();
  expect(run.status).toBe(0);
  expect(run.stderr).toContain('gps: unreadable: broken: ');
  const s = await summary();
  expect(s.sources.filter(x => x.kind === 'repo')).toEqual([{
    name: 'gps', kind: 'repo', status: 'unreadable',
    reason: expect.stringMatching(new RegExp(`^broken: (${NO_REPO.source})`)) }]);
  expect(s.commits.map(c => c.hash)).toEqual([hash]);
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

test('a Claude Code session gives its dates with author messages and its first one', async () => {
  const dir = '.claude/projects/-work-alpha-host';
  await session(`${dir}/s1.jsonl`, [
    { type: 'summary', summary: 'Generated title' },
    claudeSaid(3, 'Bring up the\n  receiver on the bench'),
    { type: 'assistant', message: { role: 'assistant', content: 'Assistant reply' }, timestamp: at(3) },
    claudeSaid(3, [{ type: 'tool_result', content: 'Tool output' }], { origin: undefined }),
    claudeSaid(1, 'Caveat: generated', { isMeta: true }),
    claudeSaid(1, '<task-notification>done</task-notification>', { origin: { kind: 'task-notification' } }),
    claudeSaid(1, 'Sidechain prompt', { isSidechain: true }),
    claudeSaid(2, [{ type: 'text', text: 'Now tune the filter' }], { cwd: join(work, 'beta') }),
  ]);
  await session(`${dir}/s1/subagents/agent-1.jsonl`, [claudeSaid(0, 'Subagent prompt')]);
  /* claude -p: a script or another agent typed the prompt */
  await session(`${dir}/s0.jsonl`, [claudeSaid(1, 'Scripted prompt', { entrypoint: 'sdk-cli' })]);
  await session(`${dir}/s2.jsonl`, [
    claudeSaid(35, 'Long-running topic', { cwd: join(home, 'notes') }),
    claudeSaid(1, 'Back to it', { cwd: join(home, 'notes') }),
  ]);
  await session(`${dir}/s3.jsonl`, [claudeSaid(1, '<command-message>wayfinder</command-message>\n'
    + '<command-name>/wayfinder</command-name>\n<command-args>map 1</command-args>')]);

  expect(helper().status).toBe(0);
  const s = await summary();
  expect(s.sessions).toEqual([
    { tool: 'claude', repo: 'alpha', dates: [ago(3), ago(2)],
      times: { [ago(3)]: ['09:00'], [ago(2)]: ['09:00'] }, first: 'Bring up the receiver on the bench' },
    { tool: 'claude', repo: 'notes', dates: [ago(1)], times: { [ago(1)]: ['09:00'] }, first: 'Long-running topic' },
    { tool: 'claude', repo: 'alpha', dates: [ago(1)], times: { [ago(1)]: ['09:00'] }, first: '/wayfinder map 1' },
  ]);
  expect(s.sources).toContainEqual({ name: 'claude', kind: 'sessions', status: 'ok', records: 3 });
  const text = JSON.stringify(s);
  for (const hidden of ['Assistant', 'Tool output', 'Caveat', 'done', 'Sidechain', 'Subagent', 'Scripted', 'Generated']) {
    expect(text).not.toContain(hidden);
  }
});

test('a session says in which quarter hours the author wrote, in local time', async () => {
  const said = (n, time) => claudeSaid(n, 'Tune the filter', { timestamp: at(n, time) });
  await session('.claude/projects/-work-alpha/s1.jsonl',
    [said(2, '08:59'), said(2, '09:00'), said(2, '09:14'), said(2, '13:31'), said(2, '21:10'), said(1, '07:00')]);
  expect(helper([], { TZ: 'Asia/Dubai' }).status).toBe(0);
  const [{ dates, times }] = (await summary()).sessions;
  expect(dates).toEqual([ago(2), ago(1)]);
  expect(times).toEqual({ [ago(2)]: ['12:45', '13:00', '17:30'], [ago(1)]: ['01:00', '11:00'] });
});

test('omp and pi give top-level sessions only, each line cut to a fixed length', async () => {
  const long = 'Review ' + 'the parser '.repeat(20);
  await session('.omp/agent/sessions/-elsewhere-beta-tools/2026_a.jsonl', [
    { type: 'session', cwd: join(home, 'elsewhere', 'beta-tools'), timestamp: at(1) },
    piSaid(1, long), piReplied(1),
  ]);
  await session('.omp/agent/sessions/-elsewhere-beta-tools/2026_a/Review.jsonl', [
    { type: 'session', cwd: join(home, 'elsewhere', 'beta-tools'), timestamp: at(0) },
    piSaid(0, 'Subagent task'),
  ]);
  await session('.pi/agent/sessions/--work-alpha--/2026_b.jsonl', [
    { type: 'session', cwd: join(work, 'alpha'), timestamp: at(40) },
    piSaid(40, 'Before the window'), piReplied(1),
  ]);

  expect(helper().status).toBe(0);
  const s = await summary();
  expect(s.sessions).toHaveLength(1);
  const [omp] = s.sessions;
  expect(omp).toEqual({
    tool: 'omp', repo: 'beta-tools', dates: [ago(1)], times: { [ago(1)]: ['09:00'] }, first: omp.first,
  });
  expect(omp.first).toHaveLength(120);
  expect(omp.first).toMatch(/^Review the parser the parser .*…$/);
  expect(s.sources.filter(x => x.kind === 'sessions')).toEqual([
    { name: 'claude', kind: 'sessions', status: 'ok', records: 0 },
    { name: 'omp', kind: 'sessions', status: 'ok', records: 1 },
    { name: 'pi', kind: 'sessions', status: 'ok', records: 0 },
  ]);
});

test('a session has the title its tool gave it, whatever it began with', async () => {
  const claude = (name, ...entries) => session(`.claude/projects/-work-alpha/${name}.jsonl`, entries);
  const title = (type, key, text) => ({ type, [key]: text, sessionId: 's' });
  await claude('a', claudeSaid(3, 'hi'), title('ai-title', 'aiTitle', 'First guess'),
    title('ai-title', 'aiTitle', 'Signing keys\n for each repo'));
  /* the author's own name for it is the better one */
  await claude('b', claudeSaid(3, 'hello'), title('custom-title', 'customTitle', 'Bench week'),
    title('ai-title', 'aiTitle', 'Generated later'));
  /* a branch only repeats the first message */
  await claude('c', claudeSaid(3, 'status?'), title('ai-title', 'aiTitle', 'Filter review'),
    title('custom-title', 'customTitle', 'status? (Branch)'));
  await session('.omp/agent/sessions/-work-alpha/a.jsonl', [
    { type: 'title', title: '📦 ALPHA: Release archives' },
    { type: 'session', cwd: join(work, 'alpha'), timestamp: at(2) }, piSaid(2, 'hi'),
    { type: 'title_change', title: '🎙️ ALPHA: Release archives with keys', trigger: 'auto' },
  ]);
  expect(helper().status).toBe(0);
  expect((await summary()).sessions.map(s => [s.first, s.title])).toEqual([
    ['hi', 'Signing keys for each repo'], ['hello', 'Bench week'], ['status?', 'Filter review'],
    ['hi', 'ALPHA: Release archives with keys'],
  ]);
});

test('a session without a title that began with a word or two is told by what was asked next', async () => {
  const pi = (name, ...said) => session(`.pi/agent/sessions/--work-alpha--/${name}.jsonl`,
    [{ type: 'session', cwd: join(work, 'alpha'), timestamp: at(3) }, ...said.map(text => piSaid(3, text))]);
  await pi('a', 'hi', 'go on', 'Tune the filter for the bench', 'Then plot the result as well');
  await pi('b', 'hi');
  await pi('c', 'Plot the noise figure', 'Now fix the axis labels');
  await pi('d', '<ide_opened_file>The user opened parser.py in the editor</ide_opened_file> Why does the parser stop here?');
  expect(helper().status).toBe(0);
  expect((await summary()).sessions.map(s => [s.first, s.title])).toEqual([
    ['hi', 'Tune the filter for the bench'], ['hi', undefined], ['Plot the noise figure', undefined],
    [expect.stringContaining('opened parser.py'), 'Why does the parser stop here?'],
  ]);
});

test('a session in a temporary directory is no work of the author\'s', async () => {
  const dir = '.claude/projects/-tmp-try';
  await session(`${dir}/s1.jsonl`, [claudeSaid(1, 'Try it out', { cwd: join(home, 'tmp', 'try') })]);
  await session(`${dir}/s2.jsonl`, [claudeSaid(1, 'Right in there', { cwd: join(home, 'tmp') })]);
  await session(`${dir}/s3.jsonl`, [claudeSaid(1, 'Close by', { cwd: join(home, 'tmpfiles') })]);
  await session('.omp/agent/sessions/-tmp-try/a.jsonl', [
    { type: 'session', cwd: join(home, 'tmp', 'try'), timestamp: at(1) }, piSaid(1, 'Review it'),
  ]);
  /* work kept there is work */
  await session('.pi/agent/sessions/--work-alpha--/b.jsonl', [
    { type: 'session', cwd: join(work, 'alpha'), timestamp: at(1) }, piSaid(1, 'Tune the filter'),
  ]);
  const read = more => {
    expect(helper([], more).status).toBe(0);
    return summary().then(s => s.sessions.map(x => x.first));
  };
  expect(await read()).toEqual(['Close by', 'Tune the filter']);
  expect(await read({ TMPDIR: home })).toEqual(['Tune the filter']);
});

test('an omp session that a script or another tool prompted is left out', async () => {
  const started = { type: 'custom', customType: 'session_activation', timestamp: at(1) };
  const typed = (n, text) => ({ ...piSaid(n, text), message: { ...piSaid(n, text).message, richText: {} } });
  const omp = (name, ...entries) => session(`.omp/agent/sessions/-work-alpha/${name}.jsonl`,
    [{ type: 'session', cwd: join(work, 'alpha'), timestamp: at(1) }, ...entries]);
  await omp('a', started, piSaid(1, 'Scripted prompt'), piReplied(1));
  await omp('b', started, typed(1, 'Typed prompt'), piReplied(1));
  await omp('c', started, piSaid(1, 'Sent from elsewhere'), typed(1, 'And typed'));
  /* before omp told the two apart */
  await omp('d', piSaid(1, 'Earlier release'));
  expect(helper().status).toBe(0);
  expect((await summary()).sessions.map(s => s.first)).toEqual(['Typed prompt', 'Sent from elsewhere', 'Earlier release']);
});

test('a session tool turned off is never read; an unreadable one says why', async () => {
  const omp = join(home, '.omp', 'agent', 'sessions');
  await session('.omp/agent/sessions/-work-alpha/2026_a.jsonl', [piSaid(1, 'Private omp work')]);
  await session('.claude/projects/-work-alpha/s1.jsonl', [claudeSaid(1, 'Visible work')]);
  await mkdir(join(home, '.claude', 'projects', '-work-locked'));
  await chmod(join(home, '.claude', 'projects', '-work-locked'), 0o000);
  await chmod(omp, 0o000);
  await setting('off = omp\n');
  try {
    expect(helper().status).toBe(0);
    const s = await summary();
    expect(JSON.stringify(s)).not.toContain('omp');
    expect(s.sessions).toEqual([]);
    expect(s.sources.filter(x => x.kind === 'sessions')).toEqual([
      { name: 'claude', kind: 'sessions', status: 'unreadable', reason: expect.stringContaining('Permission denied') },
      { name: 'pi', kind: 'sessions', status: 'ok', records: 0 },
    ]);
  } finally {
    await chmod(omp, 0o755);
    await chmod(join(home, '.claude', 'projects', '-work-locked'), 0o755);
  }
});

/* systemctl stands in for systemd: it only logs how it was called */
async function fakeSystemd() {
  const bin = join(home, 'bin');
  await mkdir(bin);
  await writeFile(join(bin, 'systemctl'), '#!/bin/sh\necho "$*" >> "$HOME/systemctl.log"\n', { mode: 0o755 });
  return { PATH: `${bin}:${process.env.PATH}` };
}
const unitDir = () => join(config, 'systemd', 'user');
const calls = async () => (await readFile(join(home, 'systemctl.log'), 'utf8').catch(() => ''))
  .split('\n').filter(Boolean);

test('install schedules the helper hourly and at login, once', async () => {
  const systemd = await fakeSystemd();
  commit(await repo('alpha'), 'Bench work', noon(1));
  const run = helper(['install'], systemd);
  expect(run.stderr).toBe('');
  expect(run.status).toBe(0);
  expect(run.stdout).toContain('on   repo     alpha');
  expect(run.stdout).toContain(join(config, 'weekly-report', 'config'));
  expect(helper(['install'], systemd).status).toBe(0);

  expect((await readdir(unitDir())).sort()).toEqual(['weekly-evidence.service', 'weekly-evidence.timer']);
  const timer = await readFile(join(unitDir(), 'weekly-evidence.timer'), 'utf8');
  expect(timer).toMatch(/^OnCalendar=hourly$/m);
  expect(timer).toMatch(/^Persistent=true$/m);
  expect(timer).toMatch(/^OnStartupSec=\S+$/m);
  expect(timer).toMatch(/^WantedBy=timers\.target$/m);
  expect(await calls()).toEqual(Array(2).fill(['--user daemon-reload', '--user enable --now weekly-evidence.timer']).flat());

  /* what the timer starts works without the downloaded file */
  const service = await readFile(join(unitDir(), 'weekly-evidence.service'), 'utf8');
  const [, exec] = service.match(/^ExecStart=(.*)$/m);
  const [python, script, ...args] = [...exec.matchAll(/"([^"]*)"/g)].map(m => m[1]);
  expect(await readFile(script, 'utf8')).toBe(await readFile(HELPER, 'utf8'));
  await rm(join(reports, '.weekly-report'), { recursive: true });
  const started = spawnSync(python, [script, ...args], { encoding: 'utf8', env: env() });
  expect(started.status).toBe(0);
  expect((await summary()).commits.map(c => c.subject)).toEqual(['Bench work']);
});

test('uninstall removes the timer and its service', async () => {
  const systemd = await fakeSystemd();
  expect(helper(['install'], systemd).status).toBe(0);
  const service = await readFile(join(unitDir(), 'weekly-evidence.service'), 'utf8');
  const script = [...service.match(/^ExecStart=(.*)$/m)[1].matchAll(/"([^"]*)"/g)][1][1];

  const run = helper(['uninstall'], systemd);
  expect(run.status).toBe(0);
  expect(await readdir(unitDir())).toEqual([]);
  expect(existsSync(script)).toBe(false);
  expect((await calls()).slice(2)).toEqual(['--user disable --now weekly-evidence.timer', '--user daemon-reload']);
});

test('install without the setting refuses and installs nothing', async () => {
  const systemd = await fakeSystemd();
  await rm(join(config, 'weekly-report', 'config'));
  const run = helper(['install'], systemd);
  expect(run.status).toBe(1);
  expect(run.stderr).toContain(join(config, 'weekly-report', 'config'));
  expect(existsSync(unitDir())).toBe(false);
  expect(await calls()).toEqual([]);
});

test('a subject holding a line separator is one record, not the end of the run', async () => {
  const hash = commit(await repo('alpha'), 'before\u2028between\fafter', noon(1));
  const run = helper();
  expect(run.stderr).toBe('');
  expect(run.status).toBe(0);
  expect((await summary()).commits).toEqual([
    { repo: 'alpha', date: ago(1), time: '12:00', hash, subject: 'before\u2028between\fafter' }]);
});

test('a session is named by its first message about the work, not by a setup command', async () => {
  const command = (name, args = '') => `<command-name>/${name}</command-name><command-args>${args}</command-args>`;
  const dir = '.claude/projects/-work-alpha';
  await session(`${dir}/a.jsonl`, [claudeSaid(3, command('clear')), claudeSaid(3, command('model', 'opus')), claudeSaid(2, 'Why does the ADC read zero?')]);
  await session(`${dir}/b.jsonl`, [claudeSaid(3, command('clear')), claudeSaid(3, command('implement'))]);
  await session(`${dir}/c.jsonl`, [claudeSaid(1, command('login')), claudeSaid(1, command('usage-credits'))]);

  expect(helper().status).toBe(0);
  expect((await summary()).sessions.map(x => [x.first, x.dates, x.repo])).toEqual([
    ['Why does the ADC read zero?', [ago(3), ago(2)], 'alpha'],
    ['/implement', [ago(3)], 'alpha'],
    ['/login', [ago(1)], 'alpha'],
  ]);
});
