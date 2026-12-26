"""What has to be in the two packages, and what must not.  eng/inspect-packages.py <folder> <version>"""
import glob, hashlib, json, os, re, sys, tarfile, zipfile

feed, version = sys.argv[1:]
errors = []
nupkg = os.path.join(feed, f"Tarol.Lens.{version}.nupkg")
tgz = os.path.join(feed, f"clorat-tarol-lens-{version}.tgz")
found = sorted(os.path.basename(f) for f in glob.glob(os.path.join(feed, "*")))
if found != sorted([os.path.basename(nupkg), os.path.basename(tgz)]):
    sys.exit(f"ERROR the folder has {found}")

with zipfile.ZipFile(nupkg) as z:
    nu = {n: z.read(n) for n in z.namelist()}
with tarfile.open(tgz) as t:
    npm = {m.name.removeprefix("package/"): t.extractfile(m).read() for m in t.getmembers() if m.isfile()}

for name, files, need in (("Tarol.Lens", nu, ["lib/net11.0/Tarol.Lens.dll", "build/Tarol.Lens.targets", "icon.png"]),
                          ("@clorat/tarol-lens", npm, ["dist/tarol-lens.js", "dist/agent.js", "dist/pages/index.html", "dist/probe/Tarol.Lens.dll", "THIRD-PARTY-NOTICES.txt", "package.json"])):
    for f in need + ["README.md", "LICENSE", "NOTICE", "skills/tarol-lens/SKILL.md"]:
        if f not in files:
            errors.append(f"{name}: missing {f}")
    for link in re.findall(r"\]\((?!https?://|#)([^)\s]+)\)", files.get("README.md", b"").decode()):
        errors.append(f"{name}: README.md has the relative link {link}, which is broken outside the repository")
    # data of a product, or a path of the machine it was built on
    for f, data in files.items():
        if f.startswith("dist/pages/data") or f.endswith((".map", ".local.json")):
            errors.append(f"{name}: unexpected {f}")
        for path in (os.path.abspath(".").encode(), os.path.expanduser("~").encode() + b"/"):
            if path != b"/" and path in data and not f.endswith(".dll"):
                errors.append(f"{name}: {f} contains the path {path.decode()}")

spec = next(d for n, d in nu.items() if n.endswith(".nuspec")).decode("utf-8-sig")
for field in ("authors", "description", "copyright", "projectUrl", "icon", "readme", "tags", "repository"):
    if not re.search(rf"<{field}[ >]", spec):
        errors.append(f"Tarol.Lens: the nuspec has no <{field}>")
if '<license type="expression">AGPL-3.0-only</license>' not in spec:
    errors.append("Tarol.Lens: the nuspec does not declare AGPL-3.0-only")
if f"/releases/tag/v{version}</releaseNotes>" not in spec:
    errors.append("Tarol.Lens: the release notes don't link to this release")
if f'<dependency id="Tarol" version="{version}"' not in spec:
    errors.append(f"Tarol.Lens: does not depend on Tarol {version}")
package = json.loads(npm["package.json"])
# npm compares it with the repository that publishes, capitals included, when a package comes without a token (docs/release.md)
repository = "https://github.com/CLorat/Tarol-Lens"
if f'<repository type="git" url="{repository}"' not in spec:
    errors.append(f"Tarol.Lens: the nuspec's repository is not {repository}")
if package["repository"]["url"] != f"git+{repository}.git":
    errors.append(f"@clorat/tarol-lens: the repository is {package['repository']['url']}, not git+{repository}.git")
if package["version"] != version or package["license"] != "AGPL-3.0-only" or "dependencies" in package or "scripts" in package:
    errors.append("@clorat/tarol-lens: version, licence, dependencies or scripts are not as they should be")
dll = [hashlib.sha256(f[n]).hexdigest() for f, n in ((nu, "lib/net11.0/Tarol.Lens.dll"), (npm, "dist/probe/Tarol.Lens.dll"))]
if dll[0] != dll[1]:
    errors.append("the two packages carry different builds of the probe")
if b"MPDB" not in nu["lib/net11.0/Tarol.Lens.dll"]:
    errors.append("Tarol.Lens.dll has no embedded debug information")

print(f"Tarol.Lens {version}: {len(nu)} files; @clorat/tarol-lens {version}: {len(npm)} files, {os.path.getsize(tgz) // 1024} kB")
if errors:
    sys.exit("\n".join("ERROR " + e for e in errors))
