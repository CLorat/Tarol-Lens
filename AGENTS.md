# AGENTS.md

Instructions for coding agents working in **Tarol-Lens**. `CLAUDE.md` points here. Read `docs/live.md` first.

* The product is never changed for the lens. What the frameworks lack is written down in `docs/live.md` and changed there. What the probe wraps keeps every ability of the original (`Held.cs`).
* Never drop something silently: a change without a known cause is still shown.
* This repository is public: nothing of private products goes in, no name, model or picture. A `tarol-lens.json` for one lives in its own repository.
* A step the player can't play is said, with the reason: never passed over, never counted as passed.
* Every check is proven to fail once: a kind of expectation gets a wrong one in `tests/wrong.tarol`.
* Development only: everything listens on 127.0.0.1, the probe attaches only in Development, and only the lens that holds the key names people.
* "Committed" doesn't mean "readable": on PostgreSQL the feed shows a commit late. Whoever reads the feed after a change waits for its
  position (`Stage.Committed`); in memory such a mistake doesn't show, so a change of the probe also runs `eng/test-postgres.sh`.
* The probe is loaded into processes that are no Tarol host (`dotnet run`, an AppHost): `StartupHook` loads no type they may not have.
* Two packages (owner, 25 Dec 2026): what runs in Node goes to npm, what runs in the host to NuGet; both in lockstep with Tarol. `eng/release.mjs
  set-version` moves the version. Never publish, tag or merge by hand: [docs/release.md](docs/release.md).
* Before a commit: `npm run typecheck && npm test && npm run test:browser`, and `eng/verify-packages.sh` when a package changes. A change for
  users goes into `CHANGELOG.md`, and into the skill (`skills/tarol-lens/`) when it changes how the command is used.
* **Licence.** AGPL-3.0-only plus the owner's commercial licence, like the other Tarol repositories (`LICENSE`, `NOTICE`, `CONTRIBUTING.md` with the CLA; owner, 25 Dec 2026). Do not change them, add no licence headers or other legal claims.
* Commits small, imperative subject, the body explains why.
