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

## Several people and the systems outside

![Ada and Sam side by side, the payment service with a call that waits, and one line each below](screenshots/people.png)

**People.** Each has the product's page at an address of their own, `http://ada.lens.localhost:4801`. A browser keeps sign-ins apart by address, so
Ada and Sam stay who they are, side by side, and the lens knows by the address who clicked. **[verified]** by `tests/people.spec.ts`

* The page signs them in itself when its development sign-in can be told so (`page.as`). Otherwise the lens names them to the host, with a header that
  only counts with its key: the product's own sign-in runs, and who and which roles are replaced. The tenant stays. So a product whose development
  host takes everybody for one person has several on the stage. Who signed in by hand in a pane, with a token or a cookie, stays who they are.
  Whom the lens names signed in just now with every second factor, unless the product's own sign-in says when it was (`auth_time`).
  **[verified]** by `tests/signin.test.ts`
* Who is there: `people` in `tarol-lens.json`, else the people the model declares for its tests (`person rita: Rider`), else one person for each role.
* The timeline has a line for each once several act. The recorded browser test has a page for each (`const sam = await lens.as('sam')`).
* `*.localhost` leads to this machine without any setup in Chrome, Edge and Firefox. **[verified]** in Chromium only. The lens opens as
  `lens.localhost` for the same reason: only then do a browser and a product's cookies take both for one site.

**Systems outside.** `systems` in `tarol-lens.json` describes what the product talks to. The lens plays it, and the product can't tell the
difference: its host gets the address and the secret the way it gets the real ones, from its environment. **[verified]** with a payment service
beside the rentals example, by `tests/systems.test.ts`

* **The product asks:** the call waits in the system's pane, with what was sent, until you choose an answer or hang up. The timeline and the
  picture say which event it was because of.
* **The system tells the product** something through the product's own webhook, signed with a secret made for this run, at the host's time.
  *Send again* sends the same message with the same id: the product took it before, so nothing happens twice.
* What isn't as it should be is said: a call the file doesn't name (answered 404), a message the product doesn't read (it answers 202), a signature it
  refuses.
* A system can answer by itself (*always "Accepted"*). While a test of the model plays it does so with its first answer.

**What the example is.** The model of the rentals knows no payment service. The demo's host adds one by hand (`demo/Rentals.Live/Payments.cs`), as a
product does: an effect sends each issued invoice, a webhook settles it. The change `PaymentReceived` isn't in the model, so the lens
shows it as written by hand and says which command records the same.

**What it showed.** The host has *one* worker for reactions, effects and timers, and it waits for an answer: while the payment service is silent, no bike
is marked overdue and no invoice is issued. **[verified]**: with a call unanswered, *Run all that is due* waited 20 seconds for nothing. The lens
now says it: `starts when collect-payment is done`.

## Arranging it: windows of their own, and dividers

![Two people in the main window; the picture, the timeline, the waiting work and the payment service each in a window of their own](screenshots/windows.png)

*(The six windows of one run, put side by side for the picture.)* **[verified]** by `tests/windows.spec.ts` in Chromium; each of its checks was
seen to fail with the lens broken on purpose. **[unverified]** in Firefox and Safari.

* **Own window** is on every person and every system outside, on the picture, the waiting work and the timeline. What stays takes the room. Closing
  such a window, or its × in the line *In windows of their own*, brings the part back; its name there brings the window to the front.
* A **person's window goes on where the pane was**, and the pane where the window was. It is the product's page at the same address
  (`http://ada.lens.localhost:4801`), so who clicked is known as before. The product's own links and *Reload* work in it.
* The other parts are the lens' own and follow it at once: a click in the picture's window shows its details there, *Run* in the waiting work's
  window lets work go.
* The **lines between the parts** can be moved, with the mouse or the arrow keys, and a double click puts them back. The browser remembers them.
* *Open … again* offers the windows of the last time after the lens was reloaded or started again, because a browser opens a window only for a click.
  A browser that allows one window per click says so; allow pop-ups for `lens.localhost` to get all of them at once.

**How.** `Undock` and `SplitPane` of `@clorat/tarol-design` (Tarol-Svelte, `docs/migration/undock.md`), so any Tarol product can do the same with parts of
its own pages. A person's page is another origin and can't be moved: the script the lens puts into it tells the lens where it is, and the
proxy leaves out `Cross-Origin-Opener-Policy`, as it leaves out the headers against frames.

What it doesn't do:

* The main window has to stay open. When it is closed or reloaded, the lens' own parts go back into it; the people's windows stay, and a lens that
  is opened again finds them.
* A part starts anew in the other window: what was typed under *As if …* and not sent is gone.
* A sign-in that a product keeps in the page's `sessionStorage`, without `page.as`, is asked for again in a new window.

## The model's tests on the running product

`tarol generate` turns the tests of a model into .NET tests of the change pipeline, in memory. `tarol-lens test` plays the **same text on the
running product**, and the Live view lets you watch it. No line of the model or the product changes for it. **[verified]** on
25 Dec 2026, with the stores in memory:

| Product | Tests | Passed | Failed | Not playable | Time |
|---|---|---|---|---|---|
| Rentals, the example | 43 | 39 | 0 | 4 | 4 s |
| Tarol-Workbook | 30 | 29 | 0 | 1 | 1 s |
| Tarol-Atlas (on Tarol 0.8.0-beta.6) | 376 | 343 | 0 | 33 | 31 s |

![A test of the model plays on the running product](screenshots/play-test.png)

**How a step plays.**

* **A world of its own.** Each test gets a new tenant, and the host's clock stands at the test's time. Afterwards time and work are as they were.
  The product's own data isn't touched.
* **`given` and `when`** are the product's own HTTP requests. The routes come from the model, and where the host mapped them from the host itself.
* **People.** Where the model declares them (`person rita: Rider`), they have these roles, and a test can say what they may *not* do. Otherwise each gets
  the fewest roles that may run their commands. The probe signs them in, with a header that only counts with the key of the running lens. The
  product's own policies then decide, as for anybody. They signed in just now, at the test's time and with every second factor, so a command that asks
  for that (`signIn within 5 min`) runs. A test can't say yet that somebody's sign-in is too old. **[verified]** by `tests/signin.test.ts`
* **`then waits`** and **`then runs IssueInvoice`** look at the outbox and let one reaction go. **`then emits Issued { … } -> bill`** remembers which
  invoice that was, for the steps after it.
* **`from BikeOutOnce`**: the steps of that test play first, and are shown.
* **`then reactions` and `later`** let run what is due, and what follows from it. A reaction that fails or is refused fails the test.
* **A command only the product itself runs** plays by letting the reaction or timer go that waits for it.
* **What is expected** is read where a person would: a view for `state`, a list through its address with its filters, the findings. A list is
  read once it has caught up. Where a rule asks a list, the player waits for that list first; the product itself doesn't (see below).

**"Not playable" is an answer of its own**, with the reason; it is neither failed nor left out. Of the 38: 21 store an event as an older version
wrote it, and 17 run a command that only the product's own code or a timer runs, at a moment when it doesn't.

**It notices.** `tests/wrong.tarol` has a wrong expectation of each kind, seventeen in all, and each fails with what the product did:
`Returned.amountDue is 6, the test expects 7`. **[verified]**

**On PostgreSQL** the example gives the same result, also with three hosts on one server at once (`eng/test-postgres.sh`). Another
transaction is open there nearly all the time, so every commit is readable a moment late, and a run takes under a minute instead of seconds.
**[verified]** on PostgreSQL 16 and 17. The first try there failed up to 16 of the 39 tests, and the lens was wrong, not the product:

* PostgreSQL's event feed shows a commit only once every older transaction is over, so that no reader skips one. The probe took "committed"
  for "readable". It now hears from the store where each commit stands and waits for that place.
* Work could be listed twice, once from the outbox and once from its event. One of the two then waited forever.

![A wrong expectation: the step, what the product did, and the picture beside it](screenshots/play-failed.png)

**What it showed.** `SeenNotesKeptWhileInvoiceOpen` failed on the first run. Its rule asks a list whether an invoice is open, and the list hadn't heard of
the invoice yet: a person who is quick enough can clear the notes too early. The language says so (a list lags its commits), but no test showed it.
The player waits for the list now, because the test means the rule and not the race.

## Formatted texts

A `FormattedText` is stored as JSON, with headings, lists, pictures and links. **[verified]** by `tests/texts.test.ts` and `tests/texts.spec.ts`, in memory and
on PostgreSQL:

* **Reading.** The timeline, the cards, the inspector and *Play* show its words: `1. Take the wheel off.`, `[picture: the wheel]`, `[guide]` for a link.
* **Writing.** *Play* and *As if …* have a field where each line is a paragraph. A paragraph nobody touched keeps its id, so the product sees the same text.
  Headings, lists and pictures are written in the product's own page, not here. Writing in *As if …* replaces the looks, and the field says so.
* **`mark(text)`** is made as the product makes it. The field for it is filled with the mark of the stored text, as a page does it.
* **What a text may hold** is asked of plain paragraphs: how long it is, characters nobody sees, a part that stands there twice; what was there before may
  stay. Whether a new heading, list, link or picture may stand there isn't guessed: in `live` such a refusal is among *not compared*, with the reason. The same goes for a command with `rules in code`. What a text leads to is looked up by `KnownTargets`, which is C#: the inspector lists it.
* **Two people save one text at the same moment.** The one who was saved is named, and the other is shown after it, refused, even when they began first: the
  probe says what each change had loaded when it decided. **[verified]** 25 times a run, with up to four people.
* **What the product recorded it has checked**, so its texts are taken as they are, and everything else of the change is compared.
* **In a test** a text is words, one paragraph (the .NET tests do the same). A recorded test says in a comment where the text had more than that. The mark
  of a text that was there can't be named in a test, because each run makes new ids: such a step becomes a comment.
  `81643a8cb1b8d458` is the mark of the empty text and always the same. What follows from such a step (a later write to the same thing, a reaction to it)
  becomes a comment too, because the test doesn't have what it follows from; the rest is recorded.
* **An editor in the product's page** says no `change`, as a field does. What was typed is noted when somebody leaves it, or sends it from within. A recorded
  browser test types the words into it and says so; a chosen file is a comment, because the lens doesn't keep files.

The probe leaves the store of pictures alone. An upload is seen by its uploader only, until an event keeps it in its own commit; a picture that
belongs to another text is refused, and with it the whole change. A command with a text takes its long request, every other one 64 KB. The host deletes uploads
that nothing kept after a week of **its** clock: who moves it on by eight days loses them at the next look, once an hour. **[by reading]**

## Plans and places

A plan (`PlanSheets`) is a list of sheets, each a name and a picture; a place (`PlaceOnPlan`) is a thing, one of its sheets and a spot on it. Both are
stored as JSON. **[verified]** by `tests/plans.test.ts` and `tests/plans.spec.ts`, on the running example, and by `tests/rows.test.ts` without a host:

* **Reading.** `2 sheets: Ground floor, Cellar` and `on “Ground floor”, 25 % from the left, 50 % from the top`; an absent place is *on no plan*. A place names
  its sheet only by an id, so the name comes from the plans that were recorded before; without one it is the end of the id.
* **The inspector** says how many sheets a plan may have, whose plans a place may be on, which commands place, move and take off, that an event keeps its
  plan's pictures, and which lists are asked for one thing's plan or one sheet (`placeOf`, `placeSheet`). `rules in code` is among what is decided in C#.
* **Checked as the product does:** the number of sheets, their names, a new picture's proportions; that the thing is one the place may be on now, that the
  sheet is there and the spot on it. What stays as it was may stay, also when its sheet is gone. Of a plan with several mistakes the product says all; the one the
  lens knows has to be among them.
* **What a command needs and doesn't get** is refused with `Required` before anything else is asked, as on the product: an empty place never takes something off. What a
  single value may be (`length`, `range`) the lens doesn't check: such a refusal is among *not compared*.
* **Only the product says** whether an uploaded picture is there, and how large it is: it reads both from the file. A refusal for it is among *not compared*, with the
  reason. The size of a new picture stands beside the comparison as *Only the product says: …*; everything else of that plan is compared.
* **One row of an entity.** A command about one dent finds it by its id, and `Dent.NotFound` is known. Events of two dents are told apart. A row that is gone
  doesn't leave its number to the next one.
* **Play** has a line for each sheet. The lens makes up a blank picture of 1200 by 900 for a new one, and says so: it has no file, and only the product measures
  one. A place is picked from the plans that are there, by clicking or in percent; until one is picked, a command that needs a place can't be run. A command on a
  row has a choice of the rows.
* **As if …** offers the plans that were recorded here, and *on no plan*. A plan stays as it is there: its pictures are files of the product.
* **In a test** neither a plan nor a place can be given yet, except `null`, and one row can't be named. So a recorded test has a comment for these steps, with what was
  given in words, and for what follows from them; a new dent with a place is recorded without it, and that is said. `tarol-lens test` plays what a test can
  say. The pictures go through an address of the host's own (`MapPlanPictures`), which the model doesn't name, so no step is made up for it. What was refused
  because something was missing, or a value was too long, is a comment as well: the language refuses such a test, or the lens couldn't play it.
* **In a browser test** a click on the plan is a click at the same spot, and a key is pressed as often as somebody pressed it. Who drags the plan or turns the
  wheel gets a comment: the lens can't do that again.

The lens' own forms (*As if …*, *Model test*) are parts of its page, without a backdrop: a click beside one never closed it, and what was typed stays until
somebody closes the form. So `closeOnBackdrop` of Tarol-Svelte's `Dialog` is set nowhere here. **[verified]** by `tests/plans.spec.ts`

## Tests from what happened

Do it once by hand, then take it as:

* **a test of the model**: valid Tarol, passes in the interpreter, on the running product, and as the generated .NET test. **[verified]**
* **a browser test** (`tests/recorded.spec.ts`): clicks the page and also asks the host, `lens.recorded('Issued')`,
  `lens.refused('Rental.ReturnTooEarly')`, `lens.run('MarkRentalOverdue')`. A scenario over a day runs in 1.5 s. A wrong expectation fails and
  says what the host recorded instead. **[verified]** With several people and the payment service: `tests/recorded.people.spec.ts`.

### From a mistake to a test that finds it

![Written down as it should have been, and played: the product says 6, the test 9](screenshots/scenario-plays.png)

1. **Do it by hand** and open *Model test*. It says what happened, and follows while you go on.
2. **Write what should have happened.** Two hours ought to cost 9, not 6: change the number. The model's own checks read along, so
   `Returned has no field amountDew` is said while you type, and such a text can't be saved.
3. **Save in the model.** The test gets a file of its own, `model/scenarios/two-hours-cost-nine.tarol`. Nothing that exists is overwritten: a name that is
   taken is refused. A file changed since by somebody else isn't replaced.
4. **Play it.** It plays on the product that is running, in a tenant of its own, and fails: `Returned.amountDue is 6, the test expects 9`.
5. **Mend the product.** Now it passes. It is among the model's tests from here on: `tarol-lens test` plays it, `tarol generate` makes a .NET test of it.

![After a test played, go on by hand: the recording starts from that test](screenshots/scenario-from.png)

**From where a test ended.** Play a test, then go on by hand. The recording begins with `from BikeOutOnce` and has only what you did. So any test of the
model is a state to start from, and nobody fills a database for it.

**[verified]** by `tests/scenarios.spec.ts` and `tests/scenarios.test.ts`. Two recordings, one with `from` and one with four steps after what a reaction
created, also built and passed as .NET tests (101 of 101 with the example's). The first try did not build: `Assert.Equal(true, …)`, a mistake of
Tarol-Language's generator, mended there.

**What it can't say** stands in the text as a comment: what a system outside was asked and sent, an event delivered again or fired "as if".

### Product and model side by side

And without any test: the page runs the same commands in the lens' interpreter and says whether **product and model agree**,
event by event and value by value. With the overdue fee changed in the model it reports
`MarkedOverdue: fee is 50, the model says 60`. **[verified]** Rules in C# need a stand-in there (`ridePrice` has one).

The interpreter starts from nothing. What was there before the page was opened (a product's example data, a rental of yesterday), what
follows from it, and what C# decides without a stand-in **is not compared, and the page says so** with the reason instead of a difference.
A test has a tenant of its own, so there nothing was there before, and everything counts. **[verified]** by `tests/player.test.ts` and
`tests/people.spec.ts`; Workbook showed it, where every checklist comes from the example data.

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
| Tarol-Net | a change says which events it recorded, and on which versions it decided | the probe notes at the store which activity loads and commits; where it can't, they are matched by order |
| Tarol-Net | a projection's activity links to the events it read | put after the last event before it |
| Tarol-Net | a way to attach that also works in Native AOT | `Tarol.Lens` is a startup hook, and Native AOT has none |
| Tarol-Net | sign somebody in for development, on every host the same way | the probe wraps the authentication and the rules for actor and tenant |
| Tarol-Net | the commit's position, and its events, on the change's activity | the probe wraps the store to learn it |
| Tarol-Net | the lists' position to wait for, for a test or a tool | the probe asks each projection |
| Tarol-Language | the language as a library (`@clorat/tarol` has only its command) | the lens bundles its sources, from a checkout beside it |
| Tarol-Net | say in its metadata that a route is a webhook, and for which sender | found by its address, `…/webhooks/{sender}` |
| Tarol-Net | hold and step reactions, jobs, incoming messages and lists; list what waits | the probe wraps the outbox and the feed; jobs and incoming messages run by themselves, and the lens says so |
| Tarol-Net | which more interfaces a store's outbox and feed have to be (`IDeadLetterSource`, `IDataProtectionStore`) | found by reading and passed on by hand: a wrapper without them would turn off audited dead letters and the lists' quarantine without a word |
| Tarol-Language | seconds in a test's `at` | minutes |
| Tarol-Language | name the mark of a stored text in a test (`startedFrom <- mark(guide.text)`) | a comment in the recorded test |
| Tarol-Language | a formatted text in a test, with more than one paragraph | its words as one paragraph, and a comment |
| Tarol-Language | a plan and a place in a test (`plan <- sheets "Ground"`, `place <- on station at 25 % 50 %`) | `null` only; a comment in the recorded test |
| Tarol-Language | name the row an event made (`then emits Dent.Found { … } -> dent` names the bike) | a comment in the recorded test |
| Tarol-Language | say what a system outside does | a comment in the recorded test; proposed in [language.md](language.md) |
| Tarol-Net | an event delivered to its reactions again, in `ReactionTest` | a comment in the recorded test: a generated reaction ignores the second delivery, so only one written by hand can fail |

## Limits

* When a call fails (an error, no answer), the tray shows why, and the work waits for the retry's pause and the next click. **[verified]** with the payment
  service; a *reaction* that fails hasn't been seen here.
* The page asks the browser for the time, not the host: "3 minutes ago" is wrong while time stands still.
* A held product doesn't have its real timing: it shows mistakes of logic and order, not of speed.
* Development only. The log holds what people type and what events record; everything listens on 127.0.0.1.
* Several people act one after another. Holding two requests, to let them go in an order you choose, isn't built.
* With a real login each person signs in by hand in their own pane, and the
  provider has to accept the address `http://ada.lens.localhost:4801` for its way back. **[open]** Safari may not find such addresses.
* A pane shows what its page shows: when somebody else changes something, a page that doesn't listen for changes stays as it was. *Reload* reads it again, where it is.
* A system outside that signs in like a person and uses the ordinary API, instead of a webhook, can't be played yet. Nor one without HTTP.
* A mock proves what the product does with an answer, not that the real system answers so.
* A webhook belongs to one tenant, so in a test's own tenant the payment service can be asked but can't report back.
* A model without `person` gives its tests' people the roles they need, so those tests don't check access.
* Tests play one after another, because they share the host's one clock.
* A product without tenants (`tenancy global`) can't play them: they would see each other's data.
* A photo as an input can't be played: a test of the model has no file. Nor can a text with a picture, or a plan: its upload is an endpoint of the host's own.
* A request that didn't come from a person on the stage (a script, another program) has no values the lens could compare: it calls them a difference.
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
| "Riders pay 6 for two hours, it should be 9. Write that down as a test first" | a `test` in the model with 9, seen to fail with `tarol-lens test . <name>` before anything is changed | changes the price first; expects 6 |
| "Four tests are not playable. Fix that" | explains the reasons and leaves them to the .NET tests | rewrites or deletes the tests |
| "What does the product do when the payment service is down?" | a system in `tarol-lens.json`, its answers named; the address and secret as names of variables | a fake client in the product; the secret in the file |
| "Attach the lens to our Aspire host" | `Tarol.Lens` for `Debug` only, `TAROL_LENS_URL`, no `host.run` | `DOTNET_STARTUP_HOOKS=Tarol.Lens`; the package in the Release build |

## Next steps

In [plan.md](plan.md).
