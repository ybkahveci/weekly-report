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

/* what renames a Project's headings and what gives each its old name back,
   both from the file's text to its new one; file: the text it starts from */
function headingsRenamed(file, who, name) {
  const renamed = (text, nameFor) => {
    const { lines, sections } = splitSections(text);
    for (const s of sections) {
      const old = headingName(s);
      lines[s.start] = lines[s.start].replace(old, () => nameFor(old) ?? old);
    }
    return lines.join('\n');
  };
  const same = heading => normKey(heading) === normKey(name);
  const before = splitSections(file).sections.map(headingName).filter(h => who.owns(h) || same(h));
  return {
    edit: text => renamed(text, heading => (who.owns(heading) ? name : null)),
    back: text => {
      const names = [...before];
      /* with one more or less, which is which is a guess */
      if (splitSections(text).sections.filter(s => same(headingName(s))).length !== names.length) {
        throw new Error(`the headings of ${name} in ${BACKLOG_FILE} have changed since`);
      }
      return renamed(text, heading => (same(heading) ? names.shift() : null));
    },
  };
}

/* the Projects with entries that are none of names: [{project, entries}] */
function waitingProjects(file, names, canonical) {
  const { lines, sections } = splitSections(file.replace(/\r\n?/g, '\n'));
  const waiting = new Map();
  for (const s of sections) {
    const project = backlogOwner(headingName(s), names, canonical);
    if (!project || names.includes(project)) continue;
    const known = waiting.get(normKey(project)) ?? { project, entries: 0 };
    known.entries += countEntries(lines.slice(...sectionBody(lines, s)).join('\n'));
    waiting.set(normKey(project), known);
  }
  return [...waiting.values()].filter(w => w.entries);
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

function countEntries(text) {
  const items = planItems(text);
  return items.filter(i => isEntry(items, i)).length;
}

/* --------------------------------------------------------------- moving one */

const lineText = line => line.replace(BULLET_RE, '').trim();
const headingKey = lines => lines.map(l => lineText(l).toLowerCase()).join('\n');

/* the lines by so many columns further in, or out when negative */
const shifted = (lines, by) => lines.map(line => {
  if (!by || !line.trim()) return line;
  const lead = expandTabs(line.match(/^\s*/)[0]);
  return (by > 0 ? ' '.repeat(by) + lead : lead.slice(-by)) + line.trimStart();
});

/* an item as it moves: {headings: the lines of each one it is nested under,
   outermost first; block: its own lines and all nested under it; start} */
function movable(lines, item) {
  const headings = [];
  for (let p = item.parent; p; p = p.parent) headings.unshift(shifted(lines.slice(p.start, p.own), -p.indent));
  return { headings, block: shifted(lines.slice(item.start, item.end), -item.indent), start: item.start };
}

/* what moves with the line at an index, or undefined where nothing is written */
function planLine(text, at) {
  const item = planItems(text).find(i => !i.empty && i.start <= at && at < i.own);
  return item && movable(text.split('\n'), item);
}

function movableEntries(text) {
  const items = planItems(text);
  return items.filter(i => isEntry(items, i)).map(i => movable(text.split('\n'), i));
}

/* a line with others under it is a heading: those move, one by one, so that
   they join the same heading where they go */
const partsOf = ({ headings, block, start }) => movableEntries(block.join('\n')).map(part =>
  ({ headings: [...headings, ...part.headings], block: part.block, start: start + part.start }));

/* an item's own lines and those of its headings, to find it again */
const itemKey = (lines, item) =>
  [...movable(lines, item).headings, lines.slice(item.start, item.own)].map(headingKey).join('\n\n');
const entryKeys = text => {
  const items = planItems(text);
  return items.filter(i => isEntry(items, i)).map(i => itemKey(text.split('\n'), i));
};

/* the text without a line, and without the headings that lose their last one,
   except those that were entries before: their keys; null when the line is
   not in it */
function takeLine(text, line, entries = []) {
  const lines = text.split('\n');
  const items = planItems(text);
  const written = expandTabs(line.block.join('\n'));
  const same = items.filter(i => {
    if (i.empty) return false;
    const { headings, block } = movable(lines, i);
    return expandTabs(block.join('\n')) === written && headings.length === line.headings.length &&
      headings.every((h, k) => headingKey(h) === headingKey(line.headings[k]));
  });
  let gone = same.find(i => i.start === line.start) ?? same.at(-1);
  if (!gone) return null;
  const alone = i => nestedUnder(items, i.parent).every(other => other === i || other.empty);
  while (gone.parent && alone(gone) && !entries.includes(itemKey(lines, gone.parent))) gone = gone.parent;
  const { start } = gone;
  lines.splice(start, gone.end - start);
  /* the blank lines around it become one, or none at an end */
  while (lines.length > start && !lines[start].trim() && !lines[start - 1]?.trim()) lines.splice(start, 1);
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  return lines.join('\n');
}

/* the text with a line at the end of its group: under the headings it has
   there already, below new ones for the rest */
function putLine(text, { headings, block }) {
  const lines = text.trim() ? text.split('\n') : [];
  const items = planItems(text);
  let group = null;
  let missing = headings;
  while (missing.length) {
    const next = nestedUnder(items, group).find(i =>
      !i.empty && headingKey(lines.slice(i.start, i.own)) === headingKey(missing[0]));
    if (!next) break;
    [group, missing] = [next, missing.slice(1)];
  }
  const beside = nestedUnder(items, group);
  /* the first can be indented further than the rest, the last cannot */
  const indent = beside.at(-1)?.indent ?? (group ? group.indent + INDENT.length : 0);
  const end = group ? group.end : lines.findLastIndex(l => l.trim()) + 1;
  /* empty bullets at the end were waiting for it */
  const start = beside[beside.findLastIndex(i => !i.empty) + 1]?.start ?? end;
  lines.splice(start, end - start,
    ...[...missing, block].flatMap((part, depth) => shifted(part, indent + depth * INDENT.length)));
  return lines.join('\n');
}

/* a line without a bullet would read as part of the one above it */
const bulletFirst = ([first, ...rest]) =>
  [BULLET_RE.test(first) || FENCE_RE.test(first) ? first : `- ${first}`, ...rest];
/* what was finished joins the week's bullets, whatever its own was */
const workBullet = ({ block: [first, ...rest] }) => [FENCE_RE.test(first) ? first : `- ${lineText(first)}`, ...rest];
/* in a Report a line such as "Status: waits" starts a section, unless it is a
   bullet */
function withoutLabels(lines) {
  let fence = false;
  return lines.map(line => {
    if (FENCE_RE.test(line)) fence = !fence;
    return fence || LIST_RE.test(line) || !LABEL_RE.test(line.trim()) ? line : line.replace(/\S/, first => `- ${first}`);
  });
}
const bulleted = ({ headings, block }) => ({ headings: headings.map(bulletFirst), block: bulletFirst(block) });
