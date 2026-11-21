import { useCallback, useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { ConnectionView } from '@sema/shared'
import { EditorPane } from './components/studio/editor-pane'
import { InspectorPane } from './components/studio/inspector-pane'
import { TopBar } from './components/studio/top-bar'
import { NextStepScreen } from './components/onboarding/next-step-screen'
import { OnboardingScreen } from './components/onboarding/onboarding-screen'
import { Button } from './components/ui/button'

type GateState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'onboarding' }
  | { status: 'next'; connection: ConnectionView }
  | { status: 'studio' }

function Studio(): JSX.Element {
  return (
    <div className="flex h-full flex-col bg-desk text-ink">
      <TopBar />
      <main className="flex min-h-0 flex-1 max-[1100px]:flex-col">
        <EditorPane />
        <InspectorPane />
      </main>
    </div>
  )
}

export function App(): JSX.Element {
  const { t } = useTranslation()
  const [gate, setGate] = useState<GateState>({ status: 'loading' })
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    let active = true
    window.sema.connection
      .get()
      .then((connection) => {
        if (!active) return
        setGate(connection ? { status: 'next', connection } : { status: 'onboarding' })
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

  if (gate.status === 'onboarding') {
    return <OnboardingScreen onDone={(connection) => setGate({ status: 'next', connection })} />
  }

  if (gate.status === 'next') {
    return (
      <NextStepScreen
        connection={gate.connection}
        onConnectionChange={(connection) => setGate({ status: 'next', connection })}
        onOpenStudio={() => setGate({ status: 'studio' })}
      />
    )
  }

  return <Studio />
}
