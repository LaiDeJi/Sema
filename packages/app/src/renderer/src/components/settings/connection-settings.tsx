import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { ConnectionView } from '@sema/shared'
import { settingsSectionId } from '../../lib/shell'

export interface ConnectionSettingsSectionProps {
  connection: ConnectionView | null
}

/**
 * 模型与连接 in #27 is the summary only: dot · name · verified state · key
 * state, model ID, and the effective endpoint. Editing, `更换`, `测试连接` and
 * the advanced disclosure belong to #30.
 */
export function ConnectionSettingsSection({
  connection
}: ConnectionSettingsSectionProps): JSX.Element {
  const { t } = useTranslation()
  const sectionId = settingsSectionId('connection')
  const verified = connection?.verifiedAt !== null && connection?.verifiedAt !== undefined
  const keyStatus = connection
    ? connection.hasKey
      ? t('connection.keySaved')
      : connection.requiresKey
        ? t('connection.keyMissing')
        : t('connection.noKeyNeeded')
    : null
  const effective = connection ? (connection.resolvedBaseUrl ?? connection.baseUrl) : null
  const typedDiffers =
    connection !== null && connection.resolvedBaseUrl !== null
      ? connection.resolvedBaseUrl !== connection.baseUrl
      : false

  return (
    <section id={sectionId} aria-labelledby={`${sectionId}-title`} className="mb-9 scroll-mt-6">
      <h2 id={`${sectionId}-title`} className="text-[13px] font-medium tracking-[0.01em]">
        {t('settings.sectionConnection')}
      </h2>
      <p className="mt-1.5 text-[10.5px] leading-[1.65] text-ink-3">{t('settings.sharing')}</p>

      <div className="mt-4 border-t border-line pt-4">
        {connection ? (
          <div className="rounded-token border border-line bg-card px-3 py-3">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[12.5px] text-ink-2">
              <span
                className={
                  verified
                    ? 'h-1.5 w-1.5 shrink-0 rounded-full bg-accent'
                    : 'h-1.5 w-1.5 shrink-0 rounded-full border border-line-strong'
                }
                aria-hidden="true"
              />
              <span className="min-w-0 break-words font-medium text-ink">{connection.name}</span>
              <span className="rounded-full border border-line-strong px-2 py-px text-[10.5px] text-ink-3">
                {verified ? t('connection.verified') : t('connection.unverified')}
              </span>
              <span className="rounded-full border border-line-strong px-2 py-px text-[10.5px] text-ink-3">
                {keyStatus}
              </span>
            </div>

            <dl className="mt-3 grid grid-cols-[64px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[11.5px] leading-[1.6]">
              <dt className="text-ink-3">{t('settings.model')}</dt>
              <dd className="min-w-0 break-all text-ink-2">{connection.modelId}</dd>
              <dt className="text-ink-3">{t('settings.endpoint')}</dt>
              <dd className="min-w-0 break-all text-ink-2">
                {effective}
                {typedDiffers && connection.baseUrl !== effective && (
                  <span className="text-ink-3">
                    {' · '}
                    {t('settings.typedEndpoint', { url: connection.baseUrl })}
                  </span>
                )}
              </dd>
            </dl>
          </div>
        ) : (
          <p className="text-[11.5px] text-ink-3">{t('settings.noConnection')}</p>
        )}
      </div>
    </section>
  )
}
