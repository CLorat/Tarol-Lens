# Plan: hold, fire, replay

What comes after the first prototype ([live.md](live.md)). The idea behind all of it: **the lens decides when the product's workers
run.** That shows what is waiting, and it makes a run repeatable, which is what a regression test needs.

**[tried]** = done on the running rentals host with a throwaway probe, framework unchanged (25 Dec 2026). **[by reading]** = read in
Tarol-Net. **[open]** = not looked at.

## 1. Workers wait for a click

| Kind | In the lens | State |
|---|---|---|
| Reactions | held; run one, or all until quiet | **[tried]** the host's worker stopped, one waiting row run by its id |
| Timers | held; "due tomorrow 15:24", run once the clock is there | **[tried]** the overdue check, after moving the clock |
| Messages and effects going out | held; the same outbox | **[by reading]** |
| Messages coming in | held; delivered by a click | **[open]** the in-memory transport has a single step |
| Jobs | held; "run now" | **[by reading]** the single step is internal in Tarol-Net |
| Lists and search | **run by themselves**, with a switch to hold them | **[tried]** a held list kept showing the old row until its step |

A **waiting tray** beside the picture holds one card per waiting piece of work: what, because of which event, since or until when, how
many attempts. Click it and the picture plays it. Buttons: *run this*, *run all*, *hold / let run*.

Lists run by default because a page whose lists stand still looks broken. Holding them is for one question: what does a person see
in the moment before the list knows?

## 2. Fire a domain event

"Fire this event" means four different things, and the lens should say which one it does:

| | What happens | Good for | State |
|---|---|---|---|
| **By its command** (default) | the lens offers the commands that record it, filled in | everything: the history stays valid | next |
| **Deliver again** | an event that exists goes to its reactions a second time | "is this safe when it arrives twice?" | **[tried]** `IssueInvoice` answered *replayed*, still one invoice |
| **As if** | an invented event goes to the reactions; it isn't stored, what the reactions do is | "what would follow?" | **[tried]** with a copy of `Returned` under a new id: a second invoice |
| **Store it past the rules** | written into the stream without its command | | not planned: it makes histories no product can have |

An "as if" event never reaches the lists, since it isn't in the store. Play, in the browser, can show that part.

## 3. Scenarios: record, replay, compare

Record what went **in**, in order, and what came **out**:

```jsonc
{ "scenario": "Early return, then overdue", "model": "rentals", "start": "2026-11-02T10:00", "people": { "ada": ["rider"] },
  "steps": [
    { "ada": "StartRental", "with": { "bike": "B-12" }, "as": "ride", "records": ["Started", "OverdueCheckDue"] },
    { "ada": "ReturnBike", "on": "ride", "refused": "Rental.ReturnTooEarly" },
    { "wait": "25h" },
    { "run": "MarkRentalOverdue", "on": "ride", "records": [{ "MarkedOverdue": { "fee": 50 } }] },
    { "ada": "ReturnBike", "on": "ride", "records": [{ "Returned": { "amountDue": 99 } }, "RodeLong"] },
    { "run": "IssueInvoice", "on": "ride", "records": [{ "Issued": { "amount": 99 } }] } ] }
```

* Ids become names, times count from the start, so two runs can be compared.
* `run` steps are in the file. The order of the workers is part of the scenario, so a race replays the same way each time.
* Every replay gets a fresh host with an empty store and the clock at the start.
* Three ways to replay the same file: against the **host** (fast, for CI), through the **page** (the browser test), in the **lens** at
  reading speed, to watch.

**For a bug:** record it, click the step that is wrong, say what should have happened. The scenario is red. Fix it, replay, it is
green, and it stays in the product's repository.
**For regression:** replay all of them. Where something differs, both runs stand side by side from the first difference. Meant?
Accept it, like a snapshot. Not meant? You are looking at the step that broke.

A rule bug is better kept as a test in the `.tarol` model, and the lens already writes that one. A scenario is for what the model's test
can't see: the page, the order of the workers, retries, the store, C# code.

## 4. More ideas

Ordered by what I think they are worth.

1. **Try every order.** With the workers held, the lens knows what could run next. Let it run all orders of the waiting work and say
   when they don't end the same. That finds races nobody thought of. First in the interpreter, then the bad order on the host.
2. **Trouble buttons.** Let a reaction fail twice, stop the host between commit and "done", let two people click at once.
3. **Old against new.** The same scenario on `main` and on a pull request, side by side, with a short film in the pull request.
4. **Go back and turn off.** Replay up to step 4, then do something else. The answer to "and if they had not …?".
5. **Two people, two pages.** Rider and staff next to each other, one lane each.
6. **"Why did nothing happen?"** Click a list or a missing event: it waits here, was refused by this rule, or gave up after 5 attempts.
7. **What no scenario reaches.** The rules, transitions and reactions without one, painted on the map, with a scenario proposed.
8. **The outside world.** Mocked external systems as their own lane, on the same clock.
9. **For coding agents.** Run a scenario from the command line and get the steps as text, so an agent sees what its change did.

## 5. Order of work

| Step | What you can do afterwards |
|---|---|
| **A. Hold and fire** | see the waiting tray, run work by click, deliver again, "as if" |
| **B. Scenarios** | record, replay on a fresh host, compare, mark a bug; on rentals |
| **C. Any product** | `tarol lens` in a product's folder; scenarios run in its CI. Workbook is the first |
| **D. Trouble and orders** | ideas 1 and 2 |
| **E. Old against new** | idea 3, then the rest by demand |

C comes before the clever parts: a regression test helps only on a product people use.

## 6. What Tarol-Net has to offer

Beside the list in [live.md](live.md):

| What | Why | Needed for |
|---|---|---|
| list the waiting outbox rows, future ones included | `Claim` and `Release` show only what is due; a timer for tomorrow is a bare count | A |
| hold and step all workers in one place, jobs too | stopping each hosted service from outside works, and breaks when one is renamed | A, C |
| a clock that starts at a given time and moves on | today each host writes its own | B, C |
| the change names its events | order by time isn't enough once two people act | B |

These go into a development-only package, `Tarol.Lens`. A and B can start with the probe; C should wait for the package.

## 7. Risks

* **A held product isn't the real timing.** Holding finds logic and order mistakes. Speed, leases and load need the workers running.
* **Scenarios go stale**, like every recorded test. They name commands and events, not buttons, so only a changed model breaks them; the
  page variant breaks more easily and should be used for few.
* **Recordings hold what people typed.** Development and test data only.

## 8. For the owner to decide

1. Lists keep running by default (proposed), or everything held?
2. Scenarios in each product's repository under `scenarios/` (proposed), or in one place?
3. Is step B before step C right, or is Workbook needed sooner?
