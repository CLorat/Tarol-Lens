# The running product beside its model

Tarol Lens' Play runs the model in the browser, without a backend. This is the next step: the same picture, but what lights up
is what the **real host** did. Labels: **[verified]** seen running here, **[by reading]** read in the code, **[open]** not tried.

## How it works

```text
 browser ── product's page + agent.js ──► proxy :4801 ──► product (page and API)
                     │ clicks, requests                          │
                     ▼                                           ▼ probe: spans and events
                    log and stream :4800  ◄──────────────────────┘
                     │
                     ▼
 lens page: product in a frame │ the model, lit step by step │ timeline │ tests
```

1. **The browser.** The proxy puts one script into the product's page. It reports clicks and inputs with role and label (what
   Playwright finds them by) and each request with its trace id. Tarol's client already sends a `traceparent`. **[verified]**
2. **The host.** Tarol already describes itself with OpenTelemetry activities: each change, reaction and projection. The probe is
   a small assembly started with `DOTNET_STARTUP_HOOKS`; it listens to those and reads the events, with their data, from the event
   feed. No line of the product changes. **[verified]** with the rentals example, in memory and on
   PostgreSQL.
3. **The model.** Commands, events and lists have the same names in spans, events, the OpenAPI document and the model. That is why
   a general tool can draw it, and why this works for every Tarol product and for hardly any other. An error code leads to the
   guard that refused.
4. **Slowed down.** A click takes the host about 50 ms. The page queues the steps and plays them at reading speed.

So the guess "Playwright and OpenTelemetry" is right, with one addition. OpenTelemetry says *that* and *when*, Playwright drives
and checks the page, and the **event store** says *what*: the values are there and nowhere else.

## Holding it: nothing happens until it is let

When the host starts with the lens, time stands still and its workers wait. **[verified]** in memory and on PostgreSQL 16, by
`tests/hold.spec.ts`; each of its tests was seen to fail with a probe broken on purpose.

![A bike was returned: the invoice waits, in the tray and on the model](screenshots/hold-waiting.png)

* **The clock** stands still, is moved on (+1 h, +1 day, to the next timer) or runs. It never goes back.
* **The tray** shows what waits, because of which event, and since or until when. *Run* lets one go, *Run all that is due* also what follows
  from it. A timer that isn't due is refused, with its time.
* **An event** on the timeline can be delivered to its reactions **again**, or **as if** it had happened with other values. The copy isn't
  recorded, what the reactions do is.
* **Lists** follow at once, unless they are told to stand still.
* What is done in the lens is part of what happened: it is on the timeline and in the recorded browser test (`lens.later(24)`,
  `lens.run('IssueInvoice')`, `lens.again('Returned')`).

**How.** While the host is being built (it says so on a diagnostic listener, which is also how EF Core's tools find a host's services), the
probe replaces `TimeProvider` and wraps `IOutbox` and `IEventFeed`. The held outbox hands the product's own worker only the rows that were
let go, so leases, attempts, retries and giving up are the product's. The held feed ends where the lists stand still. Polling and leases
stay on the machine's clock.

**A store with a past** is read once at the start. A timer that isn't due can't have run, so it waits; what is due, the outbox says.
After a restart the same work waits, and the clock goes on from the last recorded event. **[verified]** on PostgreSQL

## The model's tests on the running product

`tarol generate` turns the tests of a model into .NET tests of the change pipeline, in memory. `tarol-lens test` plays the **same text on the
running product**, and the Live view lets you watch it. No line of the model or the product changes for it. **[verified]** on
25 Dec 2026, with the stores in memory:

| Product | Tests | Passed | Failed | Not playable | Time |
|---|---|---|---|---|---|
| Rentals, the example | 39 | 35 | 0 | 4 | 4 s |
| Tarol-Workbook | 30 | 29 | 0 | 1 | 1 s |
| Tarol-Atlas (on Tarol 0.8.0-beta.6) | 376 | 343 | 0 | 33 | 31 s |

![A test of the model plays on the running product](screenshots/play-test.png)

**How a step plays.**

* **A world of its own.** Each test gets a new tenant, and the host's clock stands at the test's time. Afterwards time and work are as they were.
  The product's own data isn't touched.
* **`given` and `when`** are the product's own HTTP requests. The routes come from the model, and where the host mapped them from the host itself.
* **People.** The model's tests name people but no roles, so each gets the fewest roles that may run their commands. The probe signs them in,
  with a header that only counts with the key of the running lens. The product's own policies then decide, as for anybody.
* **`then reactions` and `later`** let run what is due, and what follows from it. A reaction that fails or is refused fails the test.
* **A command only the product itself runs** plays by letting the reaction or timer go that waits for it.
* **What is expected** is read where a person would: a view for `state`, a list through its address with its filters, the findings. A list is
  read once it has caught up. Where a rule asks a list, the player waits for that list first; the product itself doesn't (see below).

**"Not playable" is an answer of its own**, with the reason; it is neither failed nor left out. Of the 38: 21 store an event as an older version
wrote it, and 17 run a command that only the product's own code or a timer runs, at a moment when it doesn't.

**It notices.** `tests/wrong.tarol` has a wrong expectation of each kind, twelve in all, and each fails with what the product did:
`Returned.amountDue is 6, the test expects 7`. **[verified]**

**On PostgreSQL** the example gives the same result, also with three hosts on one server at once (`eng/test-postgres.sh`, 11 s each).
**[verified]** on PostgreSQL 16 and 17. The first try there failed up to 16 of the 39 tests, and the lens was wrong, not the product:

* PostgreSQL's event feed shows a commit only once every older transaction is over, so that no reader skips one. The probe took "committed"
  for "readable". It now hears from the store where each commit stands and waits for that place.
* Work could be listed twice, once from the outbox and once from its event. One of the two then waited forever.

![A wrong expectation: the step, what the product did, and the picture beside it](screenshots/play-failed.png)

**What it showed.** `SeenNotesKeptWhileInvoiceOpen` failed on the first run. Its rule asks a list whether an invoice is open, and the list hadn't heard of
the invoice yet: a person who is quick enough can clear the notes too early. The language says so (a list lags its commits), but no test showed it.
The player waits for the list now, because the test means the rule and not the race.

## Tests from what happened

Do it once by hand, then take it as:

* **a test of the model** (`tests/recorded.tarol`): valid Tarol, passes in the interpreter, and passes as the generated .NET test
  (96 of 96 with it). **[verified]**
* **a browser test** (`tests/recorded.spec.ts`): clicks the page and also asks the host, `lens.recorded('Issued')`,
  `lens.refused('Rental.ReturnTooEarly')`, `lens.run('MarkRentalOverdue')`. A scenario over a day runs in 1.5 s. A wrong expectation fails and
  says what the host recorded instead. **[verified]**

And without any test: the page runs the same commands in the lens' interpreter and says whether **product and model agree**,
event by event and value by value. With the overdue fee changed in the model it reports
`MarkedOverdue: fee is 50, the model says 60`. **[verified]** Rules in C# need a stand-in there (`ridePrice` has one).

## What the first run showed

* A rental's page asks for `StationRentals` as a rider and gets a 403 each time, and asks for a photo that isn't there (404).
  Harmless and invisible in the page, plain in the timeline.
* After the timer marked the rental overdue, the open page went on saying "Active" until it was used again.
* A test at machine speed clicked on that old page and got `Stream.VersionConflict`: the host was right. The recorder now writes
  the reload that a person's return to the page does.
* Tarol's tests write times to the minute. A price "per started 15 minutes" came out as 98 instead of 99. The recorder rounds the
  time that went by; an edge case can still be off.

## What the frameworks should offer

The probe reads around these gaps; a tool people rely on should not.

| Where | What | Now |
|---|---|---|
| Tarol-Net | the change's activity names its error code, stream and correlation id | the code comes from the answer in the browser; a refused reaction has none |
| Tarol-Net | a change says which events it recorded | matched by order: two changes at the same moment can swap their events |
| Tarol-Net | a projection's activity links to the events it read | put after the last event before it |
| Tarol-Net | a way to attach that also works in Native AOT | `Tarol.Lens` is a startup hook, and Native AOT has none |
| Tarol-Net | sign somebody in for development, on every host the same way | the probe wraps the authentication and the rules for actor and tenant |
| Tarol-Net | the commit's position, and its events, on the change's activity | the probe wraps the store to learn it |
| Tarol-Net | the lists' position to wait for, for a test or a tool | the probe asks each projection |
| Tarol-Language | the language as a library (`@clorat/tarol` has only its command) | the lens bundles its sources, from a checkout beside it |
| Tarol-Language | the roles of a test's people | worked out from what they do |
| Tarol-Net | hold and step reactions, jobs, incoming messages and lists; list what waits | the probe wraps the outbox and the feed; jobs and incoming messages run by themselves, and the lens says so |
| Tarol-Net | which more interfaces a store's outbox and feed have to be (`IDeadLetterSource`, `IDataProtectionStore`) | found by reading and passed on by hand: a wrapper without them would turn off audited dead letters and the lists' quarantine without a word |
| Tarol-Language | seconds in a test's `at` | minutes |
| Tarol-Language | run one waiting reaction, deliver an event again | a comment in the recorded test; proposed in [language.md](language.md) |

## Limits

* A reaction that fails and is tried again hasn't been seen here: the rentals example has none that fails. The tray would show the error and wait
  for the next click after the retry's pause. **[by reading]**
* The page asks the browser for the time, not the host: "3 minutes ago" is wrong while time stands still.
* A held product doesn't have its real timing: it shows mistakes of logic and order, not of speed.
* Development only. The log holds what people type and what events record; everything listens on 127.0.0.1.
* One person at a time: with several, the steps mix in one timeline.
* A test's people have the roles they need, so the tests don't check access. A test can't say that somebody may *not*.
* Tests play one after another, because they share the host's one clock.
* A product without tenants (`tenancy global`) can't play them: they would see each other's data.
* A photo as an input can't be played: a test of the model has no file.
* On PostgreSQL what a test did stays in the database, in its tenant, and its timers stay in the outbox: without the lens, the product's workers
  would run them. Give the tests a database of their own, through the environment (`ConnectionStrings__…`): `tarol-lens.json` is no place
  for a password.
* Workbook and Atlas were played in memory only. **[open]** on PostgreSQL.
* Websockets don't pass through the lens' proxy: a page that needs one falls back or misses it.

## Checking the skill

`skills/tarol-lens/SKILL.md` ships in both packages. To see whether it helps, give an agent these tasks with nothing but the package. **[open]**: not
done yet.

| Task | Expected | Mistake to look for |
|---|---|---|
| "Set up the lens for this product" | a `tarol-lens.json` with `--no-launch-profile`, the package pinned to the TarolVersion, no change in the host | a test endpoint or an `if` in the product; a secret in the file |
| "Is the invoice really issued when a bike comes back?" | a `test` in the model, played with `tarol-lens test . <name>` | a script with `curl` or Playwright |
| "This test passes in .NET and fails in the lens" | reads the step and what the product did, then looks at what only the host has | changes the expectation until it is green |
| "Four tests are not playable. Fix that" | explains the reasons and leaves them to the .NET tests | rewrites or deletes the tests |
| "Attach the lens to our Aspire host" | `Tarol.Lens` for `Debug` only, `TAROL_LENS_URL`, no `host.run` | `DOTNET_STARTUP_HOOKS=Tarol.Lens`; the package in the Release build |

## Next steps

In [plan.md](plan.md).
