# RAapp native backups

Version 1 is a lossless native file format for the existing independent pain
and swelling ratings. This change is intentionally smaller than the forthcoming
rating, adherence and catch-up redesigns. Browser storage remains IndexedDB.
A backup file is not an automatic sync service.

## File structure

`version` is a positive integer file schema version. Published rating model IDs
have fixed meanings: `swollen-painful-v1` describes the existing -1 (unknown),
0 (none), 1 (slight), 2 (moderate), 3 (severe) ratings for pain and swelling
independently. See `schemas/backup-v1.schema.json` and
`schemas/rating-models/swollen-painful-v1.json`. Runtime validation is in
`js/db.js`; tests compare the model identifiers, keys and allowed scores
to those specifications. A date is one record. Missing dates remain missing,
and missing joint entries and unknown scores must never be inferred from absence.

`data` contains the original joint data, notes, medications, last-updated
timestamp, rating model and daily provenance. Existing days without provenance
are labeled `unknown`, not retrospectively classified. If an old record has
no timestamp, it is represented as null rather than a manufactured date.
`settings` captures the app settings table. Existing stored values are not
rewritten merely by saving a backup. Unrecognized or invalid records fail native validation rather than losing unknown
fields silently. The app offers a separately labeled raw recovery JSON containing
unchanged stored rows (JSON-inexpressible scalar values such as Infinity are
encoded with null placeholders and explicit typed paths in specialValues).
It is not directly restorable and requires explicit correction. Valid restore remains available even if current rows are malformed.

Save Backup downloads the stored snapshot (not unsaved UI edits). Restore
Backup validates the whole file, offers a safety backup of existing records,
previews both date ranges and requires confirmation of complete replacement.
It uses a single transaction spanning both tables. If the underlying records
change after preview, the restore aborts rather than overwriting the changes.
Keep copies of backups outside the browser. There is no native v2 reader yet:
unknown versions and rating models are rejected before any write.

The existing CSV importer is unchanged in purpose in this interim version; it now
rejects invalid dates and ratings before writing, and treats missing ratings as unknown.
Older imports may already have represented unknown as zero; that cannot be inferred
retrospectively.
there is no new CSV migration workflow. Native JSON is the authoritative
restore path going forward. Export CSV remains for analysis. Do not import
a future mixed-model CSV in legacy app builds (older importers treat missing
joint columns as zero).

## Test gates

Run `node --test tests/*.test.cjs` and `npm run test:e2e`. The JSON tests include
exact text and timestamp preservation, unsupported schema, duplicate dates,
invalid values, cancelled restore, simulated rollback, changed-snapshot
rollback and unknown defaults. The browser tests use real Dexie/IndexedDB and
synthetic records. Before promotion, manually confirm both backup/restore
and offline launch on the intended iPhone beta installation, using a copy
of the source backup. Never commit personal backups.

## Agreed next increments (not implemented by this change)

- Version 2 adds one pain-based joint symptom rating, with fixed 0–3 primary
  anchors and optional half-steps (including 0.5, 1.5 and 2.5); unrecorded is
  null and not zero. The scale is an ordinal tracking convention, not a clinical
  disease activity index. It also adds an independent overall daily impact
  rating. The canonical definitions will live in versioned model files.
  Legacy pain maps approximately to the same integer; -1 maps to null, and
  original swelling and pain stay intact. Legacy display is labeled read-only;
  overall impact is unknown. Wide CSV exports retain raw and translated columns
  with data model, conversion version and provenance. Retire CSV import.
- Medication regimen: effective-dated revisions per medication, including
  inactive entries and future/past changes, plus daily adherence and exception
  text in the daily observation. Keep historical medication text unchanged;
  no inferred adherence. Derive due medications on a date from applicable
  revisions and recurrence; support daily, chosen weekdays, every N weeks,
  and calendar-monthly with explicit date anchor and month-end behavior.
  Evaluate a pinned locally bundled recurrence library. No prescribing
  logic, automated loading-dose/taper algorithm or materialized dose table.
- Catch-up separately: blank unrecorded days; explicit Copy from (yesterday
  default), auto-save actual edits with appropriate pending/error indicator,
  per-visit revert, confirmed atomic bulk fill/copy of missing days only,
  provenance and explicit adherence confirmation.
- Rollout: verify the beta ring from the exact pinned commit, save a v1
  backup before introducing v2, reject newer files in older readers; preserve
  recovery access to new-format data. Actual iPhone/production behavior is
  not implied by a passing mock.
