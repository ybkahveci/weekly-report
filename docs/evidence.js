/*
 * evidence: the Draft's Evidence, from the Capture file and machine summaries.
 *
 * Pure functions over text and JSON. readEvidence turns the sources into the
 * records of one Reporting period, keeping the last snapshot's records for a
 * source that has gone missing, so missing evidence never reads as no work.
 * placeRecords puts each record under a Project, with the reason, or leaves
 * it unassigned with its candidates: a match is never guessed. The editor
 * owns the files, the snapshot and the page.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

const EVIDENCE_FORMAT = 1;
/* the capture command's duration tokens: 30m, 3h, 1h30m, 1.5h */
const DURATION_RE = /^(?:(\d+(?:\.\d+)?)h|(\d+)m|(\d+)h(\d+)m)$/;

function durationMinutes(word) {
  const m = word.match(DURATION_RE);
  if (!m) return null;
  if (m[1]) return Math.round(parseFloat(m[1]) * 60);
  if (m[2]) return Number(m[2]);
  return Number(m[3]) * 60 + Number(m[4]);
}

/* a time of day in minutes and back; the end of the day is 24:00 */
const CLOCK_RE = /^(\d{1,2}):([0-5]\d)$/;
const DAY_END = 24 * 60;
function clockMinutes(word) {
  const m = word.match(CLOCK_RE);
  const minutes = m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  return minutes <= DAY_END ? minutes : NaN;
}
const clockText = minutes =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/* the hours of one piece of work, "14:00-15:30", as {start, end} */
function clockRange(word) {
  const [start, end, ...more] = word.split('-').map(clockMinutes);
  return !more.length && start < end ? { start, end } : null;
}

function realDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/* "YYYY-MM-DD outcome [@hint] [HH:MM-HH:MM or duration]" per line; a line
   without a real date is returned for correction, never dropped or moved to
   today. Beside the hours a duration is part of the text. Equal lines are
   separate work until the author says otherwise. */
function parseCapture(text) {
  const entries = [];
  const bad = [];
  const seen = new Map();
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const [date, ...words] = line.split(/\s+/);
    if (!realDate(date) || !words.length) {
      bad.push({ line: i + 1, text: line });
      return;
    }
    let hint = null;
    const at = words.findIndex(clockRange);
    const hours = at < 0 ? null : clockRange(words[at]);
    let minutes = hours && hours.end - hours.start;
    const outcome = [];
    words.forEach((w, n) => {
      if (n === at) return;
      if (hint === null && /^@\S/.test(w)) hint = w.slice(1);
      else if (minutes === null && durationMinutes(w) !== null) minutes = durationMinutes(w);
      else outcome.push(w);
    });
    const key = `${date} ${words.join(' ')}`;
    const nth = (seen.get(key) ?? 0) + 1;
    seen.set(key, nth);
    entries.push({
      id: `capture${nth > 1 ? nth : ''}:${key}`, kind: 'capture', origin: 'capture',
      date, text: outcome.join(' '), hint, minutes, ...hours,
    });
  });
  return { entries, bad };
}

/* an entry as its line in the Capture file, whatever its spacing there */
const captureLine = record => record.id.slice(record.id.indexOf(':') + 1);

/* a commit is known by as much of its hash as git writes at least; it writes
   more as the repo grows */
const HASH_LENGTH = 7;

/* times: the minutes of the day a record is known by; a helper of an earlier
   release tells none. Sessions of one day with the same first words are one
   record with the times of all, as nothing else tells them apart */
function summaryRecords(machine, summary) {
  const out = [];
  for (const c of summary.commits || []) {
    out.push({
      id: `commit:${c.repo}:${c.hash.slice(0, HASH_LENGTH)}`, kind: 'commit', origin: `${machine}:repo:${c.repo}`,
      date: c.date, repo: c.repo, hash: c.hash, text: c.subject, ...(c.time ? { times: [clockMinutes(c.time)] } : {}),
    });
  }
  const sessions = new Map();
  for (const s of summary.sessions || []) {
    for (const date of s.dates) {
      /* without the session's first date, which moves with the helper's window */
      const id = `session:${machine}:${s.tool}:${s.repo}:${s.first}@${date}`;
      const { times = [] } = sessions.get(id) ?? {};
      const all = [...new Set([...times, ...(s.times?.[date] ?? []).map(clockMinutes)])].sort((a, b) => a - b);
      sessions.set(id, {
        id, kind: 'session', origin: `${machine}:sessions:${s.tool}`,
        date, repo: s.repo, tool: s.tool, text: s.first, ...(all.length ? { times: all } : {}),
      });
    }
  }
  return [...out, ...sessions.values()];
}

const originMachine = origin => origin.slice(0, origin.indexOf(':'));

/* capture: {text, modified} or null when the file is missing; summaries:
   [{machine, summary}]; dates: the Reporting period; previous: the last
   snapshot or null. Re-reading a record adds nothing: records are keyed. */
function readEvidence({ capture, summaries, dates, previous }) {
  const period = new Set(dates);
  /* a renamed Report's snapshot can hold another period's records */
  const before = (previous?.records || []).filter(r => period.has(r.date));
  const kept = origin => before.filter(r => r.origin === origin);
  const records = [];
  const origins = {};
  const machines = {};
  let bad = [];
  const keep = (origin, how) => {
    records.push(...kept(origin));
    origins[origin] = { ...previous?.origins?.[origin], ...how };
  };

  if (capture) {
    const parsed = parseCapture(capture.text);
    records.push(...parsed.entries.filter(r => period.has(r.date)));
    bad = parsed.bad;
    origins.capture = { available: capture.modified };
  } else if (previous?.origins?.capture) {
    keep('capture', { missing: true });
  }

  for (const { machine, summary } of summaries) {
    machines[machine] = { written: summary.written, window: summary.window };
    const all = summaryRecords(machine, summary);
    const { first: start, last: end } = summary.window;
    for (const source of summary.sources || []) {
      const origin = `${machine}:${source.kind}:${source.name}`;
      const read = all.filter(r => r.origin === origin && period.has(r.date) && r.date >= start && r.date <= end);
      records.push(...read);
      if (source.status !== 'ok') {
        /* records: what one unreadable repo beside others left readable */
        keep(origin, { unreadable: source.reason || 'unreadable', records: read.length });
        continue;
      }
      /* the summary no longer speaks for dates before its window, and an
         earlier one that sync brings back does not for those after it */
      records.push(...kept(origin).filter(r => r.date < start || r.date > end));
      origins[origin] = { available: summary.written, window: start };
    }
  }
  for (const origin of Object.keys(previous?.origins || {})) {
    if (origin !== 'capture' && !(originMachine(origin) in machines)) {
      keep(origin, { missing: true });
    }
  }

  /* one commit can come from two machines; a fresh copy beats a kept one */
  const stale = r => Boolean(origins[r.origin]?.missing || origins[r.origin]?.unreadable);
  const unique = new Map();
  for (const r of [...records.filter(r => !stale(r)), ...records.filter(stale)]) {
    if (!unique.has(r.id)) unique.set(r.id, r);
  }
  const known = new Set(before.map(r => r.id));
  const list = [...unique.values()].sort((a, b) => a.date.localeCompare(b.date));
  for (const [origin, info] of Object.entries(origins)) {
    if (!info.unreadable) info.records = list.filter(r => r.origin === origin).length;
  }
  return {
    records: list,
    origins,
    machines,
    bad,
    added: previous ? list.filter(r => !known.has(r.id)).map(r => r.id) : [],
  };
}

/* hints cannot hold spaces, so names compare without them */
const hintKey = s => s.toLowerCase().replace(/[\s_-]+/g, '');

/* exact name or alias first, then an association the author asked to
   remember, then a unique prefix; competing matches are never guessed */
function matchProject(word, projects, { canonical = n => n, remembered = {} } = {}) {
  const key = hintKey(word);
  const alias = hintKey(canonical(word));
  const exact = projects.filter(p => hintKey(p) === key || hintKey(canonical(p)) === alias);
  if (exact.length === 1) return { project: exact[0], how: 'name' };
  const known = remembered[key];
  if (known && projects.includes(known)) return { project: known, how: 'remembered' };
  if (exact.length) return { candidates: exact };
  const prefix = projects.filter(p => hintKey(p).startsWith(key));
  return prefix.length === 1 ? { project: prefix[0], how: 'prefix' } : { candidates: prefix };
}

/* out: the repos and working directories that are not for this Report, with
   what is recorded there later; hours: date -> working minutes the author
   gave a short day, time off (0) or a worked weekend day; time: date -> Project -> minutes the author gave
   it that day; leave: date -> kind of leave -> minutes; settled: Project ->
   the Days it had when the author confirmed the week as the board showed it */
const NO_DECISIONS = () => ({
  assign: {}, ignore: [], out: [], same: [], links: {}, hours: {}, time: {}, leave: {}, settled: {},
});

/* the decisions of two machines as one: base is what both began with, and what
   only one of them changed is as that one left it. mine wins the rest */
function mergedDecisions(base, mine, theirs) {
  const entries = v => (Array.isArray(v) ? v.map(item => [JSON.stringify(item), item]) : Object.entries(v));
  const merged = field => {
    const [was, my, their] = [base, mine, theirs].map(d => new Map(entries(d[field])));
    const equal = key => JSON.stringify(my.get(key)) === JSON.stringify(was.get(key));
    const all = [...new Set([...my.keys(), ...their.keys()])]
      .map(key => [key, (equal(key) ? their : my).get(key)]).filter(([, v]) => v !== undefined);
    return Array.isArray(mine[field]) ? all.map(([, item]) => item) : Object.fromEntries(all);
  };
  return Object.fromEntries(Object.keys(NO_DECISIONS()).map(field => [field, merged(field)]));
}

const inPlaceLeftOut = (record, decisions) => record.kind !== 'capture' && decisions.out.includes(record.repo);

/* {record, project, reason} | {record, candidates, note?} | {record, ignored} */
function placeRecords(records, projects, decisions, associations, canonical) {
  const repos = associations.repos || {};
  return records.map(record => {
    if (decisions.ignore.includes(record.id)) return { record, ignored: true };
    const chosen = decisions.assign[record.id];
    if (chosen) {
      return projects.includes(chosen)
        ? { record, project: chosen, reason: 'your assignment' }
        : { record, candidates: [], note: `assigned to ${chosen}, which is not a Project here` };
    }
    if (inPlaceLeftOut(record, decisions)) return { record, ignored: true };
    if (record.kind === 'capture') {
      /* a missing hint is not evidence for whichever Project was active */
      if (!record.hint) return { record, candidates: [] };
      const m = matchProject(record.hint, projects, { canonical, remembered: associations.hints });
      if (!m.project) return { record, candidates: m.candidates };
      const how = m.how === 'remembered' ? 'remembered for hint' : 'hint';
      return { record, project: m.project, reason: `${how} @${record.hint}` };
    }
    const remembered = repos[record.repo];
    if (remembered) {
      /* a Project renamed since is still the one its older Reports list */
      const here = projects.find(p => p === remembered) ??
        projects.find(p => hintKey(canonical(p)) === hintKey(canonical(remembered)));
      return here
        ? { record, project: here, reason: `remembered for repo ${record.repo}` }
        : { record, candidates: [], note: `remembered for ${remembered}, which is not a Project here` };
    }
    /* a repo's name only suggests a Project */
    const m = matchProject(record.repo, projects, { canonical });
    return { record, candidates: m.project ? [m.project] : m.candidates };
  });
}

const DAY_MINUTES = 8 * 60;
const QUARTERS = 4;
/* spelled out here: locale formatting varies between browsers */
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function workDay(date) {
  const d = new Date(`${date}T00:00:00Z`);
  return {
    label: `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`,
    weekday: d.getUTCDay() >= 1 && d.getUTCDay() <= 5,
  };
}

const RUN_GAP = 90;
const RUN_STEP = 15;
/* a commit ends the work it is about */
const COMMIT_LEAD = 20;
/* the author's hours are round: a commit or session this near is within them */
const ENTRY_SLACK = 20;

/* the Capture entry whose hours have all that is known of an untimed record */
function entryAround(record, entries) {
  const [first, ...more] = (record.times ?? []).map(at =>
    entries.find(e => at >= e.start - ENTRY_SLACK && at <= e.end + ENTRY_SLACK));
  return first && more.every(Boolean) ? first : null;
}

/* one Project's day by the clock: the stretches in which its records without
   a duration follow one another, outside the hours of its Capture entries:
   [{start, end, marks: [{at, record}]}] */
function workRuns(records) {
  const entries = records.filter(r => r.start != null);
  const marks = records.filter(r => r.minutes == null).flatMap(record => (record.times ?? [])
    .filter(at => !entryAround({ times: [at] }, entries)).map(at => ({ at, record }))).sort((a, b) => a.at - b.at);
  const runs = [];
  for (const mark of marks) {
    if (runs.length && mark.at - runs.at(-1).at(-1).at <= RUN_GAP) runs.at(-1).push(mark);
    else runs.push([mark]);
  }
  return runs.map(all => {
    const lead = all[0].record.kind === 'commit' ? COMMIT_LEAD : 0;
    const last = all.at(-1).at + (all.at(-1).record.kind === 'commit' ? 0 : RUN_STEP);
    const start = Math.max(0, Math.min(DAY_END - 2 * RUN_STEP, Math.floor((all[0].at - lead) / RUN_STEP) * RUN_STEP));
    const end = Math.min(DAY_END, Math.max(start + 2 * RUN_STEP, Math.ceil(last / RUN_STEP) * RUN_STEP));
    return { start, end, marks: all };
  });
}

/* records the author marked as the same work count once: the group's
   longest recorded duration, or untimed work when none has one. Under two
   Projects they are two pieces of work, or one of them would be nowhere.
   What was committed or written during an entry's hours is that entry's work,
   unless the author said what it belongs with. */
function workGroups(placed, sameWork) {
  const parent = new Map(placed.map(p => [p.record.id, p.record.id]));
  const project = new Map(placed.map(p => [p.record.id, p.project ?? null]));
  const root = id => ((parent.get(id) ?? id) === id ? id : root(parent.get(id)));
  for (const pair of sameWork) {
    const [a, b] = pair.map(root);
    /* one that no source tells of now still joins the others */
    if (a === b || (project.has(a) && project.has(b) && project.get(a) !== project.get(b))) continue;
    parent.set(a, b);
    if (!project.has(b) && project.has(a)) project.set(b, project.get(a));
  }
  const together = Map.groupBy(placed, p => root(p.record.id));
  const paired = new Set([...together.values()].filter(all => all.length > 1).flat().map(p => p.record.id));
  const days = Map.groupBy(placed.filter(p => p.project), p => `${p.record.date} ${p.project}`);
  for (const day of days.values()) {
    const entries = day.map(p => p.record).filter(r => r.start != null);
    for (const { record } of day.filter(p => p.record.minutes == null && !paired.has(p.record.id))) {
      const entry = entryAround(record, entries);
      if (entry) parent.set(record.id, entry.id);
    }
  }
  const groups = new Map();
  for (const p of placed) {
    const key = root(p.record.id);
    if (!groups.has(key)) groups.set(key, { project: p.project ?? null, date: p.record.date, records: [] });
    groups.get(key).records.push(p.record);
  }
  return [...groups.values()].map(g => {
    const timed = g.records.filter(r => r.minutes != null);
    return { ...g, minutes: timed.length ? Math.max(...timed.map(r => r.minutes)) : null };
  });
}

/* nearest quarter for the sum, ties up; whole quarters first, then the
   rest by largest discarded fraction, ties in Report order */
function roundQuarters(values) {
  const total = Math.floor(values.reduce((s, v) => s + v, 0) * QUARTERS + 0.5 + 1e-9);
  const whole = values.map(v => Math.floor(v * QUARTERS + 1e-9));
  let left = total - whole.reduce((s, q) => s + q, 0);
  const order = values.map((v, i) => ({ i, frac: v * QUARTERS - whole[i] }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (left-- <= 0) break;
    whole[i]++;
  }
  return whole.map(q => q / QUARTERS);
}

/* each date's work per Project (null: unassigned): recorded durations are
   reserved first, and the rest of the day's working time (eight hours on a
   weekday unless the author gave other hours) is shared equally among the
   Projects with work without a duration. Time the author set counts as
   recorded and replaces the Project's own share. Leave takes its time like
   recorded work and counts under leaveTo. {project: {minutes, records,
   dates: [{date, timed, share, set}]}} */
function dailyShares({ placed, projects, sameWork, hours = {}, time = {}, leave = {}, leaveTo = null }) {
  const counted = placed.filter(p => !p.ignored);
  const per = new Map([...projects, null].map(n => [n, { minutes: 0, records: 0, dates: [] }]));
  const groups = workGroups(counted, sameWork);
  for (const date of new Set([...counted.map(p => p.record.date), ...Object.keys(time), ...Object.keys(leave)])) {
    const today = groups.filter(g => g.date === date);
    const set = Object.fromEntries(Object.entries(time[date] ?? {}).filter(([n]) => per.has(n)));
    const off = Object.values(leave[date] ?? {}).reduce((s, m) => s + m, 0);
    const names = new Set([...today.map(g => g.project), ...Object.keys(set)]);
    const timedOf = name => set[name] ?? today.filter(g => g.project === name)
      .reduce((s, g) => s + (g.minutes ?? 0), 0);
    const reserved = [...names].reduce((s, n) => s + timedOf(n), off);
    const among = [...new Set(today.filter(g => g.minutes === null && !(g.project in set)).map(g => g.project))];
    /* a weekend day counts recorded time only, unless the author gave it hours */
    const remaining = Math.max(0, (hours[date] ?? (workDay(date).weekday ? DAY_MINUTES : 0)) - reserved);
    for (const name of names) {
      const p = per.get(name);
      if (!p) continue;
      const timed = timedOf(name);
      const share = among.includes(name) ? remaining / among.length : 0;
      p.records += today.filter(g => g.project === name).length;
      p.minutes += timed + share;
      p.dates.push({ date, timed, share, set: name in set });
    }
    const home = off && per.get(leaveTo);
    if (home) home.minutes += off;
  }
  return per;
}

/* Proposed Days per Project not yet confirmed, from records already placed.
   helper: whether any machine summary was read, without which no evidence
   is not evidence of no work. {name: {state, days, minutes}} */
function estimateDays({ placed, projects, confirmed, sameWork, hours, time, leave, leaveTo, helper }) {
  const per = dailyShares({ placed, projects, sameWork, hours, time, leave, leaveTo });
  const proposals = {};
  const numeric = [];
  for (const name of projects) {
    if (confirmed.has(name)) continue;
    const { minutes, records } = per.get(name);
    if (!records && !minutes && !helper) continue;
    /* work without any time is not zero */
    const known = !records || minutes > 0;
    proposals[name] = { state: known ? 'proposed' : 'unknown', days: null, minutes };
    if (known) numeric.push(name);
  }
  roundQuarters(numeric.map(n => proposals[n].minutes / DAY_MINUTES))
    .forEach((days, i) => { proposals[numeric[i]].days = days; });
  return proposals;
}

function durationText(minutes) {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return `${h ? `${h}h` : ''}${m || !h ? `${m}m` : ''}`;
}
