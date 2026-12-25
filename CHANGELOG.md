# Changelog

All notable changes to Tarol Lens: the npm package `@clorat/tarol-lens` and the NuGet package `Tarol.Lens`. The format follows Keep a
Changelog; versions move in lockstep with Tarol. A pre-release has the section of its version.

## [Unreleased]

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
