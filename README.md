# weekly-report

Editor that turns a Markdown weekly report into Outlook-safe HTML email.

**https://ybkahveci.github.io/weekly-report/**

Open it in Chrome or Edge, which can open a folder on disk: nothing to
install or sign up for.
Everything runs in the browser (marked + highlight.js, vendored), so no
report content ever leaves your machine. It is installable and works
offline.

## Weekly loop

1. Open your Reports folder in Chrome or Edge, the browsers that can open a
   folder on disk (the browser remembers it; with Chrome's "allow on every
   visit" it opens straight away).
2. Optionally, recall Off-repo work you did not capture: the Report picker
   shows the period's dates, so look through your calendar, sent mail and
   chats for those dates in their own applications, and `capture` any
   outcome you missed with `-d` for the day it happened. The editor reads
   none of them and keeps nothing from them.
3. Review the Report on the left and the Email preview on the right;
   **Evidence** (Ctrl+Shift+E) shows the week's evidence in the preview's
   place, and its **Agent prompt…** lets an AI agent suggest wording.
4. Click **Copy email** (Ctrl+Shift+C) and paste into your mail compose
   window.
5. Check it there and send.

**Storage…** opens another folder, imports a folder or `.zip` into this
one, and exports everything as a `.zip`, as a backup or to move it all.
Reports an older version kept in the browser's own storage are offered
once for copying into the folder; nothing there is overwritten or deleted.

## Capture

Off-repo work (lab time, meetings, reviews) leaves no trace in commits or
agent sessions. At the next terminal after doing it, record one line per
outcome:

```sh
capture fixed the bench rig
capture -d "last fri" @alpha 3h bench test of the receiver
```

`bin/capture` appends `YYYY-MM-DD` and your text to `capture.txt` in the
Reports folder, so folder sync carries it with the Reports, and prints the
line. Only the outcome is required; an `@project` hint and a rough
duration (`30m`, `3h`) are optional, and no duration means unknown, not
zero. `-d` takes the day the work happened (`2026-12-18`, `yesterday`,
`last fri`; never a future day). Put `bin/` on your `PATH` or link the
script into `~/.local/bin`. Fix mistakes in the file by hand.

Each machine names its Reports folder in one setting file,
`~/.config/weekly-report/config` (or under `$XDG_CONFIG_HOME`), one
`key = value` per line, `#` for comments:

```ini
reports = ~/OneDrive/Documents/weekly-reports
```

Without it `capture` refuses and records nothing. A `capture.txt` kept
beside the Reports folder by an older version moves into it by hand.

## Evidence helper

Optional, once per machine: Settings offers `weekly-evidence.py` for
download, from the same release as the editor. It needs Python 3.11 and
`git`, nothing else. Each run writes this machine's summary to
`.weekly-report/evidence/<hostname>.json` in the Reports folder, covering
the last 30 days:

- your own commits (repo, local date, short hash and subject, nothing
  more) from every local branch of the repos in the work directory, by
  each repo's `user.email`. Each directory there is one source holding
  all the repos in it, three levels deep at most, and gets the name its
  sessions get. Copies of a commit in clones, worktrees and rebased
  branches count once;
- your Claude Code, omp and pi sessions (tool, repo, the local dates you
  wrote in it and your first message on one line, past any setup command
  such as `/clear`, nothing more). Subagent and `claude -p` runs are left
  out: a script or another agent wrote those prompts.

A source it cannot read, or can read only in part, is listed as unreadable
with the reason, never as an idle one. Each machine writes only its own
file, and each run rewrites it from scratch.

```sh
python3 weekly-evidence.py install    # hourly and at login, from now on
python3 weekly-evidence.py            # write the summary now
python3 weekly-evidence.py sources    # what it reads, where, and what is off
python3 weekly-evidence.py uninstall  # stop; written summaries stay
```

`install` copies the helper to `~/.local/share/weekly-report/`, so the
download can go, and sets up a systemd user timer that also catches up a
run missed while the machine was off. Installing again replaces it.

It reads the same setting file as `capture`; two more keys apply:

```ini
work = ~/work                 # where the repos live (the default)
off = secret-project, pi      # sources never read, as sources names them
```

## Evidence in the Draft

**Evidence** shows the Capture entries, commits and sessions of the
Report's period under its Projects, by the local date the work happened.
New week reads them once when it creates the Draft; after that only
**Refresh** reads them, so a backdated entry reaches its Report on the
next Refresh, never just by opening it.

With the caret in a Project, or its name clicked in the sidebar, the
pane shows that Project alone: one line per date with its share and how
the date was split (`Beta · Tue · 3h · remaining 6h split between Beta
and Gamma`), the records behind it and why they belong, and how rounding
gave the figure (`9h = 1.13 days → ~1.25`). With the caret on a This
week item, the records linked to it are highlighted. A Confirmed figure
is only compared; only a plain zero that the Evidence contradicts warns.
The sidebar adds each proposal's unrounded estimate and the unassigned
records and hours. Clicking its total shows the whole Report by date:
hours per Project, dates without evidence marked `empty`, and the
unassigned records to resolve.

- A Capture entry's `@hint` is matched ignoring case, spaces, `-` and
  `_`: an exact Project name or a History alias first, then a hint you
  asked to remember, then a prefix of exactly one Project. Competing
  matches are never guessed, and an entry without a hint is never
  credited to anything: it waits under **Unassigned**.
- Commits and sessions go under a Project only by a repo association
  you asked to remember. A repo's name merely suggests a candidate.
- Assigning a record, linking it to a This week item, marking two records
  of a date as the same work and ignoring a record apply to this Report
  only; **Remember** turns an assignment into an association for every
  Report. Linking an unassigned record to an item also assigns it to the
  item's Project. Records new since the last Refresh are highlighted.
- A Capture entry linked to no item is marked `not in Report`: an
  outcome you noted that the Report does not mention yet. Commits and
  sessions are never marked, as they are only the means.
- Refresh shows when the Capture file changed and when each machine
  wrote its summary, with each source's records in the period. A source
  the helper could not read never reads as one without records; a
  summary more than two hours old means its helper is apparently not
  running; dates before a summary's 30-day window are completed by hand.
- When the Capture file or a machine's summary goes missing, or a source
  turns unreadable, its last records stay, marked with when they were
  last available. Unassigned records warn on export but never block it.
- A Capture line without a readable date is shown for you to fix in the
  file.

New week and Refresh also propose Days (`~N`) for every Project whose
figure is still unfilled or still shows the last proposal; Confirmed Days
and figures you edited are never rewritten. Each date's recorded
durations are reserved first, and the rest of the date's working time
is shared equally among the Projects with work without a duration; dates
without evidence get nothing. A weekday has eight hours and a weekend
day none, unless the whole-Report view gives the date a short day, time
off or weekend hours. The Report's figures are rounded once, to quarter
days. The sidebar says why a proposal needs review (thin evidence, more
than a day recorded, uncounted weekend work, real work rounded to zero,
stale evidence), and **Accept unflagged proposals** confirms only those
with no warning whose heading still shows the proposal.

Every decision in the pane re-estimates the untouched proposals at once,
without reading new evidence, and the sidebar shows each figure it
changed (`changed: ~1 → ~0.75`), including those that Report-wide
rounding moved. A proposal you edited keeps your figure and is flagged
with the new estimate (`your proposal differs: ~1.5 → ~0.75`). The
pane's **Undo** takes back the last decision and the proposals it moved.

The records, proposals and decisions live in
`.weekly-report/snapshots/<Report>.json` and the remembered associations
in `.weekly-report/associations.json`, never in the Report. Reopening a
Report shows its pane as of the last Refresh at once, after the helper's
window has moved on too, and knows which figures still show their
proposal. When a Refresh would add records, the editor says there is new
Evidence and reads nothing in until you refresh. Decisions synced from
another machine appear when you come back to the tab. Renaming a Report carries its snapshot, and the Storage `.zip`
export and import include `.weekly-report/`.

## Agent prompt

Optional; the weekly loop works without it. **Agent prompt…** in the
Evidence pane builds instructions for the open Report, to paste into an
AI agent and model of your choice on this machine. The editor builds it
offline and calls no AI itself. It carries:

- the Report's name, Reporting period and Projects;
- the Evidence as of the last Refresh with your decisions, without the
  records you ignored;
- the text of `REPORT-FORMAT.md` from the same release as the editor.

It holds no locations: the agent takes the Reports folder and the sources
from this machine's setting file and the helper's `sources`, and a source
turned off there is closed to it too. It never asks for calendar, mail or
chat.

The agent only adds bullets to the Report, for you to keep or remove in
the editor. It leaves existing lines, headings and Days alone, and replies
with what it would delete or rewrite, the records under no Project and
what is left for you to do.

## Deploy

The repo must be public for free GitHub Pages; `weekly-reports/` is
git-ignored so report content is never committed.

GitHub Actions publishes the editor: every push to `main` stages `docs/`
with `scripts/stage.sh`, which stamps the staged copy with the commit ID
(the header shows its first seven digits), runs the tests against that
package and deploys it only if they pass and the commit is still the tip
of `main`. Pull requests run the same tests without deploying. There is no
version number to bump by hand.

One-time setup: Settings → Pages → Build and deployment → Source:
**GitHub Actions**. Until then Pages serves `docs/` unstamped from `main`,
which works but caches nothing for offline use and has no Agent prompt.

The service worker keeps each release complete in its own cache: an
interrupted update leaves the previous release working offline, an open
Draft is never reloaded, and a new release takes over on the next normal
open or reload.

## Tests

One Playwright suite drives the real editor in Chromium, using invented
Reports only. It runs on every pull request and push to `main`; locally:

```sh
npm ci
npx playwright install chromium
npm test
```

`npm test` stages the current commit into `_site/` first and tests that
package, as a release would.

Chromium does not prove Outlook rendering: when Outlook-specific
formatting changes, paste the test Email into Outlook and open its `.eml`
by hand, without sending it.

## Report format

[`REPORT-FORMAT.md`](REPORT-FORMAT.md) defines saved Reports: file names,
frontmatter, Project headings, section labels and the Days states
(`_` unfilled, `?` unknown, `~N` proposed, `N` confirmed), with
[examples](REPORT-FORMAT.md#examples). **Copy email** and **.eml** wait
until every Project has Confirmed Days.

Writing in the editor:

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

The outline sidebar lists projects in order with their Days and a live
total, and counts the Projects still waiting for Confirmed Days. A row
that needs attention says why. **Accept** confirms a proposal as shown;
hovering a row shows − / + (a quarter day, and the new value is
confirmed) and arrows to move it (also Alt+Up/Down inside the editor);
clicking a figure lets you type one; **Set selected to 0** confirms zero
for the unfilled Projects you tick. When **Copy email** or **.eml** refuses,
the editor jumps to the first outstanding Project and **Next** walks the
rest. Clicking a name jumps to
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

**New week** is the only way to create a Report, and needs no terminal,
AI or network. It creates one week at a time. It suggests the previous ISO
week from Monday to Wednesday and the current one from Thursday on, shows
the dates, and lets you pick another week. Missing weeks, the weeks among
the 8 before the suggested one that no Report covers and that are not
Leave weeks, come first: the button counts them (`New week · 2 missing`)
and the dialog lists them and selects the oldest. **Leave** marks the
selected week as not worked, in `leave.txt` (see `REPORT-FORMAT.md`), and
**Unmark** takes the mark back. A week belongs to at most one Report: if the selected
week is already covered, it shows the covering Report (**Open existing**)
and creates nothing. Rename can still combine weeks into one Report. The Draft
starts from the nearest Report that ends before the new period (not the
latest file name): Projects, subtitles, *Status* and *Upcoming* carry
over, while the period's work, Days (`_`, unfilled) and productivity start
empty.

When the open Report changes on disk (folder sync from another machine,
or lines an agent added from the Agent prompt), the editor notices when
you come back to the tab, before every save and before **Copy email** or
**.eml**. Without unsaved edits it reloads in place ("Updated from
disk"). If you and the file changed it differently, autosave pauses and
the disk version appears read-only beside yours: copy across what you
want, then **Use disk** or **Save my text**. A file that cannot be read
pauses writes and keeps your text; **Retry** once it is back. Export
stops after a reload so you can review first.

**Copy email** (Ctrl+Shift+C) puts the rendered HTML on the clipboard with
images embedded; the compose window converts them to proper inline
attachments on paste. **Subject** copies the subject line. **.eml**
downloads the email with To/Cc/Subject filled in and images as inline
attachments; classic Outlook opens it as a ready draft. Send one to
yourself first to sanity-check rendering in your client.
