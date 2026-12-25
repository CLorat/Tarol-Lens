# Plan: hold, fire, replay

What comes after the first prototype ([live.md](live.md)). The idea behind all of it: only four things can make something happen in a
product, **people, outside systems, the clock and the workers. The lens holds all four.** Nothing moves until someone lets it. That
shows what is waiting, lets one person play everybody, and makes a run repeatable, which is what a regression test needs.

![Sketch of the stage: two people and a mocked payment service on the left, the model and the waiting work on the right, one lane each below, the clock on top](screenshots/sketch-stage.png)

*A sketch. The pages and the picture are captured from a real run, the rest is drawn. Ada's page still says "Active" while Sam's already
says "Overdue": both were open at the same moment.*

**[tried]** = done on the running rentals host with a throwaway probe, framework unchanged (25 Dec 2026). **[by reading]** = read in the
code. **[open]** = not looked at.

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

## 3. Time stands still

The host has one `TimeProvider`, and everything in Tarol asks it. The lens replaces it with a clock that has three states: **paused**
(the default), **moved on** (+1 h, +1 day, *to the next timer*), and **running**.

* A clock lives inside one process, so it can't be shared as an object between host, mocks and pages. The lens **owns** the time and tells
  the others. **[by reading]** The mock environment of an existing Tarol product moves its host's clock this way today, over an endpoint.
* Pausing the clock alone doesn't stop the workers, and holding the workers doesn't stop the clock. The stage needs both.
* Time never goes back. *Back* means: replay the scenario up to that step.
* Leases, retries and sign-in tokens stay on the real clock; Tarol-Net has a second clock for the first two (`UseInfrastructureTime`).
* The pages ask the browser for the time ("3 minutes ago"). The script the lens puts into the page can answer with the lens' time.
  **[open]**, and the sign-in library must not see it.

## 4. Several people

One tab or pane per person, each signed in as somebody else, all on the same host. With time paused, one person can play all of them, in
peace: Ada returns the bike, Sam looks at the station, and nothing happens in between.

* **[tried]** two pages side by side, Ada as rider and Sam as staff.
* Rentals signs in through the address. A product with a real login keeps its session in the browser, so two people on one address
  would overwrite each other: each person needs an address of their own (`ada.localhost`), which the lens' proxy can give. **[open]**
  with a mocked identity provider.
* The people come from the model's roles; a product can name its own.
* Two people at once: let both click, hold both requests, then let them go in the order you choose. That is how a version conflict is
  made on purpose.

## 5. Outside systems

A mocked system is one more pane, with buttons instead of pages: *Paid*, *Declined*, *Paid, sent twice*, *Paid, but late*, *No answer*.

* **It calls the product** through the same webhook the real system uses, so the product can't tell the difference.
* **The product calls it:** the call arrives in the pane and waits. You choose the answer: fine, slow, an error.
* A small file per system says which calls exist, with example bodies; the form comes from the endpoint's schema. A system with a
  life of its own (sensors, deliveries on a schedule) stays code and plugs into the same pane and clock.
* The rentals example has no outside system. The demo gets a payment service that settles invoices.

## 6. Scenarios: record, replay, compare

Record what went **in**, in order, and what came **out**:

```jsonc
{ "scenario": "Early return, then overdue", "model": "rentals", "from": "three-bikes", "start": "2026-11-02T10:00",
  "people": { "ada": ["rider"] },
  "steps": [
    { "ada": "StartRental", "with": { "bike": "B-12" }, "as": "ride", "records": ["Started", "OverdueCheckDue"] },
    { "ada": "ReturnBike", "on": "ride", "refused": "Rental.ReturnTooEarly" },
    { "wait": "25h" },
    { "run": "MarkRentalOverdue", "on": "ride", "records": [{ "MarkedOverdue": { "fee": 50 } }] },
    { "ada": "ReturnBike", "on": "ride", "records": [{ "Returned": { "amountDue": 99 } }, "RodeLong"] },
    { "run": "IssueInvoice", "on": "ride", "records": [{ "Issued": { "amount": 99 } }] },
    { "payments": "paid", "on": "ride", "records": ["Settled"] } ] }
```

* Ids become names, times count from the start, so two runs can be compared.
* `run` steps are in the file. The order of the workers is part of the scenario, so a race replays the same way each time.
* Every replay gets a fresh host, in the state the scenario starts from (section 7), with the clock at the start.
* Three ways to replay the same file: against the **host** (fast, for CI), through the **page** (the browser test), in the **lens** at
  reading speed, to watch.

**For a bug:** record it, click the step that is wrong, say what should have happened. The scenario is red. Fix it, replay, it is
green, and it stays in the product's repository.
**For regression:** replay all of them. Where something differs, both runs stand side by side from the first difference. Meant?
Accept it, like a snapshot. Not meant? You are looking at the step that broke.

A rule bug is better kept as a test in the `.tarol` model, and the lens already writes that one. A scenario is for what the model's test
can't see: the page, the order of the workers, retries, the store, C# code.

## 7. Start from a database state

A scenario says where it begins: `"from": "three-bikes"`. That is **another scenario**, played first.

* It goes through the commands, so the state is always one the product can really have, and it survives a change of the model better than a
  copy of tables. Because it can move the clock, "rented three weeks ago" works.
* To be fast, the lens keeps the finished database and copies it for each run (PostgreSQL copies a database from a template). The copy is
  only a cache: another model or another scenario file, and it is built again. **[open]**
* The model's `seed` files can be a start too, without a history: they run at one moment, as the system. **[by reading]**
* A copy of real data is left out for now. It would show real bugs best, and it holds real people's data.

## 8. With Aspire, or on its own?

**Now: on its own.** `run.sh` starts host, pages and lens as local processes, with the store in memory.

**The plan: both, with one job each.** Aspire *starts* things: PostgreSQL, the identity provider, the host, the pages, the mocks, and the lens
as one more resource (`builder.AddTarolLens()`). The lens *conducts* them: clock, workers, people, scenarios. An existing product already
starts this way without the lens, so it fits what is there. **[by reading]**

It must still run without Aspire. A scenario in CI wants a host with an empty memory store in a second, not containers. Some scenarios
should run on PostgreSQL too, since a store in memory hides what only a database does.

## 9. More ideas

Ordered by what I think they are worth.

1. **Try every order.** With the workers held, the lens knows what could run next. Let it run all orders of the waiting work and say
   when they don't end the same. That finds races nobody thought of. First in the interpreter, then the bad order on the host.
2. **Trouble buttons.** Let a reaction fail twice, stop the host between commit and "done", let two people click at once.
3. **Old against new.** The same scenario on `main` and on a pull request, side by side, with a short film in the pull request.
4. **Go back and take another way.** Replay up to step 4, then do something else. The answer to "and if they had not …?".
5. **"Why did nothing happen?"** Click a list or a missing event: it waits here, was refused by this rule, or gave up after 5 attempts.
6. **What no scenario reaches.** The rules, transitions and reactions without one, painted on the map, with a scenario proposed.
7. **For coding agents.** Run a scenario from the command line and get the steps as text, so an agent sees what its change did.

## 10. Order of work

| Step | What you can do afterwards |
|---|---|
| **A. Hold** | pause time, see the waiting work, run it by click, deliver an event again, "as if" |
| **B. People and systems** | Ada, Sam and a mocked payment service on one stage, one lane each |
| **C. Scenarios** | record all of that, start from a state, replay on a fresh host, compare, mark a bug |
| **D. Any product** | `AddTarolLens()` in Aspire, `tarol lens` without it, scenarios in CI. Workbook first |
| **E. Trouble and orders** | ideas 1 and 2 |
| **F. Old against new** | idea 3, then the rest by demand |

B comes before C because it changes what a step in a scenario file is: every step has somebody who does it. Added later, the format and
all recorded files would change. D comes before the clever parts: a regression test helps only on a product people use.

## 11. What Tarol-Net has to offer

Beside the list in [live.md](live.md):

| What | Why | Needed for |
|---|---|---|
| list the waiting outbox rows, future ones included | `Claim` and `Release` show only what is due; a timer for tomorrow is a bare count, and *to the next timer* needs its time | A |
| hold and step all workers in one place, jobs too | stopping each hosted service from outside works, and breaks when one is renamed | A, D |
| a clock that pauses, moves on and runs | each host wrote its own so far | A, D |
| the change names its events | order by time isn't enough once two people act | B |

These go into a development-only package, `Tarol.Lens`. A to C can start with the probe; D should wait for the package.

## 12. Risks

* **A held product isn't the real timing.** Holding finds logic and order mistakes. Speed, leases and load need the workers running.
* **Scenarios go stale**, like every recorded test. They name commands and events, not buttons, so only a changed model breaks them; the
  page variant breaks more easily and should be used for few.
* **A mock is only as true as we make it.** It proves what the product does with an answer, not that the real system answers so.
* **Recordings hold what people typed.** Development and test data only.

## 13. For the owner to decide

1. Lists keep running by default (proposed), or everything held?
2. Scenarios in each product's repository under `scenarios/` (proposed), or in one place?
3. Is Workbook right as step D, or needed sooner? Then the package comes first.
4. Which outside system should the demo mock? A payment service is proposed.
