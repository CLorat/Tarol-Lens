---
name: tarol-lens
description: >-
  Use when checking that a running Tarol product does what its model says, when a test of the model passes but the product
  misbehaves, or when setting up tarol-lens.json. Covers the tarol-lens command (live, show, test), its file and the package
  Tarol.Lens. Do not write HTTP or browser scripts for what a test of the model already says.
---
# Tarol Lens: the model's tests on the running product

`tarol generate` turns the tests of a model into .NET tests against in-memory pieces. `tarol-lens test` plays the **same tests on the
real host**: over HTTP, through sign-in, authorization, validation, the store, reactions and lists.

## Rules

1. Write the test in the model (`.tarol`, skill `tarol-model`), not a script. The lens plays it as it is.
2. `tarol-lens.json` stands beside `tarol.json` and says how the product starts. It holds no secrets.
3. Development only. The probe attaches only when the host runs as `Development` and the lens is on this machine.
4. The product is never changed for the lens: no `if` for it, no test endpoint.
5. "Not playable" is no failure and no pass. Read the reason; the .NET test still covers it.

## The file

```json
{
  "host": { "run": "dotnet run --project net/Shop.Host --no-launch-profile", "url": "http://127.0.0.1:5000" },
  "page": { "run": "npm --prefix ui run dev", "url": "http://127.0.0.1:5173", "open": "/", "as": "/?as={user}:{roles}#{screen}" }
}
```

* `run` starts in the folder of the file. Leave it out when somebody else starts that part (an Aspire AppHost, the IDE).
* `--no-launch-profile` matters: a launch profile replaces the address the lens gives the host.
* A product that stores in PostgreSQL gets a database of its own for this: what a test did stays there, its waiting timers too.
* `env` in `host` or `page` adds variables. `page` is only for `live`; `as` only when the page's own development sign-in can take a person
  from the address. Without it the lens tells the host who sits in each pane, unless somebody signed in there by hand. The host needs no sign-in for the
  lens.

* `"people": { "ada": ["rider"], "sam": ["staff"] }`: who is on the stage in `live`, with the roles as the sign-in names them. Without it: the people
  of the model, or one for each role.

## Systems outside

What the product calls, or what calls its webhooks, can be played by the lens. Name what it says; the product stays as it is:

```json
"systems": {
  "payments": {
    "title": "Payment service",
    "address": "Payments__Url",
    "secret": "Webhooks__Senders__payments__Secrets__0",
    "receives": { "POST /payments": { "title": "Collect a payment", "answers": { "Accepted": { "status": 202, "body": { "payment": "{id}" } }, "Down": { "status": 503 } } } },
    "sends": { "Paid": { "webhook": "payments", "type": "payment.succeeded", "version": 1, "data": { "invoice": "{call.invoice}" } } }
  }
}
```

* `address` and `secret` are **names** of the host's variables. The lens fills them: its own address, and a secret made for the run.
* `{call.…}` is a value of the call the message is about, `{id}` a new id. `webhook` is the sender's name in the product's `[Webhook]`.
* In `live` a call waits until somebody answers it. In `test`, and while a test plays, the first answer is given at once.
* While a call waits, everything else goes on: only more calls of the same effect wait once four of them run. A test of the model starts when
  nobody waits any more, because it moves the clock.

## Commands

```bash
npm install --save-dev --save-exact @clorat/tarol-lens        # the same version as TarolVersion
npm pkg set scripts.lens=tarol-lens
npm run lens -- test .                       # every test; exit code 1 when one fails
npm run lens -- test . ReturnPricesTheRide   # one test, with each step
npm run lens -- test . --json lens.json      # the results as JSON
npm run lens -- live .                       # the product beside its model: http://lens.localhost:4800
```

A failure says the step, what was asked, and what the product did:

```text
FAIL ReturnPricesTheRide, 24 ms
       1/4 POST /rentals as rita (rider): 201
       2/4 POST /rentals/{rental}/return-bike as rita (rider): 204
       3/4 ✗ Returned.amountDue is 6, the test expects 7
```

## What a test does there

* It gets a tenant of its own, where nothing has happened, and stands at the test's time. The product's data stays as it is.
* A person has the roles the model declares (`person rita: Rider`). Without that they get the fewest that may run their commands.
  They signed in just now with every second factor: `signIn within 5 min` always lets them through.
* `then reactions` and `later` run what is due; between steps nothing runs by itself.
* A command only a reaction runs is played by letting the waiting reaction go. When none waits, the test isn't playable.
* A list is read after it has caught up.

* A formatted text (`FormattedText`) is its words: one paragraph. `startedFrom <- "81643a8cb1b8d458"` is the mark of the empty text; the mark of any other
  one can't be named, so write over a stored text only in a test that expects the refusal. Headings, lists and pictures are for a browser test.
* A plan (`PlanSheets`) and a place (`PlaceOnPlan`) can't be given in a test, only `null`; nor can a test name one row of an entity. Test what is on no plan, and
  the filters `placeOf` and `placeSheet`; leave placing to a browser test.
* `from OtherTest` plays that test's steps first; `then emits Issued { … } -> bill` names the invoice for the steps after it.

## From a mistake to a test

In `live`: do it by hand, open *Model test*, change what is wrong to what should have happened, *Save in the model*, *Play it*. It fails until the
product is mended. The file is `scenarios/<name>.tarol` in the model's folder; run `tarol generate` after it, and commit both. A comment `// Here …`
marks what the language can't say: a plan, a place, one row of an entity, and what a formatted text had besides its words. What follows from such a step is a comment too. After a test
played, a recording starts `from` it.

## Windows in `live`

*Own window* puts a person, a system outside, the picture, the waiting work or the timeline in a browser window of its own; closing it brings the
part back. The lens' first window stays open. A person's window is the product's page at `http://<name>.lens.localhost:4801`.

## Common mistakes

| Message | Reason |
|---|---|
| `the host did not connect within 3 minutes` | not a Tarol host, not `Development`, or the start command drops `DOTNET_STARTUP_HOOKS` |
| `Tarol Lens is not attached: …` in the host's output | the reason follows; in production that is meant |
| `the host doesn't map POST /…` | the host maps only some modules: the test can't be played there |
| `systems.payments.address is the name of a variable …` | the address or the secret itself stands in the file; write the variable's name |
| `The product has no webhook “payments”` | the host maps none for that sender: `[Webhook("payments", …)]` and `MapChanges()` or `MapModules()` |
| `nobody could read … 403` | the model's roles don't allow anybody of the test to read it |
| *n changes not compared* in `live` | not a difference: it was there before the page was opened, or C# decides it. A test compares everything |
| *not compared*: `whether the text may hold this heading is checked by the product` | no difference: the model's side checks plain paragraphs only |
| *Only the product says*: `how large the picture of …` | no difference: the product reads the size from the uploaded file |
| everybody on the stage is the same person | `page.as` is set, and the page doesn't read it: leave it out |
| `The browser opened no window. …` | allow pop-ups for `lens.localhost` |
| a test fails here and passes in .NET | what only the host has: sign-in, a policy, a reaction, a list, JSON, `KnownTargets`. Watch it with `live` |

## The NuGet package Tarol.Lens

Needed only when the lens doesn't start the host. Reference it in the host project, for `Debug` only, leave `host.run` out of
`tarol-lens.json`, and set `TAROL_LENS_URL=http://127.0.0.1:4800` for the host's process. Its Debug build then attaches by itself; don't set
`DOTNET_STARTUP_HOOKS=Tarol.Lens`, because `dotnet run` gets that variable too and stops.

Native AOT has no startup hooks: run the host as usual (JIT) for the lens.
