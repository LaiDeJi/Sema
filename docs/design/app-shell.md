# App shell and navigation

Source: [#2](https://github.com/LaiDeJi/Sema/issues/2). Cross-references: #3
(profile popover and onboarding), #4 (rail verification dot), #9 (journal rail
state), #10 (drill history under 专项练习), #12 (Settings page).

## Scope

Sema is one window with one persistent chrome: a left rail. The rail switches
surfaces and holds the active profile, its level, and the connection state in a
pinned foot card. The studio keeps its own document bar; the other surfaces
open with their own page header. There are no top tabs and no command palette.
Onboarding is a pre-shell state with no rail and no document bar (#2).

## Rail

- Width is 208px at window widths ≥900px and 64px below 900px. At 64px the
  labels are hidden and the profile becomes an avatar (#2).
- Ground is `--surface-bar` with a 1px `--line` right border (#2).
- Top: the wordmark, Inter italic, 17px (#2).
- Five items at 13px with an 8px rhythm: **写作 · 错题本 (with a tabular
  count) · 专项练习 · 选题 · 设置** (#2).
- The active item is ink at weight 500, with a 2px ink left indicator and the
  soft hover ground. Inactive items are `--text-2`. Colour is never used for
  navigation state (#2).
- Screen readers get `aria-current="page"`; a skip link precedes the rail (#2).
- The rail is the only persistent chrome. Journal & stats, drills, topics, and
  settings each open with their own page header instead of a shared document
  bar (#2).

The rail's 错题本 count is described only as "a tabular count" (#2). #9's
journal header distinguishes all-time records from excluded records
(`42 条记录 · 2 条已排除`); whether the rail count includes excluded records is
not stated. That is an open detail, not a new decision.

## Profile, level, and provider foot card

The rail's pinned foot card holds all three; none is repeated in the studio
document bar (#2).

- Avatar disc: 26px, ink ground, initials in `--accent-ink` (#2).
- Profile name: 13px (#2).
- `L1 → L2 · level`: 10.5px in `--text-3` (#2). The level is the
  framework-scoped band from the profile (#3, #9, #12), e.g. `HSK 4`.
- Provider line: a 6px ink dot plus the connection name and state, shown as
  `DeepSeek · 已保存` in #2. #4 and #12 make the dot reflect the stored
  `verifiedAt` stamp, and Settings uses `已验证 / 未验证` plus
  `密钥已保存 / 无需密钥 / 密钥缺失`. The exact token shown in the rail when
  the connection is unverified is not stated; see the cross-check note below.

Clicking the card opens an anchored popover. It lists the profiles (avatar
disc, name, `L1 → L2 · level`, a check on the active one), then a divider, then
**＋ 新建档案…** and **模型与连接…** (#2, #3). The full popover behaviour is in
[onboarding-profiles.md](onboarding-profiles.md); switching happens only here
(#3).

## Studio document bar

The studio keeps a 54px document bar so document identity and feedback actions
stay in the studio's layer (#2). The baseline contents are document identity
(`练习 / title / kind tag`) and studio actions (`获取反馈 / 重新批改`,
`回到写作`); level is not repeated there (#2). Later settled additions are part
of the studio, not replacements for the bar's role:

- the read-only pill `批改中 · 正文只读` while a feedback run streams (#4);
- the version control `v3 ▾` in review, which swaps the whole snapshot (#7);
- the blocked state, where `获取反馈` is disabled until the essay's word target
  is met (#4, #7).

The studio itself is specified in [feedback-studio.md](feedback-studio.md).

## Page headers

Journal & stats, drills, topics, and settings each open with a page header:
22px title, 12px sub, and — in #2's template — one primary action, instead of a
shared document bar (#2). The per-surface actions are:

- journal & stats: `开始专项练习` (#9);
- drills: the range screen's start action (#10);
- topics: the surface auto-runs and does not name a primary action (#11);
- settings: #12 explicitly says there is **no** page-level primary action.

**Open conflict.** #2's "one primary action" is a general template; #12 says
Settings has none, and #11's auto-running topics surface names none either.
This spec records the header structure but does not make the action mandatory
until #2 is reconciled. Reopen #2 (see [README.md](README.md#open-cross-check-items)).

## Onboarding as a pre-shell state

Onboarding has no rail and no document bar: one 480px column centred on
`--surface-desk`, entered for a first run or from **＋ 新建档案…** in the
profile popover, and left via `开始写作` (#2). #2 explicitly defers onboarding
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
  and the summary; it does not add a sixth rail item (#10). The five-item rail
  stays as settled (#2, #10).
- Settings is a full rail surface, not a modal (#12).
- The rail labels and foot-card labels are chrome and follow the profile's UI
  language (#2, #3, #4, #12); the wordmark is the brand string `Sema`. #2 gives
  the Chinese labels; the English navigation labels are not quoted in the
  ticket.

## Data and IPC

The rail is renderer UI and never reads files. Its data comes through typed
IPC, main-process only: the profile list and active profile, the
framework-scoped level, and the connection view. #12's `connection:changed`
main→renderer event keeps the rail dot and Settings in sync after a run-driven
verification stamp (#4, #12). No shell-specific IPC channel is named beyond
that; profile and connection channels are specified in
[onboarding-profiles.md](onboarding-profiles.md) and [settings.md](settings.md).

## Copy

Settled Chinese labels (#2): rail items `写作`, `错题本`, `专项练习`, `选题`,
`设置`; wordmark `Sema`; foot-card state example `DeepSeek · 已保存`; popover
entries `＋ 新建档案…` and `模型与连接…`; studio actions `获取反馈` /
`重新批改` and `回到写作`; read-only pill `批改中 · 正文只读` (#4). English
navigation labels are not quoted in #2; the rail's exact unverified-connection
token is not quoted in #2/#4/#12.

## Rejected for v1

Top tabs: five labels plus document identity and actions crowd one 54px line,
and tabs read as documents. Slim bar + `⌘K` palette: surface discovery depends
on a learned shortcut, too much hiding for a writing app with few, frequently
crossed surfaces (#2).

## Accessibility

- A skip link precedes the rail (#2).
- The active rail item exposes `aria-current="page"` (#2).
- Colour alone never carries navigation state (#2).
- The collapsed rail hides labels and shows the profile as an avatar (#2); the
  ticket does not state the tooltip or accessible-name treatment for the
  collapsed items or the avatar.
- The profile popover is anchored to the foot card; its keyboard/focus
  behaviour is not specified in #2/#3 beyond the general control conventions.

## Not decided here

From #2, deferred and now specified elsewhere: journal/drill/topics/settings
internals (#9, #10, #11, #12), onboarding fields and validation (#3), and the
profile popover's full contents (#3). This file does not reopen them.

Still unspecified on this surface:

- the exact semantics of the rail's 错题本 count (all records vs non-excluded);
- the rail dot and token for an unverified or key-missing connection;
- tooltip/accessible-name treatment in the 64px rail;
- the minimum window size and the rail's behaviour at widths below the 64px
  breakpoint (only ≥900 / <900 is settled);
- the Settings page-header action, per the conflict above;
- whether the page header's primary action is mandatory for topics.

## Coherence notes

- **Superseded, not open:** #2's onboarding placeholder is deferred to #3;
  #3's two-screen flow and add-profile path govern.
- **Additive, not open:** #2's "only document identity and studio actions" sets
  the document bar's baseline role; #4's read-only pill and #7's version control
  are settled studio-state additions. #2 does not enumerate those later states,
  and they do not change the bar's role.
- **Open conflict:** #2's one-primary-action header template vs #12's Settings
  with no page-level action (and #11's auto-run topics). Reopen #2.
- **Ambiguity:** the rail provider line's unverified state. #2 shows
  `DeepSeek · 已保存`; #4/#12 make the dot reflect `verifiedAt` and use
  `已验证 / 未验证` in Settings. The rail's exact token set is not stated.
