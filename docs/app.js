/*
 * weekly-report: browser editor that turns a Markdown report into email.
 *
 * Runs entirely client-side (GitHub Pages): Markdown is rendered to
 * Outlook-safe HTML with marked + highlight.js, and reports are read and
 * written straight to a local folder via the File System Access API, so no
 * report content ever leaves the machine. The email markup is tables with
 * inline styles on every element, because classic Outlook renders mail
 * with the Word engine.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <yusuf.kahveci@tii.ae>
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

/* the commit this editor was published from; the release workflow stamps
   the published copy, and 'dev' marks the unstamped sources */
const RELEASE = 'dev';

/* ---------------------------------------------------------------- email CSS */

const MAX_IMG_WIDTH = 600;  /* full-width layout: 640 minus content padding */
/* Images are embedded at twice the width they are displayed at, so they stay
   sharp on high-DPI screens instead of being upscaled from 600 real pixels. */
const EMBED_SCALE = 2;

const FONT = 'Calibri,Arial,Helvetica,sans-serif';
const MONO = "Consolas,'Courier New',monospace";
const BORDER = '#d9d9d9';
const RULE = '#e3e6ea';
const MUTED = '#7a8699';
const SECTION_LABEL =
  `font-family:${FONT};font-size:11px;font-weight:bold;letter-spacing:1px;` +
  `color:${MUTED};`;
const CODE_INLINE_STYLE =
  `font-family:${MONO};font-size:13px;background-color:#f5f5f5;padding:0 3px;`;
/* A sub-list sits inside its parent <li>, so the 10px tail a top-level list
   needs would open a gap before the item that follows it. */
const NESTED_LIST_STYLE = 'margin:3px 0 2px 0;padding:0 0 0 22px;';
/* [legacy type attribute, CSS equivalent] per depth: browsers vary the marker
   by nesting level on their own, the Word engine only obeys type=. */
const LIST_MARKERS = {
  UL: [['disc', 'disc'], ['circle', 'circle'], ['square', 'square']],
  OL: [['1', 'decimal'], ['a', 'lower-alpha'], ['i', 'lower-roman']],
};
const APP_URL = 'https://ybkahveci.github.io/weekly-report/';

/* tag: background of the section-label tags, a light step of the accent */
const EMAIL_THEMES = {
  navy: { label: 'Navy', accent: '#1f3864', soft: '#f2f4f8', link: '#1f6fb2', tag: '#e3eaf5' },
  teal: { label: 'Teal', accent: '#0b5563', soft: '#edf5f6', link: '#0b7285', tag: '#dcedef' },
  graphite: { label: 'Graphite', accent: '#2f3a48', soft: '#f3f4f6', link: '#2d6cdf', tag: '#e4e7eb' },
};
/* per-section colors for the "colors" label style; each is above 5:1 on white */
const ROLE_COLORS = { 'this week': '#1d7a3e', status: '#1f5fbf', upcoming: '#9a5b00' };
const LABEL_STYLES = ['chips', 'colors'];

/* rebuilt whenever settings change: Outlook needs every style inline, so
   theme and density cannot live in a stylesheet */
let ES = null;

function buildEmailStyle() {
  const compact = settings.density === 'compact';
  const t = EMAIL_THEMES[settings.theme] || EMAIL_THEMES.navy;
  ES = {
    ...t,
    td: `font-family:${FONT};font-size:${compact ? 14 : 15}px;` +
        `line-height:${compact ? 1.35 : 1.45};color:#1a1a1a;`,
    headPad: compact ? '6px 12px' : '9px 12px',
    bodyPad: compact ? '8px 12px 12px 15px' : '12px 12px 18px 15px',
    cellPad: compact ? '7px 18px 7px 12px' : '10px 22px 10px 14px',
    tags: {
      P: `margin:0 0 ${compact ? 6 : 8}px 0;`,
      UL: `margin:2px 0 ${compact ? 8 : 10}px 0;padding:0 0 0 24px;`,
      OL: `margin:2px 0 ${compact ? 8 : 10}px 0;padding:0 0 0 24px;`,
      LI: `margin:0 0 ${compact ? 2 : 3}px 0;`,
      BLOCKQUOTE: 'margin:4px 0 10px 0;padding:2px 0 2px 10px;' +
                  'border-left:3px solid #cccccc;color:#555555;',
      H1: `font-size:17px;margin:12px 0 6px 0;color:${t.accent};`,
      H2: `font-size:16px;margin:12px 0 6px 0;color:${t.accent};`,
      H3: `font-size:15px;margin:10px 0 4px 0;color:${t.accent};`,
      H4: 'font-size:15px;margin:10px 0 4px 0;',
    },
  };
}

/* Pygments-default-like colors for highlight.js token classes. */
const HLJS_COLORS = {
  'hljs-keyword': 'color:#008000;font-weight:bold;',
  'hljs-built_in': 'color:#008000;',
  'hljs-type': 'color:#b00040;',
  'hljs-literal': 'color:#666666;',
  'hljs-number': 'color:#666666;',
  'hljs-string': 'color:#ba2121;',
  'hljs-comment': 'color:#3d7b7b;font-style:italic;',
  'hljs-doctag': 'color:#3d7b7b;font-style:italic;',
  'hljs-meta': 'color:#9c6500;',
  'hljs-title': 'color:#0000ff;',
  'hljs-attr': 'color:#008000;',
  'hljs-symbol': 'color:#19177c;',
  'hljs-variable': 'color:#19177c;',
  'hljs-operator': 'color:#666666;',
  'hljs-params': '',
};

const LIST_RE = /^\s*(?:[-*+]\s|\d+\.\s)/;
/* One nesting level. Four spaces, not two: some Markdown readers only nest
   a sub-list at four, while marked accepts either. */
const INDENT = '    ';
/* Ctrl+key -> what wraps the selection. Markdown has no underline, so that
   one emits a literal <u> tag; marked passes inline HTML through and
   the Word engine honors the tag. */
const MARKS = {
  b: ['**'],
  i: ['*'],
  u: ['<u>', '</u>'],
};
/* "## Name - <Days>": "_" unfilled, "?" unknown, "~N" proposed, "N"
   confirmed. Any dash, a decimal comma and "day" are older spellings. */
const HEAD_DAYS_RE = /^(.+?)\s+[\u2014\u2013-]+\s+(_|\?|~?\d+(?:[.,]\d+)?)\s*days?\s*$/i;
const FENCE_RE = /^\s*(?:```|~~~)/;

const esc = s => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const fillTemplate = (tpl, vars) =>
  tpl.replace(/\{(\w+)\}/g, (m, k) => (k.toLowerCase() in vars ? vars[k.toLowerCase()] : m));

/* sums of decimal day counts pick up float noise (2.1 + 2.2) */
/* drops float noise from sums without rounding a figure the author wrote,
   such as an hour as 0.125 days */
const fmtNum = n => String(Math.round(n * 1e6) / 1e6);

/* days is a number only for the proposed and confirmed states */
function parseHeading(head) {
  const m = head.match(HEAD_DAYS_RE);
  if (!m) return { name: head, state: 'malformed', days: null };
  const name = m[1].trim();
  if (m[2] === '_') return { name, state: 'unfilled', days: null };
  if (m[2] === '?') return { name, state: 'unknown', days: null };
  return {
    name,
    state: m[2].startsWith('~') ? 'proposed' : 'confirmed',
    days: parseFloat(m[2].replace('~', '').replace(',', '.')),
  };
}

/* the one spelling the editor writes */
function daysSuffix(state, days) {
  if (state === 'unfilled') return '_ days';
  if (state === 'unknown') return '? days';
  return (state === 'proposed' ? '~' : '') + formatDays(days);
}

const DAYS_NEED = {
  unfilled: 'Days not assessed yet',
  unknown: 'Unknown Days need a number',
  proposed: 'Proposed Days need review',
  malformed: 'no valid Days suffix (" - N days")',
};

const pendingDays = report => report.projects.filter(p => p.state !== 'confirmed');

function pendingReason(p) {
  return p.state === 'malformed'
    ? `heading "## ${p.head}" has ${DAYS_NEED.malformed}` : `${p.name}: ${DAYS_NEED[p.state]}`;
}

/* ----------------------------------------------------------------- settings */

const SETTINGS_FILE = '.weekly-report.json';
/* section roles: "this week" is italicized and fills the history timeline,
   status and upcoming carry over into the next week's scaffold */
const ROLES = ['this week', 'status', 'upcoming'];
const DEFAULT_SETTINGS = {
  name: '',
  greeting: 'Dear all,\n\nThis is my weekly progress report.',
  signature: '',
  subject: 'Progress: report of Week {week}, {year} - {name}',
  to: '',
  cc: '',
  labels: { 'this week': 'This week', status: 'Status', upcoming: 'Upcoming' },
  theme: 'navy',
  density: 'comfortable',
  labelStyle: 'chips',
  weekDays: 5,
};
let settings = structuredClone(DEFAULT_SETTINGS);
let LABEL_RE = null;

/* subjects that earlier versions saved as the default; loading maps them to
   the current default, which those users never chose against */
const OLD_DEFAULT_SUBJECTS = ['Weekly Report \u2014 Week {week}', 'Weekly Report: Week {week}'];

function applySettings(raw = {}) {
  raw = { ...raw };
  if (OLD_DEFAULT_SUBJECTS.includes(raw.subject)) delete raw.subject;
  settings = { ...structuredClone(DEFAULT_SETTINGS), ...raw };
  settings.labels = { ...DEFAULT_SETTINGS.labels, ...raw.labels };
  for (const role of ROLES) {
    settings.labels[role] =
      String(settings.labels[role]).trim() || DEFAULT_SETTINGS.labels[role];
  }
  if (!LABEL_STYLES.includes(settings.labelStyle)) settings.labelStyle = DEFAULT_SETTINGS.labelStyle;
  const wd = Number(settings.weekDays);
  settings.weekDays = Number.isFinite(wd) && wd >= 0 ? wd : DEFAULT_SETTINGS.weekDays;
  /* the English names keep matching so older reports keep their sections */
  const names = new Set(ROLES);
  for (const role of ROLES) names.add(settings.labels[role].toLowerCase());
  LABEL_RE = new RegExp(`^(${[...names].map(escapeRe).join('|')})\\s*:(.*)$`, 'i');
  buildEmailStyle();
}

/* only what differs from the defaults, so a later default still applies */
function changedSettings() {
  const out = {};
  for (const [key, value] of Object.entries(settings)) {
    if (key === 'labels') {
      const labels = Object.fromEntries(Object.entries(value)
        .filter(([role, label]) => label !== DEFAULT_SETTINGS.labels[role]));
      if (Object.keys(labels).length) out.labels = labels;
    } else if (value !== DEFAULT_SETTINGS[key]) {
      out[key] = value;
    }
  }
  return out;
}

function labelRole(text) {
  const t = text.toLowerCase();
  return ROLES.find(r => r === t) ||
    ROLES.find(r => settings.labels[r].toLowerCase() === t);
}

applySettings();

/* ------------------------------------------------------------------ parsing */

function parseReport(text) {
  const meta = {};
  let body = text;
  if (text.startsWith('---')) {
    const end = text.indexOf('\n---', 3);
    if (end !== -1) {
      for (const line of text.slice(3, end).trim().split('\n')) {
        const i = line.indexOf(':');
        if (i > 0) meta[line.slice(0, i).trim().toLowerCase()] =
          line.slice(i + 1).trim();
      }
      body = text.slice(end + 4);
    }
  }

  const raw = [];
  let current = null;
  let inFence = false;
  for (const line of body.split('\n')) {
    if (FENCE_RE.test(line)) inFence = !inFence;
    if (!inFence && line.startsWith('## ')) {
      current = { head: line.slice(3).trim(), lines: [] };
      raw.push(current);
    } else if (current) {
      current.lines.push(line);
    }
  }

  const report = { meta, projects: [], warnings: [] };
  for (const item of raw) {
    const { name, state, days } = parseHeading(item.head);
    const lines = item.lines;
    while (lines.length && !lines[0].trim()) lines.shift();
    let subtitle = null;
    if (lines.length && lines[0].trimStart().startsWith('>')) {
      subtitle = lines.shift().trimStart().slice(1).trim();
    }
    report.projects.push({
      name, days, state, head: item.head, subtitle,
      bodyMd: lines.join('\n').replace(/^\n+|\n+$/g, ''),
    });
  }
  return report;
}

function splitBody(text) {
  const segments = [];
  let label = null;
  let current = [];
  let inFence = false;

  const flush = () => {
    const content = current.join('\n').replace(/^\n+|\n+$/g, '');
    if (content || label !== null) segments.push([label, content]);
  };

  for (const line of text.split('\n')) {
    const stripped = line.trim();
    if (FENCE_RE.test(line)) inFence = !inFence;
    const m = (inFence || LIST_RE.test(line)) ? null : stripped.match(LABEL_RE);
    if (m) {
      flush();
      label = labelRole(m[1]);
      current = m[2].trim() ? [m[2].trim()] : [];
    } else {
      current.push(line);
    }
  }
  flush();
  return segments;
}

/* ---------------------------------------------------------------- rendering */

/* 4-column tab stops; each match starts at a stop, so the
   pad only depends on the match itself */
const expandTabs = s => s.replace(/[^\t\n]*\t/g,
  m => m.slice(0, -1) + ' '.repeat(4 - (m.length - 1) % 4));

function highlightAndHarden(container) {
  for (const pre of [...container.querySelectorAll('pre')]) {
    const code = pre.querySelector('code') || pre;
    /* Word collapses tabs to a single space */
    code.textContent = expandTabs(code.textContent);
    const langCls = [...code.classList].find(c => c.startsWith('language-'));
    const lang = langCls ? langCls.slice(9) : null;
    if (lang && hljs.getLanguage(lang)) {
      code.innerHTML = hljs.highlight(code.textContent, { language: lang }).value;
      /* legacy font/b/i tags: Word drops CSS colors on paste but honors these;
         reversed order processes children before their parent is serialized */
      for (const span of [...code.querySelectorAll('span')].reverse()) {
        const cls = [...span.classList].find(c => c.startsWith('hljs-'));
        const spec = HLJS_COLORS[cls];
        if (!spec) {
          span.replaceWith(...span.childNodes);
          continue;
        }
        let inner = span.innerHTML;
        if (spec.includes('font-style:italic')) inner = `<i>${inner}</i>`;
        if (spec.includes('font-weight:bold')) inner = `<b>${inner}</b>`;
        const color = spec.match(/color:(#[0-9a-f]{6})/);
        span.outerHTML = color ? `<font color="${color[1]}">${inner}</font>` : inner;
      }
    }
    /* Word ignores white-space CSS: newlines -> <br>, space runs -> &nbsp; */
    const lines = code.innerHTML.replace(/\n+$/, '').split('\n').map(ln => ln
      .replace(/^ +/, m => '&nbsp;'.repeat(m.length))
      .replace(/ {2,}/g, m => '&nbsp;'.repeat(m.length)));
    pre.outerHTML =
      '<table cellpadding="0" cellspacing="0" border="0" width="100%"' +
      ' style="margin:4px 0 10px 0;"><tr>' +
      `<td bgcolor="#F5F5F5" style="background-color:#f5f5f5;` +
      `border:1px solid ${BORDER};padding:8px 10px;` +
      `font-family:${MONO};font-size:13px;line-height:1.4;">` +
      lines.join('<br>') + '</td></tr></table>';
  }
}

function styleLists(container) {
  /* Style ul/ol by nesting depth: markers stay distinct three levels deep and
     only the outermost list keeps the paragraph-sized bottom margin. */
  for (const list of container.querySelectorAll('ul,ol')) {
    let depth = 0;
    for (let p = list.parentElement; p && p !== container; p = p.parentElement) {
      if (p.tagName === 'UL' || p.tagName === 'OL') depth++;
    }
    const markers = LIST_MARKERS[list.tagName];
    const [attr, css] = markers[Math.min(depth, markers.length - 1)];
    list.setAttribute('type', attr);
    list.setAttribute('style',
      (depth ? NESTED_LIST_STYLE : ES.tags[list.tagName]) +
      `list-style-type:${css};`);
  }
}

function injectStyles(container) {
  for (const el of container.querySelectorAll('p,li,blockquote,h1,h2,h3,h4')) {
    el.setAttribute('style', ES.tags[el.tagName]);
  }
  styleLists(container);
  for (const a of container.querySelectorAll('a')) {
    a.setAttribute('style', `color:${ES.link};`);
  }
  for (const c of container.querySelectorAll('code')) {
    if (c.parentElement?.tagName !== 'PRE') c.setAttribute('style', CODE_INLINE_STYLE);
  }
}

function fileDataUri(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(file);
  });
}

async function embedImage(file) {
  if (file.type === 'image/gif') return { uri: await fileDataUri(file), width: null };
  const bmp = await createImageBitmap(file);
  try {
    const width = Math.min(bmp.width, MAX_IMG_WIDTH);
    const target = MAX_IMG_WIDTH * EMBED_SCALE;
    /* Anything that already fits the pixel budget is embedded byte for byte;
       re-encoding it would only throw detail away. */
    if (bmp.width <= target) return { uri: await fileDataUri(file), width };
    const canvas = document.createElement('canvas');
    canvas.width = target;
    canvas.height = Math.round(bmp.height * target / bmp.width);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';   /* the default 'low' aliases badly */
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const mime = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
    return { uri: canvas.toDataURL(mime, 0.92), width };
  } finally {
    bmp.close();
  }
}

/* every autosave re-renders; re-encoding unchanged images made typing lag */
const imageCache = new Map();

function embedImageCached(src, file) {
  const key = `${src}|${file.size}|${file.lastModified}`;
  if (!imageCache.has(key)) {
    const p = embedImage(file);
    p.catch(() => imageCache.delete(key));
    imageCache.set(key, p);
  }
  return imageCache.get(key);
}

async function processImages(container, warnings) {
  for (const img of [...container.querySelectorAll('img')]) {
    const src = img.getAttribute('src') || '';
    const alt = img.getAttribute('alt') || '';
    if (/^https?:\/\//.test(src)) {
      warnings.push(`Remote image kept as a link (may be blocked): ${src}`);
    } else {
      let uri, width;
      try {
        ({ uri, width } = await embedImageCached(src, await fileAt(src)));
      } catch {
        warnings.push(`Image not found: ${src}`);
        const span = document.createElement('span');
        span.setAttribute('style', 'color:#b00;');
        span.textContent = `[missing image: ${src}]`;
        img.replaceWith(span);
        continue;
      }
      img.setAttribute('src', uri);
      if (width) img.setAttribute('width', width);
    }
    img.setAttribute('alt', alt);
    img.setAttribute('style',
      'display:block;max-width:100%;height:auto;border:0;margin:6px 0;');
  }
}

async function mdFragment(text, warnings) {
  /* template content is inert: images are not fetched from the web server
     before processImages swaps in data URIs */
  const tpl = document.createElement('template');
  tpl.innerHTML = marked.parse(text, { breaks: true, gfm: true });
  injectStyles(tpl.content);
  highlightAndHarden(tpl.content);
  await processImages(tpl.content, warnings);
  return tpl.innerHTML;
}

function italicize(frag) {
  /* Both CSS and legacy <i>: Word drops font-style on paste. */
  return frag
    .replaceAll('<p style="', '<p style="font-style:italic;')
    .replaceAll('<li style="', '<li style="font-style:italic;')
    .replace(/(<(?:p|li) style="[^"]*">)/g, '$1<i>')
    .replace(/<\/(p|li)>/g, '</i></$1>');
}

/* a spacer row: the Word engine does not honor margins on tables */
function spacer(px) {
  return '<table cellpadding="0" cellspacing="0" border="0" width="100%"><tr>' +
    `<td height="${px}" style="font-size:1px;line-height:${px}px;">&nbsp;</td></tr></table>`;
}

/* a table cell, since Word drops padding and background on inline spans */
function sectionTag(role) {
  return '<table cellpadding="0" cellspacing="0" border="0"><tr>' +
    `<td bgcolor="${ES.tag}" style="${SECTION_LABEL}background-color:${ES.tag};` +
    `padding:2px 8px;color:${ES.accent};"><b><font color="${ES.accent}">` +
    `${esc(settings.labels[role].toUpperCase())}</font></b></td></tr></table>` + spacer(4);
}

function coloredSection(role, frag) {
  const c = ROLE_COLORS[role];
  return '<table width="100%" cellpadding="0" cellspacing="0" border="0"><tr>' +
    `<td style="${ES.td}border-left:3px solid ${c};padding:0 0 0 10px;">` +
    `<p style="${SECTION_LABEL}color:${c};margin:0 0 3px 0;"><b><font color="${c}">` +
    `${esc(settings.labels[role].toUpperCase())}</font></b></p>${frag}</td></tr></table>`;
}

async function renderBody(bodyMd, warnings) {
  if (!bodyMd.trim()) return '';
  const parts = [];
  let first = true;
  for (const [role, content] of splitBody(bodyMd)) {
    let frag = content.trim() ? await mdFragment(content, warnings) : '';
    if (role === 'this week') frag = italicize(frag);
    if (role === null) {
      parts.push(frag);
    } else {
      if (!first) parts.push(spacer(10));
      parts.push(settings.labelStyle === 'colors'
        ? coloredSection(role, frag) : sectionTag(role) + frag);
    }
    first = false;
  }
  return parts.join('');
}

function formatDays(days) {
  const n = fmtNum(days);
  return `${n} ${n === '1' ? 'day' : 'days'}`;
}

async function renderEmail(report) {
  const warnings = [...report.warnings, ...lintReport(report)];
  const total = report.projects.reduce((s, p) => s + (p.days ?? 0), 0);
  const pending = pendingDays(report);
  if (pending.length) {
    warnings.unshift('Copy email and .eml wait for Confirmed Days in every Project',
      ...pending.map(pendingReason));
  }
  if (state.current) warnings.unshift(...reportProblems(state.current, state.files, report));

  const declared = report.meta.days;
  const expected = expectedDays();
  if (declared) {
    const d = parseFloat(declared.replace(',', '.'));
    if (Number.isNaN(d)) {
      warnings.push(`Frontmatter days is not a number: ${declared}`);
    } else if (Math.abs(d - total) > 1e-9) {
      warnings.push(
        `Frontmatter days: ${declared} != sum of project days (${fmtNum(total)})`);
    }
  } else if (expected && report.projects.length && !pending.length &&
             Math.abs(expected - total) > 1e-9) {
    warnings.push(`Total is ${formatDays(total)}, expected ` +
      `${formatDays(expected)} (change in Settings, or add days: to ` +
      'the frontmatter for a short week)');
  }

  const summary = [
    ['Week', report.meta.week || ''],
    ['Total working days', fmtNum(total) + (pending.length ? ' so far' : '')],
  ];
  if (report.meta.productivity) summary.push(['Productivity', report.meta.productivity]);
  const cells = summary.map(([label, value], i) => {
    const divider = i < summary.length - 1 ? `border-right:1px solid ${RULE};` : '';
    return `<td bgcolor="${ES.soft}" style="${ES.td}background-color:${ES.soft};` +
      `padding:${ES.cellPad};${divider}">` +
      `<div style="${SECTION_LABEL}">` +
      `<b><font color="${MUTED}">${esc(label.toUpperCase())}</font></b></div>` +
      `<div style="font-size:16px;font-weight:bold;color:${ES.accent};` +
      `margin:2px 0 0 0;"><b><font color="${ES.accent}">${esc(value)}</font></b>` +
      '</div></td>';
  });
  const header =
    '<table width="640" cellpadding="0" cellspacing="0" border="0"' +
    ` style="margin:0 0 16px 0;border:1px solid ${RULE};">` +
    `<tr>${cells.join('')}</tr></table>`;

  const rows = [
    `<tr><td bgcolor="${ES.accent}" style="${ES.td}color:#ffffff;` +
    'font-weight:bold;font-size:12px;letter-spacing:1px;' +
    'padding:8px 12px;"><b><font color="#ffffff">PROJECTS</font></b></td></tr>',
  ];
  for (const p of report.projects) {
    const subtitle = p.subtitle
      ? '<div style="font-size:12px;font-weight:normal;font-style:italic;' +
        `color:${MUTED};margin:2px 0 0 0;">` +
        `<i><font color="${MUTED}">${esc(p.subtitle)}</font></i></div>`
      : '';
    /* export refuses anything but Confirmed Days, so only the preview ever
       shows the marked states */
    const daysTxt = p.state === 'confirmed' ? formatDays(p.days)
      : p.state === 'malformed' ? 'days missing' : `${daysSuffix(p.state, p.days)}: review`;
    const chipBorder = p.state === 'confirmed' ? `1px solid ${RULE}` : '1px dashed #c98500';
    const chip =
      '<table cellpadding="0" cellspacing="0" border="0" align="right"><tr>' +
      '<td bgcolor="#ffffff" style="background-color:#ffffff;' +
      `border:${chipBorder};border-radius:10px;padding:2px 10px;` +
      `font-family:${FONT};font-size:12px;color:${MUTED};white-space:nowrap;">` +
      `<font color="${MUTED}">${daysTxt}</font></td></tr></table>`;
    rows.push(
      `<tr><td bgcolor="${ES.soft}" style="background-color:${ES.soft};` +
      `border-left:3px solid ${ES.accent};padding:0;">` +
      '<table width="100%" cellpadding="0" cellspacing="0" border="0"><tr>' +
      `<td style="${ES.td}font-size:16px;font-weight:bold;color:${ES.accent};` +
      `padding:${ES.headPad};">` +
      `<b><font color="${ES.accent}">${esc(p.name)}</font></b>${subtitle}</td>` +
      `<td align="right" valign="middle" style="${ES.td}padding:${ES.headPad};">` +
      `${chip}</td></tr></table></td></tr>`);
    rows.push(
      `<tr><td style="${ES.td}padding:${ES.bodyPad};">` +
      `${await renderBody(p.bodyMd, warnings)}</td></tr>`);
  }

  const html =
    '<meta charset="utf-8">' +
    `<div style="${ES.td}">` +
    textParagraphs(settings.greeting, 0, 14) +
    header +
    '<table width="640" cellpadding="0" cellspacing="0" border="0"' +
    ' style="border-collapse:collapse;">' + rows.join('') + '</table>' +
    textParagraphs(settings.signature, 16, 0) + footer() + '</div>';
  return { html, warnings };
}

/* Credit line closing every email; the spacer row is the only top gap the
   Word engine renders reliably above a bordered cell. */
function footer() {
  return '<table width="640" cellpadding="0" cellspacing="0" border="0">' +
    '<tr><td height="16" style="font-size:1px;line-height:16px;">&nbsp;</td></tr>' +
    `<tr><td style="font-family:${FONT};font-size:12px;line-height:1.45;` +
    `color:${MUTED};border-top:1px solid ${RULE};padding:8px 0 0 0;">` +
    `<font color="${MUTED}">Made with weekly-report (write in Markdown, ` +
    `paste into Outlook): </font><a href="${APP_URL}" style="color:${ES.link};">` +
    `<font color="${ES.link}">${APP_URL}</font></a></td></tr></table>`;
}

function textParagraphs(text, topPx, bottomPx) {
  const paras = fillTemplate(text, { name: settings.name })
    .split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  return paras.map((p, i) =>
    `<p style="margin:${i === 0 ? topPx : 0}px 0 ` +
    `${i === paras.length - 1 ? bottomPx : 8}px 0;">` +
    `${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
}

/* ----------------------------------------------------------------- scaffold */

function sectionsOf(bodyMd) {
  const sections = {};
  for (const [role, content] of splitBody(bodyMd)) {
    if (role) sections[role] = content ? content.split('\n') : [];
  }
  return sections;
}

const isEmptyItem = ln => /^\s*(?:[-*+]|\d+[.)])?\s*$/.test(ln);

function newProjectLines(name) {
  const L = settings.labels;
  return [`## ${name} - _ days`, '', `${L['this week']}:`, '- ', '',
    `${L.status}:`, '- Ongoing', '', `${L.upcoming}:`, '- ', ''];
}

/* A new Draft carries the structure and context of the previous Report,
   never its outcomes, Days or productivity: nothing in it is a claim the
   author has not made yet. */
function scaffold(previous, week) {
  const out = ['---', `week: ${week}`, 'productivity:', '---', ''];
  if (previous === null) {
    out.push(...newProjectLines('Project name'));
    return out.join('\n').replace(/\n+$/, '') + '\n';
  }
  const L = settings.labels;
  for (const p of parseReport(previous).projects) {
    out.push(`## ${p.name} - _ days`);
    if (p.subtitle) out.push(`> ${p.subtitle}`);
    out.push('');
    const sections = sectionsOf(p.bodyMd);
    if (Object.keys(sections).length) {
      out.push(`${L['this week']}:`, '- ', '');
      out.push(`${L.status}:`,
        ...(sections.status?.length ? sections.status : ['- ']), '');
      out.push(`${L.upcoming}:`,
        ...(sections.upcoming?.length ? sections.upcoming : ['- ']), '');
    } else {
      /* without labels the whole body was the period's work */
      out.push('- ', '');
    }
  }
  return out.join('\n').replace(/\n+$/, '') + '\n';
}

/* Reporting periods: "2026-W40.md" or "2026-W40-41.md", consecutive weeks
   that exist in one ISO week-year. The name alone makes a file a Report,
   everywhere: any other file covers no week, seeds no Draft, stays out of
   History and is never exported. */
const REPORT_NAME_RE = /^(\d{4})-W(\d{2})(?:-(\d{2}))?\.md$/;

function reportWeeks(file) {
  const m = file.match(REPORT_NAME_RE);
  if (!m) return null;
  const year = Number(m[1]);
  const first = Number(m[2]);
  const last = m[3] ? Number(m[3]) : first;
  const exists = first >= 1 && last <= weeksInYear(year) && (!m[3] || last > first);
  return exists ? { year, first, last } : null;
}

/* "2026-W41 (1).md" and "2026-W41-pc-conflict.md" -> "2026-W41.md" */
function copiedReport(file) {
  if (reportWeeks(file)) return null;
  const stem = file.match(/^\d{4}-W\d{2}(?:-\d{2})?/);
  const name = stem && `${stem[0]}.md`;
  return name && name !== file && reportWeeks(name) ? name : null;
}

function notReportReason(file) {
  if (reportWeeks(file)) return null;
  const copy = copiedReport(file);
  if (copy) return `not a Report: looks like a copy of ${copy}`;
  const m = file.match(REPORT_NAME_RE);
  if (!m) return 'not a Report: Reports are named like 2026-W41.md';
  if (m[3] && Number(m[3]) <= Number(m[2])) {
    return `not a Report: week ${m[3]} does not come after week ${m[2]}`;
  }
  const max = weeksInYear(Number(m[1]));
  const missing = [m[2], m[3]].find(w => w && (Number(w) < 1 || Number(w) > max));
  return `not a Report: ${m[1]} has no week ${missing}`;
}

const weekKey = (year, week) => year * 100 + week;

/* all of them: two Reports claiming one week both keep covering it */
function coveringAll(files, year, week) {
  return files.filter(f => {
    const r = reportWeeks(f);
    return r && r.year === year && r.first <= week && week <= r.last;
  }).sort();
}

function coveredBy(files, year, week) {
  return coveringAll(files, year, week)[0];
}

function overlapProblems(file, files) {
  const r = reportWeeks(file);
  if (!r) return [];
  const shared = new Map();
  for (let w = r.first; w <= r.last; w++) {
    for (const other of coveringAll(files, r.year, w)) {
      if (other !== file) shared.set(other, [...(shared.get(other) || []), w]);
    }
  }
  return [...shared].map(([other, weeks]) => (weeks.length === 1
    ? `week ${weeks[0]} is also covered by ${other}`
    : `weeks ${weeks.join(', ')} are also covered by ${other}`));
}

/* the name decides coverage, but the Email subject comes from week: */
function weekFieldProblem(file, week) {
  const r = reportWeeks(file);
  if (!r) return null;
  const says = periodLabel(r);
  if (!week) return `week: is missing; the name ${file} says ${says}`;
  const named = [];
  for (let w = r.first; w <= r.last; w++) named.push(w);
  const stated = (String(week).match(/\d+/g) || []).map(Number);
  return stated.join() === named.join() ? null
    : `week: ${week} does not match the name ${file}, which says ${says}`;
}

/* the frontmatter as parseReport reads it; a missing line or frontmatter is added */
function withWeekField(text, week) {
  const end = text.startsWith('---') ? text.indexOf('\n---', 3) : -1;
  if (end === -1) return `---\nweek: ${week}\n---\n\n${text}`;
  const head = text.slice(0, end);
  const line = /^week\s*:.*$/im;
  return (line.test(head) ? head.replace(line, `week: ${week}`)
    : head.replace(/^---/, `---\nweek: ${week}`)) + text.slice(end);
}

/* why a file cannot be exported as it stands, most basic first */
function reportProblems(file, files, report) {
  const notReport = notReportReason(file);
  if (notReport) return [notReport];
  const week = weekFieldProblem(file, report.meta.week);
  return [...overlapProblems(file, files), ...(week ? [week] : [])];
}

/* the first week of a period that a Report among files already covers */
function coverageClash(files, period) {
  for (let w = period.first; w <= period.last; w++) {
    const by = coveredBy(files, period.year, w);
    if (by) return `week ${w} is already covered by ${by}`;
  }
  return null;
}

/* each week of a multi-week Report counts its own working days */
function expectedDays() {
  const r = state.current && reportWeeks(state.current);
  return settings.weekDays * (r ? r.last - r.first + 1 : 1);
}

function periodFile(period) {
  const w = n => String(n).padStart(2, '0');
  return `${period.year}-W${w(period.first)}` +
    (period.last > period.first ? `-${w(period.last)}` : '') + '.md';
}

/* "40", "40 & 41", "40, 41 & 42" */
function periodLabel(period) {
  const weeks = [];
  for (let w = period.first; w <= period.last; w++) weeks.push(String(w));
  return weeks.length === 1 ? weeks[0]
    : `${weeks.slice(0, -1).join(', ')} & ${weeks[weeks.length - 1]}`;
}

/* the Report ending closest before the period starts, not the latest name */
function nearestEarlier(files, period) {
  const start = weekKey(period.year, period.first);
  let best = null;
  for (const f of files) {
    const p = reportWeeks(f);
    if (!p) continue;
    const end = weekKey(p.year, p.last);
    if (end < start && (!best || end > best.end)) best = { file: f, end };
  }
  return best?.file ?? null;
}

async function createReport(period) {
  const files = await listFiles();
  const previous = nearestEarlier(files, period);
  const name = periodFile(period);
  /* a sync may have added a covering Report since the dialog looked */
  const clash = coverageClash(files, period);
  if (clash) throw new Error(clash);
  await writeFile(name, scaffold(previous ? await readFile(previous) : null,
    periodLabel(period)));
  await loadList(name);
  /* the first Project's work section, so typing starts there */
  const ed = $('editor');
  const at = ed.value.indexOf('\n- \n');
  if (at >= 0) {
    ed.focus();
    ed.setSelectionRange(at + 3, at + 3);
  }
  /* evidence is prepared once at creation; after that only on Refresh */
  await refreshEvidence({ quiet: true });
}

/* ----------------------------------------------------------- markdown tools */

const hl = (cls, html) => `<span class="${cls}">${html}</span>`;

function highlightInline(s) {
  return esc(s)
    .replace(/`[^`]+`/g, m => hl('hl-code', m))
    .replace(/\*\*[^*]+\*\*/g, m => hl('hl-em', m))
    .replace(/(^|[^*])(\*[^*\s][^*]*\*)(?!\*)/g, (m, pre, em) => pre + hl('hl-em', em))
    .replace(/!?\[[^\]]*\]\([^)]*\)/g, m => hl('hl-link', m));
}

/* Colors only, never weight or style: the overlay must keep the exact glyph
   advances of the textarea above it or the caret drifts off the text. */
function highlightMd(text) {
  const lines = text.split('\n');
  let front = lines[0] === '---';
  let fence = false;
  return lines.map((ln, i) => {
    if (front) {
      if (i > 0 && ln === '---') front = false;
      return hl('hl-front', esc(ln));
    }
    if (FENCE_RE.test(ln)) {
      fence = !fence;
      return hl('hl-code', esc(ln));
    }
    if (fence) return hl('hl-code', esc(ln));
    if (ln.startsWith('## ')) {
      const head = ln.slice(3);
      const m = head.match(HEAD_DAYS_RE);
      return hl('hl-mark', '## ') + (m
        ? hl('hl-head', esc(m[1])) + hl('hl-days', esc(head.slice(m[1].length)))
        : hl('hl-head', esc(head)));
    }
    if (/^\s*>/.test(ln)) return hl('hl-sub', esc(ln));
    if (!LIST_RE.test(ln) && LABEL_RE.test(ln.trim())) {
      const colon = ln.indexOf(':') + 1;
      return hl('hl-label', esc(ln.slice(0, colon))) + highlightInline(ln.slice(colon));
    }
    const li = ln.match(/^(\s*)([-*+]|\d+[.)])(\s.*|)$/);
    if (li) return esc(li[1]) + hl('hl-mark', esc(li[2])) + highlightInline(li[3]);
    return highlightInline(ln);
  }).join('\n');
}

/* One layout for every report: a blank line around headings and before
   section labels, labels spelled as in Settings, "-" bullets indented by
   INDENT per level, no runs of blank lines. Fenced code is left as is. */
function tidyReport(text) {
  const src = text.replace(/\r\n?/g, '\n').split('\n');
  const front = [];
  let start = 0;
  if (src[0] === '---') {
    const end = src.indexOf('---', 1);
    if (end > 0) {
      front.push(...src.slice(0, end + 1).map(l => l.trimEnd()), '');
      start = end + 1;
    }
  }
  const lines = src.slice(start);

  const items = [];
  /* indents of the open list levels: nesting is relative to the parent item,
     since a top-level bullet may itself be indented up to three spaces */
  let open = [];
  let fence = false;
  for (const raw of lines) {
    if (FENCE_RE.test(raw)) {
      fence = !fence;
      items.push({ kind: 'code', text: raw.trimEnd() });
      continue;
    }
    if (fence) {
      items.push({ kind: 'code', text: raw });
      continue;
    }
    const ln = raw.replace(/\t/g, INDENT).trimEnd();
    if (!ln.trim()) {
      items.push({ kind: 'blank' });
      continue;
    }
    if (!/^\s/.test(ln) && !LIST_RE.test(ln) && !/^(?:[-*+]|\d+[.)])$/.test(ln)) open = [];
    if (ln.startsWith('## ')) {
      const head = ln.slice(3).trim();
      const h = parseHeading(head);
      /* a malformed suffix stays as typed: Tidy never guesses a figure */
      items.push({ kind: 'head', text: h.state === 'malformed'
        ? `## ${head}` : `## ${h.name} - ${daysSuffix(h.state, h.days)}` });
      continue;
    }
    const lm = !LIST_RE.test(ln) && ln.trim().match(LABEL_RE);
    if (lm) {
      const rest = lm[2].trim();
      items.push({ kind: 'label',
        text: `${settings.labels[labelRole(lm[1])]}:${rest ? ` ${rest}` : ''}` });
      continue;
    }
    const li = ln.match(/^( *)([-*+]|\d+[.)])(?:\s+(.*))?$/);
    if (li) {
      const n = li[1].length;
      while (open.length && n < open[open.length - 1]) open.pop();
      if (!open.length || n > open[open.length - 1]) open.push(n);
      const level = open.length - 1;
      const marker = /\d/.test(li[2]) ? li[2] : '-';
      items.push({ kind: li[3] ? 'item' : 'empty',
        text: `${INDENT.repeat(level)}${marker} ${li[3] || ''}` });
      continue;
    }
    items.push({ kind: /^\s*>/.test(ln) ? 'quote' : 'text', text: ln });
  }

  /* placeholder bullets go once their section has real content; a lone one
     stays, since "-" on its own after a line would turn it into a heading */
  const keep = items.map(() => true);
  let segStart = 0;
  const closeSegment = end => {
    const seg = items.slice(segStart, end);
    if (seg.some(t => ['item', 'text', 'quote', 'code'].includes(t.kind))) {
      for (let k = segStart; k < end; k++) if (items[k].kind === 'empty') keep[k] = false;
    }
  };
  items.forEach((t, k) => {
    if (t.kind === 'head' || t.kind === 'label') {
      closeSegment(k);
      segStart = k + 1;
    }
  });
  closeSegment(items.length);

  const body = [];
  let prev = null;
  let pendingBlank = false;
  items.forEach((t, k) => {
    if (!keep[k]) return;
    if (t.kind === 'blank') {
      pendingBlank = true;
      return;
    }
    const kind = t.kind === 'quote' && prev === 'head' ? 'sub' : t.kind;
    let blank = pendingBlank;
    if (!body.length || kind === 'sub' || prev === 'label') blank = false;
    else if (kind === 'head' || kind === 'label' || prev === 'head' || prev === 'sub') blank = true;
    if (blank) body.push('');
    body.push(t.text);
    prev = kind;
    pendingBlank = false;
  });
  return [...front, ...body].join('\n').replace(/\n*$/, '\n');
}

/* Preview-only hints for slips a spell checker misses. */
function lintReport(report) {
  const out = [];
  const tw = settings.labels['this week'];
  const noCode = md => {
    let fence = false;
    return md.split('\n').filter(ln => {
      if (FENCE_RE.test(ln)) fence = !fence;
      return !fence && !FENCE_RE.test(ln);
    }).join('\n').replace(/`[^`]*`/g, '');
  };
  for (const p of report.projects) {
    const segs = splitBody(p.bodyMd);
    const done = segs.find(s => s[0] === 'this week');
    if (done) {
      const work = done[1].split('\n')
        .filter(ln => !isEmptyItem(ln) && !/no activit/i.test(ln));
      if (p.state === 'confirmed' && p.days === 0 && work.length) {
        out.push(`${p.name}: 0 days, but work is listed under "${tw}"`);
      } else if (p.days > 0 && !work.length) {
        out.push(`${p.name}: ${formatDays(p.days)}, but nothing is listed under "${tw}"`);
      }
    }
    if (p.bodyMd.split('\n').some(ln => /^\s*(?:[-*+]|\d+[.)])\s*$/.test(ln))) {
      out.push(`${p.name}: empty bullet`);
    }
    const repeats = new Set();
    for (const m of noCode(p.bodyMd).matchAll(/(?<![\p{L}\p{N}])(\p{L}+)[ \t]+\1(?![\p{L}\p{N}])/giu)) {
      repeats.add(m[0].toLowerCase());
    }
    for (const r of repeats) out.push(`${p.name}: repeated word "${r}"`);
  }
  return out;
}

/* ------------------------------------------------------------------ history */

function normKey(name) {
  return name.toLowerCase().replace(/\s+/g, ' ').trim();
}

function resolveAlias(name, aliases) {
  let display = name;
  const seen = new Set();
  let key = normKey(display);
  while (aliases[key] && !seen.has(key)) {
    seen.add(key);
    display = aliases[key];
    key = normKey(display);
  }
  return display;
}

function aggregateHistory(files, aliases = {}) {
  /* files: [{name, text}] in chronological (ascending) order */
  const projects = new Map();
  const columns = [];
  for (const f of files) {
    const rep = parseReport(f.text);
    const week = rep.meta.week || f.name.replace(/\.md$/, '');
    const col = { file: f.name, week, days: new Map() };
    columns.push(col);
    for (const p of rep.projects) {
      const display = resolveAlias(p.name, aliases);
      const key = normKey(display);
      if (!projects.has(key)) {
        projects.set(key, { key, name: display, total: 0, weeks: [] });
      }
      const entry = projects.get(key);
      entry.name = display;  /* latest spelling wins */
      const days = p.days === null ? 0 : p.days;
      entry.total += days;
      col.days.set(key, (col.days.get(key) || 0) + days);
      const segs = splitBody(p.bodyMd);
      const tw = segs.find(s => s[0] === 'this week');
      const hasLabels = segs.some(s => s[0] !== null);
      entry.weeks.push({
        file: f.name, week, days: p.days, body: p.bodyMd,
        /* label-less projects (e.g. Others) show their whole body */
        thisWeek: tw ? tw[1] : (hasLabels ? '' : p.bodyMd),
      });
    }
  }
  const list = [...projects.values()].sort((a, b) => b.total - a.total);
  const grandTotal = list.reduce((s, p) => s + p.total, 0);
  return { projects: list, grandTotal, reports: files.length, columns };
}

/* the first week's Thursday decides the quarter, as ISO 8601 does for the year */
function reportQuarter(weeks) {
  const thursday = new Date(isoMonday(weeks.year, weeks.first).getTime() + 3 * DAY_MS);
  return Math.floor(thursday.getUTCMonth() / 3) + 1;
}

/* file: a Report name, as History holds nothing else */
function inRange(file, range) {
  if (range === 'all') return true;
  const r = reportWeeks(file);
  const [kind, year, quarter] = range.split(':');
  return r.year === Number(year) && (kind === 'y' || reportQuarter(r) === Number(quarter));
}

function rangeOptions(files) {
  const years = new Map();
  for (const f of files) {
    const r = reportWeeks(f.name);
    if (!years.has(r.year)) years.set(r.year, new Set());
    years.get(r.year).add(reportQuarter(r));
  }
  const opts = [['all', 'All time']];
  for (const year of [...years.keys()].sort((a, b) => b - a)) {
    opts.push([`y:${year}`, String(year)]);
    for (const q of [...years.get(year)].sort((a, b) => b - a)) {
      opts.push([`q:${year}:${q}`, `${year} Q${q}`]);
    }
  }
  return opts;
}

function summaryMarkdown(hist, rangeLabel) {
  const out = [`# Summary: ${rangeLabel}`, '',
    `${hist.reports} report${hist.reports === 1 ? '' : 's'} · ` +
    `${formatDays(hist.grandTotal)}`, ''];
  for (const p of hist.projects) {
    const share = hist.grandTotal
      ? ` (${Math.round(100 * p.total / hist.grandTotal)}%)` : '';
    out.push(`## ${p.name}: ${formatDays(p.total)}${share}`, '');
    for (const w of p.weeks) {
      if (w.thisWeek.trim()) out.push(`**Week ${w.week}**`, '', w.thisWeek.trim(), '');
    }
  }
  return out.join('\n');
}

function historyCsv(hist) {
  const cell = s => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const rows = [];
  for (const p of hist.projects) {
    for (const w of p.weeks) {
      rows.push([w.file, String(w.week), p.name, w.days === null ? '' : fmtNum(w.days)]);
    }
  }
  rows.sort((a, b) => a[0].localeCompare(b[0]) || a[2].localeCompare(b[2]));
  return [['file', 'week', 'project', 'days'], ...rows]
    .map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

const ALIAS_FILE = '.project-aliases.json';
/* the Evidence the editor and the helper keep beside the Reports */
const HIDDEN_DIR = '.weekly-report';

async function readAliases() {
  const norm = {};
  for (const [from, to] of Object.entries(await readJson(ALIAS_FILE, {}))) {
    norm[normKey(from)] = to;
  }
  return norm;
}

async function writeAlias(from, to) {
  const raw = await readJson(ALIAS_FILE, {});
  raw[from] = to;
  await writeFile(ALIAS_FILE, JSON.stringify(raw, null, 2) + '\n');
}

/* validated categorical slots (adjacent-pair CVD safe); projects past the
   last slot fold into a neutral "Other" instead of a generated hue */
const CHART_COLORS = {
  light: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6'],
  dark: ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9'],
};
const CHART_OTHER = { light: '#c3c2b7', dark: '#5f5e5a' };

const hv = {
  files: [], aliases: {}, slots: new Map(), hist: null,
  range: 'all', query: '', selected: null,
};

function chartColor(key) {
  const mode = isDarkUi() ? 'dark' : 'light';
  const slot = hv.slots.get(key);
  return slot === undefined ? CHART_OTHER[mode] : CHART_COLORS[mode][slot];
}

function swatch(key) {
  const sw = document.createElement('span');
  sw.className = 'swatch';
  sw.style.background = chartColor(key);
  return sw;
}

function markMatches(root, needle) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const text = node.nodeValue;
    const lower = text.toLowerCase();
    let i = lower.indexOf(needle);
    if (i < 0) continue;
    const frag = document.createDocumentFragment();
    let last = 0;
    while (i >= 0) {
      const mark = document.createElement('mark');
      mark.textContent = text.slice(i, i + needle.length);
      frag.append(text.slice(last, i), mark);
      last = i + needle.length;
      i = lower.indexOf(needle, last);
    }
    frag.append(text.slice(last));
    node.replaceWith(frag);
  }
}

function timelineEntry(title, sub, md, needle) {
  const entry = document.createElement('div');
  entry.className = 'tlentry';
  const head = document.createElement('div');
  const wk = document.createElement('span');
  wk.className = 'tlweek';
  wk.textContent = title;
  const meta = document.createElement('span');
  meta.className = 'tldays';
  meta.textContent = sub;
  head.append(wk, meta);
  const body = document.createElement('div');
  body.className = 'tlmd';
  if (md.trim()) {
    const tpl = document.createElement('template');
    tpl.innerHTML = marked.parse(md, { breaks: true, gfm: true });
    if (needle) markMatches(tpl.content, needle);
    /* relative srcs would be fetched from the web server, not the reports */
    for (const img of tpl.content.querySelectorAll('img')) {
      const src = img.getAttribute('src') || '';
      if (/^(https?|data|blob):/.test(src)) continue;
      img.removeAttribute('src');
      fileAt(src).then(f => {
        img.onload = () => URL.revokeObjectURL(img.src);
        img.src = URL.createObjectURL(f);
      }, () => { img.alt = `[missing image: ${src}]`; });
    }
    body.append(tpl.content);
  } else {
    body.innerHTML = '<div class="tlnone">no activity recorded</div>';
  }
  entry.append(head, body);
  return entry;
}

function renderTimeline(project, hist) {
  $('tl-title').textContent = `Timeline: ${project.name}`;
  const sel = $('mergesel');
  const others = hist.projects.filter(p => p !== project);
  $('mergebar').hidden = others.length === 0;
  sel.innerHTML = '';
  for (const o of others) {
    const opt = document.createElement('option');
    opt.value = opt.textContent = o.name;
    sel.appendChild(opt);
  }
  $('mergebtn').onclick = async () => {
    await writeAlias(project.name, sel.value);
    await showHistory();
  };
  const tl = $('histtl');
  tl.innerHTML = '';
  for (const w of project.weeks) {
    tl.appendChild(timelineEntry(`Week ${w.week}`,
      `${w.file.replace(/\.md$/, '')} · ` +
      (w.days !== null ? formatDays(w.days) : 'n/a'), w.thisWeek));
  }
}

function renderSearch(hist, query) {
  const needle = query.toLowerCase();
  $('tl-title').textContent = `Search: "${query}"`;
  $('mergebar').hidden = true;
  const hits = [];
  for (const p of hist.projects) {
    for (const w of p.weeks) {
      if (p.name.toLowerCase().includes(needle) ||
          w.body.toLowerCase().includes(needle)) hits.push({ p, w });
    }
  }
  hits.sort((a, b) => a.w.file.localeCompare(b.w.file));
  const tl = $('histtl');
  tl.innerHTML = hits.length ? '' : '<div class="tlnone">no matches</div>';
  for (const { p, w } of hits) {
    tl.appendChild(timelineEntry(`Week ${w.week} · ${p.name}`,
      w.file.replace(/\.md$/, ''), w.body, needle));
  }
}

function renderSummaryTable(hist) {
  const tbody = $('hsum-body');
  tbody.innerHTML = '';
  const maxTotal = hist.projects.length ? hist.projects[0].total : 0;
  const mk = (cls, ...content) => {
    const td = document.createElement('td');
    td.className = cls;
    td.append(...content);
    return td;
  };
  for (const p of hist.projects) {
    const tr = document.createElement('tr');
    const track = document.createElement('div');
    track.className = 'track';
    const meter = document.createElement('div');
    meter.className = 'meter';
    meter.style.width = maxTotal ? `${100 * p.total / maxTotal}%` : '0';
    track.appendChild(meter);
    tr.append(
      mk('hname', swatch(p.key), p.name),
      mk('num', String(p.weeks.length)),
      mk('num', fmtNum(p.total)),
      mk('num', hist.grandTotal
        ? `${Math.round(100 * p.total / hist.grandTotal)}%` : '0%'),
      mk('', track),
    );
    tr.classList.toggle('sel', !hv.query && p.key === hv.selected);
    tr.onclick = () => {
      hv.selected = p.key;
      hv.query = '';
      $('hsearch').value = '';
      renderHistory();
    };
    tbody.appendChild(tr);
  }
}

const colLabel = c => (/^\d+$/.test(c.week) ? `W${c.week}` : c.file.replace(/\.md$/, ''));

function roundTop(x, y, w, h, r) {
  r = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}` +
    `H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

function renderChart(hist) {
  const box = $('hchart');
  const legend = $('hlegend');
  const cols = hist.columns;
  $('hchartcard').hidden = !cols.length;
  box.innerHTML = '';
  legend.innerHTML = '';
  if (!cols.length) return;

  const order = k => (hv.slots.has(k) ? hv.slots.get(k) : Infinity);
  const name = k => hist.projects.find(p => p.key === k)?.name ?? k;
  /* '' collects every project without a color slot */
  const stacks = cols.map(c => {
    const segs = new Map();
    for (const [key, d] of c.days) {
      if (d <= 0) continue;
      const k = hv.slots.has(key) ? key : '';
      segs.set(k, (segs.get(k) || 0) + d);
    }
    return [...segs].sort((a, b) => order(a[0]) - order(b[0]));
  });
  const totals = stacks.map(s => s.reduce((t, [, d]) => t + d, 0));

  const W = Math.max(320, box.clientWidth);
  const H = 190;
  const pad = { l: 30, r: 6, t: 8, b: 24 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const top = Math.max(1, Math.ceil(Math.max(settings.weekDays, ...totals)));
  const step = top <= 6 ? 1 : Math.ceil(top / 5);
  const y = v => pad.t + plotH * (1 - v / top);
  const band = plotW / cols.length;
  const bw = Math.max(3, Math.min(24, band * 0.6));
  const every = Math.max(1, Math.ceil(36 / band));

  const parts = [];
  for (let v = 0; v <= top; v += step) {
    parts.push(
      `<line class="${v ? 'grid' : 'base'}" x1="${pad.l}" x2="${W - pad.r}" ` +
      `y1="${y(v)}" y2="${y(v)}"/>`,
      `<text class="tick" x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`);
  }
  cols.forEach((c, i) => {
    const x = pad.l + band * i + (band - bw) / 2;
    let base = 0;
    stacks[i].forEach(([key, d], j) => {
      const isTop = j === stacks[i].length - 1;
      const y0 = y(base);
      const y1 = y(base + d) + (isTop ? 0 : 2);  /* 2px surface gap */
      base += d;
      if (y0 - y1 <= 0) return;
      const fill = chartColor(key);
      parts.push(isTop
        ? `<path d="${roundTop(x, y1, bw, y0 - y1, 4)}" fill="${fill}"/>`
        : `<rect x="${x}" y="${y1}" width="${bw}" height="${y0 - y1}" fill="${fill}"/>`);
    });
    if (i % every === 0) {
      parts.push(`<text class="tick" x="${pad.l + band * (i + 0.5)}" y="${H - 6}" ` +
        `text-anchor="middle">${esc(colLabel(c))}</text>`);
    }
    parts.push(`<rect class="hit" data-i="${i}" x="${pad.l + band * i}" y="${pad.t}" ` +
      `width="${band}" height="${plotH}"/>`);
  });
  box.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ` +
    `role="img" aria-label="Days per project per week">${parts.join('')}</svg>`;

  const keys = [...new Set(stacks.flat().map(([k]) => k))]
    .sort((a, b) => order(a) - order(b));
  for (const k of keys) {
    const item = document.createElement('span');
    item.className = 'litem';
    /* not "Other": reports commonly have a real "Others" project */
    item.append(swatch(k), k ? name(k) : 'Smaller projects');
    legend.appendChild(item);
  }

  const svg = box.firstChild;
  const tip = $('htip');
  svg.addEventListener('mousemove', e => {
    const hit = e.target.closest('.hit');
    if (!hit) {
      tip.hidden = true;
      return;
    }
    const i = Number(hit.dataset.i);
    const c = cols[i];
    const rows = [...c.days].filter(([, d]) => d > 0).sort((a, b) => b[1] - a[1]);
    tip.innerHTML =
      `<div class="tiph">Week ${esc(c.week)} · ${esc(c.file.replace(/\.md$/, ''))}</div>` +
      rows.map(([k, d]) => '<div class="tipr">' +
        `<span class="swatch" style="background:${chartColor(k)}"></span>` +
        `<span>${esc(name(k))}</span><b>${fmtNum(d)}</b></div>`).join('') +
      `<div class="tipr tipt"><span></span><span>Total</span><b>${fmtNum(totals[i])}</b></div>` +
      '<div class="tipf">click to open</div>';
    tip.hidden = false;
    const r = box.getBoundingClientRect();
    const left = e.clientX - r.left + 14;
    tip.style.left = `${Math.min(left, r.width - tip.offsetWidth - 4)}px`;
    tip.style.top = `${e.clientY - r.top + 14}px`;
  });
  svg.addEventListener('mouseleave', () => { tip.hidden = true; });
  svg.addEventListener('click', e => {
    const hit = e.target.closest('.hit');
    if (hit) {
      openReport(cols[Number(hit.dataset.i)].file)
        .catch(err => setStatus('Open failed: ' + err.message));
    }
  });
}

function renderHistory() {
  const hist = aggregateHistory(
    hv.files.filter(f => inRange(f.name, hv.range)), hv.aliases);
  hv.hist = hist;
  $('hv-meta').textContent =
    `${hist.reports} report${hist.reports === 1 ? '' : 's'} · ` +
    `${formatDays(hist.grandTotal)} total`;
  if (!hist.projects.some(p => p.key === hv.selected)) {
    hv.selected = hist.projects.length ? hist.projects[0].key : null;
  }
  renderSummaryTable(hist);
  renderChart(hist);
  if (hv.query) {
    renderSearch(hist, hv.query);
  } else if (hv.selected) {
    renderTimeline(hist.projects.find(p => p.key === hv.selected), hist);
  } else {
    $('tl-title').textContent = 'Timeline';
    $('mergebar').hidden = true;
    $('histtl').innerHTML = '<div class="tlnone">no reports found</div>';
  }
}

async function showHistory() {
  const names = (await listFiles()).filter(f => reportWeeks(f)).sort();
  hv.files = [];
  for (const n of names) hv.files.push({ name: n, text: await readFile(n) });
  hv.aliases = await readAliases();
  /* rank over all reports so a project keeps its color across period filters */
  hv.slots = new Map(aggregateHistory(hv.files, hv.aliases).projects
    .slice(0, CHART_COLORS.light.length).map((p, i) => [p.key, i]));
  const opts = rangeOptions(hv.files);
  if (!opts.some(([v]) => v === hv.range)) hv.range = 'all';
  const sel = $('hrange');
  sel.innerHTML = '';
  for (const [value, label] of opts) sel.add(new Option(label, value));
  sel.value = hv.range;
  $('histview').classList.add('open');
  renderHistory();
}

function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const year = t.getUTCFullYear();
  const start = new Date(Date.UTC(year, 0, 1));
  return { year, week: Math.ceil(((t - start) / 86400000 + 1) / 7) };
}

/* --------------------------------------------------------- folder + storage */

/* base: the open Report's text as last loaded or saved, which a disk check
   compares the file with; disk: null, 'conflict' or 'missing' while writes
   to the open Report are paused */
const state = {
  dir: null, current: null, files: [], dirty: false, saveTimer: null,
  lastEmail: null, renderedText: null, renderGen: 0,
  base: null, disk: null, diskText: null,
};

function idbOpen() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('weekly-report', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbGet(key) {
  const db = await idbOpen();
  return new Promise((res, rej) => {
    const t = db.transaction('kv').objectStore('kv').get(key);
    t.onsuccess = () => res(t.result);
    t.onerror = () => rej(t.error);
  });
}
async function idbSet(key, value) {
  const db = await idbOpen();
  return new Promise((res, rej) => {
    const t = db.transaction('kv', 'readwrite').objectStore('kv').put(value, key);
    t.onsuccess = () => res();
    t.onerror = () => rej(t.error);
  });
}

async function listFiles() {
  const names = [];
  for await (const entry of state.dir.values()) {
    if (entry.kind === 'file' && entry.name.endsWith('.md')) names.push(entry.name);
  }
  return names.sort().reverse();
}
async function readFile(name) {
  return (await (await state.dir.getFileHandle(name)).getFile()).text();
}
/* the editor holds LF only, so the open Report is compared in LF too */
async function readReport(name) {
  return (await readFile(name)).replace(/\r\n?/g, '\n');
}
async function writeFile(name, content) {
  const fh = await state.dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(content);
  await w.close();
}
async function fileExists(name) {
  try {
    await state.dir.getFileHandle(name);
    return true;
  } catch {
    return false;
  }
}
async function readJson(name, fallback) {
  try {
    return JSON.parse(await readFile(name));
  } catch {
    return fallback;
  }
}
async function fileAt(path) {
  const parts = path.split('/').filter(Boolean);
  let dir = state.dir;
  for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
  return (await dir.getFileHandle(parts[parts.length - 1])).getFile();
}
async function removePath(path) {
  const parts = path.split('/').filter(Boolean);
  let dir = state.dir;
  for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
  await dir.removeEntry(parts[parts.length - 1]);
}
async function writePath(path, data) {
  const parts = path.split('/').filter(Boolean);
  let dir = state.dir;
  for (const part of parts.slice(0, -1)) {
    dir = await dir.getDirectoryHandle(part, { create: true });
  }
  const w = await (await dir.getFileHandle(parts[parts.length - 1], { create: true }))
    .createWritable();
  await w.write(data);
  await w.close();
}

async function loadSettings() {
  applySettings(await readJson(SETTINGS_FILE, {}));
}

async function saveSettings(raw) {
  applySettings(raw);
  await writeFile(SETTINGS_FILE, JSON.stringify(changedSettings(), null, 2) + '\n');
}


/* .git and other dot entries stay out of exports */
const KEEP_DOTFILES = new Set([ALIAS_FILE, SETTINGS_FILE, HIDDEN_DIR]);
const IMPORTABLE =
  /^(?:[^/]+\.md|leave\.txt|capture\.txt|\.project-aliases\.json|\.weekly-report\.json|images\/[^/]+\.(?:png|jpe?g|gif)|\.weekly-report\/(?:associations\.json|(?:snapshots|evidence)\/[^/.][^/]*\.json))$/i;

async function collectFiles(dir, prefix = '') {
  const out = [];
  for await (const entry of dir.values()) {
    if (entry.name.startsWith('.') && !KEEP_DOTFILES.has(entry.name)) continue;
    const path = prefix + entry.name;
    if (entry.kind === 'directory') {
      out.push(...await collectFiles(entry, `${path}/`));
    } else {
      out.push({ path, file: await entry.getFile() });
    }
  }
  return out;
}

async function exportZip() {
  const entries = [];
  for (const { path, file } of await collectFiles(state.dir)) {
    entries.push({
      name: `weekly-reports/${path}`,
      data: new Uint8Array(await file.arrayBuffer()),
      date: new Date(file.lastModified),
    });
  }
  download(`weekly-reports-${new Date().toISOString().slice(0, 10)}.zip`,
    zipStore(entries));
  return entries.length;
}

/* entries: [{path, data}]; a folder pick or zip wraps everything in one
   top-level directory, which is dropped */
async function importEntries(entries) {
  /* macOS zips carry __MACOSX/ and ._ shadow files outside the top folder */
  entries = entries.filter(e => !/(^|\/)(__MACOSX\/|\._|\.DS_Store$)/.test(e.path));
  const top = entries[0]?.path.split('/')[0];
  if (top && entries.every(e => e.path.startsWith(`${top}/`))) {
    for (const e of entries) e.path = e.path.slice(top.length + 1);
  }
  const ok = entries.filter(e => IMPORTABLE.test(e.path));
  if (!ok.length) throw new Error('nothing to import: expected .md reports and images/');
  let clashes = 0;
  for (const e of ok) {
    if (await fileAt(e.path).then(() => true, () => false)) clashes++;
  }
  if (clashes && !confirm(`${clashes} of ${ok.length} files already exist and will ` +
                          'be overwritten. Continue?')) return 0;
  for (const e of ok) await writePath(e.path, e.data);
  imageCache.clear();
  return ok.length;
}

/* ----------------------------------------------------------------------- UI */

const $ = id => document.getElementById(id);
const setStatus = t => { $('status').textContent = t; };

async function loadList(preferred) {
  const files = await listFiles();
  state.files = files;
  showMissingCount(files, (await readLeave()).weeks);
  const el = $('file');
  el.innerHTML = '';
  for (const f of files) {
    const o = document.createElement('option');
    o.value = f;
    const r = reportWeeks(f);
    const notes = r ? [periodDates(r), ...overlapProblems(f, files)] : [notReportReason(f)];
    o.textContent = [f, ...notes].join(' · ');
    el.appendChild(o);
  }
  /* typing with no file open would be silently lost */
  $('editor').readOnly = !files.length;
  $('empty').hidden = files.length > 0;
  if (files.length) {
    state.current = preferred && files.includes(preferred) ? preferred : files.find(reportWeeks) ?? files[0];
    el.value = state.current;
    await openFile(state.current);
  } else {
    state.current = null;
    state.base = null;
    clearDisk();
    state.lastEmail = state.renderedText = null;
    $('editor').value = '';
    renderHighlight();
    $('preview').srcdoc = '';
    renderOutline();
    setStatus('');
  }
}

async function openReport(name) {
  await flushSave();
  $('histview').classList.remove('open');
  $('file').value = name;
  await openFile(name);
}

async function openFile(name) {
  const text = await readReport(name);
  state.current = name;
  state.base = text;
  clearDisk();
  zeroPick.clear();
  $('editor').value = text;
  renderHighlight();
  state.dirty = false;
  $('dirty').hidden = true;
  setStatus('');
  /* until its own snapshot is read, the last Report's must not answer */
  ev.snapshot = ev.view = null;
  ev.ready = false;
  showNewEvidence(false);
  renderOutline();
  await loadEvidence(name);
  checkNewEvidence().catch(() => {});
  await refresh();
}

async function refresh() {
  /* image embedding awaits, so an older render can finish after a newer one */
  const gen = ++state.renderGen;
  const text = $('editor').value;
  const { html, warnings } = await renderEmail(parseReport(text));
  if (gen !== state.renderGen) return;
  state.lastEmail = html;
  state.renderedText = text;
  const sizeKb = new Blob([html]).size / 1024;
  if (sizeKb > 95) {
    warnings.push('Email exceeds ~100 KB; Gmail may clip the message');
  }
  const banner = warnings.map(w =>
    '<div style="background:#fff8e1;border:1px solid #f0dc9a;color:#6b5d1f;' +
    'border-radius:4px;padding:7px 12px;margin:0 0 8px 0;' +
    `font:12.5px system-ui;">${esc(w)}</div>`).join('');
  const bg = getComputedStyle(document.documentElement)
    .getPropertyValue('--preview-bg').trim();
  const doc =
    '<!doctype html><html><head><meta charset="utf-8"></head>' +
    `<body style="margin:0;padding:18px;background:${bg};` +
    `zoom:${previewZoom()};">` +
    '<div style="max-width:700px;margin:0 auto;">' + banner +
    '<div style="color:#8a94a6;font:12px system-ui;text-align:center;' +
    `margin:0 0 10px 0;">Email size: ${sizeKb.toFixed(0)} KB` +
    ' · preview approximates Outlook rendering</div>' +
    '<div style="background:#ffffff;border:1px solid #dce0e6;border-radius:6px;' +
    `padding:26px 30px;">${html}</div>` +
    '</div></body></html>';
  const fr = $('preview');
  const y = fr.contentWindow ? fr.contentWindow.scrollY : 0;
  fr.onload = () => {
    fr.contentWindow.scrollTo(0, y);
    blockFileDrops(fr.contentWindow);
    fr.contentWindow.addEventListener('wheel', ev => {
      if (!ev.ctrlKey) return;
      ev.preventDefault();
      setPreviewZoom(previewZoom() + (ev.deltaY < 0 ? 0.1 : -0.1));
    }, { passive: false });
  };
  fr.srcdoc = doc;
}

function previewZoom() {
  return parseFloat(localStorage.getItem('previewzoom')) || 1;
}

function setPreviewZoom(z) {
  z = Math.min(3, Math.max(0.5, Math.round(z * 10) / 10));
  localStorage.setItem('previewzoom', String(z));
  const w = $('preview').contentWindow;
  if (w && w.document.body) w.document.body.style.zoom = z;
  $('zoomlvl').textContent = Math.round(z * 100) + '%';
}

/* false when the disk check stopped the write */
async function save() {
  if (!state.current) return true;
  const saved = await diskTurn(async () => {
    if (await compareWithDisk() !== 'same') return false;
    const text = $('editor').value;
    await writeFile(state.current, text);
    state.base = text;
    markSaved(text, 'Saved');
    return true;
  });
  if (saved) await refresh();
  return saved;
}

function markSaved(text, message) {
  /* typing during the write leaves a newer autosave pending */
  if ($('editor').value !== text) return;
  state.dirty = false;
  $('dirty').hidden = true;
  setStatus(message);
}

/* before anything that changes state.current or state.dir; refuses while
   unsaved text cannot be written, so switching away never discards it */
async function flushSave() {
  clearTimeout(state.saveTimer);
  if (state.dirty && !await save()) throw new Error('resolve the change on disk first');
}

/* ------------------------------------------------------- changes on disk */

const DISK_MSG = {
  conflict: 'Changed on disk: autosave paused. Copy across what you want ' +
    'to keep, then choose a version.',
  missing: 'The Report cannot be read on disk: writes are paused and your ' +
    'text stays here.',
};

function showDisk(kind, text = null) {
  state.disk = kind;
  state.diskText = text;
  $('diskbar').hidden = false;
  $('disk-msg').textContent = DISK_MSG[kind];
  $('disk-use').hidden = $('disk-mine').hidden = kind !== 'conflict';
  $('disk-retry').hidden = kind !== 'missing';
  $('diskview').hidden = kind !== 'conflict';
  if (kind === 'conflict') $('diskview').value = text;
}

function clearDisk() {
  state.disk = state.diskText = null;
  $('diskbar').hidden = $('diskview').hidden = true;
}

/* replaces the editor text without writing; not an evidence refresh */
function loadText(text, message) {
  clearTimeout(state.saveTimer);
  state.base = text;
  $('editor').value = text;
  renderHighlight();
  state.dirty = false;
  $('dirty').hidden = true;
  setStatus(message);
  renderOutline();
  checkNewEvidence().catch(() => {});
  return refresh();
}

/* Text, not timestamps: 'same' lets the caller go on; 'reloaded',
   'conflict' and 'missing' stop it. The editor is read after the file, so
   typing during the read counts. */
async function compareWithDisk() {
  if (!state.current) return 'same';
  let text;
  try {
    text = await readReport(state.current);
  } catch {
    showDisk('missing');
    setStatus('Cannot read the Report on disk');
    return 'missing';
  }
  const mine = $('editor').value;
  if (text === mine) {
    state.base = text;
    markSaved(text, $('status').textContent);
    clearDisk();
    return 'same';
  }
  if (text === state.base) {
    /* readable and unchanged again: the paused edits can be saved now */
    const resume = state.disk && state.dirty;
    clearDisk();
    if (resume) scheduleSave();
    return 'same';
  }
  if (mine === state.base) {
    clearDisk();
    await loadText(text, 'Updated from disk');
    return 'reloaded';
  }
  if (text !== state.diskText) setStatus('Changed on disk');
  showDisk('conflict', text);
  return 'conflict';
}

/* one check at a time: focus and visibility often arrive together */
let diskQueue = Promise.resolve();
/* a comparison that met this editor's own write halfway would take it for
   someone else's, so comparing and writing take turns */
function diskTurn(task) {
  const run = diskQueue.then(task);
  diskQueue = run.catch(() => {});
  return run;
}
const checkDisk = () => diskTurn(compareWithDisk);

/* the author's choice applies only to the disk version they reviewed */
async function resolveConflict(useDisk) {
  let text;
  try {
    text = await readReport(state.current);
  } catch {
    showDisk('missing');
    return;
  }
  if (text !== state.diskText) {
    showDisk('conflict', text);
    setStatus('Changed on disk again: review the new version');
    return;
  }
  if (useDisk) {
    clearDisk();
    await loadText(text, 'Using the disk version');
    return;
  }
  const mine = $('editor').value;
  await writeFile(state.current, mine);
  state.base = mine;
  clearDisk();
  markSaved(mine, 'Saved my text');
  await refresh();
}

$('disk-use').addEventListener('click', () => {
  resolveConflict(true).catch(e => setStatus('Failed: ' + e.message));
});
$('disk-mine').addEventListener('click', () => {
  resolveConflict(false).catch(e => setStatus('Failed: ' + e.message));
});
$('disk-retry').addEventListener('click', () => {
  checkDisk().catch(e => setStatus('Failed: ' + e.message));
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') checkDisk().catch(() => {});
});
window.addEventListener('focus', () => checkDisk().catch(() => {}));

/* export only what the author reviewed: a reload stops it for a look */
async function diskAllowsExport(verb) {
  const disk = await checkDisk();
  if (disk === 'same') return true;
  setStatus(disk === 'reloaded' ? 'Updated from disk: review and try again'
    : disk === 'conflict' ? `Not ${verb}: resolve the change on disk first`
      : `Not ${verb}: the Report cannot be read on disk`);
  return false;
}

function scheduleSave() {
  state.dirty = true;
  $('dirty').hidden = false;
  setStatus('…');
  renderOutline();
  renderEvidence();
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(
    () => save().catch(e => setStatus('Save failed: ' + e.message)), 600);
}

/* outline + reorder */

function splitSections(text) {
  const lines = text.split('\n');
  const sections = [];
  let fence = false, cur = null;
  lines.forEach((ln, i) => {
    if (FENCE_RE.test(ln)) fence = !fence;
    if (!fence && ln.startsWith('## ')) {
      if (cur) cur.end = i;
      cur = { start: i, end: lines.length, name: ln.slice(3).trim() };
      sections.push(cur);
    }
  });
  return { lines, sections };
}
function lineToChar(lines, lineIdx) {
  let n = 0;
  for (let i = 0; i < lineIdx; i++) n += lines[i].length + 1;
  return n;
}
function moveSection(idx, dir) {
  const ed = $('editor');
  const { lines, sections } = splitSections(ed.value);
  const j = idx + dir;
  if (j < 0 || j >= sections.length) return;
  const lo = sections[Math.min(idx, j)], hi = sections[Math.max(idx, j)];
  const norm = arr => {
    const c = [...arr];
    while (c.length && !c[c.length - 1].trim()) c.pop();
    c.push('');
    return c;
  };
  const blockLo = norm(lines.slice(lo.start, lo.end));
  const blockHi = norm(lines.slice(hi.start, hi.end));
  const assembled = [
    ...lines.slice(0, lo.start), ...blockHi, ...blockLo, ...lines.slice(hi.end),
  ];
  setText(ed, assembled.join('\n'));
  const pos = lineToChar(assembled, dir < 0 ? lo.start : lo.start + blockHi.length);
  ed.setSelectionRange(pos, pos);
}
/* changes: [[section index, state, days]], written in one undoable edit */
function writeDays(changes) {
  const ed = $('editor');
  const { lines, sections } = splitSections(ed.value);
  for (const [idx, st, days] of changes) {
    const h = parseHeading(sections[idx].name);
    if (h.state !== 'malformed') {
      lines[sections[idx].start] = `## ${h.name} - ${daysSuffix(st, days)}`;
    }
  }
  setText(ed, lines.join('\n'));
}
/* an actual change confirms the new value; unfilled and unknown Days have
   no value to step from */
function adjustDays(idx, delta) {
  const h = parseHeading(splitSections($('editor').value).sections[idx].name);
  if (h.days === null || h.days + delta < 0) return;
  writeDays([[idx, 'confirmed', h.days + delta]]);
}
function jumpTo(startLine, selectLine = false) {
  const ed = $('editor');
  const { lines } = splitSections(ed.value);
  const pos = lineToChar(lines, startLine);
  ed.focus();
  ed.setSelectionRange(pos, selectLine ? pos + lines[startLine].length : pos);
  ed.scrollTop = Math.max(0, (startLine / lines.length) * ed.scrollHeight - 40);
}
const OUTLINE_DAYS = {
  confirmed: d => `${fmtNum(d)}d`,
  proposed: d => `~${fmtNum(d)}d`,
  unknown: () => '?d',
  unfilled: () => '_d',
  malformed: () => '!',
};

/* unfilled Projects ticked for "Set selected to 0", by name and which of
   that name, so moving rows keeps the ticks and two "New project" rows
   tick apart; never preselected, so a zero is always the author's
   explicit statement */
const zeroPick = new Set();

/* takes the author to an outstanding Project; a malformed heading is
   selected, since that text is what needs repair */
function focusPending(after = -1) {
  const { sections } = splitSections($('editor').value);
  if (bd.on) {
    showPending(sections);
    return;
  }
  const pending = sections.map((s, i) => [s, i, parseHeading(s.name)])
    .filter(([, , h]) => h.state !== 'confirmed');
  if (!pending.length) return;
  const [s, , h] = pending.find(([sec]) => sec.start > after) || pending[0];
  jumpTo(s.start, h.state === 'malformed');
  renderOutline();
}

function editDays(cell, idx, h) {
  const input = document.createElement('input');
  input.className = 'oinput';
  input.inputMode = 'decimal';
  input.value = h.days === null ? '' : fmtNum(h.days);
  input.title = 'Days: Enter confirms, Escape cancels';
  let done = false;
  const finish = commit => {
    if (done) return;
    done = true;
    const v = Number(input.value.trim().replace(',', '.'));
    if (commit && input.value.trim() && Number.isFinite(v) && v >= 0) {
      writeDays([[idx, 'confirmed', v]]);
    } else {
      renderOutline();
    }
  };
  input.onkeydown = e => {
    if (e.key === 'Enter') finish(true);
    else if (e.key === 'Escape') finish(false);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  input.onblur = () => finish(false);
  cell.replaceWith(input);
  input.focus();
  input.select();
}

function renderOutline() {
  const ed = $('editor');
  const { sections } = splitSections(ed.value);
  const caretLine = ed.value.slice(0, ed.selectionStart).split('\n').length - 1;
  const el = $('olist');
  el.innerHTML = '';
  let total = 0;
  let pending = 0;
  const unfilled = [];
  const seen = new Map();
  const button = (text, title, onclick, cls = '') => {
    const b = document.createElement('button');
    b.textContent = text;
    b.title = title;
    b.className = cls;
    b.onclick = onclick;
    return b;
  };
  sections.forEach((s, i) => {
    const row = document.createElement('div');
    row.className = 'oitem';
    const h = parseHeading(s.name);
    if (document.activeElement === ed && caretLine >= s.start && caretLine < s.end) {
      row.classList.add('ocur');
    }
    const name = document.createElement('span');
    name.className = 'oname';
    name.textContent = h.name;
    name.onclick = () => {
      jumpTo(s.start, h.state === 'malformed');
      showProjectEvidence(h.name);
    };
    const days = document.createElement('span');
    total += h.days ?? 0;
    if (h.state !== 'confirmed') pending++;
    days.className = h.state === 'malformed' ? 'obadge' : `odays ${h.state}`;
    const shown = h.state === 'proposed' && shownProposal(h);
    if (shown) {
      const unrounded = document.createElement('span');
      unrounded.className = 'ounr';
      unrounded.textContent = ` (${shown.unrounded.toFixed(2)})`;
      days.append(`~${fmtNum(h.days)}`, unrounded);
    } else {
      days.textContent = OUTLINE_DAYS[h.state](h.days);
    }
    days.title = h.state === 'confirmed' ? 'Confirmed Days (click to type a number)'
      : h.state === 'malformed' ? `Heading has ${DAYS_NEED.malformed}`
        : `${DAYS_NEED[h.state]} (click to type a number)`;
    if (h.state !== 'malformed') days.onclick = () => editDays(days, i, h);
    const up = button('↑', 'Move up (Alt+Up)', () => moveSection(i, -1));
    up.disabled = i === 0;
    const dn = button('↓', 'Move down (Alt+Down)', () => moveSection(i, 1));
    dn.disabled = i === sections.length - 1;
    const less = button('−', 'A quarter day less', () => adjustDays(i, -0.25), 'dbtn');
    const more = button('+', 'A quarter day more', () => adjustDays(i, 0.25), 'dbtn');
    less.disabled = more.disabled = h.days === null;
    if (h.state === 'unfilled') {
      const nth = (seen.get(h.name) || 0) + 1;
      seen.set(h.name, nth);
      const key = `${nth}:${h.name}`;
      const pick = document.createElement('input');
      pick.type = 'checkbox';
      pick.className = 'opick';
      pick.title = 'Select for "Set selected to 0"';
      pick.checked = zeroPick.has(key);
      pick.onchange = () => {
        if (pick.checked) zeroPick.add(key);
        else zeroPick.delete(key);
        renderOutline();
      };
      row.append(pick);
      unfilled.push([i, key]);
    }
    row.append(name, less, days, more);
    if (h.state === 'proposed') {
      row.append(button('Accept', `Accept ${formatDays(h.days)} as shown`,
        () => writeDays([[i, 'confirmed', h.days]]), 'oaccept'));
    }
    row.append(up, dn);
    el.appendChild(row);
    if (h.state !== 'confirmed') {
      const why = document.createElement('div');
      why.className = 'oreason';
      why.textContent = h.state === 'malformed' ? 'Heading needs a Days suffix' : proposalReason(h);
      el.appendChild(why);
    }
    const was = ev.changed.get(h.name);
    if (was && shownProposal(h)) {
      const figure = x => (x.state === 'unknown' ? '?' : `~${fmtNum(x.days)}`);
      const change = document.createElement('div');
      change.className = 'ochange';
      change.title = 'The last estimate rewrote this proposal';
      change.textContent = `changed: ${figure(was)} → ${figure(h)}`;
      el.appendChild(change);
    }
  });
  for (const k of [...zeroPick]) {
    if (!unfilled.some(([, key]) => key === k)) zeroPick.delete(k);
  }
  const expected = expectedDays();
  const t = $('ototal');
  t.textContent = sections.length
    ? `Total: ${formatDays(total)}` +
      (expected ? ` of ${fmtNum(expected)}` : '') +
      (pending ? ' (not all confirmed)' : '')
    : '';
  t.classList.toggle('warn',
    Boolean(expected && !pending && Math.abs(total - expected) > 1e-9));
  $('ounassigned').textContent = unassignedSummary();
  renderBoard();

  const box = $('opending');
  box.innerHTML = '';
  if (!sections.length) return;
  const count = document.createElement('div');
  count.className = pending ? 'ocount warn' : 'ocount';
  count.textContent = pending
    ? `${pending} Project${pending === 1 ? '' : 's'} need${pending === 1 ? 's' : ''} ` +
      'Confirmed Days'
    : 'All Days confirmed';
  box.append(count);
  if (pending) {
    box.append(button('Next', 'Go to the next Project without Confirmed Days',
      () => focusPending(caretLine)));
  }
  const clear = sections.map((s, i) => [i, parseHeading(s.name)]).filter(([, h]) => knownClear(h));
  if (clear.length) {
    box.append(button(`Accept unflagged proposals (${clear.length})`,
      'Confirm every proposal whose evidence raised no warning; the others stay for review',
      () => writeDays(clear.map(([i, h]) => [i, 'confirmed', h.days]))));
  }
  if (unfilled.length) {
    const picked = unfilled.filter(([, key]) => zeroPick.has(key));
    const zero = button(`Set selected to 0 (${picked.length})`,
      'Confirm 0 days for the ticked unfilled Projects', () => {
        zeroPick.clear();
        writeDays(picked.map(([i]) => [i, 'confirmed', 0]));
      });
    zero.disabled = !picked.length;
    box.append(zero);
  }
}

/* editor edits */

/* execCommand keeps the edit on the native undo stack (and fires input);
   setRangeText and assigning .value bypass it */
function replaceRange(ed, start, end, text) {
  if (bd.on) {
    /* the board keeps its own history, and its buttons keep the focus */
    textWillChange();
    ed.setRangeText(text, start, end, 'end');
    ed.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  ed.focus();
  ed.setSelectionRange(start, end);
  const ok = text
    ? document.execCommand('insertText', false, text)
    : start === end || document.execCommand('delete');
  if (!ok) {
    ed.setRangeText(text, start, end, 'end');
    ed.dispatchEvent(new Event('input'));
  }
}

/* replaces only the changed middle so undo and scroll stay local */
function setText(ed, text) {
  const old = ed.value;
  if (old === text) return;
  let a = 0;
  while (a < old.length && a < text.length && old[a] === text[a]) a++;
  let b = 0;
  while (b < old.length - a && b < text.length - a &&
         old[old.length - 1 - b] === text[text.length - 1 - b]) b++;
  replaceRange(ed, a, old.length - b, text.slice(a, text.length - b));
}

function lineBlock(ed) {
  const { selectionStart: s, selectionEnd: e } = ed;
  const start = ed.value.lastIndexOf('\n', s - 1) + 1;
  /* a selection ending at column 0 does not include that line */
  let end = ed.value.indexOf('\n', e > s && ed.value[e - 1] === '\n' ? e - 1 : e);
  if (end === -1) end = ed.value.length;
  return { s, e, start, end, block: ed.value.slice(start, end) };
}

function indentSelection(ed, dir) {
  const { s, e, start, end, block } = lineBlock(ed);
  const out = block.split('\n').map(ln =>
    dir > 0 ? INDENT + ln : ln.replace(/^ {1,4}/, '')).join('\n');
  if (out === block) return;
  replaceRange(ed, start, end, out);
  if (s === e) {
    const pos = Math.max(start, s + out.length - block.length);
    ed.setSelectionRange(pos, pos);
  } else {
    ed.setSelectionRange(start, start + out.length);
  }
}

function toggleList(ed, numbered) {
  const { s, e, start, end, block } = lineBlock(ed);
  const lines = block.split('\n');
  const re = numbered ? /^(\s*)\d+[.)]\s/ : /^(\s*)[-*+]\s/;
  const remove = lines.some(ln => ln.trim()) &&
    lines.every(ln => !ln.trim() || re.test(ln));
  let n = 0;
  const out = lines.map(ln => {
    if (remove) return ln.replace(re, '$1');
    if (!ln.trim() && lines.length > 1) return ln;
    const bare = ln.replace(/^(\s*)(?:[-*+]|\d+[.)])\s/, '$1');
    const lead = bare.match(/^\s*/)[0];
    return `${lead}${numbered ? `${++n}.` : '-'} ${bare.trimStart()}`;
  }).join('\n');
  replaceRange(ed, start, end, out);
  if (s !== e) ed.setSelectionRange(start, start + out.length);
}

function wrapSelection(ed, open, close = open) {
  const s = ed.selectionStart;
  const e = ed.selectionEnd;
  const sel = ed.value.slice(s, e);
  if (sel.startsWith(open) && sel.endsWith(close) &&
      sel.length >= open.length + close.length) {
    const inner = sel.slice(open.length, sel.length - close.length);
    replaceRange(ed, s, e, inner);
    ed.setSelectionRange(s, s + inner.length);
    return;
  }
  replaceRange(ed, s, e, open + sel + close);
  if (sel) {
    ed.setSelectionRange(s, e + open.length + close.length);
  } else {
    ed.setSelectionRange(s + open.length, s + open.length);
  }
}

function insertLink(ed) {
  const s = ed.selectionStart;
  const e = ed.selectionEnd;
  const sel = ed.value.slice(s, e).trim();
  const url = prompt('Link address:', /^https?:\/\//.test(sel) ? sel : 'https://');
  if (!url || url === 'https://') {
    ed.focus();
    return;
  }
  const text = sel && sel !== url ? sel : url;
  replaceRange(ed, s, e, `[${text}](${url})`);
}

function insertCode(ed) {
  const s = ed.selectionStart;
  const e = ed.selectionEnd;
  const sel = ed.value.slice(s, e);
  if (sel && !sel.includes('\n')) {
    wrapSelection(ed, '`');
    return;
  }
  const lead = s > 0 && ed.value[s - 1] !== '\n' ? '\n' : '';
  replaceRange(ed, s, e, `${lead}\`\`\`\n${sel.replace(/\n$/, '')}\n\`\`\`\n`);
  if (!sel) {
    const pos = s + lead.length + 4;
    ed.setSelectionRange(pos, pos);
  }
}

function addProject(ed) {
  const { lines, sections } = splitSections(ed.value);
  const line = ed.value.slice(0, ed.selectionStart).split('\n').length - 1;
  const cur = sections.find(s => line >= s.start && line < s.end);
  const at = cur ? cur.end : (sections.length ? sections[0].start : lines.length);
  const block = newProjectLines('New project').join('\n');
  let pos;
  let text;
  if (at < lines.length) {
    pos = lineToChar(lines, at);
    text = `${block}\n`;
  } else {
    pos = ed.value.length;
    const sep = ed.value.endsWith('\n\n') || !ed.value ? ''
      : ed.value.endsWith('\n') ? '\n' : '\n\n';
    text = sep + block;
  }
  replaceRange(ed, pos, pos, text);
  const nameAt = pos + text.indexOf('New project');
  ed.setSelectionRange(nameAt, nameAt + 'New project'.length);
}

function editorKeydown(e) {
  const ed = e.target;
  if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey &&
      !e.shiftKey && !e.isComposing && ed.selectionStart === ed.selectionEnd) {
    const pos = ed.selectionStart;
    const lineStart = ed.value.lastIndexOf('\n', pos - 1) + 1;
    const m = ed.value.slice(lineStart, pos)
      .match(/^(\s*)([-*+]|\d+[.)])\s(.*)$/);
    if (m) {
      e.preventDefault();
      if (!m[3].trim()) {
        if (m[1].length >= INDENT.length) {   /* step out one level first */
          replaceRange(ed, lineStart, pos, `${m[1].slice(INDENT.length)}${m[2]} `);
        } else {
          replaceRange(ed, lineStart, pos, '');   /* end the list */
        }
      } else {
        const num = m[2].match(/^(\d+)([.)])$/);
        const marker = num ? `${Number(num[1]) + 1}${num[2]}` : m[2];
        replaceRange(ed, pos, pos, `\n${m[1]}${marker} `);
      }
    }
    return;
  }
  if (e.key === 'Tab') {
    e.preventDefault();
    indentSelection(ed, e.shiftKey ? -1 : 1);
    return;
  }
  const key = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && MARKS[key]) {
    e.preventDefault();
    wrapSelection(ed, ...MARKS[key]);
  } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && key === 'k') {
    e.preventDefault();
    insertLink(ed);
  }
}

/* The textarea's own text is transparent; this layer behind it shows the
   same text colored. The extra newline gives a trailing empty line height,
   as the textarea does. */
function renderHighlight() {
  const layer = $('edhl');
  layer.innerHTML = highlightMd($('editor').value) + '\n';
  layer.scrollTop = $('editor').scrollTop;
}

function tidy(ed) {
  const out = tidyReport(ed.value);
  if (out === ed.value) {
    setStatus('Already tidy');
    return;
  }
  setText(ed, out);
  setStatus('Tidied (Ctrl+Z undoes it)');
}

const TOOLBAR = {
  bold: ed => wrapSelection(ed, ...MARKS.b),
  italic: ed => wrapSelection(ed, ...MARKS.i),
  underline: ed => wrapSelection(ed, ...MARKS.u),
  bullets: ed => toggleList(ed, false),
  numbers: ed => toggleList(ed, true),
  link: insertLink,
  code: insertCode,
  project: addProject,
  tidy,
};

/* images */

async function upload(file) {
  const images = await state.dir.getDirectoryHandle('images', { create: true });
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const ext = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif' }[file.type];
  if (!ext) throw new Error(`unsupported image type: ${file.type}`);
  let name = `img-${stamp}${ext}`;
  let counter = 1;
  while (await images.getFileHandle(name).then(() => true, () => false)) {
    name = `img-${stamp}-${counter++}${ext}`;
  }
  const fh = await images.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(file);
  await w.close();
  insertImageRef(name);
}

function insertImageRef(name) {
  const ed = textTarget();
  $('imgview').classList.remove('open');
  replaceRange(ed, ed.selectionStart, ed.selectionEnd, `![](images/${name})\n`);
}

let imgUrls = [];

async function openImagePanel() {
  const grid = $('imggrid');
  grid.innerHTML = '';
  imgUrls.forEach(URL.revokeObjectURL);
  imgUrls = [];
  const names = [];
  let images = null;
  try {
    images = await state.dir.getDirectoryHandle('images');
    for await (const e of images.values()) {
      if (e.kind === 'file' && /\.(png|jpe?g|gif)$/i.test(e.name)) {
        names.push(e.name);
      }
    }
  } catch {
    /* no images yet */
  }
  names.sort().reverse();
  for (const n of names) {
    const file = await (await images.getFileHandle(n)).getFile();
    const url = URL.createObjectURL(file);
    imgUrls.push(url);
    const card = document.createElement('div');
    card.className = 'imgcard';
    card.title = `Insert ${n}`;
    const im = document.createElement('img');
    im.src = url;
    const cap = document.createElement('div');
    cap.className = 'imgname';
    cap.textContent = n;
    const del = document.createElement('button');
    del.className = 'imgdel';
    del.textContent = '✕';
    del.title = 'Delete image file';
    del.onclick = async ev => {
      ev.stopPropagation();
      if (!confirm(`Delete ${n}? Reports referencing it will show a ` +
                   'missing image.')) return;
      await images.removeEntry(n);
      await openImagePanel();
    };
    card.onclick = () => insertImageRef(n);
    card.append(im, cap, del);
    grid.appendChild(card);
  }
  if (!grid.children.length) {
    grid.innerHTML = '<div class="tlnone">no images yet</div>';
  }
  $('imgview').classList.add('open');
}

/* storage gate */

async function start(dir) {
  state.dir = dir;
  imageCache.clear();
  $('gate').style.display = 'none';
  await loadSettings();
  await loadList();
  await offerBrowserReports();
}

const OFFERED_KEY = 'browser-storage-offered';

/* Reports kept in this browser's storage before it was retired: offered once,
   copied without overwriting anything, and never deleted */
async function offerBrowserReports() {
  try {
    if (localStorage.getItem(OFFERED_KEY)) return;
  } catch { return; }
  let old;
  try {
    old = await (await navigator.storage.getDirectory()).getDirectoryHandle('weekly-reports');
  } catch { return; }
  const entries = (await collectFiles(old)).filter(e => IMPORTABLE.test(e.path));
  const reports = entries.filter(e => e.path.endsWith('.md')).length;
  if (!reports) return;
  try {
    localStorage.setItem(OFFERED_KEY, '1');
  } catch { /* without storage the offer may come back, which loses nothing */ }
  if (!confirm(`This browser's storage still holds ${reports} Report` +
      `${reports === 1 ? '' : 's'} from before. Copy them into "${state.dir.name}"? ` +
      'Nothing is overwritten or deleted.')) return;
  const kept = [];
  for (const { path, file } of entries) {
    if (await fileAt(path).then(() => true, () => false)) kept.push(path);
    else await writePath(path, file);
  }
  await loadSettings();
  await loadList(state.current);
  const copied = entries.length - kept.length;
  setStatus(`Copied ${copied} file${copied === 1 ? '' : 's'} from browser storage` +
    (kept.length ? `; kept the folder's own ${kept.join(', ')}` : ''));
}

async function pickFolder() {
  const dir = await window.showDirectoryPicker({ mode: 'readwrite' });
  await flushSave();
  await idbSet('dir', dir);
  await start(dir);
}

async function init() {
  if (!window.showDirectoryPicker) {
    $('open-folder').hidden = true;
    $('gate-err').textContent =
      'This browser cannot open a folder: use a current Chrome or Edge.';
    return;
  }
  const stored = await idbGet('dir').catch(() => null);
  if (!stored) return;
  /* Chrome's "allow on every visit" keeps the grant across sessions */
  if (await stored.queryPermission({ mode: 'readwrite' }) === 'granted') {
    await start(stored);
    return;
  }
  const btn = $('reopen-folder');
  btn.hidden = false;
  btn.textContent = `Reopen "${stored.name}"`;
  btn.onclick = async () => {
    try {
      const perm = await stored.requestPermission({ mode: 'readwrite' });
      if (perm === 'granted') await start(stored);
      else $('gate-err').textContent = 'Permission denied.';
    } catch (e) { $('gate-err').textContent = e.message; }
  };
}

$('open-folder').addEventListener('click', () => {
  pickFolder().catch(e => {
    if (e.name !== 'AbortError') $('gate-err').textContent = e.message;
  });
});

/* storage dialog */

function openStorage() {
  $('st-where').textContent = `Folder "${state.dir.name}" on your disk.`;
  $('st-folder').textContent = 'Open another folder…';
  $('st-msg').textContent = '';
  $('storeview').classList.add('open');
}

async function runImport(entries) {
  try {
    await flushSave();
    const n = await importEntries(entries);
    if (!n) return;
    await loadSettings();
    await loadList(state.current);
    $('st-msg').textContent = `Imported ${n} file${n === 1 ? '' : 's'}.`;
  } catch (err) {
    $('st-msg').textContent = 'Import failed: ' + err.message;
  }
}

$('storage').addEventListener('click', () => { if (state.dir) openStorage(); });
$('st-close').addEventListener('click', () => $('storeview').classList.remove('open'));
$('st-folder').addEventListener('click', () => {
  pickFolder().then(() => $('storeview').classList.remove('open'), e => {
    if (e.name !== 'AbortError') $('st-msg').textContent = e.message;
  });
});
$('st-import-dir').addEventListener('click', () => $('importdir').click());
$('st-import-zip').addEventListener('click', () => $('importzip').click());
$('importdir').addEventListener('change', async e => {
  const files = [...e.target.files];
  e.target.value = '';
  await runImport(files.map(f => ({ path: f.webkitRelativePath || f.name, data: f })));
});
$('importzip').addEventListener('change', async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    await runImport(await unzip(f));
  } catch (err) {
    $('st-msg').textContent = 'Import failed: ' + err.message;
  }
});
$('st-export').addEventListener('click', async () => {
  try {
    await flushSave();
    const n = await exportZip();
    $('st-msg').textContent = `Exported ${n} file${n === 1 ? '' : 's'}.`;
  } catch (err) {
    $('st-msg').textContent = 'Export failed: ' + err.message;
  }
});

/* settings dialog */

const SET_FIELDS = {
  'set-name': 'name', 'set-greeting': 'greeting', 'set-signature': 'signature',
  'set-subject': 'subject', 'set-to': 'to', 'set-cc': 'cc',
  'set-density': 'density', 'set-labelstyle': 'labelStyle', 'set-weekdays': 'weekDays',
};
const SET_LABELS = {
  'set-l-this': 'this week', 'set-l-status': 'status', 'set-l-upcoming': 'upcoming',
};

function fillSettingsForm(s) {
  for (const [id, key] of Object.entries(SET_FIELDS)) $(id).value = s[key];
  for (const [id, role] of Object.entries(SET_LABELS)) $(id).value = s.labels[role];
  const radios = [...document.querySelectorAll('input[name="set-theme"]')];
  (radios.find(r => r.value === s.theme) || radios[0]).checked = true;
}

function openSettings() {
  const themes = $('set-themes');
  if (!themes.children.length) {
    for (const [key, t] of Object.entries(EMAIL_THEMES)) {
      const label = document.createElement('label');
      label.className = 'tswatch';
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'set-theme';
      input.value = key;
      const chip = document.createElement('span');
      chip.style.background = t.accent;
      label.append(input, chip, t.label);
      themes.appendChild(label);
    }
  }
  fillSettingsForm(settings);
  $('set-msg').textContent = '';
  $('setview').classList.add('open');
  $('set-name').focus();
}

$('settings').addEventListener('click', () => { if (state.dir) openSettings(); });
$('set-cancel').addEventListener('click', () => $('setview').classList.remove('open'));
$('set-reset').addEventListener('click', () => fillSettingsForm(DEFAULT_SETTINGS));
$('set-form').addEventListener('submit', async e => {
  e.preventDefault();
  const raw = { labels: {} };
  for (const [id, key] of Object.entries(SET_FIELDS)) raw[key] = $(id).value;
  raw.weekDays = Number(raw.weekDays);
  for (const [id, role] of Object.entries(SET_LABELS)) raw.labels[role] = $(id).value;
  raw.theme = document.querySelector('input[name="set-theme"]:checked')?.value;
  try {
    await saveSettings(raw);
    $('setview').classList.remove('open');
    renderOutline();
    if (state.current) await refresh();
    setStatus('Settings saved');
  } catch (err) {
    $('set-msg').textContent = 'Save failed: ' + err.message;
  }
});

/* app theme: auto follows the OS; the email itself always renders light */

const UI_THEMES = ['auto', 'light', 'dark'];

function isDarkUi() {
  const t = document.documentElement.dataset.theme;
  return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
}

function themeChanged() {
  if (state.current) refresh().catch(e => setStatus('Render failed: ' + e.message));
  if ($('histview').classList.contains('open') && hv.hist) renderHistory();
}

function applyUiTheme(t) {
  if (t === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  localStorage.setItem('uitheme', t);
  $('theme').title = `Theme: ${t} (click to change)`;
  themeChanged();
}

$('theme').addEventListener('click', () => {
  const cur = UI_THEMES.indexOf(localStorage.getItem('uitheme') || 'auto');
  applyUiTheme(UI_THEMES[(cur + 1) % UI_THEMES.length]);
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (!document.documentElement.dataset.theme) themeChanged();
});
applyUiTheme(localStorage.getItem('uitheme') || 'auto');

/* email export */

function emailSubject() {
  const rep = parseReport($('editor').value);
  const period = state.current ? reportWeeks(state.current) : null;
  return fillTemplate(settings.subject, {
    week: rep.meta.week || (period ? periodLabel(period) : ''),
    year: period ? period.year : new Date().getFullYear(),
    name: settings.name,
  }).replace(/[\s,:;·-]+$/, '');  /* an empty {name} leaves a dangling " -" */
}

function b64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}
const wrap76 = s => s.replace(/.{76}(?=.)/g, '$&\r\n');
const mimeWord = v =>
  (/^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${b64(new TextEncoder().encode(v))}?=`);

/* X-Unsent makes classic Outlook open the file as an editable draft;
   images become cid: parts so they arrive as real inline attachments */
function buildEml(html, subject) {
  const boundary = `=_weekly_report_${Date.now().toString(36)}`;
  const images = [];
  const body = html.replace(/^<meta charset="utf-8">/, '')
    .replace(/src="data:([\w/+.-]+);base64,([^"]+)"/g, (m, mime, data) => {
      const n = images.length + 1;
      const file = `image${n}.${mime === 'image/jpeg' ? 'jpg' : mime.split('/')[1]}`;
      images.push([`Content-Type: ${mime}; name="${file}"`,
        'Content-Transfer-Encoding: base64', `Content-ID: <img${n}@weekly-report>`,
        `Content-Disposition: inline; filename="${file}"`, '', wrap76(data)]);
      return `src="cid:img${n}@weekly-report"`;
    });
  const doc = '<!doctype html><html><head><meta charset="utf-8"></head>' +
    `<body>${body}</body></html>`;
  const lines = ['X-Unsent: 1'];
  if (settings.to.trim()) lines.push(`To: ${settings.to.trim()}`);
  if (settings.cc.trim()) lines.push(`Cc: ${settings.cc.trim()}`);
  lines.push(`Subject: ${mimeWord(subject)}`, 'MIME-Version: 1.0',
    `Content-Type: multipart/related; type="text/html"; boundary="${boundary}"`,
    '', `--${boundary}`, 'Content-Type: text/html; charset=utf-8',
    'Content-Transfer-Encoding: base64', '',
    wrap76(b64(new TextEncoder().encode(doc))));
  for (const part of images) lines.push(`--${boundary}`, ...part);
  lines.push(`--${boundary}--`, '');
  return lines.join('\r\n');
}

function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function flashButton(btn, text) {
  if (!btn.dataset.label) btn.dataset.label = btn.textContent;
  btn.classList.add('ok');
  btn.textContent = text;
  clearTimeout(btn.flashTimer);
  btn.flashTimer = setTimeout(() => {
    btn.classList.remove('ok');
    btn.textContent = btn.dataset.label;
  }, 1500);
}

function copyRich(html, plain, refocus) {
  /* copy-event path writes the payload verbatim; the async clipboard API
     sanitizes text/html and strips inline styles that Outlook needs */
  let ok = false;
  const listener = e => {
    e.clipboardData.setData('text/html', html);
    e.clipboardData.setData('text/plain', plain);
    e.preventDefault();
    ok = true;
  };
  const ta = document.createElement('textarea');
  ta.value = ' ';
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  document.addEventListener('copy', listener);
  try {
    document.execCommand('copy');
  } finally {
    document.removeEventListener('copy', listener);
    document.body.removeChild(ta);
    refocus.focus();
  }
  return ok;
}

/* the current text decides, not the last render, so an edit made just
   before export cannot slip an unreviewed figure through */
function exportRefused(verb) {
  const report = parseReport($('editor').value);
  const problem = reportProblems(state.current, state.files, report)[0];
  if (problem) {
    setStatus(`Not ${verb}: ${problem}`);
    return true;
  }
  const pending = pendingDays(report);
  if (!pending.length) return false;
  const more = pending.length > 1 ? ` (and ${pending.length - 1} more)` : '';
  setStatus(`Not ${verb}: ${pendingReason(pending[0])}${more}`);
  focusPending();
  return true;
}

async function copyEmail() {
  if (!state.current || !await diskAllowsExport('copied')) return;
  /* a Report synced in since the list was read can overlap this one */
  state.files = await listFiles();
  if (exportRefused('copied')) return;
  /* execCommand needs the click's user activation, which outlives a short
     file read but not a render, so copy the cached render (kept fresh by
     refresh()) with no other awaits before it */
  const plain = $('editor').value;
  const html = state.lastEmail;
  if (!html) {
    setStatus('Nothing rendered yet');
    return;
  }
  if (plain !== state.renderedText) {
    setStatus('Rendering…');
    clearTimeout(state.saveTimer);
    (state.dirty ? save() : refresh()).then(
      () => setStatus('Updated: click Copy email again'),
      e => setStatus('Render failed: ' + e.message));
    return;
  }
  if (copyRich(html, plain, $('editor'))) {
    setStatus('Copied: paste into your mail compose window' + evidenceWarning());
    flashButton($('copy'), 'Copied ✓');
  } else {
    navigator.clipboard.write([new ClipboardItem({
      'text/html': new Blob([html], { type: 'text/html' }),
      'text/plain': new Blob([plain], { type: 'text/plain' }),
    })]).then(() => {
      setStatus('Copied (fallback path, styling may degrade)' + evidenceWarning());
      flashButton($('copy'), 'Copied ✓');
    }, e => setStatus('Copy failed: ' + e.message));
  }
  flushSave().catch(e => setStatus('Save failed: ' + e.message));
}

$('copy').addEventListener('click', () => {
  copyEmail().catch(e => setStatus('Copy failed: ' + e.message));
});
$('subject').addEventListener('click', () => {
  if (!state.current) return;
  const subject = emailSubject();
  navigator.clipboard.writeText(subject).then(() => {
    setStatus(`Subject copied: ${subject}`);
    flashButton($('subject'), 'Copied ✓');
  }, e => setStatus('Copy failed: ' + e.message));
});
$('eml').addEventListener('click', async () => {
  if (!state.current) return;
  try {
    if (!await diskAllowsExport('downloaded')) return;
    state.files = await listFiles();
    if (exportRefused('downloaded')) return;
    await flushSave();
    if ($('editor').value !== state.renderedText) await refresh();
    /* the text can change while the save and render are awaited, so the
       render about to go out is checked again */
    if ($('editor').value !== state.renderedText) {
      setStatus('Changed while exporting: try again');
      return;
    }
    if (exportRefused('downloaded')) return;
    const eml = buildEml(state.lastEmail, emailSubject());
    download(state.current.replace(/\.md$/, '.eml'),
      new Blob([eml], { type: 'message/rfc822' }));
    setStatus('Saved .eml: open it to get a ready draft in Outlook' + evidenceWarning());
  } catch (e) {
    setStatus('Export failed: ' + e.message);
  }
});

/* event wiring */

$('editor').addEventListener('input', renderHighlight);
$('editor').addEventListener('input', scheduleSave);
$('editor').addEventListener('scroll', () => {
  $('edhl').scrollTop = $('editor').scrollTop;
});
$('editor').addEventListener('keydown', editorKeydown);
$('file').addEventListener('change', e => {
  flushSave().then(() => openFile(e.target.value)).catch(err => {
    e.target.value = state.current;
    setStatus('Open failed: ' + err.message);
  });
});
$('rename').addEventListener('click', async () => {
  if (!state.current) return;
  let name = prompt('New file name:', state.current);
  if (!name || name === state.current) return;
  if (!name.endsWith('.md')) name += '.md';
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._&-]*\.md$/.test(name)) {
    alert('Invalid file name');
    return;
  }
  try {
    /* a pending autosave would recreate the old file after removeEntry */
    await flushSave();
    if (await checkDisk() !== 'same') return;
    if (await fileExists(name)) {
      alert(`${name} already exists`);
      return;
    }
    const weeks = reportWeeks(name);
    const clash = weeks &&
      coverageClash((await listFiles()).filter(f => f !== state.current), weeks);
    if (clash) {
      alert(`Not renamed: ${clash}`);
      return;
    }
    const was = reportWeeks(state.current);
    if (was && !weeks && !confirm(`${name} is not a Report, so ` +
        `week${was.last > was.first ? 's' : ''} ${periodLabel(was)} will no longer ` +
        'be covered. Rename anyway?')) return;
    let text = $('editor').value;
    const fixWeek = weeks && weekFieldProblem(name, parseReport(text).meta.week);
    if (fixWeek) text = withWeekField(text, periodLabel(weeks));
    await writeFile(name, text);
    await state.dir.removeEntry(state.current);
    await moveSnapshot(state.current, name);
    await loadList(name);
    setStatus(fixWeek ? `Renamed; week: set to ${periodLabel(weeks)}` : 'Renamed');
  } catch (e) { setStatus('Rename failed: ' + e.message); }
});

$('toolbar').addEventListener('mousedown', e => {
  /* buttons must not take focus, or the editor loses its selection */
  if (e.target.closest('button')) e.preventDefault();
});
$('toolbar').addEventListener('click', e => {
  const b = e.target.closest('button[data-act]');
  if (b && state.current) TOOLBAR[b.dataset.act]($('editor'));
});
$('empty-new').addEventListener('click', () => $('new').click());
$('empty-settings').addEventListener('click', openSettings);

/* pane layout: drag #split to resize, double-click to hide the preview */
function applyLayout() {
  if (bd.on) {
    applySides();
    return;
  }
  $('pwrap').style.flex = '';
  const px = localStorage.getItem('splitpx');
  const hidden = localStorage.getItem('previewhidden') === '1';
  $('pwrap').style.display = hidden ? 'none' : '';
  $('ewrap').style.flex = !hidden && px ? `0 0 ${px}px` : '1 1 0';
}
$('split').addEventListener('dblclick', () => {
  if (bd.on) {
    setSide(null);
    return;
  }
  localStorage.setItem('previewhidden',
    localStorage.getItem('previewhidden') === '1' ? '' : '1');
  applyLayout();
});
$('split').addEventListener('pointerdown', e => {
  /* pointer capture: move/up/cancel reach the splitter even when the
     pointer is released over the iframe or outside the window, so the
     preview's pointer-events can never get stuck disabled */
  const split = $('split');
  const pv = $('preview');
  split.setPointerCapture(e.pointerId);
  pv.style.pointerEvents = 'none';
  const move = ev => {
    if (bd.on) {
      const box = $('split').parentElement.getBoundingClientRect();
      setSide(100 * (box.right - ev.clientX) / box.width);
      return;
    }
    const left = $('ewrap').getBoundingClientRect().left;
    localStorage.setItem('splitpx', String(Math.max(320, ev.clientX - left)));
    localStorage.setItem('previewhidden', '');
    applyLayout();
  };
  const finish = () => {
    pv.style.pointerEvents = '';
    /* resizing the iframe leaves Chrome's compositor scroll state stale
       (wheel events arrive but nothing scrolls); a hidden reflow rebuilds it */
    pv.style.display = 'none';
    void pv.offsetHeight;
    pv.style.display = '';
    applyLayout();
    split.removeEventListener('pointermove', move);
    split.removeEventListener('pointerup', finish);
    split.removeEventListener('pointercancel', finish);
  };
  split.addEventListener('pointermove', move);
  split.addEventListener('pointerup', finish);
  split.addEventListener('pointercancel', finish);
});
$('split').addEventListener('keydown', e => {
  if (!bd.on || !/^Arrow(Left|Right)$/.test(e.key)) return;
  e.preventDefault();
  setSide(sideWidth() + (e.key === 'ArrowLeft' ? 3 : -3));
});
window.addEventListener('blur', () => {
  $('preview').style.pointerEvents = '';
});
applyLayout();

$('zoomin').addEventListener('click', () => setPreviewZoom(previewZoom() + 0.1));
$('zoomout').addEventListener('click', () => setPreviewZoom(previewZoom() - 0.1));
$('zoomlvl').addEventListener('click', () => setPreviewZoom(1));
setPreviewZoom(previewZoom());

$('help').addEventListener('click', () => {
  $('helpview').classList.toggle('open');
});
$('image').addEventListener('click', () => {
  if (!state.current) return;
  openImagePanel().catch(e => setStatus('Images failed: ' + e.message));
});
$('img-close').addEventListener('click', () => {
  $('imgview').classList.remove('open');
});
$('imgupload').addEventListener('click', () => $('imgfile').click());
$('imgfile').addEventListener('change', async e => {
  try {
    for (const f of e.target.files) await upload(f);
    e.target.value = '';
  } catch (err) { setStatus('Upload failed: ' + err.message); }
});
window.addEventListener('beforeunload', e => {
  if (state.dirty || evidencePending) {
    e.preventDefault();
    e.returnValue = '';
  }
});
/* a file dropped outside the editor would otherwise open in place of the app */
function blockFileDrops(win) {
  for (const type of ['dragover', 'drop']) {
    win.addEventListener(type, e => {
      if (e.dataTransfer.types.includes('Files')) e.preventDefault();
    });
  }
}
blockFileDrops(window);

$('history').addEventListener('click', () => {
  if (!state.dir) return;
  flushSave().then(showHistory).catch(e => setStatus('History failed: ' + e.message));
});
$('hv-close').addEventListener('click', () => {
  $('histview').classList.remove('open');
});
$('hrange').addEventListener('change', e => {
  hv.range = e.target.value;
  renderHistory();
});
let searchTimer = null;
$('hsearch').addEventListener('input', e => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    hv.query = e.target.value.trim();
    renderHistory();
  }, 150);
});
$('hcopy').addEventListener('click', () => {
  if (!hv.hist) return;
  const md = summaryMarkdown(hv.hist, $('hrange').selectedOptions[0].textContent);
  if (copyRich(marked.parse(md, { gfm: true }), md, $('hcopy'))) {
    flashButton($('hcopy'), 'Copied ✓');
  }
});
$('hcsv').addEventListener('click', () => {
  if (!hv.hist) return;
  const slug = hv.range === 'all' ? 'all' : hv.range.split(':').slice(1).join('-q');
  download(`weekly-history-${slug}.csv`,
    new Blob([historyCsv(hv.hist)], { type: 'text/csv' }));
});
let resizeTimer = null;
window.addEventListener('resize', () => {
  if (!$('histview').classList.contains('open') || !hv.hist) return;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => renderChart(hv.hist), 120);
});

const OVERLAYS = ['histview', 'helpview', 'imgview', 'setview', 'storeview', 'weekview',
  'promptview'];
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    for (const id of OVERLAYS) $(id).classList.remove('open');
  }
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
  if (e.key === '?' && !typing) {
    $('helpview').classList.toggle('open');
  }
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (mod && !e.shiftKey && key === 's') {
    e.preventDefault();
    clearTimeout(state.saveTimer);
    save().catch(err => setStatus('Save failed: ' + err.message));
  }
  if (mod && e.shiftKey && key === 'c' && state.current) {
    e.preventDefault();
    copyEmail().catch(err => setStatus('Copy failed: ' + err.message));
  }
  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    const ed = $('editor');
    if (document.activeElement !== ed) return;
    const { sections } = splitSections(ed.value);
    const line = ed.value.slice(0, ed.selectionStart).split('\n').length - 1;
    const idx = sections.findIndex(s => line >= s.start && line < s.end);
    if (idx >= 0) {
      e.preventDefault();
      moveSection(idx, e.key === 'ArrowUp' ? -1 : 1);
    }
  }
});
/* new week dialog */

const DAY_MS = 86400000;

function weeksInYear(year) {
  return isoWeek(new Date(year, 11, 28)).week;
}

/* Monday of an ISO week, as a UTC date */
function isoMonday(year, week) {
  const jan4 = Date.UTC(year, 0, 4);
  return new Date(jan4 + ((week - 1) * 7 - ((new Date(jan4).getUTCDay() || 7) - 1)) * DAY_MS);
}

/* "Mon 5 Oct 2026 to Sun 18 Oct 2026": calendars find a period by date, not ISO week */
function periodDates({ year, first, last }) {
  const fmt = d => `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ` +
    `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  const sunday = new Date(isoMonday(year, last).getTime() + 6 * DAY_MS);
  return `${fmt(isoMonday(year, first))} to ${fmt(sunday)}`;
}

/* Monday to Wednesday the report is usually for the week just ended;
   from Thursday on, for the week in progress */
function suggestedWeek(today) {
  const dow = today.getDay();
  const ref = dow >= 1 && dow <= 3
    ? new Date(today.getFullYear(), today.getMonth(), today.getDate() - 7) : today;
  return isoWeek(ref);
}

const LEAVE_FILE = 'leave.txt';
const leaveKey = (year, week) => `${year}-W${String(week).padStart(2, '0')}`;

/* blank and # lines are skipped; any other line that is not a real ISO week
   is reported, never guessed at */
async function readLeave() {
  const text = await readFile(LEAVE_FILE).catch(() => '');
  const weeks = new Set();
  const bad = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^(\d{4})-W(\d{2})$/);
    const real = m && Number(m[2]) >= 1 && Number(m[2]) <= weeksInYear(Number(m[1]));
    if (real) weeks.add(line);
    else bad.push(line);
  }
  return { text, weeks, bad };
}

/* of the 8 ISO weeks before the suggested one, those neither covered nor on
   leave, oldest first; older gaps are history, not a Report still owed */
function missingWeeks(files, suggested, leave) {
  const thursday = isoMonday(suggested.year, suggested.week).getTime() + 3 * DAY_MS;
  const missing = [];
  for (let back = 8; back >= 1; back--) {
    /* read in local time, a Thursday stays in its ISO week at any UTC offset */
    const w = isoWeek(new Date(thursday - back * 7 * DAY_MS));
    if (!coveredBy(files, w.year, w.week) && !leave.has(leaveKey(w.year, w.week))) {
      missing.push(w);
    }
  }
  return missing;
}

function showMissingCount(files, leave) {
  const n = missingWeeks(files, suggestedWeek(new Date()), leave).length;
  $('new').textContent = n ? `New week · ${n} missing` : 'New week';
  $('bmissing').textContent = `${n} missing`;
  $('bmissing').hidden = !n;
}

const wk = { files: [], suggested: null, missing: [], leave: null };

function selectedPeriod() {
  const year = Number($('wk-year').value);
  const first = Number($('wk-first').value);
  return { year, first, last: first };
}

function periodProblem(p) {
  if (![p.year, p.first].every(Number.isInteger)) return 'Enter a year and a week';
  const max = weeksInYear(p.year);
  if (p.first < 1 || p.first > max) return `${p.year} has weeks 1 to ${max}`;
  return null;
}

function renderMissing() {
  const box = $('wk-missing');
  box.innerHTML = '';
  for (const line of wk.leave.bad) {
    const bad = document.createElement('p');
    bad.textContent = `${LEAVE_FILE}: "${line}" is not an ISO week like 2026-W41, ` +
      'so it is ignored';
    box.append(bad);
  }
  if (!wk.missing.length) return;
  const head = document.createElement('p');
  head.textContent = `No Report yet for ${wk.missing.length === 1 ? 'this week' : 'these weeks'}:`;
  box.append(head);
  for (const w of wk.missing) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'wkmiss';
    row.dataset.week = `${w.year}-${w.week}`;
    row.textContent = `Week ${w.week} · ${periodDates({ year: w.year, first: w.week, last: w.week })}`;
    row.onclick = () => {
      $('wk-year').value = w.year;
      $('wk-first').value = w.week;
      renderWeekDialog();
    };
    box.append(row);
  }
}

function renderWeekDialog() {
  const p = selectedPeriod();
  const problem = periodProblem(p);
  const cover = $('wk-cover');
  cover.innerHTML = '';
  $('wk-msg').textContent = problem || '';
  $('wk-dates').textContent = '';
  for (const row of $('wk-missing').querySelectorAll('button')) {
    row.classList.toggle('primary', row.dataset.week === `${p.year}-${p.first}`);
  }
  $('wk-leave').hidden = true;
  if (problem) {
    $('wk-create').disabled = true;
    return;
  }
  $('wk-dates').textContent = periodDates(p);

  const covering = coveringAll(wk.files, p.year, p.first);
  $('wk-create').disabled = covering.length > 0;
  const onLeave = wk.leave.weeks.has(leaveKey(p.year, p.first));
  $('wk-leave').hidden = covering.length > 0;
  $('wk-leave').textContent = onLeave ? 'Unmark' : 'Leave';
  if (onLeave && !covering.length) {
    const note = document.createElement('p');
    note.textContent = `Week ${p.first} is a Leave week: no Report is due`;
    cover.append(note);
  }
  for (const f of wk.files) {
    const r = reportWeeks(copiedReport(f) || '');
    if (!r || r.year !== p.year || r.last < p.first || p.last < r.first) continue;
    const line = document.createElement('p');
    line.textContent = `${f}: ${notReportReason(f)}`;
    cover.append(line);
  }
  if (!covering.length) return;

  const note = document.createElement('p');
  note.textContent = 'Already covered, so nothing will be created. Open the ' +
    'Report or choose a week that is not covered.';
  cover.append(note);
  const s = wk.suggested;
  for (const f of covering) {
    const line = document.createElement('div');
    line.className = 'wkopen';
    const code = document.createElement('code');
    code.textContent = f;
    const open = document.createElement('button');
    open.type = 'button';
    open.textContent = 'Open existing';
    const r = reportWeeks(f);
    if (r.year === s.year && r.first <= s.week && s.week <= r.last) open.className = 'primary';
    open.onclick = () => {
      $('weekview').classList.remove('open');
      openReport(f).catch(e => setStatus('Open failed: ' + e.message));
    };
    line.append(code, open);
    cover.append(line);
  }
  if (covering.length > 1) {
    const overlap = document.createElement('p');
    overlap.textContent = `Week ${p.first} is covered by ${covering.join(' and ')}: ` +
      'remove or rename one';
    cover.append(overlap);
  }
}

async function openWeekDialog() {
  await flushSave();
  wk.files = await listFiles();
  wk.suggested = suggestedWeek(new Date());
  wk.leave = await readLeave();
  wk.missing = missingWeeks(wk.files, wk.suggested, wk.leave.weeks);
  showMissingCount(wk.files, wk.leave.weeks);
  const start = wk.missing[0] || wk.suggested;
  $('wk-year').value = start.year;
  $('wk-first').value = start.week;
  renderMissing();
  renderWeekDialog();
  $('weekview').classList.add('open');
  $('wk-first').focus();
}

$('new').addEventListener('click', () => {
  if (!state.dir) return;
  openWeekDialog().catch(e => setStatus('New week failed: ' + e.message));
});
for (const id of ['wk-year', 'wk-first']) {
  $(id).addEventListener('input', renderWeekDialog);
}
$('wk-cancel').addEventListener('click', () => $('weekview').classList.remove('open'));
/* marks a week as a Leave week, or takes the mark back */
async function toggleLeave(key) {
  const { text, weeks } = await readLeave();
  await writeFile(LEAVE_FILE, weeks.has(key)
    ? text.split('\n').filter(line => line.trim() !== key).join('\n')
    : `${text}${text && !text.endsWith('\n') ? '\n' : ''}${key}\n`);
  return readLeave();
}

$('wk-leave').addEventListener('click', async () => {
  const p = selectedPeriod();
  const key = leaveKey(p.year, p.first);
  try {
    wk.leave = await toggleLeave(key);
  } catch (e) {
    $('wk-msg').textContent = `Leave failed: ${e.message}`;
    return;
  }
  wk.missing = missingWeeks(wk.files, wk.suggested, wk.leave.weeks);
  showMissingCount(wk.files, wk.leave.weeks);
  renderMissing();
  renderWeekDialog();
});
$('wk-form').addEventListener('submit', async e => {
  e.preventDefault();
  renderWeekDialog();
  if ($('wk-create').disabled) return;
  const { year, first, last } = selectedPeriod();
  $('weekview').classList.remove('open');
  try {
    await createReport({ year, first, last });
  } catch (err) {
    setStatus('New week failed: ' + err.message);
  }
});
/* where typed text and images go: the Markdown editor, or on the board the
   field the author last wrote in */
const textTarget = () => (bd.on ? boardField() : null) ?? $('editor');

function pasteImage(e) {
  for (const item of e.clipboardData.items) {
    if (item.type.startsWith('image/')) {
      e.preventDefault();
      upload(item.getAsFile()).catch(err => setStatus('Upload failed: ' + err.message));
      return;
    }
  }
}
function dropImage(e) {
  const f = [...e.dataTransfer.files].find(f => f.type.startsWith('image/'));
  if (f) {
    e.preventDefault();
    upload(f).catch(err => setStatus('Upload failed: ' + err.message));
  }
}
$('editor').addEventListener('paste', pasteImage);
$('editor').addEventListener('drop', dropImage);

function applySpell(on) {
  $('editor').spellcheck = $('bfields').spellcheck = on;
  $('spell').textContent = on ? 'Spell ✓' : 'Spell ✗';
  localStorage.setItem('spellcheck', on ? 'on' : 'off');
}
$('spell').addEventListener('click', () => {
  applySpell(!$('editor').spellcheck);
  /* blur/focus makes the browser re-scan existing text immediately */
  $('editor').blur();
  $('editor').focus();
});
applySpell(localStorage.getItem('spellcheck') !== 'off');

function applyEditorFont(sans) {
  $('edwrap').classList.toggle('sans', sans);
  $('edfont').textContent = sans ? 'Sans' : 'Mono';
  localStorage.setItem('edfont', sans ? 'sans' : 'mono');
}
$('edfont').addEventListener('click', () => {
  applyEditorFont(!$('edwrap').classList.contains('sans'));
});
applyEditorFont(localStorage.getItem('edfont') === 'sans');

/* ----------------------------------------------------------------- evidence */

const CAPTURE_FILE = 'capture.txt';
const ASSOCIATIONS_FILE = `${HIDDEN_DIR}/associations.json`;
const snapshotPath = name => `${HIDDEN_DIR}/snapshots/${name.replace(/\.md$/, '')}.json`;
const KIND_ORDER = { capture: 0, commit: 1, session: 2 };

/* snapshot: the open Report's Evidence snapshot, or null before its first
   Refresh; associations: the repo and hint associations the author asked
   to remember, for every Report; view: what the pane shows: {project,
   item} for one Project and the item at the caret, {report: true} for the
   whole Report by date, or null for every Project; saved: the snapshot's
   text on disk as last read or written here; undo: the decisions
   before each decision taken since the Report opened; changed: the
   headings the last estimate rewrote, as they were; ready: all of this
   was read for the open Report */
const ev = {
  snapshot: null, associations: { repos: {}, hints: {} }, aliases: {}, view: null,
  saved: null, undo: [], changed: new Map(), ready: false,
};

/* a Report whose Evidence was never read */
const NO_SNAPSHOT = () => ({
  format: EVIDENCE_FORMAT, refreshed: null, records: [], origins: {}, machines: {}, bad: [],
  added: [], decisions: NO_DECISIONS(), proposals: {},
});

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function timeLabel(iso) {
  const d = new Date(iso);
  const pad = n => String(n).padStart(2, '0');
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function periodDays(file) {
  const r = reportWeeks(file);
  if (!r) return [];
  const monday = isoMonday(r.year, r.first).getTime();
  return Array.from({ length: (r.last - r.first + 1) * 7 },
    (_, i) => new Date(monday + i * DAY_MS).toISOString().slice(0, 10));
}

const ITEM_RE = /^(?:[-*+]|\d+\.)\s+(.*\S)/;

/* the list items a record can support: a Project's This week items, or all
   of its items when it has no section labels */
function projectItems(project) {
  const segments = splitBody(project.bodyMd);
  const work = segments.some(([label]) => label === 'this week')
    ? segments.filter(([label]) => label === 'this week')
    : segments.filter(([label]) => label === null);
  return work.flatMap(([, md]) => md.split('\n'))
    .map(line => line.match(ITEM_RE)?.[1])
    .filter(Boolean);
}

async function readJsonAt(path, fallback) {
  try {
    return JSON.parse(await (await fileAt(path)).text());
  } catch {
    return fallback;
  }
}

async function readEvidenceSources() {
  let capture = null;
  try {
    const f = await fileAt(CAPTURE_FILE);
    capture = { text: await f.text(), modified: new Date(f.lastModified).toISOString() };
  } catch { /* no Capture entries yet */ }
  const summaries = [];
  let dir = null;
  try {
    dir = await (await state.dir.getDirectoryHandle(HIDDEN_DIR)).getDirectoryHandle('evidence');
  } catch { /* no helper has run */ }
  for await (const entry of dir ? dir.values() : []) {
    /* the helper writes through a temporary file whose name starts with a dot */
    if (entry.kind !== 'file' || entry.name.startsWith('.') || !entry.name.endsWith('.json')) {
      continue;
    }
    try {
      const summary = JSON.parse(await (await entry.getFile()).text());
      if (summary.format === EVIDENCE_FORMAT) {
        summaries.push({ machine: entry.name.slice(0, -5), summary });
      }
    } catch { /* half synced: the machine's earlier records are kept */ }
  }
  return { capture, summaries };
}

const readSnapshot = name => fileAt(snapshotPath(name)).then(f => f.text(), () => null);

function parseSnapshot(text) {
  try {
    const snap = JSON.parse(text);
    if (snap?.format !== EVIDENCE_FORMAT) return null;
    /* an earlier release knew fewer decisions */
    return { ...snap, decisions: { ...NO_DECISIONS(), ...snap.decisions } };
  } catch {
    return null; /* half synced: the next look at the folder reads it again */
  }
}

/* adds lines to the Capture file and returns the entries they are; the
   capture command may be adding its own, so only the end is written */
const appendCapture = lines => inTurn(async () => {
  const handle = await state.dir.getFileHandle(CAPTURE_FILE, { create: true });
  const file = await handle.getFile();
  const last = file.size ? await file.slice(-1).text() : '\n';
  const w = await handle.createWritable({ keepExistingData: true });
  await w.write({ type: 'write', position: file.size, data: `${last === '\n' ? '' : '\n'}${lines.join('\n')}\n` });
  await w.close();
  return parseCapture(await (await handle.getFile()).text()).entries.slice(-lines.length);
});

/* takes lines out again; if one is gone, the file stays as it is */
const removeCapture = lines => inTurn(async () => {
  const kept = (await (await fileAt(CAPTURE_FILE)).text()).split('\n');
  for (const line of lines) {
    const at = kept.findLastIndex(l => l.trim().split(/\s+/).join(' ') === line);
    if (at < 0) throw new Error(`"${line}" is no longer in ${CAPTURE_FILE}`);
    kept.splice(at, 1);
  }
  await writePath(CAPTURE_FILE, kept.join('\n'));
});

async function loadEvidence(name) {
  const saved = reportWeeks(name) ? await readSnapshot(name) : null;
  const associations = { repos: {}, hints: {}, ...await readJsonAt(ASSOCIATIONS_FILE, {}) };
  const aliases = await readAliases();
  /* a slow read must not put one Report's snapshot under the next */
  if (state.current !== name) return;
  clearSteps();
  Object.assign(ev, {
    snapshot: parseSnapshot(saved), saved, associations, aliases, undo: [], changed: new Map(),
    ready: true,
  });
  renderOutline();
  renderEvidence();
}

const showNewEvidence = on => { $('evnew').hidden = !on; };

/* takes over decisions another machine synced, and says when a Refresh
   would add records; the helper rewrites its summary every hour, so a newer
   file alone says nothing. Reads nothing in: only Refresh does. */
async function checkNewEvidence() {
  const name = state.current;
  if (!name || !reportWeeks(name)) return;
  await evidenceWrites;
  const { saved } = ev;
  const onDisk = await readSnapshot(name);
  if (state.current !== name || ev.saved !== saved) return;
  if (onDisk !== null && onDisk !== saved) await loadEvidence(name);
  const snap = ev.snapshot;
  if (!snap) return;
  const sources = await readEvidenceSources();
  if (ev.snapshot !== snap) return;
  const next = readEvidence({ ...sources, dates: periodDays(name), previous: snap });
  showNewEvidence(next.added.length > 0);
}

/* a Report's decisions follow it; an orphan snapshot left at the new name
   by a deleted Report must not */
async function moveSnapshot(from, to) {
  await evidenceWrites;
  const text = await readSnapshot(from);
  if (text === null) {
    await removePath(snapshotPath(to)).catch(() => {});
    return;
  }
  await writePath(snapshotPath(to), text);
  await removePath(snapshotPath(from));
}

/* decisions come faster than writes finish; two writes of one file in
   flight could land oldest last, so they run one at a time in call order */
let evidenceWrites = Promise.resolve();
let evidencePending = 0;
function inTurn(task) {
  evidencePending++;
  const run = evidenceWrites.then(task).finally(() => { evidencePending--; });
  evidenceWrites = run.catch(() => {});
  return run;
}
const queueWrite = (path, text) => inTurn(() => writePath(path, text));

/* the Report first, so its headings on disk show the snapshot's proposals
   and reopening knows which figures are still untouched; a Report that
   cannot be saved never costs the author's decisions */
async function saveEvidence(name, snap) {
  try {
    await flushSave();
  } finally {
    const text = JSON.stringify(snap, null, 1) + '\n';
    if (ev.snapshot === snap) ev.saved = text;
    await queueWrite(snapshotPath(name), text);
  }
}

/* decisions about records and dates that are gone would only collect */
function prunedDecisions(decisions, records, dates) {
  const ids = new Set(records.map(r => r.id));
  const keep = (obj, wanted) => Object.fromEntries(Object.entries(obj)
    .filter(([key]) => wanted.has(key)));
  return {
    assign: keep(decisions.assign, ids),
    ignore: decisions.ignore.filter(id => ids.has(id)),
    same: decisions.same.filter(pair => pair.every(id => ids.has(id))),
    links: keep(decisions.links, ids),
    hours: keep(decisions.hours, new Set(dates)),
    time: keep(decisions.time, new Set(dates)),
    leave: keep(decisions.leave, new Set(dates)),
    settled: decisions.settled,
  };
}

async function refreshEvidence({ quiet = false } = {}) {
  const name = state.current;
  if (!name || !reportWeeks(name)) return;
  const sources = await readEvidenceSources();
  const dates = periodDays(name);
  const read = readEvidence({ ...sources, dates, previous: ev.snapshot });
  if (state.current !== name) return;
  clearSteps();
  ev.snapshot = {
    format: EVIDENCE_FORMAT, refreshed: new Date().toISOString(), ...read,
    decisions: prunedDecisions(ev.snapshot?.decisions ?? NO_DECISIONS(), read.records, dates),
    proposals: ev.snapshot?.proposals ?? {},
  };
  proposeDays();
  showNewEvidence(false);
  renderEvidence();
  await saveEvidence(name, ev.snapshot);
  if (!quiet) setStatus(`Evidence refreshed: ${plural(read.records.length, 'record')}`);
}

const sameDays = (a, b) => a !== null && b !== null && Math.abs(a - b) < 1e-9;

/* the snapshot's proposal while the heading still shows it; otherwise the
   heading was edited, or nothing proposed it, and its warning status is
   unknown */
function shownProposal(h) {
  const p = ev.snapshot?.proposals?.[h.name];
  if (!p || p.state !== h.state) return null;
  return h.state === 'unknown' || sameDays(h.days, p.days) ? p : null;
}

const knownClear = h => h.state === 'proposed' && shownProposal(h)?.flags.length === 0;

function proposalReason(h) {
  if (h.state !== 'proposed') return DAYS_NEED[h.state];
  const p = shownProposal(h);
  if (p) return `${DAYS_NEED.proposed}: ${p.flags.length ? p.flags.join('; ') : 'no warnings'}`;
  const estimate = ev.snapshot?.proposals?.[h.name];
  return estimate?.state === 'proposed'
    ? `${DAYS_NEED.proposed}: your proposal differs: ~${fmtNum(h.days)} → ~${fmtNum(estimate.days)}`
    : DAYS_NEED.proposed;
}

/* why a source's records are kept, for the proposals they feed */
function staleOrigins(snap) {
  const stale = new Map();
  for (const [origin, info] of Object.entries(snap.origins)) {
    if (!info.missing && !info.unreadable) continue;
    const when = info.available ? `so this is as of ${timeLabel(info.available)}` : 'so it gave nothing';
    const [machine, , source] = origin.split(':');
    stale.set(origin, origin === 'capture' ? `capture.txt is missing, ${when}`
      : info.unreadable && info.records ? `${machine} could not read all of ${source}`
        : info.unreadable ? `${machine} could not read ${source}, ${when}`
          : `${machine} has no summary, ${when}`);
  }
  return stale;
}

/* the estimate from the snapshot's records and decisions and the
   headings as they stand: {heads, per (dailyShares), proposals} */
function currentEstimate() {
  const snap = ev.snapshot ?? NO_SNAPSHOT();
  const heads = splitSections($('editor').value).sections.map(s => parseHeading(s.name));
  const projects = heads.filter(h => h.state !== 'malformed').map(h => h.name);
  const placed = placedEvidence();
  const { same: sameWork, hours, time, leave } = snap.decisions;
  return {
    heads,
    per: dailyShares({ placed, projects, sameWork, hours, time, leave, leaveTo: catchAll() }),
    proposals: estimateOf({
      heads, placed, confirmed: new Set(heads.filter(h => h.state === 'confirmed').map(h => h.name)),
    }),
  };
}

function estimateOf({ heads, placed, confirmed }) {
  const snap = ev.snapshot ?? NO_SNAPSHOT();
  const { same: sameWork, hours, time, leave } = snap.decisions;
  return estimateDays({
    placed, confirmed, sameWork, hours, time, leave, leaveTo: catchAll(),
    projects: heads.filter(h => h.state !== 'malformed').map(h => h.name),
    stale: staleOrigins(snap), helper: Object.keys(snap.machines || {}).length > 0,
  });
}

/* rewrites only untouched figures: unfilled ones and those still showing
   the snapshot's proposal; Confirmed Days and the author's edits stay */
function proposeDays() {
  const snap = ev.snapshot;
  const { heads, proposals } = currentEstimate();
  const untouched = heads.map(h => h.state === 'unfilled' || Boolean(shownProposal(h)));
  snap.proposals = proposals;
  const changes = [];
  ev.changed = new Map();
  heads.forEach((h, i) => {
    const next = snap.proposals[h.name];
    if (!next || !untouched[i] || shownProposal(h)) return;
    changes.push([i, next.state, next.days]);
    if (h.state !== 'unfilled') ev.changed.set(h.name, h);
  });
  if (changes.length) keepingCaret(() => writeDays(changes));
  renderOutline();
}

/* proposals only rewrite headings, so the caret keeps its line and column
   instead of following the edit while the author types */
function keepingCaret(edit) {
  const ed = $('editor');
  const at = pos => {
    const before = ed.value.slice(0, pos).split('\n');
    return [before.length - 1, before.at(-1).length];
  };
  const marks = [at(ed.selectionStart), at(ed.selectionEnd)];
  edit();
  const lines = ed.value.split('\n');
  const [start, end] = marks.map(([line, col]) =>
    lineToChar(lines, line) + Math.min(col, lines[line]?.length ?? 0));
  ed.setSelectionRange(start, end);
}

function decide(change) {
  ev.undo.push(structuredClone(ev.snapshot.decisions));
  change(ev.snapshot.decisions);
  reestimate();
}

/* a decision moves only untouched proposals */
async function reestimate() {
  proposeDays();
  renderEvidence();
  try {
    await saveEvidence(state.current, ev.snapshot);
  } catch (e) {
    setStatus('Save failed: ' + e.message);
  }
}

/* an undefined value forgets its key */
function mergeAssociations(base, change) {
  const next = { repos: {}, hints: {}, ...base };
  for (const [field, value] of Object.entries(change)) {
    next[field] = Object.fromEntries(Object.entries({ ...next[field], ...value })
      .filter(([, v]) => v !== undefined));
  }
  return next;
}

/* each field merges into what is on disk: another Report or machine may have
   remembered something since this one opened */
const saveAssociations = change => inTurn(async () => {
  const next = mergeAssociations(await readJsonAt(ASSOCIATIONS_FILE, {}), change);
  await writePath(ASSOCIATIONS_FILE, JSON.stringify(next, null, 2) + '\n');
  return next;
});

async function rememberAssociation(kind, key, project) {
  const name = state.current;
  ev.associations = await saveAssociations({ [kind]: { [key]: project } });
  if (state.current === name) await reestimate();
}

function placedEvidence() {
  const snap = ev.snapshot;
  if (!snap || !state.current) return [];
  const projects = parseReport($('editor').value).projects.map(p => p.name);
  return placeRecords(snap.records, projects, snap.decisions, ev.associations,
    n => resolveAlias(n, ev.aliases))
    .sort((a, b) => a.record.date.localeCompare(b.record.date) ||
      KIND_ORDER[a.record.kind] - KIND_ORDER[b.record.kind]);
}

const unassignedRecords = () => placedEvidence().filter(p => !p.project && !p.ignored);

/* the export status's tail: unassigned records warn, never block */
function evidenceWarning() {
  const n = unassignedRecords().length;
  return n ? ` · ${plural(n, 'Evidence record')} unassigned` : '';
}

/* the records a missing or unreadable source gave before, and when */
function staleNotes(origins) {
  const notes = [];
  const machines = new Map();
  for (const [origin, info] of Object.entries(origins)) {
    if (!info.available) continue;
    const when = `as of ${timeLabel(info.available)}`;
    if (origin === 'capture') {
      if (info.missing) notes.push(`capture.txt is missing: its entries are ${when}`);
      continue;
    }
    const [machine, , source] = origin.split(':');
    if (info.unreadable) {
      notes.push(info.records
        ? `${machine} could not read all of ${source}: some of its records may be ${when}`
        : `${machine} could not read ${source}: its records are ${when}`);
    } else if (info.missing && !machines.has(machine)) {
      machines.set(machine, when);
    }
  }
  for (const [machine, when] of machines) {
    notes.push(`${machine} has no summary: its records are ${when}`);
  }
  return notes;
}

/* two hourly runs missed: the helper is apparently not running */
const STALLED_MS = 2 * 3600000;

/* what each source gave at the last Refresh, told apart: a source that
   could not be read is never shown as one without records */
function freshnessLines(snap, dates) {
  const lines = [];
  const add = (text, cls) => lines.push({ text, cls });
  const count = (n, what) => (n ? plural(n, what) : `no ${what}s in this period`);
  const capture = snap.origins.capture;
  if (!capture) add('capture.txt · not found');
  else if (!capture.missing) {
    add(`capture.txt · changed ${timeLabel(capture.available)} · ` +
      (capture.records ? `${plural(capture.records, 'entry')} in this period`
        .replace('entrys', 'entries') : 'no entries in this period'));
  }
  const machines = Object.entries(snap.machines || {}).sort(([a], [b]) => a.localeCompare(b));
  if (!machines.length) {
    add('No helper evidence: no machine has written a summary into this folder, ' +
      'so commits and sessions are completed by hand', 'warn');
  }
  for (const [machine, info] of machines) {
    const age = Date.parse(snap.refreshed) - Date.parse(info.written);
    const stalled = age > STALLED_MS
      ? ` · apparently not running: its summary is ${plural(Math.floor(age / 3600000), 'hour')} old`
      : '';
    add(`${machine} · written ${timeLabel(info.written)}${stalled}`, stalled ? 'warn' : '');
    const sources = Object.entries(snap.origins)
      .filter(([origin]) => originMachine(origin) === machine)
      .map(([origin, o]) => {
        const name = origin.split(':')[2];
        if (!o.unreadable) return `${name}: ${count(o.records, 'record')}`;
        return `${name}: ${o.records ? `${plural(o.records, 'record')}, but part ` : ''}` +
          `could not be read (${o.unreadable})`;
      });
    if (sources.length) add(sources.join(' · '), 'evsources');
    if (info.window?.first > dates[0]) {
      add(`${machine} covers only from ${workDay(info.window.first).label}: the dates before ` +
        'have no helper evidence, so complete them by hand', 'warn');
    }
  }
  return lines;
}

/* the record the author marked as the same work, if any */
function sameWorkAs(r) {
  const pair = ev.snapshot.decisions.same.find(ids => ids.includes(r.id));
  return pair && ev.snapshot.records.find(o => o.id !== r.id && pair.includes(o.id));
}

function recordLabel(r) {
  if (r.kind === 'commit') return `commit ${r.hash} in ${r.repo}: ${r.text}`;
  if (r.kind === 'session') return `${r.tool} session in ${r.repo}: ${r.text}`;
  return r.minutes === null ? r.text : `${r.text} · ${durationText(r.minutes)}`;
}

/* items: the Project's items a record of it can support; targets: [Project,
   item] for every item, which an unassigned record can support; item: the
   item at the caret, whose records are highlighted */
function evidenceRow(p, { projects, items, targets, partners, dated, item }) {
  const { record: r } = p;
  const snap = ev.snapshot;
  const row = document.createElement('div');
  row.className = 'evrec';
  const origin = snap.origins[r.origin] || {};
  row.classList.toggle('new', snap.added.includes(r.id));
  row.classList.toggle('stale', Boolean(origin.missing || (origin.unreadable && !origin.records)));

  const parts = [recordLabel(r)];
  if (dated) parts.unshift(workDay(r.date).label);
  if (p.reason) parts.push(p.reason);
  else if (r.kind === 'capture' && r.hint && !p.ignored) parts.push(`hint @${r.hint}`);
  if (p.candidates?.length) parts.push(`candidates: ${p.candidates.join(', ')}`);
  if (p.note) parts.push(p.note);
  const partner = sameWorkAs(r);
  if (partner) parts.push(`same work as "${partner.text}": counted once`);
  const link = snap.decisions.links[r.id];
  if (link) {
    parts.push(items.includes(link) ? `supports "${link}"`
      : `supports "${link}", which is no longer an item: review the link`);
  } else if (r.kind === 'capture' && !p.ignored) {
    /* an outcome the author noted that no item reports; commits and
       sessions are only ever the means */
    parts.push('not in Report');
  }
  row.classList.toggle('linked', Boolean(item) && link === item);
  const text = document.createElement('span');
  text.className = 'evtext';
  text.textContent = parts.join(' · ');

  const acts = document.createElement('span');
  acts.className = 'evacts';
  const select = (cls, title, options, value, onchange) => {
    const s = document.createElement('select');
    s.className = cls;
    s.title = title;
    for (const [v, label] of options) s.add(new Option(label, v));
    s.value = value;
    s.onchange = () => onchange(s.value);
    acts.append(s);
  };
  const button = (cls, label, title, onclick) => {
    const b = document.createElement('button');
    b.className = cls;
    b.textContent = label;
    b.title = title;
    b.onclick = onclick;
    acts.append(b);
  };
  if (p.ignored) {
    button('ev-restore', 'Restore', 'Count this record again',
      () => decide(d => { d.ignore = d.ignore.filter(id => id !== r.id); }));
  } else {
    select('ev-assign', 'The Project this record belongs to',
      [['', p.project ? 'Not assigned' : 'Assign to…'], ...projects.map(n => [n, n])],
      p.project || '', v => decide(d => {
        if (v) d.assign[r.id] = v;
        else delete d.assign[r.id];
      }));
    if (partners.length) {
      select('ev-same', 'A record of the same date that describes the same work',
        [['', 'Is the same as…'], ...partners.map(o => [o.id, o.text])],
        partner?.id ?? '', v => decide(d => {
          d.same = d.same.filter(ids => !ids.includes(r.id));
          if (v) d.same.push([r.id, v]);
        }));
    }
    if (p.project && items.length) {
      select('ev-link', 'The This week item this record supports',
        [['', 'Supports…'], ...items.map(t => [t, t])], link ?? '', v => decide(d => {
          if (v) d.links[r.id] = v;
          else delete d.links[r.id];
        }));
    } else if (!p.project && targets.length) {
      select('ev-link', 'The This week item this record supports, which also assigns it',
        [['', 'Supports…'], ...targets.map(([n, t]) => [JSON.stringify([n, t]), `${n}: ${t}`])],
        '', v => v && decide(d => {
          [d.assign[r.id], d.links[r.id]] = JSON.parse(v);
        }));
    }
    const key = r.kind === 'capture' ? r.hint && hintKey(r.hint) : r.repo;
    const kind = r.kind === 'capture' ? 'hints' : 'repos';
    if (p.reason === 'your assignment' && key && ev.associations[kind][key] !== p.project) {
      const what = r.kind === 'capture' ? `@${r.hint}` : r.repo;
      button('ev-remember', `Remember ${what} → ${p.project}`,
        `Put ${what} under ${p.project} in every Report from now on`,
        () => rememberAssociation(kind, key, p.project)
          .catch(e => setStatus('Not remembered: ' + e.message)));
    }
    button('ev-ignore', 'Ignore', 'Leave this record out of this Report',
      () => decide(d => {
        delete d.assign[r.id];
        delete d.links[r.id];
        d.same = d.same.filter(ids => !ids.includes(r.id));
        d.ignore.push(r.id);
      }));
  }
  row.append(text, acts);
  return row;
}

function unassignedSummary() {
  if (!ev.snapshot || !reportWeeks(state.current ?? '')) return '';
  const loose = unassignedRecords().length;
  if (!loose) return '';
  const { per } = currentEstimate();
  return `Unassigned: ${plural(loose, 'record')}, ${durationText(per.get(null).minutes)}`;
}

const nameList = names => {
  const words = names.map(n => n ?? 'unassigned work');
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0];
};

/* "Beta · Tue · 3h · remaining 6h split between Beta and Gamma" */
function basisLine(name, d, multiWeek) {
  const parts = [];
  if (d.timed) parts.push(d.share ? `${durationText(d.timed)} recorded` : 'recorded');
  if (d.share) {
    parts.push(d.among.length > 1
      ? `remaining ${durationText(d.remaining)} split between ${nameList(d.among)}`
      : d.reserved ? `remaining ${durationText(d.remaining)} to ${name} alone`
        : 'the whole day, the only work that day');
    if (d.lone) parts.push('thin evidence: a lone commit');
  } else if (d.weekend) {
    parts.push('weekend work without a duration, not counted');
  } else if (d.among.includes(name)) {
    parts.push('no time left for work without a duration');
  }
  const limit = d.available ?? DAY_MINUTES;
  if (d.timed && d.reserved > limit) {
    parts.push(`${durationText(d.reserved)} recorded that day, more than ` +
      (limit === DAY_MINUTES ? 'a working day' : `its ${durationText(limit)}`));
  }
  const day = multiWeek ? d.label : d.label.slice(0, 3);
  return `${name} · ${day} · ${durationText(d.timed + d.share)} · ${parts.join(', ')}`;
}

/* "9h = 1.13 days → ~1.25: Report-wide rounding gave this Project the last quarter" */
function totalLine(h, minutes, proposal) {
  const amount = `${durationText(minutes)} = ${(minutes / DAY_MINUTES).toFixed(2)} days`;
  if (h.state === 'confirmed') {
    const contradicted = h.days === 0 && minutes > 0;
    return {
      text: `Evidence: ${amount} · confirmed: ${formatDays(h.days)}` +
        (contradicted ? ', but the Evidence shows work' : ''),
      warn: contradicted,
    };
  }
  if (!proposal) return { text: 'No Evidence in this period', warn: false };
  if (proposal.state === 'unknown') {
    return { text: 'Work without a duration only, so no amount: ? days', warn: false };
  }
  const quarters = proposal.unrounded * 4;
  const whole = Math.floor(quarters + 1e-9);
  const given = proposal.days * 4;
  let why = '';
  if (!proposal.days && minutes) why = 'real work rounded to zero';
  else if (given > whole + 1e-9) why = 'Report-wide rounding gave this Project the last quarter';
  else if (quarters - whole > 1e-9) {
    why = Math.floor(quarters + 0.5 + 1e-9) > whole
      ? 'Report-wide rounding gave the last quarter to another Project'
      : 'rounded down to a whole quarter';
  }
  return { text: `${amount} → ~${fmtNum(proposal.days)}${why ? `: ${why}` : ''}`, warn: false };
}

/* a single view's heading, with the way back to every Project */
function viewTitle(text) {
  const title = document.createElement('h4');
  title.textContent = text;
  const all = document.createElement('button');
  all.id = 'ev-all';
  all.textContent = 'All Projects';
  all.title = 'Show the Evidence of every Project';
  all.onclick = () => {
    ev.view = null;
    renderEvidence();
  };
  title.append(all);
  return title;
}

function projectView(project, placed, ctx) {
  const h = parseHeading(project.head);
  const box = document.createElement('div');
  box.className = 'evproj evone';
  box.dataset.project = project.name;
  box.append(viewTitle(
    `${project.name} · ${h.state === 'malformed' ? 'no Days' : daysSuffix(h.state, h.days)}`));
  const { per, proposals } = currentEstimate();
  const days = per.get(project.name);
  const mine = placed.filter(p => p.project === project.name);
  const items = projectItems(project);
  const multiWeek = periodDays(state.current).length > 7;
  for (const d of days.dates) {
    const block = document.createElement('div');
    block.className = 'evdate';
    const line = document.createElement('div');
    line.className = 'evline';
    line.textContent = basisLine(project.name, d, multiWeek);
    block.append(line);
    const same = mine.filter(p => p.record.date === d.date);
    for (const p of same) {
      const partners = same.map(o => o.record).filter(o => o.id !== p.record.id);
      block.append(evidenceRow(p, { ...ctx, items, partners }));
    }
    box.append(block);
  }
  const total = totalLine(h, days.minutes, proposals[project.name]);
  const line = document.createElement('div');
  line.className = total.warn ? 'evtotal warn' : 'evtotal';
  line.textContent = total.text;
  box.append(line);
  return box;
}

/* the working time a date was given, against its default: eight hours on
   a weekday, none on a weekend */
const HOURS_CHOICES = [[480, '8h'], [360, '6h'], [240, '4h'], [120, '2h']];

/* "Fri 18 Dec · short day: 4h · Beta 3h, unassigned 1h" */
function periodLine(date, given, per, names) {
  const parts = [workDay(date).label];
  if (given === 0) parts.push('time off');
  else if (given !== undefined) {
    parts.push(`${workDay(date).weekday ? 'short day' : 'worked'}: ${durationText(given)}`);
  }
  const work = names.flatMap(name => {
    const d = per.get(name).dates.find(x => x.date === date);
    if (!d) return [];
    const minutes = d.timed + d.share;
    return [`${name ?? 'unassigned'} ${minutes ? durationText(minutes) : 'without a duration'}`];
  });
  parts.push(work.length ? work.join(', ') : 'empty');
  return parts.join(' · ');
}

function reportView() {
  const box = document.createElement('div');
  box.className = 'evone evperiod';
  box.append(viewTitle(`${state.current.replace(/\.md$/, '')} by date`));
  const { heads, per } = currentEstimate();
  const names = [...heads.filter(h => h.state !== 'malformed').map(h => h.name), null];
  const { hours } = ev.snapshot.decisions;
  for (const date of periodDays(state.current)) {
    const row = document.createElement('div');
    row.className = 'evdate';
    const line = document.createElement('div');
    line.className = 'evline';
    line.textContent = periodLine(date, hours[date], per, names);
    const weekday = workDay(date).weekday;
    const fallback = weekday ? '480' : '';
    const choice = document.createElement('select');
    choice.className = 'ev-hours';
    choice.title = 'The working time of this date, which the estimate shares out';
    const options = weekday ? [...HOURS_CHOICES, [0, 'time off']] : [['', 'weekend'], ...HOURS_CHOICES];
    for (const [v, label] of options) choice.add(new Option(label, String(v)));
    choice.value = String(hours[date] ?? fallback);
    choice.onchange = () => decide(d => {
      if (choice.value === fallback) delete d.hours[date];
      else d.hours[date] = Number(choice.value);
    });
    row.append(line, choice);
    box.append(row);
  }
  return box;
}

function showProjectEvidence(name) {
  ev.view = { project: name, item: null };
  renderEvidence();
}

/* the Project and item at the caret, as the author moves it; edits the
   editor makes itself, such as writing proposals, do not move the pane */
function viewAtCaret() {
  const ed = $('editor');
  const { sections } = splitSections(ed.value);
  const line = ed.value.slice(0, ed.selectionStart).split('\n').length - 1;
  const s = sections.find(x => line >= x.start && line < x.end);
  const name = s ? parseHeading(s.name).name : null;
  const project = name && parseReport(ed.value).projects.find(p => p.name === name);
  const text = ed.value.split('\n')[line].match(ITEM_RE)?.[1];
  const item = project && projectItems(project).includes(text) ? text : null;
  if (name === (ev.view?.project ?? null) && item === (ev.view?.item ?? null)) return;
  ev.view = name ? { project: name, item } : null;
  renderEvidence();
}

const looseRow = (p, ctx) => evidenceRow(p, { ...ctx, items: [], partners: [], dated: true });

function unassignedBox(placed, ctx) {
  const open = placed.filter(p => !p.project && !p.ignored);
  const box = document.createElement('div');
  box.id = 'ev-unassigned';
  const title = document.createElement('h4');
  title.textContent = `Unassigned (${open.length})`;
  box.append(title, ...open.map(p => looseRow(p, ctx)));
  return box;
}

/* folded away behind their count, in every view; no box without any */
function ignoredRecords(placed, ctx) {
  const ignored = placed.filter(p => p.ignored);
  if (!ignored.length) return [];
  const box = document.createElement('details');
  box.id = 'ev-ignored';
  const summary = document.createElement('summary');
  summary.textContent = `Ignored (${ignored.length})`;
  box.append(summary, ...ignored.map(p => looseRow(p, ctx)));
  return [box];
}

function renderEvidence() {
  if ($('evpane').hidden) return;
  const body = $('ev-body');
  body.innerHTML = '';
  $('ev-fresh').innerHTML = '';
  $('ev-stale').innerHTML = '';
  $('ev-bad').innerHTML = '';
  $('ev-count').textContent = '';
  const name = state.current;
  const snap = ev.snapshot;
  $('ev-refresh').disabled = $('ev-prompt').disabled = !name || !reportWeeks(name);
  $('ev-undo').disabled = !ev.undo.length;
  if (!name) {
    $('ev-when').textContent = '';
    return;
  }
  if (!reportWeeks(name)) {
    $('ev-when').textContent = `${name} is not a Report, so it has no Evidence`;
    return;
  }
  if (!snap) {
    $('ev-when').textContent = 'No Evidence read for this Report yet: Refresh reads it';
    return;
  }
  $('ev-when').textContent = `Evidence as of ${timeLabel(snap.refreshed)}`;
  const note = (box, text, cls = '') => {
    const d = document.createElement('div');
    d.textContent = text;
    d.className = cls;
    $(box).append(d);
  };
  for (const { text, cls } of freshnessLines(snap, periodDays(name))) note('ev-fresh', text, cls);
  for (const text of staleNotes(snap.origins)) note('ev-stale', text);
  for (const { line, text } of snap.bad || []) {
    note('ev-bad', `capture.txt line ${line} has no readable date: "${text}"; fix it in the file`);
  }

  const report = parseReport($('editor').value);
  const projects = report.projects.map(p => p.name);
  const placed = placedEvidence();
  const targets = report.projects.flatMap(p => projectItems(p).map(t => [p.name, t]));
  const ctx = { projects, targets };
  const open = placed.filter(p => !p.project && !p.ignored).length;
  $('ev-count').textContent = open ? `${plural(open, 'record')} unassigned` : '';
  if (ev.view?.report) {
    body.append(reportView(), unassignedBox(placed, ctx), ...ignoredRecords(placed, ctx));
    return;
  }
  const viewed = ev.view && report.projects.find(p => p.name === ev.view.project);
  if (viewed) {
    body.append(projectView(viewed, placed, { ...ctx, item: ev.view.item }),
      ...ignoredRecords(placed, ctx));
    return;
  }
  for (const project of report.projects) {
    const box = document.createElement('div');
    box.className = 'evproj';
    box.dataset.project = project.name;
    const title = document.createElement('h4');
    title.textContent = project.name;
    box.append(title);
    const mine = placed.filter(p => p.project === project.name);
    if (!mine.length) {
      const none = document.createElement('div');
      none.className = 'evnone';
      none.textContent = 'No Evidence';
      box.append(none);
    }
    const items = projectItems(project);
    for (const date of [...new Set(mine.map(p => p.record.date))]) {
      const day = document.createElement('div');
      day.className = 'evdate';
      const label = document.createElement('div');
      label.className = 'evday';
      label.textContent = workDay(date).label;
      day.append(label);
      const same = mine.filter(p => p.record.date === date);
      for (const p of same) {
        const partners = same.map(o => o.record).filter(o => o.id !== p.record.id);
        day.append(evidenceRow(p, { ...ctx, items, partners }));
      }
      box.append(day);
    }
    body.append(box);
  }
  body.append(unassignedBox(placed, ctx), ...ignoredRecords(placed, ctx));
}

async function openPrompt() {
  if (!PACKAGED.format) throw new Error('this copy of the editor is not a published release');
  /* the agent works on the file, so it must hold the Projects named here */
  await flushSave();
  const name = state.current;
  const period = reportWeeks(name);
  const weeks = period.last > period.first ? 'weeks' : 'week';
  const snap = ev.snapshot;
  $('prompt-text').value = agentPrompt({
    file: name,
    period: `${periodDates(period)}, ISO ${weeks} ${periodLabel(period)} of ${period.year}`,
    projects: parseReport($('editor').value).projects.map(p => p.name),
    labels: ROLES.map(role => settings.labels[role]),
    evidence: snap && {
      asOf: timeLabel(snap.refreshed), placed: placedEvidence(),
      links: snap.decisions.links, sameAs: sameWorkAs,
    },
  });
  $('promptview').classList.add('open');
  $('prompt-copy').focus();
}

function showEvidence(on) {
  $('pwrap').classList.toggle('evidence', on);
  $('evpane').hidden = !on;
  $('evidence').classList.toggle('on', on);
  try {
    localStorage.setItem('evidencepane', on ? '1' : '');
  } catch { /* storage blocked: the pane just does not stay open */ }
  if (on && localStorage.getItem('previewhidden') === '1') {
    localStorage.setItem('previewhidden', '');
    applyLayout();
  }
  renderEvidence();
}

$('evidence').addEventListener('click', () => showEvidence($('evpane').hidden));
$('editor').addEventListener('click', viewAtCaret);
$('editor').addEventListener('keyup', viewAtCaret);
$('ototal').addEventListener('click', () => {
  ev.view = { report: true };
  renderEvidence();
});
$('ev-prompt').addEventListener('click', () => {
  openPrompt().catch(e => setStatus('No Agent prompt: ' + e.message));
});
$('prompt-close').addEventListener('click', () => $('promptview').classList.remove('open'));
$('prompt-copy').addEventListener('click', () => {
  navigator.clipboard.writeText($('prompt-text').value).then(() => {
    setStatus('Agent prompt copied: paste it into your agent');
    flashButton($('prompt-copy'), 'Copied ✓');
  }, e => setStatus('Copy failed: ' + e.message));
});
$('ev-undo').addEventListener('click', () => {
  ev.snapshot.decisions = ev.undo.pop();
  reestimate();
});
for (const id of ['ev-refresh', 'evnew-refresh']) {
  $(id).addEventListener('click', () => {
    setStatus('Reading Evidence…');
    refreshEvidence().catch(e => setStatus('Refresh failed: ' + e.message));
  });
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') checkNewEvidence().catch(() => {});
});
window.addEventListener('focus', () => checkNewEvidence().catch(() => {}));
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'e') {
    e.preventDefault();
    showEvidence($('evpane').hidden);
  }
});
showEvidence(localStorage.getItem('evidencepane') === '1');
initBoard();

/* offline + installable; service workers need https or localhost */
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

$('appver').textContent = RELEASE.slice(0, 7);
console.log('weekly-report ' + RELEASE);
init().catch(e => { $('gate-err').textContent = e.message; });
