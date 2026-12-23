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

/* what is chosen and how the board is shown
   at: the Project chosen on the strip; week: which week of the Report, from 0
   sel: the chosen block, or 'few' for the small places asked about together
   free: the days whose empty time is asked about; amount: how many minutes of
     it, or null for all; leave: the kind of leave that waits for its Project
   kinds: the kinds of leave to offer; alone: small places to ask about singly
   side: 'records' or 'email'; pane: what is on the right, one of these or,
     once the week is confirmed and folded, 'words'
   markdown: the whole Report's text instead of the fields; role: the field
     last written in; open: the folds the author opened
   folded: as the author left the board, or null to fold it once every
     Project is confirmed
   before: the text an edit is about to replace; acting: a step changes it;
   holding: a step is between its files, see holding() */
const bd = {
  at: 0, week: 0, sel: null, free: [], amount: null, leave: null, kinds: null, alone: new Set(),
  side: 'records', pane: null, markdown: false, role: null, open: new Set(), folded: null,
  before: null, acting: false, holding: false,
};

/* redraws a part only when it changed: the board is drawn on every edit, and
   a click on something replaced under the pointer would be lost */
const drawn = new WeakMap();
function draw(el, html) {
  if (drawn.get(el) === html) return;
  drawn.set(el, html);
  el.innerHTML = html;
}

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
  /* a heading being typed is a new name with every key */
  if (Object.keys(fresh).length && document.activeElement !== $('editor')) {
    ev.associations = { ...ev.associations, colors };
    saveAssociations({ colors: fresh }).catch(e => setStatus('Colors not kept: ' + e.message));
  }
  return colors;
}

/* ------------------------------------------------------------------- steps */

/* what can be taken back, latest last, and what was: each holds the text,
   the decisions and the associations of the moment it returns to, what the
   step changed in the Capture file and among the History aliases, and the
   change of the Backlog that takes the step's own back */
const steps = [];
const undone = [];
const TYPING_MS = 1000;

function clearSteps() {
  steps.length = undone.length = 0;
}

const textWillChange = () => { bd.before = $('editor').value; };

const momentNow = label => ({
  label, text: $('editor').value, decisions: structuredClone(ev.snapshot?.decisions),
  proposals: structuredClone(ev.snapshot?.proposals), associations: ev.associations,
  records: ev.snapshot?.records,
});

/* typing is one step until the author pauses */
function noteTyping() {
  if (bd.acting || bd.before === null) return;
  const last = steps.at(-1);
  undone.length = 0;
  if (!last?.typed || last.backlog || Date.now() - last.typed > TYPING_MS) {
    steps.push({ ...momentNow('typing'), text: bd.before, typed: Date.now() });
  } else {
    last.typed = Date.now();
  }
  bd.before = null;
}

/* false while the Report's own decisions are not there to change: a half
   synced file must not be replaced by an empty one */
function canDecide() {
  if (ev.unreadable) {
    setStatus('The decisions about this Report cannot be read yet: wait for the sync, or Refresh to start anew');
  }
  return ev.ready && !ev.unreadable;
}

/* one change of the decisions, with everything that follows from it.
   associations: what to remember for every Report, {field: {key: value}};
   the step has already written: capture, the lines added to that file or
   taken out, {added, removed}; backlog, where this change takes it back;
   held: it is the step that others wait for */
async function takeStep(label, change, associations = null, made = {}) {
  const { capture = null, backlog, held = false } = made;
  if (bd.holding && !held) {
    const file = state.current;
    moving = moving.then(() => sameReport(file) && takeStep(label, change, associations, made));
    await moving;
    return;
  }
  if (!canDecide()) return;
  if (!ev.snapshot) ev.snapshot = NO_SNAPSHOT();
  steps.push({ ...momentNow(label), capture, backlog });
  undone.length = 0;
  acting(() => {
    reopening(() => {
      if (associations) ev.associations = mergeAssociations(ev.associations, associations);
      change(ev.snapshot.decisions);
    });
    proposeDays();
  });
  say(label);
  await keepStep(associations);
}

/* Confirmed Days whose time a change moves go up for confirmation again; a
   figure the author typed rests on no time */
function reopening(change) {
  const minutes = () => new Map([...currentEstimate().per].map(([name, p]) => [name, p.minutes]));
  const before = minutes();
  change();
  const after = minutes();
  const { settled } = ev.snapshot.decisions;
  const reopened = currentEstimate().heads.flatMap((h, i) => (h.state === 'confirmed' && before.has(h.name) &&
    sameDays(h.days, settled[h.name] ?? null) && Math.abs(after.get(h.name) - before.get(h.name)) > 0.5
    ? [[i, h.name]] : []));
  for (const [, name] of reopened) delete settled[name];
  if (reopened.length) writeDays(reopened.map(([i]) => [i, 'unfilled', null]));
}

function acting(fn) {
  bd.acting = true;
  try {
    fn();
  } finally {
    bd.acting = false;
  }
}

async function keepStep(associations) {
  /* another Report may be open by the time the associations are written */
  const [file, snap] = [state.current, ev.snapshot];
  let kept = true;
  try {
    if (associations) await saveAssociations(associations);
    if (snap) await saveEvidence(file, snap);
    else await flushSave();
  } catch (e) {
    kept = false;
    setStatus('Save failed: ' + e.message);
  }
  /* the Email warns about the Days due, which can change without the text */
  if (state.current === file && state.renderedText === $('editor').value) {
    await refresh().catch(e => setStatus('Render failed: ' + e.message));
  }
  return kept;
}

/* one step in the Report's text and the Backlog, without a decision, so no
   Days change with it. It is written where the lines go before they are
   taken from where they were: broken off, it leaves them in both files and
   never in neither. edit: from the Report's text to its new one; change:
   the Backlog's, or null */
async function takeStepInBoth(label, edit, change) {
  const file = state.current;
  const ed = $('editor');
  /* what cannot be done throws here, before anything is written */
  edit(ed.value);
  let backlog;
  if (change?.way === 'out') changedBacklog(change, await readBacklog());
  else if (change) backlog = await changeBacklog(change);
  if (!sameReport(file)) return;
  let text;
  try {
    text = edit(ed.value);
  } catch (e) {
    if (backlog) await changeBacklog(backlog);
    throw e;
  }
  const step = { ...momentNow(label), backlog };
  steps.push(step);
  undone.length = 0;
  acting(() => {
    setText(ed, text);
    renderBoard();
  });
  say(label);
  if (await keepStep() && change?.way === 'out') await leaveBacklog(step, change);
}

/* the second half of a step that moves lines out of the Backlog, once the
   Report that has them is saved */
async function leaveBacklog(step, change) {
  try {
    step.backlog = await changeBacklog(change);
  } catch (e) {
    setStatus('Save failed: ' + e.message);
  }
  renderBoard();
}

/* what turns one set of associations into the other */
function associationsBetween(from, to) {
  const change = {};
  for (const field of ['repos', 'hints', 'colors', 'home']) {
    for (const key of new Set([...Object.keys(from[field] ?? {}), ...Object.keys(to[field] ?? {})])) {
      if (from[field]?.[key] !== to[field]?.[key]) (change[field] ??= {})[key] = to[field]?.[key];
    }
  }
  return Object.keys(change).length ? change : null;
}

async function moveInTime(from, to) {
  const moment = from.at(-1);
  if (!moment || !ev.ready) return;
  const { capture } = moment;
  const file = state.current;
  let aliases, backlog;
  const done = [];
  try {
    if (moment.backlog) {
      if (!backlogShown()) throw new Error('a newer Report has the Backlog now');
      await settleReport();
      await flushBacklog();
    }
    if (capture?.added) {
      await removeCapture(capture.added);
      done.unshift(() => appendCapture(capture.added));
    }
    if (capture?.removed) {
      await appendCapture(capture.removed);
      done.unshift(() => removeCapture(capture.removed));
    }
    if (moment.aliases) {
      aliases = await changeAliases(moment.aliases);
      done.unshift(() => changeAliases(aliases));
    }
    if (moment.backlog?.way === 'out') changedBacklog(moment.backlog, await readBacklog());
    else if (moment.backlog) {
      backlog = await changeBacklog(moment.backlog);
      done.unshift(() => changeBacklog(backlog));
    }
    if (aliases) ev.aliases = await readAliases();
    if (from.at(-1) !== moment) throw new Error('the text has changed meanwhile');
  } catch (e) {
    /* undone in part would be neither the one nor the other */
    for (const again of done) await again().catch(() => {});
    if (aliases) ev.aliases = await readAliases().catch(() => ev.aliases);
    setStatus('Not undone: ' + e.message);
    /* no other step rests on what was typed in the Backlog */
    if (e.stale) from.pop();
    return;
  }
  if (!sameReport(file)) return;
  from.pop();
  const step = {
    ...momentNow(moment.label), aliases, backlog,
    capture: capture && { added: capture.removed, removed: capture.added },
  };
  to.push(step);
  const associations = associationsBetween(ev.associations, moment.associations);
  acting(() => {
    if (ev.snapshot && moment.decisions) {
      Object.assign(ev.snapshot, {
        decisions: moment.decisions, proposals: moment.proposals, records: moment.records,
      });
    }
    ev.associations = moment.associations;
    setText($('editor'), moment.text);
    bd.folded = null;
    renderBoard();
  });
  say(null);
  if (await keepStep(associations) && moment.backlog?.way === 'out') await leaveBacklog(step, moment.backlog);
}
/* while the Capture file is written another Report can open: what was meant
   for the first must not change the second */
const sameReport = file => state.current === file && ev.ready;

/* while a step is between two files, typing would be part of neither text: it
   waits and goes where the caret is afterwards. The caret stays, as the next
   key can be about its line, and a click that follows typing waits too, as it
   can choose another Project */
const typed = { field: null, text: '', project: null, click: null };
const chosen = () => ({ at: bd.at, of: heads().length, name: heads()[bd.at]?.name });
/* also when it has another name now */
const sameProject = (a, b) => a.name === b.name || (a.at === b.at && a.of === b.of);
async function holding(run) {
  bd.holding = true;
  try {
    await run();
  } finally {
    bd.holding = false;
    const { field, text, project, click } = typed;
    Object.assign(typed, { field: null, text: '', project: null, click: null });
    if (text && field.isConnected && sameProject(project, chosen())) {
      replaceRange(field, field.selectionStart, field.selectionEnd, text);
    }
    if (click?.isConnected) click.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  }
}
function holdTyping(e) {
  if (!bd.holding || !e.target.matches?.('textarea')) return;
  e.preventDefault();
  e.stopPropagation();
  typed.field = e.target;
  typed.project ??= chosen();
  typed.text += e.inputType === 'insertLineBreak' ? '\n' : e.data ?? '';
}
function holdClick(e) {
  if (!bd.holding || !typed.text) return;
  e.preventDefault();
  e.stopPropagation();
  typed.click = e.target;
}
function holdCaret(e) {
  if (!bd.holding || !e.target.matches?.('textarea')) return;
  if (e.type === 'mousedown' || /^(Arrow|Home|End|Page|Tab)/.test(e.key)) {
    e.preventDefault();
    e.stopPropagation();
  }
}

/* pressed twice, the second waits for the first */
let moving = Promise.resolve();
function travel(from, to) {
  moving = moving.then(() => {
    const { backlog, capture, aliases } = from.at(-1) ?? {};
    const go = () => moveInTime(from, to);
    return backlog || capture || aliases ? holding(go) : go();
  }).catch(e => setStatus('Not undone: ' + e.message));
}
const undoStep = () => travel(steps, undone);
const redoStep = () => travel(undone, steps);

/* a step that changes the Backlog waits for those before it and for what is
   typed there; one that touches none of it happens at once. failed: what the
   status says when it cannot be done; after: what the next step, or Undo of
   this one, has to wait for as well */
function stepWithBacklog(failed, touches, act, after = () => {}) {
  const file = state.current;
  const failing = e => setStatus(`${failed}: ${e.message}`);
  if (!touches && !bl.edits.size && !bd.holding) {
    act(file).catch(failing);
    moving = moving.then(after).catch(failing);
    return;
  }
  moving = moving.then(() => holding(async () => {
    if (touches) await settleReport();
    await flushBacklog();
    if (!sameReport(file)) return;
    if (touches && !backlogShown()) throw new Error('a newer Report has the Backlog now');
    await act(file);
    await after();
  })).catch(failing);
}

const TOAST_MS = 6000;
let toastTimer = null;
function say(text) {
  clearTimeout(toastTimer);
  $('btoast').hidden = !text;
  $('btoast').firstElementChild.textContent = text ?? '';
  if (text) toastTimer = setTimeout(() => say(null), TOAST_MS);
}

/* ------------------------------------------------------------------ places */

const placeOf = r => (r.kind === 'capture' ? r.id : r.repo);

/* where records without a Project come from: [{place, records}], each a repo,
   a working directory or one note */
function openPlaces(placed) {
  const places = new Map();
  for (const p of placed) {
    if (p.project || p.ignored) continue;
    const place = placeOf(p.record);
    places.set(place, [...(places.get(place) ?? []), p.record]);
  }
  return [...places].map(([place, records]) => ({ place, records }));
}

/* many places with a record or two are one question */
function fewPlaces(places) {
  const few = places.filter(p => p.records[0].kind !== 'capture' && p.records.length <= 2 &&
    !bd.alone.has(p.place));
  return few.length > 2 ? few : [];
}

/* the places the chosen block asks about, or nothing */
function askedPlaces(places) {
  if (bd.sel === 'few') return fewPlaces(places);
  const [, kind, ...place] = (bd.sel ?? '').split('|');
  return kind === 'r' ? places.filter(p => p.place === place.join('|')) : [];
}

function askNext() {
  const places = openPlaces(placedEvidence());
  const few = fewPlaces(places);
  const next = places.find(p => !few.includes(p));
  bd.sel = next ? blockIdOf(next) : few.length ? 'few' : null;
}
const blockIdOf = p => `${p.records[0].date}|r|${p.place}`;

/* a repo's answer holds for every Report; a note's for its own entry */
function answerPlaces(project) {
  const asked = askedPlaces(openPlaces(placedEvidence()));
  if (!asked.length) return;
  const repos = {};
  const notes = {};
  for (const { place, records } of asked) {
    if (records[0].kind === 'capture') notes[place] = project;
    else repos[place] = project;
  }
  const label = asked.length > 1 ? `${asked.length} places go to ${project} from now on`
    : asked[0].records[0].kind === 'capture' ? `Placed under ${project}`
      : `${asked[0].place} goes to ${project} from now on`;
  takeStep(label, d => {
    Object.assign(d.assign, notes);
    /* an exception made earlier would hide the rule just given */
    for (const { records } of asked) for (const r of records) if (!(r.id in notes)) delete d.assign[r.id];
  }, Object.keys(repos).length ? { repos } : null);
  bd.at = projectIndex(project);
  askNext();
  renderBoard();
}

/* a repo's answer holds for what is recorded there later as well, unless its
   other records are at home in a Project: then it is about these alone */
function leaveOutPlaces() {
  const placed = placedEvidence();
  const asked = askedPlaces(openPlaces(placed));
  if (!asked.length) return;
  const { assign } = ev.snapshot.decisions;
  const atHome = place => placed.some(p => p.project && placeOf(p.record) === place && !assign[p.record.id]);
  const places = asked.filter(p => p.records[0].kind !== 'capture' && !atHome(p.place)).map(p => p.place);
  const ids = asked.filter(p => !places.includes(p.place)).flatMap(p => p.records.map(r => r.id));
  const what = asked.length > 1 ? `${asked.length} places` : places[0] ?? plural(ids.length, 'record');
  takeStep(`${what} left out of this Report`, d => {
    d.ignore.push(...ids);
    d.out = [...new Set([...d.out, ...places])];
    /* an exception made earlier would hold against the answer */
    for (const { records } of asked) for (const r of records) delete d.assign[r.id];
  });
  askNext();
  renderBoard();
}

const projectIndex = name =>
  splitSections($('editor').value).sections.findIndex(s => parseHeading(s.name).name === name);

/* ------------------------------------------------------------------ the time */

const STEP = 15;

/* the minutes a date's Projects get when one block gains or loses time: the
   day keeps its length, so its neighbour gives or takes what the empty part
   does not */
function stretched(c, project, by) {
  const mine = c.blocks.filter(b => b.project && !b.leave);
  const i = mine.findIndex(b => b.project === project);
  const near = [mine[i + 1], mine[i - 1]].find(b => b?.minutes);
  const empty = emptyMinutes(c);
  let to = Math.max(STEP, Math.round((mine[i].minutes + by) / STEP) * STEP);
  const change = to - mine[i].minutes;
  const gives = near && (change > empty || (change < 0 && !empty));
  if (!gives) return { [project]: to };
  let left = near.minutes - (change > 0 ? change - empty : change);
  if (left < STEP) {
    to -= STEP - left;
    left = STEP;
  }
  return { [project]: to, [near.project]: left };
}

const boardNow = () => {
  const { per } = currentEstimate();
  return boardDates({ per, placed: placedEvidence() });
};
const columnOf = id => boardNow().find(c => c.date === id.split('|')[0]);

const setTime = (d, date, minutes) => { d.time[date] = { ...d.time[date], ...minutes }; };

function nudge(by) {
  const project = projectOf(bd.sel);
  if (!project) return;
  const c = columnOf(bd.sel);
  if (!c.blocks.some(b => b.id === bd.sel && b.minutes)) return;
  takeStep(`${project} on ${workDay(c.date).label}`, d => setTime(d, c.date, stretched(c, project, by)));
}

/* ------------------------------------------------------------- empty time */

/* where leave and work that fits no other Project count: Others, or the
   Project the author chose for it */
function catchAll(names = heads().map(h => h.name)) {
  return names.find(n => /^others?$/i.test(n)) ??
    names.find(n => n === ev.associations.home?.leave) ?? null;
}

const LEAVE_KINDS = ['Sick leave', 'Annual leave', 'Public holiday'];
const LEAVE_LINE_RE = /^\s*[-*+]\s+(.*\b(?:leave|holiday)\b[^[\n]*?)\s*\[[\d.]+ days?\]/gim;
const KINDS_READ = 26;

/* the kinds of leave earlier Reports name, latest first and as the author
   spelled them, then the usual ones */
async function readLeaveKinds() {
  const files = state.files.filter(reportWeeks).sort().reverse().slice(0, KINDS_READ);
  const texts = await Promise.all(files.map(f => readFile(f).catch(() => '')));
  const used = texts.flatMap(t => [...t.matchAll(LEAVE_LINE_RE)].map(m => m[1].replace(/ on .*$/i, '').trim()));
  const kinds = new Map();
  for (const k of [...used, ...LEAVE_KINDS]) if (!kinds.has(k.toLowerCase())) kinds.set(k.toLowerCase(), k);
  return [...kinds.values()].slice(0, LEAVE_KINDS.length + 2);
}

/* one line per kind of leave, with its days. It follows the board while it
   reads as the board writes it; reworded, it is the author's */
function writeLeaveLines(before, after) {
  const sums = leave => {
    const all = {};
    for (const kinds of Object.values(leave)) {
      for (const [kind, m] of Object.entries(kinds)) all[kind] = (all[kind] ?? 0) + m / DAY_MINUTES;
    }
    return all;
  };
  const [was, is] = [sums(before), sums(after)];
  const index = projectIndex(catchAll());
  if (index < 0) return;
  for (const kind of new Set([...Object.keys(was), ...Object.keys(is)])) {
    if (was[kind] === is[kind]) continue;
    const { lines, sections } = splitSections($('editor').value);
    const { first, last } = workLines(lines, sections[index]);
    const own = new RegExp(`^- ${escapeRe(kind)} \\[[\\d.]+ days?\\]$`, 'i');
    const at = lines.slice(first, last).findIndex(l => own.test(l.trimEnd()));
    if (at < 0) {
      if (!was[kind]) addBullet(index, `${kind} [${formatDays(is[kind])}]`);
      continue;
    }
    if (is[kind]) {
      lines[first + at] = `- ${kind} [${formatDays(is[kind])}]`;
      setText($('editor'), lines.join('\n'));
    } else removeBullet(index, lines[first + at].slice(2));
  }
}

const changeLeave = (label, change, associations = null) => takeStep(label, d => {
  const before = structuredClone(d.leave);
  change(d);
  writeLeaveLines(before, d.leave);
}, associations);

function takeLeave(kind, project = null) {
  if (!project && !catchAll()) {
    bd.leave = kind;
    renderBoard();
    return;
  }
  const dates = boardNow().filter(c => bd.free.includes(c.date));
  const given = new Map(dates.map(c => [c.date, Math.min(bd.amount ?? Infinity, freeMinutes(c))]));
  Object.assign(bd, { free: [], amount: null, leave: null, sel: null });
  bd.at = projectIndex(project ?? catchAll());
  changeLeave(`${dates.map(c => workDay(c.date).label).join(', ')}: ${kind}`, d => {
    for (const [date, m] of given) d.leave[date] = { ...d.leave[date], [kind]: (d.leave[date]?.[kind] ?? 0) + m };
  }, project && { home: { leave: project } });
}

function removeLeave(id) {
  const [date, , ...kind] = id.split('|');
  bd.sel = null;
  changeLeave(`${workDay(date).label}: no leave`, d => {
    const { [kind.join('|')]: gone, ...rest } = d.leave[date];
    if (Object.keys(rest).length) d.leave[date] = rest;
    else delete d.leave[date];
  });
}

/* the lines of a Project's This week text: [first, past the last], and
   whether its label is there; without labels all of its text is the work */
function workLines(lines, section) {
  const labels = [];
  let fence = false;
  for (let i = section.start + 1; i < section.end; i++) {
    if (FENCE_RE.test(lines[i])) fence = !fence;
    const m = fence || LIST_RE.test(lines[i]) ? null : lines[i].trim().match(LABEL_RE);
    if (m) labels.push([i, labelRole(m[1])]);
  }
  const at = labels.findIndex(([, role]) => role === 'this week');
  let first = at >= 0 ? labels[at][0] + 1 : section.start + 1;
  const last = at >= 0 ? labels[at + 1]?.[0] ?? section.end : labels[0]?.[0] ?? section.end;
  if (at < 0) {
    while (first < last && (!lines[first].trim() || lines[first].trimStart().startsWith('>'))) first++;
  }
  return { first, last, labelled: at >= 0 || !labels.length };
}

/* a Report with one more This week bullet, and what is nested under it, where
   the list ends or in place of an empty one */
function withBullet(report, index, bullet) {
  const { lines, sections } = splitSections(report);
  const { first, last, labelled } = workLines(lines, sections[index]);
  const mine = lines.slice(first, last);
  const blank = mine.findIndex(l => EMPTY_BULLET_RE.test(l));
  if (blank >= 0) lines.splice(first + blank, 1, ...bullet);
  else if (labelled) lines.splice(first + mine.findLastIndex(l => l.trim()) + 1, 0, ...bullet);
  else lines.splice(first, 0, `${settings.labels['this week']}:`, ...bullet, '');
  return lines.join('\n');
}
/* a record whose words are there already adds none */
function addBullet(index, text) {
  const ed = $('editor');
  const { lines, sections } = splitSections(ed.value);
  const { first, last } = workLines(lines, sections[index]);
  const words = lines.slice(first, last).map(l => l.replace(/^\s*[-*+]\s+/, '').trim().toLowerCase());
  if (!words.includes(text.toLowerCase())) setText(ed, withBullet(ed.value, index, [`- ${text}`]));
}

function removeBullet(index, text) {
  const { lines, sections } = splitSections($('editor').value);
  const { first, last } = workLines(lines, sections[index]);
  const at = lines.slice(first, last).lastIndexOf(`- ${text}`);
  if (at < 0) return;
  /* the last bullet leaves an empty one to write in, as a new Draft has */
  const only = lines.slice(first, last).filter(l => l.trim()).length === 1;
  lines.splice(first + at, 1, ...(only ? ['- '] : []));
  setText($('editor'), lines.join('\n'));
}

/* what was typed about empty time, in the capture command's own notation,
   goes to a Project; without a Project it goes to the one it hints at */
async function fillEmpty(typed, project) {
  if (!canDecide()) return;
  const dates = boardNow().filter(c => bd.free.includes(c.date));
  const [entry] = parseCapture(`${dates[0].date} ${typed.trim() || '-'}`).entries;
  const names = currentEstimate().heads.map(h => h.name);
  const to = project ?? (entry.hint && matchProject(entry.hint, names).project) ?? catchAll();
  if (!to) {
    setStatus('Pick a Project for it below');
    return;
  }
  const given = new Map(dates.map(c =>
    [c, entry.minutes ?? Math.min(bd.amount ?? Infinity, emptyMinutes(c))]));
  const text = typed.trim() ? entry.text : '';
  const days = dates.map(c => workDay(c.date).label).join(', ');
  Object.assign(bd, { free: [], amount: null, sel: null, at: projectIndex(to), side: 'records' });
  if (!text) {
    takeStep(`${days} went to ${to}`, d => {
      for (const c of dates) {
        const had = c.blocks.find(b => b.project === to && !b.leave)?.minutes ?? 0;
        setTime(d, c.date, { [to]: had + given.get(c) });
      }
    });
    return;
  }
  const lines = dates.map(c => `${c.date} @${hintKey(to)} ${durationText(given.get(c))} ${text}`);
  const file = state.current;
  let entries;
  try {
    entries = await appendCapture(lines);
  } catch (e) {
    setStatus('Not written: ' + e.message);
    return;
  }
  if (!sameReport(file)) return;
  takeStep(`${days}: ${text}, under ${to}`, d => {
    const { origins, records } = ev.snapshot;
    /* a Refresh meanwhile has read the new lines itself */
    const known = new Set(records.map(r => r.id));
    ev.snapshot.records = [...records, ...entries.filter(r => !known.has(r.id))]
      .sort((a, b) => a.date.localeCompare(b.date));
    origins.capture = {
      available: new Date().toISOString(),
      records: ev.snapshot.records.filter(r => r.kind === 'capture').length,
    };
    for (const r of entries) d.links[r.id] = text;
    /* set time replaces what is recorded, so it has to grow with it */
    for (const [c, minutes] of given) {
      if (to in (d.time[c.date] ?? {})) setTime(d, c.date, { [to]: d.time[c.date][to] + minutes });
    }
    addBullet(projectIndex(to), text);
  }, null, { capture: { added: lines } });
}

/* takes a Capture entry out of the file, the board and the text */
async function removeNote(record) {
  if (!canDecide()) return;
  const line = captureLine(record);
  const project = placedEvidence().find(p => p.record.id === record.id)?.project;
  const file = state.current;
  try {
    await removeCapture([line]);
  } catch (e) {
    setStatus('Not removed: ' + e.message);
    return;
  }
  if (!sameReport(file)) return;
  bd.sel = null;
  takeStep('Note removed', d => {
    const link = d.links[record.id];
    ev.snapshot.records = ev.snapshot.records.filter(r => r.id !== record.id);
    delete d.links[record.id];
    delete d.assign[record.id];
    d.same = d.same.filter(ids => !ids.includes(record.id));
    const used = Object.values(d.links).includes(link);
    if (link && project && !used) removeBullet(projectIndex(project), link);
    const day = d.time[record.date];
    if (!(project in (day ?? {}))) return;
    if (day[project] > (record.minutes ?? 0)) day[project] -= record.minutes ?? 0;
    else delete day[project];
  }, null, { capture: { removed: [line] } });
}

/* chooses an empty day, or takes it out of the days chosen together */
function chooseFree(date) {
  bd.free = bd.free.includes(date) ? bd.free.filter(d => d !== date) : [...bd.free, date].sort();
  Object.assign(bd, { sel: null, leave: null });
  renderBoard();
  $('bwhat')?.focus({ preventScroll: true });
}

/* ------------------------------------------------------------------- text */

/* a Project's text as fields: {subtitle, fields: [{role, first, last}]}, the
   lines each field stands for. Separate fields only when every line belongs
   to exactly one of them or is blank or a label; otherwise one field, role
   'text', holds all of it */
function projectFields(lines, section) {
  const blank = i => !lines[i].trim();
  let top = section.start + 1;
  while (top < section.end && blank(top)) top++;
  let subtitle = null;
  if (top < section.end && lines[top].trimStart().startsWith('>')) {
    subtitle = lines[top].trimStart().slice(1).trim();
    top++;
  }
  /* the lines from..to without the blank ones around them */
  const span = (from, to) => {
    let [first, last] = [from, to];
    while (first < last && blank(first)) first++;
    while (last > first && blank(last - 1)) last--;
    return first === last ? { first: from, last: from } : { first, last };
  };
  const labels = [];
  let fence = false;
  for (let i = top; i < section.end; i++) {
    if (FENCE_RE.test(lines[i])) fence = !fence;
    const m = fence || LIST_RE.test(lines[i]) ? null : lines[i].trim().match(LABEL_RE);
    if (m) labels.push({ at: i, role: labelRole(m[1]), inline: m[2].trim() });
  }
  const clean = labels.length && !labels.some(l => l.inline) &&
    new Set(labels.map(l => l.role)).size === labels.length &&
    lines.slice(top, labels[0].at).every(l => !l.trim());
  if (!clean) return { subtitle, fields: [{ role: 'text', ...span(top, section.end) }] };
  return {
    subtitle,
    fields: ROLES.map(role => {
      const i = labels.findIndex(l => l.role === role);
      if (i >= 0) return { role, ...span(labels[i].at + 1, labels[i + 1]?.at ?? section.end) };
      /* a label the text lacks would go before the next one it has */
      const next = labels.find(l => ROLES.indexOf(l.role) > ROLES.indexOf(role));
      const at = next ? next.at : span(top, section.end).last;
      return { role, first: at, last: at, missing: next ? 'before' : 'after' };
    }),
  };
}

const EMPTY_BULLET_RE = /^\s*[-*+]\s*$/;
const fieldText = (lines, f) => {
  const text = lines.slice(f.first, f.last).join('\n');
  return EMPTY_BULLET_RE.test(text) ? '' : text;
};

const backlogShown = () => ev.ready && bl.text !== undefined && isNewest();

/* whose text in the Backlog is meant, by the Projects of this moment */
function backlogOf(project) {
  const names = heads().map(h => h.name);
  const { aliases } = ev;
  const key = normKey(project);
  return { project, owns: name => normKey(backlogOwner(name, names, n => resolveAlias(n, aliases))) === key };
}

/* what the file holds of a text still being typed. A heading would start
   another Project, which one space before it prevents */
function storedPlan(value) {
  let fence = false;
  return EMPTY_BULLET_RE.test(value) ? '' : storedText(value).split('\n').map(line => {
    if (FENCE_RE.test(line)) fence = !fence;
    return !fence && line.startsWith('## ') ? ` ${line}` : line;
  }).join('\n');
}

function typeBacklog(value) {
  if (!backlogShown()) return;
  const { name } = heads()[bd.at];
  const who = backlogOf(name);
  const edit = bl.edits.get(normKey(name)) ?? { who, base: backlogText(bl.text ?? '', who), theirs: null };
  const was = edit.mine ?? edit.base;
  const mine = storedPlan(value);
  if (mine !== was) {
    notePlanTyping(who, was, mine);
    /* the same object: a write that is under way tells by it that more was typed */
    bl.edits.set(normKey(name), Object.assign(edit, { mine }));
    scheduleBacklog();
  }
  renderFields();
}

/* typing in the Backlog is a step like typing in the Report. It is undone
   only as long as the text is still what was typed */
function notePlanTyping(who, was, mine) {
  const swap = (from, to) => file => {
    if (backlogText(file, who) !== from) {
      throw Object.assign(new Error(`the Backlog of ${who.project} has changed since`), { stale: true });
    }
    return withBacklogText(file, who, to);
  };
  const last = steps.at(-1);
  undone.length = 0;
  if (last?.plan?.project !== who.project || last.plan.now !== was || Date.now() - last.typed > TYPING_MS) {
    steps.push({ ...momentNow('typing'), plan: { project: who.project, was, file: bl.text } });
  }
  const step = steps.at(-1);
  step.typed = Date.now();
  step.plan.now = mine;
  step.backlog = {
    edit: swap(mine, step.plan.was), back: swap(step.plan.was, mine),
    was: { now: withBacklogText(step.plan.file ?? '', who, mine), before: step.plan.file },
  };
}

/* where a line can go: the button beside it, what that does and its key */
const WAYS = {
  backlog: { sign: '↓', does: 'Put it off into the Backlog', key: 'Alt+Enter', label: 'Put off into the Backlog' },
  upcoming: { sign: '↑', does: 'Move it up into Upcoming', key: 'Alt+Enter', label: 'Moved up into Upcoming' },
  'this week': { sign: '✓', does: 'Finished: move it into This week', key: 'Ctrl+Enter', label: 'Moved into This week' },
};
const wayKey = e => (e.key !== 'Enter' || e.isComposing ? null
  : e.altKey ? 'Alt+Enter' : e.ctrlKey || e.metaKey ? 'Ctrl+Enter' : null);

/* from the field with this role. Text without clean sections has no Upcoming */
function waysFrom(role) {
  if (!backlogShown()) return [];
  if (role === 'upcoming') return ['backlog', 'this week'];
  if (role !== 'backlog') return [];
  return planField('upcoming') ? ['upcoming', 'this week'] : ['this week'];
}
const planField = role => $('bfields').querySelector(`textarea[data-role="${role}"]`);

/* the changes that a Project's lines make where they arrive and where they
   leave, each from the text of the place to its new one */
const putAll = parts => text => parts.reduce(putLine, text);
const takeAll = (parts, where, words, entries = []) => text => parts.reduceRight((rest, part) => {
  const next = takeLine(rest, part, entries);
  if (next === null) throw new Error(`"${words ?? lineText(part.block[0])}" is no longer in ${where}`);
  return next;
}, text);
const inBacklog = (who, edit) => file => withBacklogText(file, who, edit(backlogText(file, who)));

/* parts that go into the Backlog; words: the line that names them all */
function intoBacklog(who, parts, words) {
  const put = parts.map(bulleted);
  /* an entry that gets lines under it is one again without them */
  let entries = [];
  return {
    way: 'in',
    edit: inBacklog(who, text => {
      entries = entryKeys(text);
      return putAll(put)(text);
    }),
    back: inBacklog(who, text => takeAll(put, BACKLOG_FILE, words, entries)(text)),
  };
}

/* moves a line of the chosen Project. pick says which one when its turn has
   come: pressed twice, a key means the next line the second time */
function moveLine(from, to, pick) {
  const { at } = bd;
  const { name } = heads()[at];
  stepWithBacklog('Not moved', true, async () => {
    const line = pick(at);
    if (!line) return;
    /* a finished line stays whole: it leaves its headings behind */
    const finished = to === 'this week';
    const parts = finished ? [line] : partsOf(line);
    /* two Projects can have one name */
    const index = heads()[at]?.name === name ? at : projectIndex(name);
    const who = backlogOf(name);
    const words = lineText(line.block[0]);
    const inUpcoming = edit => report => withField(report, index, 'upcoming', edit);
    const leaves = from === 'upcoming' ? inUpcoming(takeAll(parts, settings.labels.upcoming, words)) : report => report;
    const arrives = finished ? report => withBullet(report, index, withoutLabels(workBullet(line)))
      : to === 'upcoming' ? inUpcoming(putAll(parts.map(bulleted).map(({ headings, block }) =>
        ({ headings: headings.map(withoutLabels), block: withoutLabels(block) })))) : report => report;
    const outOfBacklog = {
      way: 'out', edit: inBacklog(who, takeAll(parts, BACKLOG_FILE, words)), back: inBacklog(who, putAll(parts)),
    };
    await takeStepInBoth(WAYS[to].label, report => arrives(leaves(report)),
      from === 'backlog' ? outOfBacklog : to === 'backlog' ? intoBacklog(who, parts, words) : null);
  });
}

/* the line with the caret, once the moves before it are done, while the
   Project at this index is still shown */
function lineAtCaret(role, at) {
  const field = bd.at === at && planField(role);
  return field && planLine(field.value, field.value.slice(0, field.selectionStart).split('\n').length - 1);
}

/* the buttons lie on a layer over the field that wraps the same text in the
   same way, so each stands beside its line */
function renderLines(field) {
  const layer = field.nextElementSibling;
  if (!layer) return;
  const ways = waysFrom(field.dataset.role);
  layer.parentElement.classList.toggle('ways', ways.length > 0);
  const starts = new Map(ways.length ? planItems(field.value).filter(i => !i.empty).map(i => [i.start, i]) : []);
  draw(layer, field.value.split('\n').map((line, i) => `<div><span>${esc(line) || '&#8203;'}</span>` +
    (starts.has(i) ? `<b>${ways.map(to => `<button type="button" tabindex="-1" data-to="${to}" data-line="${i}" ` +
      `title="${WAYS[to].does} (${WAYS[to].key})" aria-label="${WAYS[to].does}: ${esc(lineText(line))}">` +
      `${WAYS[to].sign}</button>`).join('')}</b>` : '') + '</div>').join(''));
}

const boardField = () => $('bfields').querySelector(`textarea[data-role="${bd.role}"]`) ??
  $('bfields').querySelector('textarea');

/* what the file holds of a field while the author is still typing in it: no
   blank lines around it, and a code block that ends, or it would take in the
   rest of the Report */
function storedText(value) {
  const lines = value.replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, '').split('\n');
  const fences = lines.filter(l => FENCE_RE.test(l));
  if (fences.length % 2) lines.push(fences.at(-1).trim().slice(0, 3));
  return lines.join('\n');
}

/* a Report with a Project's field changed by edit, from its text to its new
   one; the rest of the file stays */
function withField(report, index, role, edit) {
  const { lines, sections } = splitSections(report);
  const f = projectFields(lines, sections[index]).fields.find(x => x.role === role);
  if (!f) throw new Error(`there is no ${settings.labels[role] ?? 'text'} to write in`);
  const value = edit(lines.slice(f.first, f.last).join('\n'));
  const text = value.trim() ? storedText(value).split('\n') : f.last > f.first ? ['- '] : [];
  const put = !f.missing ? text
    : f.missing === 'before' ? [`${settings.labels[role]}:`, ...text, '']
      : ['', `${settings.labels[role]}:`, ...text];
  if (f.missing && !text.length) return report;
  lines.splice(f.first, f.last - f.first, ...put);
  return lines.join('\n');
}

function writeField(role, value) {
  const ed = $('editor');
  /* the field still shows the Report before this one */
  if (!ev.ready) return;
  const text = withField(ed.value, bd.at, role, () => value);
  if (text === ed.value) return;
  textWillChange();
  ed.value = text;
  ed.dispatchEvent(new Event('input', { bubbles: true }));
}

const FIELD_HINTS = {
  'this week': 'What came out of it? Write it, or put in a record.',
  status: 'Where does it stand?', upcoming: 'What is next?', text: 'What came out of it?',
  backlog: 'What is planned for later? Your readers never see it.',
};
const fieldHtml = (role, label) =>
  `<div class="bfa"><textarea data-role="${role}" rows="1" aria-label="${esc(label)}" ` +
  `placeholder="${esc(FIELD_HINTS[role])}"></textarea><div class="bfl"></div></div>`;

/* changes a field from outside without losing the caret's place in it */
function setFieldText(field, text) {
  if (field.value === text || (!text && EMPTY_BULLET_RE.test(field.value))) return;
  if (document.activeElement === field && storedText(field.value) === text) return;
  const old = field.value;
  /* one that is written in starts with a bullet, as when it was entered */
  const next = text || (document.activeElement === field ? '- ' : '');
  const caret = field.selectionEnd;
  let start = 0;
  while (start < old.length && start < next.length && old[start] === next[start]) start++;
  let end = 0;
  while (end < old.length && end < next.length && old.at(-1 - end) === next.at(-1 - end)) end++;
  field.value = next;
  /* the caret stays in its line, or goes to where that was */
  const tail = old.length - caret;
  const at = tail < end || (tail === end && next.length > old.length) ? next.length - tail
    : caret <= start ? caret : Math.max(start, next.length - end);
  field.setSelectionRange(at, at);
}

function renderFields() {
  document.body.classList.toggle('fields', !bd.markdown);
  draw($('bviews'), [[false, 'Fields'], [true, 'Markdown']].map(([markdown, label]) =>
    `<button data-markdown="${markdown}" class="${markdown === bd.markdown ? 'on' : ''}">${label}</button>`).join(''));
  const { lines, sections } = splitSections($('editor').value);
  const section = sections[bd.at];
  const box = $('bfields');
  if (!section) {
    box.innerHTML = '';
    box.dataset.key = '';
    return;
  }
  const { subtitle, fields } = projectFields(lines, section);
  const name = parseHeading(section.name).name;
  const key = `${bd.file}|${bd.at}|${fields.map(f => f.role).join()}`;
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    box.innerHTML = '<h2></h2><div class="bfgrid">' + fields.map((f, i) => {
      const label = settings.labels[f.role] ?? 'Text';
      return `<div class="bf ${f.role.replace(' ', '-')}"><label><span>${esc(label)}</span>${fieldHtml(f.role, label)}</label>` +
        `${i === fields.length - 1 ? '<div id="bbacklog"></div>' : ''}</div>`;
    }).join('') + '</div>';
  }
  box.querySelector('h2').innerHTML = `${esc(name)}${subtitle ? ` <small>${esc(subtitle)}</small>` : ''}`;
  for (const f of fields) setFieldText(planField(f.role), fieldText(lines, f));
  renderBacklog(name);
  for (const field of box.querySelectorAll('textarea')) renderLines(field);
}

/* the choice between two texts to show with a Project: its own, or that of
   one that has left the Report meanwhile. No other Report opens until it is
   made, so it stays when a newer one has the Backlog */
function openChoice(name) {
  const own = bl.edits.get(normKey(name));
  if (own && own.theirs !== null) return own;
  const paused = pausedBacklog();
  if (!backlogShown()) return paused ?? null;
  const names = heads().map(h => normKey(h.name));
  return paused && !names.includes(normKey(paused.who.project)) ? paused : null;
}

/* the chosen Project's planned work, folded to one line. A text that waits
   for the author's choice shows in any case */
function renderBacklog(name) {
  const box = $('bbacklog');
  const shown = backlogShown();
  const choice = openChoice(name);
  if (!shown && !choice) {
    draw(box, '');
    return;
  }
  const edit = bl.edits.get(normKey(name));
  const text = edit?.mine ?? backlogText(bl.text ?? '', backlogOf(name));
  const waits = shown && choice && choice === edit;
  const open = waits || bd.open.has('backlog');
  /* drawn apart, so the field stays when the choice appears below it */
  draw(box, '<div></div><div></div><div></div>');
  const [line, write, choose] = box.children;
  draw(line, !shown ? '' : `<button type="button" class="bfold" data-fold="backlog" aria-expanded="${open}" ` +
    'title="Planned work for later, which your readers never see (b)">' +
    `<span>Backlog</span><span class="brm">${countEntries(text)}</span></button>`);
  draw(write, shown && open ? fieldHtml('backlog', 'Backlog') : '');
  if (shown && open) setFieldText(planField('backlog'), EMPTY_BULLET_RE.test(text) ? '' : text);
  const version = text => `<pre>${esc(text) || '(nothing)'}</pre>`;
  draw(choose, choice ? '<div class="bldisk"><p>' + (waits
    ? 'Changed on disk too: saving paused. Copy across what you want to keep, then choose a version.</p>'
    : `The Backlog of ${esc(choice.who.project)} changed on disk too. My text:</p>${version(choice.mine)}<p>On disk:</p>`) +
    version(choice.theirs) +
    '<button type="button" data-plan="disk">Use disk</button>' +
    '<button type="button" data-plan="mine">Save my text</button></div>' : '');
}

function foldBacklog() {
  if (bd.markdown || !backlogShown()) return;
  if (!bd.open.delete('backlog')) bd.open.add('backlog');
  renderFields();
  planField('backlog')?.focus();
}

/* the caret goes into the chosen Project's text */
function writeText() {
  (bd.markdown ? $('editor') : $('bfields').querySelector('textarea'))?.focus({ preventScroll: true });
}

/* lines of work a Project's text holds; an empty bullet is none */
function workCount(lines, section) {
  const { first, last } = workLines(lines, section);
  return lines.slice(first, last).filter(l => l.trim() && !EMPTY_BULLET_RE.test(l)).length;
}

/* a record's words become a bullet to reword; the record stays marked */
function putIn(record) {
  const project = placedEvidence().find(p => p.record.id === record.id)?.project;
  if (!project) return;
  takeStep('Put in the text: reword it as you like', d => {
    d.links[record.id] = record.text;
    addBullet(projectIndex(project), record.text);
  });
}

/* ------------------------------------------------------------- confirming */

/* what the author would confirm without it counting */
function uncounted(dates) {
  const loose = openPlaces(placedEvidence()).flatMap(p => p.records).length;
  const asking = dates.filter(c => c.blocks.some(asksTime)).map(c => workDay(c.date).label);
  const parts = [loose ? `${plural(loose, 'record')} without a Project` : '',
    asking.length ? `the work on ${asking.join(', ')}` : ''].filter(Boolean);
  return parts.length ? `${parts.join(' and ')} will not count` : '';
}

function confirmWeek() {
  takeStep('Week confirmed', d => {
    const { heads, proposals } = currentEstimate();
    const open = heads.flatMap((h, i) => (['confirmed', 'malformed'].includes(h.state) ? []
      : [[i, 'confirmed', daysOf(h, proposals) ?? 0, h.name]]));
    for (const [, , days, name] of open) d.settled[name] = days;
    writeDays(open);
  });
  Object.assign(bd, { sel: null, folded: null });
  renderBoard();
}

/* the author's own figure for one Project */
function typeDays(cell, i) {
  const h = heads()[i];
  if (h.state === 'malformed') return;
  const shown = h.days === null ? '' : fmtNum(h.days);
  typeOnTile(cell, { className: 'bpd', inputMode: 'decimal', value: shown },
    `Days for ${h.name}: Enter confirms, Escape cancels`, text => {
      const days = Number(text.replace(',', '.'));
      if (!text || !Number.isFinite(days) || days < 0) return;
      takeStep(`${h.name}: ${formatDays(days)}`, d => {
        delete d.settled[h.name];
        writeDays([[i, 'confirmed', days]]);
      });
    });
}

/* a value typed in place, on a tile of the strip. Leaving it keeps what was
   changed, for whoever works with the mouse; only Escape drops it. */
function typeOnTile(cell, attributes, label, keep) {
  const input = Object.assign(document.createElement('input'), { autocomplete: 'off', ...attributes });
  input.setAttribute('aria-label', label);
  const end = kept => {
    input.onblur = null;
    drawn.delete($('bstrip'));
    if (kept) keep(input.value.trim());
    renderBoard();
  };
  input.onkeydown = e => {
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    const at = [...$('bstrip').children].indexOf(input.closest('#bstrip > *'));
    end(e.key === 'Enter');
    $('bstrip').children[at]?.querySelector('.bpw')?.focus();
  };
  input.onblur = () => { if (input.isConnected) end(input.value !== attributes.value); };
  cell.replaceWith(input);
  input.focus();
  input.select();
}

/* the first Project the export waits for */
function showPending() {
  const all = heads();
  bd.at = Math.max(0, all.findIndex(h => h.state !== 'confirmed'));
  bd.sel = null;
  /* only its text can mend a heading that says no Days */
  if (all[bd.at].state === 'malformed') showMarkdown(true, true);
  renderBoard();
}

/* a day's edge follows the pointer; the whole drag is one step */
function startStretch(e) {
  const id = e.target.closest('.bk').dataset.id;
  const c = columnOf(id);
  const project = projectOf(id);
  if (!ev.snapshot) return;
  e.preventDefault();
  const before = momentNow(`${project} on ${workDay(c.date).label}`);
  let last = 0;
  Object.assign(bd, { sel: id, at: projectIndex(project) });
  const move = m => {
    const by = Math.round((m.clientY - e.clientY) / BLOCK_SCALE / STEP) * STEP;
    if (by === last) return;
    last = by;
    acting(() => {
      Object.assign(ev.snapshot, structuredClone({ decisions: before.decisions, proposals: before.proposals }));
      setText($('editor'), before.text);
      if (by) reopening(() => setTime(ev.snapshot.decisions, c.date, stretched(c, project, by)));
      proposeDays();
    });
  };
  const stop = () => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', stop);
    removeEventListener('pointercancel', stop);
    renderBoard();
    if (!last) return;
    steps.push(before);
    undone.length = 0;
    say(before.label);
    keepStep();
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', stop);
  addEventListener('pointercancel', stop);
}

/* a Project's whole day goes to another. Where the author set either time,
   the other Project gets both as they were shown */
function moveBlock(id, project) {
  const [date] = id.split('|');
  const records = boardRecords(id);
  const from = projectOf(id);
  const both = columnOf(id).blocks.filter(b => !b.leave && [from, project].includes(b.project));
  takeStep(`${workDay(date).label} moved to ${project}`, d => {
    for (const r of records) d.assign[r.id] = project;
    if (!both.some(b => b.set)) return;
    const { [from]: moved, ...rest } = d.time[date];
    d.time[date] = { ...rest, [project]: both.reduce((sum, b) => sum + b.minutes, 0) };
  });
}

const moveRecord = (record, project) => takeStep(`Moved to ${project}`, d => {
  d.assign[record.id] = project;
  d.same = d.same.filter(ids => !ids.includes(record.id));
});

/* the Report's dates with their blocks, one per Project and one per place
   that has no Project yet: [{date, blocks: [{id, project, place, minutes,
   timed, records}], minutes}] */
function boardDates({ per, placed }) {
  const few = new Set(fewPlaces(openPlaces(placed)).map(p => p.place));
  return periodDays(state.current).map(date => {
    const on = name => per.get(name)?.dates.find(d => d.date === date);
    const records = placed.filter(p => !p.ignored && p.record.date === date);
    const blocks = [];
    for (const name of new Set([...per.keys()].filter(n => n !== null))) {
      const d = on(name);
      const mine = records.filter(p => p.project === name).map(p => p.record);
      if (!d || (!mine.length && !d.timed)) continue;
      blocks.push({
        id: `${date}|p|${name}`, project: name, place: null, minutes: d.timed + d.share,
        timed: d.timed, set: d.set, records: mine,
      });
    }
    const places = openPlaces(records)
      .map(p => ({ ...p, timed: p.records.reduce((s, r) => s + (r.minutes ?? 0), 0) }));
    const share = (on(null)?.share ?? 0) / places.filter(p => !p.timed).length;
    const small = places.filter(p => few.has(p.place));
    for (const p of places.filter(p => !small.includes(p))) {
      blocks.push({
        id: `${date}|r|${p.place}`, project: null, place: p.place, records: p.records,
        timed: p.timed, minutes: p.timed || share,
      });
    }
    if (small.length) {
      blocks.push({
        id: 'few', project: null, place: small.length > 1 ? `${small.length} other places` : small[0].place,
        records: small.flatMap(p => p.records), names: small.map(p => p.place),
        timed: 0, minutes: small.length * share,
      });
    }
    for (const [kind, minutes] of Object.entries(ev.snapshot?.decisions.leave[date] ?? {})) {
      blocks.push({
        id: `${date}|l|${kind}`, project: catchAll(), leave: kind, minutes, timed: minutes, records: [],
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
const freeMinutes = c => Math.max(0, dayLength(c.date) - c.minutes);
const emptyMinutes = c => (c.date > today() ? 0 : freeMinutes(c));

/* the Days the open Report should add up to by now: what it says itself, or
   the working days of Settings less what was shortened and what is still to
   come; null when Settings turn that off */
function dueDays({ meta }, dates) {
  const declared = parseFloat(meta.days?.replace(',', '.'));
  if (declared >= 0) return { days: declared, soFar: false };
  if (!expectedDays()) return null;
  if (!reportWeeks(state.current ?? '')) return { days: expectedDays(), soFar: false };
  dates ??= boardNow();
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
function blockLines({ records, names }, room) {
  const lines = names?.length > 1 ? names.map(name => ({ label: null, records: [{ text: name }] })) : gist(records);
  const shown = lines.length > room ? lines.slice(0, Math.max(0, room - 1)) : lines;
  const rest = lines.slice(shown.length).reduce((s, l) => s + l.records.length, 0);
  const html = shown.map(l => (l.label
    ? `${esc(l.label)} <b>${l.records.length}</b>` : esc(l.records[0].text)));
  if (rest && room) html.push(`<i>${shown.length ? `and ${rest} more` : plural(rest, 'record')}</i>`);
  return html.map(l => `<span class="bkl">${l}</span>`).join('');
}

/* a Project's block whose work has no time: nothing was left of the day, or
   it was a weekend, and only the author knows */
const asksTime = b => Boolean(b.project && !b.leave && !b.minutes);
const ANSWERS = [60, 120, 240];

function blockHtml(b, colors) {
  const name = b.leave ?? b.project ?? placeName(b);
  const height = asksTime(b) ? 70 : Math.max(24, Math.round(b.minutes * BLOCK_SCALE));
  const tall = height >= 58;
  /* a long name takes a second line where there is one */
  const room = Math.max(0, Math.floor((height - (tall && name.length > 22 ? 42 : 24)) / LINE));
  const cls = ['bk', b.project ? '' : 'raw', b.leave ? 'away' : isSure(b) ? 'sure' : '', tall ? 'tall' : '',
    asksTime(b) ? 'asks' : '', b.id === bd.sel ? 'on' : ''].filter(Boolean).join(' ');
  return `<div class="${cls}" data-id="${esc(b.id)}" style="height:${height}px` +
    `${b.project ? `;--t:var(--c${colors[b.project] + 1})` : ''}">` +
    `<button class="bhit" aria-pressed="${b.id === bd.sel}" title="${esc(b.records.map(r => r.text).join('\n'))}">` +
    `<span class="bkh"><span class="bkn">${esc(name)}</span><span class="bkt">${timeText(b)}</span></span>` +
    `${asksTime(b) ? '' : b.leave ? `<span class="bkl"><i>counts under ${esc(b.project ?? 'no Project')}</i></span>`
      : blockLines(b, room)}</button>` +
    (asksTime(b) ? `<div class="bask"><span>How long was it?</span>${ANSWERS.map(m =>
      `<button data-took="${m}">${durationText(m)}</button>`).join('')}</div>`
      : b.project && !b.leave ? '<i class="bgrip" title="Drag to give it more or less time"></i>' : '') + '</div>';
}

const DAY_LENGTHS = [480, 360, 240, 120];

function columnHtml(c, colors) {
  const day = workDay(c.date);
  const [weekday, number] = day.label.split(' ');
  const late = day.weekday && c.date > today();
  const empty = emptyMinutes(c);
  const on = bd.free.includes(c.date) ? ' on' : '';
  const free = late && !c.minutes ? `<button class="bfree late${on}" data-free="${c.date}">Still to come` +
    '<small>leave planned?</small></button>'
    : empty >= 15 ? `<button class="bfree${on}" data-free="${c.date}" ` +
      `style="height:${Math.max(26, empty * BLOCK_SCALE)}px"><b>${durationText(empty)}</b> empty` +
      '<small>what was it?</small></button>' : '';
  const length = dayLength(c.date);
  const lengths = [...new Set([...DAY_LENGTHS, length])].sort((a, b) => b - a);
  const over = day.weekday && c.minutes > length + 0.5
    ? `<span class="bover" title="More than the day's ${durationText(length)}">${durationText(c.minutes)}</span>` : '';
  return `<section class="bcol${day.weekday && !late ? '' : ' we'}" data-date="${c.date}">` +
    `<h2><span>${weekday} <b>${number}</b></span>${over}${day.weekday && !(late && !c.minutes)
      ? `<select title="How long you worked that day" aria-label="Working time on ${day.label}">${lengths.map(m =>
        `<option value="${m}"${m === length ? ' selected' : ''}>${m ? durationText(m) : 'off'}</option>`).join('')}</select>`
      : ''}</h2>` +
    `<div class="bstack">${c.blocks.map(b => blockHtml(b, colors)).join('')}${free}</div></section>`;
}

const RECORD_ICONS = {
  commit: '<circle cx="8" cy="8" r="3"/><path d="M1 8h4M11 8h4"/>',
  session: '<path d="M2 3h12v8H7l-3 3v-3H2z"/>',
  capture: '<path d="M3 13l1-3 7-7 2 2-7 7z"/>',
};

function recordHtml(r, withPlace, out = false) {
  const used = Boolean(ev.snapshot.decisions.links[r.id]);
  const meta = [used ? 'in the text' : '', sameWorkAs(r) ? 'counted once' : '', r.minutes == null ? '' : durationText(r.minutes),
    withPlace && r.repo ? r.repo : ''].filter(Boolean).join(' · ');
  return `<div class="brec" data-record="${esc(r.id)}">` +
    `<svg viewBox="0 0 16 16" aria-hidden="true">${RECORD_ICONS[r.kind]}</svg>` +
    `<span class="brt">${esc(r.text)}</span>${meta ? `<span class="brm">${esc(meta)}</span>` : ''}` +
    (out ? '<button data-restore>Count it again</button>'
      : (used ? '' : '<button data-put title="Add it to This week as a bullet">Put in</button>') +
        '<button data-more aria-haspopup="menu" aria-label="More" title="What else to do with this record"></button>') + '</div>';
}

/* the chosen Project's records by date, folded as in its blocks */
const SHOWN = 4;
function recordsHtml(name, dates) {
  const days = dates.map(c => ({ ...c, block: c.blocks.find(b => b.project === name && !b.leave) }))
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

/* records left out belong to no Project any more, so every list ends with them */
function leftOutHtml() {
  const out = placedEvidence().filter(p => p.ignored).map(p => p.record);
  if (!out.length) return '';
  const open = bd.open.has('out');
  return `<button class="bfold" data-fold="out" aria-expanded="${open}"><span>Left out</span>` +
    `<span class="brm">${plural(out.length, 'record')}</span></button>` +
    (open ? `<div class="bin">${out.map(r => recordHtml(r, true, true)).join('')}</div>` : '');
}

/* one record of a place left out: the others read so far stay out, and the
   place is asked about again */
function countAgain(record) {
  const others = placedEvidence().filter(p => p.ignored && p.record.kind !== 'capture' && p.record.repo === record.repo)
    .map(p => p.record.id);
  takeStep('Counted again', d => {
    if (inPlaceLeftOut(record, d)) {
      d.out = d.out.filter(place => place !== record.repo);
      d.ignore = [...new Set([...d.ignore, ...others])];
    }
    d.ignore = d.ignore.filter(id => id !== record.id);
  });
}

/* each kind of right side has its own width, in percent */
const SIDES = { records: 34, email: 56, words: 54 };
const SIDE_LIMITS = [24, 76];
function sideWidths() {
  try {
    return { ...SIDES, ...JSON.parse(localStorage.getItem('boardsides')) };
  } catch {
    return SIDES;
  }
}
const sideWidth = () => sideWidths()[bd.pane ?? 'records'];
function setSide(percent) {
  const width = percent === null ? SIDES[bd.pane]
    : Math.max(SIDE_LIMITS[0], Math.min(SIDE_LIMITS[1], percent));
  try {
    localStorage.setItem('boardsides', JSON.stringify({ ...sideWidths(), [bd.pane]: width }));
  } catch { /* storage blocked: the divider just does not stay */ }
  applySides(width);
}
function applySides(width = sideWidth()) {
  $('pwrap').style.display = '';
  $('ewrap').style.flex = '1 1 0';
  $('pwrap').style.flex = `0 0 ${width}%`;
}

const MAIL_BUTTONS = '<span class="grow"></span><button id="bsubject" title="Copy the email subject line">Subject</button>' +
  '<button id="beml" title="Download as .eml: opens as a ready draft in classic Outlook">.eml</button>';

function renderSide(name, dates) {
  const count = dates.reduce((s, c) => s + (c.blocks.find(b => b.project === name && !b.leave)?.records.length ?? 0), 0);
  /* the time is settled: the Email takes the right side and the records go
     under the text they are for */
  const words = !$('bband').hidden && $('bmain').dataset.does === 'copy' && !bd.markdown;
  const pane = words ? 'words' : bd.side;
  $('pwrap').classList.toggle('records', pane === 'records');
  draw($('btabs'), (words ? '<b>Email</b>'
    : [['records', `Records <span>${count}</span>`], ['email', 'Email']].map(([side, label]) =>
      `<button data-side="${side}" class="${side === bd.side ? 'on' : ''}">${label}</button>`).join('')) +
    (pane === 'records' ? '' : MAIL_BUTTONS));
  if (bd.pane !== pane) {
    bd.pane = pane;
    applySides();
  }
  const list = $('brecords');
  const home = words ? $('btext') : $('pwrap');
  if (list.parentElement !== home) home.append(list);
  const key = `${state.current}|${name}`;
  const top = list.dataset.key === key ? list.scrollTop : 0;
  draw(list, recordsHtml(name, dates) + leftOutHtml());
  list.dataset.key = key;
  list.scrollTop = top;
}

/* while something waits for a Project, the strip is where it is answered */
function stripHtml({ heads, proposals, per }, colors, asked, estimates) {
  const asking = asked.length || bd.free.length;
  const { lines, sections } = splitSections($('editor').value);
  return heads.map((h, i) => {
    const minutes = per.get(h.name)?.minutes;
    const days = h.state === 'malformed' ? null : daysOf(h, proposals);
    const estimate = h.state === 'confirmed' && minutes ? estimates[h.name]?.days : undefined;
    const note = bd.leave ? 'count it here' : bd.free.length ? 'it was this' : asked.length ? `put ${asked.length > 1 ? 'them' : 'it'} here`
      : h.state === 'malformed' ? 'its heading needs Days'
        : [estimate !== undefined && !sameDays(estimate, h.days) ? `estimate ${fmtNum(estimate)}`
          : minutes ? durationText(minutes) : '', h.state === 'confirmed' ? 'confirmed' : 'not confirmed',
        workCount(lines, sections[i]) ? '' : 'no text yet']
          .filter(Boolean).join(' · ');
    return `<div class="bp${i === bd.at && !asking ? ' on' : ''}" data-at="${i}" ` +
      `style="--t:var(--c${colors[h.name] + 1})"><button class="bpd" title="Type the Days">${
        days === null ? '?' : fmtNum(days)}</button>` +
      `<button class="bpw">${asked.length && i < 9 ? `<kbd>${i + 1}</kbd>` : ''}<span class="bpn">${esc(h.name)}</span>` +
      `<small>${note}</small></button>` +
      '<button class="bpmore" title="Rename, move or remove" aria-label="Rename, move or remove" aria-haspopup="menu"></button></div>';
  }).join('');
}

const KEY = '<span class="bkey"><i class="sure"></i>recorded or set by you</span>' +
  '<span class="bkey"><i></i>≈ estimated from records</span><span class="bkey"><i class="raw"></i>no Project yet</span>';

/* the line under the board: the question, what is chosen, or the key */
function lineHtml(asked, chosen, names, dates) {
  if (bd.leave) {
    return '<b>Which Project does leave count under?</b><span>Pick it below; the choice is kept.</span>' +
      '<span class="grow"></span><button data-cancel>Cancel</button>';
  }
  if (bd.free.length) {
    const free = dates.filter(c => bd.free.includes(c.date));
    const most = Math.max(...free.map(freeMinutes));
    const short = c => workDay(c.date).label.split(' ').slice(0, 2).join(' ');
    /* only leave can be known of a day still to come */
    const known = free.every(c => c.date <= today());
    return `<b>${free.map(short).join(', ')}</b>` + (known ? '<input id="bwhat" autocomplete="off" ' +
      'placeholder="What was it? For example: 1h planning meeting" ' +
      `title="Enter puts it under ${esc(catchAll() ?? 'the Project it names')}; or pick a Project below" ` +
      'aria-label="What the empty time was">' : '') +
      `<span class="bamount" title="How much of the empty time">${[...ANSWERS.filter(m => m < most), null].map(m =>
        `<button data-amount="${m ?? ''}" class="${m === bd.amount ? 'on' : ''}">${m ? durationText(m) : 'all of it'}</button>`)
        .join('')}</span>${known ? '<span>or</span>' : ''}${(bd.kinds ?? LEAVE_KINDS).map(k =>
        `<button data-leave="${esc(k)}">${esc(k)}</button>`).join('')}` +
      '<span class="grow"></span><button data-cancel>Cancel</button>';
  }
  if (asked.length > 1) {
    return `<b>Where do these ${asked.length} belong?</b><span class="bchips">${asked.map(p =>
      `<button data-alone="${esc(p.place)}" title="Ask about it on its own: ${esc(p.records.map(r => r.text).join('; '))}">` +
      `${esc(p.place)}</button>`).join('')}</span><span class="grow"></span><button data-out>Not for the Report</button>`;
  }
  if (asked.length) {
    const [{ place, records }] = asked;
    const note = records[0].kind === 'capture';
    return `<b>Where does ${note ? `“${esc(records[0].text)}”` : esc(place)} belong?</b><span>` +
      (note ? 'Pick a Project below.' : `Pick a Project below: ${records.length === 1 ? 'its record goes'
        : `all ${records.length} records go`} there, now and in later weeks.`) +
      '</span><span class="grow"></span><button data-out>Not for the Report</button>';
  }
  if (chosen?.b.leave) {
    const { b, date } = chosen;
    return `<b>${workDay(date).label}, ${esc(b.leave)}: ${timeText(b)}</b><span>counts under ${esc(b.project ?? 'no Project')}` +
      '</span><span class="grow"></span><button data-unleave>Remove the leave</button>';
  }
  if (chosen) {
    const { b, date } = chosen;
    const estimated = b.records.filter(r => r.minutes == null).length;
    const how = b.set ? 'set by you' : [b.timed ? `${durationText(b.timed)} recorded` : '',
      b.minutes > b.timed ? `${aboutText(b.minutes - b.timed)} estimated from ${plural(estimated, 'record')}` : '']
      .filter(Boolean).join(', ');
    return `<b>${workDay(date).label}, ${esc(b.project)}: ${timeText(b) || 'no time yet'}</b>` +
      `<span>${how}</span><span class="grow"></span>` +
      '<button data-by="-15">− 15m</button><button data-by="15">+ 15m</button>' +
      (b.records.filter(r => r.kind === 'capture').length === 1 ? '<button data-unnote>Remove the note</button>' : '') +
      `<select data-move title="Give this day's records to another Project"><option value="">Move to…</option>${
        names.filter(n => n !== b.project).map(n => `<option>${esc(n)}</option>`).join('')}</select>`;
  }
  const { notices } = sourceNotes();
  const read = ev.snapshot?.refreshed
    ? `<button id="bread" class="${notices ? 'warn' : ''}" title="Where the records come from">Records read ${
      timeLabel(ev.snapshot.refreshed)}${notices ? ` · ${plural(notices, 'notice')}` : ''}</button>`
    : '<button id="bread">Records not read yet: read them</button>';
  const alone = ev.snapshot?.refreshed && !Object.keys(ev.snapshot.machines).length;
  return `${KEY}<span class="grow"></span>${alone
    ? '<span>Commits and sessions join in once the helper runs here</span><button data-helper>Set it up</button>' : ''}${read}`;
}

function renderBoard() {
  /* the last Report's associations must not color this one */
  if (state.current && !ev.ready) return;
  const file = state.current;
  const weeks = file && reportWeeks(file);
  $('bname').textContent = weeks ? weekName(weeks) : file ?? 'No Report open';
  $('bdates').textContent = weeks ? shortDates(weeks) : '';
  $('bdates').title = weeks ? periodDates(weeks) : '';
  $('bfolder').textContent = state.dir?.name ?? '';
  const order = reportsInOrder(state.files);
  const here = order.findIndex(r => r.file === file);
  $('bprev').disabled = here < 1;
  $('bnext').disabled = here < 0 || here >= order.length - 1;
  if (!weeks) {
    for (const id of ['bspan', 'bweek', 'bline', 'bband', 'bmain', 'bconfirm', 'bfold', 'bpadd']) $(id).hidden = true;
    $('bnote').textContent = '';
    for (const id of ['btotal', 'bstrip', 'btabs', 'brecords']) draw($(id), '');
    $('pwrap').classList.remove('records');
    document.body.classList.remove('fields');
    $('bfields').innerHTML = $('bfields').dataset.key = '';
    return;
  }
  if (bd.file !== file) {
    Object.assign(bd, {
      file, at: 0, week: 0, sel: null, free: [], leave: null, kinds: null, alone: new Set(), open: new Set(), folded: null,
    });
    /* read ahead, so the choices do not move under the pointer later */
    readLeaveKinds().then(kinds => {
      bd.kinds = kinds;
      if (bd.free.length) renderBoard();
    });
  }
  $('bfold').hidden = false;
  const { heads, per, proposals } = currentEstimate();
  bd.at = Math.max(0, Math.min(bd.at, heads.length - 1));
  const colors = projectColors(heads.map(h => h.name));
  const placed = placedEvidence();
  const places = openPlaces(placed);
  const asked = askedPlaces(places);
  const every = boardDates({ per, placed });
  const shown = every.filter(c => workDay(c.date).weekday || c.blocks.length);
  const weekOf = date => Math.floor(every.findIndex(c => c.date === date) / 7);
  /* a question or a choice brings its own week up */
  const chosenDate = every.find(c => c.blocks.some(b => b.id === bd.sel && b.id !== 'few'))?.date;
  if (chosenDate && bd.shownFor !== bd.sel) bd.week = weekOf(chosenDate);
  bd.shownFor = bd.sel;
  const dates = shown.filter(c => weekOf(c.date) === bd.week);
  draw($('bspan'), spanHtml(every, weeks));
  $('bpadd').hidden = false;
  $('bweek').style.gridTemplateColumns = dates
    .map(c => `minmax(0, ${workDay(c.date).weekday ? 1 : 0.78}fr)`).join(' ');
  draw($('bweek'), dates.map(c => columnHtml(c, colors)).join(''));
  const chosen = every.flatMap(c => c.blocks.filter(b => (b.project || b.leave) && b.id === bd.sel).map(b => ({ b, date: c.date })))[0];
  bd.free = bd.free.filter(date => shown.some(c => c.date === date && freeMinutes(c)));
  const asking = asked.length > 0 || bd.free.length > 0;
  $('bline').classList.toggle('ask', asking);
  renderLine(lineHtml(asked, chosen, heads.map(h => h.name), shown));
  $('bstrip').classList.toggle('ask', asking);
  renderFields();
  const estimates = estimateOf({ heads, placed, confirmed: new Set() });
  /* a Project can get its new name while its tile has the focus */
  const focused = [...$('bstrip').children].findIndex(tile => tile.querySelector('.bpw') === document.activeElement);
  draw($('bstrip'), stripHtml({ heads, proposals, per }, colors, asked, estimates));
  if (focused >= 0) $('bstrip').children[focused]?.querySelector('.bpw')?.focus({ preventScroll: true });
  const settled = heads.every(h => h.state === 'confirmed' || h.state === 'malformed');
  const folded = bd.folded ?? settled;
  $('bmain').textContent = settled ? 'Copy email'
    : places.length ? `Place ${plural(places.length, 'thing')}` : 'Yes, that was my week';
  $('bmain').dataset.does = settled ? 'copy' : places.length ? 'place' : 'confirm';
  $('bmain').hidden = !heads.length;
  $('bconfirm').hidden = settled || !places.length;
  $('bnote').textContent = settled ? '' : uncounted(every);
  $('bweek').hidden = $('bline').hidden = folded && !asking;
  $('bspan').hidden = $('bweek').hidden || every.length <= 7;
  $('bband').hidden = !folded || asking;
  draw($('bband'), bandHtml(shown, colors));
  $('bfold').textContent = folded ? 'Show the week' : 'Hide the week';
  renderSide(heads[bd.at]?.name, every);
  const total = heads.reduce((s, h) => s + (daysOf(h, proposals) ?? 0), 0);
  const due = dueDays(parseReport($('editor').value), every);
  draw($('btotal'), `<b>${fmtNum(total)}</b>${due ? ` of ${fmtNum(due.days)}` : ''} days${due?.soFar ? ' so far' : ''}`);
}

/* the weeks of a longer Report, and what each still waits for */
function spanHtml(every, { year, first }) {
  return Array.from({ length: every.length / 7 }, (_, i) => {
    const open = every.slice(7 * i, 7 * i + 7).flatMap(c => c.blocks)
      .reduce((s, b) => s + (b.project ? Number(asksTime(b)) : b.records.length), 0);
    return `<button data-week="${i}" class="${i === bd.week ? 'on' : ''}" title="${
      esc(periodDates({ year, first: first + i, last: first + i }))}">Week ${first + i}${open ? ` · ${open} open` : ''}</button>`;
  }).join('');
}

/* the line is drawn again while the author types in it */
function renderLine(html) {
  const typed = $('bwhat');
  const kept = typed && { value: typed.value, at: typed.selectionStart, focus: document.activeElement === typed };
  draw($('bline'), html);
  const input = $('bwhat');
  if (!kept || !input) return;
  input.value = kept.value;
  if (kept.focus) input.focus({ preventScroll: true });
  input.setSelectionRange(kept.at, kept.at);
}

/* the folded board: each day as one band of its colors */
const bandHtml = (dates, colors) => dates.map(c => `<span><em>${workDay(c.date).label.split(' ')[0]}</em><i>${
  c.blocks.filter(b => b.project && b.minutes).map(b =>
    `<u style="flex:${b.minutes};background:var(--c${colors[b.project] + 1})" title="${esc(b.project)}, ${timeText(b)}"></u>`)
    .join('')}</i></span>`).join('');

/* ----------------------------------------------------------- the Projects */

const heads = () => splitSections($('editor').value).sections.map(s => parseHeading(s.name));

function typeName(cell, value, done) {
  typeOnTile(cell, { className: 'bpname', value }, 'Name of the Project: Enter keeps it, Escape cancels', text => {
    const name = text.replace(/\s+/g, ' ');
    if (name && name !== value) done(name);
  });
}

/* the Project that has this name already, unless it is the i-th */
const takenName = (name, i = -1) =>
  heads().find((h, at) => at !== i && h.name.toLowerCase() === name.toLowerCase())?.name;

/* earlier Reports keep the old name; in History the two stay one Project.
   Part of the step before it, so Undo waits for it and takes it back */
async function followRename(step, old, name) {
  const others = state.files.filter(f => reportWeeks(f) && f !== state.current);
  try {
    const texts = await Promise.all(others.map(f => readFile(f).catch(() => '')));
    const known = Object.entries(ev.aliases).filter(([from]) => from !== normKey(name));
    const used = known.some(([, to]) => normKey(to) === normKey(old)) ||
      texts.some(t => parseReport(t).projects.some(p => p.name === old));
    const change = {};
    if (known.length < Object.keys(ev.aliases).length) change[name] = undefined;
    if (used && normKey(old) !== normKey(name)) change[old] = name;
    if (!Object.keys(change).length) return;
    step.aliases = await changeAliases(change);
    ev.aliases = await readAliases();
  } catch (e) {
    setStatus('History keeps the old name apart: ' + e.message);
  }
}

/* the name changes wherever the old one stood for the Project: this Report's
   decisions, what is remembered for the next ones, and from the newest Report
   on the Backlog */
function renameProject(i, name) {
  if (!canDecide()) return;
  const taken = takenName(name, i);
  if (taken) {
    setStatus(`There is already a Project named ${taken}`);
    return;
  }
  const old = heads()[i].name;
  /* another Project with this name keeps the entries */
  const planned = backlogShown() && (bl.text !== null || bl.edits.size > 0) &&
    !heads().some((h, at) => at !== i && normKey(h.name) === normKey(old));
  let step;
  stepWithBacklog('Not renamed', planned, async file => {
    if (heads()[i]?.name !== old) return;
    let backlog;
    if (planned) {
      backlog = await changeBacklog(headingsRenamed(await readBacklog() ?? '', backlogOf(old), name));
      if (!await stillThere(file, i, old, backlog)) return;
    }
    const kept = takeRename(i, name, backlog);
    step = steps.at(-1);
    await kept;
  }, () => step && followRename(step, old, name));
}

/* the Report can be loaded from disk while the Backlog is written; what was
   written for a Project that is not there any more is taken back */
async function stillThere(file, i, name, backlog) {
  if (sameReport(file) && heads()[i]?.name === name) return true;
  await changeBacklog(backlog);
  return false;
}

function takeRename(i, name, backlog) {
  const old = heads()[i].name;
  const known = ev.associations;
  const change = { hints: { [hintKey(old)]: name }, colors: { [name]: known.colors?.[old] } };
  for (const field of ['repos', 'hints', 'home']) {
    for (const [key, to] of Object.entries(known[field] ?? {})) {
      if (to === old) (change[field] ??= {})[key] = name;
    }
  }
  if (old === catchAll()) change.home = { leave: name };
  return takeStep(`${old} is now ${name}`, d => {
    for (const [id, to] of Object.entries(d.assign)) if (to === old) d.assign[id] = name;
    for (const day of Object.values(d.time)) {
      if (old in day) [day[name], day[old]] = [day[old], undefined];
      if (day[old] === undefined) delete day[old];
    }
    if (old in d.settled) {
      d.settled[name] = d.settled[old];
      delete d.settled[old];
    }
    /* its proposal moves with it, so the figure stays an untouched one */
    const { proposals } = ev.snapshot;
    if (proposals[old]) proposals[name] = proposals[old];
    const { lines, sections } = splitSections($('editor').value);
    const { start } = sections[i];
    lines[start] = lines[start].replace(old, () => name);
    setText($('editor'), lines.join('\n'));
  }, change, { backlog, held: true });
}

function addProjectNamed(name) {
  const taken = takenName(name);
  if (taken) {
    setStatus(`There is already a Project named ${taken}`);
    return;
  }
  takeStep(`${name} added`, () => {
    const text = $('editor').value.replace(/\n*$/, '');
    setText($('editor'), `${text}\n\n${newProjectLines(name).join('\n')}`);
  });
  Object.assign(bd, { at: heads().length - 1, sel: null });
  /* what was planned for it is why it is back */
  if (!backlogShown() || !countEntries(backlogText(bl.text ?? '', backlogOf(name)))) return;
  bd.open.add('backlog');
  if (bd.markdown) showMarkdown(false);
  else renderBoard();
}

/* the Projects that only have planned work, or a new name */
function openAddMenu() {
  const askName = () => {
    const cell = document.createElement('div');
    $('bstrip').append(cell);
    typeName(cell, '', addProjectNamed);
  };
  const waiting = backlogShown()
    ? waitingProjects(bl.text ?? '', heads().map(h => h.name), n => resolveAlias(n, ev.aliases)) : [];
  if (!waiting.length) {
    askName();
    return;
  }
  popUnder($('bpadd'), [popHead('Waiting in the Backlog'),
    ...waiting.map(w => popItem(`${w.project} · ${w.entries}`, () => addProjectNamed(w.project),
      `${w.entries} planned: adds the Project and opens its Backlog`)),
    popItem('Another name…', askName)]);
}

function moveProject(i, by) {
  const all = heads();
  /* the step before it can still change which Project is where */
  if (bd.holding || !all[i + by]) return;
  takeStep(`${all[i].name} moved`, () => moveSection(i, by));
  Object.assign(bd, { at: i + by, sel: null });
  renderBoard();
}

/* every entry under a Project's Upcoming, in whatever shape its text is */
function plannedIn({ lines, sections }, i) {
  const body = lines.slice(sections[i].start + 1, sections[i].end).join('\n');
  return splitBody(body).filter(([role]) => role === 'upcoming').flatMap(([, text]) => movableEntries(text));
}

function removeProject(i) {
  if (!canDecide()) return;
  const now = splitSections($('editor').value);
  const { lines, sections } = now;
  const { name } = parseHeading(sections[i].name);
  const planned = plannedIn(now, i).length > 0;
  const keeps = planned && backlogShown();
  const records = placedEvidence().filter(p => p.project === name).length;
  const home = name === catchAll();
  const left = catchAll(heads().filter((h, at) => at !== i).map(h => h.name));
  const away = home && !left ? Object.keys(ev.snapshot?.decisions.leave ?? {}).length : 0;
  const losing = new Intl.ListFormat('en-GB').format([
    workCount(lines, sections[i]) ? 'its text' : '', planned && !keeps ? `its ${settings.labels.upcoming}` : '',
    records ? plural(records, 'record') : '', away ? `the leave of ${plural(away, 'day')}` : ''].filter(Boolean));
  if ((losing || keeps) && !confirm(`Remove ${name} from this Report${losing ? `, with ${losing}` : ''}? ` +
    (keeps ? `Its ${settings.labels.upcoming} moves to the Backlog. ` : '') +
    (records ? 'The records wait for another Project, and ' : '') + 'Undo brings it back.')) return;
  stepWithBacklog('Not removed', keeps, async file => {
    if (heads()[i]?.name !== name) return;
    let backlog;
    if (keeps) {
      const entries = plannedIn(splitSections($('editor').value), i);
      backlog = await changeBacklog(intoBacklog(backlogOf(name), entries));
      if (!await stillThere(file, i, name, backlog)) return;
    }
    await takeRemoval(i, home, left, backlog);
  });
}

function takeRemoval(i, home, left, backlog) {
  const { lines, sections } = splitSections($('editor').value);
  const { name } = parseHeading(sections[i].name);
  const kept = takeStep(`${name} removed`, d => {
    for (const [id, to] of Object.entries(d.assign)) if (to === name) delete d.assign[id];
    for (const day of Object.values(d.time)) delete day[name];
    delete d.settled[name];
    lines.splice(sections[i].start, sections[i].end - sections[i].start);
    setText($('editor'), lines.join('\n'));
    if (home && left) writeLeaveLines({}, d.leave);
    else if (home) d.leave = {};
  }, null, { backlog, held: true });
  Object.assign(bd, { at: Math.max(0, i - 1), sel: null });
  renderBoard();
  return kept;
}

function openProjectMenu(anchor, i) {
  const all = heads();
  popUnder(anchor, [
    popItem('Rename…', () => typeName($('bstrip').children[i].querySelector('.bpw'), all[i].name,
      name => renameProject(i, name))),
    ...(i ? [popItem('Move left (Alt+Left)', () => moveProject(i, -1))] : []),
    ...(i < all.length - 1 ? [popItem('Move right (Alt+Right)', () => moveProject(i, 1))] : []),
    popItem('Remove…', () => removeProject(i)),
  ]);
}

/* ------------------------------------------------------------- the header */

function popItem(label, act, title = '') {
  const b = document.createElement('button');
  Object.assign(b, { textContent: label, title, onclick: () => { $('bmenu').hidePopover(); act(); } });
  return b;
}
const popHead = text => Object.assign(document.createElement('h4'), { textContent: text });

/* shows the shared menu under what opened it, inside the window */
function popUnder(anchor, items) {
  $('bmenu').replaceChildren(...items);
  $('bmenu').showPopover();
  placeUnder($('bmenu'), anchor);
  $('bmenu').querySelector('button')?.focus();
}
function placeUnder(pop, anchor, side = 'right') {
  const at = anchor.getBoundingClientRect();
  const box = pop.getBoundingClientRect();
  const left = side === 'right' ? at.right - box.width : at.left;
  pop.style.left = `${Math.max(8, Math.min(left, innerWidth - box.width - 8))}px`;
  pop.style.top = `${Math.max(8, Math.min(at.bottom + 2, innerHeight - box.height - 8))}px`;
}

function refreshNow() {
  if (!reportWeeks(state.current ?? '')) {
    setStatus('Open a Report first');
    return;
  }
  setStatus('Reading Evidence…');
  refreshEvidence().catch(e => setStatus('Refresh failed: ' + e.message));
}

const openMenu = () => popUnder($('bmore'), [
  popItem('Refresh the records', refreshNow, 'Read the Capture file and the machine summaries into this Report'),
  popItem('Where the records come from', () => openSources($('bmore'))),
  popItem('Agent prompt…', () => openPrompt().catch(e => setStatus('No Agent prompt: ' + e.message)),
    'Instructions for an AI agent of your choice to suggest wording'),
  popItem('History', openHistory),
  popItem('Settings…', openSettings),
  popItem('Storage…', openStorage, 'Another folder, import and export'),
  popItem(`Theme: ${uiTheme()}`, nextUiTheme, 'Follow the system, light or dark'),
  popItem('Keyboard shortcuts', () => $('helpview').classList.add('open')),
]);

/* what the last Refresh read and could not read; notices are what the
   author may want to act on */
function sourceNotes() {
  const snap = ev.snapshot;
  if (!snap?.refreshed) return { lines: [], notices: 0 };
  const lines = [
    ...freshnessLines(snap, periodDays(state.current)),
    ...staleNotes(snap.origins).map(text => ({ text, cls: 'warn' })),
    ...(snap.bad ?? []).map(({ line, text }) => ({
      text: `capture.txt line ${line} has no readable date: "${text}"; fix it in the file`, cls: 'warn',
    })),
  ];
  return { lines, notices: lines.filter(l => l.cls === 'warn').length };
}

function openSources(anchor) {
  const { lines } = sourceNotes();
  popUnder(anchor, [
    popHead(ev.snapshot?.refreshed ? `Read ${timeLabel(ev.snapshot.refreshed)}` : 'Not read yet'),
    ...lines.map(({ text, cls }) => Object.assign(document.createElement('p'), { textContent: text, className: cls ?? '' })),
    popItem('Refresh the records', refreshNow),
  ]);
}

/* "14 to 20 Dec 2026"; the year or month is said once where it is the same */
function shortDates({ year, first, last }) {
  const [from, to] = [isoMonday(year, first), new Date(isoMonday(year, last).getTime() + 6 * DAY_MS)];
  const text = (d, parts) => [d.getUTCDate(), MONTHS[d.getUTCMonth()], d.getUTCFullYear()].slice(0, parts).join(' ');
  const same = from.getUTCFullYear() !== to.getUTCFullYear() ? 3 : from.getUTCMonth() !== to.getUTCMonth() ? 2 : 1;
  return `${text(from, same)} to ${text(to, 3)}`;
}

const weekName = weeks => `Week${weeks.last > weeks.first ? 's' : ''} ${periodLabel(weeks)}`;

/* the folder's Reports, earliest first */
const reportsInOrder = files => files.filter(reportWeeks)
  .map(file => ({ file, ...reportWeeks(file) }))
  .sort((a, b) => a.year - b.year || a.first - b.first);

function openReportFile(file) {
  $('bweeks').hidePopover();
  openReport(file).catch(e => setStatus('Open failed: ' + e.message));
}

function stepWeek(by) {
  const all = reportsInOrder(state.files);
  const next = all[all.findIndex(r => r.file === state.current) + by];
  if (next) openReportFile(next.file);
}

/* every week the author has, owes or could start, latest first, then the
   files that are no Reports */
async function openWeekList() {
  const files = await listFiles();
  state.files = files;
  renderBoard();
  const leave = await readLeave();
  const missing = missingWeeks(files, suggestedWeek(new Date()), leave.weeks);
  showMissingCount(files, leave.weeks);
  const button = (label, act, title = '') => Object.assign(document.createElement('button'),
    { textContent: label, title, onclick: act });
  const row = (title, note, cls, buttons, open) => {
    const el = document.createElement('div');
    el.className = `bwrow ${cls}`;
    const main = document.createElement(open ? 'button' : 'span');
    main.className = 'bwopen';
    if (open) main.onclick = open;
    main.append(Object.assign(document.createElement('b'), { textContent: title }),
      Object.assign(document.createElement('small'), { textContent: note }));
    el.append(main, ...buttons);
    return el;
  };
  const failed = what => e => setStatus(`${what} failed: ${e.message}`);
  const weeks = [
    ...reportsInOrder(files).map(r => ({ ...r, el: row(weekName(r),
      [shortDates(r), ...overlapProblems(r.file, files)].join(' · '), r.file === state.current ? 'on' : '', [],
      () => openReportFile(r.file)) })),
    ...missing.map(({ year, week }) => ({ year, first: week, el: row(`Week ${week}`,
      `${shortDates({ year, first: week, last: week })} · missing`, 'missing', [
        button('Create', () => {
          $('bweeks').hidePopover();
          createReport({ year, first: week, last: week }).catch(failed('New week'));
        }),
        button('Leave', () => toggleLeave(leaveKey(year, week)).then(openWeekList).catch(failed('Leave')),
          'You were off that week: no Report is due'),
      ]) })),
  ].sort((a, b) => b.year - a.year || b.first - a.first);
  const top = document.createElement('div');
  top.className = 'bwtop';
  top.append(button('New week…', () => { $('bweeks').hidePopover(); openNewWeek(); }),
    ...(state.current ? [button('Rename this file…', () => { $('bweeks').hidePopover(); renameReport(); })] : []));
  $('bweeks').replaceChildren(top, ...weeks.map(w => w.el), ...files.filter(f => !reportWeeks(f))
    .map(f => row(f, notReportReason(f), f === state.current ? 'on other' : 'other', [], () => openReportFile(f))));
  if (!$('bweeks').matches(':popover-open')) $('bweeks').showPopover();
  placeUnder($('bweeks'), $('bname'), 'left');
  $('bweeks').querySelector('.on')?.scrollIntoView({ block: 'nearest' });
}

/* a block leads to its Project and, in the list, to its day */
function chooseBlock(id) {
  bd.sel = bd.sel === id ? null : id;
  bd.free = [];
  const name = projectOf(bd.sel);
  if (name) Object.assign(bd, { at: projectIndex(name), side: 'records' });
  renderBoard();
  document.querySelector('#brecords .bday.on')?.scrollIntoView({ block: 'nearest' });
}

const projectOf = id => (id?.split('|')[1] === 'p' ? id.split('|').slice(2).join('|') : null);

/* the strip's Project i: the answer to a question, or the one to look at */
function chooseProject(i) {
  const heads = splitSections($('editor').value).sections;
  if (!heads[i]) return;
  const { name } = parseHeading(heads[i].name);
  if (bd.leave) {
    takeLeave(bd.leave, name);
    return;
  }
  if (bd.free.length) {
    if ($('bwhat')) fillEmpty($('bwhat').value, name);
    return;
  }
  if (askedPlaces(openPlaces(placedEvidence())).length) {
    answerPlaces(name);
    return;
  }
  Object.assign(bd, { at: i, sel: null });
  renderBoard();
  if (bd.markdown) jumpTo(heads[i].start);
}

/* in the Markdown view the Project at the caret is the chosen one */
function followCaret() {
  if (!bd.markdown) return;
  const ed = $('editor');
  const line = ed.value.slice(0, ed.selectionStart).split('\n').length - 1;
  const at = splitSections(ed.value).sections.findIndex(s => line >= s.start && line < s.end);
  if (at < 0 || at === bd.at) return;
  Object.assign(bd, { at, sel: null });
  renderBoard();
}

function showMarkdown(on, select = false) {
  bd.markdown = on;
  try {
    localStorage.setItem('boardmarkdown', on ? '1' : '');
  } catch { /* storage blocked: the choice just does not stay */ }
  renderBoard();
  if (on) jumpTo(splitSections($('editor').value).sections[bd.at]?.start ?? 0, select);
}

const recordById = id => ev.snapshot?.records.find(r => r.id === id);

/* the rarer things to do with one record */
function openRecordMenu(anchor, record) {
  const placed = placedEvidence();
  const project = placed.find(p => p.record.id === record.id)?.project;
  const names = [...new Set(currentEstimate().heads.map(h => h.name))].filter(n => n !== project);
  const others = sameWorkAs(record) ? [] : placed.filter(p => p.project === project &&
    p.record.date === record.date && p.record.id !== record.id).map(p => p.record);
  const [item, head] = [popItem, popHead];
  const used = ev.snapshot.decisions.links[record.id];
  popUnder(anchor, [
    head('Move to'), ...names.map(n => item(n, () => moveRecord(record, n))),
    ...(others.length ? [head('Same work as'), ...others.map(o => item(o.text,
      () => takeStep('Counted once', d => { d.same.push([record.id, o.id]); })))] : []),
    ...(sameWorkAs(record) ? [item('Count it on its own',
      () => takeStep('Counted on its own', d => { d.same = d.same.filter(ids => !ids.includes(record.id)); }))] : []),
    ...(used ? [item('Not in the text',
      () => takeStep('Not in the text', d => { delete d.links[record.id]; }))] : []),
    item('Leave it out of this Report', () => takeStep('Left out of this Report', d => {
      delete d.assign[record.id];
      d.same = d.same.filter(ids => !ids.includes(record.id));
      d.ignore.push(record.id);
    })), ...(record.kind === 'capture'
      ? [item('Remove it from capture.txt', () => removeNote(record))] : []),
  ]);
}

/* a block dropped on a Project of the strip goes there */
function startBlockDrag(e) {
  if (e.target.closest('.bgrip')) {
    startStretch(e);
    return;
  }
  const block = e.target.closest('.bk');
  if (!block || e.button || e.target.closest('.bask')) return;
  const from = { x: e.clientX, y: e.clientY };
  let ghost = null;
  const under = m => document.elementsFromPoint(m.clientX, m.clientY)
    .map(n => n.closest('#bstrip .bp')).find(Boolean);
  const move = m => {
    if (!ghost) {
      if (Math.hypot(m.clientX - from.x, m.clientY - from.y) < 7) return;
      ghost = block.cloneNode(true);
      ghost.classList.add('ghost');
      ghost.style.width = `${block.offsetWidth}px`;
      document.body.append(ghost);
      $('bstrip').classList.add('drop');
    }
    ghost.style.left = `${m.clientX - 40}px`;
    ghost.style.top = `${m.clientY - 14}px`;
    const hot = under(m);
    for (const b of $('bstrip').children) b.classList.toggle('hot', b === hot);
  };
  const stop = m => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', stop);
    removeEventListener('pointercancel', stop);
    if (!ghost) return;
    ghost.remove();
    $('bstrip').classList.remove('drop');
    /* the click that ends a drag is not a choice */
    addEventListener('click', c => c.stopPropagation(), { capture: true, once: true });
    setTimeout(() => dispatchEvent(new Event('click')));
    const to = m.type === 'pointerup' && under(m);
    if (!to) { renderBoard(); return; }
    const name = parseHeading(splitSections($('editor').value).sections[to.dataset.at].name).name;
    if (projectOf(block.dataset.id)) {
      moveBlock(block.dataset.id, name);
      bd.sel = null;
    } else {
      bd.sel = block.dataset.id;
      answerPlaces(name);
    }
    renderBoard();
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', stop);
  addEventListener('pointercancel', stop);
}

/* the records of a Project's block */
function boardRecords(id) {
  const date = id.split('|')[0];
  return placedEvidence().filter(p => p.project === projectOf(id) && p.record.date === date).map(p => p.record);
}

/* the block beside the chosen one: dx columns along, dy blocks down */
function moveChoice(dx, dy) {
  const cols = [...$('bweek').children].map(c => [...c.querySelectorAll('.bk')].map(b => b.dataset.id));
  let col = cols.findIndex(c => c.includes(bd.sel));
  let row = col < 0 ? 0 : cols[col].indexOf(bd.sel) + dy;
  if (col < 0) [col, dx] = [-1, 1];
  if (dx) {
    do col += dx; while (cols[col] && !cols[col].length);
  }
  if (!cols[col]) return;
  row = Math.max(0, Math.min(row, cols[col].length - 1));
  if (cols[col][row] === bd.sel) return;
  bd.sel = null;
  chooseBlock(cols[col][row]);
}

const MOVES = {
  ArrowLeft: [-1, 0], h: [-1, 0], ArrowRight: [1, 0], l: [1, 0],
  ArrowUp: [0, -1], k: [0, -1], ArrowDown: [0, 1], j: [0, 1],
};

function boardKeydown(e) {
  if (e.defaultPrevented || document.querySelector('.modal.open, #histview.open')) return;
  const mod = e.ctrlKey || e.metaKey;
  /* a line being typed has its own history, the browser's */
  if (mod && /^[zy]$/i.test(e.key) && !e.target.matches('input, #diskview')) {
    e.preventDefault();
    if (e.shiftKey || e.key.toLowerCase() === 'y') redoStep();
    else undoStep();
    return;
  }
  if (e.altKey && !mod && /^Arrow(Left|Right)$/.test(e.key) && !e.target.closest('#editor')) {
    e.preventDefault();
    moveProject(bd.at, e.key === 'ArrowLeft' ? -1 : 1);
    return;
  }
  if (mod || e.altKey || /^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName) || e.target.closest('#bmenu')) return;
  if (e.key === 'Escape') {
    Object.assign(bd, { sel: null, free: [], leave: null });
    renderBoard();
    $('bmain').focus();
  } else if (/^[1-9]$/.test(e.key)) chooseProject(e.key - 1);
  else if (e.key === 'x') leaveOutPlaces();
  else if (e.key === 'u') undoStep();
  else if (e.key === 'i') writeText();
  else if (e.key === 'b') foldBacklog();
  else if (/^[-+=]$/.test(e.key)) nudge(e.key === '-' ? -STEP : STEP);
  else if (MOVES[e.key]) moveChoice(...MOVES[e.key]);
  else return;
  e.preventDefault();
}

function initBoard() {
  $('bstrip').addEventListener('click', e => {
    const b = e.target.closest('[data-at]');
    if (!b) return;
    const asked = bd.free.length || askedPlaces(openPlaces(placedEvidence())).length;
    if (e.target.matches('.bpmore')) openProjectMenu(e.target, Number(b.dataset.at));
    else if (!asked && e.target.matches('button.bpd')) typeDays(e.target, Number(b.dataset.at));
    else if (e.target.closest('button')) chooseProject(Number(b.dataset.at));
  });
  $('bspan').addEventListener('click', e => {
    const b = e.target.closest('[data-week]');
    if (!b) return;
    Object.assign(bd, { week: Number(b.dataset.week), sel: null });
    renderBoard();
  });
  $('bweek').addEventListener('pointerdown', startBlockDrag);
  $('bmain').addEventListener('click', () => {
    if ($('bmain').dataset.does === 'copy') copyNow();
    else if ($('bmain').dataset.does === 'confirm') confirmWeek();
    else {
      askNext();
      renderBoard();
    }
  });
  $('bconfirm').addEventListener('click', confirmWeek);
  $('bfold').addEventListener('click', () => {
    bd.folded = !$('bweek').hidden;
    bd.sel = null;
    renderBoard();
  });
  $('bline').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'bread') {
      if (ev.snapshot?.refreshed) openSources(b);
      else refreshNow();
    } else if ('helper' in b.dataset) openSettings();
    else if ('out' in b.dataset) leaveOutPlaces();
    else if (b.dataset.by) nudge(Number(b.dataset.by));
    else if ('amount' in b.dataset) {
      bd.amount = Number(b.dataset.amount) || null;
      renderBoard();
      $('bwhat')?.focus({ preventScroll: true });
    } else if ('cancel' in b.dataset) {
      Object.assign(bd, { free: [], leave: null });
      renderBoard();
    } else if (b.dataset.leave) takeLeave(b.dataset.leave);
    else if ('unleave' in b.dataset) removeLeave(bd.sel);
    else if ('unnote' in b.dataset) removeNote(boardRecords(bd.sel).find(r => r.kind === 'capture'));
    else if (b.dataset.alone) {
      bd.alone.add(b.dataset.alone);
      const place = openPlaces(placedEvidence()).find(p => p.place === b.dataset.alone);
      bd.sel = blockIdOf(place);
      renderBoard();
    }
  });
  $('bline').addEventListener('keydown', e => {
    if (e.target.id !== 'bwhat' || (e.key !== 'Enter' && e.key !== 'Escape')) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Enter' && e.target.value.trim()) fillEmpty(e.target.value, null);
    else if (e.key === 'Escape') {
      bd.free = [];
      renderBoard();
    }
  });
  $('bline').addEventListener('change', e => {
    if (!('move' in e.target.dataset) || !e.target.value) return;
    const { value } = e.target;
    moveBlock(bd.sel, value);
    bd.sel = null;
    renderBoard();
  });
  const fields = $('bfields');
  fields.addEventListener('input', e => {
    const { role } = e.target.dataset;
    if (role === 'backlog') typeBacklog(e.target.value);
    else writeField(role, e.target.value);
    renderLines(e.target);
  });
  /* a button beside a line leaves the caret where it is */
  fields.addEventListener('mousedown', e => {
    if (e.target.closest('.bfl button')) e.preventDefault();
  });
  fields.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b?.dataset.fold) foldBacklog();
    else if (b?.dataset.to) {
      const field = b.closest('.bfa').querySelector('textarea');
      const line = planLine(field.value, Number(b.dataset.line));
      moveLine(field.dataset.role, b.dataset.to, () => line);
    }
    else if (b?.dataset.plan) {
      chooseBacklog(openChoice(heads()[bd.at].name), b.dataset.plan === 'disk')
        .catch(err => setStatus('Failed: ' + err.message));
    }
  });
  fields.addEventListener('keydown', e => {
    if (!e.target.matches('textarea')) return;
    const key = wayKey(e);
    if (key) {
      e.preventDefault();
      const { role } = e.target.dataset;
      const to = waysFrom(role).find(way => WAYS[way].key === key);
      if (to) moveLine(role, to, at => lineAtCaret(role, at));
      return;
    }
    editorKeydown(e);
  });
  fields.addEventListener('focusin', e => {
    bd.role = e.target.dataset.role ?? bd.role;
    if (e.target.value === '') e.target.value = '- ';
  });
  fields.addEventListener('focusout', e => {
    if (EMPTY_BULLET_RE.test(e.target.value ?? '')) e.target.value = '';
  });
  fields.addEventListener('paste', pasteImage);
  fields.addEventListener('drop', dropImage);
  $('btoast').lastElementChild.addEventListener('click', undoStep);
  $('bpadd').addEventListener('click', openAddMenu);
  $('bmore').addEventListener('click', openMenu);
  for (const id of ['bname', 'bmissing']) {
    $(id).addEventListener('click', () => openWeekList().catch(e => setStatus('Week list failed: ' + e.message)));
  }
  $('bprev').addEventListener('click', () => stepWeek(-1));
  $('bnext').addEventListener('click', () => stepWeek(1));
  document.addEventListener('beforeinput', holdTyping, true);
  document.addEventListener('click', holdClick, true);
  for (const type of ['keydown', 'mousedown']) document.addEventListener(type, holdCaret, true);
  $('editor').addEventListener('beforeinput', textWillChange);
  $('editor').addEventListener('input', noteTyping);
  $('editor').addEventListener('blur', () => {
    if (state.current && ev.ready) projectColors(heads().map(h => h.name));
  });
  document.addEventListener('keydown', boardKeydown);
  $('bweek').addEventListener('click', e => {
    const free = e.target.closest('[data-free]');
    if (free) {
      chooseFree(free.dataset.free);
      return;
    }
    const b = e.target.closest('.bk');
    const took = Number(e.target.closest('[data-took]')?.dataset.took);
    if (took) {
      const [date] = b.dataset.id.split('|');
      const project = projectOf(b.dataset.id);
      takeStep(`${project} on ${workDay(date).label}`, d => setTime(d, date, { [project]: took }));
    } else if (b && !e.target.closest('.bgrip')) chooseBlock(b.dataset.id);
  });
  $('bweek').addEventListener('change', e => {
    const date = e.target.closest('.bcol').dataset.date;
    const minutes = Number(e.target.value);
    takeStep(`${workDay(date).label}: ${durationText(minutes)}`, d => {
      if (minutes === DAY_MINUTES) delete d.hours[date];
      else d.hours[date] = minutes;
    });
  });
  $('btabs').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b?.dataset.side) {
      bd.side = b.dataset.side;
      renderBoard();
    } else if (b?.id === 'bsubject') copySubject();
    else if (b?.id === 'beml') downloadEmail();
  });
  $('bviews').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b) showMarkdown(b.dataset.markdown === 'true');
  });
  $('editor').addEventListener('click', followCaret);
  $('editor').addEventListener('keyup', followCaret);
  $('brecords').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const record = recordById(b.closest('[data-record]')?.dataset.record);
    if (b.dataset.fold) {
      if (!bd.open.delete(b.dataset.fold)) bd.open.add(b.dataset.fold);
      renderBoard();
    } else if ('put' in b.dataset) putIn(record);
    else if ('more' in b.dataset) openRecordMenu(b, record);
    else if ('restore' in b.dataset) {
      countAgain(record);
    }
  });
  bd.markdown = localStorage.getItem('boardmarkdown') === '1';
  applySides();
}
