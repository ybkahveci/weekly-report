# Report format

The single definition of a saved Report. The editor implements it; a
previous Report supplies content, never rules. Every example here is
fictional, and the test suite reads these examples directly, so they are
checked against the real editor.

## Files

One Markdown file per Report in the Reports folder, named after its
Reporting period, the whole ISO week or weeks it covers:

- `YYYY-Www.md` for one ISO week, such as `2026-W41.md`.
- `YYYY-Www-ww.md` for consecutive weeks of one ISO week-year, such as
  `2026-W40-41.md`.

The name alone makes a file a Report and states its weeks. The weeks must
exist in that ISO week-year (`2025-W53.md` and `2026-W00.md` are not
Reports) and a range must run forward. A period that crosses an ISO
week-year boundary is two Reports. A week belongs to at most one Report.

Any other file is not a Report anywhere in the editor: it covers no week,
never supplies the starting content, stays out of History and cannot be
exported. A renamed or sync conflict copy such as `2026-W41 (1).md` is
marked as a copy of the Report it resembles; the editor never deletes,
renames or merges it.

Images live in `images/` beside the Reports and are referenced by relative
path, such as `![](images/plot.png)`.

## Frontmatter

```yaml
---
week: 41
productivity: steady
days: 4
---
```

- `week`: the ISO week number, or `40 & 41` for two weeks
  (`40, 41 & 42` for three).
- `productivity`: free text; the Email omits the row when it is empty.
- `days`: optional expected total for a short period. Without it the
  editor expects the working days per week from Settings, for each week
  the Report covers.

## Projects

Each `## ` heading outside fenced code starts a Project, in Report order:
`## <name> - <Days>`. An optional subtitle is a `>` line directly under the
heading.

Section labels on their own line (`This week:`, `Status:`, `Upcoming:`, or
the names configured in Settings; the English names always work) split a
Project into the period's work, its status and what comes next. A Project
without labels is all period work, such as a catch-all for meetings.

## Days

Days are the time spent on a Project during the Reporting period, in
eight-hour working days. They travel with the Project heading, which
alone carries their review state:

| Example heading | Meaning |
| --- | --- |
| `## Example - _ days` | Unfilled: not yet assessed. Use this for a fresh Project, not zero. |
| `## Example - ? days` | Unknown Days: work happened but cannot be quantified. |
| `## Example - ~0.25 days` | Proposed Days: awaiting review, including `~0 days` for a proposed zero. |
| `## Example - 0.25 days` | Confirmed Days: supplied or accepted by the author, including `0 days`. |

- Removing the `~` accepts a proposal. Plain numbers are author-owned,
  including the zeros in older Reports.
- A missing or malformed suffix (`## Example`, `## Example - ~ days`) is an
  error, not unfilled Days or zero. The editor shows the heading and still
  saves the Report; nothing repairs it silently.
- **Copy email** and **Download .eml** require valid Confirmed Days for
  every Project. Review markers never reach the Email.

### Spelling

The editor writes a spaced hyphen, a decimal point, and `day` for 1 or
`days` otherwise. It also reads the en dash, the em dash, a decimal comma
and `Day`/`Days` in any case. Opening a Report never rewrites it; **Tidy**
normalizes the spelling of a heading, never its value or review state.

## Leave weeks

`leave.txt` in the Reports folder marks Leave weeks: whole ISO weeks the
author did not work, so no Report is due for them. One week per line as
`YYYY-Www`; blank lines and lines starting with `#` are skipped, and any
other line is reported and ignored. New week's **Leave** and **Unmark** add
and remove lines, and the file can be edited by hand. A Report covering a
marked week counts and the mark is ignored. The file is never a Report and
never reaches an Email.

### Leave file

```text
# summer
2026-W31
2026-W32
```

## Backlog

`backlog.md` in the Reports folder holds the Backlog: the author's planned
work that is not under Upcoming, by Project. The editor creates it with the
first entry, and it can be edited by hand at any time.

- Each `## ` heading outside fenced code starts a Project, which no Report
  needs to have. The Markdown lines under it are its entries, one bullet
  each. A bullet with others nested under it, such as `- Field test:`, is a
  heading and no entry itself.
- A heading belongs to the Report's Project of the same name, ignoring case,
  or to the one a History alias of that name stands for. A Days suffix is
  ignored, so a section of an old Report can be pasted as it is.
- Two headings for one Project read as one list. The editor joins them under
  the first the next time it changes that list.
- Text before the first heading is kept and belongs to no Project.

Only the newest Report shows the Backlog, and an edit there rewrites only the
section of its Project. The file is never a Report and never reaches an Email.

### Backlog file

```text
Ask the lab for a slot before the field test.

## Alpha receiver - 2 days

- Field test:
    - Book the range
    - Charge the batteries
- Second prototype

## Gamma docs

- Installation guide
```

## Examples

### Confirmed Report

```markdown
---
week: 41
productivity: steady
---

## Alpha receiver - 2.5 days
> Bench prototype

This week:
- Brought up the front end
    - Tuned the amplifier bias
        - Logged the noise figure

Status:
- Ongoing

Upcoming:
- Field trial

## Beta tooling - 1 day
This week:
- Added a capture parser

## Others - 1.5 days
- Weekly meeting
```

### Draft under review

```markdown
---
week: 42
productivity:
---

## Alpha receiver - ~1.25 days
> Bench prototype

This week:
- Measured the filter response

## Beta tooling - ? days
This week:
- Reviewed a colleague's parser

## Gamma docs - _ days

## Delta lab - ~0 days

## Others - 0 days
```

### Older spellings

```markdown
---
week: 39
---

## Alpha receiver – 2,5 Days
## Beta tooling — 1 day
## Gamma docs - ~0,5 days
```

### Errors

```markdown
---
week: 43
---

## Alpha receiver
## Beta tooling - ~ days
## Others - 1 day
```
