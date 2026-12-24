/*
 * helpers: drive the editor the way the author does, with invented Reports.
 *
 * Reports go into an origin-private directory that stands in for the
 * author's Reports folder: the folder picker is stubbed to return it, and
 * every test context starts without one, so no test ever sees the author's
 * folder, settings or recipients.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';

/* a 1x1 PNG: small enough to be embedded byte for byte */
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64');

/* what the stubbed folder picker returns */
export const FOLDER = 'granted-folder';
/* where the editor kept Reports before browser storage was retired */
export const OLD_BROWSER_STORAGE = 'weekly-reports';

export const SETTINGS = JSON.stringify({ name: 'Ada Example', to: 'team@example.com' });

/* a machine summary as the evidence helper writes it; each repo with
   commits and the claude sessions source are listed as read */
export const summaryJson = (machine, { commits = [], sessions = [], sources, written } = {}) =>
  JSON.stringify({
    format: 1, machine, release: 'dev', written: written ?? '2026-12-21T09:00:00+00:00',
    window: { first: '2026-11-22', last: '2026-12-21' },
    sources: sources ?? [
      ...[...new Set(commits.map(c => c.repo))].map(name =>
        ({ name, kind: 'repo', status: 'ok', records: commits.filter(c => c.repo === name).length })),
      ...['claude', ...sessions.map(s => s.tool).filter(t => t !== 'claude')].map(name =>
        ({ name, kind: 'sessions', status: 'ok', records: sessions.filter(s => s.tool === name).length })),
    ],
    commits, sessions,
  });
export const remembered = repos => JSON.stringify({ repos, hints: {} });

/* files: { 'path/in/reports': string | Buffer } */
export async function writeStored(page, files, folder = FOLDER) {
  const entries = Object.entries(files)
    .map(([path, data]) => [path, Buffer.from(data).toString('base64')]);
  await page.evaluate(async ([entries, folder]) => {
    const root = await navigator.storage.getDirectory();
    const top = await root.getDirectoryHandle(folder, { create: true });
    for (const [path, b64] of entries) {
      const parts = path.split('/');
      let dir = top;
      for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p, { create: true });
      const w = await (await dir.getFileHandle(parts.at(-1), { create: true })).createWritable();
      await w.write(Uint8Array.from(atob(b64), c => c.charCodeAt(0)));
      await w.close();
    }
  }, [entries, folder]);
}

/* the editor's next write of a file fails, or waits for the function returned */
const nextWrite = (page, file, wait) => page.evaluate(([file, wait]) => {
  const original = FileSystemFileHandle.prototype.createWritable;
  FileSystemFileHandle.prototype.createWritable = async function (...args) {
    if (this.name !== file) return original.apply(this, args);
    FileSystemFileHandle.prototype.createWritable = original;
    if (!wait) throw new Error('disk full');
    await new Promise(resolve => { window.letWrite = resolve; });
    return original.apply(this, args);
  };
}, [file, wait]);
export const failWrite = (page, file) => nextWrite(page, file, false);
export async function holdWrite(page, file) {
  await nextWrite(page, file, true);
  return async () => {
    await page.waitForFunction(() => window.letWrite);
    await page.evaluate(() => window.letWrite());
  };
}

/* the editor's next read of a file fails, as while sync has it; after: the
   reads before it that do not */
export const failRead = (page, file, after = 0) => page.evaluate(([file, after]) => {
  const original = FileSystemFileHandle.prototype.getFile;
  FileSystemFileHandle.prototype.getFile = async function () {
    if (this.name !== file || after-- > 0) return original.call(this);
    FileSystemFileHandle.prototype.getFile = original;
    throw new DOMException('offline file', 'NotReadableError');
  };
}, [file, after]);

/* the editor's next read of a file has what is there now, and waits with it for
   the function returned */
export async function holdRead(page, file) {
  await page.evaluate(file => {
    const original = FileSystemFileHandle.prototype.getFile;
    FileSystemFileHandle.prototype.getFile = async function () {
      const read = await original.call(this);
      if (this.name !== file) return read;
      FileSystemFileHandle.prototype.getFile = original;
      const text = await read.text();
      await new Promise(resolve => { window.letRead = resolve; });
      return new File([text], file, { lastModified: read.lastModified });
    };
  }, file);
  return async () => {
    await page.waitForFunction(() => window.letRead);
    await page.evaluate(() => window.letRead());
  };
}

export async function removeStored(page, path) {
  await page.evaluate(async ([path, folder]) => {
    const root = await navigator.storage.getDirectory();
    let dir = await root.getDirectoryHandle(folder);
    const parts = path.split('/');
    for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p);
    await dir.removeEntry(parts.at(-1));
  }, [path, FOLDER]);
}

/* a read can meet the editor's own write halfway, so it tries again */
export async function readStored(page, path, folder = FOLDER) {
  return page.evaluate(async ([path, folder]) => {
    const read = async () => {
      let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder);
      const parts = path.split('/');
      for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p);
      return (await (await dir.getFileHandle(parts.at(-1))).getFile()).text();
    };
    for (let left = 4; ; left--) {
      try {
        return await read();
      } catch (e) {
        if (!left) throw e;
        await new Promise(ok => setTimeout(ok, 40));
      }
    }
  }, [path, folder]);
}

export async function listStored(page, folder = FOLDER) {
  return page.evaluate(async folder => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(folder);
    const names = [];
    for await (const e of dir.values()) if (e.kind === 'file') names.push(e.name);
    return names.sort();
  }, folder);
}

/* the author's pick, on every load of the page, as a real grant would persist;
   an error in the editor's own code fails the test that met it */
export async function stubFolderPicker(page) {
  page.on('pageerror', e => { throw e; });
  await page.addInitScript(folder => {
    window.showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true });
  }, FOLDER);
}

/* opens the editor on a granted folder holding exactly these files */
export async function openWith(page, files) {
  await stubFolderPicker(page);
  await page.goto('/');
  await writeStored(page, files);
  await page.click('#open-folder');
  await expect(page.locator('#gate')).toBeHidden();
  if (Object.keys(files).some(f => f.endsWith('.md'))) {
    await expect(page.locator('#editor')).not.toHaveValue('');
    /* the week's name comes with the view the text is shown in: before that
       the Markdown is still in sight and about to go */
    await expect(page.locator('#bname')).not.toHaveText(/^(No Report open)?$/);
  }
}

export const editor = page => page.locator('#editor');

/* loads the page again once nothing waits to be written, which the editor
   itself tells: until then it warns whoever leaves */
export async function reload(page) {
  await page.waitForFunction(() => dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await page.reload();
}

/* the same, with the whole Report as Markdown instead of the fields */
export async function openText(page, files) {
  await openWith(page, files);
  await showText(page);
}
export async function showText(page) {
  if (!await editor(page).isVisible()) await page.locator('#bviews button', { hasText: 'Markdown' }).click();
}
/* the same, with the open Report's records read */
export async function openBoardWith(page, files) {
  await openWith(page, files);
  await refreshBoard(page);
}

/* 2026-W51 as a real week looks: more than fifty records on Monday, commits
   that share an area, seven places with a record or two, a long Project
   name, nothing on Wednesday and a commit on Saturday */
export function denseWeek() {
  let n = 0;
  const commit = (repo, day, subject) => ({
    repo, date: `2026-12-${day}`, hash: (0x1000000 + ++n).toString(16), subject,
  });
  const many = (count, repo, day, subject) =>
    Array.from({ length: count }, (_, i) => commit(repo, day, `${subject} ${i + 1}`));
  const session = (repo, day, first) => ({ tool: 'claude', repo, dates: [`2026-12-${day}`], first });
  return {
    '2026-W51.md': `---\nweek: 51\n---\n\n${['Alpha receiver', 'Long range telemetry gateway firmware', 'Beta tooling', 'Others']
      .map(name => `## ${name} - _ days\nThis week:\n- \n\nStatus:\n- Ongoing\n\nUpcoming:\n- Field trial\n`).join('\n')}`,
    'capture.txt': '2026-12-14 @alpha 1h Bench test of the receiver\n',
    '.weekly-report/evidence/pc1.json': summaryJson('pc1', {
      commits: [
        ...many(11, 'radio', '14', 'lib: parser: handle case'),
        ...many(4, 'radio', '14', 'lib: settings: store value'),
        ...many(24, 'radio', '14', 'Rework step'),
        ...many(9, 'gateway', '14', 'drivers: uplink: retry'),
        commit('tools', '14', 'Plot the spectrum from a capture'),
        ...many(3, 'gateway', '15', 'doc: record decision'),
        commit('radio', '17', 'Release candidate 2'), commit('tools', '17', 'Add a sweep command'),
        commit('tools', '19', 'Fix the sweep on slow disks'),
      ],
      sessions: [
        session('radio', '15', '/implement'), { ...session('radio', '15', '/implement'), tool: 'omp' },
        ...['pin-map', 'adc-study', 'usb-notes', 'filter-ideas', 'scratch', 'dotfiles'].map(repo =>
          session(repo, '14', `Look into ${repo}`)),
        session('lab-inventory', '17', 'Count the spare boards'),
      ],
    }),
    '.weekly-report/associations.json': remembered({
      radio: 'Alpha receiver', gateway: 'Long range telemetry gateway firmware', tools: 'Beta tooling',
    }),
  };
}

export async function boardMenu(page, item) {
  await page.click('#bmore');
  await page.locator('#bmenu button', { hasText: item }).click();
}
/* opens another Report from the board's list of weeks */
export async function openWeek(page, week) {
  await page.click('#bname');
  await page.locator('#bweeks .bwrow', { hasText: `Week ${week}` }).locator('.bwopen').click();
  await expect(page.locator('#bname')).toHaveText(`Week ${week}`);
}
/* what the board calls a file: a Report by its weeks, anything else by name */
function titleOf(file) {
  const m = file.match(/^\d{4}-W(\d{2})(?:-(\d{2}))?\.md$/);
  return !m ? file : m[2] ? `Weeks ${Number(m[1])} & ${Number(m[2])}` : `Week ${Number(m[1])}`;
}
export const expectOpen = (page, file) => expect(page.locator('#bname')).toHaveText(titleOf(file));
/* opens any file of the folder from the list of weeks */
export async function openFile(page, file) {
  const title = titleOf(file);
  await page.click('#bname');
  await page.locator('#bweeks .bwrow').filter({ has: page.locator('b', { hasText: title }) })
    .filter({ hasNotText: 'missing' }).locator('.bwopen').click();
}
const fromWeekList = item => async page => {
  await page.click('#bname');
  await page.locator('#bweeks .bwtop button', { hasText: item }).click();
};
export const renameReport = fromWeekList('Rename');
export const newWeek = fromWeekList('New week');
/* reads the records again, from the board */
export async function refreshBoard(page) {
  await boardMenu(page, 'Refresh');
  await expect(page.locator('#status')).toHaveText(/^Evidence refreshed/);
}
/* a day's blocks as [name, time], those without hours first; a stretch of
   records says no time of its own */
export const blocks = (page, date) => page.locator(`.bcol[data-date="${date}"] .bk[data-id]`)
  .evaluateAll(all => all.map(b => [b.querySelector('.bkn').textContent, b.querySelector('.bkt')?.textContent ?? null]));
export const block = (page, day, name) => page.locator(`.bcol[data-date="2026-12-${day}"] .bk[data-id]`)
  .filter({ has: page.locator('.bkn', { hasText: name }) });
/* a field of the chosen Project's text: 'this week', 'status', 'upcoming' or,
   for text without clean sections, 'text' */
export const field = (page, role) => page.locator(`#bfields textarea[data-role="${role}"]`);
/* unfolds the chosen Project's Backlog, the field 'backlog' */
export async function openBacklog(page) {
  await page.locator('#bbacklog .bfold[aria-expanded="false"]').click();
  await expect(field(page, 'backlog')).toBeVisible();
}
/* each Project's figure on the strip */
export const strip = page => page.locator('#bstrip .bp')
  .evaluateAll(all => all.map(b => [b.querySelector('.bpn').textContent, b.querySelector('.bpd').textContent]));

/* opens every day of the chosen Project's records */
export async function openDays(page) {
  await page.locator('#brecords h3').first().waitFor({ state: 'attached' });
  const shut = page.locator('#brecords h3 .bfold[aria-expanded="false"]');
  while (await shut.count()) await shut.first().click();
}
/* a record in the chosen Project's list, and an item of its menu */
export const record = (page, text) => page.locator('#brecords .brec')
  .filter({ has: page.locator('.brt', { hasText: text }) });
export async function recordMenu(page, text, item) {
  await openDays(page);
  await record(page, text).hover();
  await record(page, text).locator('[data-more]').click();
  await page.locator('#bmenu button', { hasText: item }).click();
}
export const leaveOut = (page, text) => recordMenu(page, text, 'Leave it out');
/* looks at another Project of the strip */
export const choose = (page, name) => page.locator('#bstrip .bp')
  .filter({ has: page.locator('.bpn', { hasText: name }) }).locator('.bpw').click();

/* a row of the window that asks where records belong, and an answer in it */
export const place = (page, name) => page.locator('#placeview .place')
  .filter({ has: page.locator('.pname', { hasText: name }) });
export const answer = (page, name, to) => place(page, name).locator('.hnames button', { hasText: to }).click();

export const tile = (page, name) => page.locator('#bstrip .bp')
  .filter({ has: page.locator('.bpn', { hasText: new RegExp(`^${name}$`) }) });
export async function projectMenu(page, name, item) {
  await tile(page, name).hover();
  await tile(page, name).locator('.bpmore').click();
  await page.locator('#bmenu button', { hasText: item }).click();
}
export const preview = page => page.frameLocator('#preview');

/* places the caret after the first occurrence of text, in the Markdown */
export async function caretAfter(page, text) {
  await showText(page);
  await editor(page).evaluate((ed, text) => {
    const at = ed.value.indexOf(text) + text.length;
    ed.focus();
    ed.setSelectionRange(at, at);
  }, text);
}

/* places the caret after the first occurrence of text, in a field */
export const caretAt = (area, text) => area.evaluate((el, text) => {
  const at = el.value.indexOf(text) + text.length;
  el.focus();
  el.setSelectionRange(at, at);
}, text);

/* inserts text after the first occurrence of `after`, as one edit */
export async function insertAfter(page, after, text) {
  await showText(page);
  await editor(page).evaluate((ed, [after, text]) => {
    const at = ed.value.indexOf(after) + after.length;
    ed.focus();
    ed.setSelectionRange(at, at);
    document.execCommand('insertText', false, text);
  }, [after, text]);
}

export async function setClipboard(page, text) {
  await page.evaluate(t => navigator.clipboard.writeText(t), text);
}

export const copyEmail = page => page.keyboard.press('Control+Shift+c');

/* what Copy email actually put on the clipboard. A copy made while it is read
   ends the read with an error, so it is read again */
export async function clipboard(page) {
  return page.evaluate(async () => {
    for (;;) {
      const [item] = await navigator.clipboard.read({ unsanitized: ['text/html'] });
      const get = async type => (item.types.includes(type)
        ? (await item.getType(type)).text() : null);
      try {
        return { html: await get('text/html'), plain: await get('text/plain') };
      } catch (e) {
        if (e.name !== 'InvalidStateError') throw e;
      }
    }
  });
}

const decodeWord = v => v.replace(/=\?UTF-8\?B\?([^?]+)\?=/gi,
  (m, b64) => Buffer.from(b64, 'base64').toString('utf8'));

function parseHeaders(block) {
  const headers = {};
  for (const line of block.split('\r\n')) {
    const i = line.indexOf(':');
    if (i > 0) headers[line.slice(0, i).toLowerCase()] = line.slice(i + 1).trim();
  }
  return headers;
}

/* the Email is beside the text, unless the records are */
export async function showEmail(page) {
  if (!await page.locator('#beml').isVisible()) await page.locator('#btabs button', { hasText: 'Email' }).click();
}
export async function clickEml(page) {
  await showEmail(page);
  await page.click('#beml');
}

/* the downloaded .eml, decoded: headers, HTML body and inline parts */
export async function downloadEml(page) {
  const [dl] = await Promise.all([page.waitForEvent('download'), clickEml(page)]);
  const raw = await readFile(await dl.path(), 'utf8');
  const split = raw.indexOf('\r\n\r\n');
  const headers = parseHeaders(raw.slice(0, split));
  const boundary = headers['content-type'].match(/boundary="([^"]+)"/)[1];
  const parts = raw.slice(split + 4).split(`--${boundary}`).slice(1, -1).map(p => {
    const body = p.replace(/^\r\n/, '');
    const at = body.indexOf('\r\n\r\n');
    return { headers: parseHeaders(body.slice(0, at)), data: body.slice(at + 4).replace(/\r\n/g, '') };
  });
  const htmlPart = parts.find(p => p.headers['content-type'].startsWith('text/html'));
  return {
    name: dl.suggestedFilename(),
    subject: decodeWord(headers.subject),
    to: headers.to,
    html: Buffer.from(htmlPart.data, 'base64').toString('utf8'),
    images: parts.filter(p => p.headers['content-type'].startsWith('image/')),
  };
}

/* a DOM view of exported HTML, evaluated in the page */
export async function inspectHtml(page, html, fn, arg) {
  return page.evaluate(([html, src, arg]) => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return new Function('doc', 'arg', `return (${src})(doc, arg);`)(doc, arg);
  }, [html, fn.toString(), arg]);
}
