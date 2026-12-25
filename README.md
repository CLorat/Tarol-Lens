# Tarol Lens

See what a [Tarol](https://github.com/CLorat/Tarol-Net) product does while it runs: the product on one side, its model on the
other, and every click followed through command, rules, events, reactions and lists, with the values the host recorded. Time stands still and the workers wait: nothing happens until you let it.

![A bike was returned: the invoice waits for a click, in the tray and on the model](docs/screenshots/hold-waiting.png)

This is a **prototype** that proves the idea; [docs/live.md](docs/live.md) says how it works, what it can't do yet and what the
frameworks should offer for it. [docs/plan.md](docs/plan.md) says what comes next, [docs/language.md](docs/language.md) what of it
belongs into the Tarol language.

```bash
./run.sh            # needs Tarol-Language beside this folder, .NET 11, Node 22
                    # then http://127.0.0.1:4800/#rentals-live
                    # ConnectionStrings__Rentals="Host=…" ./run.sh stores in PostgreSQL instead of memory
npx playwright test --trace off      # the tests of the hold and the recorded one, on the running stage
cd app && npm run replay -- ../recordings/rentals.json   # a recording against the model (curl :4800/log > …)
```

| Path | Content |
|---|---|
| `app/` | the lens: map, flow, lifecycle, trace, play, **live**, access, changes, code |
| `app/src/live.ts` | reads what browser and host said as steps of the model; compares with the interpreter; writes the tests |
| `probe/` | attaches to a Tarol host without changing it (`DOTNET_STARTUP_HOOKS`), listens, and holds its time, workers and lists |
| `server/` | the proxy before the product, the script it puts into the page, the log |
| `demo/` | the rentals example as a host with reactions, and its generated screens |
| `tests/` | the hold's tests, and the tests recorded from a run: one for the browser, one for the model |

For development only: the log holds what people type and what the events record.

## Licence

AGPL-3.0-only ([LICENSE](LICENSE), [NOTICE](NOTICE)), like the other Tarol repositories; a commercial licence is available from the
copyright holder. Contributions need a signed CLA ([CONTRIBUTING.md](CONTRIBUTING.md)).
