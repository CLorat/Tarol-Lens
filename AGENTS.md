# AGENTS.md

Instructions for coding agents working in **Tarol-Lens**. `CLAUDE.md` points here. Read `docs/live.md` first.

* The product is never changed for the lens. What the frameworks lack is written down in `docs/live.md` and changed there. What the probe wraps keeps every ability of the original (`Held.cs`).
* Never drop something silently: a change without a known cause is still shown.
* Generated files (`app/public/data/`) are not committed. This repository is public: nothing of private products goes in (they are named in `products.local.json`, which git ignores).
* Every check is proven to fail once (`app/tools/replay.mts` changes the model on purpose).
* Development only: everything listens on 127.0.0.1.
* **Licence.** AGPL-3.0-only plus the owner's commercial licence, like the other Tarol repositories (`LICENSE`, `NOTICE`, `CONTRIBUTING.md` with the CLA; owner, 25 Dec 2026). Do not change them, add no licence headers or other legal claims.
* Commits small, imperative subject, the body explains why.
