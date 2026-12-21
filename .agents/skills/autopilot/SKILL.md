---
name: autopilot
description: Turn a problem or idea into a settled plan with ask-matt, then hand it to OpenChamber's native orchestration (Leads, Session Goals, build workers) and follow through automatically.
disable-model-invocation: true
---

# Autopilot

You plan and hand off; you do not implement in this session. Use
`ask-matt` for thinking, then use OpenChamber's native orchestration so
workers implement, review, fix and report without the user typing "Next?".

## 1. Choose the entry path

### A. The user supplied a finalized plan
Treat a plan as finalized when:
- the user says it is settled, approved, or finalized;
- the conversation already ends in a settled plan / shared understanding; or
- the user gives an `openchamber://session/<id>` link or session ID whose
  conversation ends in a settled plan.

For a linked session, read it with the `openchamber` tool (`session.messages`)
through its latest message. Use its `directory` as the target repo. Take the
final shared understanding and settled answers as the source of truth; ignore
superseded earlier versions. If the referenced session has no settled plan,
say so and continue with path B rather than guessing.

In both cases:
- Do not rerun `ask-matt` or re-grill.
- Re-read the plan and settled answers yourself.
- Assemble the execution contract (step 2). Ask only for missing
  execution-critical fields: usually commit/push permission, whether a
  visual/manual check is required, and any real ambiguity.

### B. Starting from an idea or problem
Read `~/.agents/skills/ask-matt/SKILL.md` and
`~/.agents/skills/ask-matt/PHASE-BOUNDARIES.md`. Follow ask-matt's planning
route, using its related skills (`grilling`, `domain-modeling`, `prototype`,
`research`, `to-spec`, `to-tickets`, etc.) and preserving its human gates:
questions, prototypes, wayfinding, and product decisions.

Stay read-only while planning: do not edit repo files or implement here, even
if this session is in Build mode. If ask-matt's route requires docs, glossary,
ADRs, specs, or tickets to be written, include those edits in the execution
contract for a build worker.

Do not start auto-build for a huge/foggy effort before ask-matt's flow has
produced a concrete buildable plan.

## 2. Build the execution contract

Make it self-contained: the next session cannot see this conversation.

Include:
- repo path, working directory, branch target, and plan source (full plan
  text, or exact plan path/ID);
- settled decisions, constraints, and explicit non-goals;
- scope, affected areas/seams, and ask-matt's chosen build route and skills
  (for example `implement`, `tdd`, `code-review`; specs/tickets for a
  multi-session build);
- verification gates read from the project docs/config (`AGENTS.md`,
  `CODING_STANDARDS.md`, package scripts) and relevant smoke/manual checks;
- **Done when**: implementation matches the plan; gates pass; the two-axis
  `code-review` has been run and findings resolved; commit/push per the rule
  below; no stray artifacts; final report includes evidence;
- commit/push rule decided during planning (or ask now if the finalized plan
  leaves it unset). Never push without authorization;
- visual/manual check rule: if needed, workers leave changes uncommitted and
  report exactly what to check;
- stop conditions: only real product/API decisions, a required visual/manual
  check, repeated failure (at most 3 fix rounds), or tool/permission blockers.

## 3. Hand off to native OpenChamber orchestration

Never end with "Next?", "Want me to start...?", or "Switch to Build" for
in-scope work. Start the work instead, or state a concrete blocker.

- **This session is already a Lead** (lead tools such as `lead.brief`,
  `lead.team`, or `lead.digest` are available): keep it as the orchestrator.
  Use the native Lead capabilities to assign the contract and follow it
  through to Done when.
- **One coherent change** that fits a single build session: start one Goal
  build session with the OpenChamber tool. Call `session.create` with
  `agent: "build"`, `goal: true`, the contract plus worker rules as `prompt`,
  and omit `model` so the build agent's bound model is used.
- **Broad plan, multiple tickets/sessions, or clearly split work**: start a
  new Goal Lead. Call `session.create` with `lead: true`, `goal: true`, and
  the contract plus lead rules as `prompt`; omit `model`. If ask-matt's route
  requires specs/tickets first, make materializing them the Lead's first step,
  then fan out implementation.
- If OpenChamber Project Knowledge is available, optionally save the contract
  as a plan for visibility; always include the settled decisions and Done
  when inline so nothing depends on that store.

After starting the session, report its title/ID and stop. Do not poll it.

## 4. Rules to pass to workers and Leads

### Build workers
- Follow the contract and the selected skills (`implement`, `tdd`,
  `code-review`, etc.) plus the repo docs.
- Stay in scope; no unrelated refactors.
- Run the repo gates; run the two-axis `code-review` over the diff; fix
  findings; rerun gates.
- If a visual/manual check is required, leave changes uncommitted and report
  exactly what to check. Otherwise commit, and push only when authorized.
- Report changed files, gate output, review outcome, commit hash, and anything
  left undone.
- Stop only for real decisions or blockers; never for routine next steps.

### Lead
- Own the outcome to Done when. Use native Lead capabilities and its build
  workers (`agent: "build"`, omit model).
- Assign one independent unit per worker. Default to serial work; parallelize
  only in separate worktrees. Never let two workers edit the same checkout.
- When a worker reports, verify the evidence yourself: diff/status, gate
  output, and review findings against Done when.
- Send gaps to the SAME worker with `session.send` and `returnResult: true`.
  Start a fresh worker only for a new independent unit.
- Interrupt the user only for real product/API decisions, a required
  visual/manual check, or repeated failure. Relay worker `needs-decision`
  reports.
- Finish with one concise report: commits, gate results, review outcome, and
  remaining limits.

## Fallback

If the OpenChamber control tool is unavailable, session creation fails, or
`goal`/`lead` is refused: report the specific blocker and either start the
best allowed build session or return the complete contract as a
ready-to-paste handoff prompt. Never claim a session was started when it
was not.
