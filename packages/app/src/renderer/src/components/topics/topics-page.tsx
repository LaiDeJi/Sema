import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader, PageSurface } from '../shell/page-shell'
import { Placeholder } from '../shell/placeholder'

/** Placeholder for #23; the surface auto-runs on entry and has no header action. */
export function TopicsPage(): JSX.Element {
  const { t } = useTranslation()

  return (
    <PageSurface>
      <PageHeader title={t('shell.navTopics')} sub={t('topics.sub')} />
      <Placeholder />
    </PageSurface>
  )
}
