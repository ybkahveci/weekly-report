/*
 * serve: static file server for the test suite.
 *
 * Serves one directory over http on localhost, which browsers treat as a
 * secure context, so the editor gets its origin-private storage. Usage:
 * node tests/serve.js <dir> <port>
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';

export const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.py': 'text/x-python; charset=utf-8',
};

/* resolve(root, path) of the request, or null when it escapes root */
export function fileFor(root, url) {
  let path = decodeURIComponent(new URL(url, 'http://x').pathname);
  if (path.endsWith('/')) path += 'index.html';
  const file = resolve(root, normalize(`.${path}`));
  return file.startsWith(resolve(root) + sep) ? file : null;
}

export function serve(root, port) {
  const server = createServer(async (req, res) => {
    const file = fileFor(root, req.url);
    try {
      const body = await readFile(file);
      res.writeHead(200, {
        'Content-Type': TYPES[extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise(ok => server.listen(port, 'localhost', () => ok(server)));
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) {
  const [dir, port] = process.argv.slice(2);
  await serve(join(process.cwd(), dir), Number(port));
}
