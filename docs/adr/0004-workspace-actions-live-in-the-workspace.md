# 0004 — Workspace actions live inside their workspace

- Status: accepted
- Date: 2026-12-01
- Amends: [0003](0003-revision-inference-and-workspace-actions.md), decision 2

## Context

ADR-0003 made the visible workspace own the primary action, but the action
still rendered in the 54px document bar. Next to the three-way workspace switch
it repeated the same choice: Writing showed `检查错误`, correctness showed
`重新检查` (or `查看结果`), and improvement showed `重新生成示范` in the same
row as the mode that selected the workspace. A saved correctness report also
added a visible `查看反馈` button, so the bar could carry three competing
actions.

The bar's job is identity and navigation. The run overlay already owns the only
`取消` control while a run streams. The workspace itself is the surface the
action acts on, and it has room for the practice-minimum explanation.

## Decision

1. The visible workspace still owns its primary action; the remembered or
   hidden mode never chooses it. The action now sits inside that workspace:
   - Writing renders `检查错误` (primary) and `生成目标水平示范` (outline) in its
     fixed footer beside the count; both are disabled below the practice
     minimum or while a run streams.
   - Correctness renders `重新检查` in the saved-report summary. It is disabled
     with the blocked line when the current draft is below the practice
     minimum, because a report can be opened on shorter text.
   - Improvement renders `重新生成示范` beside Copy for a complete saved
     improvement, disabled below the practice minimum. An incomplete saved
     improvement keeps its own regenerate action in its banner.
2. The document bar carries only document identity (kind and title), the
   version control, the workspace switch, and the `⋯` menu with New document
   (plus the narrow-width version selector and read-only notice). It carries no
   workspace action, no `查看结果`, and no `查看反馈`. `取消` remains only in
   the run overlay.
3. `重新检查` covers unchanged text. Main reuses the saved correctness report
   with no model call and settles immediately, so the result is one explicit
   action rather than a second `查看结果` control.
4. Each workspace primary carries `data-primary-action` for the smoke harness;
   the bar has no such element. A fresh zero-issue correctness settle in
   foreground Writing shows the transient clean-check overlay, but reused
   reports, reopened reports, and off-screen settles stay silent.

## Consequences

- The docbar no longer predicts what a run will do; the action is in the view
  it changes, and a disabled action explains its own gate.
- The bar is stable across workspaces and narrower: the mode switch is not
  crowded by action labels or a Cancel state.
- Cancel has exactly one location, the run overlay, so a live run never shows
  two ways to stop it.
- Opening a saved report and checking again are the same control; reuse is a
  main-process decision that the renderer only observes.
- This is a renderer-only layout change: no IPC, stored data, or migration is
  affected.
