# weekly-report

Editor that turns a Markdown weekly report into Outlook-safe HTML email.

**https://ybkahveci.github.io/weekly-report/**

Open it in any current browser: nothing to install or sign up for.
Everything runs in the browser (marked + highlight.js, vendored), so no
report content ever leaves your machine. It is installable and works
offline.

## Weekly loop

1. Open your Reports folder. In Chrome or Edge, pick the folder on disk
   (the browser remembers it; with Chrome's "allow on every visit" it
   opens straight away). Elsewhere, choose browser storage.
2. Review the Report on the left and the Email preview on the right.
3. Click **Copy email** (Ctrl+Shift+C) and paste into your mail compose
   window.
4. Check it there and send.

**Storage…** switches between a folder and browser storage, imports a
folder or `.zip`, and exports everything as a `.zip` (the backup for
browser storage, which lives in that one browser only).

## Deploy

The repo must be public for free GitHub Pages; `weekly-reports/` is
git-ignored so report content is never committed.

On GitHub: Settings → Pages → Deploy from a branch → `main`, folder
`/docs`. The app appears at `https://<user>.github.io/weekly-report/`.

Bump the `?v=` on the script tags in `docs/index.html` together with
`APP_VERSION` in `docs/app.js` on every change so Pages never serves a stale
script.

## Tests

One Playwright suite drives the real editor in Chromium, using invented
Reports only. It runs on every pull request and push to `main`; locally:

```sh
npm ci
npx playwright install chromium
npm test
```

Chromium does not prove Outlook rendering: when Outlook-specific
formatting changes, paste the test Email into Outlook and open its `.eml`
by hand, without sending it.

## Report format

One `.md` file per report in `weekly-reports/`:

```markdown
---
week: 33
productivity: high
---

## Project name - 2 days
> optional subtitle

This week:
- what happened
    - a detail underneath
        - and one level deeper

Status:
- Ongoing

Upcoming:
- what comes next

## Others - 0.5 days
- Weekly meeting
```

- ` - N days` ends each `##` heading (an em or en dash works too); the
  total is summed automatically.
  An optional `days:` in the frontmatter is checked against the sum;
  without it the editor checks against the working days per week
  from Settings (default 5).
- `productivity:` is free text; the row is omitted when empty.
- `This week:` / `Status:` / `Upcoming:` labels are styled automatically.
  Settings can rename them; the English names keep
  working, so older reports stay valid.
- Bullets nest three levels: • then ◦ then ▪ (numbers go 1. then a. then i.).
  Press Tab to make a sub-bullet, Shift+Tab to come back out; Enter on an
  empty sub-bullet also steps out one level. Indent by four spaces if you
  type it by hand.
- Emphasis: select a word and press Ctrl+B, Ctrl+I or Ctrl+U, which writes
  `**bold**`, `*italic*` and `<u>underline</u>`. Markdown has no underline
  syntax, so that one is a literal HTML tag; the editor passes it through
  and Outlook honors it. Pressing the same key again removes the marks.
- Paste or drag an image into the editor to attach it; fenced code blocks
  get inline syntax highlighting.
- Images are shown 600 px wide but embedded at up to 1200, so they stay sharp
  on high-DPI screens; anything already under 1200 px goes in untouched. That
  costs email size: the header warns past ~95 KB, where Gmail starts
  clipping. The file in `images/` is always the untouched original.

## Settings

Name, greeting, signature, subject template (`{week}`, `{year}`, `{name}`),
To/Cc for the `.eml` download, section names, email color theme, section
label style (tags, the default, or colored sections), density, and working
days per week. Stored as `.weekly-report.json` next to the
reports, so they sync with the folder.

## History

The **History** button aggregates every report in the folder: a weekly
stacked chart of days per project (click a column to open that report),
days per project (totals, share, meter) and a chronological timeline of
each project's *This week* entries, useful for quarterly summaries and
appraisals. Filter by year or quarter (from `YYYY-Www.md` file names),
search all reports, download the days as CSV, or **Copy summary** for a
per-project write-up of the period. Click a project row to see its
timeline; Esc closes.

Project identity ignores case and extra whitespace; for real renames,
select the project and use **Same project as… → Merge**; mappings are
stored in `.project-aliases.json` next to the reports (so they sync
through git). Projects without This week/Status/Upcoming labels (like
Others) show their whole content in the timeline. The pencil button
next to the file selector renames the current report file.

## Sync reports between machines

`weekly-reports/` is git-ignored here; make it its own repo pushed to a
**private** remote:

```sh
cd weekly-reports
git init -b main && git add . && git commit -m "import reports"
git remote add origin git@github.com:<you>/weekly-reports.git
git push -u origin main
```

On the other machine: clone it anywhere and point the web app at that
folder. Routine: `git pull --rebase` before writing, commit and push
after.

## Weekly workflow

The outline sidebar lists projects in order with their day counts and a
live total; hovering a project shows − / + (half a day) and arrows to
move it (also Alt+Up/Down inside the editor), clicking a name jumps to
it. The editor has a toolbar (bold, italic, underline, lists, link,
code, image, new project), continues bullet lists on Enter, indents with
Tab/Shift+Tab, bolds/italicizes/underlines with Ctrl+B/I/U, and keeps all
of it on the undo stack; press `?` (or the ? button) for the full
shortcut list.

The editor colors the report's structure (project headings, day counts,
section labels) and switches between a monospace and a proportional font
(Mono/Sans in the toolbar). **Tidy** gives the whole report one layout:
blank lines around headings and labels, `-` bullets, four-space nesting,
label names as in Settings; Ctrl+Z undoes it. The preview also lists
writing checks: repeated words, empty bullets, and projects whose day
count disagrees with their *This week* items.

**New week** scaffolds the next report from the latest one: projects and
subtitles carry over, *This week* starts as "No activities this week" in
every project (replace it where work happened), *Status* and *Upcoming*
are kept, day counts reset to 0.

**Copy email** (Ctrl+Shift+C) puts the rendered HTML on the clipboard with
images embedded; the compose window converts them to proper inline
attachments on paste. **Subject** copies the subject line. **.eml**
downloads the email with To/Cc/Subject filled in and images as inline
attachments; classic Outlook opens it as a ready draft. Send one to
yourself first to sanity-check rendering in your client.
