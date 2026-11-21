import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { DrillIntent } from '../../lib/shell'
import { Button } from '../ui/button'
import { PageHeader, PageSurface } from '../shell/page-shell'
import { Placeholder } from '../shell/placeholder'

/**
 * Placeholder for #24. The journal already hands over one scope — `weak-first`
 * from the header, `pick` + category from a row — and #24 consumes
 * `intent`/`request` without changing the handoff contract.
 */
export interface DrillsPageProps {
  intent: DrillIntent | null
  request: number
}

export function DrillsPage(props: DrillsPageProps): JSX.Element {
  const { t } = useTranslation()

  return (
    <PageSurface>
      {/* #24 reads `intent`/`request`; the data attribute is the handoff seam. */}
      <div
        hidden
        data-drill-intent={
          props.intent ? `${props.intent.mode}:${props.intent.category ?? ''}` : ''
        }
      />
      <PageHeader
        title={t('shell.navDrills')}
        sub={t('drills.sub')}
        action={
          <Button disabled title={t('shell.comingSoon')}>
            {t('drills.start')}
          </Button>
        }
      />
      <Placeholder />
    </PageSurface>
  )
}
