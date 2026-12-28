# weekly-report

Write your weekly report in Markdown and send it as Outlook-safe HTML
email.

**https://ybkahveci.github.io/weekly-report/**

Use Chrome or Edge: the editor works on a folder on your disk, and those
browsers can open one. There is nothing to install or sign up for.
Everything runs in the browser (marked and highlight.js are vendored), so
no report content leaves your machine. You can also install the page as an
app, and it works offline.

## Weekly loop

1. Open your Reports folder. The browser remembers it, and with Chrome's
   "allow on every visit" it opens straight away next time. In an empty
   folder, one click creates the first Report.
2. The board has a row for each Project you worked on in a day, with its
   time from your commits, agent sessions and Capture entries. **Place N
   things** lists the repos that have no Project yet. Pick a Project for
   each, or **Never track**; the answer is kept for later weeks.
3. Correct what is wrong and fill the gaps. Drag a block to its hours, or
   click an empty hour and type what you did. For work that left no trace,
   look through your calendar, sent mail and chats for those dates in their
   own applications. The editor reads none of them and stores nothing from
   them.
4. **Yes, that was my week** confirms the Days of every Project. Then do the
   text: write under **This week**, or put records in and reword them, with
   the Email beside it. An AI agent can suggest wording (see
   [Agent prompt](#agent-prompt)).
5. Press **Copy email** (Ctrl+Shift+C) and paste into your mail compose
   window. Check it there and send.

**Storage…**, in the menu at the top right, opens another folder, imports a
folder or `.zip` into this one, and exports everything as a `.zip` for a
backup or a move. If an older version left Reports in the browser's own
storage, the editor offers once to copy them into the folder. It overwrites
and deletes nothing when it does.

## Capture

Off-repo work (lab time, meetings, reviews) leaves no trace in commits or
agent sessions. The next time you are at a terminal, record it with one line
per outcome:

```sh
capture fixed the bench rig
capture -d "last fri" @alpha 3h bench test of the receiver
capture @alpha 14:00-15:30 range test
```

`bin/capture` appends `YYYY-MM-DD` and your text to `capture.txt` in the
Reports folder and prints the line. Folder sync carries the file along with
the Reports.

Only the outcome is required. You can add an `@project` hint, and the time
as a rough duration (`30m`, `3h`) or as the hours of one day
(`14:00-15:30`). An entry without either has unknown time, not zero. `-d`
takes the day the work happened, such as `2026-12-18`, `yesterday` or
`last fri`, and refuses a day in the future.

To install it, put `bin/` on your `PATH` or link the script into
`~/.local/bin`. Fix mistakes on [the week board](#the-week-board) or in the
file by hand. What you enter or time on the board goes into the same file.

Each machine names its Reports folder in one setting file,
`~/.config/weekly-report/config` (or under `$XDG_CONFIG_HOME`), with one
`key = value` per line. `#` starts a comment, on its own line or after a
space:

```ini
reports = ~/OneDrive/Documents/weekly-reports
```

Without this setting `capture` refuses and records nothing. If an older
version kept a `capture.txt` beside the Reports folder, move it into the
folder by hand.

## Evidence helper

The helper brings your commits and agent sessions to the board. It is
optional, and you set it up once per machine: download `weekly-evidence.py`
from Settings, which has the one from the same release as the editor. It
needs only Python 3.11 or newer and `git`.

Each run writes a summary of this machine's last 30 days to
`.weekly-report/evidence/<hostname>.json` in the Reports folder. The summary
has:

- your own commits, each with only its repo, local date and time, short hash
  and subject. They come from every local branch of the repos in the work
  directory, matched by each repo's `user.email`. Each directory there is
  one source with all the repos in it, three levels deep at most, and has
  the same name as its sessions. Copies of a commit in clones, worktrees and
  rebased branches count once.
- your Claude Code, omp and pi sessions, each with only its tool, its repo,
  the local dates and quarter hours you wrote in it, your first message on
  one line, and its title. Setup commands such as `/clear` do not count as
  the first message. The title is the one Claude Code or omp gave the session,
  or your own name for it. A session that has none and began with a word or
  two, such as "hi", gets your first longer message instead. Subagent, `claude -p` and `omp -p` runs are left out, because a
  script or another agent wrote those prompts. Sessions in a temporary
  directory such as `/tmp` are left out too, unless your work directory is
  in there.

A source the helper cannot read, or can read only in part, is listed as
unreadable with the reason, so you can tell it from one without work. Each
machine writes only its own file, from scratch on every run.

```sh
python3 weekly-evidence.py install    # hourly and at login, from now on
python3 weekly-evidence.py            # write the summary now
python3 weekly-evidence.py sources    # what it reads, where, and what is off
python3 weekly-evidence.py uninstall  # stop; written summaries stay
```

`install` copies the helper to `~/.local/share/weekly-report/`, so you can
delete the download. It sets up a systemd user timer that also catches up on
a run missed while the machine was off. Installing again replaces the copy.
After an update of the editor, install the helper of that release again to
get its changes too.

The helper reads the same setting file as `capture`, with two more keys:

```ini
# where the repos live (the default)
work = ~/work
# sources never read, as sources names them
off = secret-project, pi
```

## The week board

Each day has a row per Project with the time it got. A pale row with `≈` is
an estimate from your commits and sessions, and a solid one is time you
recorded or set. Click a row to see what was recorded for that Project on
that day.

The hours below the rows hold only what you put there: entries with their
hours, and the running timer. An entry without hours, leave, and a striped
note that has no Project yet get rows of their own above.

Repos and directories without a Project are one line under the week, and
their work counts nowhere until you say where it belongs. Click the line, or
**Place N things**, for a window that lists them with their first records and
a button for each Project. A click on a name lists all its records. Until you
press **Done** you can change any answer.

### Editing a day

- Click an empty hour, or drag over several, and type what you did. The form
  takes the notation of `capture` and offers what you wrote before. Enter or
  a click elsewhere keeps the entry, and Escape drops it. It goes to
  `capture.txt` and into the Report as a bullet.
- Drag an entry to move it to another hour or day. Drag its edges to change
  when it began or ended, or hold Alt while you drag to copy it. Drop it on a
  Project below to give it to that Project. Click it to change its words or
  to remove it.
- Choose a row and press `+` or `-` for a quarter hour more or less. Time you
  set is kept when new records arrive. Drag the row onto a Project below to
  give that one the day's records, or onto the hours to make an entry of it.
- The first figure beside a day is what you recorded or set, and the second
  is how long you worked that day. Weekend work without a duration asks how
  long it was, and does not count until you say.
- **8h empty** at the top of a day takes work whose hours do not matter, as
  in `1h planning meeting`. Click it on several days to answer for all of
  them. Enter puts the work under Others, or under the Project an `@hint`
  names. A click on a Project puts it there instead.
- The same place takes leave: Annual leave, Sick leave or any kind you named
  before, also for days still to come. Leave counts under Others, or under
  the Project you choose once, and writes its line there, so the Report still
  adds up to the working days.

### The timer

Type what you are working on at the top and press Enter, or press `s` and
say it later. When you stop the timer, it becomes an entry with its hours;
until then it counts nowhere. If you start it late, it can count from
earlier. If it ran overnight, it asks when the work ended. Undo of a stop
lets it run on, unless another one has started since.

The timer is kept in `.weekly-report/timer.json`, so it runs on when you
close the tab or move to another machine that shares the folder.

### Projects and Days

The strip shows each Project's Days and what they rest on. Click a figure to
type your own, or a Project to see its text and records. The `⋯` of a Project
renames, moves or removes it. A figure you typed stays as typed, with the
estimate beside it when they differ.

If you change the time of a day or move its records after confirming, only
the Projects this touches need confirming again. Places without a Project
and unanswered time are named before you confirm, but never block it.

### The text

This week, Status and Upcoming are fields. Text that does not split that way
shows whole, in one field. **Markdown** shows the same text as it is in the
file. The editor rewrites none of it unless you type in it.

The records beside the text are folded by day. **Put in** adds one to This
week as a bullet to reword, and the record stays marked as used.

### Undo and keys

**Undo** (Ctrl+Z, or `u`) goes back through everything done to the open
Report, time and text alike, and Ctrl+Y goes forward. The whole loop works
without a mouse; `?` lists all keys.

### Where records come from

New week reads the records once, when it creates the Draft. After that only
**Refresh the records**, in the menu, reads them, so a backdated entry
reaches its Report on the next Refresh. When a Refresh would add records,
the editor says so and reads nothing until you ask.

- A Capture entry's `@hint` is matched ignoring case, spaces, `-` and `_`. An
  exact Project name or a History alias comes first, then a prefix of exactly
  one Project. The editor does not guess between several matches. An entry
  without a hint is credited to nothing and asks for its Project.
- Commits and sessions follow their repo or working directory. You answer
  once for each, and the answer holds for every Report. A record or a day
  moved elsewhere is an exception in this Report only.
- **Never track** keeps a repo or directory out of every Report, with what
  is recorded there later. To take that back, open **Left out** at the end of
  the records in a week that has some of its work.
- A record's menu marks it as the same work as another of that day, so that
  the two count once. It also leaves the record out of this Report, or stops
  tracking the place it came from.
- **Records read …** under the board tells when the Capture file changed,
  when each machine wrote its summary, and how many records each source has
  in the period. A source the helper could not read is shown as such, never
  as one without records. A summary more than two hours old means that its
  helper is apparently not running. Dates before a summary's 30-day window
  are yours to complete by hand.
- When the Capture file or a machine's summary goes missing, or a source
  turns unreadable, its last records stay, and the same place says as of
  when.
- A Capture line without a readable date is also shown there, for you to fix
  in the file.

### How Days are estimated

For each date, the time you recorded or set is reserved first. The rest of
the day is shared equally among the Projects that have work without a
duration. Days without records get nothing. A weekday has eight hours unless
you change it, and a weekend day none.

Commits and sessions during an entry of the same Project, or within 20
minutes of it, are part of that entry and get no share of their own.
Those from a place without a Project get no share either.

The Report's figures are rounded once, to quarter days. An estimate is
written as Proposed Days (`~N`) and follows the records until you confirm it.
A Refresh never rewrites Confirmed Days.

The records, the estimates and your decisions live in
`.weekly-report/snapshots/<Report>.json`. Where repos belong and each
Project's color live in `.weekly-report/associations.json`, never in the
Report. Decisions synced from another machine appear when you come back to
the tab. Renaming a Report carries its snapshot along, and the Storage `.zip`
export and import include `.weekly-report/`.

## Backlog

Work planned for later waits in the Backlog, so Upcoming holds only what your
readers should expect next. Your readers never see the Backlog, because the
Email is drawn from the Report alone.

A folded line under the Upcoming field of the chosen Project shows how many
entries wait. Open it (`b`) and write as in any other field. Lines with
others nested under them are headings and do not count.

The arrow beside a line puts it off from Upcoming into the Backlog, or moves
it up again. `Alt+Enter` does the same for the line with the caret. A line
takes along what is nested under it, and goes under the same heading on the
other side. When a line is finished, its check mark (`Ctrl+Enter`) makes it a
This week bullet for you to reword; this marks no record. Delete a line you
give up like any other text.

The Backlog is kept in `backlog.md` in the Reports folder: a `## Project`
heading with its bullets under it, for any Project you like (see
[`REPORT-FORMAT.md`](REPORT-FORMAT.md#backlog)). You can edit the file by hand
whenever you want, or start by pasting sections of an old Report into it. The
editor reads it again before it writes and when you come back to the tab, and
changes only the Project you write in. When the same Project's text changed
in both places, you choose which one stays.

Planned work outlasts its Project. Removing a Project moves its Upcoming to
the Backlog, and renaming one renames its heading there. The `+` beside the
Projects offers those that have entries but are not in the Report. New week
adds none of them by itself.

Only the newest Report shows the Backlog. Older ones leave it alone, so
removing a Project there loses its Upcoming, and the editor asks you first.

## Agent prompt

The weekly loop works without this. **Agent prompt…** in the menu builds
instructions for the open Report, to paste into an AI agent and model of your
choice on this machine. The editor builds them offline and calls no AI
itself. They carry:

- the Report's name, Reporting period and Projects;
- the Evidence as of the last Refresh with your decisions, without the
  records you left out;
- the rules for what the agent may read and write.

The prompt holds no locations. The agent takes the Reports folder and the
sources from this machine's setting file and the helper's `sources`, and a
source turned off there is closed to it too. The prompt never asks for
calendar, mail or chat. For the newest Report the agent may read
`backlog.md`; the instructions call it your private list and hold none of its
entries.

The agent only adds bullets to the Report, for you to keep or remove in the
editor. It leaves existing lines, headings and Days alone. It copies nothing
from the Backlog, and leaves out of Upcoming what already waits there. Its
reply lists what it would delete or rewrite, the records under no Project,
the Backlog entries that look finished with the record that suggests it, and
what is left for you to do.

## Weeks and files

The arrows beside the week's name step through the Reports. The name opens
the list of all weeks: every Report with its dates, the Missing weeks, and
the files that are no Report, each with the reason. **Create** starts a
Missing week, and **Leave** marks it as not worked, in `leave.txt` (see
[`REPORT-FORMAT.md`](REPORT-FORMAT.md#leave-weeks)). **Rename this file…** can
combine weeks into one Report. A Report of several weeks shows one week of it
at a time.

**New week…** and **Create** are the only ways to create a Report, and need
no terminal, AI or network. New week suggests the previous ISO week from
Monday to Wednesday and the current one from Thursday on. It shows the dates
and lets you pick another week. Missing weeks come first, the oldest
selected. They are the weeks among the 8 before the suggested one that no
Report covers and that are not Leave weeks.

A week belongs to at most one Report. If the selected week is already
covered, New week shows the covering Report (**Open existing**) and creates
nothing.

The Draft starts from the nearest Report that ends before the new period,
which need not be the latest file name. Projects, subtitles, *Status* and
*Upcoming* carry over. The period's work, Days (`_`, unfilled) and
productivity start empty.

### When the Report changes on disk

Folder sync from another machine can change the open Report on disk, and so
can an agent that adds lines from the Agent prompt. The editor looks for such
a change when you come back to the tab, before every save and again while it
writes, and before **Copy email** or **.eml**.

- Without unsaved edits, it reloads the Report in place ("Updated from
  disk"). An export stops after a reload so you can review first.
- If you changed it too and the texts differ, autosave pauses and the disk
  version appears read-only beside yours. Copy across what you want, then
  press **Use disk** or **Save my text**.
- Some sync clients put back an older copy of your own text. The OneDrive
  client for Linux does this when the editor saves while the last save is
  still uploading. If the disk version is one of the editor's recent saves,
  the editor writes your newer text back without asking.
- If the file cannot be read, the editor stops writing and keeps your text.
  Press **Retry** once the file is back.

## Writing the text

- Bullets nest three levels: • then ◦ then ▪ (numbers go 1. then a. then i.).
  Tab makes a sub-bullet and Shift+Tab comes back out. Enter on an empty
  sub-bullet also steps out one level. Indent by four spaces if you type it
  by hand.
- In Status and Upcoming, a bullet with others nested under it becomes a
  heading in the Email, with those bullets listed below it. A numbered item
  keeps its number and its place in the list.
- Select a word and press Ctrl+B, Ctrl+I or Ctrl+U to write `**bold**`,
  `*italic*` or `<u>underline</u>`. The same key again removes the marks.
  Markdown has no syntax for underline, so that one is a literal HTML tag; the
  editor passes it through and Outlook honors it.
- Paste or drag an image into the editor to attach it. Fenced code blocks get
  inline syntax highlighting.
- Images are shown up to 600 px wide, narrower inside Status and Upcoming,
  but embedded at up to 1200 px so they stay sharp on high-DPI screens. An
  image already under 1200 px goes in untouched. This costs email size: the
  preview warns past ~95 KB, where Gmail starts clipping. The file in
  `images/` is always the untouched original.

The Markdown view has a toolbar (bold, italic, underline, lists, link, code,
image, new project), colors the Report's structure and switches between a
monospace and a proportional font (Mono/Sans). **Tidy** gives the whole
Report one layout: blank lines around headings and labels, `-` bullets,
four-space nesting, and label names as in Settings. Ctrl+Z undoes it.

The preview lists writing checks above the Email: repeated words, empty
bullets, and Projects whose Days disagree with their *This week* items. An
Upcoming without text is left out of the Email.

## Sending the Email

**Copy email** and **.eml** wait until every Project has Confirmed Days. When
Copy email refuses, it leads to the first Project whose Days are not
confirmed.

**Copy email** puts the rendered HTML on the clipboard with images embedded,
and the compose window converts them to proper inline attachments on paste.
**Subject**, beside the Email, copies the subject line. **.eml** downloads the
email with To/Cc/Subject filled in and images as inline attachments; classic
Outlook opens it as a ready draft. Send one to yourself first to check how it
renders in your client.

## Settings

Settings has your name, greeting, signature, subject template (`{week}`,
`{year}`, `{name}`), To/Cc for the `.eml` download, section names, email color
theme, density and working days per week. They are stored as
`.weekly-report.json` next to the Reports, so they sync with the folder.

## History

**History**, in the menu, adds up every Report in the folder, which helps with
quarterly summaries and appraisals. It shows:

- a stacked chart of Days per Project, week by week. Click a column to open
  that Report.
- Days per Project, with totals, share and a meter. Click a row to see that
  Project's timeline.
- a timeline of each Project's *This week* entries in chronological order.

You can filter by year or quarter (from the `YYYY-Www.md` file names), search
all Reports, download the Days as CSV, or use **Copy summary** for a write-up
of the period by Project. Esc closes History.

Project names match regardless of case and extra whitespace. A Project renamed
on the week board stays one Project. For one renamed elsewhere, select it and
use **Same project as… → Merge**. These mappings are stored in
`.project-aliases.json` next to the Reports, so they sync with the folder too.
Projects without This week/Status/Upcoming labels, like Others, show their
whole content in the timeline.

## Sync reports between machines

Any folder sync will do. To use git, make `weekly-reports/` its own repo (it
is git-ignored in this one) and push it to a **private** remote:

```sh
cd weekly-reports
git init -b main && git add . && git commit -m "import reports"
git remote add origin git@github.com:<you>/weekly-reports.git
git push -u origin main
```

On the other machine, clone it anywhere and open that folder in the editor.
Run `git pull --rebase` before you write, then commit and push after.

## Report format

[`REPORT-FORMAT.md`](REPORT-FORMAT.md) defines saved Reports: file names,
frontmatter, Project headings, section labels and the Days states (`_`
unfilled, `?` unknown, `~N` proposed, `N` confirmed), with
[examples](REPORT-FORMAT.md#examples).

## Tests

One Playwright suite drives the real editor in Chromium, using invented
Reports only. It runs on every pull request and every push to `main`. To run
it locally:

```sh
npm ci
npx playwright install chromium
npm test
```

`npm test` first stages the editor into `_site/`, as a release would, and
tests that package.

Chromium does not prove Outlook rendering. When Outlook-specific formatting
changes, paste the test Email into Outlook and open its `.eml` by hand,
without sending it. Outlook on the web may drop text colors and sizes on
paste, so the Email has to read well in plain black text too.

## Deploy

GitHub Actions publishes the editor. Every push to `main` stages `docs/` with
`scripts/stage.sh`, which stamps the staged copy with the commit ID (the list
of shortcuts shows its first seven digits). The workflow runs the tests
against that package, and deploys it only if they pass and the commit is still
the tip of `main`. Pull requests run the same tests without deploying. There
is no version number to bump by hand.

The repo must be public for free GitHub Pages. `weekly-reports/` is
git-ignored so report content is never committed.

One-time setup: Settings → Pages → Build and deployment → Source:
**GitHub Actions**. Until then Pages serves `docs/` unstamped from `main`,
which works but caches nothing for offline use.

The service worker keeps each release complete in its own cache. An
interrupted update leaves the previous release working offline, and an open
Draft is never reloaded. A new release takes over on the next normal open or
reload.
