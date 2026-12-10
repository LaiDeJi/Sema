import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import {
  findPresetForConnection,
  hasAdvancedConnectionData,
  presetExposesBaseUrl,
  type ConnectionView
} from '@sema/shared'
import { requestConnectionCatalog } from '../../lib/connection-catalog'
import { probeCopy } from '../../lib/connection-form'
import { canAutoFetchModelCatalog } from '../../lib/model-choice'
import type { ConnectionFocus } from '../../lib/shell'
import { settingsSectionId } from '../../lib/shell'
import { ProviderForm, type ProviderFormFocus } from '../connection/provider-form'
import { Button } from '../ui/button'

export interface ConnectionSettingsSectionProps {
  connection: ConnectionView | null
  /** The tab is the active Settings section; becoming visible force-refreshes the model catalog. */
  visible: boolean
  /** A `检查连接` deep link's target; consumed once per `request`. */
  focus: ConnectionFocus | null
  /** Increments on every deep link; a mounted section still honors a new one. */
  request: number
  /** Clear the shell's pending focus after it has been applied once. */
  onFocusConsumed: () => void
  onConnectionChanged: (connection: ConnectionView) => void
  /** Settings' unsaved-edit guard; threads up to the shell navigation. */
  onDirtyChange: (dirty: boolean) => void
}

type ProbeNote = ReturnType<typeof probeCopy>

const LINK_CLASS =
  'rounded px-0.5 py-0.5 text-label text-accent underline underline-offset-2 hover:opacity-75 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:opacity-50'

const CHIP_CLASS = 'rounded-full border border-line-strong px-2 py-px text-micro text-ink-3'

/**
 * 模型与连接 (#30). One app-level connection shared by every profile: the saved
 * summary with 更换 / 测试连接 / 高级选项, and the inline shared provider form.
 * A mid-edit `connection:changed` raises a notice and makes save re-probe; it
 * never replaces the draft.
 */
export function ConnectionSettingsSection({
  connection,
  visible,
  focus,
  request,
  onFocusConsumed,
  onConnectionChanged,
  onDirtyChange
}: ConnectionSettingsSectionProps): JSX.Element {
  const { t } = useTranslation()
  const sectionId = settingsSectionId('connection')
  const [editing, setEditing] = useState(focus === 'key' || focus === 'model')
  const [advancedDefaultOpen, setAdvancedDefaultOpen] = useState(false)
  const [formFocus, setFormFocus] = useState<ProviderFormFocus>(
    focus === 'key' || focus === 'model' ? focus : null
  )
  const [probeNote, setProbeNote] = useState<ProbeNote | null>(null)
  const [verifying, setVerifying] = useState(false)
  const [lastRequest, setLastRequest] = useState(request)
  const testButtonRef = useRef<HTMLButtonElement>(null)
  /** This visible entry already used its one background fetch (even when a guard skipped it). */
  const visibleEntryRef = useRef(false)

  // A deep link can arrive while Settings is already mounted; adjust in the
  // same render rather than losing the request in an effect.
  if (request !== lastRequest) {
    setLastRequest(request)
    if (focus === 'key' || focus === 'model') {
      setProbeNote(null)
      setAdvancedDefaultOpen(false)
      setFormFocus(focus)
      setEditing(true)
    }
  }

  // `检查连接` arrives on a mount from another surface; focus 测试连接 once.
  useEffect(() => {
    if (focus !== 'test') return
    testButtonRef.current?.focus()
    onFocusConsumed()
  }, [focus, onFocusConsumed])

  useEffect(() => {
    return () => onDirtyChange(false)
  }, [onDirtyChange])

  // Opening the tab force-refreshes the saved catalog in the background:
  // once per visible entry (a guard-skipped entry still counts, so a
  // connection saved mid-entry waits for the next entry), shared in flight
  // with the form backfill via requestConnectionCatalog, silent on failure
  // (the cached catalog and next open stay the fallback). Main persists a
  // success and broadcasts it; an open draft hydrates or ignores it as before.
  useEffect(() => {
    if (!visible) {
      visibleEntryRef.current = false
      return
    }
    if (visibleEntryRef.current) return
    visibleEntryRef.current = true
    if (!canAutoFetchModelCatalog(connection)) return
    void requestConnectionCatalog({ force: true }).catch(() => undefined)
  }, [visible, connection])

  const verified = connection !== null && connection.verifiedAt !== null
  const advancedSet = connection !== null && hasAdvancedConnectionData(connection)
  const effective = connection ? (connection.resolvedBaseUrl ?? connection.baseUrl) : null
  const preset = findPresetForConnection(connection)
  // The summary hides the endpoint for cloud presets, matching the form.
  const exposeEndpoint = presetExposesBaseUrl(preset)
  const typedDiffers =
    connection !== null &&
    connection.resolvedBaseUrl !== null &&
    connection.resolvedBaseUrl !== connection.baseUrl

  function startEditing(nextFocus: ProviderFormFocus = null, advancedOpen = false): void {
    setProbeNote(null)
    setAdvancedDefaultOpen(advancedOpen)
    setFormFocus(nextFocus)
    setEditing(true)
  }

  function cancelEditing(): void {
    setEditing(false)
    setAdvancedDefaultOpen(false)
    setFormFocus(null)
    setProbeNote(null)
    onDirtyChange(false)
  }

  function saved(connection: ConnectionView): void {
    setEditing(false)
    setAdvancedDefaultOpen(false)
    setFormFocus(null)
    onDirtyChange(false)
    onConnectionChanged(connection)
  }

  async function testConnection(): Promise<void> {
    if (verifying) return
    setVerifying(true)
    setProbeNote(null)
    try {
      const result = await window.sema.connection.verify()
      onConnectionChanged(result.connection)
      setProbeNote(probeCopy(result.probe, t))
    } catch {
      setProbeNote({ tone: 'error', text: t('settings.testFailed'), field: null })
    } finally {
      setVerifying(false)
    }
  }

  const keyStatus = connection
    ? connection.hasKey
      ? t('connection.keySaved')
      : connection.requiresKey
        ? t('connection.keyMissing')
        : t('connection.noKeyNeeded')
    : null

  return (
    <section id={sectionId} aria-labelledby={`${sectionId}-title`} className="mb-9 scroll-mt-6">
      <h2 id={`${sectionId}-title`} className="text-control font-medium tracking-[0.01em]">
        {t('settings.sectionConnection')}
      </h2>
      <p className="mt-1.5 text-micro leading-[1.65] text-ink-3">{t('settings.sharing')}</p>

      <div className="mt-4 border-t border-line pt-4">
        {editing ? (
          <ProviderForm
            connection={connection}
            advanced
            advancedDefaultOpen={advancedDefaultOpen}
            focusField={formFocus}
            mode="settings"
            onSaved={saved}
            onCancel={cancelEditing}
            onDirtyChange={onDirtyChange}
            onFocusHandled={() => {
              setFormFocus(null)
              onFocusConsumed()
            }}
          />
        ) : connection ? (
          <div>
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
                <span className={CHIP_CLASS}>
                  {verified ? t('connection.verified') : t('connection.unverified')}
                </span>
                {connection.requiresKey && !connection.hasKey ? (
                  <button
                    type="button"
                    className={`${CHIP_CLASS} underline decoration-line-strong underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent`}
                    onClick={() => startEditing('key')}
                  >
                    {keyStatus}
                  </button>
                ) : (
                  <span className={CHIP_CLASS}>{keyStatus}</span>
                )}
              </div>

              <dl className="mt-3 grid grid-cols-[64px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-label leading-[1.6]">
                <dt className="text-ink-3">{t('settings.model')}</dt>
                <dd className="min-w-0 break-all text-ink-2">{connection.modelId}</dd>
                {exposeEndpoint && (
                  <>
                    <dt className="text-ink-3">{t('settings.endpoint')}</dt>
                    <dd className="min-w-0 break-all text-ink-2">
                      {effective}
                      {typedDiffers && (
                        <span className="text-ink-3">
                          {' · '}
                          {t('settings.typedEndpoint', { url: connection.baseUrl })}
                        </span>
                      )}
                    </dd>
                  </>
                )}
              </dl>

              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line pt-2.5">
                <button type="button" className={LINK_CLASS} onClick={() => startEditing()}>
                  {t('connection.change')}
                </button>
                <button
                  ref={testButtonRef}
                  type="button"
                  className={LINK_CLASS}
                  disabled={verifying}
                  onClick={() => void testConnection()}
                >
                  {verifying
                    ? t('connection.testing')
                    : verified
                      ? t('connection.test')
                      : t('connection.retry')}
                </button>
                <button
                  type="button"
                  className={LINK_CLASS}
                  onClick={() => startEditing(null, true)}
                >
                  {t('connection.advanced')}
                </button>
                {advancedSet && (
                  <span className="rounded-full border border-line-strong px-1.5 py-px text-[10px] text-ink-3">
                    {t('connection.advancedSet')}
                  </span>
                )}
              </div>
            </div>

            {probeNote && (
              <p
                className={
                  probeNote.tone === 'error'
                    ? 'mt-1.5 text-[11px] leading-[1.65] text-feedback'
                    : 'mt-1.5 text-micro leading-[1.65] text-ink-3'
                }
                role={probeNote.tone === 'error' ? 'alert' : 'status'}
              >
                {probeNote.text}
              </p>
            )}
            {!verified && (
              <p className="mt-1.5 text-micro leading-[1.65] text-ink-3">
                {t('settings.unverifiedNote')}
              </p>
            )}
            <p className="mt-1.5 text-micro leading-[1.65] text-ink-3">
              {t('settings.saveEffect')}
            </p>
          </div>
        ) : (
          <div>
            <p className="text-label text-ink-3">{t('settings.noConnection')}</p>
            <Button className="mt-3" size="sm" onClick={() => startEditing()}>
              {t('settings.connect')}
            </Button>
          </div>
        )}
      </div>
    </section>
  )
}
