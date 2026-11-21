import { useCallback, useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import {
  defaultProfileDraft,
  type ConnectionView,
  type ProfileDraft,
  type ProfileSettings
} from '@sema/shared'
import { OnboardingScreen } from './components/onboarding/onboarding-screen'
import { ProfileFormScreen } from './components/onboarding/profile-form-screen'
import { InterimShell } from './components/shell/interim-shell'
import { Button } from './components/ui/button'
import { applyUiLanguage } from './lib/languages'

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
  | { status: 'shell'; profile: ProfileSettings; toast: boolean }
  | { status: 'add-profile'; previous: ProfileSettings; draft: ProfileDraft }

export function App(): JSX.Element {
  const { t } = useTranslation()
  const [gate, setGate] = useState<GateState>({ status: 'loading' })
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    let active = true
    Promise.all([window.sema.connection.get(), window.sema.profiles.list()])
      .then(([connection, list]) => {
        if (!active) return

        if (!connection) {
          setGate({
            status: 'connect',
            connection: null,
            draft: null,
            uiLanguage: 'zh-Hans'
          })
          return
        }

        const activeProfile =
          list.profiles.find((profile) => profile.id === list.activeId) ?? list.profiles[0]
        if (!activeProfile) {
          const draft = defaultProfileDraft(navigator.language)
          applyUiLanguage(draft.uiLanguage)
          setGate({ status: 'create-profile', connection, draft })
          return
        }

        applyUiLanguage(activeProfile.uiLanguage)
        setGate({ status: 'shell', profile: activeProfile, toast: false })
      })
      .catch(() => {
        if (active) setGate({ status: 'error' })
      })
    return () => {
      active = false
    }
  }, [reloadToken])

  const retry = useCallback(() => {
    setGate({ status: 'loading' })
    setReloadToken((token) => token + 1)
  }, [])

  function finishConnection(connection: ConnectionView, draft: ProfileDraft | null): void {
    if (draft) {
      applyUiLanguage(draft.uiLanguage)
      setGate({ status: 'create-profile', connection, draft })
      return
    }

    // A partial reset can have profiles but no connection: after saving one,
    // return to the existing profile instead of asking for a new one.
    void window.sema.profiles
      .list()
      .then((list) => {
        const existing =
          list.profiles.find((profile) => profile.id === list.activeId) ?? list.profiles[0]
        if (existing) {
          applyUiLanguage(existing.uiLanguage)
          setGate({ status: 'shell', profile: existing, toast: false })
          return
        }
        const nextDraft = defaultProfileDraft(navigator.language)
        applyUiLanguage(nextDraft.uiLanguage)
        setGate({ status: 'create-profile', connection, draft: nextDraft })
      })
      .catch(() => setGate({ status: 'error' }))
  }

  function openAddProfile(previous: ProfileSettings): void {
    setGate({
      status: 'add-profile',
      previous,
      draft: defaultProfileDraft(navigator.language)
    })
  }

  if (gate.status === 'loading') {
    return (
      <div className="grid h-full place-items-center bg-desk">
        <p className="text-[12.5px] text-ink-3">{t('onboarding.bootLoading')}</p>
      </div>
    )
  }

  if (gate.status === 'error') {
    return (
      <div className="grid h-full place-items-center bg-desk px-6">
        <div className="text-center">
          <p className="mb-4 text-[12.5px] text-ink-3">{t('onboarding.bootError')}</p>
          <Button variant="outline" onClick={retry}>
            {t('onboarding.retry')}
          </Button>
        </div>
      </div>
    )
  }

  if (gate.status === 'connect') {
    return (
      <OnboardingScreen
        initialConnection={gate.connection}
        uiLanguage={gate.uiLanguage}
        onUiLanguageChange={(code) => {
          applyUiLanguage(code)
          setGate((current) =>
            current.status === 'connect' ? { ...current, uiLanguage: code } : current
          )
        }}
        onDone={(connection) => finishConnection(connection, gate.draft)}
      />
    )
  }

  if (gate.status === 'create-profile') {
    return (
      <ProfileFormScreen
        mode="first-run"
        draft={gate.draft}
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
          setGate({ status: 'shell', profile, toast: true })
        }}
      />
    )
  }

  if (gate.status === 'add-profile') {
    return (
      <ProfileFormScreen
        mode="add"
        draft={gate.draft}
        onDraftChange={(draft) =>
          setGate((current) => (current.status === 'add-profile' ? { ...current, draft } : current))
        }
        onBack={() => {
          applyUiLanguage(gate.previous.uiLanguage)
          setGate({ status: 'shell', profile: gate.previous, toast: false })
        }}
        onCreated={(profile) => {
          applyUiLanguage(profile.uiLanguage)
          setGate({ status: 'shell', profile, toast: false })
        }}
      />
    )
  }

  return (
    <InterimShell
      profile={gate.profile}
      toast={gate.toast}
      onAddProfile={() => openAddProfile(gate.profile)}
    />
  )
}
