# RAapp regression tests

Tests are grouped by what they protect; there is no target number of tests per group. Test application behavior and known regressions, not standard browser or library internals. Prefer a representative ordinary workflow plus a targeted regression where failure could lose or mislabel data.

| Area | Tests | What they protect |
| --- | --- | --- |
| Everyday entry and persistence | `e2e/joint-entry.spec.cjs` | Independent ratings, selected-day saves, corrections, reopen and retry |
| Date navigation and recovery | `date-load.test.cjs`, `e2e/date-navigation.spec.cjs` | Correct date and entry, unknown days, stale load guards and retry |
| CSV backup | `csv.test.cjs`, `e2e/backup.spec.cjs` | Existing export/import contract, exact text and ratings, historical newline regressions |
| Native JSON backup | `json-backup.test.cjs`, `e2e/backup.spec.cjs` | Exact restore, cancel/replace, invalid data rejection, atomicity and legacy migration |

Run the Node checks with `node --test tests/csv.test.cjs tests/json-backup.test.cjs tests/date-load.test.cjs`. See [browser setup](e2e/README.md) for end-to-end testing. GitHub Actions reports named feature steps; add new test files to the relevant step, or introduce a new step if a distinct feature deserves one. A passing mock test is not proof of real IndexedDB or service-worker behavior. Release-ring artifact and offline checks belong with the separate deployment workflow; the source-app browser suite blocks service workers.
