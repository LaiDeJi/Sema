import { useEffect, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { SettingsSection } from '../../lib/shell'
import { SETTINGS_SECTIONS, settingsSectionId } from '../../lib/shell'
import { PageHeader, PageSurface } from '../shell/page-shell'

export interface SettingsPageProps {
  /** `模型与连接…` deep link; #27 consumes the section it names. */
  pendingSection: SettingsSection | null
  settingsRequest: number
}

const SECTION_LABEL_KEYS: Record<SettingsSection, string> = {
  profile: 'settings.sectionProfile',
  connection: 'settings.sectionConnection',
  logs: 'settings.sectionLogs'
}

/**
 * The Settings rail surface. #27 replaces the section bodies; the header is
 * already the documented exception with no page-level primary action.
 */
export function SettingsPage({ pendingSection, settingsRequest }: SettingsPageProps): JSX.Element {
  const { t } = useTranslation()

  useEffect(() => {
    if (!pendingSection) return
    const target = document.getElementById(settingsSectionId(pendingSection))
    if (!target) return
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    target.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' })
  }, [pendingSection, settingsRequest])

  return (
    <PageSurface>
      <PageHeader title={t('shell.navSettings')} sub={t('settings.sub')} />

      {SETTINGS_SECTIONS.map((section) => (
        <section
          key={section}
          id={settingsSectionId(section)}
          aria-labelledby={`${settingsSectionId(section)}-title`}
          className="mb-8 scroll-mt-6 border-t border-line pt-4"
        >
          <h2
            id={`${settingsSectionId(section)}-title`}
            className="mb-2 text-[12px] font-medium tracking-[0.02em] text-ink-2"
          >
            {t(SECTION_LABEL_KEYS[section])}
          </h2>
          <p className="text-[11.5px] leading-[1.7] text-ink-3">{t('shell.comingSoon')}</p>
        </section>
      ))}
    </PageSurface>
  )
}
