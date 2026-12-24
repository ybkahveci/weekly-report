/*
 * sw: offline cache for the weekly-report web app, one release at a time.
 *
 * Each release lives in its own cache, filled completely during install
 * before the release can answer anything, so an interrupted update leaves
 * the last complete release in charge instead of pairing new HTML with an
 * old script. A versioned request is only ever answered by its own
 * release. The worker never reloads a page: a new release serves the next
 * normal open or reload. Reports never pass through here: they are read
 * and written via the File System Access API or origin-private storage.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <yusuf.kahveci@tii.ae>
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

/* stamped by the release workflow; the unstamped sources cache nothing,
   so a development copy never pins itself */
const RELEASE = 'dev';
const STAMPED = RELEASE !== 'dev';
const PREFIX = 'weekly-report';
const CACHE = `${PREFIX}-${RELEASE}`;
const V = `?v=${RELEASE}`;
const SHELL = [
  './', 'index.html', `app.js${V}`, `zip.js${V}`, `evidence.js${V}`, `prompt.js${V}`, `backlog.js${V}`,
  `board.js${V}`, `hours.js${V}`, `timer.js${V}`,
  `weekly-evidence.py${V}`, 'manifest.webmanifest',
  'vendor/marked-14.min.js', 'vendor/highlight-11.min.js',
  ...['barlow-400', 'barlow-600', 'barlow-condensed-600']
    .flatMap(f => [`vendor/fonts/${f}.woff2`, `vendor/fonts/${f}-ext.woff2`]),
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
];

/* reload skips only the browser's HTTP cache: right after a deploy the CDN
   can still answer with the previous release's page or script */
async function fill(c) {
  await c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })));
  const own = [['./', `app.js${V}`], ['index.html', `app.js${V}`],
    [`app.js${V}`, `const RELEASE = '${RELEASE}';`],
    [`zip.js${V}`, `/* release ${RELEASE} */`], [`evidence.js${V}`, `/* release ${RELEASE} */`],
    [`backlog.js${V}`, `/* release ${RELEASE} */`], [`board.js${V}`, `/* release ${RELEASE} */`],
    [`hours.js${V}`, `/* release ${RELEASE} */`], [`timer.js${V}`, `/* release ${RELEASE} */`],
    [`prompt.js${V}`, `/* release ${RELEASE} */`],
    [`weekly-evidence.py${V}`, `RELEASE = "${RELEASE}"`]];
  for (const [u, mark] of own) {
    if (!(await (await c.match(u)).text()).includes(mark)) {
      throw new Error(`${u} is not from release ${RELEASE}`);
    }
  }
}

self.addEventListener('install', e => {
  /* addAll fails as a whole if any file is missing, and a failed install
     discards this worker while the previous release keeps serving */
  e.waitUntil((STAMPED
    ? caches.open(CACHE).then(fill)
      .catch(err => caches.delete(CACHE).then(() => { throw err; }))
    : Promise.resolve()).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys
      .filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (!STAMPED || req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c =>
    (await c.match(req.mode === 'navigate' ? './' : req)) || fetch(req)));
});
