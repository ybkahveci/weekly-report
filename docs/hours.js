/*
 * hours: the days of the week board by the clock.
 *
 * Draws what has a clock time at its hours and the rest above them, and
 * turns a click or a drag there into Capture entries. An entry is its line
 * in the Capture file and nothing else: each change rewrites that line and is
 * one step of the board, so nothing here outlasts the form.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

/* pixels an hour is tall, so a quarter hour still holds its words */
const HOUR = 52;
const MORNING = 7.75 * 60;

/* a draft is an entry in the form or under the pointer: {record, date, start,
   end, minutes, project, text, link}, without a start while it has none.
   record: the Capture entry it changes, or null; link: whether its words go
   into This week. In the form also was: the draft as it came; plain: words
   that stand as they are, whatever they look like; typed: what the hint and
   the time among the words changed, {now, before}; counted: the time set for
   the Project that it stands for, {date, project, minutes}.
   draft: the open one; leaving: one on its way to the file; slot: what a
   click would add; drag: what the pointer holds; earlier: the entries of the
   whole Capture file, to suggest from; swallow: the click only left the form;
   shown: the week scrolled to its first work; today and dates: what is drawn;
   waiting: the entries that steps still to come are about, see waitFor() */
const hr = {
  draft: null, leaving: null, slot: null, drag: null, earlier: [], swallow: false, shown: null, today: null, dates: [],
  waiting: new Set(),
};

const icon = path => `<svg viewBox="0 0 16 16" aria-hidden="true">${path}</svg>`;
const ICONS = {
  play: icon('<path class="full" d="M4.5 2.5v11l9-5.5z"/>'), stop: icon('<rect class="full" x="3.5" y="3.5" width="9" height="9" rx="1"/>'),
  plus: icon('<path d="M8 3v10M3 8h10"/>'), bin: icon('<path d="M3 4.5h10M6.5 4V2.5h3V4M4.5 4.5l.6 9h5.8l.6-9"/>'),
};

const minuteNow = () => new Date().getHours() * 60 + new Date().getMinutes();
const isNote = r => r.kind === 'capture' && r.minutes != null;
const noteId = r => `${r.date}|e|${r.id}`;
/* the Capture entry a block stands for, if it is one */
const noteOf = id => (id?.split('|')[1] === 'e' ? recordById(id.split('|').slice(2).join('|')) : undefined);
/* a block's minutes in its entries, and what it has beside them */
const notedMinutes = b => b.records.filter(isNote).reduce((s, r) => s + r.minutes, 0);
const restMinutes = b => (b.leave ? b.minutes : b.minutes - (b.set ? notedMinutes(b) : b.timed));
const projectNames = () => heads().filter(h => h.state !== 'malformed').map(h => h.name);
const chosenName = () => heads()[bd.at]?.name;

/* ----------------------------------------------------------------- the day */

/* one day of boardDates by the clock: {chips, items}. Items have hours: the
   entries, and the stretches in which other records follow one another.
   Chips have none: entries without them, leave, time the author set, and
   records nobody knows the hours of. Both are {id, block, project, text,
   minutes, sure}, an entry with its record, a stretch with its run */
function dayByClock(c) {
  const chips = [];
  const items = [];
  for (const b of c.blocks) {
    const apart = b.leave || b.id === 'few';
    const notes = apart ? [] : b.records.filter(isNote);
    for (const r of notes) {
      const note = {
        id: b.project ? noteId(r) : b.id, block: b, project: b.project, record: r, text: r.text, minutes: r.minutes, sure: true,
      };
      if (r.start == null) chips.push(note);
      else items.push({ ...note, start: r.start, end: r.end });
    }
    const minutes = restMinutes(b);
    const runs = apart || b.set ? [] : workRuns(b.records);
    /* a weekday can be full without it, a day off has nothing to give it */
    const asks = asksTime(b) || Boolean(b.project && minutes < 0.5 && runs.length && !dayLength(c.date));
    if (minutes < 0.5 && !asks && (b.project || notes.length)) continue;
    const rest = { id: b.id, block: b, project: b.project, text: '', minutes, sure: Boolean(b.set || b.leave), asks };
    if (!runs.length) chips.push(rest);
    for (const run of runs) items.push({ ...rest, run, text: runText(run), start: run.start, end: run.end });
  }
  return { chips, items: inLanes(besideEntries(items)) };
}

const runRecords = run => [...new Set(run.marks.map(m => m.record))];
/* what a stretch was about, in its records' own words */
function runText(run) {
  const [{ label, records }] = gist(runRecords(run));
  return label ?? records[0].text;
}

/* a stretch shows where no entry has the time; what only entries cover stays
   whole and gets a lane beside them */
function besideEntries(items) {
  const entries = items.filter(i => i.record).sort((a, b) => a.start - b.start);
  const cut = items.filter(i => i.run).flatMap(item => {
    const parts = [];
    let from = item.start;
    for (const e of [...entries.filter(e => e.start < item.end && e.end > item.start), { start: item.end, end: item.end }]) {
      if (e.start - from >= 2 * STEP) parts.push({ ...item, start: from, end: e.start });
      from = Math.max(from, e.end);
    }
    return parts.length ? parts : [item];
  });
  return [...entries, ...cut];
}

/* what overlaps shares the width: each item with its lane and how many */
function inLanes(items) {
  let group = [];
  let until = -1;
  const close = () => {
    const of = Math.max(0, ...group.map(i => i.lane)) + 1;
    for (const i of group) i.of = of;
    group = [];
  };
  const sorted = items.map(i => ({ ...i })).sort((a, b) => a.start - b.start || b.end - a.end);
  for (const item of sorted) {
    if (item.start >= until) close();
    item.lane = 0;
    while (group.some(i => i.lane === item.lane && i.end > item.start)) item.lane++;
    group.push(item);
    until = Math.max(until, item.end);
  }
  close();
  return sorted;
}

/* ----------------------------------------------------------------- drawing */

const tint = (project, colors) => (project && project in colors ? `--t:var(--c${colors[project] + 1})` : '');
const sorts = records => {
  const kinds = new Set(records.map(r => r.kind));
  const places = new Set(records.map(r => r.repo));
  return plural(records.length, kinds.size === 1 ? [...kinds][0] : 'record') + (places.size === 1 ? ` in ${[...places][0]}` : '');
};

/* of a Project's stretches in a day only the chosen one, if one was */
const isOn = i => i.id === bd.sel && (bd.run?.id !== i.id || bd.run.start === i.start);
const runStart = block => (block?.matches('.run') ? Number(block.dataset.from) : null);

/* a block at its hours. The words fill what its height leaves them */
function itemHtml(i, colors) {
  const { record, run, block } = i;
  const on = isOn(i);
  const height = (i.end - i.start) * HOUR / 60 - 1;
  const low = height < 36;
  const span = `${clockText(i.start)}–${clockText(i.end)}`;
  const asks = Boolean(run && i.asks);
  const words = record ? i.text : i.project ? `≈ ${i.text}` : placeName(block);
  const small = record ? `<span class="bkc">${low ? clockText(i.start) : span}</span><span class="bkt">${durationText(i.minutes)}</span>`
    : `<span class="bkc">${esc(sorts(runRecords(run)))}</span>`;
  const title = [record ? i.text : runRecords(run).map(r => r.text).join('\n'), `${span}, ${i.project ?? 'no Project yet'}`,
    asks ? 'It does not count yet: click it to say how long it was' : ''].filter(Boolean).join('\n');
  const cls = ['bk', record ? 'sure entry' : 'run', i.project ? '' : 'raw', low ? 'low' : '', height < 20 ? 'tiny' : '',
    asks ? 'asks' : '', on ? 'on' : ''].filter(Boolean).join(' ');
  const lines = Math.max(1, Math.floor((height - (height >= 58 ? 40 : 24)) / 16));
  return `<div class="${cls}" data-id="${esc(i.id)}" data-from="${i.start}" style="--s:${i.start};--e:${i.end - i.start};` +
    `--l:${i.lane / i.of};--w:${1 / i.of};--lines:${lines};${tint(i.project, colors)}">` +
    `<button class="bhit" aria-pressed="${on}" title="${esc(title)}"><span class="bkl">${esc(words)}</span>` +
    `<span class="bks">${small}</span><span class="bkn">${esc(i.project ?? placeName(block))}</span></button>` +
    (!i.project ? '' : record
      ? `<i class="bedge a"></i><i class="bedge z"></i><button class="btool" data-again title="Start the timer on this">${ICONS.play}</button>`
      : `<button class="btool" data-keep title="Keep it as it is">${ICONS.plus}</button>`) + '</div>';
}

/* a block without hours, one line above them */
function chipHtml(i, colors) {
  const { record, block: b } = i;
  const asks = !record && i.asks;
  const time = !i.minutes ? '' : i.sure ? durationText(i.minutes) : aboutText(i.minutes);
  const name = b.leave ?? b.project ?? placeName(b);
  const words = record ? (i.project ? esc(i.text) : '')
    : b.leave ? `<i>counts under ${esc(b.project ?? 'no Project')}</i>`
      : esc(gistLine({ ...b, records: b.records.filter(r => !isNote(r)) }));
  const title = [record || !b.project ? '' : name, record ? i.text : b.records.map(r => r.text).join('\n'),
    b.leave ? '' : record || b.project ? 'Drag it to its hours, or onto a Project below' : 'Drag it onto a Project below'].filter(Boolean).join('\n');
  const cls = ['bk', 'chip', b.project || record?.project ? '' : 'raw', record ? 'entry' : '', b.leave ? 'away' : i.sure ? 'sure' : '',
    asks ? 'asks' : '', i.id === bd.sel ? 'on' : ''].filter(Boolean).join(' ');
  return `<div class="${cls}" data-id="${esc(i.id)}" style="${tint(b.project, colors)}">` +
    `<button class="bhit" aria-pressed="${i.id === bd.sel}" title="${esc(title)}"><span class="bkt">${time}</span>` +
    `<span class="bkn">${esc(name)}</span>${words && `<span class="bkl">${words}</span>`}</button>` +
    (asks ? `<div class="bask"><span>How long was it?</span>${ANSWERS.map(m =>
      `<button data-took="${m}">${durationText(m)}</button>`).join('')}</div>` : '') + '</div>';
}

const DAY_LENGTHS = [480, 360, 240, 120];

/* a day's figures: what is sure, how long the day was, and what is left to
   say about it, which a click answers */
function headHtml(c, view, colors) {
  const { label, weekday } = workDay(c.date);
  const [name, number] = label.split(' ');
  const late = c.date > today();
  const length = dayLength(c.date);
  const lengths = [...new Set([...DAY_LENGTHS, length])].sort((a, b) => b - a);
  const over = weekday && c.minutes > length + 0.5;
  const sure = c.blocks.reduce((s, b) => s + (b.leave || b.set ? b.minutes : b.timed), 0);
  const runs = view.items.filter(i => i.run && i.project).reduce((s, i) => s + i.end - i.start, 0);
  const empty = late ? 0 : emptyMinutes(c);
  const parts = [...c.blocks.map(b => [b.project, b.leave || b.set ? b.minutes : b.timed, '']),
    ...c.blocks.filter(b => !b.leave && !b.set).map(b => [b.project, b.minutes - b.timed, 'about'])].filter(([, m]) => m > 0.5);
  return `<header><h2><span>${name} <b>${number}</b></span>` +
    (over ? `<span class="bover" title="More than the day's ${durationText(length)}">${durationText(c.minutes)}</span>`
      : `<span class="bsum" title="Recorded or set by you">${sure >= 1 ? durationText(sure) : ''}</span>`) +
    (weekday && !(late && !c.minutes)
      ? `<select title="How long you worked that day" aria-label="Working time on ${label}">${lengths.map(m =>
        `<option value="${m}"${m === length ? ' selected' : ''}>${m ? `of ${durationText(m)}` : 'off'}</option>`).join('')}</select>` : '') +
    '<span class="grow"></span>' +
    (runs ? `<button class="bkeep" data-keepday title="Keep the day's estimates as entries, at the hours they show">` +
      `${ICONS.plus}${aboutText(runs)}</button>` : '') +
    (empty >= STEP ? `<button class="bfree${bd.free.includes(c.date) ? ' on' : ''}" data-free="${c.date}" ` +
      `title="What was it? Leave, or work whose hours do not matter">${durationText(empty)} empty</button>` : '') + '</h2>' +
    `<div class="bmeter">${parts.map(([project, m, cls]) => `<i class="${cls}" style="width:${100 * m / Math.max(length, c.minutes)}%;` +
      `${tint(project, colors)}"></i>`).join('')}</div>` +
    `<div class="bstack">${view.chips.map(i => chipHtml(i, colors)).join('')}</div></header>`;
}

function columnHtml(c, colors, here) {
  const view = dayByClock(c);
  const late = c.date > today();
  const marks = c.blocks.flatMap(b => b.records.flatMap(r => (r.times ?? []).map(at => ({ at, r, project: b.project }))));
  return `<section class="bcol${late || !workDay(c.date).weekday ? ' we' : ''}${late ? ' late' : ''}${c.date === today() ? ' today' : ''}` +
    `${here ? ' here' : ''}" data-date="${c.date}">${headHtml(c, view, colors)}<div class="bhours">` +
    (late && !c.minutes ? `<button class="bfree late${bd.free.includes(c.date) ? ' on' : ''}" data-free="${c.date}">Still to come` +
      '<small>leave planned?</small></button>' : '') +
    marks.map(({ at, r, project }) => `<i class="bmark" style="--s:${at};${tint(project, colors)}" ` +
      `title="${esc(`${clockText(at)} ${r.repo}\n${r.text}`)}"></i>`).join('') +
    view.items.map(i => itemHtml(i, colors)).join('') +
    (c.date === today() ? '<i class="bnow"></i>' : '') + '</div></section>';
}

/* a weekend day without work, folded until it is needed */
const shutHtml = date => {
  const [name, number] = workDay(date).label.split(' ');
  return `<button class="bshut" data-shut title="Show the weekend"><span>${name}</span><b>${number}</b></button>`;
};

const hoursHtml = withNow => `<div class="bgut"><header></header><div class="bhours">${Array.from({ length: 23 }, (_, h) =>
  `<span style="--s:${60 * (h + 1)}">${clockText(60 * (h + 1))}</span>`).join('')}${withNow ? '<b class="bnowtag"></b>' : ''}</div></div>`;

/* a day is as wide as it has something to say; a narrow window shows one */
function columnWidth(c) {
  if (c.date > today() && !c.minutes) return 'minmax(74px, .42fr)';
  return `minmax(0, ${workDay(c.date).weekday ? 1 : 0.78}fr)`;
}

/* dates: the days of the week on show, as boardDates has them */
function renderWeek(dates, colors) {
  hr.dates = dates;
  const isOpen = c => workDay(c.date).weekday || c.blocks.length || bd.weekend;
  const open = dates.filter(isOpen);
  if (!open.some(c => c.date === bd.day)) {
    bd.day = (open.find(c => c.date === today()) ?? open.find(c => c.blocks.length) ?? open[0]).date;
  }
  $('bweek').style.setProperty('--hour', `${HOUR}px`);
  $('bweek').style.gridTemplateColumns = `46px ${dates.map(c => (isOpen(c) ? columnWidth(c) : '34px')).join(' ')}`;
  draw($('bweek'), hoursHtml(dates.some(c => c.date === today())) +
    dates.map(c => (isOpen(c) ? columnHtml(c, colors, c.date === bd.day) : shutHtml(c.date))).join(''));
  draw($('bdays'), dates.map(c => `<button data-day="${c.date}" class="${c.date === bd.day ? 'on' : ''}">${
    workDay(c.date).label.split(' ').slice(0, 2).join(' ')}</button>`).join(''));
}

/* once the week is on the page: the hours the work began at, or later ones
   that have the time now in sight, or the block just chosen, and what is not part of the drawing */
function settleWeek(dates, chose) {
  const week = $('bweek');
  hr.today = today();
  placeDraft();
  tick();
  if (week.hidden) return;
  const head = week.querySelector('.bcol header').offsetHeight;
  week.style.scrollPaddingTop = `${head + 4}px`;
  const key = `${state.current}|${bd.week}`;
  if (hr.shown !== key) {
    hr.shown = key;
    const starts = dates.flatMap(c => dayByClock(c).items.map(i => i.start - 2 * STEP));
    const first = Math.min(MORNING, ...starts) * HOUR / 60;
    const now = dates.some(c => c.date === today()) ? (minuteNow() + 3 * STEP) * HOUR / 60 - week.clientHeight + head : 0;
    week.scrollTop = Math.max(first, now);
  }
  if (chose) week.querySelector('.bhours .bk.on')?.scrollIntoView({ block: 'nearest' });
}

/* the line of the time now, which moves by itself, over the hour it would hide */
function tick() {
  const now = minuteNow();
  $('bweek').style.setProperty('--now', now);
  const tag = $('bweek').querySelector('.bnowtag');
  if (tag) tag.textContent = clockText(now);
  for (const hour of $('bweek').querySelectorAll('.bgut span')) {
    hour.hidden = Boolean(tag) && Math.abs(hour.style.getPropertyValue('--s') - now) * HOUR / 60 < 18;
  }
}

/* the draft, or what a click would add, over the day it is on. It is apart
   from the drawing, so the board stays as it is while the pointer moves */
const ghostEl = document.createElement('div');
const blockOf = record => $('bweek').querySelector(`.bk[data-id="${CSS.escape(noteId(record))}"]`);
function placeDraft() {
  const d = hr.draft ?? hr.leaving ?? hr.slot;
  for (const el of $('bweek').querySelectorAll('.bk.gone')) el.classList.remove('gone');
  if (d?.record && d.start != null) blockOf(d.record)?.classList.add('gone');
  const day = d?.start != null && $('bweek').querySelector(`.bcol[data-date="${d.date}"] .bhours`);
  if (!day) {
    ghostEl.remove();
    return;
  }
  if (d === hr.slot) {
    ghostEl.className = 'bk slot';
    ghostEl.innerHTML = `<span class="bkc">+ ${clockText(d.start)}–${clockText(d.end)}</span>`;
    ghostEl.style.cssText = `--s:${d.start};--e:${d.end - d.start};--l:0;--w:1`;
  } else {
    const box = document.createElement('div');
    box.innerHTML = itemHtml({
      id: '', project: d.project, record: d.record ?? {}, text: d.text || 'New entry', minutes: d.end - d.start,
      start: d.start, end: d.end, lane: 0, of: 1,
    }, projectColors(projectNames()));
    ghostEl.className = `${box.firstChild.className} draft${hr.drag ? ' drag' : ''}`;
    ghostEl.style.cssText = box.firstChild.style.cssText;
    ghostEl.innerHTML = box.firstChild.innerHTML;
    ghostEl.querySelector('.btool')?.remove();
  }
  if (ghostEl.parentNode !== day) day.append(ghostEl);
}

/* ------------------------------------------------------------- the entries */

/* an entry as its line in the Capture file. The author's own spelling of the
   Project stays while the entry does; mark: {project, hint} */
function noteLine({ date, start, end, minutes, project, text, mark }) {
  const hint = mark?.project === project ? mark.hint : hintKey(project);
  return [date, start == null ? '' : `${clockText(start)}-${clockText(end)}`, hint && `@${hint}`,
    start == null && minutes != null ? durationText(minutes) : '', text].join(' ').trim().split(/\s+/).join(' ');
}

function noteFrom(record) {
  const { date, start = null, end = null, minutes, text, hint } = record;
  const project = placedEvidence().find(p => p.record.id === record.id)?.project ?? chosenName();
  return {
    record, date, start, end, minutes, project, text, link: record.id in ev.snapshot.decisions.links,
    mark: hint && { project, hint },
  };
}

/* one step over Capture entries, true once it is in the file. items:
   [{record, next}], a draft without its record for a new entry and a record
   without its next for one to take out, or a function that tells them once
   the steps before are done. timer: the running timer they end. What is dated
   outside the open Report goes to the file alone: the Report of its own week
   reads it there */
function takeNotes(label, items, { failed = 'Not written', timer = null } = {}) {
  const file = state.current;
  const late = typeof items === 'function';
  return inOrder(failed, () => (late && !sameReport(file) ? false : writeNotes(label, late ? items() : items, timer)));
}
/* act() once the steps before are done; false when it fails */
function inOrder(failed, act) {
  if (!canDecide()) return Promise.resolve(false);
  const run = moving.then(act).catch(e => {
    setStatus(`${failed}: ${e.message}`);
    return false;
  }).finally(() => {
    hr.leaving = null;
    placeDraft();
  });
  moving = run;
  return run;
}
async function writeNotes(label, all, timer = null) {
  const file = state.current;
  if (!all.length) return true;
  const pairs = all.map(({ record, next }) => [record ? captureLine(record) : null, next ? noteLine(next) : null]);
  /* first, as a timer that outlives its entry would make a second one */
  if (timer) await endTimer(timer);
  const { done, entries } = await changeCapture(pairs).catch(async e => {
    if (timer) await runOn(timer);
    throw e;
  });
  try {
    if (!sameReport(file)) return true;
    const inside = new Set(periodDays(file));
    const mine = all.map((item, i) => [item, entries[i]]).filter(([{ record, next }]) => inside.has((record ?? next).date));
    await takeStep(label, d => mine.forEach(([item, entry]) => applyNote(d, item, entry)), null, {
      capture: done, timer: timer && { from: null, to: timer }, held: true,
    });
    if (!mine.length) setStatus(`Kept in ${CAPTURE_FILE}: the Report of that week reads it on a Refresh`);
  } catch (e) {
    setStatus(`Kept in ${CAPTURE_FILE}, but not shown: Refresh reads it: ${e.message}`);
  }
  return true;
}

/* the entry a step is about, {id}, while others are before it: those can
   change its line, and with it the id */
function waitFor(id) {
  const of = { id };
  hr.waiting.add(of);
  return of;
}
function waited(of) {
  hr.waiting.delete(of);
  return recordById(of.id);
}

/* takes a record out, with what was decided about it. Equal lines are told
   apart by a number, so when one goes the last number does: its record takes
   the place of the one that went. entry: what the record is now, or null;
   paired: it is still the same work as others */
function dropRecord(d, record, entry, paired) {
  const number = r => Number(r.id.match(/^capture(\d*):/)[1] || 1);
  const [last = record] = ev.snapshot.records.filter(r => r.kind === 'capture' && captureLine(r) === captureLine(record))
    .sort((a, b) => number(b) - number(a));
  const now = (id, its) => (id === record.id ? its : id === last.id ? record.id : id);
  for (const field of ['links', 'assign']) {
    d[field] = Object.fromEntries(Object.entries(d[field]).filter(([id]) => id !== record.id).map(([id, v]) => [now(id), v]));
  }
  d.ignore = d.ignore.filter(id => id !== record.id).map(id => now(id));
  d.same = d.same.map(ids => ids.map(id => now(id, paired ? entry.id : null))).filter(ids => !ids.includes(null));
  for (const of of hr.waiting) of.id = now(of.id, entry?.id);
  ev.snapshot.records = ev.snapshot.records.filter(r => r.id !== last.id);
}

/* a record's words in the text. A line the author has there already is
   theirs and the link is true: what becomes of the record leaves it alone */
function putWords(d, id, project, words) {
  const shared = placedEvidence().some(p => p.project === project && p.record.id !== id && d.links[p.record.id] === words);
  d.links[id] = addBullet(projectIndex(project), words) || shared ? words : true;
}

/* what follows from one changed line: the record, what was decided about it,
   the time set for its Project and its words in the text */
function applyNote(d, { record, next }, entry) {
  const was = record && placedEvidence().find(p => p.record.id === record.id)?.project;
  const link = record ? d.links[record.id] : undefined;
  if (record) dropRecord(d, record, entry, entry && was === next.project && record.date === entry.date);
  if (entry) {
    /* a Refresh meanwhile has read the new line itself */
    ev.snapshot.records = [...ev.snapshot.records.filter(r => r.id !== entry.id), entry].sort((a, b) => a.date.localeCompare(b.date));
  }
  ev.snapshot.origins.capture = {
    available: new Date().toISOString(), records: ev.snapshot.records.filter(r => r.kind === 'capture').length,
  };
  if (entry && next.counted) takeCounted(d, next, entry);
  /* set time replaces what is recorded, so it has to grow with it */
  for (const [of, project, by] of [[record, was, -1], [entry, next?.project, 1]]) {
    const day = of && d.time[of.date];
    if (!(project in (day ?? {}))) continue;
    day[project] += by * (of.minutes ?? 0);
  }
  const day = record && d.time[record.date];
  if (day?.[was] <= 0) delete day[was];
  if (entry) {
    /* two Projects can go by the same hint */
    if (hinted(entry.hint) !== next.project) d.assign[entry.id] = next.project;
    /* the form can be open on another one already */
    if (!hr.draft) Object.assign(bd, { sel: noteId(entry), at: projectIndex(next.project), side: 'records', free: [], amount: null });
  } else if (bd.sel === noteId(record)) bd.sel = null;
  if (link === undefined && !next?.link) return;
  const stays = was === next?.project;
  const words = !entry ? null : typeof link !== 'string' || link === record.text ? entry.text : link;
  if (stays && (link === true || link === words)) {
    d.links[entry.id] = link;
    return;
  }
  const used = typeof link === 'string' && placedEvidence().some(p =>
    p.project === was && p.record.id !== entry?.id && d.links[p.record.id] === link);
  const mine = typeof link === 'string' && was && !used;
  if (mine && stays && words) d.links[entry.id] = renameBullet(projectIndex(was), link, words) ? words : true;
  else {
    if (mine) removeBullet(projectIndex(was), link);
    if (words) putWords(d, entry.id, next.project, words);
  }
}

/* an entry in the place of time that was set for a Project is not more of it */
function takeCounted(d, next, entry) {
  const { date, project, minutes } = next.counted;
  const day = d.time[date];
  if (!(project in (day ?? {}))) return;
  if (date === entry.date && project === next.project) day[project] -= Math.min(minutes, entry.minutes);
  else if (day[project] - minutes > 0) day[project] -= minutes;
  else delete day[project];
}

/* a bullet the author reworded is theirs and stays; false when the new words
   are in another one of theirs */
function renameBullet(index, from, to) {
  const { lines, sections } = splitSections($('editor').value);
  const { first, last } = workLines(lines, sections[index]);
  const mine = lines.slice(first, last);
  const at = mine.lastIndexOf(`- ${from}`);
  if (at < 0) return true;
  if (mine.includes(`- ${to}`)) {
    removeBullet(index, from);
    return false;
  }
  lines[first + at] = `- ${to}`;
  setText($('editor'), lines.join('\n'));
  return true;
}

const noteLabel = d => `${workDay(d.date).label}: ${d.text}, under ${d.project}`;
/* two Projects can go by the same hint */
const sameNote = (a, b) => a.project === b.project && noteLine(a) === noteLine(b);
/* undated: what follows from the change is worked out when its turn comes */
function changeNote(id, label, change) {
  const of = waitFor(noteOf(id ?? bd.sel)?.id);
  takeNotes(label, () => {
    const record = waited(of);
    if (!record) return [];
    const was = noteFrom(record);
    const next = { ...was, ...change(was) };
    return sameNote(next, was) ? [] : [{ record, next }];
  });
}
function removeNote({ id }) {
  const of = waitFor(id);
  takeNotes('Note removed', () => [waited(of)].filter(Boolean).map(record => ({ record })), { failed: 'Not removed' });
}

/* longer or shorter by a quarter hour, from the end, and never shorter than that */
const stretchNote = by => changeNote(null, 'Time changed', ({ start, minutes }) => {
  const long = Math.max(Math.min(minutes, STEP), minutes + by);
  if (start == null) return { minutes: long };
  const end = Math.min(DAY_END, start + long);
  return { end, minutes: end - start };
});
const shiftNote = by => changeNote(null, 'Moved', ({ start, end }) => {
  if (start == null) return {};
  const from = Math.max(0, Math.min(DAY_END - (end - start), start + by));
  return { start: from, end: from + end - start };
});
const shiftNoteDay = by => changeNote(null, 'Moved', ({ date }) => {
  const days = periodDays(state.current);
  const to = days[days.indexOf(date) + by];
  return to && to <= today() ? { date: to } : {};
});
const giveNote = project => changeNote(null, `Moved to ${project}`, () => ({ project }));

/* the estimates as entries, at the hours they show. Their words are the
   records', so none of them goes into the text */
function keepRuns(date, only = () => true) {
  takeNotes('Kept', () => dayByClock(boardNow().find(c => c.date === date)).items
    .filter(i => i.run && i.project && only(i)).map(i => ({ next: { ...draftOf(i, date), link: false } })));
}
const draftOf = (i, date) => ({
  record: null, date, start: i.start, end: i.end, minutes: i.end - i.start, project: i.project, text: i.text, link: false,
});

/* ---------------------------------------------------------------- the form */

/* the Project a hint names, if it is one of this Report's */
const hinted = hint => (hint ? matchProject(hint, projectNames(), {
  canonical: n => resolveAlias(n, ev.aliases), remembered: ev.associations.hints,
}).project : undefined);

/* what was typed, in the capture command's own notation: {text, project,
   hint, start, end, minutes}, without what it does not say. A hint that names
   no Project is part of the words, and so are the plain ones */
function readTyped(typed, plain = '') {
  const said = {};
  const stands = plain.split(/\s+/);
  const words = typed.trim().split(/\s+/).map(word => {
    const at = stands.indexOf(word);
    if (at >= 0) stands.splice(at, 1);
    return { word, open: at < 0 };
  });
  const take = (what, tells) => {
    const at = words.findIndex(({ word, open }) => open && what(word));
    if (at >= 0) Object.assign(said, tells(words.splice(at, 1)[0].word));
    return at >= 0;
  };
  const named = word => (/^@\S/.test(word) ? hinted(word.slice(1)) : undefined);
  take(named, hint => ({ hint, project: named(hint) }));
  if (!take(clockRange, clockRange)) take(durationMinutes, word => ({ minutes: durationMinutes(word) }));
  return { ...said, text: words.map(w => w.word).join(' ') };
}

/* the entries of the whole Capture file, for the suggestions */
async function readEarlier() {
  const text = await fileAt(CAPTURE_FILE).then(f => f.text(), () => '');
  hr.earlier = parseCapture(text).entries.reverse();
}

/* what an entry could be: Projects for a hint being typed, else what the
   records around it say and what the author wrote before. [{text, project,
   note, hint}] */
const IDEAS = 5;
function ideasFor(typed, near = null) {
  const names = projectNames();
  const word = typed.split(/\s/).at(-1);
  if (/^@/.test(word)) {
    return names.filter(n => hintKey(n).startsWith(hintKey(word.slice(1)))).map(n => ({ text: n, project: n, note: '', hint: word }));
  }
  const found = new Map();
  const query = readTyped(typed, near?.plain).text.toLowerCase();
  const add = (text, project, note) => {
    const key = `${text}|${project}`;
    if (project && text.toLowerCase().includes(query) && text.toLowerCase() !== query && !found.has(key)) found.set(key, { text, project, note });
  };
  const placed = placedEvidence();
  const during = near?.start == null ? [] : placed.filter(p => p.record.date === near.date &&
    p.record.times?.some(at => at >= near.start && at <= near.end));
  for (const name of new Set(during.map(p => p.project))) {
    for (const { label, records } of gist(during.filter(p => p.project === name).map(p => p.record)).slice(0, 2)) {
      add(label ?? records[0].text, name, 'from the records');
    }
  }
  for (const { record, project } of placed.filter(p => p.record.kind === 'capture' && p.project).reverse()) add(record.text, project, project);
  for (const { text, hint } of hr.earlier) {
    const { project } = hint ? matchProject(hint, names) : {};
    add(text, project, project);
  }
  return [...found.values()].slice(0, IDEAS);
}

function listIdeas(box, ideas, pick) {
  const colors = projectColors(projectNames());
  box.replaceChildren(...ideas.map(idea => {
    const b = document.createElement('button');
    b.type = 'button';
    b.tabIndex = -1;
    b.style.cssText = tint(idea.project, colors);
    b.innerHTML = `<i class="bdot"></i><span>${esc(idea.text)}</span><em>${esc(idea.note)}</em>`;
    b.onclick = () => pick(idea);
    return b;
  }));
}
function listNames(box, project, pick) {
  const colors = projectColors(projectNames());
  box.replaceChildren(...projectNames().map(name => {
    const b = Object.assign(document.createElement('button'), { type: 'button', innerHTML: `<i class="bdot"></i>${esc(name)}` });
    b.style.cssText = tint(name, colors);
    b.setAttribute('aria-pressed', name === project);
    b.onclick = () => pick(name);
    return b;
  }));
}
/* the arrows choose an idea, Enter or Tab takes it */
function walkIdeas(e, box) {
  const list = [...box.querySelectorAll('button')];
  const at = list.findIndex(b => b.classList.contains('at'));
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    list[at]?.classList.remove('at');
    list[e.key === 'ArrowDown' ? Math.min(list.length - 1, at + 1) : at - 1]?.classList.add('at');
  } else if ((e.key === 'Enter' || e.key === 'Tab') && at >= 0) list[at].click();
  else return false;
  e.preventDefault();
  return true;
}
/* text with a hint being typed taken out again */
const withoutHint = (field, hint) => { field.value = field.value.slice(0, -hint.length).trimEnd(); };

function openNote(draft) {
  const names = projectNames();
  if (!canDecide() || !names.length) return;
  if (!$('note').hidden && hr.draft) keepNote();
  const project = names.includes(draft.project) ? draft.project : chosenName();
  /* one that could not be written comes back with what it was before */
  Object.assign(hr, { draft: { ...draft, project, was: draft.was ?? { ...draft }, plain: draft.text, typed: null }, slot: null });
  const typed = $('note-text');
  typed.value = draft.text;
  $('note-save').textContent = draft.record ? 'Done' : 'Add';
  $('note-drop').hidden = $('note-again').hidden = !draft.record;
  $('note').hidden = false;
  readEarlier().then(() => hr.draft && renderNote());
  renderNote();
  /* of a timer left running only the end is in question */
  const field = draft.timer && draft.text ? $('note-end') : typed;
  field.focus({ preventScroll: true });
  field.select();
}

function renderNote() {
  const d = hr.draft;
  placeDraft();
  const settled = d.record && $('note-text').value === d.was.text;
  listIdeas($('note-list'), settled ? [] : ideasFor($('note-text').value, d), idea => {
    if (idea.hint) withoutHint($('note-text'), idea.hint);
    else $('note-text').value = d.plain = idea.text;
    typeNote();
    Object.assign(d, { project: idea.project, link: d.link || !idea.hint });
    renderNote();
    $('note-text').focus();
  });
  listNames($('note-names'), d.project, name => {
    d.project = name;
    renderNote();
    $('note-text').focus();
  });
  for (const [id, at] of [['note-start', d.start], ['note-end', d.end]]) {
    if (document.activeElement !== $(id)) $(id).value = at == null ? '' : clockText(at);
  }
  const minutes = d.start == null ? d.minutes : d.end - d.start;
  $('note-long').textContent = minutes ? durationText(minutes) : '';
  placeForm();
}

/* beside its block, inside the window */
function placeForm() {
  const form = $('note');
  if (matchMedia('(max-width: 860px)').matches) {
    form.style.cssText = '';
    return;
  }
  const block = ghostEl.isConnected ? ghostEl : (hr.draft.record && blockOf(hr.draft.record)) || $('timer');
  const at = block.getBoundingClientRect();
  const box = $('bweek').getBoundingClientRect();
  const right = at.right + 10;
  const beside = right + form.offsetWidth < innerWidth - 12 ? right : at.left - form.offsetWidth - 10;
  const top = block === ghostEl ? Math.max(box.top + 40, Math.min(at.top - 6, box.bottom - 40)) : at.top;
  form.style.left = `${Math.max(12, beside)}px`;
  form.style.top = `${Math.max(12, Math.min(top, innerHeight - form.offsetHeight - 12))}px`;
}

function closeForm() {
  hr.draft = null;
  /* hidden alone, it keeps the focus and the next key until the page is drawn */
  if ($('note').contains(document.activeElement)) document.activeElement.blur();
  $('note').hidden = true;
  placeDraft();
}

const edited = d => !sameNote(d, d.was);

/* leaving the form keeps what is in it, for whoever works with the mouse;
   only Escape drops it, and there is Undo. False when it could not be written */
function keepNote() {
  const d = hr.draft;
  const file = state.current;
  closeForm();
  if (!d.text || (d.record && !edited(d))) return Promise.resolve(true);
  hr.leaving = d;
  placeDraft();
  const { record, timer } = d;
  const next = { ...d, minutes: d.start == null ? d.minutes : d.end - d.start };
  return takeNotes(record ? 'Changed' : noteLabel(d), [{ record, next }], { timer }).then(kept => {
    /* what was typed is not lost with the write */
    if (!kept && !hr.draft && sameReport(file)) openNote(d);
    return kept;
  });
}

/* a word half typed can pass for a hint or a time, "5m" of "5mm": what it
   changed goes back with it. One that stays as it is does not undo what was
   picked since */
function typeNote() {
  const d = hr.draft;
  const { text, ...now } = readTyped($('note-text').value, d.plain);
  Object.assign(d, { text, link: d.record ? d.link : true });
  if (JSON.stringify(now) !== JSON.stringify(d.typed?.now ?? {})) {
    Object.assign(d, d.typed?.before);
    const { project, start, end, minutes } = now;
    const change = {
      ...(project ? { project } : {}),
      ...(start != null ? { start, end } : !minutes ? {} : d.start == null ? { minutes } : { end: Math.min(DAY_END, d.start + minutes) }),
    };
    d.typed = { now, before: Object.fromEntries(Object.keys(change).map(k => [k, d[k]])) };
    Object.assign(d, change);
  }
  renderNote();
}

/* "14:30", "1430" or "14"; anything else changes nothing */
function readClock(text) {
  const m = text.trim().match(/^(\d{1,2}?)(?::?(\d{2}))?$/);
  return m ? clockMinutes(`${m[1]}:${m[2] ?? '00'}`) : NaN;
}
function typeHours(field) {
  const d = hr.draft;
  const at = readClock($(field).value);
  if (field === 'note-start' && at < DAY_END) {
    const long = d.start == null ? d.minutes ?? 60 : d.end - d.start;
    /* the end stays where it is unless it would come first */
    const end = d.start != null && d.end > at ? d.end : Math.min(DAY_END, at + long);
    Object.assign(d, { start: at, end });
  } else if (field === 'note-end' && d.start != null && at > d.start) d.end = at;
  $(field).value = '';
  renderNote();
  $(field).value = $(field).value || (d.start == null ? '' : clockText(field === 'note-start' ? d.start : d.end));
}

/* --------------------------------------------------------------- the mouse */

/* the day and the minute under the pointer; the days still to come have none */
function hourAt(e) {
  for (const day of $('bweek').querySelectorAll('.bcol:not(.late) .bhours')) {
    const box = day.getBoundingClientRect();
    if (box.width && e.clientX >= box.left && e.clientX < box.right) {
      return { date: day.parentElement.dataset.date, at: Math.max(0, Math.min(DAY_END, (e.clientY - box.top) * 60 / HOUR)) };
    }
  }
  return null;
}
const overHours = e => {
  const box = $('bweek').getBoundingClientRect();
  const head = $('bweek').querySelector('.bcol header')?.offsetHeight ?? 0;
  return e.clientY > box.top + head && e.clientY < box.bottom ? hourAt(e) : null;
};
const notesOn = (date, but) => (ev.snapshot?.records ?? []).filter(r => r.date === date && r.start != null && r.id !== but?.id);

/* to the quarter hour, or to a neighbour's edge or the time now, which pull
   stronger */
const PULL = 6;
function snapped(at, date, but) {
  const edges = [...notesOn(date, but).flatMap(r => [r.start, r.end]), ...(date === today() ? [minuteNow()] : [])];
  const near = edges.sort((a, b) => Math.abs(a - at) - Math.abs(b - at))[0];
  const hard = near !== undefined && Math.abs(near - at) * HOUR / 60 < PULL;
  return { at: hard ? near : Math.round(at / STEP) * STEP, hard };
}

/* what a click adds: a short gap whole, else an hour clear of its neighbours */
function gapAt({ date, at }) {
  const day = hr.dates.find(c => c.date === date);
  const { items } = dayByClock(day);
  if (items.some(i => i.start < at && i.end > at)) return null;
  const from = Math.max(0, ...items.filter(i => i.end <= at).map(i => i.end));
  const to = Math.min(DAY_END, ...items.filter(i => i.start >= at).map(i => i.start));
  if (to - from <= 90) return { date, start: from, end: to };
  let start = Math.max(from, Math.floor(at / 30) * 30);
  const end = Math.min(to, start + 60);
  if (end - start < 30) start = Math.max(from, end - 60);
  return { date, start, end };
}
const newDraft = gap => ({ record: null, ...gap, minutes: gap.end - gap.start, project: chosenName(), text: '', link: true });

function showSlot(e) {
  if (hr.drag || hr.draft || e.buttons || e.pointerType === 'touch') return;
  const at = e.target.matches('.bcol:not(.late) > .bhours') ? hourAt(e) : null;
  const slot = at && gapAt(at);
  if (JSON.stringify(slot) === JSON.stringify(hr.slot)) return;
  hr.slot = slot;
  placeDraft();
}

const tileUnder = e => document.elementsFromPoint(e.clientX, e.clientY).map(n => n.closest('#bstrip .bp')).find(Boolean);
const tileName = tile => heads()[tile.dataset.at].name;

/* one drag, from its first move on. move(e, tile) follows the pointer,
   drop(tile, cancelled) ends it, cancelled by Escape, and is not called when
   nothing moved, which leaves it a click */
function follow(e, { move, drop }) {
  const from = { x: e.clientX, y: e.clientY };
  const drag = { last: e, inside: false, top: $('bweek').scrollTop, moved: false };
  const pull = m => {
    drag.last = m;
    if (!drag.moved) {
      if (Math.hypot(m.clientX - from.x, m.clientY - from.y) < 5) return;
      drag.moved = true;
      if (!$('note').hidden && !ghostEl.contains(e.target)) keepNote();
      hr.drag = drag;
      hr.slot = null;
      requestAnimationFrame(creep);
      $('bstrip').classList.add('drop');
    }
    const tile = tileUnder(m);
    if (tile) $('bweek').scrollTop = drag.top;
    drag.tile = tile;
    for (const b of $('bstrip').children) b.classList.toggle('hot', b === tile);
    move(m, tile);
    placeDraft();
  };
  /* held at the upper or lower edge it scrolls the hours, once it has been
     among them */
  const creep = () => {
    if (hr.drag !== drag) return;
    const week = $('bweek');
    const box = week.getBoundingClientRect();
    const [top, bottom] = [box.top + week.querySelector('.bcol header').offsetHeight + 24, box.bottom - 24];
    const y = drag.last.clientY;
    if (y > top && y < bottom) drag.inside = true;
    const by = !drag.inside || drag.tile ? 0 : y < top ? (y - top) / 4 : y > bottom ? (y - bottom) / 4 : 0;
    const was = week.scrollTop;
    if (by) week.scrollTop += Math.max(-9, Math.min(9, by));
    if (week.scrollTop !== was) pull(drag.last);
    requestAnimationFrame(creep);
  };
  const end = cancelled => {
    removeEventListener('pointermove', pull);
    removeEventListener('keydown', giveUp, true);
    hr.drag = null;
    $('bstrip').classList.remove('drop');
    for (const b of $('bstrip').children) b.classList.remove('hot');
    if (drag.moved) drop(cancelled ? null : drag.tile, cancelled);
  };
  const giveUp = k => {
    if (k.key !== 'Escape' || !drag.moved) return;
    k.preventDefault();
    k.stopImmediatePropagation();
    drag.over = true;
    end(true);
  };
  const stop = m => {
    removeEventListener('pointerup', stop);
    removeEventListener('pointercancel', stop);
    if (drag.moved) {
      /* the click that ends a drag is not a choice */
      addEventListener('click', c => c.stopPropagation(), { capture: true, once: true });
      setTimeout(() => dispatchEvent(new Event('click')));
    }
    if (!drag.over) end(m.type !== 'pointerup');
  };
  addEventListener('pointermove', pull);
  addEventListener('keydown', giveUp, true);
  addEventListener('pointerup', stop);
  addEventListener('pointercancel', stop);
}

/* an entry with its hours: its edges change them, the rest of it moves it to
   another time or day or, below, to another Project */
function dragNote(e, draft, open) {
  const was = { ...draft };
  const d = open ?? draft;
  const from = hourAt(e);
  if (!from) return;
  const edge = e.target.closest('.bedge')?.classList;
  const show = () => { hr.draft = d; };
  follow(e, {
    move(m, tile) {
      if (!hr.draft && m.altKey && !edge) Object.assign(d, { record: null });
      show();
      if (tile && !edge && (d.record || open)) {
        Object.assign(d, { date: was.date, start: was.start, end: was.end, project: tileName(tile) });
        return;
      }
      d.project = was.project;
      const at = hourAt(m);
      if (!at) {
        /* let go there it changes nothing */
        if (!edge) Object.assign(d, { date: was.date, start: was.start, end: was.end });
        return;
      }
      const by = at.at - from.at;
      if (edge?.contains('a')) d.start = Math.max(0, Math.min(was.end - 5, snapped(was.start + by, was.date, was.record).at));
      else if (edge) d.end = Math.min(DAY_END, Math.max(was.start + 5, snapped(was.end + by, was.date, was.record).at));
      else {
        const long = was.end - was.start;
        const [start, end] = [snapped(was.start + by, at.date, was.record), snapped(was.end + by, at.date, was.record)];
        const to = Math.max(0, Math.min(DAY_END - long, start.hard || !end.hard ? start.at : end.at - long));
        Object.assign(d, { date: at.date, start: to, end: to + long });
      }
    },
    drop(tile, cancelled) {
      if (cancelled) Object.assign(d, was);
      if (open) {
        renderNote();
        return;
      }
      hr.draft = null;
      if (cancelled) {
        placeDraft();
        return;
      }
      hr.leaving = d;
      placeDraft();
      const next = { ...d, minutes: d.end - d.start };
      takeNotes(!d.record ? 'Copied' : tile ? `Moved to ${d.project}` : 'Moved', () => (d.record && sameNote(next, was)
        ? [] : [{ record: d.record, next }]));
    },
  });
}

/* the empty hours: from where the pointer went down to where it is */
function dragNew(e) {
  const from = hourAt(e);
  if (!from) return;
  const project = chosenName();
  follow(e, {
    move(m) {
      const at = hourAt(m);
      if (!at) return;
      const [low, b] = [snapped(from.at, from.date).at, snapped(at.at, from.date).at].sort((x, y) => x - y);
      const a = Math.min(low, DAY_END - STEP);
      hr.draft = { ...newDraft({ date: from.date, start: a, end: Math.min(DAY_END, Math.max(a + STEP, b)) }), project };
    },
    drop(tile, cancelled) {
      const d = hr.draft;
      hr.draft = null;
      if (d && !cancelled) openNote(d);
      else placeDraft();
    },
  });
}

/* what has no hours, or is an estimate: onto a Project below it goes there,
   and what a Project has already onto the hours it was at */
function dragBlock(e, block) {
  const { id } = block.dataset;
  const note = noteOf(id);
  const project = note ? noteFrom(note).project : projectOf(id);
  const view = project && !block.classList.contains('away') && block.classList.contains('chip')
    ? dayByClock(columnOf(id)).chips.find(i => i.id === id) : null;
  /* a note without a duration can be all a chip is */
  const [only, ...more] = view && !note ? boardRecords(id) : [];
  const record = note ?? (only?.kind === 'capture' && !more.length ? only : null);
  let ghost = null;
  follow(e, {
    move(m, tile) {
      if (!ghost) {
        ghost = block.cloneNode(true);
        ghost.classList.add('ghost');
        ghost.style.width = `${Math.min(260, block.offsetWidth)}px`;
        document.body.append(ghost);
      }
      ghost.style.left = `${m.clientX - 40}px`;
      ghost.style.top = `${m.clientY - 14}px`;
      const at = view && !tile ? overHours(m) : null;
      ghost.hidden = Boolean(at);
      hr.draft = null;
      if (!at) return;
      const long = Math.max(STEP, note ? note.minutes : Math.round(view.minutes / STEP) * STEP || 60);
      const start = Math.min(DAY_END - long, snapped(at.at, at.date, record).at);
      hr.draft = {
        ...(record ? noteFrom(record) : { record: null, text: '', link: true }),
        date: at.date, start, end: start + long, minutes: long, project,
        counted: !note && view.block.set ? { date: id.split('|')[0], project, minutes: view.minutes } : null,
      };
    },
    drop(tile, cancelled) {
      ghost.remove();
      const d = hr.draft;
      hr.draft = null;
      if (cancelled || (!tile && !d)) {
        placeDraft();
        return;
      }
      if (d && note) {
        hr.leaving = d;
        placeDraft();
        takeNotes('It has its hours now', [{ record, next: d }]);
        return;
      }
      if (d) {
        openNote(d);
        return;
      }
      const name = tileName(tile);
      if (note) {
        changeNote(id, `Moved to ${name}`, () => ({ project: name }));
      } else if (project) {
        if (name !== project) moveBlock(id, name);
        bd.sel = null;
      } else {
        bd.sel = id;
        answerPlaces(name);
      }
      renderBoard();
    },
  });
}

function startDrag(e) {
  const block = e.target.closest('.bk');
  if (e.button || hr.swallow || e.pointerType === 'touch' || block === liveEl || e.target.closest('.bask, .btool')) return;
  if (block === ghostEl) dragNote(e, hr.draft, hr.draft);
  else if (block?.matches('.entry:not(.chip)') && noteOf(block.dataset.id)) dragNote(e, noteFrom(noteOf(block.dataset.id)));
  else if (block) dragBlock(e, block);
  else if (e.target.matches('.bcol:not(.late) > .bhours')) dragNew(e);
  else return;
  /* the pointer would select the words it passes */
  e.preventDefault();
  if (document.activeElement !== document.body && !$('note').contains(document.activeElement)) document.activeElement.blur();
}

/* a click on the hours or on what is there */
function clickHours(e) {
  /* Enter on a block is a click without a pointer */
  if (hr.swallow && e.detail) return;
  const block = e.target.closest('.bk');
  if (!block) {
    const at = e.target.matches('.bcol:not(.late) > .bhours') ? hourAt(e) : null;
    const gap = at && gapAt(at);
    if (gap) openNote(newDraft(gap));
    return;
  }
  if (block === ghostEl) return;
  if (block === liveEl) {
    $('timer-text').focus();
    return;
  }
  const { id, from } = block.dataset;
  const note = noteOf(id);
  if (e.target.closest('[data-again]')) {
    startTimer({ text: note.text, project: noteFrom(note).project });
  } else if (e.target.closest('[data-keep]')) keepRuns(id.split('|')[0], i => i.id === id && i.start === Number(from));
  else openBlock(id, block);
}

/* the block and what there is to change about it: an entry and an estimate in
   the form, anything else in the line under the board */
function openBlock(id, block = $('bweek').querySelector('.bk.on')) {
  const note = noteOf(id);
  const [date] = id.split('|');
  const from = runStart(block);
  const run = projectOf(id) && from !== null && dayByClock(columnOf(id)).items.find(i => i.id === id && i.start === from);
  if ((note || run) && bd.sel === id) bd.sel = null;
  chooseBlock(id, from);
  if (note) openNote(noteFrom(note));
  else if (run) openNote(draftOf(run, date));
}

/* up to now, from the end of the last entry when that is less than an hour */
function newNoteNow() {
  const now = minuteNow();
  if (!boardNow().some(c => c.date === today()) || now < 5) return;
  const last = Math.max(0, ...notesOn(today()).map(r => r.end).filter(end => end < now));
  bd.folded = false;
  bd.week = Math.floor(periodDays(state.current).indexOf(today()) / 7);
  renderBoard();
  openNote(newDraft({ date: today(), start: Math.min(now - 5, Math.max(last, now - 60)), end: now }));
}

function initHours() {
  const week = $('bweek');
  week.addEventListener('pointerdown', startDrag);
  week.addEventListener('pointermove', showSlot);
  week.addEventListener('pointerleave', () => {
    if (!hr.slot) return;
    hr.slot = null;
    placeDraft();
  });
  week.addEventListener('scroll', () => { if (!$('note').hidden) placeForm(); });
  addEventListener('resize', () => { if (!$('note').hidden) placeForm(); });
  $('bdays').addEventListener('click', e => {
    const { day } = e.target.dataset;
    if (!day) return;
    /* a key must not change what is out of sight */
    Object.assign(bd, { day, sel: null, weekend: bd.weekend || !workDay(day).weekday });
    renderBoard();
  });
  /* the click that leaves the form can also be meant for what is under it:
     the entry is written once that click is through */
  document.addEventListener('pointerdown', e => {
    hr.swallow = false;
    if ($('note').hidden || $('note').contains(e.target) || ghostEl.contains(e.target)) return;
    const d = hr.draft;
    /* on the block it changes too: that is another one once it is written */
    hr.swallow = e.target.matches('.bhours') ||
      Boolean(d.record && edited(d) && blockOf(d.record)?.contains(e.target));
    const done = () => {
      removeEventListener('pointerup', done);
      removeEventListener('pointercancel', done);
      setTimeout(() => { if (hr.draft === d && !$('note').hidden) keepNote(); });
    };
    addEventListener('pointerup', done);
    addEventListener('pointercancel', done);
  }, true);
  const form = $('note');
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (/^note-(start|end)$/.test(document.activeElement.id)) typeHours(document.activeElement.id);
    if (hr.draft.text) keepNote();
    else $('note-text').focus();
  });
  form.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeForm();
    } else if (e.target === $('note-text')) walkIdeas(e, $('note-list'));
  });
  $('note-text').addEventListener('input', typeNote);
  for (const id of ['note-start', 'note-end']) {
    $(id).addEventListener('focus', () => $(id).select());
    $(id).addEventListener('change', () => { if (hr.draft) typeHours(id); });
  }
  $('note-drop').addEventListener('click', () => {
    const { record } = hr.draft;
    closeForm();
    removeNote(record);
  });
  $('note-again').innerHTML = ICONS.play;
  $('note-drop').innerHTML = ICONS.bin;
  $('note-again').addEventListener('click', () => {
    const { text, project } = hr.draft;
    keepNote();
    startTimer({ text, project });
  });
}
