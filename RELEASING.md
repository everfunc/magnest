# Releasing magnest

**Normal flow.** Merge PRs into `main` with conventional titles (`feat:`, `fix:`…). release-please keeps a
release PR open with the next version and `CHANGELOG.md`. Merging that PR tags `vX.Y.Z`, creates the GitHub
release and starts `.github/workflows/release.yml`, which:

1. tests, then `deno compile`s five binaries (macOS arm64/x64, Linux arm64/x64, Windows x64) and smoke-tests
   the Linux one;
2. attaches `magnest-<target>.tar.gz` / `.zip` and `SHA256SUMS` to the release;
3. **public repo only:** publishes `@everfunc/magnest` and its five `@everfunc/magnest-<os>-<cpu>` packages to
   npm, and updates `Formula/magnest.rb` in `everfunc/homebrew-tap` (stable versions only).

PRs that touch the code or the release path build and smoke-test only. After the first release, remove
`release-as` from `release-please-config.json`.

**By hand (fallback).** Bump `version` in `deno.json` and `.claude-plugin/plugin.json`, update `CHANGELOG.md`,
merge, then Actions → release → Run workflow with the tag `vX.Y.Z` (the tag must exist:
`git tag vX.Y.Z && git push origin vX.Y.Z`, which also triggers the workflow on its own).

## One-time setup (owner)

**GitHub Actions.** Organization `everfunc` → Settings → Actions → General, and repository `magnest` →
Settings → Actions → General: under Workflow permissions, turn on _Allow GitHub Actions to create and approve
pull requests_ (both levels). Without it release-please cannot open its PR. Its PR is opened with
`GITHUB_TOKEN`, so no checks run on it; that is fine while no branch rule requires checks.

**npm (trusted publishing, no token).** npm only lets you configure trusted publishing on a package that
exists, so the first version goes out by hand:

```bash
# from a release's artifacts: Actions → release run → dist (or build locally, see below)
deno run -A scripts/dist.ts npm <version> dist
npm login
for d in dist/npm/magnest-* dist/npm/magnest; do npm publish "$d" --access public; done
```

Then for each of the six packages on npmjs.com: Settings → Trusted publishing → GitHub Actions → organization
`everfunc`, repository `magnest`, workflow `release.yml`. Turn on 2FA for the npm account.

**Homebrew.** Create the public repo `everfunc/homebrew-tap`. Create a fine-grained token with _Contents: read
and write_ on that repo only and save it in `everfunc/magnest` → Settings → Secrets → Actions as
`HOMEBREW_TAP_TOKEN`. Users then run `brew install everfunc/tap/magnest`.

## Building locally

```bash
for t in aarch64-apple-darwin x86_64-apple-darwin aarch64-unknown-linux-gnu x86_64-unknown-linux-gnu; do
  deno compile -A --include templates --include skills --target "$t" -o "dist/$t/magnest" main.ts
done
deno compile -A --include templates --include skills --target x86_64-pc-windows-msvc \
  -o dist/x86_64-pc-windows-msvc/magnest.exe main.ts
```

`--include templates --include skills` is required: `init` reads the templates and `install-skills` copies the
skills (a compiled binary always copies, never links).
