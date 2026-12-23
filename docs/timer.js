/*
 * timer: the clock that runs while the author works, in the editor's header.
 *
 * It is one small file beside the Reports, so it survives a closed tab and
 * follows the folder to another machine. Stopped, it becomes a Capture entry
 * like any other; until then it counts nowhere.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

/* running: {from, project, text}, from as an ISO time, or null; saved: the
   one in the file; project: the one picked for the next start; hint: the one
   being typed and the Project it took over from, {word, was}; wait: a change
   waits for the author to pause; keeping: it is on its way */
const tm = { running: null, saved: null, project: null, hint: null, wait: null, keeping: Promise.resolve(), title: document.title };
const TIMER_WAIT_MS = 600;
const timerPath = () => `${HIDDEN_DIR}/timer.json`;
const liveEl = document.createElement('div');

const asTimer = read => (Number.isNaN(Date.parse(read?.from)) ? null
  : { from: read.from, project: String(read.project ?? ''), text: String(read.text ?? '') });
const timerOnDisk = () => inTurn(() => readJsonAt(timerPath(), null)).then(asTimer);
const sameTimer = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sameStart = (a, b) => (a?.from ?? null) === (b?.from ?? null);
const timerUnkept = () => !sameTimer(tm.running, tm.saved);

/* another tab or machine can have started or stopped it */
async function readTimer() {
  if (!state.dir || $('timer').contains(document.activeElement)) return;
  if (timerUnkept()) {
    await keepTimer();
    return;
  }
  const was = tm.running;
  const read = await timerOnDisk();
  if (tm.running === was && !timerUnkept()) adoptTimer(read);
}
function adoptTimer(read) {
  tm.saved = read;
  if (read || tm.running) showTimer(read);
  else renderTimer();
}
/* another folder has its own, and none of this one's words */
function forgetTimer() {
  Object.assign(tm, { saved: null, keeping: Promise.resolve() });
  hr.earlier = [];
  showTimer(null);
}
function showTimer(next) {
  clearTimeout(tm.wait);
  Object.assign(tm, { running: next, wait: null, project: null, hint: null });
  $('timer-text').value = next?.text ?? '';
  renderTimer();
}

async function writeTimer(next) {
  await queueWrite(timerPath(), `${JSON.stringify(next)}\n`);
  tm.saved = next;
}

/* once its entry takes its place: two stops of one timer would be two */
async function endTimer(timer) {
  const read = await timerOnDisk();
  /* one that could not be kept yet is not in the file */
  if (!sameStart(read, tm.saved) || !sameStart(tm.running, timer)) {
    adoptTimer(read);
    throw new Error('the timer was stopped elsewhere');
  }
  await writeTimer(null);
  showTimer(null);
}
async function runOn(timer) {
  showTimer(timer);
  await keepTimer();
}

/* Undo of a stop or a discard, or its redo. One that was started since is
   somebody's work as well */
async function swapTimer({ from, to }) {
  const read = await timerOnDisk();
  if (!timerUnkept()) adoptTimer(read);
  if (!sameTimer(tm.running, from)) throw new Error(from ? 'the timer has changed since' : 'another timer runs now');
  await writeTimer(to);
  showTimer(to);
}

async function startTimer({ text = '', project = tm.project ?? chosenName() }) {
  if (tm.running && !await stopTimer()) return;
  const next = { from: new Date().toISOString(), project, text };
  showTimer(next);
  await keepTimer();
  if (!sameStart(tm.running, next)) setStatus('Not started: another timer runs already');
}

/* whole minutes, as on the wall's clock but for the hour that goes forward or back */
const minutesSince = from => Math.floor(Date.now() / 60000) - Math.floor(from / 60000);

/* the running timer as an entry up to now; asks: without words, or left
   running since another day, only the author can say what it is */
function timerDraft() {
  const timer = tm.running;
  const from = new Date(timer.from);
  const date = from.toLocaleDateString('sv');
  const start = from.getHours() * 60 + from.getMinutes();
  const end = Math.min(DAY_END, start + (date === today() ? Math.max(1, minutesSince(from)) : 60));
  const known = projectNames().includes(timer.project) || !periodDays(state.current).includes(date);
  return {
    asks: !timer.text || date !== today() || !known,
    draft: { record: null, date, start, end, minutes: end - start, project: timer.project, text: timer.text, link: true, timer },
  };
}

/* true once it is an entry; until the author has said what it is it runs on */
function stopTimer() {
  const ask = ({ asks, draft }) => {
    if (asks) openNote(draft);
    return asks;
  };
  /* at once, as the next key can be the first of the answer */
  if (ask(timerDraft())) return Promise.resolve(false);
  return inOrder('Not written', async () => {
    if (timerUnkept()) await keepTimer();
    /* what was changed on another machine since is part of it */
    if (!timerUnkept()) {
      const was = tm.running;
      adoptTimer(await timerOnDisk());
      if (!sameStart(was, tm.running)) throw new Error('the timer was stopped elsewhere');
    }
    if (!tm.running) return false;
    const now = timerDraft();
    if (ask(now)) return false;
    return writeNotes(noteLabel(now.draft), [{ record: null, next: now.draft }], now.draft.timer);
  });
}

function pressTimer() {
  if ($('timer').hidden) return;
  if (tm.running) {
    stopTimer();
    return;
  }
  startTimer(timerWords($('timer-text').value));
  $('timer-text').focus();
}

function dropTimer() {
  document.activeElement.blur();
  const timer = tm.running;
  return inOrder('Not discarded', async () => {
    await endTimer(timer);
    await takeStep('Timer discarded', () => {}, null, { timer: { from: null, to: timer }, held: true });
  });
}

/* a hint names the Project; anything else typed is what it is about */
function timerWords(typed) {
  const { project, hint } = readTyped(typed);
  const words = typed.trim().split(/\s+/);
  if (hint) words.splice(words.indexOf(hint), 1);
  return { ...(hint ? { project, hint } : {}), text: words.join(' ') };
}
/* a hint half typed can name a Project that the whole word does not */
function typeTimer() {
  const { text, project, hint } = timerWords($('timer-text').value);
  if (hint === tm.hint?.word) {
    changeTimer({ text });
    return;
  }
  const was = tm.hint?.was ?? tm.running.project;
  tm.hint = hint ? { word: hint, was } : null;
  changeTimer({ text, project: project ?? was });
}

function changeTimer(change) {
  const next = { ...tm.running, ...change };
  if (JSON.stringify(next) !== JSON.stringify(tm.running)) {
    tm.running = next;
    clearTimeout(tm.wait);
    tm.wait = setTimeout(keepTimer, TIMER_WAIT_MS);
  }
  renderTimer();
}
/* a change of a timer that was stopped elsewhere must not start it again */
function keepTimer() {
  clearTimeout(tm.wait);
  tm.wait = null;
  tm.keeping = tm.keeping.then(async () => {
    const { running, saved } = tm;
    const read = await timerOnDisk();
    if (tm.running !== running) return;
    if (sameStart(read, saved)) await writeTimer(running);
    else adoptTimer(read);
  }).catch(e => setStatus(`Timer not kept: ${e.message}`));
  return tm.keeping;
}

/* one in a backup runs on where none does */
async function bringsTimer(data) {
  const text = await new Response(data).text();
  try {
    return Boolean(asTimer(JSON.parse(text))) && !await timerOnDisk();
  } catch {
    return false;
  }
}

/* ----------------------------------------------------------------- drawing */

function clockSince(from) {
  const s = Math.max(0, Math.floor((Date.now() - Date.parse(from)) / 1000));
  const pad = n => String(n).padStart(2, '0');
  return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}

function renderTimer() {
  const box = $('timer');
  box.hidden = !ev.ready || !reportWeeks(state.current ?? '');
  if (box.hidden) return;
  const { running } = tm;
  const project = running?.project ?? tm.project ?? chosenName();
  box.classList.toggle('run', Boolean(running));
  box.style.cssText = tint(project, projectColors(projectNames()));
  if (running && document.activeElement !== $('timer-text')) $('timer-text').value = running.text;
  $('timer-name').title = project ? `Under ${project}` : '';
  if ($('timer-go').dataset.does !== (running ? 'stop' : 'start')) {
    Object.assign($('timer-go'), { innerHTML: running ? ICONS.stop : ICONS.play, title: running ? 'Stop the timer (s)' : 'Start the timer (s)' });
    $('timer-go').ariaLabel = $('timer-go').title;
    $('timer-go').dataset.does = running ? 'stop' : 'start';
  }
  if (!$('timer-more').hidden) renderTimerMore(project);
  beat();
}

function renderTimerMore(project) {
  const { running } = tm;
  const typed = $('timer-text').value;
  const pick = change => {
    if (running) changeTimer(change);
    else {
      tm.project = change.project;
      renderTimer();
    }
  };
  listIdeas($('timer-list'), running && typed === running.text && typed ? [] : ideasFor(typed), idea => {
    if (idea.hint) withoutHint($('timer-text'), idea.hint);
    else $('timer-text').value = idea.text;
    const words = { text: $('timer-text').value.trim(), project: idea.project };
    pick(words);
    if (!running && !idea.hint) startTimer(words);
  });
  listNames($('timer-names'), project, name => pick({ project: name }));
  $('timer-since').hidden = !running;
  if (!running) return;
  const from = new Date(running.from);
  const start = from.getHours() * 60 + from.getMinutes();
  if (document.activeElement !== $('timer-from')) $('timer-from').value = clockText(start);
  const last = notesOn(from.toLocaleDateString('sv')).filter(r => r.end < start).sort((a, b) => b.end - a.end)[0];
  $('timer-earlier').hidden = !last;
  if (last) {
    $('timer-earlier').textContent = `from ${clockText(last.end)}`;
    $('timer-earlier').title = `Since “${last.text}” ended`;
    $('timer-earlier').dataset.at = last.end;
  }
}

function countFrom(minute) {
  const from = new Date(tm.running.from);
  from.setHours(Math.floor(minute / 60), minute % 60, 0, 0);
  if (from < new Date()) changeTimer({ from: from.toISOString() });
}

/* each second: the clock, the tab's title and the block that grows */
function beat() {
  const { running } = tm;
  const clock = running ? clockSince(running.from) : '0:00:00';
  if ($('timer-clock').textContent !== clock) $('timer-clock').textContent = clock;
  document.title = running ? `${clock} · ${running.text || running.project}` : tm.title;
  if (hr.today !== today() && !hr.drag && state.current && ev.ready) {
    hr.today = today();
    renderBoard();
  }
  tick();
  const from = running && new Date(running.from);
  const day = from && from.toLocaleDateString('sv') === today() && $('bweek').querySelector('.bcol.today .bhours');
  if (!day) {
    liveEl.remove();
    return;
  }
  const start = from.getHours() * 60 + from.getMinutes();
  const long = Math.max(5, minuteNow() - start);
  const words = `<span class="bkl">${esc(running.text || 'Running')}</span><span class="bks">since ${clockText(start)}</span>`;
  liveEl.className = `bk live${long * HOUR / 60 < 36 ? ' low' : ''}${long * HOUR / 60 < 20 ? ' tiny' : ''}`;
  liveEl.style.cssText = `--s:${start};--e:${long};--l:0;--w:1;${tint(running.project, projectColors(projectNames()))}`;
  draw(liveEl, words);
  if (liveEl.parentNode !== day) day.append(liveEl);
}

function initTimer() {
  const box = $('timer');
  const text = $('timer-text');
  const more = on => {
    $('timer-more').hidden = !on;
    if (on) readEarlier().then(renderTimer);
  };
  box.addEventListener('focusin', () => { if ($('timer-more').hidden) more(true); });
  box.addEventListener('focusout', e => {
    if (box.contains(e.relatedTarget)) return;
    more(false);
    if (tm.running && e.target === text) typeTimer();
    tm.hint = null;
  });
  /* a click in the list leaves the caret where it is */
  box.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });
  text.addEventListener('input', () => {
    if (tm.running) typeTimer();
    else renderTimer();
  });
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      e.target.blur();
    } else if (!(e.target === text && walkIdeas(e, $('timer-list'))) && e.key === 'Enter' && e.target.matches('input')) {
      e.preventDefault();
      if (e.target === text && !tm.running) startTimer(timerWords(text.value));
      e.target.blur();
    }
  });
  $('timer-go').addEventListener('click', pressTimer);
  $('timer-name').addEventListener('click', () => text.focus());
  $('timer-drop').addEventListener('click', dropTimer);
  $('timer-earlier').addEventListener('click', () => countFrom(Number($('timer-earlier').dataset.at)));
  $('timer-from').addEventListener('change', () => {
    const at = readClock($('timer-from').value);
    if (at < DAY_END) countFrom(at);
    document.activeElement.blur();
  });
  addEventListener('focus', () => readTimer().catch(() => {}));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') readTimer().catch(() => {});
    else if (tm.wait) keepTimer();
  });
  setInterval(beat, 1000);
}
