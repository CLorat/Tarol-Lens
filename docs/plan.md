# Plan: hold, fire, replay

What comes after the first prototype ([live.md](live.md)). The idea behind all of it: only four things can make something happen in a
product, **people, outside systems, the clock and the workers. The lens holds all four.** Nothing moves until someone lets it. That
shows what is waiting, lets one person play everybody, and makes a run repeatable, which is what a regression test needs.

![Sketch of the stage: two people and a mocked payment service on the left, the model and the waiting work on the right, one lane each below, the clock on top](screenshots/sketch-stage.png)

*A sketch. The pages and the picture are captured from a real run, the rest is drawn. Ada's page still says "Active" while Sam's already
says "Overdue": both were open at the same moment.*

**[built]** = works and is tested here (25 Dec 2026). **[tried]** = done once on the running rentals host with a throwaway probe. **[by reading]**
= read in the code. **[open]** = not looked at. The product and the frameworks are unchanged in all of it.

## 1. Workers wait for a click

| Kind | In the lens | State |
|---|---|---|
| Reactions | held; run one, or all until quiet | **[built]** the host's own worker gets only the rows that were let go |
| Timers | held; "due in 23 h", run once the clock is there | **[built]** |
| Messages and effects going out | held; the same outbox | **[built]** for effects, with the demo's payment service; **[by reading]** for messages |
| Messages coming in | held; delivered by a click | **[open]** the lens says that it can't hold them yet |
| Jobs | held; "run now" | **[open]** the lens says that it can't hold them yet; the single step is internal in Tarol-Net |
| Lists and search | **run by themselves**, with a switch to hold them | **[built]** a held list shows what it knew until it is updated |

A **waiting tray** beside the picture holds one card per waiting piece of work: what, because of which event, since or until when, how
many attempts. Click it and the picture plays it. Buttons: *run this*, *run all*, *hold / let run*.

Lists run by default because a page whose lists stand still looks broken. Holding them is for one question: what does a person see
in the moment before the list knows?

## 2. Fire a domain event

"Fire this event" means four different things, and the lens should say which one it does:

| | What happens | Good for | State |
|---|---|---|---|
| **By its command** (default) | the lens offers the commands that record it, filled in | everything: the history stays valid | next |
| **Deliver again** | an event that exists goes to its reactions a second time | "is this safe when it arrives twice?" | **[built]** `IssueInvoice` knows it already: still one invoice |
| **As if** | an invented event goes to the reactions; it isn't stored, what the reactions do is | "what would follow?" | **[built]** a copy of `Returned` with other values: a second invoice |
| **Store it past the rules** | written into the stream without its command | | not planned: it makes histories no product can have |

An "as if" event never reaches the lists, since it isn't in the store. Play, in the browser, can show that part.

## 3. Time stands still

The host has one `TimeProvider`, and everything in Tarol asks it. The lens replaces it with a clock that has three states: **paused**
(the default), **moved on** (+1 h, +1 day, *to the next timer*), and **running**. **[built]**

* A clock lives inside one process, so it can't be shared as an object between host, mocks and pages. The lens **owns** the time and tells
  the others. **[by reading]** The mock environment of an existing Tarol product moves its host's clock this way today, over an endpoint.
* Pausing the clock alone doesn't stop the workers, and holding the workers doesn't stop the clock. The stage needs both.
* Time never goes back. *Back* means: replay the scenario up to that step.
* On a database with a past the clock starts at its last event, if that lies ahead of the real time. **[built]**
* Leases, retries and sign-in tokens stay on the real clock; Tarol-Net has a second clock for the first two (`UseInfrastructureTime`).
* The pages ask the browser for the time ("3 minutes ago"). The script the lens puts into the page can answer with the lens' time.
  **[open]**, and the sign-in library must not see it.

## 4. Several people

**[built]**, see [live.md](live.md); what differs from this plan is said there.

One tab or pane per person, each signed in as somebody else, all on the same host. With time paused, one person can play all of them, in
peace: Ada returns the bike, Sam looks at the station, and nothing happens in between.

* **[built]** two pages side by side, Ada as rider and Sam as staff, and a line for each on the timeline.
* Rentals signs in through the address. A product with a real login keeps its session in the browser, so two people on one address
  would overwrite each other: each person needs an address of their own (`ada.localhost`), which the lens' proxy gives (`ada.lens.localhost`, **[built]**).
  **[open]** with a mocked identity provider.
* The people come from the model's roles; a product can name its own.
* **[open]** Two people at once: let both click, hold both requests, then let them go in the order you choose. That is how a version conflict is
  made on purpose.

## 5. Outside systems

**[built]** for calls over HTTP and Tarol's webhooks.

A mocked system is one more pane, with buttons instead of pages: *Paid*, *Declined*, *Paid, sent twice*, *Paid, but late*, *No answer*.

* **It calls the product** through the same webhook the real system uses, so the product can't tell the difference.
* **The product calls it:** the call arrives in the pane and waits. You choose the answer: fine, slow, an error.
* `tarol-lens.json` says which calls exist, with example bodies. A form from the endpoint's schema is **[open]**. A system with a
  life of its own (sensors, deliveries on a schedule) stays code and plugs into the same pane and clock.
* The rentals example has no outside system. The demo's host has a payment service that settles invoices.

## 6. Scenarios: record, replay, compare

**A scenario is a `test` of the model**, not a file format of its own: people, a clock, waiting reactions and expectations are in the
language already. What that means, what is missing and an example: [language.md](language.md). It lives in the product's repository, beside the
model (owner, 25 Dec 2026).

* Ids are names (`-> ride`) and times count from the start, so two runs can be compared.
* What is let run, and when, is part of the scenario. So a race replays the same way each time.
* Every replay gets a fresh host, in the state the scenario starts from (section 7), with the clock at the start.
* Three ways to replay the same text: against the **host** (fast, for CI), through the **page** (the browser test), in the **lens** at
  reading speed, to watch.

**For a bug:** record it, click the step that is wrong, say what should have happened. The scenario is red. Fix it, replay, it is
green, and it stays in the product's repository.
**For regression:** replay all of them. Where something differs, both runs stand side by side from the first difference. Meant?
Accept it, like a snapshot. Not meant? You are looking at the step that broke.

The same text also runs as the generated .NET test, in memory. That one finds a broken rule in milliseconds. On the host it finds what a test
of the model can't see: the store, access, the order of the workers, C# code, the page.

## 7. Start from a database state

A scenario says where it begins: `from ThreeBikes`. That is **another scenario**, played first.

* It goes through the commands, so the state is always one the product can really have, and it survives a change of the model better than a
  copy of tables. Because it can move the clock, "rented three weeks ago" works.
* To be fast, the lens keeps the finished database and copies it for each run (PostgreSQL copies a database from a template). The copy is
  only a cache: another model or another scenario file, and it is built again. **[open]**
* The model's `seed` files can be a start too, without a history: they run at one moment, as the system. **[by reading]**
* A copy of real data is left out for now. It would show real bugs best, and it holds real people's data.

## 8. With Aspire, or on its own?

**Now: on its own.** `tarol-lens` starts host and pages as local processes, as `tarol-lens.json` in the product's repository says. A host that Aspire
starts attaches with the package `Tarol.Lens`. **[built]**, with a host started by a script in Aspire's place; a real AppHost is **[open]**.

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
| **A. Hold** ✓ | pause time, see the waiting work, run it by click, deliver an event again, "as if". **Built**, see [live.md](live.md) |
| **A2. The model's tests on the real host** ✓ | pick a `test` of the model and watch the running product play it, held; or all of them in CI with `tarol-lens test`. **Built**, see [live.md](live.md): 411 of the 449 tests of three products pass, none fails, 38 can't be played |
| **B. People and systems** ✓ | Ada, Sam and a mocked payment service on one stage, one lane each. **Built**, see [live.md](live.md) |
| **C. Scenarios** ✓ | record all of that as a `test`, correct it to what should have happened, save it in the model, play it again; go on from where a test ended. **Built**, see [live.md](live.md). Left: what a system outside does, as words of the language |
| **D. Any product** (partly ✓) | the command, its file in the product's repository and the two packages are **built**. Left: `AddTarolLens()` in Aspire, a real product with its page and sign-in, PostgreSQL in CI |
| **E. Trouble and orders** | ideas 1 and 2 |
| **F. Old against new** | idea 3, then the rest by demand |

A2 gave every product scenarios at once. B comes before C because every step of a scenario has somebody who does it:
added later, the words of the language and all recorded scenarios would change. D comes before the clever parts: a regression test helps only on a product people use.

## 11. What Tarol-Net has to offer

Beside the list in [live.md](live.md):

| What | Why | Needed for |
|---|---|---|
| list the waiting outbox rows, future ones included | `Claim` and `Release` show only what is due. The lens works a timer's time out from its event instead, and reads the whole feed once for it | A works without |
| hold and step all workers in one place, jobs and incoming messages too | the lens wraps `IOutbox` and `IEventFeed`. A product's store has more abilities, which Tarol finds with `is`; each has to be passed on by hand, and a new one would be lost silently | D |
| a clock that pauses, moves on and runs | the probe has one now | D |
| the change names its events | order by time isn't enough once two people act | B |

The package `Tarol.Lens` is the probe. What is listed here would make it smaller and safer; it works without.

## 12. Risks

* **A held product isn't the real timing.** Holding finds logic and order mistakes. Speed, leases and load need the workers running.
* **Scenarios go stale**, like every recorded test. They name commands and events, not buttons, so only a changed model breaks them; the
  page variant breaks more easily and should be used for few.
* **A mock is only as true as we make it.** It proves what the product does with an answer, not that the real system answers so.
* **Recordings hold what people typed.** Development and test data only.

## 13. For the owner to decide

Decided on 25 Dec 2026: lists keep running by default; everything of a product lives in that product's repository; as much as possible
goes into the language; **a scenario is a `test` of the model**, with the words [language.md](language.md) says; B came next, with a payment service as the
demo's outside system.

The lens is distributed as two packages, npm for what runs in Node and NuGet for what runs in the host, under the licence of the other
repositories.

1. Which product first gets its `tarol-lens.json`? Workbook is proposed.
2. What comes next: D with Workbook, so that a product people use has its own scenarios (proposed), or E, trouble and orders?
3. `system` in the language, for the lines that are comments today? It needs a decision on what a system may do.
