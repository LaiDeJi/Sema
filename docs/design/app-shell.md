# App shell and navigation

Source: [#2](https://github.com/LaiDeJi/Sema/issues/2). Cross-references: #3
(profile popover and onboarding), #4 (rail verification dot), #9 (journal rail
state), #10 (drill history under 专项练习), #12 (Settings page).

## Scope

Sema is one window with one persistent chrome: a left rail under a Paper title
bar. The rail switches surfaces and holds the active profile, its level, and the
connection state in a pinned foot card. The studio keeps its own document bar;
the other surfaces open with their own page header. There are no top tabs and no
command palette. Onboarding is a pre-shell state with no rail and no document
bar (#2), but keeps the draggable title-bar strip. Surfaces fill the window:
the document itself never scrolls, so every surface scrolls in its own inner
column and no scrollbar appears at the window edge.

## Title bar

The macOS window uses Electron's `hiddenInset` title-bar style, preserving the
native traffic lights. The renderer paints a 40px Paper-colored drag row across
the window (`-webkit-app-region: drag`); interactive controls opt out with
`no-drag`. The sidebar collapse/expand control sits in that row clear of the
traffic lights and never moves when the rail changes width. Onboarding, loading,
error, and add-profile screens get the same drag strip without the control. No
custom minimize, maximize, or close controls are added.

## Rail

- Width is 208px expanded and 64px collapsed. A manual panel control in the
  window's title bar remembers the choice across restarts; below 900px the rail
  starts collapsed when no manual preference exists. Collapsed labels move to
  title and accessible-name text, and the profile becomes an avatar.
- The rail's width, padding, and labels animate over 220ms; the label fades with
  the width. `prefers-reduced-motion` removes the transition.
- Ground is `--surface-bar` with a 1px `--line` right border (#2).
- A 36px brand row opens the rail above the five items: the 96px horizontal
  lockup while the rail is expanded (208px), and the 28px symbol while it is
  collapsed (64px). The active profile stays in the foot card, not in the brand
  row. The row clips its lockup while the rail width animates, so the mark never
  paints over the adjacent surface. The control stays in one fixed spot beside
  the macOS traffic lights whether the rail is expanded or collapsed.
- Five items at 13px with an 8px rhythm, each with its own line icon in both
  rail states: **写作 · 写作记录 · 错题本 (with a tabular count) · 专项练习 ·
  选题**. The 错题本 badge counts all-time non-excluded `issue` events, matching
  the journal page header; excluded events never count (#2, #9).
- The active item is ink at weight 500, with a 2px ink left indicator and the
  soft hover ground. Inactive items are `--text-2`. Colour is never used for
  navigation state (#2).
- Screen readers get `aria-current="page"`; a skip link precedes the rail (#2).
- The rail is the only persistent chrome. Writing history, journal & stats,
  drills, and topics each open with their own page header instead of a shared
  document bar (#2). Settings is a window opened from the profile popover.

The rail's 错题本 badge and the journal page header show the same all-time
non-excluded `issue` count (#2, #9).

## Profile, level, and provider foot card

The rail's pinned foot card holds all three; none is repeated in the studio
document bar (#2).

- The foot card is exactly `--chrome-footer` (44px) tall and ends at the window
  bottom. The studio's writing footer uses the same token and bottom position,
  so their 1px top borders form one continuous horizontal rule expanded or
  collapsed. Review mode hides the writing footer.
- The foot-card trigger fits inside that 44px: its name and subline lines carry
  fixed unitless leading, so the card never overhangs the window bottom.
- Avatar disc: 26px, ink ground, initials in `--accent-ink` (#2).
- Profile name: 13px (#2).
- `L1 → L2 · level`: 10.5px in `--text-3` (#2). The level is the
  framework-scoped band from the profile (#3, #9, #12), e.g. `HSK 4`.
- Provider line: the connection name and state, with the dot reflecting the
  stored `verifiedAt` stamp (#2, #4, #12). A verified connection shows the ink
  dot and the saved state (`DeepSeek · 已保存` in #2's example); an unverified
  connection shows a hollow dot plus `未验证` in `--text-3`. Tapping the
  unverified state runs `测试连接` / `重试` (#2, #12). Settings also uses
  `已验证 / 未验证` plus `密钥已保存 / 无需密钥 / 密钥缺失`.

Clicking the card opens an anchored popover. It lists the profiles (avatar
disc, name, `L1 → L2 · level`, a check on the active one), then a divider and
**设置…**. Profile switching happens only here (#3). New-profile creation and
model/connection editing live in the Settings window instead of duplicating
shortcuts in this menu. The full popover behaviour is in
[onboarding-profiles.md](onboarding-profiles.md).

## Studio document bar

The studio keeps a 54px document bar so document identity and navigation stay
in the studio's layer (#2). The baseline contents are document identity — one
kind label plus `title` — the three-way workspace switch
(`写作 / 检查错误 / 目标水平示范`), the version control in review, and the `⋯`
overflow menu with New document. The visible workspace's action lives inside
that workspace, never in the bar: Writing puts `检查错误` and
`生成目标水平示范` in its fixed footer, correctness puts `重新检查` in its
report summary, and improvement puts `重新生成示范` beside Copy. The action is
never derived from the hidden remembered mode or seeded from the newest saved
version. Level is not repeated there (#2). At narrow widths the bar keeps the
title, the workspace switch, and one overflow menu; the version selector and
New document live in that menu, and the read-only state is folded into it
rather than shown as a separate pill. Later settled additions are part of the
studio, not replacements for the bar's role:

- the read-only pill `批改中 · 正文只读` while a feedback run streams (#4);
- the version control `v3 ▾` in review, which swaps the whole snapshot and its
  mode (#7);
- the blocked state, where each workspace's action is disabled until the
  essay's practice minimum is met; the writing footer carries the
  remaining-count guard because write mode has no inspector (#4, #7).

The studio itself is specified in [feedback-studio.md](feedback-studio.md).

## Page headers

Journal & stats, writing history, drills, and topics each open with a page
header: 22px title and 12px sub, instead of a shared document bar. The template
also expects one primary action. The per-surface actions are:

- journal & stats: `开始专项练习` (#9);
- writing history: none — the rows are the action; only the empty state carries
  `开始写作`;
- drills: the range screen's start action (#10);
- topics: `生成` / `Generate` before the first saved batch, then
  `重新生成` / `Regenerate` beside the current batch; entry never auto-runs.

Settings has no page-level primary action: preferences auto-save inline and the
connection form owns its own `保存连接` (#2, #12).

## Onboarding as a pre-shell state

Onboarding has no rail and no document bar: one 480px column centred on
`--surface-desk`, entered for a first run or from **＋ 新建档案…** in Settings ›
当前档案, and left via `开始写作` (#2). #2 explicitly defers onboarding
fields and validation to #3. The settled flow is two screens — connection
first, then profile — with add-profile skipping the connection screen; it is
specified in [onboarding-profiles.md](onboarding-profiles.md). #2's earlier
placeholder that put the provider in the same column is superseded by #3 and
is not normative.

## States and navigation

- One click from the rail reaches any surface; there are no top tabs and no
  `⌘K` palette (#2).
- Profile switching happens only in the foot-card popover (#2, #3). Switching
  swaps the active profile and its UI language (#3).
- Opening a filed review from the journal keeps 错题本 current; the snapshot is
  a detail of the journal, not a switch into the live studio (#9).
- The drill history is a view under 专项练习, reachable from the range header
  and the summary; it stays a view and does not add a rail item (#10). The
  writing history is its own rail surface after 写作: one row per document on
  the profile, newest `updatedAt` first, opened from the same
  `documents:list` read the studio uses; a row only hands the document id to
  the writing surface, which opens it instead of the newest draft.
- Settings is an in-app window over the current surface, opened from the
  profile popover. It does not replace or unmount the writing, review, or other
  page underneath; closing it returns to that exact state (#12).
- The rail labels, title-bar control, and foot-card labels are chrome and
  follow the profile's UI language (#2, #3, #4, #12). #2 gives the Chinese
  labels; the English navigation labels are written during implementation, with
  `en` as the fallback. Onboarding and the rail use the same brand lockup; the
  rail switches to the symbol when collapsed.

## Runs, notices, and quit

The shared run policy is in [llm-call-states.md](llm-call-states.md). Shell
behaviour follows from it:

- Every model-generated action — feedback reviews, issue discussions, journal
  second opinions, topic generation/rerolls, drill generation and judging — is
  an app-lifetime run. Rail navigation and profile switches do not stop it; the
  owning surface restores its running state on return. A run stops only at its
  explicit, run-id gated Cancel on that surface, or at app quit.
- There is no global task center and no global cancel UI. Run state lives on the
  owning surface, and the left rail stays usable while a run streams.
- Topics generation and Writing feedback use a full-surface loading state: the
  surface underneath is dimmed and non-interactive, `取消` is the only surface
  action, and the rail remains usable. In the studio the draft text stays
  selectable/copyable while its controls are disabled.
- One polite off-surface completion notice at a time reports success or failure
  with one `View …` action — `查看写作` / `View Writing`, `查看错题本` /
  `View Journal`, `查看选题` / `View Topics`, `查看专项练习` / `View Drills` —
  back to the owning surface and its settled state. Rehydration emits no
  notice; explicit cancellation is silent. A rehydrated settled run also never
  auto-opens a workspace: only a run that settled during the current mount
  adopts its snapshot. Returning restores the settled state, and the completion
  notice's `View …` action is the explicit route back.
- Quitting while runs are active shows a native Electron warning with
  `Return to Sema` and `Quit anyway`. `Return to Sema` keeps the calls running;
  `Quit anyway` drops them and is a one-way override for that process. Closing
  the macOS window is not a quit and never stops a run.
- Connection probes, model-list fetches, and catalog backfills are short-lived
  Settings operations, not runs; they raise no notice and never block quit.
- Destructive actions use neutral styling and labels, with confirmation or undo
  where state is lost. Paper red stays reserved for error marking, failures,
  pips, and drill target spans.

## Data and IPC

The rail is renderer UI and never reads files. Its data comes through typed
IPC, main-process only: the profile list and active profile, the
framework-scoped level, and the connection view. #12's `connection:changed`
main→renderer event keeps the rail dot and Settings in sync after a run-driven
verification stamp (#4, #12). No shell-specific IPC channel is named beyond
that; profile and connection channels are specified in
[onboarding-profiles.md](onboarding-profiles.md) and [settings.md](settings.md).

## Copy

Settled Chinese labels (#2): rail items `写作`, `写作记录`, `错题本`, `专项练习`,
`选题`; title-bar panel control `收起侧栏` / `展开侧栏`; foot-card state example
`DeepSeek · 已保存`; unverified state `未验证`; popover entries `设置…`; studio
actions `检查错误` / `重新检查`, `生成目标水平示范` / `重新生成示范`; workspace
labels `写作` / `检查错误` / `目标水平示范`. Writing carries both `检查错误` and
`生成目标水平示范` in its footer; correctness carries `重新检查` in its report
summary; improvement carries `重新生成示范` in its pane. Read-only pill
`批改中 · 正文只读` (#2, #4, #12).
The English rail label for 写作记录 is `History`. English navigation labels are
written during implementation; `en` is the fallback language.

## Rejected for v1

Top tabs: five labels plus document identity and actions crowd one 54px line,
and tabs read as documents. Slim bar + `⌘K` palette: surface discovery depends
on a learned shortcut, too much hiding for a writing app with few, frequently
crossed surfaces (#2).

## Accessibility

- A skip link precedes the rail (#2).
- The active rail item exposes `aria-current="page"` (#2).
- Colour alone never carries navigation state (#2).
- The collapsed rail hides labels and shows the profile as an avatar. Every
  item keeps its accessible name through `aria-label`, and the title bar's
  panel control exposes `收起侧栏` / `展开侧栏` plus `aria-expanded`.
- The title bar is draggable chrome; its one button opts out of the drag region
  and keeps a visible focus ring.
- The profile popover is anchored to the foot card; its keyboard/focus
  behaviour is not specified in #2/#3 beyond the general control conventions.

## Not decided here

From #2, deferred and now specified elsewhere: journal/drill/topics/settings
internals (#9, #10, #11, #12), onboarding fields and validation (#3), and the
profile popover's full contents (#3). This file does not reopen them.

Still unspecified on this surface:

- the minimum window size and the rail's behaviour at widths below the 64px
  breakpoint;
- which page-level primary action topics carries; #11 names none.

## Coherence notes

- **Superseded, not open:** #2's onboarding placeholder is deferred to #3;
  #3's two-screen flow and add-profile path govern.
- **Additive, not open:** #2's "only document identity and studio actions" sets
  the document bar's baseline role; #4's read-only pill and #7's version control
  are settled studio-state additions. #2 does not enumerate those later states,
  and they do not change the bar's role.
- **Superseded:** Settings left the rail and became an in-app window opened from
  the profile popover; its preferences still auto-save inline and the connection
  form owns `保存连接` (#12).
- **Additive, not open:** #2's five-item rail gains 写作记录 after 写作 and
  loses 设置, leaving five destinations; the drill history stays a view under
  专项练习 (#2, #10).
- **Settled after assembly:** the 错题本 badge counts all-time non-excluded
  `issue` events, matching the page header; an unverified connection shows a
  hollow dot + `未验证` in `--text-3`, and tapping it re-probes (#2, #9, #12).
- **Amendment (2026-11-28):** runs are app-lifetime and survive navigation and
  profile switches; the shell offers no global task center or global cancel.
  Topics and Writing feedback show a full-surface loading state with a usable
  rail; one polite off-surface notice carries a `View …` action back to the
  owning surface. Quitting with active runs shows the native `Return to Sema` /
  `Quit anyway` warning, and closing the window is not quitting. The studio bar
  keeps one kind label and folds secondary actions plus the read-only state into
  one narrow-width overflow.
- **Amendment (2026-12-01):** the studio bar no longer carries the workspace
  action. Writing's actions sit in its footer, correctness's `重新检查` in the
  report summary, and improvement's `重新生成示范` in its pane; the bar keeps
  identity, version, the workspace switch, and `⋯`. See
  [ADR 0004](../adr/0004-workspace-actions-live-in-the-workspace.md).
