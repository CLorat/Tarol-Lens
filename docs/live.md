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

## Tests from what happened

Do it once by hand, then take it as:

* **a test of the model** (`tests/recorded.tarol`): valid Tarol, passes in the interpreter, and passes as the generated .NET test
  (96 of 96 with it). **[verified]**
* **a browser test** (`tests/recorded.spec.ts`): clicks the page and also asks the host, `lens.recorded('Issued')`,
  `lens.refused('Rental.ReturnTooEarly')`, `lens.later(25)`. A scenario over a day runs in 1.5 s. A wrong expectation fails and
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
| Tarol-Net | a clock that can jump, for development | written in the demo host; each product would need its own |
| Tarol-Language | seconds in a test's `at` | minutes |

## Limits

* Development only. The log holds what people type and what events record; everything listens on 127.0.0.1.
* One person at a time: with several, the steps mix in one timeline.
* The stage is wired to the rentals example: person, start page and clock are fixed in the code.
* The data of the pictures is generated from a checkout of Tarol-Language beside this one.

## Next steps

1. The activities' missing facts in Tarol-Net (the first three rows); they help every trace viewer, not only this one.
2. `tarol lens`: one command that starts the lens for any Tarol product, reading its `tarol.json`.
3. A second product on the stage, with PostgreSQL.
4. In CI: a failed browser test keeps its log, and the lens opens it, so a failure is watched instead of read.
5. Several people: one lane each.
