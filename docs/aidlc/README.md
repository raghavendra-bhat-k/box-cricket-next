# AI-DLC for Box Cricket — Process Plan

How this repo moves from today's implicit, code-first development to an
**AI-Driven Development Lifecycle**: AI drafts every artifact, a human approves it at a gate,
and nothing moves to the next stage without approval.

- **Process model:** AWS AI-DLC ([awslabs/aidlc-workflows](https://github.com/awslabs/aidlc-workflows)),
  phases Inception → Construction → Operation, with an approval gate after every stage.
- **Per-feature tooling:** GitHub Spec Kit ([github/spec-kit](https://github.com/github/spec-kit)),
  spec → plan → tasks → implement → converge, run from Claude Code.

## 1. How the two fit together

AI-DLC defines **what happens and who approves it**. Spec Kit provides **the commands that
produce each artifact** for one change. Spec Kit's brownfield guidance says not to
"document the entire existing system" in specs. That is why the whole-system baseline lives
here in `docs/aidlc/inception/`, as AI-DLC Inception output, and each Spec Kit spec covers
only the change being made.

```mermaid
graph TD
  subgraph INC["Inception (once, then refreshed per release)"]
    RE["2.1 Reverse Engineering<br/>inception/01-reverse-engineering.md ✅ draft"] --> RA["2.3 Requirements Analysis<br/>inception/02-requirements.md ✅ draft"]
    RA --> G1{{"GATE 1<br/>Requirements review"}}
    G1 --> CON["Constitution<br/>/speckit.constitution<br/>(from CLAUDE.md + NFRs)"]
    CON --> UG["2.6 Domain Design + 2.7 Units + 2.9 Delivery Planning<br/>inception/03 + 04 ✅ draft"]
    UG --> G2{{"GATE 2<br/>Backlog & bolt plan review"}}
  end
  subgraph CONS["Construction (repeat per Unit = one Spec Kit feature = one PR)"]
    S["/speckit.specify + /speckit.clarify<br/>spec.md (FR deltas, acceptance criteria)"] --> G3{{"GATE 3<br/>Spec review"}}
    G3 --> P["/speckit.plan + /speckit.checklist<br/>plan.md (functional + NFR design)"]
    P --> G4{{"GATE 4<br/>Design review"}}
    G4 --> T["/speckit.tasks + /speckit.analyze<br/>tasks.md, tests written first"]
    T --> I["/speckit.implement<br/>code + tests on feature branch"]
    I --> BT["Build & Test<br/>npm test · coverage ≥80% · lint · build"]
    BT --> G5{{"GATE 5<br/>Test review (coverage, scenario trace)"}}
    G5 --> PR["Open PR → /code-review"]
    PR --> G6{{"GATE 6<br/>PR review & merge (human)"}}
    G6 --> CV["/speckit.converge<br/>code ⇄ spec in sync; update baseline FRs"]
  end
  subgraph OPS["Operation (already automated)"]
    D["deploy.yml → GitHub Pages"] --> FB["Feedback → new Units"]
  end
  G2 --> S
  CV --> D
  FB -.-> UG
```

## 2. Stage-by-stage definition

| # | AI-DLC stage | Tool / command | Artifact | AI does | Human gate |
|---|---|---|---|---|---|
| 1 | Reverse Engineering | (done by Claude) | `inception/01-reverse-engineering.md` | Read code, docs, tests; describe the system as built | — |
| 2 | Requirements Analysis | (done by Claude) | `inception/02-requirements.md` | Infer FRs and NFRs, trace them to tests, list open decisions | **G1:** approve the baseline, decide OD-1…OD-10 |
| 3 | Practices / constitution | `/speckit.constitution` | Spec Kit constitution file | Turn CLAUDE.md and the NFRs into non-negotiable principles (ball-log invariant, tests with every change, `??` compatibility, offline-first) | Part of G1 |
| 4 | Units Generation + Delivery Planning | (Claude) | `inception/03-units-and-bolts.md` | Split approved ODs and ◐ items into Units, order them into bolts (small delivery batches) | **G2:** approve the backlog order |
| 5 | Functional requirements per Unit | `/speckit.specify`, `/speckit.clarify` | `spec.md` for the feature | Write user stories, FR deltas (reusing baseline IDs), and Given/When/Then acceptance criteria tied to the docs/testing rows | **G3:** spec review |
| 6 | Functional + NFR design | `/speckit.plan`, `/speckit.checklist` | `plan.md`, data-model notes, checklists | Design within the existing architecture: pure logic in `scoring.js`, re-derivation, no counters | **G4:** design review |
| 7 | Code generation | `/speckit.tasks`, `/speckit.analyze`, `/speckit.implement` | `tasks.md`, code, tests | Write tests first from the acceptance criteria, then the code; check consistency | (checkpoint) |
| 8 | Build & Test | `npm test`, `npm run test:coverage`, `npm run lint`, `npm run build` | Test report in the PR | Run the suite and coverage; map new tests to the scenario rows | **G5:** test review |
| 9 | PR review | `gh pr create`, `/code-review` | PR | Self-review, fix findings, keep CI green | **G6:** human approves and merges |
| 10 | Converge | `/speckit.converge` | Updated baseline docs | Bring `02-requirements.md` and `docs/testing` in line with what shipped | — |
| 11 | Operation | `deploy.yml` | GitHub Pages release | Auto-deploy on merge | Feedback creates new Units |

**Gate rule:** at every gate the reply is **Approve** or **Request changes** with comments.
Claude never moves past a gate on its own, and never merges a PR.

## 3. Repository layout (target)

```
docs/aidlc/
  README.md                         ← this plan
  inception/
    01-reverse-engineering.md       ← stage 2.1 (draft)
    02-requirements.md              ← stage 2.3 (draft) — the living requirements baseline
    03-units-and-bolts.md           ← stages 2.7 + 2.9 (draft)
    04-data-model-design.md         ← stage 2.6, domain design (direction approved)
  reviews/                          ← gate decisions log (date, gate, decision, notes)
docs/testing/                       ← existing scenario catalog = test oracle (unchanged)
.specify/                           ← created by `specify init` (scripts, constitution, templates)
specs/NNN-<unit>/                   ← one folder per Unit: spec.md, plan.md, tasks.md, checklists/
.claude/skills/box-cricket-architecture/  ← existing design reference (unchanged)
```

## 4. Tooling decision (to confirm)

| Option | What it means | Trade-off |
|---|---|---|
| **A. Spec Kit + AI-DLC as a written process (recommended)** | `specify init --here --integration claude` on a branch; the gates in this doc are run by convention | Lightweight; fits a solo PWA; one toolchain |
| B. Full AWS `aidlc` harness | `aidlc config --harness claude` installs a `/aidlc` skill, agents, hooks, 5 MCP servers and an `aidlc/` record tree | Most faithful to AI-DLC (33 stages, audit, reviewer agents), but heavy for this size, and it overlaps with Spec Kit |
| C. Spec Kit only | Skip the AI-DLC framing | Loses the Inception baseline and the explicit gates you asked for |

## 5. Status and next steps

| Step | Artifact | Status |
|---|---|---|
| Reverse Engineering | `inception/01-reverse-engineering.md` | Draft, Gate 1 pending |
| Requirements Analysis | `inception/02-requirements.md` | Draft, Gate 1 pending |
| Units + Delivery Planning | `inception/03-units-and-bolts.md` | Draft, Gate 2 pending |
| Domain Design (data model) | `inception/04-data-model-design.md` | Direction approved 2026-12-12; Gate 2 pending |
| Spec Kit setup | `.specify/`, `.claude/skills/speckit-*` | Installed; constitution not yet written (unit H1) |
| Gate decisions | `reviews/gate-log.md` | Kept up to date at each gate |

Next:
1. **Gate 1 (you):** approve `01`/`02` and decide OD-1…OD-10. OD-1, OD-2 and OD-4 now only set
   default rule flags (04 §6.2), so they don't block U1 or U2.
2. **Gate 2 (you):** approve the bolt order in `03` and answer 04 §13 Q1–Q6.
3. Run the pilot: **B1 / U1** through `/speckit-specify` → G3 → `/speckit-plan` → G4 →
   `/speckit-tasks` → `/speckit-implement` → G5 → PR → G6. In parallel, H1 (hygiene).
