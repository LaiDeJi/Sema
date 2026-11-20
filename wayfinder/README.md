# Wayfinder tracker — Sema UI/UX

Local-markdown issue tracker for the wayfinder effort. No external tracker is
configured for this repo, so these files are the canonical artifacts.

- `map.md` — the map: destination, notes, decisions so far, fog, out of scope.
- `tickets/*.md` — one decision ticket per file.
- `research/*.md` — research reports, linked from their tickets.

## Issue format

Simple frontmatter, one `key: value` line each — keep it parseable:

    ---
    id: '01'
    title: App shell & navigation
    type: prototype        # wayfinder label: research | prototype | grilling | task
    status: open           # open | closed
    claimed_by: ''         # a name once claimed; empty means unclaimed
    blocked_by: ['04']     # ticket ids that must close first
    created: 2026-11-19
    ---

Prettier formats these files, and it rewrites frontmatter quotes to single
quotes; `frontier.mjs` strips either quote style.

The map carries `label: wayfinder:map`. `wayfinder:*` types are the only
labels this effort uses; never add triage labels.

## Working the map

- **Frontier**: open, unclaimed tickets whose `blocked_by` ids are all
  closed. Run `node wayfinder/frontier.mjs`. With no ticket named, take the
  frontier ticket with the lowest id.
- **Claim** a ticket by setting `claimed_by` before any work.
- **Resolve**: append `## Resolution` — the decision, written spec-ready,
  with links to assets. Set `status: closed`. Append one line to the map's
  _Decisions so far_: `- [<title>](tickets/<file>): <gist>`.
- **Research tickets** run as background subagents; the report goes to
  `research/<slug>.md`, the ticket links it and resolves.
- **New tickets**: create first, wire `blocked_by` in a second pass with
  real ids. Anything sharper than fog but not yet ticketable belongs in the
  map's _Not yet specified_.
- One ticket per session, research tickets excepted.
