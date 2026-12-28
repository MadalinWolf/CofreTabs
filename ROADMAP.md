# CofreTabs Development Roadmap

This file tracks incremental, review-gated development tasks. Future tasks are
added here as they are authorized; completed work is recorded only after it has
been implemented and verified.

## Task 001 — Personalization Update: Blush and Obsidian

**Status:** Approved and released as v1.2.0.

Added two selectable themes without changing the existing Dark/Light defaults,
permissions, storage model, or core vault behavior.

### Acceptance criteria

- [x] Blush theme implemented.
- [x] Obsidian theme implemented.
- [x] Existing themes preserved.
- [x] Theme selection and persistence working.
- [x] Library and panel theme synchronization working.
- [x] Existing functionality unaffected.
- [x] Automated checks passed.
- [x] Visual review completed.
- [x] Owner approval received.

### Verification evidence

- `npm test` — 110 tests passing, including new theme persistence, contrast,
  selector, reduced-motion, panel broadcast and vault-metadata checks.
- `npm run build` — successful deterministic build into `dist/`.
- Actual unpacked-extension checks in Chrome 159: selection, IndexedDB
  persistence across restarts, live panel theme broadcasts, and demo
  search/favorite/edit flows.
- Screenshots and machine-readable checks: [`docs/screenshots/task-001/`](docs/screenshots/task-001/).

Owner approval was received on 28 December 2026. The implementation was
versioned as v1.2.0 for release.

## Future tasks

No future roadmap features are marked complete. Encryption, passkeys, Ghost
Mode, hidden folders, nested folders, tags, workspaces, custom accent editors,
custom folder icons, languages, and unrelated redesigns remain out of scope for
Task 001.
