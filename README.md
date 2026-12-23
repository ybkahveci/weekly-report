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
   visit" it opens straight away). In an empty folder the first Report is
   one click away.
2. The board shows the week by the hour, with what your commits, agent
   sessions and Capture entries say about each day. **Place N things** asks
   where the rest belongs, one question per repo; the answer holds for
   later weeks.
3. Correct what is wrong and fill what is empty: drag a block to its hours,
   or click an empty hour and type what it was. For work that left no
   trace, look through your calendar, sent mail and chats for those dates
   in their own applications. The editor reads none of them and keeps
   nothing from them.
4. **Yes, that was my week** confirms the Days of every Project. Then the
   text: write under **This week**, or put records in and reword them,
   with the Email beside it. An AI agent can suggest wording
   ([Agent prompt](#agent-prompt)).
5. **Copy email** (Ctrl+Shift+C) and paste into your mail compose window.
   Check it there and send.

**Storage…**, in the menu at the top right, opens another folder, imports a folder or `.zip` into this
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
capture @alpha 14:00-15:30 range test
```

`bin/capture` appends `YYYY-MM-DD` and your text to `capture.txt` in the
Reports folder, so folder sync carries it with the Reports, and prints the
line. Only the outcome is required. An `@project` hint is optional, and so
is the time, as a rough duration (`30m`, `3h`) or as the hours of one day
(`14:00-15:30`); without either it is unknown, not zero. `-d` takes the day
the work happened (`2026-12-18`, `yesterday`, `last fri`; never a future
day). Put `bin/` on your `PATH` or link the script into `~/.local/bin`. Fix
mistakes on [the week board](#the-week-board) or in the file by hand. The week
board adds entries to the same file, with the mouse or with its timer.

Each machine names its Reports folder in one setting file,
`~/.config/weekly-report/config` (or under `$XDG_CONFIG_HOME`), one
`key = value` per line; `#` starts a comment, on its own line or after a
space:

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

- your own commits (repo, local date and time, short hash and subject,
  nothing more) from every local branch of the repos in the work directory,
  by each repo's `user.email`. Each directory there is one source holding
  all the repos in it, three levels deep at most, and gets the name its
  sessions get. Copies of a commit in clones, worktrees and rebased
  branches count once;
- your Claude Code, omp and pi sessions (tool, repo, the local dates and
  quarter hours you wrote in it and your first message on one line, past
  any setup command such as `/clear`, nothing more). Subagent and
  `claude -p` runs are left out: a script or another agent wrote those
  prompts.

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
run missed while the machine was off. Installing again replaces it. A
helper installed before the board had hours writes none: until you install it
again, its commits and sessions show above the hours of their day.

It reads the same setting file as `capture`; two more keys apply:

```ini
# where the repos live (the default)
work = ~/work
# sources never read, as sources names them
off = secret-project, pi
```

## The week board

**The week.** Each day shows its work at the hours it was done. Solid
blocks are entries with their hours. Pale ones with `≈` are stretches in
which your commits and sessions follow one another, with a dot for each.
Striped blocks have no Project yet. What has no hours stands above them: an
entry with a duration only, leave, time you set, and what a Project gets of
the rest of the day.

- Click an empty hour, or drag over several, and type what it was. The form
  takes the notation of `capture` and offers what you wrote before. Enter
  keeps it, and so does a click elsewhere; Escape drops it. The entry goes to
  `capture.txt` and into the Report as a bullet.
- Drag an entry to move it to another hour or day, its edges to change when
  it began or ended, and with Alt to copy it. Dropped on a Project below it
  goes there. Click it to change its words, or to remove it.
- An estimate becomes an entry with the `+` on it, or once you have named it
  in the form. The `+ ≈` at the top of a day keeps all of that day's
  estimates at the hours they show.
- Choose a block above the hours and press `+` / `-` for a quarter hour more
  or less. Time you set is kept when new records arrive. Drag it onto a
  Project below to give that one the day's records.
- The figure beside a day is what you recorded or set, and the one after it
  how long you worked that day. Weekend work without a duration asks how long
  it was, and does not count until you say.
- **8h empty** at the top of a day takes work whose hours do not matter, as
  in `1h planning meeting`. Click it on several days to answer for all of
  them. Enter puts it under Others, or under the Project an `@hint` names; a
  click on a Project puts it there.
- The same place takes leave: Annual leave, Sick leave or any kind you
  named before, also for days still to come. Leave counts under Others,
  or under the Project you choose once, so the Report still adds up to
  the working days, and it writes its line there.

**The timer.** Type what you are working on at the top and press Enter, or
press `s` and say it later. Stopped, it becomes an entry with its hours;
until then it counts nowhere. It can count from earlier when you start it
late, asks when the work ended if it ran overnight, and Undo of a stop lets
it run on unless another one has started since. It is kept in
`.weekly-report/timer.json`, so it runs on when you close the tab or move to
another machine that shares the folder.

**The Projects.** The strip shows each Project's Days and what they rest
on. Click a figure to type your own, a Project to see its text and
records; its `⋯` renames, moves or removes it. A typed figure stays as
typed, with the estimate beside it when they differ. After confirming,
changing the time of a day or moving its records puts only the Projects
it touches up for confirmation again. Records without a Project and unanswered time are
named before you confirm, and never block it.

**The text.** This week, Status and Upcoming are fields; text that does
not split that way shows whole, in one field. **Markdown** is the same
text as it is in the file. Nothing is rewritten unless you type in it.
**Put in** adds a record to This week as a bullet to reword, and the
record stays marked as used.

**Undo** (Ctrl+Z, or `u`) goes back through everything done to the open
Report, time and text alike; Ctrl+Y goes forward. `?` lists all keys: the
whole loop works without a mouse.

### Where records come from

New week reads the records once when it creates the Draft; after that only
**Refresh the records**, in the menu, reads them. So a backdated entry
reaches its Report on the next Refresh, never just by opening it. When a
Refresh would add records, the editor says so and reads nothing until you
ask.

- A Capture entry's `@hint` is matched ignoring case, spaces, `-` and
  `_`: an exact Project name or a History alias first, then a prefix of
  exactly one Project. Competing matches are never guessed, and an entry
  without a hint is never credited to anything: it asks for its Project.
- Commits and sessions follow their repo or working directory. Where you
  said it belongs is kept for every Report; a record or a day moved
  elsewhere is an exception in this Report only. **Not for the Report**
  leaves the repo or directory out of this Report, with what is recorded
  there later; the next Report asks again.
- A record's menu marks it as the same work as another of that day, so
  the two count once, or leaves it out of this Report.
- **Records read …** under the board tells when the Capture file changed
  and when each machine wrote its summary, with each source's records in
  the period. A source the helper could not read never reads as one
  without records; a summary more than two hours old means its helper is
  apparently not running; dates before a summary's 30-day window are
  completed by hand.
- When the Capture file or a machine's summary goes missing, or a source
  turns unreadable, its last records stay, and the same place says as of
  when.
- A Capture line without a readable date is shown there for you to fix in
  the file.

### How Days are estimated

Each date's recorded and set time is reserved first, and the rest of the
day is shared equally among the Projects with work without a duration;
days without records get nothing. Commits and sessions during an entry of
the same Project, or within 20 minutes of it, are part of that entry and
get no share of their own. The length of a pale block is only when the work
was; it does not change the share. A weekday has eight hours unless you
change it, and a weekend day none. The Report's figures are rounded once,
to quarter days. An estimate is written as Proposed Days (`~N`) and
follows the records until you confirm it; Confirmed Days are never
rewritten by a Refresh.

The records, the estimates and your decisions live in
`.weekly-report/snapshots/<Report>.json`, and where repos belong, with
each Project's color, in `.weekly-report/associations.json`, never in the
Report. Decisions synced from another machine appear when you come back to
the tab. Renaming a Report carries its snapshot, and the Storage `.zip`
export and import include `.weekly-report/`.

## Backlog

Work planned for later waits in the Backlog, so Upcoming holds only what
your readers should expect next. Under the Upcoming field of the chosen
Project a folded line shows how many entries wait; open it (`b`) and write
as in any other field. Lines with others nested under them are headings and
do not count. Your readers never see it: the Email is drawn from the Report
alone.

The arrow beside a line puts it off from Upcoming into the Backlog or moves
it up again; `Alt+Enter` does it for the line with the caret. A line takes
along what is nested under it and goes under the same heading on the other
side. The check mark (`Ctrl+Enter`) is for a line that is finished: it becomes
a This week bullet for you to reword, and marks no record. A line you give up
you delete like any text.

It is kept in `backlog.md` in the Reports folder, a `## Project` heading with
its bullets under it, for any Project you like (see
[`REPORT-FORMAT.md`](REPORT-FORMAT.md#backlog)). Edit the file by hand
whenever you want, or paste sections of an old Report into it to start: the
editor reads it again before it writes and when you come back to the tab,
and changes only the Project you write in. When the same Project's text
changed in both places, you choose which one stays.

Planned work outlasts its Project. Removing one moves its Upcoming to the
Backlog, renaming one renames its heading there, and the `+` beside the
Projects offers those that have entries but are not in the Report. New week
adds none by itself.

The Backlog shows in the newest Report only; older ones leave it alone, so
removing a Project there loses its Upcoming, and asks you first.

## Agent prompt

Optional; the weekly loop works without it. **Agent prompt…** in the
menu builds instructions for the open Report, to paste into an
AI agent and model of your choice on this machine. The editor builds it
offline and calls no AI itself. It carries:

- the Report's name, Reporting period and Projects;
- the Evidence as of the last Refresh with your decisions, without the
  records you left out;
- the text of `REPORT-FORMAT.md` from the same release as the editor.

It holds no locations: the agent takes the Reports folder and the sources
from this machine's setting file and the helper's `sources`, and a source
turned off there is closed to it too. It never asks for calendar, mail or
chat. For the newest Report the agent may read `backlog.md`, which the
instructions call your private list: they hold none of its entries.

The agent only adds bullets to the Report, for you to keep or remove in
the editor. It leaves existing lines, headings and Days alone, copies nothing
from the Backlog, and leaves out of Upcoming what waits there already. It
replies with what it would delete or rewrite, the records under no Project,
the Backlog entries that look finished with the record that suggests it, and
what is left for you to do.

## Deploy

The repo must be public for free GitHub Pages; `weekly-reports/` is
git-ignored so report content is never committed.

GitHub Actions publishes the editor: every push to `main` stages `docs/`
with `scripts/stage.sh`, which stamps the staged copy with the commit ID
(the list of shortcuts shows its first seven digits), runs the tests against that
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
by hand, without sending it. Outlook on the web may drop text colors and
sizes on paste, so the Email has to read well in plain black text too.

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
- Images are shown up to 600 px wide, narrower inside Status and Upcoming,
  but embedded at up to 1200, so they stay sharp on high-DPI screens;
  anything already under 1200 px goes in untouched. That costs email size:
  the preview warns past ~95 KB, where Gmail starts clipping. The file in
  `images/` is always the untouched original.

## Settings

Name, greeting, signature, subject template (`{week}`, `{year}`, `{name}`),
To/Cc for the `.eml` download, section names, email color theme, density,
and working days per week. Stored as `.weekly-report.json` next to the
reports, so they sync with the folder.

## History

**History**, in the menu, aggregates every report in the folder: a weekly
stacked chart of days per project (click a column to open that report),
days per project (totals, share, meter) and a chronological timeline of
each project's *This week* entries, useful for quarterly summaries and
appraisals. Filter by year or quarter (from `YYYY-Www.md` file names),
search all reports, download the days as CSV, or **Copy summary** for a
per-project write-up of the period. Click a project row to see its
timeline; Esc closes.

Project identity ignores case and extra whitespace. A project renamed on
the week board stays one project; for one renamed elsewhere, select it
and use **Same project as… → Merge**. Mappings are
stored in `.project-aliases.json` next to the reports (so they sync
through git). Projects without This week/Status/Upcoming labels (like
Others) show their whole content in the timeline.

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

## Weeks and files

The arrows beside the week's name step through the Reports, and the name
opens the list of all weeks: every Report with its dates, the Missing
weeks, and the files that are no Report, each with the reason. **Create**
starts a Missing week, **Leave** marks it as not worked, in `leave.txt`
(see `REPORT-FORMAT.md`). **Rename this file…** can combine weeks into one
Report; a Report of several weeks shows one week of it at a time.

**New week…** and **Create** are the only ways to create a Report, and
need no terminal, AI or network. New week suggests the previous ISO week
from Monday to Wednesday and the current one from Thursday on, shows the
dates, and lets you pick another week. Missing weeks, the weeks among the
8 before the suggested one that no Report covers and that are not Leave
weeks, come first, the oldest selected. A week belongs to at most one
Report: if the selected week is already covered, it shows the covering
Report (**Open existing**) and creates nothing. The Draft starts from the
nearest Report that ends before the new period (not the latest file name):
Projects, subtitles, *Status* and *Upcoming* carry over, while the
period's work, Days (`_`, unfilled) and productivity start empty.

The Markdown view has a toolbar (bold, italic, underline, lists, link,
code, image, new project), colors the Report's structure and switches
between a monospace and a proportional font (Mono/Sans). **Tidy** gives
the whole Report one layout: blank lines around headings and labels, `-`
bullets, four-space nesting, label names as in Settings; Ctrl+Z undoes it.
The Email preview lists writing checks above the Email: repeated words,
empty bullets, and Projects whose Days disagree with their *This week*
items. An Upcoming without text is left out of the Email.

When the open Report changes on disk (folder sync from another machine,
or lines an agent added from the Agent prompt), the editor notices when
you come back to the tab, before every save and before **Copy email** or
**.eml**. Without unsaved edits it reloads in place ("Updated from
disk"). If you and the file changed it differently, autosave pauses and
the disk version appears read-only beside yours: copy across what you
want, then **Use disk** or **Save my text**. A file that cannot be read
pauses writes and keeps your text; **Retry** once it is back. Export
stops after a reload so you can review first.

**Copy email** puts the rendered HTML on the clipboard with images
embedded; the compose window converts them to proper inline attachments on
paste. When it refuses, it leads to the first Project whose Days are not
confirmed. Beside the Email, **Subject** copies the subject line. **.eml**
downloads the email with To/Cc/Subject filled in and images as inline
attachments; classic Outlook opens it as a ready draft. Send one to
yourself first to sanity-check rendering in your client.
