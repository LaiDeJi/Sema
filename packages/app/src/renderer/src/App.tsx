import { useCallback, useEffect, useRef, useState, type JSX, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  DEFAULT_APPEARANCE,
  defaultProfileDraft,
  type Appearance,
  type ConnectionView,
  type ProfileDraft,
  type ProfileSettings,
  type RunFailureKind
} from '@sema/shared'
import { OnboardingScreen } from './components/onboarding/onboarding-screen'
import { ProfileFormScreen } from './components/onboarding/profile-form-screen'
import { AppShell } from './components/shell/app-shell'
import { DiscardConnectionDialog } from './components/shell/discard-connection-dialog'
import { RunCoordinator } from './components/shell/run-coordinator'
import { WindowFrame } from './components/shell/window-frame'
import { Button } from './components/ui/button'
import { applyAppearanceScheme } from './lib/appearance'
import { applyUiLanguage } from './lib/languages'
import type { RunNotice } from './lib/run-notices'
import {
  draftSeededWithUiLanguage,
  draftForWizardStep,
  firstRunUiLanguage
} from './lib/wizard-language'
import {
  closeSettings as closeSettingsNavigation,
  INITIAL_NAVIGATION,
  navigateTo,
  openConnectionSettings as openConnectionSettingsNavigation,
  openDrills,
  openSettingsSection,
  connectionFocusForFailure,
  type DrillIntent,
  type ShellNavigation,
  type SurfaceId
} from './lib/shell'
import { selectActiveProfile, upsertProfile } from './lib/shell-display'
import type { ModelTextHandoff, TopicHandoff } from './lib/topics'

interface ShellState {
  status: 'shell'
  profile: ProfileSettings
  profiles: ProfileSettings[]
  connection: ConnectionView | null
  navigation: ShellNavigation
  toast: boolean
}

type GateState =
  | { status: 'loading' }
  | { status: 'error' }
  | {
      status: 'connect'
      connection: ConnectionView | null
      /** A profile draft survives 返回 from screen 2. */
      draft: ProfileDraft | null
      uiLanguage: string
    }
  | { status: 'create-profile'; connection: ConnectionView; draft: ProfileDraft }
  | ShellState
  | { status: 'add-profile'; previous: ShellState; draft: ProfileDraft }

/** Pre-shell screens keep the same Paper drag strip under the traffic lights. */
function ScreenFrame({ children }: { children: ReactNode }): JSX.Element {
  return (
    <WindowFrame>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
    </WindowFrame>
  )
}

export function App(): JSX.Element {
  const { t } = useTranslation()
  const [gate, setGate] = useState<GateState>({ status: 'loading' })
  const [reloadToken, setReloadToken] = useState(0)
  const [journalCount, setJournalCount] = useState(0)
  const [journalRefresh, setJournalRefresh] = useState(0)
  /** `用这篇`: held at App level until the prefilled panel consumes it. */
  const [pendingTopic, setPendingTopic] = useState<TopicHandoff | null>(null)
  /** A history row's pick; held until the studio opens that document. */
  const [pendingDocumentId, setPendingDocumentId] = useState<string | null>(null)
  /** Topics' `范文`: held until the studio lands on the Model text tab. */
  const [pendingModel, setPendingModel] = useState<ModelTextHandoff | null>(null)
  /** Topics' `自拟题目`: held until the studio opens the extended panel. */
  const [pendingOwnTopic, setPendingOwnTopic] = useState(false)
  /** One off-surface completion notice at a time; owned by the coordinator. */
  const [runNotice, setRunNotice] = useState<RunNotice | null>(null)
  /** A fresh zero-issue correctness check in foreground Writing. */
  const [cleanCheck, setCleanCheck] = useState<{ profileId: string; nonce: number } | null>(null)
  /** Settings' inline connection form has edits that would be lost. */
  const [connectionDirty, setConnectionDirty] = useState(false)
  /** The app-wide Appearance choice (ADR-0008); main persists and repaints chrome. */
  const [appearance, setAppearance] = useState<Appearance>(DEFAULT_APPEARANCE)
  const appearanceRef = useRef<Appearance>(DEFAULT_APPEARANCE)
  /** Latest-pick sequence: a superseded save must not overwrite a newer pick. */
  const appearanceSeqRef = useRef(0)
  const setAppearanceState = useCallback((next: Appearance) => {
    appearanceRef.current = next
    setAppearance(next)
  }, [])
  /** What to do after the user confirms discarding the connection draft. */
  const [pendingLeave, setPendingLeave] = useState<
    | { type: 'navigate'; surface: SurfaceId }
    | { type: 'add-profile' }
    | { type: 'close-settings' }
    | null
  >(null)
  const shellUiLanguage = gate.status === 'shell' ? gate.profile.uiLanguage : null
  const shellProfileId = gate.status === 'shell' ? gate.profile.id : null
  const shellSurface = gate.status === 'shell' ? gate.navigation.surface : null

  // Chromium reports a contenteditable as :focus-visible even for a mouse
  // click. Track the last input modality so the editor ring stays keyboard-only
  // (styles.css); typing in a pointer-focused editor must not bring it back.
  useEffect(() => {
    const pointer = (): void => {
      document.documentElement.dataset.inputModality = 'pointer'
    }
    const keyboard = (event: KeyboardEvent): void => {
      if (event.key === 'Tab') document.documentElement.dataset.inputModality = 'keyboard'
    }
    document.addEventListener('pointerdown', pointer, true)
    document.addEventListener('keydown', keyboard, true)
    return () => {
      document.removeEventListener('pointerdown', pointer, true)
      document.removeEventListener('keydown', keyboard, true)
    }
  }, [])

  // The resolved scheme paints on <html>; System repaints when the OS flips.
  // Main syncs nativeTheme from the same choice, so the media query already
  // reflects a forced Light/Night in the Electron renderer.
  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = (): void => {
      applyAppearanceScheme(appearance, query.matches)
    }
    apply()
    query.addEventListener('change', apply)
    return () => query.removeEventListener('change', apply)
  }, [appearance])

  const changeAppearance = useCallback(
    async (next: Appearance): Promise<boolean> => {
      const previous = appearanceRef.current
      if (next === previous) return true
      const seq = ++appearanceSeqRef.current
      // Optimistic: the scheme effect paints immediately; a failed save
      // restores the previous choice and its painted scheme. A newer pick
      // supersedes this call: its own save settles the final state.
      setAppearanceState(next)
      try {
        const saved = await window.sema.appearance.set(next)
        if (seq !== appearanceSeqRef.current) return true
        setAppearanceState(saved)
        return true
      } catch {
        if (seq !== appearanceSeqRef.current) return true
        setAppearanceState(previous)
        return false
      }
    },
    [setAppearanceState]
  )

  // A completion notice is polite and transient: it stays long enough to act
  // on, then clears itself. Only the View action is shown with it.
  useEffect(() => {
    if (!runNotice) return
    const timer = window.setTimeout(() => setRunNotice(null), 8000)
    return () => window.clearTimeout(timer)
  }, [runNotice])

  // The active profile's UI language drives the whole chrome. Settings applies
  // it optimistically; this keeps every other update path on the same rule.
  useEffect(() => {
    if (shellUiLanguage) applyUiLanguage(shellUiLanguage)
  }, [shellUiLanguage])

  useEffect(() => {
    let active = true
    Promise.all([window.sema.connection.get(), window.sema.profiles.list()])
      .then(([connection, list]) => {
        if (!active) return
        setAppearanceState(list.appearance)

        if (!connection) {
          // The first-run copy follows the OS locale, the same rule the
          // profile draft uses, so the wizard cannot flip between screens.
          const uiLanguage = firstRunUiLanguage(navigator.language)
          applyUiLanguage(uiLanguage)
          setGate({
            status: 'connect',
            connection: null,
            draft: null,
            uiLanguage
          })
          return
        }

        const activeProfile = selectActiveProfile(list)
        if (!activeProfile) {
          const draft = defaultProfileDraft(navigator.language)
          applyUiLanguage(draft.uiLanguage)
          setGate({ status: 'create-profile', connection, draft })
          return
        }

        applyUiLanguage(activeProfile.uiLanguage)
        setGate({
          status: 'shell',
          profile: activeProfile,
          profiles: list.profiles,
          connection,
          navigation: INITIAL_NAVIGATION,
          toast: false
        })
      })
      .catch(() => {
        if (active) setGate({ status: 'error' })
      })
    return () => {
      active = false
    }
  }, [reloadToken, setAppearanceState])

  // Main remains the source of truth for the stored verification stamp.
  useEffect(
    () =>
      window.sema.connection.onChanged((connection) => {
        setGate((current) => {
          if (current.status === 'shell') return { ...current, connection }
          // A run-driven stamp can land while add-profile is open; returning
          // to the shell must not show a stale rail dot.
          if (current.status === 'add-profile') {
            return { ...current, previous: { ...current.previous, connection } }
          }
          return current
        })
      }),
    []
  )

  // The rail badge is the same all-time non-excluded count as the page header.
  // It refreshes on mount, on a surface change, and after a settle — never by
  // polling. The settle event is already broadcast by main to the studio.
  useEffect(() => {
    if (!shellProfileId) return
    let active = true
    void window.sema.journal
      .count({ profileId: shellProfileId })
      .then((totals) => {
        if (active) setJournalCount(totals.issues)
      })
      .catch(() => {
        if (active) setJournalCount(0)
      })
    return () => {
      active = false
    }
  }, [shellProfileId, shellSurface, journalRefresh])

  // Feedback settles are observed once by the app-level RunCoordinator, which
  // replaces this former duplicate subscription. It also owns completion
  // notices for runs that finish while another surface is in the foreground.

  // Exclusions and undos change the all-time non-excluded badge immediately;
  // main broadcasts the new totals once the append succeeds.
  useEffect(
    () =>
      window.sema.journal.onChanged((change) => {
        if (change.profileId !== shellProfileId) return
        setJournalCount(change.totals.issues)
      }),
    [shellProfileId]
  )

  const retry = useCallback(() => {
    setGate({ status: 'loading' })
    setReloadToken((token) => token + 1)
  }, [])

  function finishConnection(
    connection: ConnectionView,
    draft: ProfileDraft | null,
    wizardUiLanguage: string
  ): void {
    if (draft) {
      // The wizard's language is the source of truth: a picker change made on
      // screen 1 after a 返回 must not be reverted by the draft's older copy.
      const seeded = draftForWizardStep(draft, navigator.language, wizardUiLanguage)
      applyUiLanguage(seeded.uiLanguage)
      setGate({ status: 'create-profile', connection, draft: seeded })
      return
    }

    // A partial reset can have profiles but no connection: after saving one,
    // return to the existing profile instead of asking for a new one.
    void window.sema.profiles
      .list()
      .then((list) => {
        const existing = selectActiveProfile(list)
        if (existing) {
          applyUiLanguage(existing.uiLanguage)
          setGate({
            status: 'shell',
            profile: existing,
            profiles: list.profiles,
            connection,
            navigation: INITIAL_NAVIGATION,
            toast: false
          })
          return
        }
        // The wizard's language wins over the OS guess: screen 1's picker
        // choice seeds the draft, and screen 2 never flips the copy.
        const nextDraft = draftForWizardStep(null, navigator.language, wizardUiLanguage)
        applyUiLanguage(nextDraft.uiLanguage)
        setGate({ status: 'create-profile', connection, draft: nextDraft })
      })
      .catch(() => setGate({ status: 'error' }))
  }

  function openAddProfile(previous: ShellState): void {
    setPendingTopic(null)
    setPendingModel(null)
    setPendingOwnTopic(false)
    setCleanCheck(null)
    setGate({
      status: 'add-profile',
      previous,
      // Entering the form must not flip the copy: the active profile's
      // language seeds the draft, and the picker can change it from there.
      draft: draftSeededWithUiLanguage(navigator.language, previous.profile.uiLanguage)
    })
  }

  /** Rail switching is already persisted by `profiles.setActive` in the rail. */
  function switchProfile(profile: ProfileSettings): void {
    setPendingTopic(null)
    setPendingDocumentId(null)
    setPendingModel(null)
    setPendingOwnTopic(false)
    setCleanCheck(null)
    applyUiLanguage(profile.uiLanguage)
    setGate((current) =>
      current.status === 'shell'
        ? { ...current, profile, profiles: upsertProfile(current.profiles, profile) }
        : current
    )
  }

  function navigateNow(surface: SurfaceId): void {
    if (surface !== 'writing') {
      setPendingTopic(null)
      setPendingDocumentId(null)
      setPendingModel(null)
      setPendingOwnTopic(false)
      // The clean-check view belongs to foreground Writing; leaving it ends the
      // transient celebration instead of replaying it on the next visit.
      setCleanCheck(null)
    }
    setGate((current) =>
      current.status === 'shell'
        ? { ...current, navigation: navigateTo(current.navigation, surface) }
        : current
    )
  }

  function navigate(surface: SurfaceId): void {
    if (gate.status === 'shell' && gate.navigation.settingsOpen && connectionDirty) {
      setPendingLeave({ type: 'navigate', surface })
      return
    }
    navigateNow(surface)
  }

  function requestAddProfile(): void {
    if (gate.status !== 'shell') return
    if (gate.navigation.settingsOpen && connectionDirty) {
      setPendingLeave({ type: 'add-profile' })
      return
    }
    openAddProfile(gate)
  }

  function openSettings(): void {
    setGate((current) =>
      current.status === 'shell'
        ? {
            ...current,
            navigation: openSettingsSection(current.navigation, 'profile')
          }
        : current
    )
  }

  function requestCloseSettings(): void {
    if (gate.status !== 'shell') return
    if (connectionDirty) {
      setPendingLeave({ type: 'close-settings' })
      return
    }
    setGate((current) =>
      current.status === 'shell'
        ? { ...current, navigation: closeSettingsNavigation(current.navigation) }
        : current
    )
  }

  function stayOnSettings(): void {
    setPendingLeave(null)
  }

  function discardConnectionDraft(): void {
    const pending = pendingLeave
    setPendingLeave(null)
    setConnectionDirty(false)
    if (!pending) return
    if (pending.type === 'navigate') {
      navigateNow(pending.surface)
      return
    }
    if (pending.type === 'close-settings') {
      setGate((current) =>
        current.status === 'shell'
          ? { ...current, navigation: closeSettingsNavigation(current.navigation) }
          : current
      )
      return
    }
    if (gate.status === 'shell') openAddProfile(gate)
  }

  /** `用这篇` navigates to writing now; #26 opens the prefilled panel there. */
  function useTopic(handoff: TopicHandoff): void {
    setPendingTopic(handoff)
    setGate((current) =>
      current.status === 'shell'
        ? {
            ...current,
            navigation: navigateTo(current.navigation, 'writing', { focus: false })
          }
        : current
    )
  }

  /** #26 calls this once the prefilled panel is open. */
  function topicHandoffHandled(): void {
    setPendingTopic(null)
  }

  /** A history row navigates to writing now; the studio opens the document. */
  function openDocumentFromHistory(documentId: string): void {
    setPendingDocumentId(documentId)
    setGate((current) =>
      current.status === 'shell'
        ? {
            ...current,
            navigation: navigateTo(current.navigation, 'writing', { focus: false })
          }
        : current
    )
  }

  /** The studio calls this once it has opened the pending document. */
  function documentHandoffHandled(): void {
    setPendingDocumentId(null)
  }

  /** Topics' `范文` navigates to writing now; the studio lands on Model text. */
  function openModelText(handoff: ModelTextHandoff): void {
    setPendingModel(handoff)
    setGate((current) =>
      current.status === 'shell'
        ? {
            ...current,
            navigation: navigateTo(current.navigation, 'writing', { focus: false })
          }
        : current
    )
  }

  /** The studio calls this once it has consumed the model handoff. */
  function modelHandoffHandled(): void {
    setPendingModel(null)
  }

  /** Topics' `自拟题目` navigates to writing; the studio opens the panel. */
  function startOwnTopic(): void {
    setPendingOwnTopic(true)
    setGate((current) =>
      current.status === 'shell'
        ? {
            ...current,
            navigation: navigateTo(current.navigation, 'writing', { focus: false })
          }
        : current
    )
  }

  function ownTopicHandled(): void {
    setPendingOwnTopic(false)
  }

  function setConnection(connection: ConnectionView): void {
    setGate((current) => (current.status === 'shell' ? { ...current, connection } : current))
  }

  /** `开始专项练习` and `练这一类` hand one scope to #24; never the journal's view. */
  function startDrills(intent: DrillIntent): void {
    setGate((current) =>
      current.status === 'shell'
        ? { ...current, navigation: openDrills(current.navigation, intent) }
        : current
    )
  }

  /**
   * One path for `profile:update`: the active profile and the profile list both
   * refresh, so the rail card, its popover, and the next generation inputs see
   * the new name, level, UI language, or scenarios immediately.
   */
  function updateProfile(updated: ProfileSettings): void {
    setGate((state) => {
      if (state.status === 'shell' && state.profile.id === updated.id) {
        return {
          ...state,
          profile: updated,
          profiles: upsertProfile(state.profiles, updated)
        }
      }
      // A save can settle while add-profile is open; keep the snapshot that
      // Settings will return to in sync with what was just written.
      if (state.status === 'add-profile' && state.previous.profile.id === updated.id) {
        return {
          ...state,
          previous: {
            ...state.previous,
            profile: updated,
            profiles: upsertProfile(state.previous.profiles, updated)
          }
        }
      }
      return state
    })
  }

  /**
   * A completion notice's `View …` action returns to the surface that started
   * the run. A run settles under its original profile even after a switch, so
   * restore that profile first, then navigate.
   */
  function viewRun(notice: RunNotice): void {
    setRunNotice(null)
    if (gate.status !== 'shell') return
    if (notice.profileId !== gate.profile.id) {
      const owner = gate.profiles.find((profile) => profile.id === notice.profileId)
      if (owner) {
        void window.sema.profiles.setActive(owner.id)
        applyUiLanguage(owner.uiLanguage)
        setGate((current) =>
          current.status === 'shell'
            ? {
                ...current,
                profile: owner,
                profiles: upsertProfile(current.profiles, owner)
              }
            : current
        )
      }
    }
    navigateNow(notice.surface)
  }

  function clearConnectionFocus(): void {
    setGate((current) =>
      current.status === 'shell'
        ? {
            ...current,
            navigation: { ...current.navigation, connectionFocus: null }
          }
        : current
    )
  }

  /** The studio consumed the one-shot writing focus request. */
  const consumeSurfaceFocus = useCallback((): void => {
    setGate((current) =>
      current.status === 'shell' && current.navigation.surfaceFocusRequest !== 0
        ? {
            ...current,
            navigation: { ...current.navigation, surfaceFocusRequest: 0 }
          }
        : current
    )
  }, [])

  const dismissCleanCheck = useCallback((): void => {
    setCleanCheck(null)
  }, [])

  function openConnectionSettings(kind?: RunFailureKind): void {
    setGate((current) =>
      current.status === 'shell'
        ? {
            ...current,
            navigation: kind
              ? openConnectionSettingsNavigation(
                  current.navigation,
                  connectionFocusForFailure(kind)
                )
              : openSettingsSection(current.navigation, 'connection')
          }
        : current
    )
  }

  if (gate.status === 'loading') {
    return (
      <ScreenFrame>
        <div className="grid h-full place-items-center bg-desk">
          <p className="text-[12.5px] text-ink-3">{t('onboarding.bootLoading')}</p>
        </div>
      </ScreenFrame>
    )
  }

  if (gate.status === 'error') {
    return (
      <ScreenFrame>
        <div className="grid h-full place-items-center bg-desk px-6">
          <div className="text-center">
            <p className="mb-4 text-[12.5px] text-ink-3">{t('onboarding.bootError')}</p>
            <Button variant="outline" onClick={retry}>
              {t('onboarding.retry')}
            </Button>
          </div>
        </div>
      </ScreenFrame>
    )
  }

  if (gate.status === 'connect') {
    return (
      <ScreenFrame>
        <OnboardingScreen
          initialConnection={gate.connection}
          uiLanguage={gate.uiLanguage}
          onUiLanguageChange={(code) => {
            applyUiLanguage(code)
            setGate((current) =>
              current.status === 'connect' ? { ...current, uiLanguage: code } : current
            )
          }}
          onDone={(connection) => finishConnection(connection, gate.draft, gate.uiLanguage)}
        />
      </ScreenFrame>
    )
  }

  if (gate.status === 'create-profile') {
    return (
      <ScreenFrame>
        <ProfileFormScreen
          mode="first-run"
          draft={gate.draft}
          appearance={appearance}
          onAppearanceChange={changeAppearance}
          onDraftChange={(draft) =>
            setGate((current) =>
              current.status === 'create-profile' ? { ...current, draft } : current
            )
          }
          onBack={() =>
            setGate({
              status: 'connect',
              connection: gate.connection,
              draft: gate.draft,
              uiLanguage: gate.draft.uiLanguage
            })
          }
          onCreated={(profile) => {
            applyUiLanguage(profile.uiLanguage)
            setGate({
              status: 'shell',
              profile,
              profiles: [profile],
              connection: gate.connection,
              navigation: INITIAL_NAVIGATION,
              toast: true
            })
          }}
        />
      </ScreenFrame>
    )
  }

  if (gate.status === 'add-profile') {
    return (
      <ScreenFrame>
        <ProfileFormScreen
          mode="add"
          draft={gate.draft}
          appearance={appearance}
          onAppearanceChange={changeAppearance}
          onDraftChange={(draft) =>
            setGate((current) =>
              current.status === 'add-profile' ? { ...current, draft } : current
            )
          }
          onBack={() => {
            applyUiLanguage(gate.previous.profile.uiLanguage)
            setGate(gate.previous)
          }}
          onCreated={(profile) => {
            applyUiLanguage(profile.uiLanguage)
            setGate({
              ...gate.previous,
              profile,
              profiles: upsertProfile(gate.previous.profiles, profile),
              toast: false
            })
          }}
        />
      </ScreenFrame>
    )
  }

  return (
    <>
      <RunCoordinator
        profileId={shellProfileId}
        surface={shellSurface ?? 'writing'}
        onFeedbackSettled={() => setJournalRefresh((token) => token + 1)}
        onNotice={setRunNotice}
        onCleanCheck={(profileId) =>
          setCleanCheck((current) => ({
            profileId,
            nonce: (current?.nonce ?? 0) + 1
          }))
        }
      />
      <AppShell
        profile={gate.profile}
        profiles={gate.profiles}
        connection={gate.connection}
        navigation={gate.navigation}
        toast={gate.toast}
        journalCount={journalCount}
        pendingTopic={pendingTopic}
        pendingDocumentId={pendingDocumentId}
        pendingModel={pendingModel}
        pendingOwnTopic={pendingOwnTopic}
        onNavigate={navigate}
        onUseTopic={useTopic}
        onTopicHandoffHandled={topicHandoffHandled}
        onOpenDocument={openDocumentFromHistory}
        onDocumentHandoffHandled={documentHandoffHandled}
        onOpenModelText={openModelText}
        onModelHandoffHandled={modelHandoffHandled}
        onOwnTopic={startOwnTopic}
        onOwnTopicHandled={ownTopicHandled}
        onStartDrills={startDrills}
        onProfileSwitched={switchProfile}
        onProfileUpdated={updateProfile}
        appearance={appearance}
        onAppearanceChange={changeAppearance}
        onAddProfile={requestAddProfile}
        onOpenSettings={openSettings}
        onCloseSettings={requestCloseSettings}
        onConnectionChanged={setConnection}
        onCheckConnection={openConnectionSettings}
        onConnectionDirtyChange={setConnectionDirty}
        onConnectionFocusConsumed={clearConnectionFocus}
        onSurfaceFocusConsumed={consumeSurfaceFocus}
        cleanCheckNonce={
          cleanCheck && cleanCheck.profileId === gate.profile.id ? cleanCheck.nonce : null
        }
        onCleanCheckDone={dismissCleanCheck}
        runNotice={runNotice}
        onViewRunNotice={viewRun}
      />
      {pendingLeave && (
        <DiscardConnectionDialog onStay={stayOnSettings} onDiscard={discardConnectionDraft} />
      )}
    </>
  )
}
