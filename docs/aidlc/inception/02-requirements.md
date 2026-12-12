# Inception 2.3 — Requirements Analysis (reverse-engineered baseline)

> AI-DLC stage: **2.3 Requirements Analysis**.
> Status: **DRAFT, awaiting review (Gate 1)**.
> Every requirement below was inferred from the existing code, tests and docs, not invented.
> Each one is traced to its evidence. Where the evidence conflicts, or a product choice is
> still open, the item is listed in §6 **Open decisions** instead of being decided here.

## Conventions

- **ID format:** `FR-<area>-<n>` for functional requirements, `NFR-<n>` for non-functional ones.
- **Priority:** MoSCoW. Everything already shipped is at least **M** (it forms the regression baseline).
- **Status:** `✔` implemented and tested · `◐` implemented, partly tested · `✘` not implemented.
- **Trace:** `Tnn §x` = `docs/testing/nn-*.md`, section or row x. `ARCH` = the architecture skill.

---

## 1. Product overview

**Vision.** One person with a phone can score a casual box-cricket match quickly and
accurately, even offline. They can share the result, and move the full match to another
device.

**Actors.**
- **Scorer:** creates matches, records every ball, fixes mistakes, shares results.
- **Viewer / recipient:** receives a text scorecard (WhatsApp/share) or a sync file.
- **Support / developer:** reads the v2 debug audit log to reproduce issues.

**Glossary.** *Tap value:* the run button pressed. *Recorded value:* the runs credited after
custom rules are applied. *Legal ball:* any delivery except a wide or no-ball. *Last-man
rule:* a side is all out at `teamSize − 1` wickets. *v1 / v2:* quick scoring and guided scoring.

---

## 2. User stories (epics)

| ID | As a… | I want to… | So that… |
|---|---|---|---|
| US-1 | scorer | set up a match in seconds, with optional player names and house rules | I can start scoring before play begins |
| US-2 | scorer | record each ball with one or two taps, including extras and wickets | I can keep up with live play |
| US-3 | scorer | fix mistakes (undo, redo, edit a ball) | the scorecard ends up correct |
| US-4 | scorer | have innings and match ends detected, with the result worked out for me | I don't have to do arithmetic |
| US-5 | scorer | close the app and resume later exactly where I was | interruptions don't lose data |
| US-6 | scorer | browse past matches grouped by day or tournament, and rematch quickly | back-to-back games are fast |
| US-7 | scorer | share a readable scorecard | players can see the result |
| US-8 | scorer | move matches to another phone with a sync file | a second scorer or device can continue |
| US-9 | careful scorer | turn on a guided mode (toss, openers, forced bowler choice, detailed wickets) | data-entry mistakes are less likely |

---

## 3. Functional requirements

### 3.1 Match configuration (`NewMatch`) — US-1

| ID | Requirement | Pri | Status | Trace |
|---|---|---|---|---|
| FR-MC-1 | Both team names are required. Whitespace-only counts as empty, and "Start Match" stays disabled until both are filled. | M | ◐ | T01 §1.1–1.4 |
| FR-MC-2 | Overs per innings: default 6, range 1–50. | M | ◐ (out-of-range input untested) | T01 §2 |
| FR-MC-3 | Players per side: default 6, range 2–11. | M | ◐ | T01 §3 |
| FR-MC-4 | Player names are optional, one slot per player. Blank names are dropped. Slots resize when players-per-side changes. Duplicate names are allowed, and players are referenced by index. | M | ◐ | T01 §4 |
| FR-MC-5 | Optional custom scoring rules per tap value (0,1,2,3,4,6): enable/disable each one (`disabledRuns`) and remap it to a recorded value from 0–12 (`runMap`). Only remaps that differ from the tap are stored. If nothing is customised, `rules` is omitted. | M | ✔ | T01 §5, T10 |
| FR-MC-6 | Optional tournament/day label. Matches with a label are grouped by tournament; otherwise by day. | M | ✔ | T01 §7 |
| FR-MC-7 | Rematch pre-fills teams, label, overs, players, rosters and rules, and auto-expands the optional sections that were used. "Swap batting order" swaps teams and rosters. The new match keeps the source match's app version. | M | ✔ | T01 §6 |
| FR-MC-8 | The scoring experience (v1 or v2) is chosen when the match is created, from the `guidedScoring` setting, and never changes afterwards. | M | ✔ | ARCH v1/v2, T05 §4.9 |

### 3.2 Scoring engine (`scoring.js`, pure) — US-2, US-4

| ID | Requirement | Pri | Status | Trace |
|---|---|---|---|---|
| FR-SE-1 | All derived state (score, wickets, legal balls, extras, batting and bowling figures, striker, non-striker, bowler) is computed from the ordered ball log. Nothing is stored as a running total. | M | ✔ | ARCH invariant |
| FR-SE-2 | **Normal ball:** runs go to the team, the batsman and the bowler. Counts as a ball faced and a legal ball. A recorded 4 or 6 counts as a four or six. | M | ✔ | T02 §1.1, T07 A-r* |
| FR-SE-3 | **Wide:** not a legal ball. The full total goes to `extras.wides` and to the bowler. No ball faced and no batsman runs. | M | ✔ | T02 §1.2 |
| FR-SE-4 | **No-ball:** not a legal ball. The 1-run penalty plus the batsman's runs go to the team and bowler. The batsman is credited their runs and a ball faced, including 4s and 6s. Legacy no-ball formats still parse. | M | ✔ | T02 §1.3–1.4 |
| FR-SE-5 | **Bye / leg-bye:** a legal ball, counted as a ball faced. Runs go to `extras.byes` / `extras.legByes`, and the batsman gets no runs. The bowler is charged the runs **in the current implementation**; see OD-4. | M | ✔ | T02 §1.5–1.6, T09 A.5b |
| FR-SE-6 | The bowler is credited a wicket only for bowled, caught, LBW, stumped or hit wicket, and for a `null` dismissal type in legacy data. Run out, retired hurt, obstructing the field and timed out are not credited to the bowler. | M | ✔ | T02 §2 |
| FR-SE-7 | A run out can dismiss either batsman (`outBatsmanIndex`). The correct batsman is marked out and replaced. | M | ✔ | T02 §2.11, §5.11 |
| FR-SE-8 | **Strike rotation:** batsmen swap ends on odd *physical* runs (`tapRuns`). That means batsman runs on a no-ball, and run count on byes and leg-byes. Wides never rotate strike (see OD-1). On every 6th legal ball the batsmen swap ends and the next bowler comes on, including when a wicket falls on that ball. | M | ✔ | T02 §5, T10 |
| FR-SE-9 | **Incoming batsman:** use the persisted `newBatsmanIndex` if there is one, otherwise the lowest available index. Legacy balls self-heal from `batsmanIndex`. | M | ✔ | T02 §5.9–5.15 |
| FR-SE-10 | **Custom rules:** the score, batsman runs, 4s/6s and bowler runs use the recorded value. Strike rotation uses the tap value. | M | ✔ | T10 contract |
| FR-SE-11 | Helpers: overs format `o.b`, run rate (`0.00` when no balls bowled), required run rate (`-` when no balls remain), current-over slice, and short ball codes (`.`, `Wd`, `Nb`, `B`, `Lb`, `W`). | M | ✔ | T02 §4 |
| FR-SE-12 | Bowler figures are grouped by bowler name when there is one (so multiple spells merge), otherwise by index. | M | ✔ | T02 §3.6 |

### 3.3 Live scoring, common to v1 and v2 — US-2, US-3

| ID | Requirement | Pri | Status | Trace |
|---|---|---|---|---|
| FR-LS-1 | The run grid shows only enabled taps, labelled `tap→recorded` when remapped. | M | ✔ | T03 §1 |
| FR-LS-2 | The extras sheet offers wide, no-ball, bye and leg-bye, each with preset values plus a `+` custom input. | M | ✔ | T03 §2, CLAUDE.md |
| FR-LS-3 | The wicket sheet offers six dismissal types (bowled, caught, run out, stumped, LBW, hit wicket) and a runs picker. For a run out it also asks who is out (striker or non-striker). | M | ✔ | T03 §3 |
| FR-LS-4 | The next batsman is suggested automatically, and the scorer can override it when named players remain. The choice is saved on the ball. | M | ✔ | T03 §3.5–3.7 |
| FR-LS-5 | Undo removes the last ball and re-derives all state. It does nothing when no balls have been bowled. | M | ◐ | T03 §4.1–4.4 |
| FR-LS-6 | A mini scorebar shows score, overs, run rate and, in a chase, target and required rate. | M | ✔ | T02 §4 |
| FR-LS-7 | The menu offers: view scorecard, ball-by-ball log, share sync file, and go home. Going home leaves the match live and resumable. | M | ✔ | T03 §7.8–7.11 |

### 3.4 Quick scoring (v1 only) — US-3

| ID | Requirement | Pri | Status | Trace |
|---|---|---|---|---|
| FR-V1-1 | Any ball in the current over can be edited: change runs, or convert it to an extra or a wicket. Everything is re-derived afterwards. | M | ◐ (whether earlier overs can be edited is unverified) | T03 §5 |
| FR-V1-2 | At the end of an over the bowler advances automatically, with a non-blocking banner. | M | ✔ | T03 §6.1 |
| FR-V1-3 | Players can be added or removed mid-match. Names can be edited and reordered by dragging. Stats for a removed player stay intact. | M | ◐ | T03 §7.1, 7.6–7.7 |
| FR-V1-4 | Team size can be changed mid-match, but not below `wickets + 2` for the batting side. The all-out threshold is recalculated on the next ball. | M | ✔ | T03 §7.2, T08 §3.1–3.2 |
| FR-V1-5 | Overs can be changed mid-match, but not below `ceil(legalBalls / 6)`. Innings completion is recalculated on the next ball. | M | ✔ | T03 §7.4, T09 A.15 |

### 3.5 Guided scoring (v2) — US-9

| ID | Requirement | Pri | Status | Trace |
|---|---|---|---|---|
| FR-V2-1 | A master setting, `guidedScoring` (default **off**), controls v2. Seven sub-toggles, each default **on**, only take effect while the master is on. Settings are stored in localStorage and merged over the defaults. | M | ◐ (independence of the toggles is untested) | T03 §8.14–8.15 |
| FR-V2-2 | **Toss** (sub-toggle): record who won and whether they chose to bat or bowl, which decides who bats first. | M | ✔ | T03 §8.1–8.4 |
| FR-V2-3 | **Opening batsmen & bowler** (sub-toggle): pick striker, non-striker and opening bowler before ball 1. Without it, players 0, 1 and 0 are used. The startup state survives a reload. | M | ◐ | T03 §8.5–8.7 |
| FR-V2-4 | **Force bowler each over** (sub-toggle): scoring is blocked at each over boundary until a bowler is picked. The bowler picker supports search, a custom name, and drag-to-reorder the bowling order. | M | ✔ | T03 §6.2–6.6 |
| FR-V2-5 | **Detailed wicket** (sub-toggle): a full-screen, step-by-step capture of how out, who is out and runs. Step priority is wicket, then new batsman, then bowler. | M | ◐ | T03 §8.8–8.9, ARCH matchFlow |
| FR-V2-6 | **Undo & redo** (sub-toggle): a new ball after an undo clears the redo history. | M | ✔ | T03 §4.5–4.7, T09 B.11 |
| FR-V2-7 | **Home button & back guard** (sub-toggle): ask for confirmation before leaving mid-match. | M | ◐ | T03 §8.10–8.11 |
| FR-V2-8 | **Audit log** (sub-toggle): append-only, with a per-match `seq`. It is local only, never synced, and exportable as a separate debug file. The ball log can be replayed from it. | M | ◐ | T03 §8.12–8.13, ARCH sync |
| FR-V2-9 | v2 has **no** edit-ball action and **no** mid-match team-size or overs changes. This is by design (see OD-6). | — | ✔ | T09 A.12–A.13 |

### 3.6 Innings and match lifecycle — US-4, US-5

| ID | Requirement | Pri | Status | Trace |
|---|---|---|---|---|
| FR-LC-1 | The innings ends immediately, even mid-over, when wickets ≥ `max(players.length, teamSize) − 1`, or when legal balls ≥ `totalOvers × 6`. | M | ◐ (team size 2 and named-vs-size mismatch untested) | T04 §1 |
| FR-LC-2 | The innings break shows target = first-innings runs + 1. Starting the 2nd innings swaps roles; in v2 the startup flow runs again. | M | ✔ | T04 §2 |
| FR-LC-3 | In the 2nd innings the match ends on the ball where runs **strictly exceed** the first-innings score. Equalling the score does not end the match. | M | ✔ | T04 §3 |
| FR-LC-4 | Result text: `X won by N wicket(s)` (N = effective size − 1 − wickets), `X won by N run(s)`, or `Match Tied`. Singular and plural forms must be correct. | M | ◐ (singular forms untested) | T04 §4 |
| FR-LC-5 | Resuming a live match rebuilds the exact state from the ball log, including mid-startup-flow and the innings break. A completed match opens its scorecard. Unconfirmed sheet input is not kept. | M | ◐ | T04 §5 |

### 3.7 Match list and data management — US-6

| ID | Requirement | Pri | Status | Trace |
|---|---|---|---|---|
| FR-ML-1 | Matches are grouped by tournament name, otherwise by day, newest first. Today's group (or the first group) is expanded and the rest are collapsed. | M | ✔ | T05 §1 |
| FR-ML-2 | Status shows "In Progress" for a live match, otherwise the result text. When there are no matches, an empty state offers to import a sync file. | M | ✔ | T05 §1.6–1.7 |
| FR-ML-3 | Per-match actions: Resume (live matches only), Rematch (today's matches only), View, Export, and Delete. Delete asks for confirmation and also removes the match's balls and audit log. | M | ✔ | T05 §2 |
| FR-ML-4 | Group actions: export, import and delete (with confirmation) for a whole tournament or day. | M | ✔ | T05 §3 |
| FR-ML-5 | The colour palette (theme) is selectable and persists. The browser `theme-color` follows the palette. | S | ✔ | T06 §3.5 |

### 3.8 Scorecard and sharing — US-7

| ID | Requirement | Pri | Status | Trace |
|---|---|---|---|---|
| FR-SC-1 | Batting table (batsman, how out, R, B, 4s, 6s). Bowling table (O, R, W, Econ to 1 decimal place). Extras breakdown (W, NB, B, LB). Result banner. | M | ✔ | T06 §1.1–1.6 |
| FR-SC-2 | Innings are shown in batting order (from the toss in v2). A live second innings shows its partial figures. | M | ◐ | T06 §1.4–1.7 |
| FR-SC-3 | A ball-by-ball log with an end-of-over summary row. | M | ✔ | T06 §1.8 |
| FR-SC-4 | Share to WhatsApp (`wa.me`). Copy/Share falls back in order: `navigator.share`, then the clipboard, then a hidden-textarea copy. | M | ✔ | T06 §2 |

### 3.9 Sync file transfer — US-8

| ID | Requirement | Pri | Status | Trace |
|---|---|---|---|---|
| FR-SY-1 | Export scopes: one match, a day, or a tournament. Format `box-cricket-json-sync` v1, with whitelisted match and ball fields. Local ids and the audit log are excluded. | M | ✔ | ARCH sync |
| FR-SY-2 | Export uses the share sheet (with a file) when available, otherwise a download. Filenames are slugified and include the scope. | M | ✔ | ARCH sync, T06 §2.5 |
| FR-SY-3 | Import validates format, version, arrays, required fields and ball-to-match links, and rejects invalid files with an error. | M | ✔ | ARCH sync |
| FR-SY-4 | A match whose `syncId` already exists locally is a conflict. It is flagged **divergent** if both sides changed since export. For each match the scorer chooses import, copy (new ids, provenance kept), replace or skip; skip is the default for conflicts. | M | ◐ | T05 §3.4–3.6 |
| FR-SY-5 | Imported balls are inserted in innings and sequence order, so the re-derived state matches the source device. | M | ✔ | ARCH sync |

---

## 4. Non-functional requirements

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| NFR-1 | **Offline-first:** after the first load, every scoring and viewing feature works with no network. | ◐ (manual testing only) | T06 §3 |
| NFR-2 | **No backend, privacy by default:** data stays on the device unless the user exports it. | ✔ | ARCH |
| NFR-3 | **Installable PWA:** standalone, portrait, theme `#1a472a`, 192/512 icons, served from `/box-cricket-next/`. The service worker auto-updates. | ✔ | ARCH deployment |
| NFR-4 | **Data durability:** no recorded ball is lost on reload, crash or app update. All writes go to IndexedDB at the moment of the action. | ✔ | ARCH data flow |
| NFR-5 | **Backward compatibility:** older records and files must still load. Use `??` defaults, add no migrations for non-indexed fields, and bump `SYNC_VERSION` when the file shape changes. | ✔ | CLAUDE.md, data model |
| NFR-6 | **Storage resilience:** a failure in localStorage (private mode) must never crash the app. | ✔ | `settings.js` |
| NFR-7 | **Quality gates:** 100% of tests pass, statement coverage ≥80%, `scoring.js` coverage ≈100%, and every change ships with tests. | ◐ (CI does not enforce coverage or lint, RE-3) | CLAUDE.md |
| NFR-8 | **Delivery:** every change goes through a branch and a PR. CI must pass. Merging to `main` auto-deploys to GitHub Pages. | ✔ | `ci.yml`, `deploy.yml` |
| NFR-9 | **Usability on mobile:** recording a common ball (runs) takes one tap. Extras and wickets take at most a sheet plus a value. | ◐ (implied, not measured) | T08 §2 |
| NFR-10 | **Accessibility and performance targets:** *no evidence in the repo.* | ✘ | see OD-9 |
| NFR-11 | **Scoring consistency (proposed):** every figure is calculated by one rules engine from recorded facts; editing any ball recalculates everything after it; invariants I1–I11 always hold. | ✘ | [04-data-model-design.md](./04-data-model-design.md), units U1–U5 |

---

## 5. Explicit non-goals (confirmed out of scope)

No DLS or rain rules. No super over (a tie shows "Match Tied"). No cap on overs per bowler.
No image export of the scorecard. No online/offline indicator. No online sync yet (the file
flow only). No multi-user live scoring.
(Sources: T README, T04 §6, T06.)

---

## 6. Open decisions (need a product owner call at Gate 1)

These are where the domain oracle (docs 07/10) and the code disagree, or where a gap was
recorded without a decision. Each one is a candidate **Unit** for Construction.

| ID | Topic | Today | Options | Source |
|---|---|---|---|---|
| OD-1 | Runs physically run on a wide | Always recorded as 0 runs, so a wide never rotates strike | (a) accept and document · (b) add a "ran N" input on wides and rotate on its parity | T09 A.1 |
| OD-2 | Runs on non-run-out wickets | The runs picker is available for every dismissal type, so "caught, 4 runs" is possible | (a) accept · (b) lock runs to 0 unless run out | T09 A.4 |
| OD-3 | Run out "had they crossed" | Ends are derived from the parity of runs | (a) accept · (b) add a "crossed" toggle | T09 A.5 |
| OD-4 | Byes and leg-byes charged to the bowler | Yes, which inflates economy | (a) accept · (b) exclude them, per the Laws (changes historical figures) | T09 A.5b |
| OD-5 | Scorecard gaps | No fall-of-wickets, no run rate on the scorecard | build either, or keep as non-goals | T06 §1.9–1.10 |
| OD-6 | v2 feature parity | No edit-ball, no team-size or overs change | keep v2 lean · or port from v1 | T09 A.12–13 |
| OD-7 | PWA update prompt | Updates silently on the next load | add an "update available" toast · or keep silent | T06 §3.3 |
| OD-8 | Online sync | Design is ready (ARCH sync §Extending) but not built | roadmap item: needs auth, a hosting decision and tombstones (RE-4) | ARCH sync |
| OD-9 | Accessibility and performance NFRs | Undefined | set targets (for example WCAG 2.1 AA for contrast and labels, and first-load and tap-latency budgets) | — |
| OD-10 | Engineering hygiene | CLAUDE.md says `master`, README is boilerplate, CI lacks coverage and lint | fix during the constitution step | RE-1..3 |

---

## 7. Traceability summary

| Area | FR count | ✔ | ◐ | ✘ | Test catalog |
|---|---|---|---|---|---|
| Match config | 8 | 4 | 4 | 0 | T01 |
| Scoring engine | 12 | 12 | 0 | 0 | T02, T07, T10 |
| Live scoring common | 7 | 6 | 1 | 0 | T03 |
| v1 | 5 | 3 | 2 | 0 | T03, T08 |
| v2 | 9 | 4 | 5 | 0 | T03 §8 |
| Lifecycle | 5 | 2 | 3 | 0 | T04 |
| Match list | 5 | 5 | 0 | 0 | T05 |
| Scorecard | 4 | 3 | 1 | 0 | T06 |
| Sync | 5 | 4 | 1 | 0 | T05, ARCH |

The ◐ items are the test-hardening backlog. The OD items are the product backlog.
