# Tarol Lens

See what a [Tarol](https://github.com/CLorat/Tarol-Net) product does while it runs: the product on one side, its model on the
other, and every click followed through command, rules, events, reactions and lists, with the values the host recorded. Time stands still
and the workers wait: nothing happens until you let it. And the tests your model already has play on the real product;
what you do by hand becomes a new one.

![A test of the model plays on the running product: its text and the product's page on the left, what happened in the model on the right](docs/screenshots/play-test.png)

Each person, each system outside and each part of the picture can have a browser window of its own:

![Two people in the main window; the picture, the timeline, the waiting work and the payment service each in a window of their own](docs/screenshots/windows.png)

```bash
npm install --save-dev --save-exact @clorat/tarol-lens     # the version of your TarolVersion
npm pkg set scripts.lens=tarol-lens
npm run lens -- test .      # plays the model's tests on the running product; exit code 1 when one fails
npm run lens -- live .      # the product beside its model: http://lens.localhost:4800
npm run lens -- show .      # the model alone
```

A `tarol-lens.json` beside `tarol.json` says how the product starts ([npm/README.md](npm/README.md)). The product's code stays as it is.
**For development only**: the log holds what people type and what the events record.

| Package | Runs in | What it is |
|---|---|---|
| `@clorat/tarol-lens` (npm) | Node | the command, the viewer, the player; brings the probe along |
| `Tarol.Lens` (NuGet) | the .NET host | the probe, for a host that something else starts: Aspire, the IDE ([README](probe/Tarol.Lens/README.md)) |

This is a **beta**. [docs/live.md](docs/live.md) says how it works, what it can't do yet and what the frameworks should offer for it,
[docs/plan.md](docs/plan.md) what comes next, [docs/language.md](docs/language.md) what of it belongs into the Tarol language,
[docs/release.md](docs/release.md) how it is released.

## Working on it

Needs the .NET SDK 11 and Node 22. Tarol-Language is used from beside this folder, and cloned there when it is missing.

```bash
./run.sh                    # builds everything and starts the rentals example: http://lens.localhost:4800/#rentals-live
                            # ConnectionStrings__Rentals="Host=…" ./run.sh stores in PostgreSQL instead of memory
npm run typecheck
npm test                    # the player on the running example, and each expectation proven to fail once
eng/test-postgres.sh        # the same on PostgreSQL, three hosts at once (needs Docker)
npm run test:browser        # the held product and the Live view, in a browser
eng/verify-packages.sh      # packs both packages, looks into them and uses each as an application does
```

| Path | Content |
|---|---|
| `server/` | the command: `player.ts` plays the tests, `stage.ts` is the server between page, host and viewer, `project.ts` reads a model |
| `app/` | the viewer: map, flow, lifecycle, trace, play, **live**, access, changes, code |
| `app/src/live.ts` | reads what browser and host said as steps of the model; compares with the interpreter; writes the tests |
| `probe/Tarol.Lens/` | attaches to a Tarol host without changing it, listens, and holds its time, workers and lists |
| `npm/`, `skills/`, `eng/` | the npm package, the skill for coding agents, building and releasing |
| `demo/` | the rentals example as a host with reactions, and its generated screens |
| `tests/` | `*.test.ts` in Node, `*.spec.ts` in a browser |

## Licence

AGPL-3.0-only ([LICENSE](LICENSE), [NOTICE](NOTICE)), like the other Tarol repositories; a commercial licence is available from the
copyright holder. Contributions need a signed CLA ([CONTRIBUTING.md](CONTRIBUTING.md)).
