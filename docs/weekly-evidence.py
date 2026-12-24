#!/usr/bin/env python3
# =============================================================================
# weekly-evidence — summarise this machine's evidence into the Reports folder.
#
# Writes .weekly-report/evidence/<hostname>.json in the Reports folder named
# by the per-machine setting: the author's own commits and agent sessions of
# the last 30 days, and one entry per source saying whether it could be read.
# Only repo, date, time, short hash and subject leave a repo, and only tool,
# repo, dates, the quarter hours the author wrote in, their first message and
# the title, each on one line, leave a session, so no code, diff or transcript
# reaches the synced folder. Sessions in a temporary directory and those a script or
# another tool prompted stay out. Each run rewrites the file from current
# sources, and each machine writes only its own file.
#
# Usage: weekly-evidence.py [run | sources | install | uninstall]
#   install copies the helper beside the user's data and schedules it with
#   a systemd user timer, hourly and at login; uninstall removes both.
#   The setting file, ${XDG_CONFIG_HOME:-~/.config}/weekly-report/config,
#   holds one "key = value" per line, and " #" starts a comment: "reports"
#   names the Reports folder, "work" the directory holding the work (default
#   ~/work) and "off" a comma-separated list of sources never to read, as
#   "sources" names them.
#   Each directory in "work" is one source with all the repos in it, under
#   the name its agent sessions also get.
#   "sources" also says where each source it reads is.
#
# Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
# SPDX-License-Identifier: Apache-2.0

import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import unicodedata
from collections.abc import Callable, Iterator, Sequence
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from functools import partial
from pathlib import Path

RELEASE = "dev"
FORMAT = 1
WINDOW_DAYS = 30
FIRST_LENGTH = 120
# when the author wrote in a session, to this many minutes
SLOT_MINUTES = 15
EXAMPLE = '"reports = ~/OneDrive/Documents/weekly-reports"'
USAGE = "usage: weekly-evidence.py [run | sources | install | uninstall]"
UNIT = "weekly-evidence"
# OnStartupSec counts from the start of the user's service manager, which
# is login; Persistent runs at once an hour that passed while switched off
TIMER = """\
[Unit]
Description=Summarise weekly-report evidence hourly and at login

[Timer]
OnStartupSec=1min
OnCalendar=hourly
Persistent=true

[Install]
WantedBy=timers.target
"""
SERVICE = """\
[Unit]
Description=Summarise this machine's evidence into the Reports folder

[Service]
Type=oneshot
{environment}ExecStart={command}
"""

# under the home directory; each tool keeps one file per top-level session
# directly in a directory named after its working directory, and subagent
# runs deeper down
SESSION_DIRS = {
    "claude": ".claude/projects",
    "omp": ".omp/agent/sessions",
    "pi": ".pi/agent/sessions",
}
RECORDS = {"repo": "commits", "sessions": "sessions"}
# a repo in work, in a workspace there, or in a workspace's modules directory
REPO_LEVELS = 3
GENERATED = ("<local-command-", "<task-notification>", "[Request interrupted")
# claude -p runs are prompted by a script or another agent, not typed
HEADLESS = "sdk-cli"
# omp marks no session as such, but since it writes this entry it also keeps
# what was typed in its editor as rich text
OMP_STARTED = "session_activation"
# the tools title a session themselves, again as it goes on
TITLES = {
    "ai-title": "aiTitle",
    "custom-title": "customTitle",
    "title": "title",
    "title_change": "title",
}
TITLED = re.compile(r'"type": ?"(' + "|".join(TITLES) + ')"')
# a branched session is named after its first message
BRANCH = " (Branch)"
# a first message this short says nothing about the work, "hi" or "go on";
# a later one that does has more words than the other
SHORT_WORDS = 2
TELLING_WORDS = 3
# what an editor or a paste adds to the author's words
ADDED = re.compile(r"<(\w+)[^>]*>.*?</\1>")
# these set a session up and say nothing about its work
SETUP = re.compile(
    r"/(clear|compact|config|cost|effort|fast|help|login|logout|mcp|model"
    r"|permissions|resume|status|usage[\w-]*)( .*)?"
)
COMMAND = re.compile(
    r"<command-name>(.*?)</command-name>(?:.*?<command-args>(.*?)</command-args>)?"
)


class Refusal(Exception):
    """The command changed nothing; the message says why."""


class Unreadable(Exception):
    """A source, or part of it, could not be read; found is what could."""

    def __init__(self, reason: str, found: Sequence[dict] = ()) -> None:
        super().__init__(reason)
        self.found = found


@dataclass
class Setting:
    reports: Path
    work: Path
    off: set[str]


@dataclass
class Source:
    name: str
    kind: str
    location: Path
    read: Callable[[date, date], list[dict]]


def setting_path() -> Path:
    base = os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config"
    return Path(base) / "weekly-report" / "config"


def read_setting(path: Path) -> Setting:
    if not path.is_file():
        raise Refusal(f"no setting file {path}; add a line such as {EXAMPLE}")
    values = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        key, sep, value = line.partition("=")
        if sep and not key.lstrip().startswith("#"):
            # read as part of a name in "off", it would leave that source on
            values[key.strip()] = re.sub(r"\s#.*", "", value).strip()
    if not values.get("reports"):
        raise Refusal(f"{path} names no Reports folder; add a line such as {EXAMPLE}")
    reports = Path(values["reports"]).expanduser()
    # sync creates the folder; creating it here would hide a wrong setting
    if not reports.is_dir():
        raise Refusal(f"Reports folder {reports}, named in {path}, does not exist")
    work = Path(values.get("work") or "~/work").expanduser()
    if not work.is_dir():
        raise Refusal(f"work directory {work}, named in {path}, does not exist")
    off = {name.strip() for name in values.get("off", "").split(",") if name.strip()}
    return Setting(reports, work, off)


def git(repo: Path, *args: str) -> str:
    run = subprocess.run(
        ["git", "-C", str(repo), *args],
        capture_output=True,
        encoding="utf-8",
        errors="replace",
    )
    if run.returncode:
        lines = run.stderr.strip().splitlines() or [f"git {args[0]} failed"]
        raise Unreadable(lines[-1].removeprefix("fatal: "))
    return run.stdout


def repos(top: Path, levels: int = REPO_LEVELS) -> list[Path]:
    try:
        found = [top] if (top / ".git").exists() else []
        inside = sorted(top.iterdir()) if levels > 1 else []
    except OSError:  # a container's data directory, say: no repo of the author's
        return []
    for path in inside:
        if path.is_dir() and not path.is_symlink() and not path.name.startswith("."):
            found += repos(path, levels - 1)
    return found


def commits(top: Path, inside: list[Path], first: date, last: date) -> list[dict]:
    found, failed = {}, []
    for repo in inside:
        try:
            for written, short, when, subject in own_commits(repo, first, last):
                day, clock = when.split()
                # clones, worktrees and rebased branches repeat the same work
                found.setdefault(
                    (written, subject),
                    {
                        "repo": top.name,
                        "date": day,
                        "time": clock,
                        "hash": short,
                        "subject": subject,
                    },
                )
        except Unreadable as e:
            where = "" if repo == top else f"{repo.relative_to(top)}: "
            failed.append(f"{where}{e}")
    if failed:
        raise Unreadable("; ".join(failed), list(found.values()))
    return list(found.values())


def own_commits(repo: Path, first: date, last: date) -> Iterator[list[str]]:
    """Author time, short hash, local date and time and subject, oldest first."""
    email = git(repo, "config", "--default", "", "user.email").strip().lower()
    if not email:
        raise Unreadable("user.email is not set")
    # --since goes by commit date, which is never before the author date, so
    # it only narrows the walk; the window itself is the author's local date
    log = git(
        repo,
        "log",
        "--branches",
        "--no-show-signature",
        f"--since={first - timedelta(days=1)}",
        "--date=format-local:%Y-%m-%d %H:%M",
        "--format=%ae%x00%at%x00%h%x00%ad%x00%s",
    )
    # not splitlines(): a subject may hold a form feed or U+2028
    for line in reversed(log.split("\n")[:-1]):
        author, *commit = line.split("\0", 4)
        if author.lower() == email and str(first) <= commit[2][:10] <= str(last):
            yield commit


def text_of(content: object) -> str | None:
    """The author's words in a message's content, on one line."""
    if isinstance(content, str):
        parts = [content]
    elif isinstance(content, list):
        blocks = [b for b in content if isinstance(b, dict)]
        if any(b.get("type") == "tool_result" for b in blocks):
            return None
        parts = [b.get("text", "") for b in blocks if b.get("type") == "text"]
    else:
        return None
    text = " ".join(" ".join(parts).split())
    if not text or text.startswith(GENERATED):
        return None
    if command := COMMAND.search(text):
        text = f"{command[1]} {command[2] or ''}".strip()
    return text


def claude_said(entry: dict) -> str | None:
    origin = entry.get("origin")
    if (
        entry.get("type") != "user"
        or entry.get("isMeta")
        or entry.get("isSidechain")
        or entry.get("isCompactSummary")
        or entry.get("entrypoint") == HEADLESS
        or (isinstance(origin, dict) and origin.get("kind") != "human")
    ):
        return None
    return text_of((entry.get("message") or {}).get("content"))


def pi_said(entry: dict) -> str | None:
    message = entry.get("message")
    if (
        entry.get("type") != "message"
        or not isinstance(message, dict)
        or message.get("role") != "user"
        or message.get("attribution", "user") != "user"
    ):
        return None
    return text_of(message.get("content"))


SAID = {"claude": claude_said, "omp": pi_said, "pi": pi_said}


def title_of(entry: dict) -> str | None:
    """The title an entry gives its session, on one line, without its emoji."""
    title = entry.get(TITLES.get(entry.get("type"), ""))
    if not isinstance(title, str) or title.endswith(BRANCH):
        return None
    words = title.split()
    while words and all(unicodedata.category(c)[0] in "SMC" for c in words[0]):
        words.pop(0)
    return " ".join(words) or None


def cut(text: str) -> str:
    return text if len(text) <= FIRST_LENGTH else text[: FIRST_LENGTH - 1] + "…"


def local_time(stamp: object) -> datetime | None:
    try:
        return datetime.fromisoformat(stamp).astimezone()
    except (TypeError, ValueError):
        return None


def in_work(path: Path, work: Path) -> str | None:
    """The directory of the author's work that path is in."""
    for base in (work, work.resolve()):
        if path.is_relative_to(base) and path != base:
            return path.relative_to(base).parts[0]
    return None


def repo_of(cwd: str | None, fallback: str, work: Path) -> str:
    if not cwd:
        return fallback
    return in_work(Path(cwd), work) or Path(cwd).name


def temporary(cwd: str, work: Path) -> bool:
    path, temp = Path(cwd), Path(tempfile.gettempdir())
    inside = any(path.is_relative_to(base) for base in (temp, temp.resolve()))
    return inside and not in_work(path, work)


def top_level(root: Path) -> list[Path]:
    if not root.exists():
        return []
    return [
        f
        for d in sorted(root.iterdir())
        if d.is_dir()
        for f in sorted(d.iterdir())
        if f.suffix == ".jsonl" and f.is_file()
    ]


def session(path: Path, said: Callable, work: Path, first: date, last: date):
    cwd, opening, slots = None, None, set()
    prompts, typed, started = 0, False, False
    title, named, telling = None, None, None
    with path.open(encoding="utf-8", errors="replace") as f:
        for line in f:
            # most lines are tool calls and replies; only author messages and
            # titles count once the working directory is known
            if (
                cwd
                and '"user"' not in line
                and OMP_STARTED not in line
                and not TITLED.search(line)
            ):
                continue
            try:
                entry = json.loads(line)
            except json.JSONDecodeError:
                continue  # a session still being written ends mid-line
            if not isinstance(entry, dict):
                continue
            if not cwd and (cwd := entry.get("cwd")) and temporary(cwd, work):
                return None
            started = started or entry.get("customType") == OMP_STARTED
            if given := title_of(entry):
                if entry["type"] == "custom-title":
                    named = given
                else:
                    title = given
            text = said(entry)
            if text is None:
                continue
            prompts += 1
            typed = typed or "richText" in entry["message"]
            if opening is None or (
                SETUP.fullmatch(opening) and not SETUP.fullmatch(text)
            ):
                opening = text
            own_words = " ".join(ADDED.sub(" ", text).split())
            if len(own_words.split()) > TELLING_WORDS and own_words[0] != "/":
                telling = telling or own_words
            at = local_time(entry.get("timestamp"))
            if at and first <= at.date() <= last:
                slots.add((str(at.date()), at.hour, at.minute // SLOT_MINUTES))
    # a script prompts once; more than that is a conversation, typed or not
    if not slots or (started and not typed and prompts == 1):
        return None
    times = {}
    for day, hour, slot in sorted(slots):
        times.setdefault(day, []).append(f"{hour:02}:{slot * SLOT_MINUTES:02}")
    title = named or title
    short = len(opening.split()) <= SHORT_WORDS and not opening.startswith("/")
    if short or ADDED.match(opening):
        title = title or telling
    return {
        "repo": repo_of(cwd, path.parent.name, work),
        "dates": list(times),
        "times": times,
        "first": cut(opening),
    } | ({"title": cut(title)} if title else {})


def session_dir(tool: str) -> Path:
    return Path.home() / SESSION_DIRS[tool]


def sessions(tool: str, work: Path, first: date, last: date) -> list[dict]:
    # a file last written before the window holds no message inside it
    since = datetime.combine(first, time()).timestamp()
    found = []
    for path in top_level(session_dir(tool)):
        if path.stat().st_mtime >= since:
            record = session(path, SAID[tool], work, first, last)
            if record:
                found.append({"tool": tool} | record)
    return found


def all_sources(setting: Setting) -> list[Source]:
    found = []
    for top in sorted(p for p in setting.work.iterdir() if p.is_dir()):
        if inside := repos(top):
            found.append(Source(top.name, "repo", top, partial(commits, top, inside)))
    for tool in SESSION_DIRS:
        read = partial(sessions, tool, setting.work)
        found.append(Source(tool, "sessions", session_dir(tool), read))
    return found


def summarise(setting: Setting) -> dict:
    now = datetime.now().astimezone()
    last = now.date()
    first = last - timedelta(days=WINDOW_DAYS - 1)
    summary = {
        "format": FORMAT,
        "machine": socket.gethostname(),
        "release": RELEASE,
        "written": now.isoformat(timespec="seconds"),
        "window": {"first": str(first), "last": str(last)},
        "sources": [],
    } | {key: [] for key in RECORDS.values()}
    for source in all_sources(setting):
        if source.name in setting.off:
            continue
        entry = {"name": source.name, "kind": source.kind}
        try:
            found = source.read(first, last)
        except Unreadable as e:
            entry |= {"status": "unreadable", "reason": str(e)}
            summary[RECORDS[source.kind]] += e.found
        except OSError as e:
            entry |= {"status": "unreadable", "reason": f"{e.strerror}: {e.filename}"}
        else:
            entry |= {"status": "ok", "records": len(found)}
            summary[RECORDS[source.kind]] += found
        summary["sources"].append(entry)
    summary["commits"].sort(key=lambda r: r["date"])
    summary["sessions"].sort(key=lambda r: r["dates"][0])
    return summary


def write_atomically(path: Path, text: str) -> None:
    """Writes through a temporary file, so sync never carries half a file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(tmp, path)
    except BaseException:
        os.unlink(tmp)
        raise


def run(setting: Setting) -> int:
    summary = summarise(setting)
    name = f"{summary['machine']}.json"
    path = setting.reports / ".weekly-report" / "evidence" / name
    write_atomically(path, json.dumps(summary, indent=1, ensure_ascii=False) + "\n")
    for source in summary["sources"]:
        if source["status"] != "ok":
            print(f"{source['name']}: unreadable: {source['reason']}", file=sys.stderr)
    counts = ", ".join(f"{len(summary[key])} {key}" for key in RECORDS.values())
    print(f"wrote {path}: {counts}")
    return 0


def sources(setting: Setting) -> int:
    found = all_sources(setting)
    for source in found:
        if source.name in setting.off:
            print(f"off  {source.kind:8} {source.name}")
        else:
            print(f"on   {source.kind:8} {source.name} at {source.location}")
    for name in sorted(setting.off - {source.name for source in found}):
        print(f"off  {'?':8} {name}: no such source")
    return 0


def unit_dir() -> Path:
    base = os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config"
    return Path(base) / "systemd" / "user"


def installed_copy() -> Path:
    base = os.environ.get("XDG_DATA_HOME") or Path.home() / ".local" / "share"
    return Path(base) / "weekly-report" / "weekly-evidence.py"


def unit_word(word: str) -> str:
    escaped = word.replace("\\", "\\\\").replace('"', '\\"').replace("%", "%%")
    return f'"{escaped}"'


def systemctl(*args: str) -> None:
    subprocess.run(["systemctl", "--user", *args], check=True)


def install(setting: Setting) -> int:
    if not shutil.which("systemctl"):
        raise Refusal("install needs systemd, and systemctl is not on PATH")
    # the timer must keep working after the downloaded file is cleaned away
    copy = installed_copy()
    copy.parent.mkdir(parents=True, exist_ok=True)
    if Path(__file__).resolve() != copy.resolve():
        shutil.copyfile(__file__, copy)
    environment = ""
    if config_home := os.environ.get("XDG_CONFIG_HOME"):
        environment = f"Environment={unit_word('XDG_CONFIG_HOME=' + config_home)}\n"
    command = " ".join(unit_word(w) for w in (sys.executable, str(copy), "run"))
    units = unit_dir()
    units.mkdir(parents=True, exist_ok=True)
    service = SERVICE.format(environment=environment, command=command)
    (units / f"{UNIT}.service").write_text(service, encoding="utf-8")
    (units / f"{UNIT}.timer").write_text(TIMER, encoding="utf-8")
    systemctl("daemon-reload")
    systemctl("enable", "--now", f"{UNIT}.timer")
    print(f"scheduled {copy} hourly and at login; it reads:")
    sources(setting)
    print(f'turn a source off with "off = NAME" in {setting_path()}')
    return run(setting)


def uninstall() -> int:
    timer = unit_dir() / f"{UNIT}.timer"
    if timer.exists():
        systemctl("disable", "--now", timer.name)
    for path in (timer, unit_dir() / f"{UNIT}.service", installed_copy()):
        path.unlink(missing_ok=True)
    if shutil.which("systemctl"):
        systemctl("daemon-reload")
    print("removed the schedule; the summaries already written stay")
    return 0


COMMANDS = {"run": run, "sources": sources, "install": install}


def main(argv: list[str]) -> int:
    command = argv[0] if argv else "run"
    if len(argv) > 1 or command not in (*COMMANDS, "uninstall"):
        print(USAGE, file=sys.stderr)
        return 2
    try:
        # uninstall must work even after the setting is gone
        if command == "uninstall":
            return uninstall()
        return COMMANDS[command](read_setting(setting_path()))
    except Refusal as e:
        print(f"weekly-evidence: {e}", file=sys.stderr)
        return 1
    except subprocess.CalledProcessError as e:
        print(f"weekly-evidence: {' '.join(e.cmd)} failed", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
