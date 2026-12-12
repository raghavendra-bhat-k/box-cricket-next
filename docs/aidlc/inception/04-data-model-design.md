# Inception 2.6 — Domain Design: fact-based data model and rules engine

> AI-DLC stage: **2.6 Domain Design**.
> Status: **Direction approved by the product owner (2026-12-12). Detailed design awaiting Gate 2.**
> Inputs: the data-consistency review (§1), the product owner's design proposal (§2), and
> the merged design they approved (§3 onwards).
> Scope: the target domain model and engine. Delivery is split into units U1–U5 in
> [03-units-and-bolts.md](./03-units-and-bolts.md).

## Contents
1. [Why change: review of the current model](#1-why-change-review-of-the-current-model)
2. [The product owner's proposal, and the corrections agreed](#2-the-product-owners-proposal-and-the-corrections-agreed)
3. [Design principles](#3-design-principles)
4. [Layer 1 — Reference data](#4-layer-1--reference-data)
5. [Layer 2 — The fact log](#5-layer-2--the-fact-log)
6. [Layer 3 — The rules engine](#6-layer-3--the-rules-engine)
7. [Layer 4 — Calculated views](#7-layer-4--calculated-views)
8. [Layer 5 — Audit](#8-layer-5--audit)
9. [Editing and recalculating](#9-editing-and-recalculating)
10. [Consistency invariants](#10-consistency-invariants)
11. [Storage, migration and sync](#11-storage-migration-and-sync)
12. [Readiness for a live app](#12-readiness-for-a-live-app)
13. [Open questions for Gate 2](#13-open-questions-for-gate-2)

---

## 1. Why change: review of the current model

The app's central idea is right: no running totals, and every score is recalculated from
the ball log. But the current model stores some *calculated* values as if they were facts,
and it has no checks. The findings, worst first:

| # | Finding | Effect | Where |
|---|---|---|---|
| F1 | Each ball stores who was on strike (`batsmanIndex`). That is a calculated value frozen when the ball was recorded | Editing an earlier ball credits later runs to the wrong batsman. Reproduced: P0 takes 1 and P1 hits 4; editing the 1 to a 2 should give P0 = 6, P1 = 0, but the scorecard keeps P1's 4 while the calculated crease says P0 is on strike | `scoring.js:188-191`, `Scoring.jsx:149` |
| F2 | Players are identified by their position in the team list | Removing or reordering players moves every past ball to a different player. Bowlers are matched by name, so a rename splits a bowler's figures and duplicate names merge | `Scoring.jsx:466-533`, `scoring.js:69` |
| F3 | Two strike-rotation calculations: v1 works out the crease in its own code, while resume uses `restoreStateFromBalls`. They also pick the next batsman differently | Live state and resumed state can disagree; every rules fix has to be made twice | `Scoring.jsx:158-196`, `scoring.js:179` |
| F4 | Ball fields mean different things per delivery type (`runs`, `extraRuns`) | Some real outcomes can't be recorded (byes off a wide, stumped off a wide, run out off a no-ball). The v2 edit screen overwrites `tapRuns` with the recorded value, breaking rotation under custom rules | `ScoringV2.jsx:298-300` |
| F5 | Database writes aren't atomic, and nothing blocks a double tap | A wicket takes two writes; a crash between them loses the incoming batsman. A double tap records two balls, possibly with the same `sequence` | `db.js:157-167` |
| F6 | The result, the match status and the first-innings score are stored, not recalculated | They go stale if a ball changes afterwards | `endMatch` (both screens) |
| F7 | No consistency checks | Errors go unnoticed, including in imported sync files | — |

## 2. The product owner's proposal, and the corrections agreed

**The proposal.** Store reference data (tournaments, groups, dates, teams, players) once,
with players shared across matches and tournaments. Make the ball the anchor and store
every fact about it (extras, batsman runs, penalties, runs physically run, dismissal
details, fielders, how house rules turn running into score). A set of rules turns facts
into match state. The scorer can go back to any ball, edit a fact, and recalculate forward
ball by ball. Summaries are built from the facts and calculated values. An audit log
records both what happened and how the calculations changed.

**Kept from the proposal:** the ball-first fact log; a shared player list; fielders as
facts; physical runs kept separate from scored runs; a calculated state after every ball;
an audit trail that includes the effect of each change.

**Corrections agreed:**

| # | Correction | Reason |
|---|---|---|
| C1 | Over number, ball number in the over, legality, the bowler credited with a wicket, and "runs to add" are **calculated**, not stored | Each follows from the ball order, the delivery type, the dismissal type or the house rules. Storing them lets them contradict the facts, which is finding F1 again |
| C2 | **Who was on strike is calculated.** A `StrikeCorrected` fact handles real-world exceptions, and an optional *observed* striker is kept as a check, not as the truth | If every ball stored its striker, recalculating forward could never move the strike |
| C3 | Replay **validates** as well as recalculates, and stops with a conflict list when a later fact becomes impossible | An edit can make later balls impossible: the dismissed player isn't at the crease, the innings already ended, or an incoming batsman is missing |
| C4 | Correctness is defined as a **full deterministic replay**. Recalculating from ball N uses checkpoints and is only an optimisation | A pure step function makes "from ball N" and "from the start" give identical results |
| C5 | The audit stores **fact changes, the engine version and an effect summary**, not every calculated value | Calculated values can always be rebuilt |
| C6 | **Engine versioning:** behaviour changes are expressed as rule flags frozen on each match | Old matches stay reproducible after the code changes |

## 3. Design principles

1. **A fact is something the scorer can see happen.** Anything you'd work out with a pencil
   is calculated.
2. **The fact log is append-only.** Edits, undos and insertions are new events that point
   at earlier ones. Nothing is overwritten.
3. **One engine.** One pure, deterministic `apply(state, event, rules)`. No screen, sync
   path or report calculates cricket logic itself.
4. **Check before applying.** `validate(state, event, rules)` runs before every `apply`,
   live and during replay.
5. **Calculated views can be rebuilt.** Snapshots, scorecards and cached values can be
   deleted and recomputed at any time without losing anything.
6. **Behaviour lives in rules, and rules are frozen per match.** House rules and Laws
   choices are explicit flags copied onto the match when it starts.
7. **Identity is permanent.** Players, teams, tournaments, matches and events have permanent
   IDs. Display names are attributes, never references.

## 4. Layer 1 — Reference data

Shared across matches. Editing a name changes only how it is displayed, never history.

```ts
Player     { id: 'pl_<uuid>', name, aliases: string[], mergedInto?: PlayerId,
             createdAt, createdDeviceId }
Team       { id: 'tm_<uuid>', name, defaultPlayerIds: PlayerId[] }        // optional convenience
Tournament { id: 'tn_<uuid>', name, startDate?, endDate? }

Match {
  id: 'mt_<uuid>',                   // also the sync id
  tournamentId?, date, dayKey,       // dayKey stays a calculated, indexed copy of date
  sides: {
    A: { teamId?, name, squad: PlayerId[] },   // squad frozen at match start; changed only by events
    B: { teamId?, name, squad: PlayerId[] },
  },
  rules: RuleSet,                    // frozen copy, see §6.2
  engineVersion: '2.0.0',
  uiMode: 1 | 2,                     // quick or guided scoring (today's appVersion)
  // cached projections for listing only (rebuildable): status, resultText
}
```

- **Duplicate players.** Two offline phones will both create "Ravi". `mergedInto` lets the
  app merge them later, with references resolved when read. No history is rewritten.
- **Matches created with index-based players** get one `Player` per roster slot (named
  `"<Team> #n"` when blank). See §11.

## 5. Layer 2 — The fact log

One ordered, append-only stream per match.

### 5.1 Event envelope

```ts
Event {
  uid: 'ev_<uuid>',        // permanent id, the sync key
  matchId,
  seq: number,             // per-match order, assigned inside the write transaction
  type: EventType,
  payload: …,
  at: ISOString, deviceId, scorerId?,
  schemaVersion: 2,
}
```

### 5.2 Event types

| Type | Payload | Purpose |
|---|---|---|
| `TossRecorded` | `{ wonBy: 'A'\|'B', elected: 'bat'\|'bowl' }` | Decides who bats first |
| `InningsStarted` | `{ innings: 1\|2, battingSide }` | Explicit innings boundary |
| `OpenersChosen` | `{ strikerId, nonStrikerId }` | |
| `BowlerChosen` | `{ bowlerId }` | Start of each over (or a mid-over change) |
| `BallBowled` | see §5.3 | **The anchor fact** |
| `BatsmanIn` | `{ playerId, end?: 'striker'\|'nonStriker' }` | After a wicket. `end` is set only when the scorer overrides the rule |
| `StrikeCorrected` | `{ strikerId }` | When the field doesn't match the arithmetic (short run, scorer error) |
| `RetiredHurt` / `RetiredOut` | `{ playerId }` | Between balls |
| `SquadChanged` | `{ side, add?: PlayerId[], remove?: PlayerId[] }` | Late arrival or departure. History is unaffected |
| `ConfigChanged` | `{ overs?, teamSize?: {A?, B?} }` | Applies **from this point on**, never backwards |
| `BallAmended` | `{ targetUid, facts: Partial<BallFacts> }` | Correction |
| `BallVoided` / `BallRestored` | `{ targetUid }` | Undo and redo |
| `BallInserted` | `{ afterUid, facts: BallFacts }` | A ball that was missed |
| `MatchAbandoned` | `{ reason }` | |

### 5.3 `BallBowled` facts

```ts
BallFacts {
  bowlerId: PlayerId,                          // who actually bowled it
  delivery: 'legal' | 'wide' | 'noBall',
  runsRun: number,                             // completed runs physically run → strike rotation
  boundary: null | 4 | 6,                      // reached the boundary (not run)
  runsTo: 'bat' | 'bye' | 'legBye',            // who the running/boundary runs belong to
                                               //   (on a wide, all such runs are wides)
  overthrowRuns?: number,                      // extra runs from an overthrow
  penaltyRuns?: number,                        // extra penalty runs beyond the automatic wide/no-ball one
  dismissal?: {
    kind: 'bowled'|'caught'|'lbw'|'stumped'|'hitWicket'|'runOut'
        | 'obstructing'|'handledBall'|'timedOut',
    outPlayerId: PlayerId,
    fielderIds: PlayerId[],                    // catcher, keeper, run-out fielder(s)
    end?: 'striker' | 'nonStriker',            // run out: the end where the wicket was broken
    crossed?: boolean,                         // run out / caught: had the batsmen crossed
  },
  observedStrikerId?: PlayerId,                // optional check against the calculated striker (C2)
}
```

**Deliberately not stored (calculated):** over and ball number, legality, scored runs,
which batsman is credited, who is on strike, bowler wicket credit, extras totals.

**What the screen sends for common taps** (with the default rules):

| Scorer action | Facts |
|---|---|
| Tap `1` | `legal, runsRun 1, boundary null, runsTo bat` |
| Tap `4` | `legal, runsRun 0, boundary 4, runsTo bat` |
| Wide, batsmen ran 1 | `wide, runsRun 1, runsTo bat` → 1 penalty + 1 wide; ends cross (fixes OD-1) |
| No-ball, hit for 6 | `noBall, boundary 6, runsTo bat` |
| 2 leg-byes | `legal, runsRun 2, runsTo legBye` |
| Caught | `legal, runsRun 0, dismissal {caught, out: striker, fielders: [catcher]}` |
| Run out going for the 2nd | `legal, runsRun 1, dismissal {runOut, out, end, fielders}` |
| Stumped off a wide | `wide, dismissal {stumped, out: striker, fielders: [keeper]}` (now possible) |

## 6. Layer 3 — The rules engine

### 6.1 Contract

```ts
validate(state, event, rules): Conflict[]            // empty means OK
apply(state, event, rules): State                    // pure, deterministic, no I/O
replay(match, events, { from?: Checkpoint }): { state, snapshots, conflicts }
```

- Pure functions with no dates, randomness or database access, so they're easy to test
  exhaustively and identical on every device or server.
- Both scoring screens, resume, import, reports and (later) live viewers call the same
  engine. This removes finding F3.

### 6.2 `RuleSet` (frozen on the match)

```ts
RuleSet {
  overs, teamSize: { A, B },
  lastManStands: false,                 // today: all out at teamSize − 1
  widePenalty: 1, noBallPenalty: 1,
  runMap: { [tap: number]: number },    // house rule: physical → scored (tap 1 → 2)
  disabledRuns: number[],
  byesChargedToBowler: false,           // OD-4 (today's behaviour = true)
  runsOnNonRunOutWicket: 'reject',      // OD-2: 'reject' | 'allow'
  wideRunsRotateStrike: true,           // OD-1 (today's behaviour = false)
  caughtNewBatterAtStrikersEnd: true,   // Laws 2022; today: decided by crossing
  maxOversPerBowler: null,              // non-goal today; available as a house rule
}
```

The open decisions OD-1, OD-2 and OD-4 from Gate 1 become **default values** for these
flags. Old matches get flags reproducing today's behaviour, so their scorecards don't change.

### 6.3 Scoring of one ball (default rules)

```
scored(f)      = runMap(f.boundary ?? f.runsRun) + (f.overthrowRuns ?? 0)
autoPenalty(f) = wide ? widePenalty : noBall ? noBallPenalty : 0
teamRuns      += autoPenalty + scored + (penaltyRuns ?? 0)
legal          = delivery == 'legal'
batsman:   runs  += scored        if runsTo == 'bat' and delivery != 'wide'
           balls += 1             if delivery != 'wide'
           4s/6s from the scored value (today's contract, doc 10)
extras:    wides   += autoPenalty + scored            if wide
           noBalls += autoPenalty                     if noBall (bat runs go to the batsman)
           byes / legByes += scored                   if runsTo is bye/legBye (and not wide)
bowler:    runs  += autoPenalty + scored  unless runsTo is bye/legBye and !byesChargedToBowler
           balls += 1                     if legal
           wickets += 1                   if dismissal.kind ∈ {bowled, caught, lbw, stumped, hitWicket}
strike:    swap if (boundary == null and runsRun is odd), adjusted by dismissal end/crossed rules
           swap again at the end of the over (every 6th legal ball); next over needs BowlerChosen
innings:   ends when wickets ≥ teamSize − 1 (or teamSize with lastManStands),
           legal balls ≥ overs × 6, or (2nd innings) runs > target − 1
```

### 6.4 Validation (examples of conflicts)

| Code | Rule |
|---|---|
| `NOT_AT_CREASE` | `outPlayerId` must be the striker or non-striker |
| `ALREADY_OUT` | `BatsmanIn` must name a squad player who is not out and not at the crease |
| `NEED_BATSMAN` | A ball after a wicket needs a `BatsmanIn` first (unless the side is all out) |
| `NEED_BOWLER` | The first ball of an over needs a `BowlerChosen` |
| `WRONG_SIDE` | The bowler and fielders must be in the fielding squad |
| `INNINGS_OVER` | No ball after the innings or match has ended |
| `ILLEGAL_DISMISSAL` | Bowled, LBW or caught can't happen off a wide; stumped can't happen off a no-ball, etc. |
| `RUNS_ON_DISMISSAL` | `runsRun > 0` on a non-run-out wicket (if `runsOnNonRunOutWicket == 'reject'`) |
| `DISABLED_RUN` | A tap value listed in `disabledRuns` |
| `STRIKER_MISMATCH` | `observedStrikerId` differs from the calculated striker. This is a **warning**, not a block |

## 7. Layer 4 — Calculated views

All of these can be deleted and rebuilt from Layers 1–3.

| View | Contents | Used by |
|---|---|---|
| **Per-ball after-state** (the product owner's "calculated facts") | `{ uid, seq, innings, over, ballInOver, score, wickets, strikerId, nonStrikerId, bowlerId, deltas: {batsman, bowler, extras}, flags: {overEnded, inningsEnded, matchEnded}, warnings }` | Ball-by-ball log, audit effect summary, test oracle (the doc 07 anchors), checkpoints |
| **Checkpoints** | Full engine state at the end of every over | Fast recalculation from ball N |
| **Scorecard** | Batting, bowling, extras, fall of wickets, partnerships | Scorecard screen, share text |
| **Match summary cache** | `status`, `resultText`, `target` on the match row | Match list only |
| **Player career stats** | Totals across matches by `PlayerId` | Future |

## 8. Layer 5 — Audit

- The **fact log is the audit trail.** It is append-only and amendments point at their target.
- Every `BallAmended`, `BallVoided`, `BallInserted` and `ConfigChanged` event also stores an
  **effect summary**, calculated by comparing the scorecard before and after the replay, for example:
  `{ "batsmen": { "pl_P0": "2→6", "pl_P1": "4→0" }, "team": "unchanged" }`.
- Each match records the `engineVersion` that produced its views.
- Today's v2 `auditLog` table is replaced by the fact log. The debug export stays as a
  support tool.

## 9. Editing and recalculating

```mermaid
sequenceDiagram
  participant S as Scorer
  participant UI as Screen
  participant E as Engine (pure)
  participant DB as Dexie (one transaction)
  S->>UI: edit ball 2.3 (1 run → 2 runs)
  UI->>E: validate(BallAmended) against the state before 2.3
  E-->>UI: ok
  UI->>DB: append BallAmended (seq assigned in the transaction)
  UI->>E: replay from the checkpoint at the end of over 2
  loop each later ball
    E->>E: validate → apply → after-state
  end
  alt a later fact is now impossible
    E-->>UI: conflicts [{at: 4.1, code: NOT_AT_CREASE}, …]
    UI-->>S: conflict wizard (fix, void or insert)
  else all valid
    E-->>UI: new state + snapshots + effect summary
    UI->>DB: store snapshots, checkpoints, summary cache and audit effect (same transaction)
  end
```

- **Replay stops at the first conflict.** Anything after it would be meaningless. The app
  keeps showing the last valid state, and the match is marked *needs attention* until the
  conflict is resolved.
- **A 1st-innings edit** replays the 2nd innings too, because the target may have changed.
  The result can flip, so a completed match can return to *needs attention*.
- **Undo** = `BallVoided` on the last effective ball. **Redo** = `BallRestored`. A new ball
  after an undo makes the voided ball permanently voided.

## 10. Consistency invariants

Checked by property-based tests (random valid matches generated with `fast-check`), after
every replay in development builds, and on every import.

| # | Invariant |
|---|---|
| I1 | Team runs = Σ batsmen runs + Σ extras + penalty runs |
| I2 | Σ extras categories = extras total |
| I3 | Σ bowlers' legal balls = innings legal balls |
| I4 | Σ bowlers' runs = team runs − byes − leg-byes − non-bowler penalties (with `byesChargedToBowler = false`) |
| I5 | Innings wickets = number of batsmen out = number of dismissal facts (retired-hurt excluded) |
| I6 | Σ bowlers' wickets = number of bowler-credited dismissals |
| I7 | Striker ≠ non-striker; both in the batting squad; neither out |
| I8 | Legal balls ≤ overs × 6; wickets ≤ the all-out threshold |
| I9 | No effective event after the innings or match has ended |
| I10 | Determinism: for every checkpoint k, `replay(all) == replay(from k)` |
| I11 | Round trip: `import(export(match))` replays to an identical state |

## 11. Storage, migration and sync

**Dexie version 3** adds new stores. Adding stores is allowed by the convention, which only
forbids migrations for non-indexed fields.

```js
db.version(3).stores({
  matches:     '++id, &uid, date, status, tournamentId',
  balls:       '++id, matchId, innings, over, ballInOver',   // legacy, read-only
  auditLog:    '++id, matchId, seq',                          // legacy, read-only
  players:     '&id, name',
  teams:       '&id, name',
  tournaments: '&id, name',
  events:      '&uid, matchId, [matchId+seq]',
  snapshots:   '[matchId+seq], matchId',                      // rebuildable cache
});
```

- **Converting old data, lazily and reversibly.** The first time a legacy match is opened,
  an *upcaster* converts its ball rows into `BallBowled`, `BatsmanIn` and `BowlerChosen`
  events, and its roster slots into `Player`s. The rules flags are set to reproduce today's
  behaviour, and the match is marked `modelVersion: 2`. The legacy rows are left untouched
  for one release so the change can be rolled back.
- **Checking the conversion.** For every legacy match, the scorecard from the old
  `calculateScore` must equal the one from the new engine (with legacy flags). Matches that
  don't match are listed, not silently converted.
- **Atomic writes.** Each user action is one `db.transaction('rw', …)`: append event(s),
  assign `seq`, update snapshots, the summary cache and audit. The screen holds an
  in-flight lock to stop double taps (F5).
- **Sync format v2** carries the reference data and events. Importing a v1 file goes through
  the same upcaster. Merging is by `uid` and needs no conflict resolution, because
  amendments are events too.

## 12. Readiness for a live app

| Need | How the design covers it |
|---|---|
| Real-time viewers | Subscribe to the event stream and run the same engine locally, or a server builds views. Every screen computes identical numbers |
| Offline scoring that syncs later | Append-only events with permanent `uid`s merge without conflicts |
| Concurrent edits | **One scorer lease per match.** Others are viewers or send proposed `BallAmended` events for the scorer to accept |
| Corrections after the match | `BallAmended` with an effect summary. Viewers see the correction and its effect |
| Cross-match stats and leaderboards | Shared `PlayerId`s across matches and tournaments |
| Code changes over time | Rules frozen per match + `engineVersion` keep history reproducible |
| Server-side scoring | The engine is pure JavaScript with no dependencies, so it runs unchanged in Node |

## 13. Open questions for Gate 2

| # | Question | Proposed default |
|---|---|---|
| Q1 | Stop replay at the first conflict, or collect all conflicts? | Stop at the first; show the count of later balls not yet checked |
| Q2 | Should undo be a `BallVoided` event even for balls never synced, or a hard delete? | Always an event (simpler, one code path) |
| Q3 | `caughtNewBatterAtStrikersEnd` (Laws 2022) as the default for new matches? | Yes |
| Q4 | Where does a duplicate-player merge happen (manual screen, or suggested on import)? | Manual screen first; suggestions later |
| Q5 | Keep legacy `balls`/`auditLog` rows after conversion for how long? | One release, then a cleanup unit |
| Q6 | Should the v1 quick-scoring and v2 guided UIs stay as two screens over one engine? | Yes. `uiMode` only changes the prompts |
