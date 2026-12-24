# Weekly Reporting

One author accounts for their week of work to their readers, once a week, by email.

## Language

### The loop

**Weekly loop**:
The path a week's work takes from being done to being reported: **Capture**, **Draft**, **Edit**, **Send**.
_Avoid_: workflow, pipeline

**Capture**:
Recording what happened during the week while it happens, so the **Draft** does not depend on memory.
_Avoid_: logging

**Draft**:
The first working version of a **Report**, and the stage of assembling it before **Edit**. A **Draft** can begin before any evidence is available.

**Edit**:
The author's review and correction of a **Draft** until it says what they want to report.

**Send**:
Handing the **Email** to its readers. Always a manual act by the author, who checks the content first.

### The report

**Reporting period**:
The whole ISO week or weeks covered by a **Report**. Each runs from Monday through Sunday, even when the last week is still in progress. The **Report**'s name states its period; nothing written inside the **Report** changes it.

**Covered week**:
An ISO week already included in a **Report**, even if the **Report** is still a **Draft**. A week can belong to at most one **Report**.

**Leave week**:
A whole ISO week the author has marked as not worked, so no **Report** is due for it. Leave for part of a week does not make it a **Leave week**; that week is reported, with its **Leave days** in it. If a **Report** covers the week after all, the **Report** counts and the mark does not.
_Avoid_: holiday, week off

**Leave day**:
A working day, or part of one, that the author took off during a **Reporting period**. It is reported as time under a **Project** the author keeps for such things, usually Others, so it does not lower the **Days** the **Report** adds up to. It is not **Evidence**.
_Avoid_: absence

**Missing week**:
A recent past week that is neither a **Covered week** nor a **Leave week**: a **Report** the author still owes. The week the **Report** is normally due for is not yet missing.
_Avoid_: gap, late week

**Report**:
The account of work during a **Reporting period**, organised by **Project**.
_Avoid_: status update

**Report copy**:
A file in the **Reports folder** named like a **Report** but not one, such as a sync conflict copy or a renamed copy. It covers no week.
_Avoid_: duplicate, backup

**Email**:
The rendered form of a **Report** that its readers receive.

**Project**:
A named line of work that a **Report** accounts for separately, with its own **Days**.

**Upcoming**:
The part of a **Report** that tells its readers which work on a **Project** the author expects to take up before the next **Report**. The author chooses it; it promises no dates.

**Backlog**:
The author's private list of planned work that is not in **Upcoming**, kept by **Project**, including **Projects** the current **Report** does not have. The readers never receive it.
_Avoid_: to-do list, roadmap

**Backlog entry**:
One piece of planned work in the **Backlog**. It moves to **Upcoming** when it comes near and back when it is put off, so it is never in both. Unlike a **Capture entry**, it is about work not yet done and is not **Evidence**.

**Days**:
The time spent on a **Project** during a **Reporting period**, expressed in eight-hour working days. Unfilled Days mean the work has not yet been assessed.

**Proposed Days**:
The **Draft**'s estimate of **Days** for a **Project**, awaiting the author's review. A proposal can be zero.

**Unknown Days**:
Work took place on a **Project**, but the evidence is insufficient to estimate **Days**. Unknown is not zero.

**Confirmed Days**:
The **Days** the author supplied or accepted for a **Project**, including an explicit zero.

**Off-repo work**:
Work that leaves no trace in code history or agent sessions, such as lab time, meetings and reviews.
_Avoid_: untracked work

**Capture entry**:
A note about one piece of the author's work, dated to the day it happened, with its hours or a rough duration where the author gave them. It is mostly about **Off-repo work**, but commits made during its hours belong to it. It is evidence for the **Draft**, not finished **Email** copy.
_Avoid_: time entry

**Timer**:
The clock the author starts when work begins. Stopped, it becomes a **Capture entry** with its hours; while it runs it is no **Evidence**.
_Avoid_: stopwatch, tracker

**Capture reminder**:
A cue to recall **Off-repo work**, drawn from a calendar event or a message the author sent. Unlike a **Capture entry**, it is not evidence of work or time spent.

**Evidence**:
Records of the author's work during a **Reporting period** that the **Draft** can use: commits, work recorded in agent sessions and **Capture entries**. It supports **Proposed Days** and helps the author recall outcomes, but becomes **Email** copy only when the author chooses. A **Capture reminder** is not evidence.
_Avoid_: activity, data

**Reports folder**:
The one folder the author chooses to hold their **Reports**, **Capture entries** and **Evidence**. It is the only place the **Draft** takes evidence from.

**Place**:
Where a record comes from: a repo, a working directory, or a single **Capture entry**. The author says once which **Project** a repo or directory belongs to, and it holds for later **Reports**; a single record can still go elsewhere in one **Report**. The author can also say that a repo or directory is never tracked, which keeps all that is recorded there out of every **Report**.
_Avoid_: source, origin

**Week board**:
The view of a **Report** in which its **Reporting period** is laid out day by day, each day by the hour. The author adds and corrects **Capture entries** there, divides the rest of the time among the **Projects** and confirms the **Days** of all of them together.
_Avoid_: timesheet, calendar

**Refresh**:
Reading current **Evidence** into an existing **Draft**, only when the author asks. Never happens on opening a **Report**.

**Evidence snapshot**:
A **Draft**'s **Evidence** as of its last **Refresh**, with the author's decisions about it: which **Project** each record belongs to, which records describe the same work, how the author divided the time of each day, which records are left out and which are already in the text. What was said about a **Place** is not part of it, as that holds for every **Report**. Kept beside its **Report**, never part of it or of the **Email**.
_Avoid_: review file, sidecar

**Agent prompt**:
Instructions the editor provides for a **Report**, which the author may run in an AI agent of their choice to suggest wording from the **Evidence**. The agent only adds to the **Report**; the author keeps or removes its lines during **Edit**. The **Weekly loop** works without it.
_Avoid_: skill, AI draft
