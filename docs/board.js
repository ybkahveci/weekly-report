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

/* on: the board is the layout; at: the Project chosen on the strip */
const bd = { on: false, at: 0 };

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

/* the figure a Project stands at: its heading's, or the estimate's */
const daysOf = (h, proposals) => h.days ?? proposals[h.name]?.days ?? null;

function blockHtml(b, colors) {
  const name = b.project ?? (b.records[0].kind === 'capture' ? b.records[0].text : b.place);
  const height = Math.max(24, Math.round(b.minutes * BLOCK_SCALE));
  return `<div class="bk${b.project ? '' : ' raw'}" data-id="${esc(b.id)}" style="height:${height}px` +
    `${b.project ? `;--t:var(--c${colors[b.project] + 1})` : ''}"><span class="bkn">${esc(name)}</span>` +
    `<span class="bkt">${b.minutes ? durationText(b.minutes) : ''}</span></div>`;
}

function columnHtml(c, colors) {
  const day = workDay(c.date);
  const [weekday, number] = day.label.split(' ');
  return `<section class="bcol${day.weekday ? '' : ' we'}" data-date="${c.date}">` +
    `<h2><span>${weekday} <b>${number}</b></span></h2>` +
    `<div class="bstack">${c.blocks.map(b => blockHtml(b, colors)).join('')}</div></section>`;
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
    $('btotal').textContent = $('bstrip').innerHTML = '';
    return;
  }
  const { heads, per, proposals } = currentEstimate();
  bd.at = Math.max(0, Math.min(bd.at, heads.length - 1));
  const colors = projectColors(heads.map(h => h.name));
  const dates = boardDates({ per, placed: placedEvidence() })
    .filter(c => workDay(c.date).weekday || c.blocks.length);
  $('bweek').style.gridTemplateColumns = dates
    .map(c => `minmax(0, ${workDay(c.date).weekday ? 1 : 0.78}fr)`).join(' ');
  $('bweek').innerHTML = dates.map(c => columnHtml(c, colors)).join('');
  $('bstrip').innerHTML = stripHtml(heads, proposals, colors);
  const total = heads.reduce((s, h) => s + (daysOf(h, proposals) ?? 0), 0);
  $('btotal').innerHTML = `<b>${fmtNum(total)}</b> of ${fmtNum(expectedDays())} days`;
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
    renderBoard();
  });
  showBoard(localStorage.getItem('layout') === 'board');
}
