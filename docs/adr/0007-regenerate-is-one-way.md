# 0007 — Regenerate is one-way after settle

- Status: accepted
- Date: 2026-12-05
- Supersedes: [0002](0002-durable-latest-topic-batch.md), decision 3
- Amends: [0002](0002-durable-latest-topic-batch.md), decision 6 (its `undo` clause)
- Cites: #44

## Context

ADR-0002 decision 3 kept the previous batch as a session-only `上一批` /
"Previous batch" undo target. That one rarely-used affordance carried a
`previousBatch` field through the surface snapshot, a dedicated `topics:undo`
IPC channel, a main-process undo handler with its own run-reset semantics, and
refinement-comparison bookkeeping on both sides of the IPC line. The complexity
is disproportionate to the value: a whole-batch reroll already keeps the old
batch visible and unchanged while the run is live, and `取消` is the explicit
way back during that window.

## Decision

1. Remove the previous-batch undo completely: the `TopicSurfaceSnapshot`
   `previousBatch` field, `TopicUndoRequest`, the `topics:undo` channel and its
   preload/API member, main's previous-batch map and handler, and the
   renderer's undo action and header control. Main keeps exactly one visible
   batch per profile.
2. `重新生成` / `Regenerate` is one-way after settle. The settled new batch
   replaces the visible one with no confirm dialog. A single-row `换掉` /
   `Replace` still merges into the visible batch.
3. `取消` during a live whole-batch run remains the only way back: the old
   batch stays visible and unchanged until the run is cancelled or replaced by
   the settle.
4. No data migration is needed. The undo target existed only in main's session
   memory; `profiles/<id>/topics/last-batch.json` stores only the visible batch,
   and that durable cache is unchanged.

ADR-0002's other decisions still stand: explicit entry, one durable visible
batch, settings-based invalidation, the required example opening, and main-owned
row merges (decision 6 without its `undo` clause).

## Consequences

- The topics contract and session state lose a field, a channel, and a
  comparison helper; the renderer and main each stop tracking a second batch.
- A learner who settles a whole-batch reroll cannot return to the previous
  batch. That is the accepted product trade-off, not a regression: the old
  batch remains recoverable only before the settle, through `取消`.
- The latest visible batch stays durable across restarts, and generated but
  unused candidates still survive only in that one cache file. There is still
  no batch history or archive.
