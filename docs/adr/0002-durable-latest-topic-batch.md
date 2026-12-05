# 0002 — Keep only the latest visible topic batch per profile

- Status: accepted
- Date: 2026-11-24
- Amends: #11's session-only topic batch decision
- Superseded in part by: [0007](0007-regenerate-is-one-way.md) — decision 3 and decision 6's `undo` clause

## Context

#11 treated entering 选题 as intent and generated immediately. That spends the
user's own model budget every time the surface opens and throws away unused
candidates on restart, even when the user wanted to return to what they saw.
The document remains the durable object for a chosen topic, but it cannot
reconstruct candidates that were generated and never started.

The opposite failure is a feed: an archive or batch history makes the surface
grow without a product need. The saved batch is useful only while it is the
batch the user can still act on.

## Decision

1. Opening 选题 never calls the model. With no saved batch the surface shows
   `生成` / `Generate`; a saved batch appears immediately with
   `重新生成` / `Regenerate`.
2. Main owns and persists exactly one visible batch per profile at
   `profiles/<id>/topics/last-batch.json`, written atomically. It survives a
   restart even when no candidate was chosen. There is no archive and no history.
   If that write fails, the batch stays usable in the session and the surface
   says it is session-only.
3. The `上一批` undo target is session-only. Undoing and single-row replacement
   save the resulting visible batch as the latest one; failures, cancellation,
   and empty results never replace it.
4. Changing the effective level, written variety, or scenarios clears the saved
   batch after a confirmation that says writing and practice documents are not
   deleted. UI language, profile name, and the model connection do not clear it.
5. A successful new candidate always includes one read-only example opening
   sentence with an L1 gloss. It shows how to begin the topic, follows the
   selected written variety, and never enters the document body.
6. Main performs row merges and undo from renderer-supplied ids, the replacement
   row index, options, and current keys. Batch content and profile basis never
   cross back from the renderer.

## Consequences

- The cache is bounded: one batch of at most three candidates per profile, no
  feed, no cleanup policy beyond replacing or clearing it.
- Chosen topics stay reliable through practice documents; losing or corrupting
  the cache only returns Topics to the Generate state.
- Topic generation now shares the written-variety prompt context already used by
  feedback, while dedupe, levels, drills, and stats remain language-keyed.
- A profile-settings save may clear the batch; the confirmation is the product
  contract, and main also rejects a stale basis defensively if a save bypasses
  the renderer.
