/*
 * email.spec: the Email the author copies or downloads matches the Report.
 *
 * Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';
import {
  boardMenu, caretAfter, clickEml, clipboard, copyEmail, downloadEml, editor, inspectHtml, openWith, PNG,
  preview, readStored, reload, setClipboard, SETTINGS, showText, strip, writeStored,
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
    week: cells.includes('Week 507 to 13 December 2026'),
    total: cells.includes('5 days'),
    productivity: cells.includes('Productivity: steady'),
    order: ['Alpha receiver', 'Beta tooling', 'Others'].map(n => text.lastIndexOf(n)),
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

test('the board and the Email show the Report', async ({ page }) => {
  await openWith(page, FILES);
  await expect.poll(() => strip(page))
    .toEqual([['Alpha receiver', '2.5'], ['Beta tooling', '1.5'], ['Others', '1']]);
  await expect(page.locator('#btotal')).toHaveText('5 of 5 days');
  await expect(preview(page).getByText('Bench prototype')).toBeVisible();
});

test('Copy email puts the rendered Email on the clipboard', async ({ page }) => {
  await openWith(page, FILES);
  await expect(preview(page).getByText('Weekly meeting')).toBeVisible();
  await copyEmail(page);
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

test('Status and Upcoming share a row, and an image there fits its box', async ({ page }) => {
  await openWith(page, {
    ...FILES,
    '2026-W50.md': REPORT.replace('- Ongoing', '- Ongoing\n\n![](images/wide.png)')
      .replace('images/plot.png', 'images/wide.png'),
  });
  const wide = await page.evaluate(() =>
    Object.assign(document.createElement('canvas'), { width: 900, height: 90 }).toDataURL());
  await writeStored(page, { 'images/wide.png': Buffer.from(wide.split(',')[1], 'base64') });
  await page.evaluate(() => refresh());
  const eml = await downloadEml(page);
  const row = await inspectHtml(page, eml.html, doc => {
    const box = label => [...doc.querySelectorAll('td[bgcolor]')]
      .find(td => td.firstElementChild?.textContent === label);
    return {
      together: box('Status').parentElement === box('Upcoming').parentElement,
      box: Number(box('Status').getAttribute('width')),
      planned: Number(box('Upcoming').getAttribute('width')),
      image: Number(box('Status').querySelector('img').getAttribute('width')),
      work: Number(doc.querySelectorAll('img')[1].getAttribute('width')),
    };
  });
  expect(row.together).toBe(true);
  expect(row.image).toBeLessThan(row.box);
  expect(row.planned).toBeGreaterThan(row.box);
  expect(row.box + row.planned).toBeLessThan(640);
  expect(row.work).toBe(600);
});

test('in Status and Upcoming a line with others under it heads one level of bullets', async ({ page }) => {
  /* each line as [what it is, its text]: a bullet by the marker of its list */
  const lines = (doc, label) => {
    const box = [...doc.querySelectorAll('td[bgcolor]')].find(td => td.firstElementChild?.textContent === label);
    return [...box.querySelectorAll('p,li')].slice(1).filter(el => !el.matches('li p')).map(el => [
      el.matches('li') ? el.parentElement.getAttribute('type') : el.querySelector('b') ? 'head' : 'text',
      [...el.childNodes].filter(n => !n.matches?.('ul,ol')).map(n => n.textContent.trim()).filter(Boolean).join(' '),
    ]);
  };
  await openWith(page, FILES);
  await showText(page);
  const shown = async (label, md) => {
    await editor(page).fill(REPORT.replace(label === 'Status' ? '- Ongoing' : '- Field trial', md));
    const html = await page.evaluate(async () =>
      (await renderEmail(parseReport(document.getElementById('editor').value))).html);
    return inspectHtml(page, html, lines, label);
  };
  const planned = `- Order parts
- Field test:
    - Book the range
    - Charge:
        - Batteries
- Enclosure:
    1. Front plate
    2. Gasket
- Demo`;
  const heads = [
    ['disc', 'Order parts'],
    ['head', 'Field test:'], ['disc', 'Book the range'], ['disc', 'Charge:'], ['circle', 'Batteries'],
    ['head', 'Enclosure:'], ['1', 'Front plate'], ['1', 'Gasket'],
    ['disc', 'Demo'],
  ];
  expect(await shown('Upcoming', planned)).toEqual(heads);
  expect(await shown('Status', planned)).toEqual(heads);
  /* the same with blank lines between them */
  expect(await shown('Upcoming', '- Field test:\n\n    - Book the range\n\n- Demo'))
    .toEqual([['head', 'Field test:'], ['disc', 'Book the range'], ['disc', 'Demo']]);
  /* its number would be lost, and what follows the lines under it would be
     read as part of the last */
  expect(await shown('Upcoming', '1. Field test:\n    - Book the range\n2. Demo'))
    .toEqual([['1', 'Field test:'], ['circle', 'Book the range'], ['1', 'Demo']]);
  expect(await shown('Upcoming', '- Field test:\n\n    - Book the range\n\n    In January\n- Demo'))
    .toEqual([['disc', 'Field test: In January'], ['circle', 'Book the range'], ['disc', 'Demo']]);
});

test('an Upcoming without text leaves no box and no warning', async ({ page }) => {
  const planned = upcoming => REPORT.replace('- Field trial\n', upcoming);
  const boxes = doc => [...doc.querySelectorAll('td[bgcolor]')]
    .filter(td => ['Status', 'Upcoming'].includes(td.firstElementChild?.textContent))
    .map(td => [td.firstElementChild.textContent, Number(td.getAttribute('width'))]);
  const warned = () => preview(page).getByText('Alpha receiver: empty bullet');
  await openWith(page, { ...FILES, '2026-W50.md': planned('- \n') });
  await expect(preview(page).getByText('Weekly meeting')).toBeVisible();
  await expect(warned()).toHaveCount(0);
  await copyEmail(page);
  await expect(page.locator('#status')).toHaveText(/^Copied/);
  expect(await inspectHtml(page, (await clipboard(page)).html, boxes)).toEqual([['Status', 640]]);
  expect(await inspectHtml(page, (await downloadEml(page)).html, boxes)).toEqual([['Status', 640]]);
  expect(await readStored(page, '2026-W50.md')).toBe(planned('- \n'));

  await showText(page);
  await editor(page).fill(planned(''));
  await expect(preview(page).getByText('Upcoming', { exact: true })).toHaveCount(0);
  await expect(warned()).toHaveCount(0);

  /* between written lines, or under another label, it is still a slip */
  await editor(page).fill(planned('- Field trial\n- \n- Second trial\n'));
  await expect(warned()).toHaveCount(1);
  await editor(page).fill(planned('- \n').replace('- Ongoing', '- '));
  await expect(warned()).toHaveCount(1);
});

test('a Project without work shrinks to one paragraph and loses nothing', async ({ page }) => {
  const idle = upcoming => REPORT.replace('## Others - 1 day', `## Gamma docs - 0 days
This week:
- No activities this week

Status:
- Ongoing

Upcoming:
- Order the [parts](https://example.com/parts)
${upcoming}
## Others - 1 day`);
  const gamma = doc => {
    const td = [...doc.querySelectorAll('td')].filter(c => c.textContent.includes('Order the parts')).at(-1);
    return { text: td.textContent, items: td.querySelectorAll('li').length, link: td.querySelector('a')?.href };
  };
  await openWith(page, { ...FILES, '2026-W50.md': idle('- Test the **new** board.\n') });
  expect(await inspectHtml(page, (await downloadEml(page)).html, gamma)).toEqual({
    text: 'No activities this week. Status: Ongoing. Upcoming: Order the parts; Test the new board.',
    items: 0, link: 'https://example.com/parts',
  });

  await showText(page);
  await editor(page).fill(idle('').replace(/- Order the .*/, '- '));
  await expect(preview(page).getByText('No activities this week. Status: Ongoing.', { exact: true })).toBeAttached();

  /* a sub-list would lose its levels in a paragraph */
  await editor(page).fill(idle('    - Connector\n'));
  await expect(preview(page).getByText('Connector')).toBeAttached();
  expect((await inspectHtml(page, (await downloadEml(page)).html, gamma)).items).toBe(1);
});

test('black text stays readable on every fill of every theme', async ({ page }) => {
  await openWith(page, { ...FILES, '2026-W50.md': `${REPORT}\n## Gamma docs - 0 days\n` });
  await expect(preview(page).getByText('Weekly meeting')).toBeVisible();
  const emails = await page.evaluate(async () => {
    const out = {};
    for (const theme of Object.keys(EMAIL_THEMES)) {
      applySettings({ theme });
      out[theme] = (await renderEmail(parseReport(document.getElementById('editor').value))).html;
    }
    return out;
  });
  for (const html of Object.values(emails)) {
    const fills = [...new Set([...html.matchAll(/bgcolor="#([0-9a-f]{6})"/gi)].map(m => m[1]))];
    expect(fills.length).toBeGreaterThan(4);
    for (const fill of fills) {
      const [r, g, b] = fill.match(/../g).map(h => parseInt(h, 16) / 255)
        .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      const contrast = (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05) / 0.05;
      expect(contrast, `#${fill}`).toBeGreaterThan(12);
    }
  }
});

test('preview warnings stay out of both outputs', async ({ page }) => {
  await openWith(page, {
    ...FILES,
    '2026-W50.md': REPORT.replace('## Others - 1 day', '## Others - 0 days'),
  });
  await expect(preview(page).getByText(/Total is 4 days, expected 5 days/)).toBeVisible();
  await copyEmail(page);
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
  await expect(page.locator('#btotal')).toHaveText('10 of 10 days');
  await expect(preview(page).getByText('Weekly meeting')).toBeVisible();
  await expect(preview(page).getByText(/Total is/)).toHaveCount(0);
  await expect(preview(page).getByText('30 November to 13 December 2026')).toBeVisible();
});

test('the board and the Email expect the same Days', async ({ page }) => {
  await openWith(page, FILES);
  await expect(preview(page).getByText('Weekly meeting')).toBeVisible();
  await page.locator('#bfold').click();
  await page.locator('.bcol[data-date="2026-12-07"] select').selectOption('240');
  await expect(page.locator('#btotal')).toHaveText('5 of 4.5 days');
  await expect(preview(page).getByText(/Total is 5 days, expected 4.5 days/)).toHaveCount(1);

  await showText(page);
  await editor(page).fill(REPORT.replace('week: 50', 'week: 50\ndays: 4'));
  await expect(page.locator('#btotal')).toHaveText('5 of 4 days');
  await expect(preview(page).getByText(/Frontmatter days: 4/)).toHaveCount(1);

  /* 0 in Settings turns it off */
  await editor(page).fill(REPORT);
  await boardMenu(page, 'Settings');
  await page.locator('#set-weekdays').fill('0');
  await page.locator('#set-form button[type=submit]').click();
  await expect(page.locator('#btotal')).toHaveText('5 days');
  await expect(preview(page).getByText(/Total is|Frontmatter days/)).toHaveCount(0);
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
  await clickEml(page);
  await expect(page.locator('#status')).toHaveText(/^Not downloaded: /);
  expect(downloads).toBe(0);
});

test('an edit right before Copy email never yields a stale Email', async ({ page }) => {
  await openWith(page, FILES);
  await expect(preview(page).getByText('Weekly meeting')).toBeVisible();
  await setClipboard(page, 'nothing copied');
  await caretAfter(page, '- Weekly meeting');
  await page.keyboard.type('\n- Late addition');
  await copyEmail(page);
  const first = await clipboard(page);
  if (first.plain !== 'nothing copied') expect(first.html).toContain('Late addition');
  await expect(page.locator('#status')).toHaveText(/click Copy email again|^Copied/);
  await copyEmail(page);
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
  await reload(page);
  await expect(editor(page)).toHaveValue(/- Reviewed a design/);
});

/* ------------------------------------------- nothing leaves unseen */

const status = page => page.locator('#status');

test('a code block shown inside a longer one hides no Project', async ({ page }) => {
  const sample = '````markdown\n```c\n## Not a Project - 5 days\n  int x;  \n```\n````';
  await openWith(page, {
    '2026-W50.md': `---\nweek: 50\n---\n\n## Alpha - 4 days\nThis week:\n- Wrote the guide\n\n${sample}\n\n## Beta - ~1 day\n- Parser\n`,
  });
  expect(await strip(page)).toEqual([['Alpha', '4'], ['Beta', '1']]);
  await copyEmail(page);
  await expect(status(page)).toHaveText(/^Not copied: Beta/);
  await showText(page);
  await page.click('#toolbar [data-act="tidy"]');
  await expect(status(page)).toHaveText(/^(Tidied|Already tidy|Saved)/);
  await expect(editor(page)).toHaveValue(new RegExp(`\\n\\n${sample.replace(/[#`]/g, '\\$&')}\\n\\n## Beta`));
});

test('three backticks on a line with more are no code block', async ({ page }) => {
  await openWith(page, {
    '2026-W50.md': '---\nweek: 50\n---\n\n## Alpha - 4 days\n```make all```\n- Built\n\n## Beta - ~1 day\n- Parser\n',
  });
  expect(await strip(page)).toEqual([['Alpha', '4'], ['Beta', '1']]);
});

test('frontmatter that is not closed hides no Project', async ({ page }) => {
  const text = '---\nweek: 50\n\n## First - ~1 day\n- Adjust bias\n\n---\n\n## Second - 4 days\n- Retest\n';
  await openWith(page, { '2026-W50.md': text });
  expect(await strip(page)).toEqual([['First', '1'], ['Second', '4']]);
  await copyEmail(page);
  await expect(status(page)).toHaveText('Not copied: the frontmatter is not closed: put --- in a line of its own after it');
  await expect(preview(page).locator('body')).toContainText('Adjust bias');
  await showText(page);
  await page.click('#toolbar [data-act="tidy"]');
  await expect(editor(page)).toHaveValue(/^---\nweek: 50\n\n## First - ~1 day\n\n- Adjust bias\n/);
});

test('an image that changed or is gone is not sent as it was', async ({ page }) => {
  await openWith(page, { '2026-W50.md': REPORT, 'images/plot.png': PNG });
  await expect(preview(page).locator('img')).toHaveCount(1);
  const other = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 7, height: 7 });
    canvas.getContext('2d').fillRect(0, 0, 7, 7);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await writeStored(page, { 'images/plot.png': Buffer.from(other, 'base64') });
  await copyEmail(page);
  await expect(status(page)).toHaveText('Updated: click Copy email again');
  await copyEmail(page);
  await expect(status(page)).toHaveText(/^Copied/);
  expect((await clipboard(page)).html).toContain(other);

  await showText(page);
  await page.click('#image');
  page.once('dialog', d => d.accept());
  await page.click('.imgdel');
  await expect(page.locator('#imggrid')).toContainText('no images yet');
  await page.click('#img-close');
  await expect(preview(page).locator('body')).toContainText('[missing image: images/plot.png]');
  await setClipboard(page, 'nothing copied yet');
  await copyEmail(page);
  await expect.poll(async () => (await clipboard(page)).html).toContain('missing image');
  expect((await clipboard(page)).html).not.toContain(other);
  expect((await downloadEml(page)).images).toHaveLength(0);
});
