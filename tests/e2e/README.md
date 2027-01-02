Run `npm ci`, `npx playwright install chromium`, then `npm run test:e2e` from the repo root. Tests serve the unchanged static app on loopback. The browser uses real IndexedDB and a pinned local copy of Dexie; offline caching is not covered.

### Coverage by feature

| Feature | Browser checks |
| --- | --- |
| Everyday joint entry | Joint identity and independent ratings, severity cycle, zero vs unknown, day-local save/reload/edit, and retry after a write failure |
| Date navigation | Top/bottom controls, guarded writes during a pending load, and recovery after a failed read |
| CSV and JSON backups | CSV round trip and legacy migration, exact JSON round trip, and safe cancel/replace with existing days and settings |

Run one group: `npm run test:e2e -- tests/e2e/joint-entry.spec.cjs` (or use `date-navigation.spec.cjs` / `backup.spec.cjs`).
