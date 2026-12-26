# Releasing

On the model of the other Tarol repositories. Two packages, one version, in lockstep with Tarol: a lens is built with the Tarol of its own version.

| Package | Feed | When |
|---|---|---|
| `Tarol.Lens`, `@clorat/tarol-lens` | GitHub Packages | every release |
| `Tarol.Lens` | nuget.org | once the variable `NUGET_USER` is set |
| `@clorat/tarol-lens` | npmjs.org | once the variable `NPM_PUBLIC` is `true` |

## A release

1. Tarol, Tarol-Language and tarol-svelte are released at that version: the lens clones Tarol-Language at `v<version>` and restores Tarol from
   nuget.org.
2. `node eng/release.mjs set-version <version>` and the CHANGELOG, in a pull request. CI builds everything and uses both packages.
3. The owner merges and starts the **Tag** workflow with the version. It creates the tag and starts **Release**, which waits for the environment
   `release`.

`release.yml` runs the whole CI on the tagged commit, packs once, checks the packed files (`eng/verify-packages.sh`), writes the SBOM and publishes
those bytes. What is there already is skipped: a version on a feed, and the GitHub release.

**When a job failed, or a public feed was set up after the release: re-run that job alone** (Actions → the run → the job → *Re-run*). It takes the
packages of the run, which are kept for 30 days, so every feed has the same bytes. A new run builds them again. A job that was skipped reads the
variable again when it is re-run **[verified]** (0.8.0-beta.12 went to nuget.org this way).

## Once, by the owner

* **Settings → Environments → `release`**, with the owner as reviewer.
* **nuget.org** (done 2026-12-26): a Trusted Publishing policy for the repository `Tarol-Lens`, workflow `release.yml`, environment `release`, new
  packages allowed, glob `Tarol.Lens`; then the *repository* variable `NUGET_USER` with the nuget.org user name. As a variable of the environment
  the job is skipped: its condition is read before it enters the environment **[verified]**.
* **npmjs.org** takes a trusted publisher only for a package that exists, so 0.8.0-beta.12 went up with a token (2026-12-26; the workflow for it is
  deleted). What is left: on npmjs.com, the package → Settings → Trusted publisher → GitHub Actions, organization or user `CLorat`, repository
  `Tarol-Lens`, workflow `release.yml`, environment `release`, capitals as written here; then the *repository* variable `NPM_PUBLIC` = `true`.
  Shortly before a release: a new entry may lapse when nothing is published with it for two days **[unverified]**.

No token of a public feed is stored.
