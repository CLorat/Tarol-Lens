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
those bytes. A run that stopped half-way can be started again: what is on a feed already is skipped.

## Once, by the owner

* **Settings → Environments → `release`**, with the owner as reviewer.
* **nuget.org:** a Trusted Publishing policy for the repository `tarol-lens`, workflow `release.yml`, environment `release`, new packages
  allowed, glob `Tarol.Lens`; then the repository variable `NUGET_USER` with the nuget.org user name (a variable of the environment is not seen by
  the job's condition).
* **npmjs.org** takes a trusted publisher only for a package that exists. So: release to GitHub Packages, put a short-lived token as
  `NPM_TOKEN` into the environment `release`, start **First npm upload** with the version, add the trusted publisher on npmjs.com (repository
  `tarol-lens`, workflow `release.yml`, environment `release`), set the variable `NPM_PUBLIC` to `true`, and delete the secret, the token and
  `npm-first.yml`.

No token of a public feed is stored afterwards.
