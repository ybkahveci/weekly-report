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

/* the author's pick, on every load of the page, as a real grant would persist */
export async function stubFolderPicker(page) {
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
  }
}

export const editor = page => page.locator('#editor');

/* the Evidence pane in the Email preview's place */
export async function openEvidence(page) {
  await page.click('#evidence');
  await expect(page.locator('#evpane')).toBeVisible();
  await expect(page.locator('#preview')).toBeHidden();
}

/* the click itself replaces the status, so a finished earlier Refresh
   never passes for this one */
export async function refreshEvidence(page) {
  await page.click('#ev-refresh');
  await expect(page.locator('#status')).toHaveText(/^Evidence refreshed/);
}
/* the week board, with the open Report's Evidence read */
export async function openBoard(page) {
  await page.click('#layout');
  await expect(page.locator('#board')).toBeVisible();
}
export async function openBoardWith(page, files) {
  await openWith(page, files);
  await openEvidence(page);
  await refreshEvidence(page);
  await openBoard(page);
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
/* reads the records again, from the board */
export async function refreshBoard(page) {
  await boardMenu(page, 'Refresh');
  await expect(page.locator('#status')).toHaveText(/^Evidence refreshed/);
}
/* a day's blocks as [name, time], top to bottom */
export const blocks = (page, date) => page.locator(`.bcol[data-date="${date}"] .bk`)
  .evaluateAll(all => all.map(b => [b.querySelector('.bkn').textContent, b.querySelector('.bkt').textContent]));
export const block = (page, day, name) => page.locator(`.bcol[data-date="2026-12-${day}"] .bk`)
  .filter({ has: page.locator('.bkn', { hasText: name }) });
/* a field of the chosen Project's text: 'this week', 'status', 'upcoming' or,
   for text without clean sections, 'text' */
export const field = (page, role) => page.locator(`#bfields textarea[data-role="${role}"]`);
/* each Project's figure on the strip */
export const strip = page => page.locator('#bstrip .bp')
  .evaluateAll(all => all.map(b => [b.querySelector('.bpn').textContent, b.querySelector('.bpd').textContent]));

export const preview = page => page.frameLocator('#preview');

/* places the caret after the first occurrence of text */
export async function caretAfter(page, text) {
  await editor(page).evaluate((ed, text) => {
    const at = ed.value.indexOf(text) + text.length;
    ed.focus();
    ed.setSelectionRange(at, at);
  }, text);
}

/* inserts text after the first occurrence of `after`, as one edit */
export async function insertAfter(page, after, text) {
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

/* what Copy email actually put on the clipboard */
export async function clipboard(page) {
  return page.evaluate(async () => {
    const [item] = await navigator.clipboard.read({ unsanitized: ['text/html'] });
    const get = async type => (item.types.includes(type)
      ? (await item.getType(type)).text() : null);
    return { html: await get('text/html'), plain: await get('text/plain') };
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

/* the downloaded .eml, decoded: headers, HTML body and inline parts */
export async function downloadEml(page, button = '#eml') {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click(button)]);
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
