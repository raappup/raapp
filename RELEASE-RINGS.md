# RAapp release rings (GitHub Pages)

Proposed endpoints after owner setup and a successful workflow deployment:

- Production: https://raappup.github.io/raapp/ — exact approved main app files, plus generated scoped production worker.
- Ring 1: https://raappup.github.io/raapp/beta/ — explicit beta branch release, separate purple B icon and local database.

GitHub Pages publishes one artifact. The workflow assembles both releases, then uploads and deploys that complete artifact only from main. The beta branch does not deploy independently; after moving the beta branch to a reviewed commit, run **Publish RAapp release rings** manually from main. A main push publishes the approved main revision and current beta branch. The beta ref must exist, and missing/incompatible sources fail before deployment. Beta may be newer than production, but root files are never sourced from beta. Use the build-info.json files and beta build label to identify each deployed revision.

## One-time owner setup (after reviewing the pull request)

1. Keep a CSV backup from production and confirm the existing production site is reachable.
2. Create or verify the explicit beta branch at the intended test release commit.
3. Merge this infrastructure PR only when ready. It does not change the existing main static app files.
4. In Settings → Pages → Build and deployment, select **GitHub Actions** if the repository currently publishes from a branch. Review the `github-pages` environment deployment protection; restrict deployment to main. Run the workflow manually from main, then verify both URLs and the build provenance before importing any data.
5. On iPhone, open the beta URL in Safari, Share → Add to Home Screen. Launch the purple **RAapp Beta** icon first, then import a copy of your CSV. Test only a copy; do not replace the production backup with beta exports. Beta export filenames carry `raapp-beta-export-`.

For a new beta candidate, update the beta branch through the normal review process, run the workflow from main, close/reopen the installed beta app and verify its visible build SHA. To promote, review/merge the candidate through the separate production PR process. To roll back beta, point the beta branch at a previously reviewed release and rerun the workflow. This does not change root production source. A rollback may not reverse an irreversible future schema migration, so retain original backups.

## Isolation and limitations

Both paths intentionally use the same origin. Browser databases and cache storage are origin-scoped, not path-scoped: beta opens `RAapp-beta`, not production `RAapp`, and its manifest and service-worker scope are relative to `/raapp/beta/`. Generated workers use distinct cache families and never match globally; production purges only its old `raapp-vN` and generated production generations. Beta cache cleanup touches only its own generations. Production app/DB code, data format and external Dexie reference are unchanged. Beta bundles the exact lockfile-pinned Dexie locally.

This is practical isolation against accidental mixing, not a security boundary against other same-origin JavaScript. A pre-existing legacy prod worker can delete all caches once before the new scoped worker activates; this does not delete IndexedDB data, and either generated worker repairs its own missing assets during online fallback only when bytes match the SHA-256 hashes embedded in that release. Every precache response is checked before worker activation; mixed or partially propagated assets fail installation. If a missing old asset now serves newer content, the old worker rejects it with HTTP 503 and requests an update rather than silently mixing releases. Open/reopen production and beta online after rollout. Do not infer full offline readiness from synthetic tests; confirm offline/online launch and round trips on the installed device.

Public GitHub Pages serves static code, not user CSV records. No health data is uploaded by the app; storage/import/export remain on the device. Never commit a personal CSV. Do not rely on browser storage as the only copy.

## Local verification

Requirements: Python 3 (standard library), Node.js 22, explicitly chosen production/beta checkouts, beta's installed locked Dexie. Build to a new output directory:

```sh
npm ci --ignore-scripts --prefix /path/to/beta
python3 scripts/build_pages.py --production /path/to/main --production-commit <full-main-sha> \
  --beta /path/to/beta --beta-commit <full-beta-sha> \
  --dexie /path/to/beta/node_modules/dexie --out _site
PAGES_OUTPUT=_site PRODUCTION_SOURCE=/path/to/main BETA_SOURCE=/path/to/beta \
  node --test tests/pages-rings.test.cjs
```

The automated checks use fake data/cache objects and verify actual code and emitted static files. Actual iPhone Home Screen install, offline service worker behavior and user migration require separate testing; they are not implied by a passing mock.
