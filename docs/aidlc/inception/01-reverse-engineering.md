# Inception 2.1 — Reverse Engineering (brownfield baseline)

> AI-DLC stage: **2.1 Reverse Engineering** (brownfield only).
> Status: **DRAFT, awaiting review (Gate 1)**.
> Snapshot of `main` @ `047df9b` (2026-07-26). 384 automated tests across 19 test files.

## Sources used

| Source | What it told us |
|---|---|
| `.claude/skills/box-cricket-architecture/` (SKILL.md + 4 references) | Architecture, data model, deployment, sync format |
| `docs/testing/01–06` | Feature behaviour per screen, derived from source + tests (✅/⚠️/❌/🚫 status) |
| `docs/testing/07, 08, 10` | Domain oracle: what correct cricket scoring *should* do, ball by ball |
| `docs/testing/09` | Where the code diverges from the domain oracle, and test gaps |
| `CLAUDE.md`, `.github/workflows/*.yml`, `package.json` | Engineering rules, CI gates, stack |
| `src/settings.js`, `src/App.jsx`, `src/components/Settings.jsx` | Settings defaults, themes |

## 1. What the system is

A **client-only, offline-first PWA** for scoring casual *box cricket* matches on a phone.
There is no backend: all data lives in the browser (IndexedDB via Dexie). Data leaves the
device only when the user exports or shares a JSON sync file or a text scorecard.

- **Users:** one scorer per match, usually on a mobile phone at the ground, often offline.
- **Hosting:** GitHub Pages at `/box-cricket-next/`, deployed by CI on every merge to `main`.
- **Stack:** React 19, Vite 7, Dexie 4, vite-plugin-pwa (Workbox), Vitest, React Testing Library, fake-indexeddb.

## 2. Component inventory

| Layer | Modules | Responsibility |
|---|---|---|
| Shell | `main.jsx`, `App.jsx` | Screen routing via a `screen` state string (no router), theme, import/export orchestration |
| Screens | `MatchList`, `NewMatch`, `Scoring` (v1), `ScoringV2` (guided), `Scorecard`, `Settings` | User-facing flows |
| Shared UI | `MiniScorebar`, `BallLog`, `FlowOverlay`, `StartupFlow`, `PlayerPicker`, `RunOptions`, `DragList`, `Icon` | Reusable pieces |
| Domain (pure) | `utils/scoring.js`, `utils/matchFlow.js` | Scoring math, strike rotation, v2 step sequencing |
| Persistence | `db.js` | Dexie schema v2: `matches`, `balls`, `auditLog` |
| Transfer | `utils/sync.js`, `utils/debug.js` | JSON sync export/import; v2 debug-log export |
| Config | `settings.js`, `vite.config.js` | Guided-scoring toggles (localStorage), PWA manifest, base path |

## 3. The core design decisions to preserve

1. **The ball log is the single source of truth.** Score, wickets, batting and bowling
   figures, striker, non-striker and current bowler are always re-derived from the ordered
   balls (`calculateScore`, `restoreStateFromBalls`). Undo deletes a ball, edit replaces one,
   and resume replays all of them. No mutable counters.
2. **Scored value and strike-rotation value are separate.** `runs` (recorded, after custom
   `runMap`) drives the score. `tapRuns` (physical tap) drives strike rotation.
3. **Two scoring experiences, one data model.** v1 (quick) and v2 (guided) write the same
   tables. The version is stamped on the match at creation and never changes.
4. **The data model is ready for sync.** It has stable `syncId`/`uid`, per-innings
   `sequence`, `createdDeviceId`, `updatedAt` and `deletedAt` tombstones, so online sync can
   be added without a schema change.
5. **Backward compatibility without migrations.** New non-indexed fields are read with
   `??` defaults. The Dexie version is bumped only for index or store changes.

## 4. Observed quality posture

- Pure logic is tested very thoroughly (`scoring.test.js` has about 935 lines).
- The 10 test gaps in doc 09 Part B are closed on branch `feature/test-scenario-coverage-gaps`,
  which is **not yet merged** into `main`.
- CI (`ci.yml`) runs tests and the build on every PR. **It does not enforce the 80% coverage
  bar or lint.** Those are rules in CLAUDE.md, enforced only by convention.
- Requirements were never written down. They exist implicitly in code, tests and the
  docs/testing catalog. This Inception closes that gap.

## 5. Discrepancies found while reverse-engineering

| # | Finding | Suggested handling |
|---|---|---|
| RE-1 | `CLAUDE.md` says to branch from and PR to **`master`**, but the repo's default branch is **`main`** (the architecture skill says `main`) | Fix CLAUDE.md as part of the constitution work |
| RE-2 | `README.md` is still the Vite template boilerplate | Replace it with a product README (small unit) |
| RE-3 | Coverage ≥80% and lint are not enforced in CI | Candidate NFR unit: add `test:coverage` thresholds and `lint` to `ci.yml` |
| RE-4 | `ball.deletedAt` tombstones exist in the schema, but all deletes are hard deletes | Needed only for online sync; record it as a known constraint |
| RE-5 | Four domain divergences are still open product decisions (doc 09 A.1, A.4, A.5, A.5b) | These are listed as **open decisions** in `02-requirements.md` §6 |
