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
  from the address. The host needs no sign-in for the lens.

## Commands

```bash
npm install --save-dev --save-exact @clorat/tarol-lens        # the same version as TarolVersion
npm pkg set scripts.lens=tarol-lens
npm run lens -- test .                       # every test; exit code 1 when one fails
npm run lens -- test . ReturnPricesTheRide   # one test, with each step
npm run lens -- test . --json lens.json      # the results as JSON
npm run lens -- live .                       # the product beside its model: http://127.0.0.1:4800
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
* A person of the test gets the fewest roles that may run their commands (the model's tests name no roles).
* `then reactions` and `later` run what is due; between steps nothing runs by itself.
* A command only a reaction runs is played by letting the waiting reaction go. When none waits, the test isn't playable.
* A list is read after it has caught up.

## Common mistakes

| Message | Reason |
|---|---|
| `the host did not connect within 3 minutes` | not a Tarol host, not `Development`, or the start command drops `DOTNET_STARTUP_HOOKS` |
| `Tarol Lens is not attached: …` in the host's output | the reason follows; in production that is meant |
| `the host doesn't map POST /…` | the host maps only some modules: the test can't be played there |
| `nobody could read … 403` | the model's roles don't allow anybody of the test to read it |
| a test fails here and passes in .NET | what only the host has: sign-in, a policy, a reaction, a list, JSON. Watch it with `live` |

## The NuGet package Tarol.Lens

Needed only when the lens doesn't start the host. Reference it in the host project, for `Debug` only, leave `host.run` out of
`tarol-lens.json`, and set `TAROL_LENS_URL=http://127.0.0.1:4800` for the host's process. Its Debug build then attaches by itself; don't set
`DOTNET_STARTUP_HOOKS=Tarol.Lens`, because `dotnet run` gets that variable too and stops.

Native AOT has no startup hooks: run the host as usual (JIT) for the lens.
