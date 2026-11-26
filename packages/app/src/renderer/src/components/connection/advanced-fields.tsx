import { forwardRef, useId, useImperativeHandle, useRef, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { Picker, type PickerOption } from '../ui/picker'
import {
  newHeaderRow,
  type AdvancedDraft,
  type AdvancedDraftError
} from '../../lib/connection-form'

export interface AdvancedFieldsHandle {
  focus(error: AdvancedDraftError): void
}

export interface AdvancedFieldsProps {
  draft: AdvancedDraft
  error: AdvancedDraftError | null
  onChange: (draft: AdvancedDraft) => void
  onClear: () => void
}

const LABEL_CLASS = 'mb-[5px] block text-[10.5px] tracking-[0.02em] text-ink-3'
const INPUT_CLASS =
  'w-full rounded-token border border-line-strong bg-card px-[9px] py-[7px] text-[13px] text-ink placeholder:text-ink-3/75 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'
const ERROR_CLASS = 'mt-1 text-[11px] leading-[1.6] text-feedback'
const HINT_CLASS = 'mt-1 text-[10.5px] leading-[1.65] text-ink-3'
const LINK_CLASS =
  'rounded px-1 py-0.5 text-[11px] text-accent underline underline-offset-2 hover:opacity-75 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'

function headerErrorText(t: TFunction, error: AdvancedDraftError): string {
  if (error.field !== 'headers') return ''
  switch (error.kind) {
    case 'name':
      return t('connection.errorHeaderName')
    case 'value':
      return t('connection.errorHeaderValue')
    case 'duplicate':
      return t('connection.errorHeaderDuplicate')
    case 'protected':
      return t('connection.errorHeaderProtected', { name: error.name })
  }
}

/**
 * The Settings-only 高级选项 disclosure contents. Rows and JSON text stay in
 * the draft; the parent parses them into typed record fields on save.
 */
export const AdvancedFields = forwardRef<AdvancedFieldsHandle, AdvancedFieldsProps>(
  function AdvancedFields({ draft, error, onChange, onClear }, ref): JSX.Element {
    const { t } = useTranslation()
    const containerRef = useRef<HTMLDivElement>(null)
    const requestBodyRef = useRef<HTMLTextAreaElement>(null)
    const providerOptionsRef = useRef<HTMLTextAreaElement>(null)
    const requestBodyErrorId = useId()
    const providerOptionsErrorId = useId()
    const headerErrorPrefix = useId()

    useImperativeHandle(ref, () => ({
      focus(next: AdvancedDraftError) {
        if (next.field === 'headers') {
          const target = containerRef.current?.querySelector<HTMLInputElement>(
            `[data-header-index="${next.index}"][data-header-${
              next.kind === 'value' ? 'value' : 'name'
            }]`
          )
          target?.focus()
          return
        }
        const target =
          next.field === 'requestBody' ? requestBodyRef.current : providerOptionsRef.current
        target?.focus()
      }
    }))

    function updateRow(id: string, patch: Partial<{ name: string; value: string }>): void {
      onChange({
        ...draft,
        headers: draft.headers.map((row) => (row.id === id ? { ...row, ...patch } : row))
      })
    }

    const quirkOptions: PickerOption[] = [
      { value: 'default', label: t('connection.quirkDefault') },
      { value: 'json-object', label: t('connection.quirkJsonObject') },
      { value: 'no-response-format', label: t('connection.quirkNoResponseFormat') }
    ]

    return (
      <div ref={containerRef} className="border-t border-line px-3.5 pb-3 pt-3">
        <div className="flex items-center justify-between gap-3">
          <p className={LABEL_CLASS}>{t('connection.headers')}</p>
          <button
            type="button"
            className={LINK_CLASS}
            onClick={() => onChange({ ...draft, headers: [...draft.headers, newHeaderRow()] })}
          >
            {t('connection.addHeader')}
          </button>
        </div>

        {draft.headers.length === 0 ? (
          <p className={HINT_CLASS}>{t('connection.headersEmpty')}</p>
        ) : (
          <ul className="space-y-2">
            {draft.headers.map((row, index) => {
              const rowError = error?.field === 'headers' && error.index === index ? error : null
              const rowErrorId = `${headerErrorPrefix}-${index}`
              return (
                <li key={row.id}>
                  <div className="flex items-start gap-2">
                    <input
                      data-header-index={index}
                      data-header-name
                      name={`connection-header-name-${index}`}
                      className={INPUT_CLASS}
                      value={row.name}
                      placeholder={t('connection.headerName')}
                      aria-label={t('connection.headerName')}
                      aria-invalid={rowError !== null}
                      aria-describedby={rowError ? rowErrorId : undefined}
                      spellCheck={false}
                      autoComplete="off"
                      onChange={(event) => updateRow(row.id, { name: event.target.value })}
                    />
                    <input
                      data-header-index={index}
                      data-header-value
                      name={`connection-header-value-${index}`}
                      className={INPUT_CLASS}
                      value={row.value}
                      placeholder={t('connection.headerValue')}
                      aria-label={t('connection.headerValue')}
                      aria-invalid={rowError !== null}
                      aria-describedby={rowError ? rowErrorId : undefined}
                      spellCheck={false}
                      autoComplete="off"
                      onChange={(event) => updateRow(row.id, { value: event.target.value })}
                    />
                    <button
                      type="button"
                      className="mt-1 shrink-0 rounded px-1 py-0.5 text-[11px] text-ink-3 underline decoration-line-strong underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                      aria-label={t('connection.removeHeader', { name: row.name || index + 1 })}
                      onClick={() =>
                        onChange({
                          ...draft,
                          headers: draft.headers.filter((entry) => entry.id !== row.id)
                        })
                      }
                    >
                      {t('connection.removeHeaderAction')}
                    </button>
                  </div>
                  {rowError && (
                    <p id={rowErrorId} role="alert" className={ERROR_CLASS}>
                      {headerErrorText(t, rowError)}
                    </p>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        <p className={HINT_CLASS}>{t('connection.headersHint')}</p>

        <div className="mt-3.5">
          <label className={LABEL_CLASS} htmlFor="connection-request-body">
            {t('connection.requestBody')}
          </label>
          <textarea
            id="connection-request-body"
            ref={requestBodyRef}
            name="connection-request-body"
            className={`${INPUT_CLASS} min-h-[64px] font-mono`}
            value={draft.requestBody}
            placeholder={t('connection.requestBodyPlaceholder')}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={error?.field === 'requestBody'}
            aria-describedby={error?.field === 'requestBody' ? requestBodyErrorId : undefined}
            onChange={(event) => onChange({ ...draft, requestBody: event.target.value })}
          />
          {error?.field === 'requestBody' && error.kind === 'json' && (
            <p id={requestBodyErrorId} role="alert" className={ERROR_CLASS}>
              {t('connection.errorJson')}
            </p>
          )}
          {error?.field === 'requestBody' && error.kind === 'reserved' && (
            <p id={requestBodyErrorId} role="alert" className={ERROR_CLASS}>
              {t('connection.errorReserved', { key: error.key })}
            </p>
          )}
          <p className={HINT_CLASS}>{t('connection.requestBodyHint')}</p>
        </div>

        <div className="mt-3.5">
          <label className={LABEL_CLASS} htmlFor="connection-provider-options">
            {t('connection.providerOptions')}
          </label>
          <textarea
            id="connection-provider-options"
            ref={providerOptionsRef}
            name="connection-provider-options"
            className={`${INPUT_CLASS} min-h-[64px] font-mono`}
            value={draft.providerOptions}
            placeholder={t('connection.providerOptionsPlaceholder')}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={error?.field === 'providerOptions'}
            aria-describedby={
              error?.field === 'providerOptions' ? providerOptionsErrorId : undefined
            }
            onChange={(event) => onChange({ ...draft, providerOptions: event.target.value })}
          />
          {error?.field === 'providerOptions' && (
            <p id={providerOptionsErrorId} role="alert" className={ERROR_CLASS}>
              {t('connection.errorJson')}
            </p>
          )}
          <p className={HINT_CLASS}>{t('connection.providerOptionsHint')}</p>
        </div>

        <div className="mt-3.5">
          <Picker
            label={t('connection.compatibility')}
            value={draft.quirks}
            options={quirkOptions}
            onChange={(value) =>
              onChange({
                ...draft,
                quirks: value as AdvancedDraft['quirks']
              })
            }
          />
        </div>

        <div className="mt-3.5 flex justify-end">
          <button type="button" className={LINK_CLASS} onClick={onClear}>
            {t('connection.clearAdvanced')}
          </button>
        </div>
      </div>
    )
  }
)
