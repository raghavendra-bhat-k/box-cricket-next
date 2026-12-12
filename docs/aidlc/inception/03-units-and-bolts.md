# Inception 2.7 + 2.9 — Units of Work and Delivery Plan (bolts)

> AI-DLC stages: **2.7 Units Generation** and **2.9 Delivery Planning**.
> Status: **DRAFT, awaiting Gate 2** (backlog and order review).
> Sources: [02-requirements.md](./02-requirements.md) (FRs, NFRs, open decisions),
> [04-data-model-design.md](./04-data-model-design.md) (target model, findings F1–F7).

## How units flow through Construction

Each unit becomes one Spec Kit feature (`specs/NNN-<unit>/`) and one PR, and goes through
gates G3 (spec) → G4 (design) → G5 (tests) → G6 (PR review and merge). See
[../README.md](../README.md) §2.

## Dependency graph

```mermaid
graph LR
  H1["H1 Engineering hygiene"]
  U1["U1 One rules engine + invariants"] --> U2["U2 Reference data + player IDs"]
  U2 --> U3["U3 Fact log + rule flags"]
  U3 --> U4["U4 Corrections + validated replay"]
  U4 --> U5["U5 Calculated views + audit effects"]
  U5 --> L1["L1 Live mode (later)"]
```

H1 is independent and can run in parallel with U1.

## Units

### H1 — Engineering hygiene (OD-10)
| | |
|---|---|
| Goal | Make the repository's own rules true and enforced |
| Scope | CLAUDE.md says `main` (not `master`); a real product README; CI runs `npm run lint` and enforces coverage thresholds (statements ≥ 80%, `src/utils/scoring.js` ≈ 100%); the Spec Kit constitution generated from CLAUDE.md and the NFRs |
| Acceptance | CI fails a PR that drops coverage below the threshold or has lint errors; the constitution lists the principles in 04 §3 |
| Trace | RE-1…RE-3, NFR-7 |
| Risk | Low. The current lint state is unknown and may need fixes first |

### U1 — One rules engine, invariants and safe writes (no data-model change)
| | |
|---|---|
| Goal | One implementation of the cricket rules, checked by invariants, working on today's ball shape |
| Scope | Pure `validate` / `apply` / `replay` modules in `src/engine/`, with an adapter that reads today's ball rows; v1 and v2 screens stop calculating rotation themselves; Dexie transactions for every action; a double-tap lock; invariants I1–I11 (where they apply today) as property-based tests with `fast-check`; fix the v2 edit bug that overwrites `tapRuns` |
| Out of scope | New storage, player IDs, behaviour changes (every existing test stays green) |
| Acceptance | All 382 existing tests pass unchanged; property tests over ≥ 1,000 random matches hold the invariants; live state equals resumed state for every generated match; a double tap records one ball |
| Trace | F3, F4 (edit bug), F5, F7; FR-SE-1…12, NFR-4 |
| Risk | Medium. v1's live rotation differs from replay in some cases (choice of the next batsman), so those differences must be found and decided, not hidden |

### U2 — Reference data and permanent player IDs
| | |
|---|---|
| Goal | Players, teams and tournaments as shared reference data; all history points to IDs |
| Scope | `players`, `teams`, `tournaments` stores (Dexie v3); squads frozen on the match; old index-based matches converted when read; name edits and reordering only change display; remove-player becomes a squad change; the bowler figures key changes from name to ID; NewMatch picks existing players |
| Acceptance | Removing, reordering or renaming a player never changes any past figure (regression tests for F2); legacy matches show identical scorecards after conversion |
| Trace | F2; FR-MC-4, FR-MC-7, FR-V1-3, FR-SE-12 |
| Risk | Medium. Duplicate-player merging is deferred (04 §13 Q4) |

### U3 — Fact log and rule flags
| | |
|---|---|
| Goal | The ball facts and event types from 04 §5, and rule flags frozen per match |
| Scope | The `events` store; the `BallFacts` shape; the `RuleSet` flags (04 §6.2) with defaults from the Gate 1 decisions OD-1, OD-2 and OD-4; an upcaster from legacy balls with a scorecard-equality check; screens write events; capture of fielders (catcher, keeper, run-out fielder); sync format v2, with v1 files imported through the upcaster |
| Acceptance | Every legacy match converts with an identical scorecard, or is listed as an exception; byes off a wide, stumped off a wide and a run out off a no-ball can be recorded; doc 07 anchors pass as table-driven tests |
| Trace | F4, C1; OD-1, OD-2, OD-3, OD-4; FR-SE-*, FR-SY-* |
| Risk | Medium-high: the largest change. The legacy tables are kept read-only for one release |

### U4 — Corrections and validated replay
| | |
|---|---|
| Goal | The editing flow from 04 §9: amend any ball, recalculate forward, resolve conflicts |
| Scope | `BallAmended`, `BallVoided`, `BallRestored`, `BallInserted`, `StrikeCorrected` and `ConfigChanged` events; the striker calculated, with an `observedStrikerId` warning; replay from checkpoints that stops at the first conflict; a conflict-resolution screen; result, status and target calculated (the match row keeps only a cache); undo and redo as events in both modes; v2 gains edit-ball |
| Acceptance | The F1 reproduction gives P0 = 6, P1 = 0; editing a 1st-innings ball updates the target and the result; every conflict code in 04 §6.4 has a test; I10 (determinism) holds for every checkpoint |
| Trace | F1, F6, C2–C4; FR-LS-5, FR-V1-1, FR-V2-6, FR-LC-* |
| Risk | Higher: new UI for conflicts |

### U5 — Calculated views and audit effects
| | |
|---|---|
| Goal | The product owner's per-ball calculated state, and richer summaries |
| Scope | A per-ball after-state view and checkpoints; an effect summary on every correction event; fall of wickets and partnerships on the scorecard (OD-5); the ball-by-ball log reads the views; the debug export includes events and effects |
| Acceptance | Snapshots can be deleted and rebuilt with identical content; each correction shows its effect summary; the scorecard shows fall of wickets and partnerships |
| Trace | C5; OD-5; FR-SC-*, FR-V2-8 |
| Risk | Low |

### L1 — Live mode (later, not scheduled)
Event-stream sync, a scorer lease per match, live viewers, server-side views. It needs its
own Inception (hosting, authentication, cost). See 04 §12 and OD-8.

## Delivery plan (bolts)

| Bolt | Units | Outcome | Gate dependencies |
|---|---|---|---|
| B0 | H1 | Rules enforced in CI; constitution in place | Gate 1 decision on OD-10 |
| B1 | U1 | One engine; consistency safety net; no behaviour change | Gate 2 |
| B2 | U2 | Player identity fixed (F2) | B1 merged |
| B3 | U3 | New fact model; open decisions implemented as rule flags | B2 merged; Gate 1 decisions on OD-1…OD-4 |
| B4 | U4 | Correct edits and recalculation (F1) | B3 merged; Gate 2 answers to 04 §13 Q1–Q3 |
| B5 | U5 | Per-ball views, audit effects, fall of wickets | B4 merged |

**Pilot:** B1 (U1) is the first unit through the full Construction loop, because it carries
no data migration and is protected by the existing test suite.

## Items not in a unit yet
- OD-6 (v2 feature parity): partly covered by U4 (v2 gains edit-ball). Mid-match overs and team-size changes in v2 follow from `ConfigChanged` in U4.
- OD-7 (PWA update prompt) and OD-9 (accessibility and performance targets): candidates for a small UX unit after B1.
- The ◐ test-hardening items in 02 §7: folded into each unit's tests where they touch the same code.
