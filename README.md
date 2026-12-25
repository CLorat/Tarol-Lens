# Tarol Lens

See what a [Tarol](https://github.com/CLorat/Tarol-Net) product does while it runs: the product on one side, its model on the
other, and every click followed through command, rules, events, reactions and lists, with the values the host recorded.

![The host refuses a return, and the model shows the rule that did it](docs/screenshots/live-refused.png)

This is a **prototype** that proves the idea; [docs/live.md](docs/live.md) says how it works, what it can't do yet and what the
frameworks should offer for it.

```bash
./run.sh            # needs Tarol-Language beside this folder, .NET 11, Node 22, a token for GitHub Packages
                    # then http://127.0.0.1:4800/#rentals-live
npx playwright test --trace off      # the recorded browser test, on the running stage
cd app && npm run replay -- ../recordings/rentals.json   # a recording against the model (curl :4800/log > …)
```

| Path | Content |
|---|---|
| `app/` | the lens: map, flow, lifecycle, trace, play, **live**, access, changes, code |
| `app/src/live.ts` | reads what browser and host said as steps of the model; compares with the interpreter; writes the tests |
| `probe/` | attaches to a Tarol host without changing it (`DOTNET_STARTUP_HOOKS`) |
| `server/` | the proxy before the product, the script it puts into the page, the log |
| `demo/` | the rentals example as a host with reactions and a clock that can jump, and its generated screens |
| `tests/` | the tests recorded from a run: one for the browser, one for the model |

For development only: the log holds what people type and what the events record.
