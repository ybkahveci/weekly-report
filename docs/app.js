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

const EMAIL_WIDTH = 640;
const MAX_IMG_WIDTH = 600;
/* Images are embedded at twice the width they are displayed at, so they stay
   sharp on high-DPI screens instead of being upscaled from 600 real pixels. */
const EMBED_SCALE = 2;

const FONT = 'Calibri,Arial,Helvetica,sans-serif';
const MONO = "Consolas,'Courier New',monospace";
const BORDER = '#d9d9d9';
const RULE = '#e3e6ea';
const MUTED = '#566275';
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

/* Outlook on the web can drop text colors and sizes on paste but keeps cell
   fills and borders, so every fill is light enough for black text */
const EMAIL_THEMES = {
  navy: { label: 'Navy', accent: '#1f3864', soft: '#f2f4f8', link: '#1f6fb2', fill: '#dbe4f2' },
  teal: { label: 'Teal', accent: '#0b5563', soft: '#edf5f6', link: '#0b7285', fill: '#d3e8eb' },
  graphite: { label: 'Graphite', accent: '#2f3a48', soft: '#f3f4f6', link: '#2d6cdf', fill: '#dfe3e8' },
};
/* a Project without work, whatever the theme */
const QUIET = { accent: MUTED, fill: '#e4e8ec', rule: '#b8c1cb' };
/* width: side by side, where planned work is the longer text by far */
const PANELS = {
  status: { ink: '#1b4f86', fill: '#e8f1f8', width: 236 },
  upcoming: { ink: '#7a4700', fill: '#fbf1de', width: 392 },
};
const PANEL_GAP = EMAIL_WIDTH - PANELS.status.width - PANELS.upcoming.width;
const PANEL_PAD = 14;

/* rebuilt whenever settings change: Outlook needs every style inline, so
   theme and density cannot live in a stylesheet */
let ES = null;

function buildEmailStyle() {
  const compact = settings.density === 'compact';
  const t = EMAIL_THEMES[settings.theme] || EMAIL_THEMES.teal;
  ES = {
    ...t,
    td: `font-family:${FONT};font-size:${compact ? 14 : 15}px;` +
        `line-height:${compact ? 1.35 : 1.45};color:#1a1a1a;`,
    projectGap: compact ? 18 : 26,
    panelPad: `${compact ? 7 : 10}px ${PANEL_PAD}px ${compact ? 3 : 6}px ${PANEL_PAD}px`,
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
const FENCE_RE = /^\s*(`{3,}(?=[^`]*$)|~{3,})/;

/* tells of each line of a text in turn whether it is code, fences included;
   its open is the fence that is still to be closed. Only one of the same kind
   and at least as long closes it: a shorter one is part of the code */
function codeScan() {
  const isCode = line => {
    const { open } = isCode;
    const mark = line.trim();
    if (!open) isCode.open = line.match(FENCE_RE)?.[1] ?? null;
    else if (mark.startsWith(open) && new Set(mark).size === 1) isCode.open = null;
    return Boolean(open || isCode.open);
  };
  isCode.open = null;
  return isCode;
}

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
/* section roles: "this week" leads each Project and fills the history timeline,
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
  theme: 'teal',
  density: 'comfortable',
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

/* where the line that closes the frontmatter starts, or -1 without one. With
   a heading above it, it is a rule in some Project's text: taken for the end,
   it would hide that Project */
function frontmatterEnd(text) {
  const end = text.startsWith('---') ? text.indexOf('\n---', 3) : -1;
  return text.slice(0, Math.max(0, end)).includes('\n## ') ? -1 : end;
}

function parseReport(text) {
  const meta = {};
  let body = text;
  const end = frontmatterEnd(text);
  if (end !== -1) {
    for (const line of text.slice(3, end).trim().split('\n')) {
      const i = line.indexOf(':');
      if (i > 0) meta[line.slice(0, i).trim().toLowerCase()] =
        line.slice(i + 1).trim();
    }
    body = text.slice(end + 4);
  }

  const raw = [];
  let current = null;
  const isCode = codeScan();
  for (const line of body.split('\n')) {
    if (!isCode(line) && line.startsWith('## ')) {
      current = { head: line.slice(3).trim(), lines: [] };
      raw.push(current);
    } else if (current) {
      current.lines.push(line);
    }
  }

  const report = { meta, open: end === -1 && text.startsWith('---'), projects: [], warnings: [] };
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
  const isCode = codeScan();

  const flush = () => {
    const content = current.join('\n').replace(/^\n+|\n+$/g, '');
    if (content || label !== null) segments.push([label, content]);
  };

  for (const line of text.split('\n')) {
    const stripped = line.trim();
    const m = (isCode(line) || LIST_RE.test(line)) ? null : stripped.match(LABEL_RE);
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

async function processImages(container, warnings, maxWidth) {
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
      if (width) img.setAttribute('width', Math.min(width, maxWidth));
    }
    img.setAttribute('alt', alt);
    img.setAttribute('style',
      'display:block;max-width:100%;height:auto;border:0;margin:6px 0;');
  }
}

async function mdFragment(text, warnings, maxWidth) {
  /* template content is inert: images are not fetched from the web server
     before processImages swaps in data URIs */
  const tpl = document.createElement('template');
  tpl.innerHTML = marked.parse(text, { breaks: true, gfm: true });
  injectStyles(tpl.content);
  highlightAndHarden(tpl.content);
  await processImages(tpl.content, warnings, maxWidth);
  return tpl.innerHTML;
}

/* a spacer row: the Word engine does not honor margins on tables */
function spacer(px) {
  return '<table cellpadding="0" cellspacing="0" border="0" width="100%"><tr>' +
    `<td height="${px}" style="font-size:1px;line-height:${px}px;">&nbsp;</td></tr></table>`;
}

/* <font> and <b> beside the CSS: Word drops CSS colors on paste */
function ink(html, color, bold = false) {
  const colored = `<font color="${color}">${html}</font>`;
  return bold ? `<b>${colored}</b>` : colored;
}

const sized = (px, html) => `<span style="font-size:${px}px;">${html}</span>`;

function cell(html, { fill = '', css = '', attrs = '' } = {}) {
  const [bg, bgCss] = fill ? [` bgcolor="${fill}"`, `background-color:${fill};`] : ['', ''];
  return `<td${bg} ${attrs} style="${ES.td}${bgCss}${css}">${html}</td>`;
}

function table(rows, width = EMAIL_WIDTH) {
  return `<table width="${width}" cellpadding="0" cellspacing="0" border="0"` +
    ` style="border-collapse:collapse;">${rows}</table>`;
}

/* planned work can all wait in the Backlog, so an Upcoming with only empty
   bullets is no slip and nothing to send */
const nothingPlanned = (role, md) => role === 'upcoming' && md.split('\n').every(isEmptyItem);

/* [role, HTML] per section that has text; a repeated label joins its first */
async function renderSections(bodyMd, warnings) {
  const texts = new Map();
  for (const [role, md] of splitBody(bodyMd)) {
    if (md.trim() && !nothingPlanned(role, md)) {
      texts.set(role, texts.has(role) ? `${texts.get(role)}\n\n${md}` : md);
    }
  }
  const roles = [...texts.keys()];
  const sections = [];
  for (const [role, md] of texts) {
    sections.push([role,
      await mdFragment(md, warnings, PANELS[role] ? panelWidth(role, roles) - 2 * PANEL_PAD : MAX_IMG_WIDTH)]);
  }
  return sections;
}

/* roles: of all sections of the Project */
const panelWidth = (role, roles) => roles.filter(r => PANELS[r]).length > 1 ? PANELS[role].width : EMAIL_WIDTH;

const NO_WORK_RE = /^no activit(?:y|ies)(?: this week)?$/i;

/* a Project without work as one paragraph, or null when it has work or when
   one paragraph would lose an image or a sub-list */
function quietText(project, sections) {
  if (project.state !== 'confirmed' || project.days !== 0) return null;
  const parts = [];
  for (const [role, frag] of sections) {
    const tpl = document.createElement('template');
    tpl.innerHTML = frag;
    if (role === null ||
        tpl.content.querySelector('img,table,blockquote,h1,h2,h3,h4,li li,li p')) return null;
    const items = [...tpl.content.querySelectorAll('li,p')]
      .map(el => el.innerHTML.trim().replace(/\.$/, '')).filter(Boolean);
    if (role === 'this week') {
      if (items.length !== 1 || !NO_WORK_RE.test(items[0])) return null;
      parts.push(`${items[0]}.`);
    } else if (items.length) {
      parts.push(`<b>${esc(settings.labels[role])}:</b> ${items.join('; ')}.`);
    }
  }
  return parts.join(' ');
}

function projectHead(project, quiet) {
  const { accent, fill, rule = accent } = quiet ? QUIET : ES;
  const top = `border-top:3px solid ${rule};`;
  /* export refuses anything but Confirmed Days, so only the preview ever
     shows the marked states */
  const confirmed = project.state === 'confirmed';
  const days = confirmed ? formatDays(project.days)
    : project.state === 'malformed' ? 'days missing'
      : `${daysSuffix(project.state, project.days)}: review`;
  const subtitle = project.subtitle
    ? `<br>${sized(13, ink(esc(project.subtitle), MUTED))}` : '';
  return table('<tr>' +
    cell(sized(20, ink(esc(project.name), quiet ? MUTED : '#1a1a1a', true)) + subtitle,
      { css: `${top}padding:6px 0 4px 0;`, attrs: 'valign="middle"' }) +
    cell(sized(16, ink(days, accent, true)), {
      fill, attrs: 'width="90" align="center" valign="middle"',
      css: `${confirmed ? top : 'border:2px dashed #c98500;'}padding:5px 8px;white-space:nowrap;`,
    }) + '</tr>');
}

/* the words of a list item that does nothing but head the lists under it, or
   null: an image, or text after those lists, has its place in the item */
function headWords(li) {
  const isList = el => el.matches('ul,ol');
  const own = li.cloneNode(true);
  const lists = [...own.children].filter(isList);
  if (!lists.length) return null;
  for (let n = lists[0].nextSibling; n; n = n.nextSibling) {
    if (n.nodeType === Node.ELEMENT_NODE ? !isList(n) : n.textContent.trim()) return null;
  }
  lists.forEach(list => list.remove());
  /* blank lines between the items make a paragraph of each */
  const words = own.children.length === 1 && own.firstElementChild.matches('p') ? own.firstElementChild : own;
  if (words.querySelector('p,img,table,blockquote,h1,h2,h3,h4') || !words.textContent.trim()) return null;
  return words.innerHTML.trim();
}

/* Planned work is long and grouped, and two levels of bullets crowd it. An
   item with others under it becomes a heading, and those a list of their own.
   Numbered items keep their list, which has the numbers */
function openLists(frag) {
  const tpl = document.createElement('template');
  tpl.innerHTML = frag;
  for (const list of [...tpl.content.children].filter(el => el.matches('ul'))) {
    let plain = null;
    for (const li of [...list.children]) {
      const words = headWords(li);
      if (words === null) {
        if (!plain) list.before(plain = list.cloneNode(false));
        plain.append(li);
        continue;
      }
      plain = null;
      const head = document.createElement('p');
      head.setAttribute('style', 'margin:0 0 2px 0;');
      head.innerHTML = `<b>${words}</b>`;
      list.before(head, ...li.querySelectorAll(':scope > ul, :scope > ol'));
    }
    list.remove();
  }
  styleLists(tpl.content);
  return tpl.innerHTML;
}

/* the work first and unlabeled, then Status and Upcoming side by side */
function projectBody(sections) {
  const work = sections.filter(([role]) => !PANELS[role]).map(([, frag]) => frag).join('');
  const panels = sections.filter(([role]) => PANELS[role]);
  const roles = panels.map(([role]) => role);
  const cells = panels.map(([role, frag]) => cell(
    `<p style="margin:0 0 6px 0;">${ink(esc(settings.labels[role]), PANELS[role].ink, true)}</p>${openLists(frag)}`,
    { fill: PANELS[role].fill, css: `padding:${ES.panelPad};`, attrs: `width="${panelWidth(role, roles)}" valign="top"` }));
  return (work ? table(`<tr>${cell(work)}</tr>`) : '') +
    (cells.length ? table(`<tr>${cells.join(`<td width="${PANEL_GAP}">&nbsp;</td>`)}</tr>`) : '');
}

const BANNER_COLUMNS = 5;

/* the week at a glance: its dates, the total and each Project's Days */
function emailBanner(report, total, pending) {
  const { fill, accent } = ES;
  const width = EMAIL_WIDTH - 16;
  const period = state.current && reportWeeks(state.current);
  const dates = period ? `<br>${sized(14, ink(emailDates(period), MUTED))}` : '';
  const head = table('<tr>' +
    cell(sized(26, ink(esc(`Week ${report.meta.week || ''}`), accent, true)) + dates,
      { css: 'padding:4px 12px;' }) +
    cell(sized(26, ink(formatDays(total) + (pending.length ? ' so far' : ''), accent, true)),
      { css: 'padding:4px 12px;white-space:nowrap;', attrs: 'align="right" valign="top"' }) +
    '</tr>', width);

  const count = report.projects.length;
  const columns = Math.ceil(count / Math.max(1, Math.ceil(count / BANNER_COLUMNS)));
  const rows = [];
  for (let i = 0; i < count; i += columns) {
    const tiles = Array.from({ length: columns }, (_, k) => report.projects[i + k]);
    rows.push('<tr>' + tiles.map(p => cell(p
      ? `${sized(24, ink(bannerDays(p), accent, true))}<br>${sized(13, ink(esc(p.name), MUTED))}`
      : '&nbsp;', {
      css: 'line-height:1.25;padding:4px 8px 12px 12px;',
      attrs: `width="${Math.floor(width / columns)}" valign="top"`,
    })).join('') + '</tr>');
  }

  const productivity = report.meta.productivity
    ? `<tr>${cell(`<b>Productivity:</b> ${esc(report.meta.productivity)}`,
      { fill: ES.soft, css: 'padding:9px 20px;' })}</tr>` : '';
  return table(`<tr>${cell(head + spacer(12) + table(rows.join(''), width),
    { fill, css: 'padding:12px 8px 6px 8px;' })}</tr>${productivity}`);
}

const bannerDays = p => p.state === 'malformed' ? '?'
  : daysSuffix(p.state, p.days).replace(/ days?$/, '');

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
  const expected = dueDays(report)?.days;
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

  const parts = [];
  for (const p of report.projects) {
    const sections = await renderSections(p.bodyMd, warnings);
    const quiet = quietText(p, sections);
    parts.push(spacer(ES.projectGap), projectHead(p, quiet !== null), spacer(8),
      quiet === null ? projectBody(sections)
        : quiet && table(`<tr>${cell(ink(quiet, MUTED))}</tr>`));
  }

  const html =
    '<meta charset="utf-8">' +
    `<div style="${ES.td}">` +
    textParagraphs(settings.greeting, 0, 14) +
    emailBanner(report, total, pending) + parts.join('') +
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

/* "backlog (1).md", "backlog-pc-conflict.md" */
const BACKLOG_COPY_RE = /^backlog(?![a-z0-9]).*\.md$/i;

function notReportReason(file) {
  if (reportWeeks(file)) return null;
  const copy = copiedReport(file) ?? (BACKLOG_COPY_RE.test(file) ? BACKLOG_FILE : null);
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
  const end = frontmatterEnd(text);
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
  const week = report.open ? 'the frontmatter is not closed: put --- in a line of its own after it'
    : weekFieldProblem(file, report.meta.week);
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
  await flushAll();
  const previous = nearestEarlier(await listFiles(), period);
  const name = periodFile(period);
  const draft = scaffold(previous ? await readFile(previous) : null, periodLabel(period));
  /* a sync may have added a covering Report since the dialog looked */
  const clash = coverageClash(await listFiles(), period);
  if (clash) throw new Error(clash);
  await createFile(name, draft);
  await loadList(name);
  /* the first Project's work section, so typing starts there */
  const at = $('editor').value.indexOf('\n- \n');
  if (at >= 0) $('editor').setSelectionRange(at + 3, at + 3);
  writeText();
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
  let front = frontmatterEnd(text) !== -1;
  const isCode = codeScan();
  return lines.map((ln, i) => {
    if (front) {
      if (i > 0 && ln.startsWith('---')) front = false;
      return hl('hl-front', esc(ln));
    }
    if (isCode(ln)) return hl('hl-code', esc(ln));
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
  text = toLf(text);
  const src = text.split('\n');
  const front = [];
  let start = 0;
  const end = frontmatterEnd(text);
  if (end !== -1) {
    start = text.slice(0, end).split('\n').length + 1;
    front.push(...src.slice(0, start).map(l => l.trimEnd()), '');
  }
  const lines = src.slice(start);

  const items = [];
  /* indents of the open list levels: nesting is relative to the parent item,
     since a top-level bullet may itself be indented up to three spaces */
  let open = [];
  const isCode = codeScan();
  for (const raw of lines) {
    if (isCode(raw)) {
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
    const isCode = codeScan();
    return md.split('\n').filter(ln => !isCode(ln)).join('\n').replace(/`[^`]*`/g, '');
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
    if (segs.some(([role, md]) => !nothingPlanned(role, md) &&
        md.split('\n').some(ln => ln.trim() && isEmptyItem(ln)))) {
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

/* sets which Project earlier names stand for, {earlier name: name, or
   undefined for none}, and returns the same for what they stood for */
const changeAliases = change => inTurn(async () => {
  const raw = await readJsonToChange(ALIAS_FILE, {});
  const before = {};
  for (const [from, to] of Object.entries(change)) {
    const same = Object.keys(raw).filter(k => normKey(k) === normKey(from));
    if (!same.length) before[from] = undefined;
    for (const k of same) {
      before[k] = raw[k];
      delete raw[k];
    }
    if (to !== undefined) raw[from] = to;
  }
  await writeFile(ALIAS_FILE, JSON.stringify(raw, null, 2) + '\n');
  return before;
});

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
  $('merge-msg').textContent = '';
  $('mergebtn').onclick = async () => {
    try {
      await changeAliases({ [project.name]: sel.value });
      await showHistory();
    } catch (e) {
      $('merge-msg').textContent = `Merge failed: ${e.message}`;
    }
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
  base: null, disk: null, diskText: null, own: [],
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

/* the Reports and what else could be meant as one */
async function listFiles() {
  const names = [];
  for await (const entry of state.dir.values()) {
    if (entry.kind === 'file' && entry.name.endsWith('.md') && entry.name !== BACKLOG_FILE) names.push(entry.name);
  }
  return names.sort().reverse();
}
async function readFile(name) {
  return (await (await state.dir.getFileHandle(name)).getFile()).text();
}
const toLf = text => text.replace(/\r\n?/g, '\n');
/* the editor holds LF only, so the open Report is compared in LF too */
async function readReport(name) {
  return toLf(await readFile(name));
}
async function writeFile(name, content) {
  const fh = await state.dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(content);
  await w.close();
}
async function fileAt(path) {
  const parts = path.split('/').filter(Boolean);
  let dir = state.dir;
  for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
  return (await dir.getFileHandle(parts[parts.length - 1])).getFile();
}
/* A file that cannot be read is not one that is missing: sync can still bring
   it, and what takes the one for the other writes over it. */
const fileExists = path => fileAt(path).then(() => true, e => e.name !== 'NotFoundError');
/* null for a missing file */
async function readIfThere(path) {
  try {
    return await (await fileAt(path)).text();
  } catch (e) {
    if (e.name === 'NotFoundError') return null;
    throw new Error(`${path} cannot be read: try again once it is synced`, { cause: e });
  }
}
const REWRITE_TRIES = 5;
/* Writes what change makes of a file, and starts over when someone else wrote
   to it meanwhile, so that nothing of theirs is lost. change: from the file's
   text to {text}, both null for no file, with whatever else it tells; what it
   made of the text that was replaced is returned */
async function rewriteFile(name, change) {
  for (let left = REWRITE_TRIES; left; left--) {
    const was = await readIfThere(name);
    const made = change(was);
    if (made.text === was) return made;
    if (made.text === null) {
      await state.dir.removeEntry(name);
      return made;
    }
    let w;
    try {
      w = await (await state.dir.getFileHandle(name, { create: true })).createWritable();
      await w.write(made.text);
      if ((await readIfThere(name) ?? '') === (was ?? '')) {
        await w.close();
        return made;
      }
      await w.abort();
    } catch (e) {
      await w?.abort().catch(() => {});
      /* the empty one made to write into */
      if (was === null && await readIfThere(name).catch(() => null) === '') await state.dir.removeEntry(name).catch(() => {});
      throw e;
    }
  }
  throw new Error(`${name} keeps changing`);
}
/* never in place of a file that a sync brings meanwhile */
const createFile = (name, text) => rewriteFile(name, was => {
  if (was !== null) throw new Error(`${name} has just appeared in the folder`);
  return { text };
});
/* the open Report, over the text it is known to have; false when it has
   another by now, which stays */
async function writeReport(text, over) {
  const { mine } = await rewriteFile(state.current, was => {
    const mine = was !== null && [over, text].includes(toLf(was));
    return { text: mine ? text : was, mine };
  });
  return mine;
}
/* for a file that is written again with what was read */
async function readJsonToChange(path, fallback) {
  const text = await readIfThere(path);
  if (text === null) return fallback;
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`${path} is not complete: wait for the sync, or correct it`, { cause: e });
  }
}
const readJson = (path, fallback) => readJsonToChange(path, fallback).catch(() => fallback);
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
  await readJsonToChange(SETTINGS_FILE, {});
  applySettings(raw);
  await writeFile(SETTINGS_FILE, JSON.stringify(changedSettings(), null, 2) + '\n');
}


/* .git and other dot entries stay out of exports */
const KEEP_DOTFILES = new Set([ALIAS_FILE, SETTINGS_FILE, HIDDEN_DIR]);
const IMPORTABLE =
  /^(?:[^/]+\.md|leave\.txt|capture\.txt|\.project-aliases\.json|\.weekly-report\.json|images\/[^/]+\.(?:png|jpe?g|gif)|\.weekly-report\/(?:associations\.json|timer\.json|(?:snapshots|evidence)\/[^/.][^/]*\.json))$/i;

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
  const ok = [];
  for (const e of entries.filter(e => IMPORTABLE.test(e.path))) {
    if (e.path !== timerPath() || await bringsTimer(e.data)) ok.push(e);
  }
  if (!ok.length) throw new Error('nothing to import: expected .md reports and images/');
  let clashes = 0;
  for (const e of ok) {
    if (await fileExists(e.path)) clashes++;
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

/* what the page shows depends on which Report is the newest */
async function readList() {
  state.files = await listFiles();
  renderBoard();
}

async function loadList(preferred) {
  const files = await listFiles();
  state.files = files;
  showMissingCount(files, (await readLeave()).weeks);
  $('empty').hidden = files.length > 0;
  const due = suggestedWeek(new Date());
  $('empty-new').textContent = `Start week ${due.week}: ${
    shortDates({ year: due.year, first: due.week, last: due.week })}`;
  if (files.length) {
    await openReport(preferred && files.includes(preferred) ? preferred : files.find(reportWeeks) ?? files[0]);
  } else {
    closeReport();
    $('empty-new').focus();
    setStatus('');
  }
}

function closeReport() {
  clearTimeout(state.saveTimer);
  /* one that is still being rendered must not come back */
  state.renderGen++;
  Object.assign(state, { current: null, base: null, own: [], dirty: false, lastEmail: null, renderedText: null });
  Object.assign(ev, { snapshot: null, unsaved: null, ready: false });
  clearDisk();
  /* typing with no file open would be silently lost */
  $('editor').readOnly = true;
  $('editor').value = '';
  renderHighlight();
  $('preview').srcdoc = '';
  renderBoard();
}

async function openReport(name) {
  let text;
  /* the author can write on while the next one is read */
  do {
    await flushAll();
    text = await readReport(name);
  } while (unkept());
  $('histview').classList.remove('open');
  await openFile(name, text);
}

async function openFile(name, text) {
  $('editor').readOnly = false;
  state.current = name;
  state.base = text;
  state.own = [];
  clearDisk();
  $('editor').value = text;
  renderHighlight();
  state.dirty = false;
  showDirty();
  setStatus('');
  /* until its own snapshot is read, the last Report's must not answer */
  Object.assign(ev, { snapshot: null, unsaved: null, ready: false });
  clearSteps();
  showNewEvidence(false);
  bl.text = undefined;
  renderBoard();
  if (isNewest()) {
    await syncBacklog().catch(e => setStatus(e.message));
  }
  /* a Refresh can have read it already */
  if (!ev.ready) await loadEvidence(name);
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
  const note = 'background:#fff8e1;border:1px solid #f0dc9a;color:#6b5d1f;padding:7px 12px;' +
    'margin:0 0 8px 0;font:12.5px system-ui;';
  /* a new Draft has many; folded they do not push the Email away */
  const banner = warnings.length > 2
    ? `<details style="${note}"><summary>${warnings.length} things to check before you send</summary>` +
      `${warnings.map(w => `<div style="padding:3px 0 0 14px">${esc(w)}</div>`).join('')}</details>`
    : warnings.map(w => `<div style="${note}">${esc(w)}</div>`).join('');
  const bg = getComputedStyle(document.documentElement)
    .getPropertyValue('--preview-bg').trim();
  /* a link followed in place would take the preview away from the next edit */
  const doc =
    '<!doctype html><html><head><meta charset="utf-8"><base target="_blank"></head>' +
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
    while (await compareWithDisk() === 'same') {
      const text = $('editor').value;
      if (!await writeReport(text, state.base)) continue;
      wroteReport(text);
      markSaved(text, 'Saved');
      return true;
    }
    return false;
  });
  if (saved) await refresh().catch(e => setStatus('Saved, but the Email cannot be shown: ' + e.message));
  return saved;
}

function markSaved(text, message) {
  /* typing during the write leaves a newer autosave pending */
  if ($('editor').value !== text) return;
  state.dirty = false;
  showDirty();
  setStatus(message);
}

const showDirty = () => { $('dirty').hidden = !state.dirty && !bl.edits.size; };

/* before anything that changes state.current or state.dir; refuses while
   unsaved text cannot be written, so switching away never discards it */
async function flushSave() {
  clearTimeout(state.saveTimer);
  if (state.dirty && !await save()) throw new Error('resolve the change on disk first');
}

/* a step that changes the Backlog as well starts from a Report the author
   keeps: one given up for the version on disk would leave the Backlog behind */
async function settleReport() {
  await flushSave();
  await diskTurn(sameOnDisk);
}
async function sameOnDisk() {
  const disk = await compareWithDisk();
  if (disk === 'reloaded') throw new Error('the Report was updated from disk, look at it first');
  if (disk !== 'same') throw new Error('resolve the change on disk first');
}

/* what the author wrote that is in no file yet */
const unkept = () => state.dirty || bl.edits.size > 0 || !!ev.unsaved || bd.holding;

/* the same for all the author wrote, before another Report or folder and
   before anyone else reads the files */
async function flushAll() {
  if (!$('note').hidden && !await keepNote()) throw new Error('the entry in the form is not written');
  if (timerUnkept()) await keepTimer();
  if (timerUnkept()) throw new Error('the timer is not kept');
  /* one can be written in while the other is saved */
  do {
    await moving;
    await flushSave();
    await flushBacklog();
    await flushEvidence();
  } while (unkept());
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

/* replaces the editor text without writing; not an evidence refresh. Undo
   ends here: going further back would take out what the disk version added */
function loadText(text, message) {
  clearTimeout(state.saveTimer);
  clearSteps();
  state.base = text;
  $('editor').value = text;
  renderHighlight();
  state.dirty = false;
  showDirty();
  setStatus(message);
  renderBoard();
  checkNewEvidence().catch(() => {});
  return refresh();
}

/* Text, not timestamps: 'same' lets the caller go on; 'reloaded',
   'conflict' and 'missing' stop it. The editor is read after the file, so
   typing during the read counts. */
async function compareWithDisk() {
  let name, text;
  /* another Report can open while this one is read */
  do {
    name = state.current;
    if (!name) return 'same';
    text = await readReport(name).catch(() => null);
  } while (name !== state.current);
  if (text === null) {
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
  /* an older save of this editor holds nothing of anyone else's */
  if (text !== state.base && state.own.includes(text)) {
    if (!await writeReport(state.base, text)) return compareWithDisk();
    text = state.base;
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

/* OneDrive downloads what it uploaded over a save made during the upload, so
   the last few saves stay known as the editor's own */
const OWN_SAVES = 20;
function wroteReport(text) {
  state.base = text;
  state.own = [text, ...state.own.filter(t => t !== text)].slice(0, OWN_SAVES);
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
  if (!await writeReport(mine, text)) return resolveConflict(useDisk);
  wroteReport(mine);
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

const SAVE_MS = 600;

function scheduleSave() {
  state.dirty = true;
  showDirty();
  setStatus('…');
  renderBoard();
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(
    () => save().catch(e => setStatus('Save failed: ' + e.message)), SAVE_MS);
}

/* ------------------------------------------------------- the Backlog's file */

/* text: the file as last read or written, null without one, undefined while
   it is not read: for an older Report, or when that failed; edits: normKey of
   a Project -> what was typed and is not in the file yet, {who, base: the text it was
   typed over, mine, theirs: the text on disk while the author has to choose,
   or null} */
const bl = { text: undefined, edits: new Map(), timer: null };

const readBacklog = () => readIfThere(BACKLOG_FILE);

/* reads the file again and writes what was typed into it, except where the
   same Project's text changed there as well */
const syncBacklog = () => inTurn(async () => {
  clearTimeout(bl.timer);
  const { text, written } = await rewriteFile(BACKLOG_FILE, was => {
    bl.text = was;
    let next = was ?? '';
    const written = [];
    for (const [key, edit] of bl.edits) {
      const theirs = backlogText(next, edit.who);
      edit.theirs = null;
      if (theirs === edit.mine) bl.edits.delete(key);
      else if (theirs === edit.base) {
        next = withBacklogText(next, edit.who, edit.mine);
        written.push([key, edit, edit.mine]);
      } else edit.theirs = theirs;
    }
    return { text: written.length ? next : was, written };
  });
  bl.text = text;
  for (const [key, edit, mine] of written) {
    if (edit.mine === mine) bl.edits.delete(key);
    else edit.base = mine;
  }
});

async function saveBacklog() {
  const typed = bl.edits.size;
  try {
    await syncBacklog();
  } finally {
    showDirty();
    renderBoard();
  }
  const paused = pausedBacklog()?.who.project;
  if (paused) setStatus(`The Backlog of ${paused} changed on disk too: choose which text stays`);
  else if (typed && !state.dirty) setStatus('Saved');
}

const pausedBacklog = () => [...bl.edits.values()].find(edit => edit.theirs !== null);

function scheduleBacklog() {
  showDirty();
  setStatus('…');
  clearTimeout(bl.timer);
  bl.timer = setTimeout(() => saveBacklog().catch(e => setStatus('Save failed: ' + e.message)), SAVE_MS);
}

async function flushBacklog() {
  if (bl.edits.size) await saveBacklog();
  const paused = pausedBacklog()?.who.project;
  if (paused) throw new Error(`choose which Backlog of ${paused} stays first`);
}

/* as for a Report, the choice is only for the text that was shown */
async function chooseBacklog(edit, useDisk) {
  const shown = edit.theirs;
  if (backlogText(await readBacklog() ?? '', edit.who) === shown) {
    if (useDisk) bl.edits.delete(normKey(edit.who.project));
    else edit.base = shown;
  }
  await saveBacklog();
}

/* what a change makes of the file. {edit, back: what takes it back, both from
   text to text; way: 'out' when it moves lines from here into the Report,
   'in' when they come from there; was: {now, before}, the text to return to,
   to the byte, while nobody else has changed the file since} */
function changedBacklog({ edit, was }, text) {
  if (was && text === was.now) return was.before;
  const next = edit(text ?? '');
  return text === null && !next ? null : next;
}

/* returns the change that takes this one back */
const changeBacklog = change => inTurn(async () => {
  const { text, before } = await rewriteFile(BACKLOG_FILE, was => {
    bl.text = was;
    return { text: changedBacklog(change, was), before: was };
  });
  bl.text = text;
  return {
    edit: change.back, back: change.edit, way: { in: 'out', out: 'in' }[change.way], was: { now: text, before },
  };
});

const isNewest = () => reportsInOrder(state.files).at(-1)?.file === state.current;

/* another Report can be the newest since the author was here last */
async function checkBacklog() {
  if (!state.current || !ev.ready) return;
  const { dir } = state;
  const files = await listFiles();
  if (dir !== state.dir) return;
  state.files = files;
  if (isNewest()) await saveBacklog();
  else renderBoard();
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') checkBacklog().catch(() => {});
});
window.addEventListener('focus', () => checkBacklog().catch(() => {}));

/* Project headings */

function splitSections(text) {
  const lines = text.split('\n');
  const sections = [];
  const isCode = codeScan();
  let cur = null;
  lines.forEach((ln, i) => {
    if (!isCode(ln) && ln.startsWith('## ')) {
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
function jumpTo(startLine, selectLine = false) {
  const ed = $('editor');
  const { lines } = splitSections(ed.value);
  const pos = lineToChar(lines, startLine);
  ed.focus();
  ed.setSelectionRange(pos, selectLine ? pos + lines[startLine].length : pos);
  ed.scrollTop = Math.max(0, (startLine / lines.length) * ed.scrollHeight - 40);
}

/* editor edits */

/* an edit the editor makes itself; the board's history keeps it, as the
   browser's own does not */
function replaceRange(ed, start, end, text, caret = 'end') {
  textWillChange();
  ed.setRangeText(text, start, end, caret);
  ed.dispatchEvent(new Event('input', { bubbles: true }));
}

/* replaces only the changed middle so undo and scroll stay local */
function setText(ed, text) {
  const old = ed.value;
  if (old === text) return;
  const [a, b] = sameEnds(old, text);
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
  if (bd.holding) return;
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
  /* Tab indents, so this is the way out for the keyboard */
  if (e.key === 'Escape') {
    e.preventDefault();
    $('bmain').focus();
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

const IMAGE_TYPES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif' };

async function upload(file) {
  const ext = IMAGE_TYPES[file.type];
  if (!ext) throw new Error(`unsupported image type: ${file.type}`);
  const ed = textTarget();
  /* the fields are those of one Project, the Markdown has them all */
  const place = () => [state.current, bd.markdown, ed.isConnected, ed.id || bd.at].join('|');
  const [was, text, { selectionStart, selectionEnd }] = [place(), ed.value, ed];
  /* one after the other: two in one second would find the same name free */
  const name = await inTurn(async () => {
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    let name = `img-${stamp}${ext}`;
    for (let n = 1; await fileExists(`images/${name}`); n++) name = `img-${stamp}-${n}${ext}`;
    await writePath(`images/${name}`, file);
    return name;
  });
  const range = place() === was ? rangeNow(text, ed.value, selectionStart, selectionEnd) : null;
  if (range) insertImageRef(name, ed, range);
  else setStatus(`Image kept as images/${name}, but its place in the text is gone`);
}

/* the ends of the one changed middle: from the start, and from the end */
function sameEnds(old, text) {
  const most = Math.min(old.length, text.length);
  let a = 0;
  while (a < most && old[a] === text[a]) a++;
  let b = 0;
  while (b < most - a && old[old.length - 1 - b] === text[text.length - 1 - b]) b++;
  return [a, b];
}

/* where a range of the old text is in the new one, or null once that part
   was changed */
function rangeNow(old, text, start, end) {
  const [a, b] = sameEnds(old, text);
  if (end <= a) return [start, end];
  const moved = text.length - old.length;
  return start >= old.length - b ? [start + moved, end + moved] : null;
}

function insertImageRef(name, ed = textTarget(), [start, end] = [ed.selectionStart, ed.selectionEnd]) {
  $('imgview').classList.remove('open');
  /* the author can have gone on elsewhere in the text */
  const there = ed.selectionStart === start && ed.selectionEnd === end;
  replaceRange(ed, start, end, `![](images/${name})\n`, there ? 'end' : 'preserve');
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
      await refresh();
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
  /* its text belongs to the last folder */
  closeReport();
  state.dir = dir;
  bl.edits.clear();
  forgetTimer();
  forgetEvidence();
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
    if (await fileExists(path)) kept.push(path);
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
  await flushAll();
  if (ev.owed) await saveAssociations({});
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
  $('open-folder').focus();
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
  btn.focus();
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
    await flushAll();
    const n = await importEntries(entries);
    if (!n) return;
    await loadSettings();
    await loadList(state.current);
    $('st-msg').textContent = `Imported ${n} file${n === 1 ? '' : 's'}.`;
  } catch (err) {
    $('st-msg').textContent = 'Import failed: ' + err.message;
  }
}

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
    await flushAll();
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
  'set-density': 'density', 'set-weekdays': 'weekDays',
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
    renderBoard();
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
  themeChanged();
}

const uiTheme = () => localStorage.getItem('uitheme') || 'auto';
const nextUiTheme = () => applyUiTheme(UI_THEMES[(UI_THEMES.indexOf(uiTheme()) + 1) % UI_THEMES.length]);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (!document.documentElement.dataset.theme) themeChanged();
});
applyUiTheme(uiTheme());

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
  showPending();
  return true;
}

/* an image is a file of its own, which can change while the text stays */
const imagesAsRendered = async () =>
  (await renderEmail(parseReport(state.renderedText ?? ''))).html === state.lastEmail;

async function copyEmail() {
  if (!state.current || !await diskAllowsExport('copied')) return;
  /* a Report synced in since the list was read can overlap this one */
  await readList();
  if (exportRefused('copied')) return;
  const fresh = await imagesAsRendered();
  /* execCommand needs the click's user activation, which outlives short file
     reads and a render of cached images but not one of new ones, so copy the
     last render (kept fresh by refresh()) with no other awaits before it */
  const plain = $('editor').value;
  const html = state.lastEmail;
  if (!html) {
    setStatus('Nothing rendered yet');
    return;
  }
  if (plain !== state.renderedText || !fresh) {
    setStatus('Rendering…');
    clearTimeout(state.saveTimer);
    (state.dirty ? save() : refresh()).then(
      () => setStatus('Updated: click Copy email again'),
      e => setStatus('Render failed: ' + e.message));
    return;
  }
  if (copyRich(html, plain, document.activeElement)) {
    setStatus('Copied: paste into your mail compose window' + evidenceWarning());
    flashButton($('bmain'), 'Copied ✓');
  } else {
    navigator.clipboard.write([new ClipboardItem({
      'text/html': new Blob([html], { type: 'text/html' }),
      'text/plain': new Blob([plain], { type: 'text/plain' }),
    })]).then(() => {
      setStatus('Copied (fallback path, styling may degrade)' + evidenceWarning());
      flashButton($('bmain'), 'Copied ✓');
    }, e => setStatus('Copy failed: ' + e.message));
  }
  flushSave().catch(e => setStatus('Save failed: ' + e.message));
}

const copyNow = () => copyEmail().catch(e => setStatus('Copy failed: ' + e.message));

function copySubject() {
  const subject = emailSubject();
  navigator.clipboard.writeText(subject).then(
    () => setStatus(`Subject copied: ${subject}`), e => setStatus('Copy failed: ' + e.message));
}

async function downloadEmail() {
  if (!state.current) return;
  try {
    if (!await diskAllowsExport('downloaded')) return;
    await readList();
    if (exportRefused('downloaded')) return;
    await flushSave();
    if ($('editor').value !== state.renderedText || !await imagesAsRendered()) await refresh();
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
}

/* event wiring */

$('editor').addEventListener('input', renderHighlight);
$('editor').addEventListener('input', scheduleSave);
$('editor').addEventListener('scroll', () => {
  $('edhl').scrollTop = $('editor').scrollTop;
});
$('editor').addEventListener('keydown', editorKeydown);

/* The Report with its decisions, or neither: what it was goes last, once the
   whole of it is under the new name. Returns the week its text now tells, or
   null when that was right. */
async function moveReport(from, to) {
  await sameOnDisk();
  const weeks = reportWeeks(to);
  const week = weeks && weekFieldProblem(to, parseReport(state.base).meta.week) ? periodLabel(weeks) : null;
  const renamed = text => (week ? withWeekField(text, week) : text);
  const decisions = await readIfThere(snapshotPath(from));
  await createFile(to, renamed(state.base));
  try {
    if (decisions !== null) await writePath(snapshotPath(to), decisions);
    /* a deleted Report can have left its own there */
    else await removePath(snapshotPath(to)).catch(() => {});
    /* a sync can bring either while they are copied */
    await sameOnDisk();
    if (await readIfThere(snapshotPath(from)) !== decisions) throw new Error('its decisions changed on disk, try again');
    await state.dir.removeEntry(from);
  } catch (e) {
    await state.dir.removeEntry(to).catch(() => {});
    await removePath(snapshotPath(to)).catch(() => {});
    throw e;
  }
  state.current = to;
  state.files = state.files.map(f => (f === from ? to : f)).sort().reverse();
  state.base = renamed(state.base);
  /* the board stays where the author is in it, but for days it may not have now */
  Object.assign(bd, { file: to, week: 0, day: null, sel: null, free: [] });
  if (week) acting(() => setText($('editor'), renamed($('editor').value)));
  if ($('editor').value === state.base) {
    clearTimeout(state.saveTimer);
    markSaved(state.base, '');
  }
  if (decisions !== null) await removePath(snapshotPath(from));
  await loadEvidence(to);
  return week;
}

async function renameReport() {
  const from = state.current;
  if (!from) return;
  let name = prompt('New file name:', from);
  if (!name || name === from) return;
  if (!name.endsWith('.md')) name += '.md';
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._&-]*\.md$/.test(name) || name.toLowerCase() === BACKLOG_FILE) {
    alert('Invalid file name');
    return;
  }
  try {
    await flushAll();
    if (await checkDisk() !== 'same' || state.current !== from) return;
    if (await fileExists(name)) {
      alert(`${name} already exists`);
      return;
    }
    const weeks = reportWeeks(name);
    const clash = weeks &&
      coverageClash((await listFiles()).filter(f => f !== from), weeks);
    if (clash) {
      alert(`Not renamed: ${clash}`);
      return;
    }
    const was = reportWeeks(from);
    if (was && !weeks && !confirm(`${name} is not a Report, so ` +
        `week${was.last > was.first ? 's' : ''} ${periodLabel(was)} will no longer ` +
        'be covered. Rename anyway?')) return;
    /* what else the author does waits, so it is done to the renamed Report */
    const renaming = moving.then(() => holding(async () => {
      if (state.current !== from) throw new Error(`${from} is no longer open`);
      await flushSave();
      await flushEvidence();
      return diskTurn(() => moveReport(from, name));
    }));
    moving = renaming.catch(() => {});
    const week = await renaming;
    if (state.current === name) {
      await checkBacklog();
      await refresh();
    }
    showMissingCount(state.files, (await readLeave()).weeks);
    setStatus(week ? `Renamed; week: set to ${week}` : 'Renamed');
  } catch (e) { setStatus('Rename failed: ' + e.message); }
}

$('toolbar').addEventListener('mousedown', e => {
  /* buttons must not take focus, or the editor loses its selection */
  if (e.target.closest('button')) e.preventDefault();
});
$('toolbar').addEventListener('click', e => {
  const b = e.target.closest('button[data-act]');
  if (b && state.current) TOOLBAR[b.dataset.act]($('editor'));
});
$('empty-new').addEventListener('click', () => {
  const { year, week } = suggestedWeek(new Date());
  createReport({ year, first: week, last: week }).catch(e => setStatus('New week failed: ' + e.message));
});
$('empty-other').addEventListener('click', () => openNewWeek());
$('empty-settings').addEventListener('click', openSettings);

/* the divider: drag #split to resize, double-click to reset */
$('split').addEventListener('dblclick', () => setSide(null));
$('split').addEventListener('pointerdown', e => {
  /* pointer capture: move/up/cancel reach the splitter even when the
     pointer is released over the iframe or outside the window, so the
     preview's pointer-events can never get stuck disabled */
  const split = $('split');
  const pv = $('preview');
  split.setPointerCapture(e.pointerId);
  pv.style.pointerEvents = 'none';
  const move = ev => {
    const box = split.parentElement.getBoundingClientRect();
    setSide(100 * (box.right - ev.clientX) / box.width);
  };
  const finish = () => {
    pv.style.pointerEvents = '';
    /* resizing the iframe leaves Chrome's compositor scroll state stale
       (wheel events arrive but nothing scrolls); a hidden reflow rebuilds it */
    pv.style.display = 'none';
    void pv.offsetHeight;
    pv.style.display = '';
    split.removeEventListener('pointermove', move);
    split.removeEventListener('pointerup', finish);
    split.removeEventListener('pointercancel', finish);
  };
  split.addEventListener('pointermove', move);
  split.addEventListener('pointerup', finish);
  split.addEventListener('pointercancel', finish);
});
$('split').addEventListener('keydown', e => {
  if (!/^Arrow(Left|Right)$/.test(e.key)) return;
  e.preventDefault();
  setSide(sideWidth() + (e.key === 'ArrowLeft' ? 3 : -3));
});
window.addEventListener('blur', () => {
  $('preview').style.pointerEvents = '';
});

$('zoomin').addEventListener('click', () => setPreviewZoom(previewZoom() + 0.1));
$('zoomout').addEventListener('click', () => setPreviewZoom(previewZoom() - 0.1));
$('zoomlvl').addEventListener('click', () => setPreviewZoom(1));
setPreviewZoom(previewZoom());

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
  if (unkept() || evidencePending || ev.owed || timerUnkept() ||
      (hr.draft?.was && edited(hr.draft))) {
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

const openHistory = () => flushSave().then(showHistory).catch(e => setStatus('History failed: ' + e.message));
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
    save().then(() => bl.edits.size && saveBacklog()).catch(err => setStatus('Save failed: ' + err.message));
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

/* the same for the Email's readers: "5 to 18 October 2026" */
function emailDates({ year, first, last }) {
  const sunday = new Date(isoMonday(year, last).getTime() + 6 * DAY_MS);
  return new Intl.DateTimeFormat('en-GB',
    { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    .formatRange(isoMonday(year, first), sunday).replace(/\s*\u2013\s*/, ' to ');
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
const readLeave = () => readFile(LEAVE_FILE).catch(() => '').then(parseLeave);
function parseLeave(text) {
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
  $('bmissing').textContent = `${n} missing`;
  /* who has no Report yet owes none */
  $('bmissing').hidden = !n || !files.some(reportWeeks);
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

const openNewWeek = () => openWeekDialog().catch(e => setStatus('New week failed: ' + e.message));
for (const id of ['wk-year', 'wk-first']) {
  $(id).addEventListener('input', renderWeekDialog);
}
$('wk-cancel').addEventListener('click', () => $('weekview').classList.remove('open'));
/* marks a week as a Leave week, or takes the mark back */
async function toggleLeave(key) {
  const { text, weeks } = parseLeave(await readIfThere(LEAVE_FILE) ?? '');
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
const textTarget = () => (bd.markdown ? null : boardField()) ?? $('editor');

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
   to remember, for every Report; owed: those that are not in their file yet,
   or null; saved: the snapshot's text on disk as last read or written here;
   unsaved: the last change of it that is not there yet, or null; ready: all
   of this was read for the open Report */
const ev = {
  snapshot: null, associations: { repos: {}, hints: {} }, owed: null, aliases: {}, saved: null, unsaved: null,
  ready: false, unreadable: false,
};
/* another folder has its own */
const forgetEvidence = () => Object.assign(ev, { associations: { repos: {}, hints: {} }, owed: null, unsaved: null });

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
      if (summary.format === EVIDENCE_FORMAT && summary.window && summary.sources) {
        summaries.push({ machine: entry.name.slice(0, -5), summary });
      }
    } catch { /* half synced: the machine's earlier records are kept */ }
  }
  return { capture, summaries };
}

/* null without one; one that cannot be read is empty, as when half synced */
const readSnapshot = name => readIfThere(snapshotPath(name)).catch(() => '');

function parseSnapshot(text) {
  try {
    /* an earlier release knew a commit by all of its hash that git wrote */
    const snap = JSON.parse(text.replace(/"commit:([^":]+):([0-9a-f]{7})[0-9a-f]+"/g, '"commit:$1:$2"'));
    if (snap?.format !== EVIDENCE_FORMAT) return null;
    /* an earlier release knew fewer decisions */
    return { ...snap, decisions: { ...NO_DECISIONS(), ...snap.decisions } };
  } catch {
    return null; /* half synced: the next look at the folder reads it again */
  }
}

/* changes lines of the Capture file, [[line, next, at]]: without a line the
   next one is added, at the line it had or at the end, without a next one the
   line is taken out. Returns {done, entries}: the same changes with each line
   as it was in the file and where, which taken back restore it, and the entry
   each next is, or null. If a line is gone, the file stays as it is */
const plainLine = line => line.trim().split(/\s+/).join(' ');
function changedLines(text, pairs) {
  const lines = text.split('\n');
  const done = pairs.map(([line, next, was]) => {
    const ends = lines.at(-1) === '' ? lines.length - 1 : lines.length;
    if (line === null) {
      const at = Math.min(was ?? ends, ends);
      lines.splice(at, 0, next);
      /* the last line of all ends as the capture command would end it */
      if (was === undefined && at === lines.length - 1) lines.push('');
      return [null, next, at];
    }
    const is = l => l !== undefined && plainLine(l) === plainLine(line);
    const at = is(lines[was]) ? was : lines.findLastIndex(is);
    if (at < 0) throw new Error(`"${plainLine(line)}" is no longer in ${CAPTURE_FILE}`);
    const [old] = lines.splice(at, 1);
    if (next === null) return [old, null, at];
    const ended = old.endsWith('\r') && !next.endsWith('\r') ? `${next}\r` : next;
    lines.splice(at, 0, ended);
    return [old, ended, at];
  });
  return { text: lines.join('\n'), done };
}
const changeCapture = pairs => inTurn(async () => {
  const { text, done } = await rewriteFile(CAPTURE_FILE, was => changedLines(was ?? '', pairs));
  /* of equal lines the last is the new one: they are told apart by number */
  const { entries } = parseCapture(text);
  return { done, entries: pairs.map(([, next]) => {
    const at = next === null ? -1 : entries.findLastIndex(e => captureLine(e) === plainLine(next));
    return at < 0 ? null : entries.splice(at, 1)[0];
  }) };
});

let loads = 0;
async function loadEvidence(name) {
  const load = ++loads;
  /* what was decided in the last Report can still be on its way to the folder */
  while (evidencePending) await evidenceWrites;
  const saved = reportWeeks(name) ? await readSnapshot(name) : null;
  const associations = await readJsonToChange(ASSOCIATIONS_FILE, {}).catch(() => ev.associations);
  const aliases = await readAliases();
  /* a slow read must not put one Report's snapshot under the next, nor an
     older one over what was read and decided since */
  if (state.current !== name || load !== loads) return;
  clearSteps();
  const snapshot = parseSnapshot(saved);
  Object.assign(ev, {
    snapshot, saved, unsaved: null, associations: mergeAssociations(associations, ev.owed ?? {}), aliases, ready: true,
    unreadable: saved !== null && saved.trim() !== 'null' && !snapshot,
  });
  renderBoard();
  readTimer().catch(() => {});
}

const showNewEvidence = on => { $('evnew').hidden = !on; };

/* takes over decisions another machine synced; false when another Report
   opened meanwhile, or this one's were read again */
async function takeSynced() {
  const name = state.current;
  await evidenceWrites;
  /* what could not be written, or not yet */
  if (ev.owed) await saveAssociations({}).catch(() => {});
  if (ev.unsaved) await saveEvidence(name, ev.snapshot).catch(e => setStatus('Save failed: ' + e.message));
  const { saved } = ev;
  const onDisk = await readSnapshot(name);
  if (state.current !== name || ev.saved !== saved) return false;
  if (onDisk !== null && onDisk !== saved && !ev.unsaved) await loadEvidence(name);
  return state.current === name;
}

/* says when a Refresh would add records; the helper rewrites its summary
   every hour, so a newer file alone says nothing. Reads nothing in: only
   Refresh does. */
async function checkNewEvidence() {
  const name = state.current;
  if (!name || !reportWeeks(name) || !await takeSynced()) return;
  const snap = ev.snapshot;
  if (!snap) return;
  const sources = await readEvidenceSources();
  if (ev.snapshot !== snap) return;
  const next = readEvidence({ ...sources, dates: periodDays(name), previous: snap });
  const added = new Set(next.added);
  showNewEvidence(next.records.some(r => added.has(r.id) && !neverTracked(r, ev.associations)));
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
    await inTurn(() => writeEvidence(name, snap));
  }
}
async function writeEvidence(name, snap) {
  /* the write before this one had it all */
  if (ev.snapshot !== snap || !ev.unsaved) return;
  const onDisk = await readSnapshot(name);
  if (onDisk !== null && onDisk !== ev.saved) joinEvidence(name, snap, onDisk);
  const { unsaved } = ev;
  const text = JSON.stringify(snap, null, 1) + '\n';
  await writePath(snapshotPath(name), text);
  if (ev.snapshot !== snap) return;
  ev.saved = text;
  if (ev.unsaved === unsaved) ev.unsaved = null;
}
/* what another machine decided since the file was last read here joins what
   the author decides now, and the steps that lead back from it */
function joinEvidence(name, snap, onDisk) {
  const theirs = parseSnapshot(onDisk);
  if (!theirs) throw new Error(`${snapshotPath(name)} is not complete: wait for the sync`);
  const base = parseSnapshot(ev.saved)?.decisions ?? NO_DECISIONS();
  const joined = decisions => mergedDecisions(base, decisions, theirs.decisions);
  const decisions = joined(snap.decisions);
  if ((theirs.refreshed ?? '') > (snap.refreshed ?? '')) {
    Object.assign(snap, theirs);
    clearSteps();
  }
  snap.decisions = decisions;
  for (const step of [...steps, ...undone]) if (step.decisions) step.decisions = joined(step.decisions);
  acting(proposeDays);
}
async function flushEvidence() {
  if (ev.unsaved) await saveEvidence(state.current, ev.snapshot);
  while (evidencePending) await evidenceWrites;
}

/* What was decided about a record stays when no source tells of it: a file
   can be half synced, and the record comes back with the rest. A day outside
   the Reporting period does not come back. */
function decisionsWithin(decisions, dates) {
  const days = new Set(dates);
  const keep = field => Object.fromEntries(Object.entries(decisions[field]).filter(([date]) => days.has(date)));
  return { ...decisions, hours: keep('hours'), time: keep('time'), leave: keep('leave') };
}

async function refreshEvidence({ quiet = false } = {}) {
  const name = state.current;
  if (!name || !reportWeeks(name)) return;
  /* before its decisions are read there would be none to keep, and the rest
     of a half synced file can be there by now */
  if (!ev.ready || ev.unreadable) await loadEvidence(name);
  if (state.current !== name || !ev.ready) return;
  if (ev.unreadable && !confirm('The decisions about this Report cannot be read. Start anew without them?')) return;
  const sources = await readEvidenceSources();
  const dates = periodDays(name);
  const read = readEvidence({ ...sources, dates, previous: ev.snapshot });
  if (state.current !== name) return;
  clearSteps();
  ev.snapshot = {
    format: EVIDENCE_FORMAT, refreshed: new Date().toISOString(), ...read,
    decisions: decisionsWithin(ev.snapshot?.decisions ?? NO_DECISIONS(), dates),
    proposals: ev.snapshot?.proposals ?? {},
  };
  Object.assign(ev, { unreadable: false, unsaved: {} });
  proposeDays();
  showNewEvidence(false);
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
    helper: Object.keys(snap.machines || {}).length > 0,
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
  heads.forEach((h, i) => {
    const next = snap.proposals[h.name];
    if (!next || !untouched[i] || shownProposal(h)) return;
    changes.push([i, next.state, next.days]);
  });
  if (changes.length) keepingCaret(() => writeDays(changes));
  renderBoard();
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
async function writeAssociations(change) {
  const next = mergeAssociations(await readJsonToChange(ASSOCIATIONS_FILE, {}), change);
  await writePath(ASSOCIATIONS_FILE, JSON.stringify(next, null, 2) + '\n');
}
/* what the author asked to remember is owed until it is in the file */
function saveAssociations(change) {
  const fields = new Set([...Object.keys(ev.owed ?? {}), ...Object.keys(change)]);
  ev.owed = Object.fromEntries([...fields].map(f => [f, { ...ev.owed?.[f], ...change[f] }]));
  return inTurn(async () => {
    const { owed } = ev;
    if (!owed) return;
    await writeAssociations(owed);
    if (ev.owed === owed) ev.owed = null;
  });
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

/* the export status's tail: records without a Project warn, never block */
function evidenceWarning() {
  const n = placedEvidence().filter(p => !p.project && !p.ignored).length;
  return n ? ` · ${plural(n, 'record')} without a Project` : '';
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
    add('No commits or sessions: no machine has written a summary into this folder. ' +
      'Settings has the helper that does');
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

/* a record the author marked as the same work, if any; among: those it may be */
function sameWorkAs(r, among = ev.snapshot.records) {
  const same = new Set(ev.snapshot.decisions.same.filter(ids => ids.includes(r.id)).flat());
  return among.find(o => o.id !== r.id && same.has(o.id));
}

/* what the agent may know of the records, null before the first Refresh: then
   it reads the Capture file, which tells it nothing of what is left out */
function promptEvidenceOf(name) {
  if (!ev.ready) throw new Error('the Report is still being read, try again');
  if (ev.unreadable) {
    throw new Error('the decisions about this Report cannot be read yet: wait for the sync, or Refresh to start anew');
  }
  const snap = ev.snapshot;
  if (!snap?.refreshed) {
    if (snap?.decisions.ignore.length) throw new Error('Refresh the records first, as some are left out');
    return null;
  }
  /* a Report renamed to another week still has the records of the last one */
  const days = new Set(periodDays(name));
  const placed = placedEvidence().filter(p => !p.ignored && days.has(p.record.date));
  const records = placed.map(p => p.record);
  return {
    asOf: timeLabel(snap.refreshed), placed, links: snap.decisions.links, sameAs: r => sameWorkAs(r, records),
  };
}

async function openPrompt() {
  if (!reportWeeks(state.current ?? '')) throw new Error('open a Report first');
  /* the agent works on the files, so they must hold the Projects named here
     and what is planned; they can have been synced since the author looked */
  await flushAll();
  await settleReport();
  await checkBacklog();
  await takeSynced();
  const name = state.current;
  const period = reportWeeks(name);
  const weeks = period.last > period.first ? 'weeks' : 'week';
  $('prompt-text').value = agentPrompt({
    file: name,
    period: `${periodDates(period)}, ISO ${weeks} ${periodLabel(period)} of ${period.year}`,
    projects: parseReport($('editor').value).projects.map(p => p.name),
    labels: ROLES.map(role => settings.labels[role]),
    backlog: isNewest(),
    evidence: promptEvidenceOf(name),
  });
  $('promptview').classList.add('open');
  $('prompt-copy').focus();
}

$('prompt-close').addEventListener('click', () => $('promptview').classList.remove('open'));
$('prompt-copy').addEventListener('click', () => {
  navigator.clipboard.writeText($('prompt-text').value).then(() => {
    setStatus('Agent prompt copied: paste it into your agent');
    flashButton($('prompt-copy'), 'Copied ✓');
  }, e => setStatus('Copy failed: ' + e.message));
});
$('evnew-refresh').addEventListener('click', refreshNow);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') checkNewEvidence().catch(() => {});
});
window.addEventListener('focus', () => checkNewEvidence().catch(() => {}));
initBoard();

/* offline + installable; service workers need https or localhost */
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

$('appver').textContent = RELEASE.slice(0, 7);
console.log('weekly-report ' + RELEASE);
init().catch(e => { $('gate-err').textContent = e.message; });
