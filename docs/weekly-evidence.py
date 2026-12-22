#!/usr/bin/env python3
# =============================================================================
# weekly-evidence — summarise this machine's evidence into the Reports folder.
#
# Writes .weekly-report/evidence/<hostname>.json in the Reports folder named
# by the per-machine setting: the author's own commits and agent sessions of
# the last 30 days, and one entry per source saying whether it could be read.
# Only repo, date, short hash and subject leave a repo, and only tool, repo,
# dates and the first author message on one line leave a session, so no code,
# diff or transcript reaches the synced folder. Each run rewrites the file
# from current sources, and each machine writes only its own file.
#
# Usage: weekly-evidence.py [run | sources]
#   The setting file, ${XDG_CONFIG_HOME:-~/.config}/weekly-report/config,
#   holds one "key = value" per line: "reports" names the Reports folder,
#   "work" the directory holding the repos (default ~/work) and "off" a
#   comma-separated list of sources never to read, as "sources" names them.
#
# Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
# SPDX-License-Identifier: Apache-2.0

import json
import os
import re
import socket
import subprocess
import sys
import tempfile
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from functools import partial
from pathlib import Path

RELEASE = "dev"
FORMAT = 1
WINDOW_DAYS = 30
FIRST_LENGTH = 120
EXAMPLE = '"reports = ~/OneDrive/Documents/weekly-reports"'
USAGE = "usage: weekly-evidence.py [run | sources]"

# under the home directory; each tool keeps one file per top-level session
# directly in a directory named after its working directory, and subagent
# runs deeper down
SESSION_DIRS = {
    "claude": ".claude/projects",
    "omp": ".omp/agent/sessions",
    "pi": ".pi/agent/sessions",
}
RECORDS = {"repo": "commits", "sessions": "sessions"}
GENERATED = ("<local-command-", "<task-notification>", "[Request interrupted")
# claude -p runs are prompted by a script or another agent, not typed
HEADLESS = "sdk-cli"
COMMAND = re.compile(
    r"<command-name>(.*?)</command-name>(?:.*?<command-args>(.*?)</command-args>)?"
)


class SettingError(Exception):
    pass


class Unreadable(Exception):
    pass


@dataclass
class Setting:
    reports: Path
    work: Path
    off: set[str]


@dataclass
class Source:
    name: str
    kind: str
    read: Callable[[date, date], list[dict]]


def setting_path() -> Path:
    base = os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config"
    return Path(base) / "weekly-report" / "config"


def read_setting(path: Path) -> Setting:
    if not path.is_file():
        raise SettingError(f"no setting file {path}; add a line such as {EXAMPLE}")
    values = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        key, sep, value = line.partition("=")
        if sep and not key.lstrip().startswith("#"):
            values[key.strip()] = value.strip()
    if not values.get("reports"):
        raise SettingError(
            f"{path} names no Reports folder; add a line such as {EXAMPLE}"
        )
    reports = Path(values["reports"]).expanduser()
    # sync creates the folder; creating it here would hide a wrong setting
    if not reports.is_dir():
        raise SettingError(f"Reports folder {reports}, named in {path}, does not exist")
    work = Path(values.get("work") or "~/work").expanduser()
    if not work.is_dir():
        raise SettingError(f"work directory {work}, named in {path}, does not exist")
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


def repos(work: Path) -> list[Path]:
    return sorted(p for p in work.iterdir() if (p / ".git").exists())


def commits(repo: Path, first: date, last: date) -> list[dict]:
    email = git(repo, "config", "--default", "", "user.email").strip().lower()
    if not email:
        raise Unreadable("user.email is not set")
    # --since goes by commit date, which is never before the author date, so
    # it only narrows the walk; the window itself is the author's local date
    log = git(
        repo,
        "log",
        "--branches",
        f"--since={first - timedelta(days=1)}",
        "--date=format-local:%Y-%m-%d",
        "--format=%h%x00%ae%x00%ad%x00%s",
    )
    found = []
    for line in reversed(log.splitlines()):
        short, author, day, subject = line.split("\0", 3)
        if author.lower() == email and str(first) <= day <= str(last):
            found.append(
                {"repo": repo.name, "date": day, "hash": short, "subject": subject}
            )
    return found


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


def local_date(stamp: object) -> date | None:
    try:
        return datetime.fromisoformat(stamp).astimezone().date()
    except (TypeError, ValueError):
        return None


def repo_of(cwd: str | None, fallback: str, work: Path) -> str:
    if not cwd:
        return fallback
    path = Path(cwd)
    for base in (work, work.resolve()):
        if path.is_relative_to(base) and path != base:
            return path.relative_to(base).parts[0]
    return path.name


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
    cwd, opening, dates = None, None, set()
    with path.open(encoding="utf-8", errors="replace") as f:
        for line in f:
            # most lines are tool calls and replies; only author messages count
            # once the working directory is known
            if cwd and '"user"' not in line:
                continue
            try:
                entry = json.loads(line)
            except json.JSONDecodeError:
                continue  # a session still being written ends mid-line
            if not isinstance(entry, dict):
                continue
            cwd = cwd or entry.get("cwd")
            text = said(entry)
            if text is None:
                continue
            opening = opening or text
            day = local_date(entry.get("timestamp"))
            if day and first <= day <= last:
                dates.add(day)
    if not dates:
        return None
    if len(opening) > FIRST_LENGTH:
        opening = opening[: FIRST_LENGTH - 1] + "…"
    return {
        "repo": repo_of(cwd, path.parent.name, work),
        "dates": [str(d) for d in sorted(dates)],
        "first": opening,
    }


def sessions(tool: str, work: Path, first: date, last: date) -> list[dict]:
    # a file last written before the window holds no message inside it
    since = datetime.combine(first, time()).timestamp()
    found = []
    for path in top_level(Path.home() / SESSION_DIRS[tool]):
        if path.stat().st_mtime >= since:
            record = session(path, SAID[tool], work, first, last)
            if record:
                found.append({"tool": tool} | record)
    return found


def all_sources(setting: Setting) -> list[Source]:
    found = [Source(r.name, "repo", partial(commits, r)) for r in repos(setting.work)]
    for tool in SESSION_DIRS:
        found.append(Source(tool, "sessions", partial(sessions, tool, setting.work)))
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
        state = "off" if source.name in setting.off else "on"
        print(f"{state:4} {source.kind:8} {source.name}")
    for name in sorted(setting.off - {source.name for source in found}):
        print(f"off  {'?':8} {name}: no such source")
    return 0


COMMANDS = {"run": run, "sources": sources}


def main(argv: list[str]) -> int:
    command = argv[0] if argv else "run"
    if len(argv) > 1 or command not in COMMANDS:
        print(USAGE, file=sys.stderr)
        return 2
    try:
        return COMMANDS[command](read_setting(setting_path()))
    except SettingError as e:
        print(f"weekly-evidence: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
