import { useEffect, useId, useRef, useState, type FormEvent, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import {
  PROVIDER_PRESETS,
  connectionKeyState,
  findPresetByBaseUrl,
  isLocalOrigin,
  normalizeBaseUrl,
  originOf,
  presetById,
  type ConnectionDraft,
  type ConnectionView,
  type ProbeResult
} from '@sema/shared'
import { Button } from '../ui/button'
import { Picker, type PickerOption } from '../ui/picker'

export interface ProviderFormProps {
  /** The saved connection when editing; null on first run. */
  connection: ConnectionView | null
  /** Settings passes true; onboarding keeps the escape hatches hidden. */
  advanced?: boolean
  onSaved: (connection: ConnectionView) => void
  onCancel?: () => void
}

type ProbeStatus = 'idle' | 'probing' | 'ok' | 'empty' | 'error'
type UrlError = 'scheme' | 'path' | null

const DEFAULT_PRESET = presetById('deepseek') ?? PROVIDER_PRESETS[0]!

function hasAdvancedData(connection: ConnectionView): boolean {
  return Boolean(
    connection.headers || connection.requestBody || connection.providerOptions || connection.quirks
  )
}

function fieldClasses(hasError: boolean): string {
  return [
    'w-full rounded-token border bg-card px-[11px] py-[9px] text-[14px] text-ink placeholder:text-ink-3/75 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent',
    hasError ? 'border-feedback-line bg-feedback-soft' : 'border-line-strong'
  ].join(' ')
}

/**
 * The provider form designed on onboarding and reused by Settings. The
 * `advanced` prop keeps the escape hatches out of this screen; #30 supplies the
 * controls. Advanced data already on the record is preserved on save.
 */
export function ProviderForm({
  connection,
  advanced = false,
  onSaved,
  onCancel
}: ProviderFormProps): JSX.Element {
  const { t } = useTranslation()
  const initialPreset =
    findPresetByBaseUrl(connection?.baseUrl ?? '') ?? (connection ? null : DEFAULT_PRESET)
  const [presetId, setPresetId] = useState(initialPreset?.id ?? 'custom')
  const [name, setName] = useState(connection?.name ?? initialPreset?.name ?? '')
  const [baseUrl, setBaseUrl] = useState(connection?.baseUrl ?? initialPreset?.baseUrl ?? '')
  const [apiKey, setApiKey] = useState('')
  const [modelId, setModelId] = useState(connection?.modelId ?? '')
  const [manualModel, setManualModel] = useState(connection !== null)
  const [models, setModels] = useState<string[]>([])
  const [probe, setProbe] = useState<ProbeResult | null>(null)
  const [status, setStatus] = useState<ProbeStatus>('idle')
  const [resolvedBaseUrl, setResolvedBaseUrl] = useState<string | null>(null)
  const [urlError, setUrlError] = useState<UrlError>(null)
  const [nameError, setNameError] = useState(false)
  const [keyError, setKeyError] = useState(false)
  const [modelError, setModelError] = useState(false)
  const [keyUnavailable, setKeyUnavailable] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const [saving, setSaving] = useState(false)
  const modelInputRef = useRef<HTMLInputElement>(null)
  const focusManualRef = useRef(false)
  const typedKeyOriginRef = useRef<string | null>(null)
  const nameId = useId()
  const baseUrlId = useId()
  const keyId = useId()
  const modelIdField = useId()

  const local = isLocalOrigin(baseUrl)
  const originKeyState = connectionKeyState(baseUrl, connection)
  const savedKeyAvailable = originKeyState === 'saved' && connection?.hasKey === true
  const originChanged = originKeyState === 'changed'
  const busy = saving || status === 'probing'

  useEffect(() => {
    if (focusManualRef.current && manualModel) {
      focusManualRef.current = false
      modelInputRef.current?.focus()
    }
  }, [manualModel, status])

  function resetProbe(): void {
    setProbe(null)
    setModels([])
    setStatus('idle')
    setResolvedBaseUrl(null)
    setUrlError(null)
    setKeyError(false)
    setModelError(false)
    setKeyUnavailable(false)
    setSaveError(false)
  }

  function updateBaseUrl(next: string): void {
    const nextOrigin = originOf(next) ?? 'invalid'
    setBaseUrl(next)
    resetProbe()
    if (apiKey && typedKeyOriginRef.current !== null && typedKeyOriginRef.current !== nextOrigin) {
      setApiKey('')
      typedKeyOriginRef.current = null
    }
  }

  function choosePreset(id: string): void {
    setPresetId(id)
    const preset = presetById(id)
    if (!preset) return
    setSaveError(false)
    if (id === 'custom') {
      setName('')
      setModelId('')
      updateBaseUrl('')
      return
    }
    setName(preset.name)
    setModelId('')
    setManualModel(false)
    updateBaseUrl(preset.baseUrl)
  }

  function requestManualFocus(): void {
    setManualModel(true)
    focusManualRef.current = true
  }

  async function runProbe(): Promise<ProbeResult | null> {
    const normalized = normalizeBaseUrl(baseUrl)
    if (!normalized.ok) {
      setUrlError(normalized.kind)
      return null
    }
    if (!local && !apiKey.trim() && !savedKeyAvailable) {
      setKeyError(true)
      return null
    }

    setUrlError(null)
    setKeyError(false)
    setKeyUnavailable(false)
    setModelError(false)
    setSaveError(false)
    setStatus('probing')
    setProbe(null)

    try {
      const result = await window.sema.connection.probe({
        baseUrl: normalized.baseUrl,
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        ...(!apiKey.trim() && savedKeyAvailable ? { useStoredKey: true } : {}),
        ...(connection?.headers ? { headers: connection.headers } : {})
      })
      setProbe(result)

      switch (result.kind) {
        case 'ok':
          setModels(result.models)
          setResolvedBaseUrl(result.resolvedBaseUrl)
          setStatus('ok')
          setManualModel(false)
          setModelId((current) => current || result.models[0] || '')
          break
        case 'empty':
          setModels([])
          setResolvedBaseUrl(result.resolvedBaseUrl)
          setStatus('empty')
          requestManualFocus()
          break
        case 'invalid-url':
          setStatus('idle')
          setUrlError(result.reason)
          break
        case 'missing-key':
          setStatus('idle')
          setKeyError(true)
          break
        default:
          setModels([])
          setStatus('error')
          requestManualFocus()
          break
      }
      return result
    } catch {
      setStatus('error')
      setProbe({ kind: 'unreachable' })
      requestManualFocus()
      return null
    }
  }

  async function handleSave(event: FormEvent): Promise<void> {
    event.preventDefault()
    const normalized = normalizeBaseUrl(baseUrl)
    const trimmedName = name.trim()
    const invalidName = trimmedName.length === 0 || trimmedName.length > 24
    const invalidUrl = !normalized.ok
    const invalidKey = !local && !apiKey.trim() && !savedKeyAvailable

    setNameError(invalidName)
    if (!normalized.ok) setUrlError(normalized.kind)
    else setUrlError(null)
    setKeyError(invalidKey)
    setSaveError(false)
    setKeyUnavailable(false)
    if (invalidName || invalidUrl || invalidKey) return

    let modelToSave = modelId.trim()
    if (!modelToSave) {
      // A default provider should need only a key and one click: save probes
      // itself and fills the first model in the same click.
      const result = await runProbe()
      if (!result || result.kind !== 'ok' || !result.models[0]) {
        setModelError(true)
        requestManualFocus()
        return
      }
      modelToSave = result.models[0]
      setModelId(modelToSave)
      setModelError(false)
    }

    const draft: ConnectionDraft = {
      name: trimmedName,
      baseUrl: normalized.ok ? normalized.baseUrl : baseUrl,
      modelId: modelToSave,
      ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      ...(connection?.headers !== undefined ? { headers: connection.headers } : {}),
      ...(connection?.requestBody !== undefined ? { requestBody: connection.requestBody } : {}),
      ...(connection?.providerOptions !== undefined
        ? { providerOptions: connection.providerOptions }
        : {}),
      ...(connection?.quirks !== undefined ? { quirks: connection.quirks } : {})
    }

    setSaving(true)
    try {
      const saved = await window.sema.connection.save(draft)
      setApiKey('')
      typedKeyOriginRef.current = null
      onSaved(saved)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (message.includes('missing-key')) setKeyError(true)
      else if (message.includes('key-unavailable')) setKeyUnavailable(true)
      else if (message.includes('invalid-url')) setUrlError('scheme')
      else if (message.includes('name')) setNameError(true)
      else if (message.includes('model')) setModelError(true)
      else setSaveError(true)
    } finally {
      setSaving(false)
    }
  }

  const presetOptions: PickerOption[] = PROVIDER_PRESETS.map((preset) => ({
    value: preset.id,
    label: preset.id === 'custom' ? t('connection.presetCustom') : preset.name
  }))

  const pickerModels = modelId && !models.includes(modelId) ? [modelId, ...models] : models
  const modelOptions: PickerOption[] = pickerModels.map((model) => ({
    value: model,
    label: model
  }))

  const showModelPicker = status === 'ok' && modelOptions.length > 0 && !manualModel
  const showManualModel = manualModel || status === 'empty' || status === 'error' || modelError

  function probeFailureText(): string | null {
    if (!probe) return null
    switch (probe.kind) {
      case 'auth':
        return t('connection.errorAuth', { status: probe.status })
      case 'unreachable':
        return t('connection.errorUnreachable')
      case 'timeout':
        return t('connection.errorTimeout')
      case 'not-found':
        return t('connection.errorNotFound')
      case 'http':
        return t('connection.errorHttp', { status: probe.status })
      case 'empty':
        return t('connection.errorEmpty')
      case 'invalid-url':
      case 'missing-key':
        // These render inline under their own field; no duplicate line.
        return null
      default:
        return null
    }
  }

  const failureText = probeFailureText()

  return (
    <form
      className="mt-3 rounded-[5px] border border-line bg-panel px-3.5 pb-2 pt-3.5"
      onSubmit={(event) => void handleSave(event)}
      noValidate
    >
      <div className="grid grid-cols-2 gap-3 max-[640px]:grid-cols-1">
        <Picker
          label={t('connection.preset')}
          value={presetId}
          options={presetOptions}
          onChange={choosePreset}
        />
        <div>
          <label
            htmlFor={nameId}
            className="mb-[5px] block text-[10.5px] tracking-[0.02em] text-ink-3"
          >
            {t('connection.name')}
          </label>
          <input
            id={nameId}
            className={fieldClasses(nameError)}
            value={name}
            placeholder={t('connection.namePlaceholder')}
            maxLength={24}
            autoComplete="off"
            aria-invalid={nameError}
            onChange={(event) => {
              setName(event.target.value)
              setNameError(false)
            }}
          />
          {nameError && (
            <p className="mt-1 text-[11px] text-feedback">{t('connection.errorName')}</p>
          )}
        </div>
      </div>

      <div className="mt-[13px]">
        <label
          htmlFor={baseUrlId}
          className="mb-[5px] block text-[10.5px] tracking-[0.02em] text-ink-3"
        >
          {t('connection.baseUrl')}
        </label>
        <input
          id={baseUrlId}
          className={fieldClasses(Boolean(urlError))}
          value={baseUrl}
          placeholder="https://…"
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          aria-invalid={Boolean(urlError)}
          onChange={(event) => updateBaseUrl(event.target.value)}
        />
        {urlError && (
          <p className="mt-1 text-[11px] text-feedback">
            {urlError === 'path' ? t('connection.errorUrlPath') : t('connection.errorUrlScheme')}
          </p>
        )}
      </div>

      <div className="mt-[13px]">
        <label
          htmlFor={keyId}
          className="mb-[5px] block text-[10.5px] tracking-[0.02em] text-ink-3"
        >
          {t('connection.apiKey')}
        </label>
        <input
          id={keyId}
          className={fieldClasses(keyError || keyUnavailable)}
          value={apiKey}
          type="password"
          placeholder={
            originChanged
              ? t('connection.apiKeyChangedPlaceholder')
              : savedKeyAvailable
                ? t('connection.apiKeySavedPlaceholder')
                : t('connection.apiKeyPlaceholder')
          }
          autoComplete="new-password"
          spellCheck={false}
          aria-invalid={keyError || keyUnavailable}
          onChange={(event) => {
            const nextKey = event.target.value
            setApiKey(nextKey)
            typedKeyOriginRef.current = nextKey ? (originOf(baseUrl) ?? 'invalid') : null
            setKeyError(false)
            setKeyUnavailable(false)
          }}
        />
        <p className="mt-1.5 text-[10.5px] leading-[1.65] text-ink-3">
          {originChanged
            ? t('connection.keyOriginHint')
            : local
              ? t('connection.keyLocalHint')
              : t('connection.apiKeyHint')}
        </p>
        {keyError && <p className="mt-1 text-[11px] text-feedback">{t('connection.errorKey')}</p>}
        {keyUnavailable && (
          <p className="mt-1 text-[11px] text-feedback">{t('connection.errorKeyUnavailable')}</p>
        )}
      </div>

      <div className="mt-1 flex flex-wrap items-center gap-2.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void runProbe()}
        >
          {status === 'probing' ? (
            <>
              <span
                className="inline-block h-[11px] w-[11px] animate-spin rounded-full border-[1.5px] border-line-strong border-t-ink-2 motion-reduce:animate-none"
                aria-hidden="true"
              />
              {t('connection.fetching')}
            </>
          ) : status === 'error' || status === 'empty' ? (
            t('connection.retry')
          ) : (
            t('connection.fetchModels')
          )}
        </Button>
        {status === 'ok' && models.length > 0 && (
          <span className="text-[11px] text-ink-3">
            {t('connection.modelsVerified', { count: models.length })}
          </span>
        )}
      </div>

      {resolvedBaseUrl && (
        <p className="mt-1.5 text-[10.5px] leading-[1.65] text-ink-3">
          {t('connection.resolvedEndpoint', { url: resolvedBaseUrl })}
        </p>
      )}

      {failureText && (
        <p
          className={
            probe?.kind === 'empty'
              ? 'mt-1.5 text-[10.5px] leading-[1.65] text-ink-3'
              : 'mt-1.5 text-[11px] leading-[1.6] text-feedback'
          }
        >
          {failureText}
        </p>
      )}

      {showModelPicker && (
        <div className="mt-3">
          <Picker
            label={t('connection.model')}
            value={modelId}
            options={modelOptions}
            placeholder={t('connection.modelPlaceholder')}
            onChange={(value) => {
              setModelId(value)
              setModelError(false)
            }}
          />
        </div>
      )}

      {showManualModel && (
        <div className="mt-[13px]">
          <label
            htmlFor={modelIdField}
            className="mb-[5px] block text-[10.5px] tracking-[0.02em] text-ink-3"
          >
            {t('connection.manualModel')}
          </label>
          <input
            id={modelIdField}
            ref={modelInputRef}
            className={fieldClasses(modelError)}
            value={modelId}
            placeholder={t('connection.manualModelPlaceholder')}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={modelError}
            onChange={(event) => {
              setModelId(event.target.value)
              setModelError(false)
            }}
          />
          {modelError && (
            <p className="mt-1 text-[11px] text-feedback">{t('connection.errorModel')}</p>
          )}
        </div>
      )}

      {models.length > 0 ? (
        <button
          type="button"
          className="mt-2 text-[11.5px] text-accent underline underline-offset-2 hover:opacity-75"
          onClick={() => {
            setManualModel((current) => !current)
            setModelError(false)
          }}
        >
          {manualModel ? t('connection.pickFromList') : t('connection.manualModel')}
        </button>
      ) : (
        !manualModel && (
          <button
            type="button"
            className="mt-2 text-[11.5px] text-accent underline underline-offset-2 hover:opacity-75"
            onClick={() => setManualModel(true)}
          >
            {t('connection.manualModel')}
          </button>
        )
      )}

      {advanced && connection && hasAdvancedData(connection) && (
        <p className="mt-2 text-[10.5px] text-ink-3">
          {t('connection.advanced')} · {t('connection.advancedSet')}
        </p>
      )}

      {saveError && <p className="mt-2 text-[11px] text-feedback">{t('connection.errorSave')}</p>}

      <div className="mt-3.5 flex flex-wrap items-center gap-3 pb-1">
        <Button type="submit" disabled={busy}>
          {saving ? t('connection.saving') : t('connection.save')}
        </Button>
        {onCancel && (
          <button
            type="button"
            className="ml-auto text-[11.5px] text-accent underline underline-offset-2 hover:opacity-75"
            onClick={onCancel}
          >
            {t('connection.cancel')}
          </button>
        )}
      </div>
    </form>
  )
}
