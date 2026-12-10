# 0008 — Appearance is app-wide: Paper light, Night graphite, System by default

- Status: accepted
- Date: 2026-12-10

## Context

The wayfinder map parked theme work explicitly: Paper was the settled theme
and dark mode was out of scope (#1, #12). Writing is an evening activity for
many learners, and a light-only surface is the wrong ground for it. Adding a
dark variant reopens that parked decision, so the shape of the variant is
recorded here rather than rediscovered from the token table.

## Decision

1. **Night is a dark variant of Paper, not a new theme.** The B/C themes of
   #1 stay parked. Night remaps the same Paper tokens to a neutral graphite
   ground; light Paper is unchanged. A sage-tinted warm variant was
   prototyped against the neutral graphite and the neutral won on the real
   Studio and Settings surfaces.
2. **One app-wide Appearance choice: `system` / `light` / `night`.** It is
   deliberately unlike `uiLanguage`: appearance follows the room and the
   device, not the learner identity a profile carries. The default is
   System — follow the OS until the user manually chooses, and a manual
   choice then persists across restarts and profile switches.
3. **Stored once, on the app-level `profiles.json` record** as `appearance`,
   written through `appearance:set`. A record written before this ADR has no
   key and reads as System; an invalid stored value also resolves to System
   with a warning, never discarding the active profile. Pointer rewrites for
   create/set-active carry the value through.
4. **Main owns native chrome.** Before the first window, main applies the
   stored choice to Electron `nativeTheme.themeSource` and the window
   background (the resolved `--surface-desk`), and reapplies on change and on
   an OS flip under System. A forced Night on a light OS therefore never
   flashes light and keeps traffic lights and title bar in scheme. The
   renderer paints the same resolution through `data-appearance-scheme`
   (`resolveAppearance` in `packages/shared` is the one resolution seam):
   an inline boot script in `index.html` sets it from the OS scheme before
   first paint, and App re-resolves from the stored choice at mount.
5. **The whole app goes dark**: shell, writing desk and prose, inspector
   marks and cards, journal, drills, topics, Settings, onboarding, popovers.
   Entry points are the Settings profile-pane row and the profile-form
   picker, both labelled app-wide (所有档案共用这个外观。). No rail toggle and
   no clock schedule in v1.
6. **Copy**: Appearance / 外观， with System / Light / Night as
   跟随系统 / 浅色 / 夜间. "Night" is the canonical name in code and UI;
   "dark mode" survives only as prose describing the original request.

## Consequences

- This supersedes the Paper-fixed stance of #1 and #12; the design docs are
  amended with this ADR (README Paper section and Still-open list, Settings,
  onboarding profile fields).
- Every renderer colour must stay token-driven: the pre-implementation audit
  found hardcoded hex only in `styles.css` tokens and the brand SVGs. The
  brand lockups are single-ink (`#20272c`) fills, so Night inverts them via
  CSS rather than shipping a second asset set.
- The light and Night desk hexes live in `appearanceChrome`
  (`packages/shared/src/appearance.ts`) because main must paint before any
  stylesheet exists; they mirror `--surface-desk` and must change together.
- The one red and one green keep their meanings in Night with raised
  lightness (feedback `#e58f80` family, improved `#8fd0aa` family); no hue
  gains a second meaning.
