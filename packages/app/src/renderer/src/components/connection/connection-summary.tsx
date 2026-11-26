import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { findPresetForConnection, presetExposesBaseUrl, type ConnectionView } from '@sema/shared'

export interface ConnectionSummaryProps {
  connection: ConnectionView
  onChange?: () => void
}

/**
 * Saved connection row: dot · name · model · verified state · key state ·
 * change link, then the saved/unverified note and the resolved endpoint.
 */
export function ConnectionSummary({ connection, onChange }: ConnectionSummaryProps): JSX.Element {
  const { t } = useTranslation()
  const verified = connection.verifiedAt !== null
  const keyStatus = connection.hasKey
    ? t('connection.keySaved')
    : connection.requiresKey
      ? t('connection.keyMissing')
      : t('connection.noKeyNeeded')
  const preset = findPresetForConnection(connection)
  // Cloud presets own their base URL: the summary never shows a URL a cloud
  // row hides in the form. Custom and local connections keep the detail.
  const exposeEndpoint = presetExposesBaseUrl(preset)
  const resolved =
    exposeEndpoint &&
    connection.resolvedBaseUrl &&
    connection.resolvedBaseUrl !== connection.baseUrl
      ? connection.resolvedBaseUrl
      : null

  return (
    <div>
      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-token border border-line bg-card px-3 py-2.5 text-[12.5px] text-ink-2">
        <span
          className={
            verified
              ? 'h-1.5 w-1.5 shrink-0 rounded-full bg-accent'
              : 'h-1.5 w-1.5 shrink-0 rounded-full border border-line-strong'
          }
          aria-hidden="true"
        />
        <span className="min-w-0 break-words">
          {connection.name} · {connection.modelId}
        </span>
        <span className="rounded-full border border-line-strong px-2 py-px text-[10.5px] text-ink-3">
          {verified ? t('connection.verified') : t('connection.unverified')}
        </span>
        <span className="rounded-full border border-line-strong px-2 py-px text-[10.5px] text-ink-3">
          {keyStatus}
        </span>
        {onChange && (
          <button
            type="button"
            className="ml-auto rounded px-0.5 py-0.5 text-[11.5px] text-accent underline underline-offset-2 transition-colors hover:opacity-75 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            onClick={onChange}
          >
            {t('connection.change')}
          </button>
        )}
      </div>
      <p className="mt-1.5 text-[10.5px] leading-[1.65] text-ink-3">
        {verified ? t('connection.savedNote') : t('connection.unverifiedNote')}
      </p>
      {resolved && (
        <p className="mt-1 text-[10.5px] leading-[1.65] text-ink-3">
          {t('connection.resolvedEndpoint', { url: resolved })}
        </p>
      )}
    </div>
  )
}
