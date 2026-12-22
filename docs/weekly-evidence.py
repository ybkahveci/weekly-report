#!/usr/bin/env python3
# =============================================================================
# weekly-evidence — summarise this machine's evidence into the Reports folder.
#
# Writes .weekly-report/evidence/<hostname>.json in the Reports folder named
# by the per-machine setting: the author's own commits of the last 30 days,
# by each repo's configured identity, and one entry per source saying whether
# it could be read. Only repo, date, short hash and subject leave a repo, so
# no code or diff reaches the synced folder. Each run rewrites the file from
# current sources, and each machine writes only its own file.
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
import socket
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from pathlib import Path

RELEASE = "dev"
FORMAT = 1
WINDOW_DAYS = 30
EXAMPLE = '"reports = ~/OneDrive/Documents/weekly-reports"'
USAGE = "usage: weekly-evidence.py [run | sources]"


class SettingError(Exception):
    pass


class Unreadable(Exception):
    pass


@dataclass
class Setting:
    reports: Path
    work: Path
    off: set[str]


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


def summarise(setting: Setting) -> dict:
    now = datetime.now().astimezone()
    last = now.date()
    first = last - timedelta(days=WINDOW_DAYS - 1)
    sources, records = [], []
    for repo in repos(setting.work):
        if repo.name in setting.off:
            continue
        source = {"name": repo.name, "kind": "repo"}
        try:
            found = commits(repo, first, last)
        except Unreadable as e:
            source |= {"status": "unreadable", "reason": str(e)}
        else:
            source |= {"status": "ok", "records": len(found)}
            records += found
        sources.append(source)
    records.sort(key=lambda r: r["date"])
    return {
        "format": FORMAT,
        "machine": socket.gethostname(),
        "release": RELEASE,
        "written": now.isoformat(timespec="seconds"),
        "window": {"first": str(first), "last": str(last)},
        "sources": sources,
        "commits": records,
    }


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
    path = (
        setting.reports / ".weekly-report" / "evidence" / f"{summary['machine']}.json"
    )
    write_atomically(path, json.dumps(summary, indent=1, ensure_ascii=False) + "\n")
    for source in summary["sources"]:
        if source["status"] != "ok":
            print(f"{source['name']}: unreadable: {source['reason']}", file=sys.stderr)
    print(f"wrote {path}: {len(summary['commits'])} commits")
    return 0


def sources(setting: Setting) -> int:
    found = [repo.name for repo in repos(setting.work)]
    for name in found:
        print(f"{'off' if name in setting.off else 'on':4} repo  {name}")
    for name in sorted(setting.off - set(found)):
        print(f"off  ?     {name}: no such source")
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
