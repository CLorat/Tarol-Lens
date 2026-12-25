# @clorat/tarol-lens

See a running [Tarol](https://github.com/CLorat/Tarol-Net) product beside its model, hold its time and workers, and play the model's own
tests on it.

```bash
npm install --save-dev --save-exact @clorat/tarol-lens@0.8.0-beta.10
npm pkg set scripts.lens=tarol-lens
npm run lens -- test .      # plays the model's tests on the running product; exit code 1 when one fails
npm run lens -- live .      # the product and its model side by side: http://lens.localhost:4800
npm run lens -- show .      # the model alone: map, flows, lifecycles, access, changes, code
```

`.` is the folder with `tarol.json`. For `test` and `live` it also has `tarol-lens.json`, which says how the product starts:

```json
{
  "host": { "run": "dotnet run --project net/Shop.Host --no-launch-profile", "url": "http://127.0.0.1:5000" },
  "page": { "run": "npm --prefix ui run dev", "url": "http://127.0.0.1:5173" }
}
```

| | |
|---|---|
| `host.run` | starts the host, in this folder. Leave it out when an Aspire AppHost or the IDE starts it, and reference the NuGet package `Tarol.Lens` there |
| `host.url` | where the host listens. `test` starts a host of its own on a free port |
| `page.run`, `page.url` | the product's page, for `live` |
| `page.open` | what it opens, `/` by default |
| `page.as` | its address for a person, with `{user}`, `{roles}` and `{screen}`, when its development sign-in can be told so. Without it the lens tells the host who it is |
| `people` | who is on the stage in `live`, with the roles as the sign-in names them: `{ "ada": ["rider"], "sam": ["staff"] }`. Without it: the people of the model, or one for each role |
| `systems` | the systems outside that the lens plays, such as a payment service: [how](https://github.com/CLorat/tarol-lens/blob/main/skills/tarol-lens/SKILL.md) |
| `env` | more environment variables, in `host` or `page` |
| `title`, `product` | another name; the folder with `tarol.json`, when it isn't this one |

The product's code stays as it is: the lens attaches a probe to the .NET host with `DOTNET_STARTUP_HOOKS`. **For development only.**
Everything listens on 127.0.0.1; the log holds what people type and what the events record.

**Lockstep.** Install the version of the product's `TarolVersion`. It needs Node 22 and, for `test` and `live`, the .NET SDK 11. The
package has no dependencies and runs no install scripts; it ships the skill `tarol-lens` for coding agents in `skills/`.

How it works: [docs/live.md](https://github.com/CLorat/tarol-lens/blob/main/docs/live.md). Licence: AGPL-3.0-only; a commercial
licence is available from the copyright holder.
