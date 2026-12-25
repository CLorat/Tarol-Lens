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
   feed. No line of the product changes. **[verified]** with the rentals example, stored in memory; with PostgreSQL **[open]**.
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
| Tarol-Net | a development-only package `Tarol.Lens` (`AddTarolLens()`), instead of the startup hook | Native AOT has no startup hooks |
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
* The stage is wired to the rentals example: person and start page are fixed in the code.
* The data of the pictures is generated from a checkout of Tarol-Language beside this one.

## Next steps

In [plan.md](plan.md).
