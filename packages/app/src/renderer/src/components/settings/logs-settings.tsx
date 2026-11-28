import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { LogsInfo } from '@sema/shared'
import { settingsSectionId } from '../../lib/shell'

const HINT_CLASS = 'mt-1.5 text-micro leading-[1.65] text-ink-3'
const ACTION_CLASS =
  'text-label text-ink-2 underline underline-offset-2 transition-colors hover:text-ink focus-ring disabled:cursor-default disabled:opacity-60'

/** Locale-aware grouping/decimal, one fraction digit at most; NBSP unit. */
function formatBytes(bytes: number): string {
  const whole = new Intl.NumberFormat()
  const oneDecimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 })
  if (bytes < 1024) return `${whole.format(bytes)}\u00a0B`
  const kb = bytes / 1024
  if (kb < 1024) return `${oneDecimal.format(kb)}\u00a0KB`
  return `${oneDecimal.format(kb / 1024)}\u00a0MB`
}

/**
 * 日志: the global call-log row. Clear is one action through main's log writer
 * and is confirmed inline, never in a modal.
 */
export function LogsSettingsSection(): JSX.Element {
  const { t } = useTranslation()
  const [info, setInfo] = useState<LogsInfo | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const sectionId = settingsSectionId('logs')

  useEffect(() => {
    let active = true
    window.sema.logs
      .info()
      .then((next) => {
        if (active) setInfo(next)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [])

  async function openFolder(): Promise<void> {
    setFailed(false)
    try {
      await window.sema.logs.openFolder()
    } catch {
      setFailed(true)
    }
  }

  async function clearLogs(): Promise<void> {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try {
      setInfo(await window.sema.logs.clear())
      setConfirming(false)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section id={sectionId} aria-labelledby={`${sectionId}-title`} className="scroll-mt-6">
      <h2 id={`${sectionId}-title`} className="text-control font-medium tracking-[0.01em]">
        {t('settings.sectionLogs')}
      </h2>
      <p className={HINT_CLASS}>{t('settings.logsHint')}</p>

      <div className="mt-4 border-t border-line pt-4">
        <div className="rounded-token border border-line bg-card">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-line px-3 py-2">
            <span className="small-label">{t('settings.logs')}</span>
            {info && (
              <span className="text-micro tabular-nums text-ink-3">
                {t('settings.logTotal', { size: formatBytes(info.totalBytes) })}
              </span>
            )}
          </div>

          {info ? (
            <ul aria-live="polite">
              {info.files.map((file) => (
                <li
                  key={file.id}
                  className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-line px-3 py-2 text-label last:border-b-0"
                >
                  <span className="min-w-0 break-all font-mono text-ink-2">{file.name}</span>
                  <span className="text-micro tabular-nums text-ink-3">
                    {t('settings.logSpec', {
                      size: formatBytes(file.maxBytes),
                      count: file.rotated
                    })}
                  </span>
                  <span className="ms-auto tabular-nums text-ink-2">
                    {formatBytes(file.totalBytes)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            !failed && <p className="px-3 py-2 text-label text-ink-3">…</p>
          )}
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2">
          <button type="button" className={ACTION_CLASS} onClick={() => void openFolder()}>
            {t('settings.openFolder')}
          </button>

          {confirming ? (
            <>
              <span className="text-label text-ink-2">{t('settings.clearLogsConfirm')}</span>
              <button
                type="button"
                className={ACTION_CLASS}
                disabled={busy}
                onClick={() => void clearLogs()}
              >
                {t('settings.clearLogs')}
              </button>
              <button
                type="button"
                className={ACTION_CLASS}
                disabled={busy}
                onClick={() => setConfirming(false)}
              >
                {t('connection.cancel')}
              </button>
            </>
          ) : (
            <button type="button" className={ACTION_CLASS} onClick={() => setConfirming(true)}>
              {t('settings.clearLogs')}
            </button>
          )}
        </div>

        {failed && (
          <p
            role="alert"
            className="mt-2 border-s-2 border-feedback ps-2 text-label leading-[1.6] text-feedback"
          >
            {t('settings.logActionFailed')}
          </p>
        )}
      </div>
    </section>
  )
}
