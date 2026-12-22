/*
 * board: the week board, where a Report's time is read and settled.
 *
 * Draws the open Report's per-date estimate as blocks of time in Project
 * colors, and the Projects with their Days below them. It takes every
 * figure from evidence.js and every change goes through the Report's text
 * and the Evidence snapshot, so nothing on the board is state of its own
 * except what is chosen and how it is shown.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

/* on: the board is the layout; at: the Project chosen on the strip; sel:
   the chosen block; open: the folds the author opened */
const bd = { on: false, at: 0, sel: null, side: 'records', open: new Set() };

const COLORS = 8;
/* pixels per minute: an eight-hour day is 240 tall */
const BLOCK_SCALE = 0.5;

/* a Project's color follows its name through every Report; new names take
   the colors used least so far */
function projectColors(names) {
  const colors = { ...ev.associations.colors };
  const fresh = {};
  for (const n of names) {
    if (n in colors) continue;
    const used = Array(COLORS).fill(0);
    for (const c of Object.values(colors)) used[c]++;
    colors[n] = fresh[n] = used.indexOf(Math.min(...used));
  }
  if (Object.keys(fresh).length) {
    ev.associations = { ...ev.associations, colors };
    saveAssociations({ colors: fresh }).catch(e => setStatus('Colors not kept: ' + e.message));
  }
  return colors;
}

const placeOf = r => (r.kind === 'capture' ? r.id : r.repo);

/* the Report's dates with their blocks, one per Project and one per place
   that has no Project yet: [{date, blocks: [{id, project, place, minutes,
   timed, records}], minutes}] */
function boardDates({ per, placed }) {
  return periodDays(state.current).map(date => {
    const on = name => per.get(name)?.dates.find(d => d.date === date);
    const records = placed.filter(p => !p.ignored && p.record.date === date);
    const blocks = [];
    for (const name of new Set([...per.keys()].filter(n => n !== null))) {
      const d = on(name);
      if (!d) continue;
      blocks.push({
        id: `${date}|p|${name}`, project: name, place: null, minutes: d.timed + d.share,
        timed: d.timed, records: records.filter(p => p.project === name).map(p => p.record),
      });
    }
    const loose = records.filter(p => !p.project).map(p => p.record);
    const places = [...new Set(loose.map(placeOf))].map(place => {
      const mine = loose.filter(r => placeOf(r) === place);
      return { place, mine, timed: mine.reduce((s, r) => s + (r.minutes ?? 0), 0) };
    });
    const untimed = places.filter(x => !x.timed).length;
    for (const { place, mine, timed } of places) {
      blocks.push({
        id: `${date}|r|${place}`, project: null, place, records: mine, timed,
        minutes: timed || (on(null)?.share ?? 0) / untimed,
      });
    }
    return { date, blocks, minutes: blocks.reduce((s, b) => s + b.minutes, 0) };
  });
}

/* a local date, as the Report's dates are */
const today = () => new Date().toLocaleDateString('sv');
const dayLength = date =>
  ev.snapshot?.decisions.hours[date] ?? (workDay(date).weekday ? DAY_MINUTES : 0);
/* the empty part of a weekday; a day still to come has none */
const emptyMinutes = c => (c.date > today() ? 0 : Math.max(0, dayLength(c.date) - c.minutes));

/* the Days this Report should add up to by now */
function dueDays(dates) {
  const weekdays = dates.filter(c => workDay(c.date).weekday);
  const come = weekdays.filter(c => c.date > today() && !c.minutes);
  const short = weekdays.filter(c => !come.includes(c))
    .reduce((s, c) => s + DAY_MINUTES - dayLength(c.date), 0);
  const days = Math.min(expectedDays(), weekdays.length - come.length) - short / DAY_MINUTES;
  return { days: Math.max(0, days), soFar: come.length > 0 };
}

/* an estimate claims no minutes it does not know */
const aboutText = minutes => `≈${durationText(Math.max(15, Math.round(minutes / 15) * 15))}`;
const isSure = b => b.minutes > 0 && b.timed >= b.minutes - 0.5;
const timeText = b => (!b.minutes ? '' : isSure(b) ? durationText(b.minutes) : aboutText(b.minutes));

/* the areas a commit subject opens with, "drivers: adc: ", or nothing */
const areaOf = text => text.match(/^(?:[\w./+-]+: )+/)?.[0].slice(0, -2) ?? '';

/* what a pile of records is about: the author's own notes, then commits by
   the area they share and sessions that opened with the same command, then
   what stands alone: [{label, records}], a label only on a fold */
function gist(records) {
  const shared = new Map();
  for (const r of records) {
    const label = r.kind === 'commit' ? areaOf(r.text)
      : r.kind === 'session' && /^\/[\w:-]+$/.test(r.text) ? r.text : '';
    if (label) shared.set(label, [...(shared.get(label) ?? []), r]);
  }
  const folds = [...shared].filter(([, all]) => all.length > 1)
    .map(([label, all]) => ({ label, records: all })).sort((a, b) => b.records.length - a.records.length);
  const folded = new Set(folds.flatMap(f => f.records));
  const single = records.filter(r => !folded.has(r)).map(r => ({ label: null, records: [r] }));
  const kind = k => single.filter(s => s.records[0].kind === k);
  return [...kind('capture'), ...folds, ...kind('commit'), ...kind('session')];
}

/* the figure a Project stands at: its heading's, or the estimate's */
const daysOf = (h, proposals) => h.days ?? proposals[h.name]?.days ?? null;

const LINE = 17;
const placeName = b => (b.records[0].kind === 'capture' ? b.records[0].text : b.place);

/* as many lines as the block has room for, the last one counting the rest */
function blockLines(records, room) {
  const lines = gist(records);
  const shown = lines.length > room ? lines.slice(0, Math.max(0, room - 1)) : lines;
  const rest = lines.slice(shown.length).reduce((s, l) => s + l.records.length, 0);
  const html = shown.map(l => (l.label
    ? `${esc(l.label)} <b>${l.records.length}</b>` : esc(l.records[0].text)));
  if (rest && room) html.push(`<i>${shown.length ? `and ${rest} more` : plural(rest, 'record')}</i>`);
  return html.map(l => `<span class="bkl">${l}</span>`).join('');
}

function blockHtml(b, colors) {
  const name = b.project ?? placeName(b);
  const height = Math.max(24, Math.round(b.minutes * BLOCK_SCALE));
  const tall = height >= 58;
  /* a long name takes a second line where there is one */
  const room = Math.max(0, Math.floor((height - (tall && name.length > 22 ? 42 : 24)) / LINE));
  const cls = ['bk', b.project ? '' : 'raw', isSure(b) ? 'sure' : '', tall ? 'tall' : '',
    b.id === bd.sel ? 'on' : ''].filter(Boolean).join(' ');
  return `<button class="${cls}" data-id="${esc(b.id)}" aria-pressed="${b.id === bd.sel}" ` +
    `title="${esc(b.records.map(r => r.text).join('\n'))}" style="height:${height}px` +
    `${b.project ? `;--t:var(--c${colors[b.project] + 1})` : ''}">` +
    `<span class="bkh"><span class="bkn">${esc(name)}</span><span class="bkt">${timeText(b)}</span></span>` +
    `${blockLines(b.records, room)}</button>`;
}

function columnHtml(c, colors) {
  const day = workDay(c.date);
  const [weekday, number] = day.label.split(' ');
  const late = day.weekday && c.date > today();
  const empty = emptyMinutes(c);
  const free = late && !c.minutes ? '<div class="bfree late">Still to come</div>'
    : empty >= 15 ? `<div class="bfree" style="height:${Math.max(26, empty * BLOCK_SCALE)}px">` +
      `<b>${durationText(empty)}</b> empty</div>` : '';
  return `<section class="bcol${day.weekday && !late ? '' : ' we'}" data-date="${c.date}">` +
    `<h2><span>${weekday} <b>${number}</b></span></h2>` +
    `<div class="bstack">${c.blocks.map(b => blockHtml(b, colors)).join('')}${free}</div></section>`;
}

const RECORD_ICONS = {
  commit: '<circle cx="8" cy="8" r="3"/><path d="M1 8h4M11 8h4"/>',
  session: '<path d="M2 3h12v8H7l-3 3v-3H2z"/>',
  capture: '<path d="M3 13l1-3 7-7 2 2-7 7z"/>',
};

function recordHtml(r, withPlace) {
  const meta = [r.minutes == null ? '' : durationText(r.minutes), withPlace && r.repo ? r.repo : '']
    .filter(Boolean).join(' · ');
  return `<div class="brec" data-record="${esc(r.id)}">` +
    `<svg viewBox="0 0 16 16" aria-hidden="true">${RECORD_ICONS[r.kind]}</svg>` +
    `<span class="brt">${esc(r.text)}</span>${meta ? `<span class="brm">${esc(meta)}</span>` : ''}</div>`;
}

/* the chosen Project's records by date, folded as in its blocks */
const SHOWN = 4;
function recordsHtml(name, dates) {
  const days = dates.map(c => ({ ...c, block: c.blocks.find(b => b.project === name) }))
    .filter(c => c.block);
  const withPlace = new Set(days.flatMap(c => c.block.records.map(r => r.repo)).filter(Boolean)).size > 1;
  const fold = (id, label, count, records) => {
    const open = bd.open.has(id);
    return `<button class="bfold" data-fold="${esc(id)}" aria-expanded="${open}"><span>${esc(label)}</span>` +
      `${count ? `<span class="brm">${count}</span>` : ''}</button>` +
      (open ? `<div class="bin">${records.map(r => recordHtml(r, withPlace)).join('')}</div>` : '');
  };
  return days.map(c => {
    const lines = gist(c.block.records);
    const folds = lines.filter(l => l.label);
    const notes = lines.filter(l => !l.label && l.records[0].kind === 'capture');
    const rest = lines.filter(l => !l.label && l.records[0].kind !== 'capture').map(l => l.records[0]);
    const shown = rest.length > SHOWN + 2 ? rest.slice(0, SHOWN) : rest;
    const more = rest.slice(shown.length);
    return `<div class="bday${c.block.id === bd.sel ? ' on' : ''}"><h3>${workDay(c.date).label}</h3>` +
      notes.map(l => recordHtml(l.records[0], withPlace)).join('') +
      folds.map(l => fold(`${c.block.id}|${l.label}`, l.label,
        plural(l.records.length, l.records[0].kind), l.records)).join('') +
      shown.map(r => recordHtml(r, withPlace)).join('') +
      (more.length ? fold(`${c.block.id}|more`, `${more.length} more`, '', more) : '') + '</div>';
  }).join('') || '<p class="bnone">Nothing recorded for this Project in this period.</p>';
}

function renderSide(name, dates) {
  const count = dates.reduce((s, c) => s + (c.blocks.find(b => b.project === name)?.records.length ?? 0), 0);
  $('pwrap').classList.toggle('records', bd.side === 'records');
  $('btabs').innerHTML = [['records', `Records <span>${count}</span>`], ['email', 'Email']]
    .map(([side, label]) => `<button data-side="${side}" class="${side === bd.side ? 'on' : ''}">${label}</button>`)
    .join('');
  const list = $('brecords');
  const key = `${state.current}|${name}`;
  const top = list.dataset.key === key ? list.scrollTop : 0;
  list.innerHTML = recordsHtml(name, dates);
  list.dataset.key = key;
  list.scrollTop = top;
}

function stripHtml(heads, proposals, colors) {
  return heads.map((h, i) => {
    const days = h.state === 'malformed' ? null : daysOf(h, proposals);
    return `<button class="bp${i === bd.at ? ' on' : ''}" data-at="${i}" style="--t:var(--c${colors[h.name] + 1})">` +
      `<span class="bpd">${days === null ? '?' : fmtNum(days)}</span>` +
      `<span class="bpw"><span class="bpn">${esc(h.name)}</span>` +
      `<small>${h.state === 'confirmed' ? 'confirmed' : 'not confirmed'}</small></span></button>`;
  }).join('');
}

function renderBoard() {
  /* the last Report's associations must not color this one */
  if (!bd.on || (state.current && !ev.ready)) return;
  const file = state.current;
  const weeks = file && reportWeeks(file);
  $('bname').textContent = weeks
    ? `Week${weeks.last > weeks.first ? 's' : ''} ${periodLabel(weeks)}` : file ?? 'No Report open';
  $('bdates').textContent = weeks ? periodDates(weeks) : '';
  $('bfolder').textContent = state.dir?.name ?? '';
  $('bweek').hidden = !weeks;
  if (!weeks) {
    $('btotal').textContent = $('bstrip').innerHTML = $('btabs').innerHTML = $('brecords').innerHTML = '';
    $('pwrap').classList.remove('records');
    return;
  }
  const { heads, per, proposals } = currentEstimate();
  bd.at = Math.max(0, Math.min(bd.at, heads.length - 1));
  const colors = projectColors(heads.map(h => h.name));
  const every = boardDates({ per, placed: placedEvidence() });
  const dates = every.filter(c => workDay(c.date).weekday || c.blocks.length);
  $('bweek').style.gridTemplateColumns = dates
    .map(c => `minmax(0, ${workDay(c.date).weekday ? 1 : 0.78}fr)`).join(' ');
  $('bweek').innerHTML = dates.map(c => columnHtml(c, colors)).join('');
  $('bstrip').innerHTML = stripHtml(heads, proposals, colors);
  renderSide(heads[bd.at]?.name, every);
  const total = heads.reduce((s, h) => s + (daysOf(h, proposals) ?? 0), 0);
  const due = dueDays(every);
  $('btotal').innerHTML = `<b>${fmtNum(total)}</b> of ${fmtNum(due.days)} days${due.soFar ? ' so far' : ''}`;
}

/* a block leads to its Project and, in the list, to its day */
function chooseBlock(id) {
  bd.sel = bd.sel === id ? null : id;
  const name = bd.sel?.split('|')[1] === 'p' ? bd.sel.split('|').slice(2).join('|') : null;
  if (name) {
    bd.at = splitSections($('editor').value).sections.findIndex(s => parseHeading(s.name).name === name);
    bd.side = 'records';
  }
  renderBoard();
  document.querySelector('#brecords .bday.on')?.scrollIntoView({ block: 'nearest' });
}

function showBoard(on) {
  bd.on = on;
  document.body.classList.toggle('board', on);
  $('board').hidden = !on;
  $('layout').classList.toggle('on', on);
  try {
    localStorage.setItem('layout', on ? 'board' : '');
  } catch { /* storage blocked: the choice just does not stay */ }
  renderBoard();
}

function initBoard() {
  $('layout').addEventListener('click', () => showBoard(!bd.on));
  $('bstrip').addEventListener('click', e => {
    const b = e.target.closest('[data-at]');
    if (!b) return;
    bd.at = Number(b.dataset.at);
    bd.sel = null;
    renderBoard();
  });
  $('bweek').addEventListener('click', e => {
    const b = e.target.closest('.bk');
    if (b) chooseBlock(b.dataset.id);
  });
  $('btabs').addEventListener('click', e => {
    const b = e.target.closest('[data-side]');
    if (!b) return;
    bd.side = b.dataset.side;
    renderBoard();
  });
  $('brecords').addEventListener('click', e => {
    const b = e.target.closest('[data-fold]');
    if (!b) return;
    if (!bd.open.delete(b.dataset.fold)) bd.open.add(b.dataset.fold);
    renderBoard();
  });
  showBoard(localStorage.getItem('layout') === 'board');
}
