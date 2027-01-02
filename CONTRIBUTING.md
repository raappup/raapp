# Contributing to RAapp

## Release workflow

This is our intended operating procedure, not yet a GitHub-enforced policy. Keep it lightweight while we establish a reliable release cadence.

- `main` is production. `beta` is the integration/staging branch.
- Normal development pull requests target `beta`. Run automated regression tests, including backup/restore tests where relevant, and review changes before integrating them.
- The published beta is deliberately pinned to an exact reviewed commit in `release-rings.json` on `main`. Advancing the `beta` branch alone does not publish it. After preflight, open a small pin-change PR against `main` to advance the live beta. Verify its build identity and test it on the separate Beta Home Screen app using copied data.
- When the beta candidate is accepted, open a promotion PR from `beta` to `main`. Promote only reviewed, tested changes. The Pages workflow runs from `main` and builds both rings; production app files are sourced from `main`.
- After production promotion, sync `beta` with `main` without implicitly changing the live beta pin. Keep the `beta` branch and reviewed commit references available.

Direct feature PRs into `main` are exceptions, not the default. An urgent production hotfix may target `main` directly; keep it narrowly scoped, review/test it, and sync the fix back to `beta`. Infrastructure and beta-pin changes also target `main` where necessary, as described above.

The first navigation PR (#10) is a bootstrap exception: its already-reviewed commit is published as the first beta, and the existing PR targets main for promotion.

Preserve original backups and never commit personal health records. See [RELEASE-RINGS.md](RELEASE-RINGS.md) for deployment details, rollback limits and validation. Revisit this procedure as we learn from use; add required branch rules/checks when it proves worthwhile.
