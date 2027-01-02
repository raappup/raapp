# RAapp release rings (GitHub Pages)

Proposed endpoints after owner setup and a successful workflow deployment:

- Production: https://raappup.github.io/raapp/ — exact approved main app files, plus generated scoped production worker.
- Ring 1: https://raappup.github.io/raapp/beta/ — explicitly pinned beta commit, separate purple B icon and local database.

GitHub Pages publishes one artifact. The workflow assembles both releases, then uploads and deploys that complete artifact only from main. The reviewed, full beta commit SHA lives in `release-rings.json` on main. Both normal main pushes and manual dispatch read that pin and verify the actual beta checkout matches it. Moving the candidate `beta` branch alone does not change or deploy the approved beta. The exact pinned commit must remain available; retain a Git ref to reviewed commits rather than deleting their history. Missing/incompatible sources fail before deployment. This means an incompatible **approved pin** can block a new production deployment as well; the previous deployed artifact remains intact. Preflight the candidate before approving a pin change. Beta may be newer than production, but root files are never sourced from beta. Use the build-info.json files and beta build label to identify each deployed revision.

## One-time owner setup (after reviewing the pull request)

1. Keep a CSV backup from production and confirm the existing production site is reachable.
2. Verify the reviewed beta commit in `release-rings.json`; the beta branch is a candidate branch, not a publishing switch.
3. Merge this infrastructure PR only when ready. It does not change the existing main static app files.
4. In Settings → Pages → Build and deployment, select **GitHub Actions** if the repository currently publishes from a branch. Review the `github-pages` environment deployment protection; restrict deployment to main. Run the workflow manually from main, then verify both URLs and the build provenance before importing any data.
5. On iPhone, open the beta URL in Safari, Share → Add to Home Screen. Launch the purple **RAapp Beta** icon first, then import a copy of your CSV. Test only a copy; do not replace the production backup with beta exports. Beta export filenames carry `raapp-beta-export-`.

For a new beta candidate, prepare the candidate on its own branch. Preflight its exact commit against current main using the build and tests below with a disposable candidate pin file, then review a small PR changing only `release-rings.json` to that full SHA. Merging the pin PR publishes the reviewed beta while leaving root production app source unchanged; manually dispatching **Publish RAapp release rings** reruns the already approved pair, not the candidate branch tip. Close/reopen the installed beta app and verify its visible build SHA. To promote the actual app to production, review/merge the candidate through the separate production PR process. To roll back beta, review a pin-only PR selecting a previously reviewed release commit. A rollback may not reverse an irreversible future schema migration, so retain original backups.

## Isolation and limitations

Both paths intentionally use the same origin. Browser databases and cache storage are origin-scoped, not path-scoped: beta opens `RAapp-beta`, not production `RAapp`, and its manifest and service-worker scope are relative to `/raapp/beta/`. Generated workers use distinct cache families and never match globally; production purges only its old `raapp-vN` and generated production generations. Beta cache cleanup touches only its own generations. Production app/DB code, data format and external Dexie reference are unchanged. Beta bundles the exact lockfile-pinned Dexie locally.

This is practical isolation against accidental mixing, not a security boundary against other same-origin JavaScript. A pre-existing legacy prod worker can delete all caches once before the new scoped worker activates; this does not delete IndexedDB data, and either generated worker repairs its own missing assets during online fallback only when bytes match the SHA-256 hashes embedded in that release. Every precache response is checked before worker activation; mixed or partially propagated assets fail installation. If a missing old asset now serves newer content, the old worker rejects it with HTTP 503 and requests an update rather than silently mixing releases. Open/reopen production and beta online after rollout. Do not infer full offline readiness from synthetic tests; confirm offline/online launch and round trips on the installed device.

Public GitHub Pages serves static code, not user CSV records. No health data is uploaded by the app; storage/import/export remain on the device. Never commit a personal CSV. Do not rely on browser storage as the only copy.

## Local verification

Requirements: Python 3 (standard library), Node.js 22, explicitly chosen production/beta checkouts, beta's installed locked Dexie. Build to a new output directory:

```sh
# Preflight a candidate using a temporary copy of the pin, never edit live main.
# Set its beta_commit to the full candidate SHA after reviewing the candidate.
python3 scripts/release_pin.py /path/to/reviewed-or-candidate-pin.json --checkout /path/to/beta
npm ci --ignore-scripts --prefix /path/to/beta
python3 scripts/build_pages.py --production /path/to/main --production-commit <full-main-sha> \
  --release-pin /path/to/reviewed-or-candidate-pin.json --beta /path/to/beta --beta-commit <full-beta-sha> \
  --dexie /path/to/beta/node_modules/dexie --out _site
PAGES_OUTPUT=_site PRODUCTION_SOURCE=/path/to/main BETA_SOURCE=/path/to/beta RELEASE_PIN=/path/to/reviewed-or-candidate-pin.json \
  node --test tests/pages-rings.test.cjs
```

The automated checks use fake data/cache objects and verify actual code and emitted static files. Actual iPhone Home Screen install, offline service worker behavior and user migration require separate testing; they are not implied by a passing mock.

### Browser checks against the assembled artifact

After building and running the artifact checks above, from main run:

```sh
npm ci --ignore-scripts
npx playwright install chromium
PAGES_OUTPUT=_site npx playwright test -c playwright.pages.config.cjs
```

This serves the real paired artifact under `/raapp/` and `/raapp/beta/` on the same localhost origin, with service workers enabled. Two focused checks cover:

- Same-date user entries remain separate across production and beta reloads, with their own worker scopes and cache generations. The online production Dexie request is supplied by the pinned local test dependency to keep the isolation check independent of CDN uptime.
- Beta can reload and edit data with networking disabled, then reload again and retain the changed entry. No network dependency is mocked for this check.

Production intentionally retains its existing CDN Dexie URL; its offline operation depends on the browser HTTP cache and is not an offline guarantee. This suite does not impose production offline support, nor does it replace iPhone Home Screen testing.
