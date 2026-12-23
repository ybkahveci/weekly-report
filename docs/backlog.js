/*
 * backlog: the author's planned work by Project, as the text of one file.
 *
 * Pure functions over text: which lines of the file are whose, and which
 * line is nested under which. A line belongs to the nearest one above it
 * that is indented less, as the author sees it, whatever a Markdown reader
 * would make of the exact number of spaces. The editor owns the file, the
 * Report and the page.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

const BACKLOG_FILE = 'backlog.md';

/* ------------------------------------------------------------ the sections */

/* the Project a heading stands for: one of names, or the name itself when no
   Project has it. canonical: what History calls a name today */
function backlogOwner(heading, names, canonical) {
  const named = name => names.find(n => normKey(n) === normKey(name));
  const today = canonical(heading);
  return named(heading) ?? named(today) ?? today;
}

const headingName = section => parseHeading(section.name).name;

/* the lines of a section without the blank ones around them: [first, past
   the last], both the section's end when there is none */
function sectionBody(lines, { start, end }) {
  let [first, last] = [start + 1, end];
  while (first < last && !lines[first].trim()) first++;
  while (last > first && !lines[last - 1].trim()) last--;
  return [first, last];
}

/* who: {project, owns(heading's name)}; two headings of one Project read as
   one text */
function backlogText(file, who) {
  const { lines, sections } = splitSections(file.replace(/\r\n?/g, '\n'));
  return sections.filter(s => who.owns(headingName(s)))
    .map(s => lines.slice(...sectionBody(lines, s)).join('\n')).filter(Boolean).join('\n');
}

/* the file with a Project's text replaced; every other byte stays */
function withBacklogText(file, who, text) {
  if (backlogText(file, who) === text) return file;
  const eol = file.includes('\r\n') ? '\r\n' : '\n';
  const { lines, sections } = splitSections(file);
  const own = sections.filter(s => who.owns(headingName(s)));
  if (!own.length) {
    if (lines.filter(l => FENCE_RE.test(l)).length % 2) {
      throw new Error(`a code block in ${BACKLOG_FILE} is not closed`);
    }
    const gap = !file || /\n\r?\n$/.test(file) ? '' : file.endsWith('\n') ? eol : eol + eol;
    return file + gap + [`## ${who.project}`, '', ...text.split('\n'), ''].join(eol);
  }
  for (const s of own.slice(1).reverse()) lines.splice(s.start, s.end - s.start);
  const [section] = own;
  const [first, last] = sectionBody(lines, section);
  const cr = eol === '\n' ? '' : '\r';
  const put = text ? text.split('\n').map(l => l + cr) : [];
  if (first < last && put.length) lines.splice(first, last - first, ...put);
  else {
    const blank = section.end < lines.length ? cr : '';
    lines.splice(section.start + 1, section.end - section.start - 1,
      ...(put.length ? [cr, ...put] : []), blank);
  }
  return lines.join('\n').replace(/\r$/, '');
}

/* ---------------------------------------------------------------- the lines */

const BULLET_RE = /^\s*(?:[-*+]|\d+[.)])(?:\s|$)/;
const columns = line => expandTabs(line.match(/^\s*/)[0]).length;

/* the entries and headings of a text: [{start, own (past its own lines), end
   (past those nested under it), indent, parent, empty}]. An indented line
   without a bullet and a code block go with the line above them */
function planItems(text) {
  const items = [];
  let above = [];
  let fence = false;
  text.split('\n').forEach((line, i) => {
    const last = items.at(-1);
    const inside = fence;
    if (FENCE_RE.test(line)) fence = !fence;
    if (!inside && !line.trim()) return;
    const indent = columns(line);
    if (inside || (last && indent > last.indent && !BULLET_RE.test(line))) last.own = i + 1;
    else {
      above = above.filter(p => p.indent < indent);
      items.push({ start: i, own: i + 1, indent, parent: above.at(-1) ?? null, empty: true });
      above.push(items.at(-1));
    }
    for (const p of above) {
      p.end = i + 1;
      p.empty &&= isEmptyItem(line);
    }
  });
  return items;
}

const nestedUnder = (items, item) => items.filter(i => i.parent === item);
const isEntry = (items, item) => !item.empty && nestedUnder(items, item).every(i => i.empty);

/* headings and empty bullets are no entries */
function countEntries(text) {
  const items = planItems(text);
  return items.filter(i => isEntry(items, i)).length;
}
