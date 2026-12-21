/*
 * email.spec: the Email the author copies or downloads matches the Report.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  PNG, SETTINGS, caretAfter, clipboard, downloadEml, editor, inspectHtml,
  openWith, preview, readStored, setClipboard,
} from './helpers.js';

const REPORT = `---
week: 50
productivity: steady
---

## Alpha receiver - 2.5 days
> Bench prototype

This week:
- Brought up the front end
    - Tuned the amplifier bias
        - Logged the noise figure
- Wrote the bring-up notes

Status:
- Ongoing

Upcoming:
- Field trial

## Beta tooling - 1.5 days
This week:
- Added a capture parser

\`\`\`c
int main(void)
{
    return 0;
}
\`\`\`

![](images/plot.png)

## Others - 1 day
- Weekly meeting
`;

const FILES = {
  '2026-W50.md': REPORT,
  'images/plot.png': PNG,
  '.weekly-report.json': SETTINGS,
};

/* everything the author checks before Send, read from exported HTML */
function emailFacts(doc) {
  const text = doc.body.textContent;
  const cells = [...doc.querySelectorAll('td')].map(td => td.textContent.trim());
  const deepest = [...doc.querySelectorAll('li')]
    .find(li => li.textContent.trim() === 'Logged the noise figure');
  const types = [];
  for (let p = deepest?.parentElement; p; p = p.parentElement) {
    if (p.tagName === 'UL') types.unshift(p.getAttribute('type'));
  }
  const code = cells.find(c => c.startsWith('int main'));
  return {
    week: cells.includes('WEEK50'),
    total: cells.includes('TOTAL WORKING DAYS5'),
    productivity: cells.includes('PRODUCTIVITYsteady'),
    order: ['Alpha receiver', 'Beta tooling', 'Others'].map(n => text.indexOf(n)),
    subtitle: text.includes('Bench prototype'),
    sections: ['Brought up the front end', 'Field trial', 'Weekly meeting']
      .every(s => text.includes(s)),
    listTypes: types,
    codeIndent: code ? code.includes('\u00a0\u00a0\u00a0\u00a0return 0;') : false,
    images: [...doc.querySelectorAll('img')].map(i => i.getAttribute('src')),
  };
}

function expectEmail(facts) {
  expect(facts.week).toBe(true);
  expect(facts.total).toBe(true);
  expect(facts.productivity).toBe(true);
  expect(facts.order.every(i => i >= 0)).toBe(true);
  expect([...facts.order].sort((a, b) => a - b)).toEqual(facts.order);
  expect(facts.subtitle).toBe(true);
  expect(facts.sections).toBe(true);
  expect(facts.listTypes).toEqual(['disc', 'circle', 'square']);
  expect(facts.codeIndent).toBe(true);
  expect(facts.images).toHaveLength(1);
}

test('the outline and preview show the Report', async ({ page }) => {
  await openWith(page, FILES);
  await expect(page.locator('#olist .oname'))
    .toHaveText(['Alpha receiver', 'Beta tooling', 'Others']);
  await expect(page.locator('#olist .odays')).toHaveText(['2.5d', '1.5d', '1d']);
  await expect(page.locator('#ototal')).toHaveText('Total: 5 days of 5');
  await expect(preview(page).getByText('Bench prototype')).toBeVisible();
});

test('Copy email puts the rendered Email on the clipboard', async ({ page }) => {
  await openWith(page, FILES);
  await expect(preview(page).getByText('Weekly meeting')).toBeVisible();
  await page.click('#copy');
  await expect(page.locator('#status')).toHaveText(/^Copied/);
  const { html, plain } = await clipboard(page);
  const facts = await inspectHtml(page, html, emailFacts);
  expectEmail(facts);
  expect(facts.images[0]).toBe(`data:image/png;base64,${PNG.toString('base64')}`);
  expect(plain).toBe(REPORT);
  expect(html).not.toContain('Email size');
});

test('Download .eml carries the same Email with the image as a part', async ({ page }) => {
  await openWith(page, FILES);
  await expect(preview(page).getByText('Weekly meeting')).toBeVisible();
  const eml = await downloadEml(page);
  expect(eml.name).toBe('2026-W50.eml');
  expect(eml.subject).toBe('Progress: report of Week 50, 2026 - Ada Example');
  expect(eml.to).toBe('team@example.com');
  const facts = await inspectHtml(page, eml.html, emailFacts);
  expectEmail(facts);
  const cid = facts.images[0].replace(/^cid:/, '');
  const part = eml.images.find(p => p.headers['content-id'] === `<${cid}>`);
  expect(part.headers['content-type']).toMatch(/^image\/png/);
  expect(part.data).toBe(PNG.toString('base64'));
});

test('preview warnings stay out of both outputs', async ({ page }) => {
  await openWith(page, {
    ...FILES,
    '2026-W50.md': REPORT.replace('## Others - 1 day', '## Others - 0 days'),
  });
  await expect(preview(page).getByText(/Total is 4 days, expected 5 days/)).toBeVisible();
  await page.click('#copy');
  await expect(page.locator('#status')).toHaveText(/^Copied/);
  const { html } = await clipboard(page);
  expect(html).not.toContain('expected');
  const eml = await downloadEml(page);
  expect(eml.html).not.toContain('expected');
});

test('a two-week Report expects two weeks of days', async ({ page }) => {
  await openWith(page, {
    '2026-W49-50.md': REPORT.replace('week: 50', 'week: 49 & 50')
      .replace('## Others - 1 day', '## Others - 6 days'),
    'images/plot.png': PNG,
    '.weekly-report.json': SETTINGS,
  });
  await expect(page.locator('#ototal')).toHaveText('Total: 10 days of 10');
  await expect(preview(page).getByText('Weekly meeting')).toBeVisible();
  await expect(preview(page).getByText(/Total is/)).toHaveCount(0);
});

test('Days changed while .eml waits for the save are checked again', async ({ page }) => {
  await openWith(page, FILES);
  await expect(preview(page).getByText('Weekly meeting')).toBeVisible();
  /* lands the edit after the click's check, inside the save it awaits */
  await page.evaluate(() => {
    const original = flushSave;
    window.flushSave = () => {
      const ed = document.getElementById('editor');
      ed.value = ed.value.replace('## Others - 1 day', '## Others - ~1 day');
      return original();
    };
  });
  let downloads = 0;
  page.on('download', () => downloads++);
  await page.click('#eml');
  await expect(page.locator('#status')).toHaveText(/^Not downloaded: /);
  expect(downloads).toBe(0);
});

test('an edit right before Copy email never yields a stale Email', async ({ page }) => {
  await openWith(page, FILES);
  await expect(preview(page).getByText('Weekly meeting')).toBeVisible();
  await setClipboard(page, 'nothing copied');
  await caretAfter(page, '- Weekly meeting');
  await page.keyboard.type('\n- Late addition');
  await page.click('#copy');
  const first = await clipboard(page);
  if (first.plain !== 'nothing copied') expect(first.html).toContain('Late addition');
  await expect(page.locator('#status')).toHaveText(/click Copy email again|^Copied/);
  await page.click('#copy');
  await expect(page.locator('#status')).toHaveText(/^Copied/);
  expect((await clipboard(page)).html).toContain('Late addition');
});

test('an edit right before Download .eml is in the download', async ({ page }) => {
  await openWith(page, FILES);
  await expect(preview(page).getByText('Weekly meeting')).toBeVisible();
  await caretAfter(page, '- Weekly meeting');
  await page.keyboard.type('\n- Late addition');
  const eml = await downloadEml(page);
  expect(eml.html).toContain('Late addition');
});

test('edits are saved to the Report and survive reopening', async ({ page }) => {
  await openWith(page, FILES);
  await caretAfter(page, '- Weekly meeting');
  await page.keyboard.type('\n- Reviewed a design');
  await expect(page.locator('#status')).toHaveText('Saved');
  expect(await readStored(page, '2026-W50.md')).toContain('- Reviewed a design');
  await page.reload();
  await expect(editor(page)).toHaveValue(/- Reviewed a design/);
});
