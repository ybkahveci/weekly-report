#!/usr/bin/env bash
# =============================================================================
# stage — package the editor in docs/ for publication, stamped by commit.
#
# The stamp goes into the staged copy only, never the tracked sources: the
# full commit ID names the release in the script URLs, the evidence helper
# and the service worker's cache, and its first seven digits show in the
# header. The package also carries REPORT-FORMAT.md, whose text the Agent
# prompt embeds. The same commit always stamps the same ID. Files are
# copied over OUT, never deleted, so restaging into the same directory
# refreshes it.
#
# Usage: scripts/stage.sh OUT [COMMIT]    (COMMIT defaults to HEAD)
#
# Copyright (c) 2026 Yusuf Bunyamin Kahveci <ybkahveci@gmail.com>
# SPDX-License-Identifier: Apache-2.0
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
out=${1:?usage: stage.sh OUT [COMMIT]}
id=${2:-$(git -C "$root" rev-parse HEAD)}

if [[ ! $id =~ ^[0-9a-f]{40}$ ]]; then
	echo "stage: commit ID must be 40 hex digits: $id" >&2
	exit 1
fi

mkdir -p "$out"
cp -R "$root/docs/." "$out/"
cp "$root/REPORT-FORMAT.md" "$out/"

stamp() {	# file, tracked text, stamped text
	local n
	n=$(grep -cF -- "$2" "$out/$1" || true)
	if [[ $n != 1 ]]; then
		echo "stage: expected one '$2' in $1, found $n" >&2
		exit 1
	fi
	sed -i "s|$2|$3|" "$out/$1"
}
stamp app.js "const RELEASE = 'dev';" "const RELEASE = '$id';"
stamp sw.js "const RELEASE = 'dev';" "const RELEASE = '$id';"
stamp index.html '<script src="zip.js"></script>' "<script src=\"zip.js?v=$id\"></script>"
stamp index.html '<script src="evidence.js"></script>' "<script src=\"evidence.js?v=$id\"></script>"
stamp index.html '<script src="prompt.js"></script>' "<script src=\"prompt.js?v=$id\"></script>"
stamp index.html '<script src="backlog.js"></script>' "<script src=\"backlog.js?v=$id\"></script>"
stamp index.html '<script src="board.js"></script>' "<script src=\"board.js?v=$id\"></script>"
stamp index.html '<script src="hours.js"></script>' "<script src=\"hours.js?v=$id\"></script>"
stamp index.html '<script src="timer.js"></script>' "<script src=\"timer.js?v=$id\"></script>"
stamp index.html '<script src="app.js"></script>' "<script src=\"app.js?v=$id\"></script>"
stamp index.html 'href="weekly-evidence.py"' "href=\"weekly-evidence.py?v=$id\""
stamp weekly-evidence.py 'RELEASE = "dev"' "RELEASE = \"$id\""

# these name no release themselves, and the service worker must tell a script
# of another release apart
for script in zip.js evidence.js backlog.js board.js hours.js timer.js; do
	echo "/* release $id */" >>"$out/$script"
done

# the release and the format travel in one line, so a prompt can never name
# one release and carry the format of another
node --input-type=commonjs -e '
	const [file, release] = process.argv.slice(1);
	const format = require("node:fs").readFileSync(file, "utf8");
	console.log(`Object.assign(PACKAGED, ${JSON.stringify({ release, format })});`);
' "$out/REPORT-FORMAT.md" "$id" >>"$out/prompt.js"
