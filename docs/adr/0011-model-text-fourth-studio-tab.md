# 0011 — Model text is the studio's fourth tab, stored per topic

- Status: accepted
- Date: 2026-12-21

## Context

Goal-level improvement writes a model _of the learner's draft_: it starts from
the draft, preserves its facts and stance, and is stored as an immutable
document version. That leaves one gap: a topic's assignment has no standalone
model text written at the goal level that a learner can read before writing, or compare against after
writing from memory. Topics candidates carry only a one-sentence example
opening, and it never enters the studio.

Three shapes were considered: a reading surface under Topics, a fifth studio
mode beside Writing/Correctness/Improvement, and a fourth studio tab keyed by
topic. A Topics reading surface would split the reading-then-writing loop
across pages and duplicate the studio's manuscript rendering. A fifth mode
would imply a draft input the feature deliberately does not have.

## Decision

1. **The studio gains a fourth workspace tab, `范文` / Model text**, beside
   Writing, Correctness, and Goal-level improvement. It is a workspace, not a
   review mode: no document version, no report, no version-menu entry. There
   is no separate reading surface under Topics and no fifth mode.
2. **One durable model per `(profileId, topic.key)`** is stored at
   `profiles/<id>/topics/model-texts/<sha256(topicKey)>.json`, written
   atomically (temp file + rename). The record carries the topic snapshot it
   answers plus provenance (goal level, languages/variety, target, guidance,
   prompt version, provider model/effort) — provenance only: a settings change
   never marks a model outdated and never clears it. Opening a topic with a
   stored model makes no model call. `Generate another` replaces the stored
   model one-way, in the ADR-0007 style.
3. **The topic key is the existing identity.** Generated topics keep their
   candidate `key` (a UUID). An own topic (自拟题目) created from the Topics
   page gets an `own-<uuid>` key assigned by main; once created it is fixed,
   and only the model regenerates.
4. **Draft-less is a studio state, not a document.** Topics' `范文` action
   opens the started practice document on the Model text tab when one exists;
   otherwise it opens the studio on that tab with the candidate snapshot and
   creates nothing. The tab still offers `用这篇`, which creates the practice
   document through the existing panel and lands in Writing. A free-writing
   document (no `meta.topic`) shows an empty Model text panel that points to
   Topics; there is no typed-topic form inside the studio.
5. **Generation follows the topic, never the draft.** The prompt takes the
   topic assignment as fenced task data; no learner prose is an input. The
   run is an app-lifetime run in the shared frame (one live run per
   `(profileId, topicKey)`, explicit Cancel by run id, settle-once, atomic
   store only on settle), screened by a completeness guard against the topic
   target. It writes no journal event, stat, or drill record, and the model
   text is copy-only.
6. **Typing practice is session-only.** The tab's practice block (read →
   practise from memory → peek → local compare → optional one short L1 note)
   keeps its attempt and note in renderer session state, keyed by
   `(profileId, topicKey)`. Restart discards them; nothing reaches a document,
   journal, model file, or prose log.

## Consequences

- Topics freshness, document identity, and the model store share one topic
  key, so a generated topic, its practice document, and its model text can
  never drift apart; one candidate still maps to one document.
- The fold of `meta.topic.whyL1` to allow empty is the only change to an
  existing persisted shape: earlier blocks always carry a why-line, and an
  own topic legitimately has none.
- A model generated before a settings change stays readable after it; its
  stored basis explains what it was generated with, and `Generate another`
  is the only refresh — the same posture as stored improvement versions.
- The studio's workspace switch grows to four tabs under the same run lock:
  a live feedback run or a live model-text run disables switching, and the
  run's own Cancel is the only exit.
