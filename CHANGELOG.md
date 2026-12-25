# Changelog

All notable changes to Tarol Lens: the npm package `@clorat/tarol-lens` and the NuGet package `Tarol.Lens`. The format follows Keep a
Changelog; versions move in lockstep with Tarol. A pre-release has the section of its version.

## [Unreleased]

### Added

- `tarol-lens live` puts several people on one stage: each has the product's page at an address of their own (`ada.lens.localhost`) and stays signed in
  there, one at a time or side by side. The timeline has a line for each. `people` in `tarol-lens.json` says who, else the model.
- Systems outside the product, such as a payment service, played by the lens: `systems` in `tarol-lens.json`. A call of the product waits for the answer
  you choose; what the system sends goes through the product's own webhook, signed. The lens gives the host the address and a secret made for the run.
- The picture and the timeline show changes that are written by hand and that the model doesn't name.
- A recording can be corrected and saved as a test of the model, `model/scenarios/<name>.tarol`, and played at once: write what should have
  happened, and the test fails until the product does it. The model's checks read along while you type.
- After a test played, go on by hand: the recording starts `from` that test.
- The tests play the new words of the language: `person rita: Rider` (people have the roles the model declares), `then waits`, `then runs`,
  `then emits Issued { … } -> bill` and `from OtherTest`. The recorded test uses them.

### Changed

- `live` prints its address as `http://lens.localhost:4800`. `http://127.0.0.1:4800` still works, but then a browser may keep a product's cookies back.
- *Run all that is due* no longer waits for work that waits for somebody outside.

## [0.8.0]

The first version meant to be installed.

### Added

- `tarol-lens test`: plays the tests of a model on the running product, over its own API, in a tenant and at a time of their own. It says
  why a test can't be played instead of skipping it. Exit code 1 when one fails.
- `tarol-lens live`: the running product beside its model, with time standing still and workers waiting for a click. A test can be
  watched step by step, and all of them played.
- `tarol-lens show`: one or more models as maps, flows, lifecycles, traces, access, changes and code.
- `tarol-lens.json` in the product's repository says how it starts.
- `Tarol.Lens` on NuGet: the probe for a host the lens doesn't start (Aspire, the IDE). It attaches only in Development, to a lens on the
  same machine.
- The skill `tarol-lens` for coding agents, in both packages.
