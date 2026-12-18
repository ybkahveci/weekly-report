# Prior art for capturing a week's work on Linux

Researched 2026-12-18. All claims cite the page that owns them. Release data
is as shown on those pages on that date.

## The question

What already exists for (A) recording work as it happens and (B) tracking time
per project on Linux, and how light is each in daily use? The reader works in
a terminal (vim, bash/zsh) on Debian/Ubuntu and Arch-based systems and wants
data to stay on the local machine. Two decisions wait on this:

1. How off-repo work (lab time, hardware assembly, calibration, meetings,
   reviews) gets recorded during the week with the lightest possible act.
2. Whether days per project can be proposed from evidence.

This document lays out what exists. It does not choose.

## Method and limits

- Pages were read through a fetch tool that returns a summary of each page,
  not raw text. Quotes below are as returned by that tool and were not
  checked character by character against the source.
- Shell network access was not available, so package pages and release pages
  were read through the same fetch tool, not through APIs.
- Where a page did not show a fact, it is listed under "Not verified" and not
  filled from memory.

## A. Manual capture

| Tool | Recording one entry | Storage / parseable | Project tag | Reading a week back | Last release seen | Licence | Debian/Ubuntu | Arch |
|---|---|---|---|---|---|---|---|---|
| jrnl | `jrnl <text>` (one line), or `jrnl` opens the editor | Plain-text file, optional AES encryption; exports JSON, Markdown, text, XML, YAML (dir only) | Inline `@tag` (default symbol) | `jrnl -from X -to Y`, `-on`, `-n`, `@tag`; `--format json` | v4.6, 2026-08-07 | GPL-3.0-only | No package by that name in any Debian suite; pipx documented | `extra/jrnl 4.6-1` |
| nb | `nb add "text"` or `echo text \| nb add` | Plain files in a git-backed notebook under `~/.nb`; parseable as ordinary files | Inline `#tag`, nested `#a/b` | `nb \#tag`, `nb search --tag`, default list ordered by last modified | Not shown | AGPL-3.0 | Not verified | Not verified |
| dnote | `dnote add <book> -c "text"` | Single local SQLite file; optional self-hosted sync; export not documented on repo page | Books, not tags | `dnote view <book>` | Not shown | Apache-2.0 | Not verified | Not verified |
| zk | Note creation from templates (syntax not on repo page) | Markdown with YAML frontmatter | Hashtag, colon and multi-word tags | Filtering and named filters (date filtering not described) | Not shown | GPL-3.0 | No package named `zk` in Debian stable (other suites not checked) | `pacman -S zk` (official repos, per README) |
| todo.txt format + todotxt-cli | Append one line: `x YYYY-MM-DD text +project @context` | Plain text, line oriented, specified format | `+project`, `@context` | `grep`, or the CLI | Not shown | Not verified | `todotxt-cli 2.11.0-2` in trixie | Not verified |
| Brag document (practice, not a tool) | Edit a document by hand | Whatever the author chooses | By section | Read the document | n/a | n/a | n/a | n/a |

### Notes

**jrnl.**
- Writing an entry: `jrnl today at 3am: I just met Steve Buscemi in a bar!`
  with an inline timestamp, or `jrnl` alone to open the editor
  (https://jrnl.sh/en/stable/usage/).
- Tags: "inline tags (the default tag symbol is `@`)"
  (https://jrnl.sh/en/stable/overview/).
- Read back: `jrnl -from "last year" -to march`, `jrnl -on yesterday`,
  `jrnl -n 10`, `jrnl @a @b`, `jrnl -n 5 @a -and @b`
  (https://jrnl.sh/en/stable/usage/).
- Formats: JSON, Markdown, text, XML, YAML; the plain-text export is "the same
  plain-text format that `jrnl` uses to store your journal on disk"
  (https://jrnl.sh/en/stable/formats/).
- Status: CHANGELOG lists v4.6 (2026-08-07), v4.3 (2026-02-24), v4.2.1
  (2025-02-25), v4.2 (2024-11-17); v4.6 notes journal files are now written
  atomically (https://github.com/jrnl-org/jrnl/blob/develop/CHANGELOG.md).
  PyPI: GPL-3.0-only, Python `>=3.11,<3.15` (https://pypi.org/pypi/jrnl/json).
- Install: the docs give only `pipx install jrnl`
  (https://jrnl.sh/en/stable/installation/). Debian package search for "jrnl",
  all suites, returned nothing
  (https://packages.debian.org/search?keywords=jrnl&searchon=names&suite=all&section=all).
  Arch: `extra/jrnl 4.6-1` (https://archlinux.org/packages/?q=jrnl).

**nb.**
- One-line add, pipe, aliases `nb +` and `nb a`; `#hashtags` anywhere in a
  document; list by tag with `nb \#tag1`, multiple tags mean AND; plain text
  storage, global notebooks at `~/.nb`, git records changes in the background;
  single portable script needing Bash
  (https://raw.githubusercontent.com/xwmx/nb/master/README.md; only the first
  100k characters of the README were read).
- Licence AGPL-3.0; repo page shows 7,876 commits and 146 open issues but no
  release or last-commit date (https://github.com/xwmx/nb).
- Install methods in the README: Homebrew, npm, download, `make install`,
  bpkg, basher. No apt or pacman line was seen.

**dnote.**
- `dnote add linux -c "..."`; without `-c` the editor opens; local SQLite;
  optional self-hosted server with `dnote sync`; Apache-2.0; the repo includes
  AI-agent and MCP features (https://github.com/dnote/dnote).

**zk.**
- Plain Markdown notes, tags, filters, GPL-3.0, `sudo pacman -S zk`
  (https://github.com/zk-org/zk). The page does not describe a daily-note
  feature.

**todo.txt.**
- Format rules: completed task starts with lowercase `x`; optional completion
  date after it; creation date `YYYY-MM-DD`; project is `+word`, context is
  `@word`; stated reasons for plain text: "searchable, portable, lightweight,
  and easily manipulated"
  (https://raw.githubusercontent.com/todotxt/todo.txt/master/README.md).
- Debian trixie package `todotxt-cli 2.11.0-2`
  (https://packages.debian.org/search?keywords=todotxt-cli&searchon=names&suite=stable&section=all).

**Plain-text daily-note or done-list conventions.** No first-party source owns
a single convention. The todo.txt specification above is the nearest
specification of a done-list line. Anything beyond it would be a house format.

**Brag document.**
- Julia Evans describes maintaining a "brag document" that "lists everything
  so you can refer to it", because "you don't remember everything you did".
  Some people update it every two weeks; she prefers "a single marathon session
  every 6 months or every year". One document per year; sections for projects,
  collaboration, design and documentation, learning
  (https://jvns.ca/blog/brag-documents/). There is no tooling or format; it is
  a practice.

**Taskwarrior** is packaged in Debian (2.6.2 in trixie, 3.5.0 in forky and sid:
https://packages.debian.org/search?keywords=taskwarrior&searchon=names&suite=all&section=all).
Its done-list and annotation behaviour was not examined.

## B. Automatic and semi-automatic time tracking

| Tool | Records | Attribution to a project | X11 / Wayland | Week totals out | Data local | Last release seen | Licence | Debian/Ubuntu | Arch |
|---|---|---|---|---|---|---|---|---|---|
| ActivityWatch | Focused window app/title, AFK, optional editor, browser and tmux watchers | Regex category rules on app and title; editor watchers add file, language and project | X11 official; Wayland via awatcher or other watchers; GNOME needs an extension | `GET /api/0/export` JSON, query API, aw-client | Yes, SQLite, "Nothing is sent to any cloud service" | v0.14.4, 2026-12-17 | MPL-2.0 | Upstream `.deb`; none in Debian repos | None in official repos; AUR not checked |
| Timewarrior | Intervals you start and stop | Tags given at `start`; you pick the tag | n/a (manual) | `timew summary :week`, `timew export` JSON | Yes, monthly data files | 1.10.0 (year not shown) | Not verified | trixie 1.7.1, forky/sid 1.9.1 | `extra/timew 1.10.0-1` |
| Watson | Frames you start and stop | Project name is the first argument, `+tag` for tags | n/a (manual) | `watson report --week --json/--csv`, `log` | Yes ("stores everything on your computer"), optional sync | 3.0.2, 2026-11-26 | MIT | Only bullseye (1.8.0) | None in official repos |
| arbtt | Open windows, focus, idle time, sampled | Rules in `categorize.cfg`, applied at query time | X11 (Wayland not mentioned) | `arbtt-stats` | Yes, `~/.arbtt/capture.log` | Not shown | GPL-2.0 | Only bullseye (0.10.2) | Not verified |
| Timetrap | Entries you start and stop | Named sheets | n/a (manual) | `t week`, `t d -fjson`, csv, ical | Yes, SQLite | Not shown (1.14.3 gem in repo) | Not verified | Not verified | Not verified |
| git-time-metric (gtm) | Editor activity per file | Per commit, stored in git notes | n/a (editor plugins) | `gtm report` | Yes unless notes are pushed | Not shown | MIT | Not verified | Not verified |
| WakaTime CLI | Editor heartbeats, optionally parsed AI transcript logs | `.wakatime-project`, project map, git, IDE project | n/a (editor plugins) | Server side | Default endpoint is the vendor's cloud | Not shown | BSD-3-Clause | Not verified | Not verified |
| hledger (timeclock reader) | Clock-in/clock-out lines | Not verified | n/a | Not verified | Yes (files) | Not shown | Not verified | trixie 1.32.3 | Not verified |

### Notes

**ActivityWatch.**
- Self-description: "the free and open source automated time-tracker", with
  buckets, events and heartbeats as the data model
  (https://docs.activitywatch.net/en/latest/).
- Watchers: `aw-watcher-afk` (3 minutes without input counts as away, set by
  `timeout` in `aw-watcher-afk.toml`) and `aw-watcher-window` (app, title,
  browser URL). Editor watchers "generally record the file being edited, plus
  its path, language, and project name (the git root folder)"; a vim watcher,
  tmux watcher and `aw-watcher-agent` for AI coding assistant sessions are
  listed (https://docs.activitywatch.net/en/latest/watchers.html,
  https://docs.activitywatch.net/en/latest/faq.html). The vim watcher's own
  README says the project is "editor working directory"
  (https://github.com/ActivityWatch/aw-watcher-vim), which differs from the
  "git root folder" wording on the watchers page.
- Wayland: "The Wayland protocol does not have a notion of an active window";
  GNOME's compositor leaves the window watcher "completely disabled"; the
  workaround is awatcher, bundled from v0.14.2 on classic Linux builds
  (https://docs.activitywatch.net/en/latest/faq.html). awatcher: Sway and
  Hyprland through the wlr toplevel protocol, COSMIC, KDE partial, GNOME
  partial and needing the "Focused Window D-Bus" extension, X11 full, MPL-2.0;
  Debian install is a `.deb` from its releases page, no Arch package
  mentioned (https://github.com/2e3s/awatcher). awatcher v0.4.0 was released
  on 31 July (year not shown)
  (https://github.com/2e3s/awatcher/releases).
- Attribution: category rules are "matched on the 'app' and 'title' value of
  events (not yet URLs)", with hierarchy and priority
  (https://docs.activitywatch.net/en/latest/features/categorization.html). A
  window-title rule only works if the title carries the project.
- Output: `GET /api/0/export` for everything or per bucket, JSON only
  (https://docs.activitywatch.net/en/latest/features/exporting-data.html).
  Queries by app or category go through aw-client or `POST /api/0/query/`;
  `__CATEGORIES__` is only substituted by the web UI query page, so a direct
  API query has to pass the rules itself
  (https://docs.activitywatch.net/en/latest/examples/working-with-data.html).
- Local: "All your data is stored in a SQLite database in the data
  directory", server on port 5600
  (https://docs.activitywatch.net/en/latest/faq.html).
- Status and packaging: releases page shows v0.14.4 on 17 Dec 2026, with
  classic and Tauri builds, `.deb`, AppImage and zip assets for Linux x86_64
  (https://github.com/ActivityWatch/activitywatch/releases). Debian and Arch
  official repositories return no package
  (https://packages.debian.org/search?keywords=activitywatch&searchon=names&suite=all&section=all,
  https://archlinux.org/packages/?q=activitywatch). Licence MPL-2.0
  (https://github.com/ActivityWatch/activitywatch).

**Timewarrior.**
- Tags after `start`: `timew start Presentation 'Prepare Slides'`; `timew
  stop` needs no tags; `timew tags` lists them
  (https://timewarrior.net/docs/tags/).
- Reports: `timew summary :week`, `:lastweek`, `:month`; rows carry tags,
  start, end, duration and running totals
  (https://timewarrior.net/docs/summary/).
- Export: `timew export [<range>] [<tag>...]` emits a JSON array of objects
  with `id`, `start`, `end`, `tags`, `annotation`; example `timew export from
  2016-01-01 for 3wks tag1` (https://timewarrior.net/reference/timew-export.1/).
- Storage: `${XDG_DATA_HOME}/timewarrior`, one file per month such as
  `2026-12.data`, plus `tags.data` and `undo.data`
  (https://timewarrior.net/docs/files/). The record line format was not
  read.
- Releases page: 1.10.0 (02 Aug), 1.9.1 (27 Aug), 1.9.0 (16 Aug), years not
  shown (https://github.com/GothenburgBitFactory/timewarrior/releases). Repo
  page: 3,406 commits, community packages for Arch, Debian and Ubuntu
  (https://github.com/GothenburgBitFactory/timewarrior). Debian: trixie
  1.7.1+ds.1-2, forky and sid 1.9.1+ds.1-1
  (https://packages.debian.org/search?keywords=timewarrior&searchon=names&suite=all&section=all).
  Arch: `extra/timew 1.10.0-1` (https://archlinux.org/packages/?q=timew).
- The docs also list a Taskwarrior on-modify hook and an extension API
  (https://timewarrior.net/docs/).

**Watson.**
- `watson start world-domination +cats`, `watson stop`, `watson log`; repo
  moved under Jazzband and is MIT-licensed
  (https://github.com/jazzband/Watson). Project is the first argument and
  tags are `+tag`; `report` takes `--from/--to`, `--day/--week/--month`, `-p`,
  `-T`, `--json` or `--csv` (columns `from,to,project,tag,time`); `log` has
  the same filters (`id,start,stop,project,tags`)
  (https://jmaupetit.github.io/Watson/user-guide/commands/).
- "stores everything on your computer"; `sync` to a crick server is optional
  (https://jmaupetit.github.io/Watson).
- Changelog: 2.1.0 on 2022-05-16, then 3.0.0 on 2026-11-22, 3.0.1 on
  2026-11-23, 3.0.2 on 2026-11-26; 3.0.0 dropped Python 3.10
  (https://github.com/jazzband/Watson/blob/master/CHANGELOG.md). PyPI
  `td-watson` 3.0.2, Python `>=3.11` (https://pypi.org/project/td-watson/).
- Debian: `watson` and `python3-watson` 1.8.0-0.1 appear only for bullseye
  (https://packages.debian.org/search?keywords=watson&searchon=names&suite=all&section=all).
  Arch: no match in official repositories
  (https://archlinux.org/packages/?q=watson).

**arbtt.**
- `arbtt-capture` logs "which windows are open, which one has the focus and
  how long it has been since your last action"; rules in `categorize.cfg` run
  when you query, so new rules apply to old data; `arbtt-stats -c "Program"`
  gives time per tag; log at `~/.arbtt/capture.log`, which "might contain
  very sensitive private data" (https://arbtt.nomeata.de/). Wayland is not
  mentioned there; the repo README describes running "with your X session"
  and states GPL-2.0 (https://github.com/nomeata/arbtt). Debian lists only
  bullseye 0.10.2-0.2
  (https://packages.debian.org/search?keywords=arbtt&searchon=names&suite=all&section=all).

**Timetrap.** `t sheet coding`, `t in <note>`, `t out`, `--at` with natural
language times; formats text, csv, ical, json, ids; SQLite storage; Ruby gem;
a `.travis.yml` is present; licence and release date were not shown
(https://github.com/samg/timetrap).

**git-time-metric.** `gtm init` installs a post-commit hook; time is stored
per commit as git notes under `refs/notes/gtm-data`, sharing is optional;
plugins for Vim, JetBrains, VS Code, Sublime, Atom and a terminal plugin; MIT
(https://github.com/git-time-metric/gtm). Its activity status was not
established.

**WakaTime CLI.** `api_url` defaults to `https://api.wakatime.com/api/v1`;
offline queue in `~/.wakatime/offline_heartbeats.bdb`; project detection order
`.wakatime-project`, project map, git, IDE project; options to hide file
names, branches and dependencies; "transcript logs for Claude, Codex, Cursor,
etc. are parsed to find when AI edited or read files in your projects",
disabled with `sync_ai_disabled`
(https://raw.githubusercontent.com/wakatime/wakatime-cli/develop/USAGE.md).
BSD-3-Clause (https://github.com/wakatime/wakatime-cli). With defaults, data
goes to the vendor's service, which conflicts with a local-only requirement
unless `api_url` is redirected; whether a self-hosted server was tested was
not part of this research.

**hledger.** The reader table lists "timeclock files, for precise time
logging" and "timedot files, for approximate time logging"
(https://hledger.org/timeclock.html). The line syntax and report examples
were not found in the parts of the manual that were read.

## C. First-party statements about keeping recording light

- Timewarrior: "it is very common to forget to also stop the clock", and
  start and stop accept past times (`timew stop 10mins ago`, `timew start
  3hours ago foo`) (https://timewarrior.net/docs/backdated/). The docs say it
  "Runs on-demand, then exits", described as light on resources
  (https://timewarrior.net/docs/what/).
- Brag document: updating "as you go can be easier than trying to remember
  everything you did"; two cadences are described, every two weeks or one
  large session every six months or a year; people leave work out "because
  they don't know how to explain why it's important"
  (https://jvns.ca/blog/brag-documents/).
- ActivityWatch: AFK detection uses a 3-minute no-input threshold, so time
  away from the computer is treated as away
  (https://docs.activitywatch.net/en/latest/faq.html).
- nb: one-line add is described as good for "quickly jotting down notes
  directly via the command line"
  (https://raw.githubusercontent.com/xwmx/nb/master/README.md). jrnl pitches
  collecting notes "without leaving the command line"
  (https://jrnl.sh/en/stable/).
- todo.txt gives its reasons for plain text, not reasons for abandonment
  (https://raw.githubusercontent.com/todotxt/todo.txt/master/README.md).

No first-party source found says why people abandon journals or trackers.
The Timewarrior statement is the closest, and it is about a failure mode of
manual start/stop, not about abandonment.

## Options this opens

### Decision 1: recording off-repo work during the week

- **A line appended to a plain-text file in a house format** (for example a
  todo.txt style line with a date, `+project` and text). The act is one shell
  line or one vim edit. Nothing to install. The parser is ours to write and
  maintain. todo.txt offers a specified line format to borrow.
- **jrnl.** `jrnl <text>` with `@project` tags. Plain-text storage and a JSON
  export give a ready parser. Install is pipx on Debian/Ubuntu, official
  package on Arch. Optional encryption would stop the file being read as plain
  text unless left off.
- **nb.** `nb add "text #project"`. Plain files in a git-backed directory;
  AGPL-3.0; single script; distribution package status not verified.
- **dnote.** `dnote add <book> -c "text"`. Books, not tags; SQLite file, so
  another program needs SQL or an export that the repo page does not document.
- **Timewarrior or Watson with a project tag.** Start and stop around lab
  time, meetings and reviews. This also gives a duration, which would feed
  days per project (Decision 2), at the cost of remembering to start and stop;
  both tools allow backdating (`timew`) or `--at` (`watson`).
- **Notes at the end of each day or each week, not during the work.** This is
  the brag-document pattern at its short end, with the memory cost the brag
  document page describes.
- Calendar-derived capture for meetings was not researched.

### Decision 2: proposing days per project from evidence

- **Use the evidence already collected (git history, agent session logs)
  alone.** No new tool. Off-repo days would not appear.
- **Interval tracking with project tags (Timewarrior or Watson).** Totals per
  project and per day come straight from `timew export` or `watson report
  --json`. Accuracy depends on starting and stopping; the data covers off-repo
  work only if the habit is kept.
- **Passive tracking with ActivityWatch.** No act per entry. Per-project
  attribution comes from category regexes on window titles and from editor
  watchers (project name via git root or working directory, depending on the
  page). Wayland needs awatcher and a compositor that it supports; GNOME needs
  an extension. Packaging for Debian and Arch is upstream `.deb` and AppImage,
  not distribution repositories. Inference, not from a source: time at a lab
  bench away from the computer would show as AFK after 3 minutes, so passive
  tracking cannot see it.
- **Per-commit time (gtm).** Attributes editor time to commits and so to
  repositories; off-repo work is out of scope; project status not
  established.
- **A day-level tag in the manual capture itself** (for example, each entry
  carrying a project and the day it happened), with days per project counted
  from distinct days that carry that project, merged with days that have git or
  agent evidence. This uses only Decision 1 data plus existing evidence.
- **WakaTime CLI.** Per-project time from editors, plus AI transcript parsing,
  but the default destination is a cloud service.

## Not verified

- Release dates with a year for Timewarrior (1.10.0 shown as 02 Aug), awatcher
  (v0.4.0 shown as 31 Jul) and for nb, dnote, zk, arbtt, Timetrap, gtm,
  WakaTime CLI.
- Licence of Timewarrior, Timetrap, todotxt-cli, hledger.
- Debian/Ubuntu and Arch packaging for nb, dnote, Timetrap, gtm, WakaTime CLI,
  todo.txt, arbtt (Arch); Ubuntu was not searched separately from Debian.
  AUR contents (ActivityWatch, Watson and others): the AUR returned an access
  denial and was not read.
- Line format of Timewarrior data files; storage location and format of
  Watson frames.
- hledger timeclock and timedot line syntax and hours reporting.
- Whether the ActivityWatch vim watcher's project is the working directory or
  the git root (the two pages disagree).
- Whether aw-watcher-vim has a licence; its repo page showed none.
- Whether gtm, Timetrap and the ActivityWatch vim watcher are actively
  maintained now; only repository counts were shown.
- Whether zk has a daily-note feature, and whether nb and zk are packaged for
  Debian.
- The full nb README (only the first 100k of 280k characters read) and the
  hledger manual's format sections.
- Any first-party statement on why journaling or time-tracking habits are
  abandoned; none was found.
