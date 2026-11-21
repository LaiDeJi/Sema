import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../ui/button'
import { PageHeader, PageSurface } from '../shell/page-shell'
import { Placeholder } from '../shell/placeholder'

export interface JournalPageProps {
  /** `开始专项练习` opens the drill range with 常错优先 (#9). */
  onStartDrills: () => void
}

/** Placeholder for #22: the header action and rail surface are live now. */
export function JournalPage({ onStartDrills }: JournalPageProps): JSX.Element {
  const { t } = useTranslation()

  return (
    <PageSurface>
      <PageHeader
        title={t('shell.navJournal')}
        sub={t('journal.sub')}
        action={<Button onClick={onStartDrills}>{t('journal.startDrill')}</Button>}
      />
      <Placeholder />
    </PageSurface>
  )
}
