/*
 * plans: a Report and a Backlog with planned work, for the specs that follow
 * lines of text from one to the other.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { field, openBacklog, openWith, projectMenu, readStored } from './helpers.js';

export const report = ({ week = 51, upcoming = '- Field test:\n    - Book the range\n- Write the driver\n    - with DMA\n' } = {}) =>
  `---\nweek: ${week}\n---\n\n## Alpha receiver - _ days\nThis week:\n- Bench work\n\nStatus:\n- Ongoing\n\nUpcoming:\n${upcoming}
## Others - _ days\n- Weekly meeting\n`;
export const PLANNED = '- Field test:\n    - Charge the batteries\n    - Pack the masts\n- Second prototype';
export const plan = (text = PLANNED) => `## Alpha receiver\n\n${text}\n\n## Others\n\n- Order shelves\n`;
export const REPORT = '2026-W51.md';
export const FILES = { [REPORT]: report(), 'backlog.md': plan() };
export const status = page => page.locator('#status');
export const upcoming = page => field(page, 'upcoming');
export const backlog = page => field(page, 'backlog');
export const ways = (page, role) => page.locator(`.bfa:has(textarea[data-role="${role}"]) button`);
/* a button beside a line, found by what it does and the line's words */
export const beside = (page, role, does, text) =>
  page.locator(`.bfa:has(textarea[data-role="${role}"]) button[aria-label^="${does}"][aria-label$=": ${text}"]`);
export const putOff = (page, text) => beside(page, 'upcoming', 'Put it off', text).click();
export const moveUp = (page, text) => beside(page, 'backlog', 'Move it up', text).click();
export const finish = (page, role, text) => beside(page, role, 'Finished', text).click();
/* both files, once nothing waits to be written */
export async function files(page) {
  await page.waitForFunction(() => dispatchEvent(new Event('beforeunload', { cancelable: true })));
  return [await readStored(page, REPORT), await readStored(page, 'backlog.md')];
}
export async function open(page, more = {}) {
  await openWith(page, { ...FILES, ...more });
  await openBacklog(page);
}
/* the folder refuses to write one file until told otherwise */
export const refuse = (page, name) => page.evaluate(name => {
  const original = window.realWritable ??= FileSystemFileHandle.prototype.createWritable;
  FileSystemFileHandle.prototype.createWritable = async function (...args) {
    if (this.name === name) throw new Error('the disk is full');
    return original.apply(this, args);
  };
}, name);

export const rename = async (page, from, to) => {
  await projectMenu(page, from, 'Rename');
  await page.keyboard.press('Control+a');
  await page.keyboard.type(to);
  await page.keyboard.press('Enter');
};
