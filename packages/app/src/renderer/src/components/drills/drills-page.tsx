import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../ui/button'
import { PageHeader, PageSurface } from '../shell/page-shell'
import { Placeholder } from '../shell/placeholder'

/** Placeholder for #24: the range screen's start action arrives with drills. */
export function DrillsPage(): JSX.Element {
  const { t } = useTranslation()

  return (
    <PageSurface>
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
