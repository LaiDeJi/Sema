import { useEffect, useId, useRef, useState, type FormEvent, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import {
  PROVIDER_PRESETS,
  connectionKeyState,
  connectionEndpointFields,
  effortIdsForModel,
  findPresetForConnection,
  isLocalOrigin,
  normalizeBaseUrl,
  originOf,
  parseConnectionJsonObject,
  presetById,
  presetExposesBaseUrl,
  stableJson,
  type ConnectionDraft,
  type ConnectionView,
  type ProbeResult
} from '@sema/shared'
import {
  advancedDraftFromConnection,
  advancedDraftHasData,
  advancedDraftMatchesConnection,
  advancedDraftMatchesConnectionExceptEffort,
  draftReasoningEffort,
  emptyAdvancedDraft,
  normalizeDraftEffortForModel,
  parseAdvancedDraft,
  probeCopy,
  withReasoningEffort,
  type AdvancedDraft,
  type AdvancedDraftError,
  type AdvancedPayload
} from '../../lib/connection-form'
import { requestConnectionCatalog } from '../../lib/connection-catalog'
import {
  canAutoFetchModelCatalog,
  chooseDefaultModel,
  effortLabel,
  savedModelCatalog,
  savedModelEfforts
} from '../../lib/model-choice'
import { cn } from '../../lib/utils'
import { Button } from '../ui/button'
import { Picker, type PickerOption } from '../ui/picker'
import { AdvancedFields, type AdvancedFieldsHandle } from './advanced-fields'

export type ProviderFormFocus = 'key' | 'model' | null

export interface ProviderFormProps {
  /** The saved connection when editing; null on first run. */
  connection: ConnectionView | null
  /** Settings passes true; onboarding keeps the escape hatches hidden. */
  advanced?: boolean
  /** Settings' 高级选项 action opens the disclosure immediately. */
  advancedDefaultOpen?: boolean
  /** A `检查连接` deep link: focus the key or model field once. */
  focusField?: ProviderFormFocus
  /** Settings shows the save-effect note and the short unverified note. */
  mode?: 'onboarding' | 'settings'
  onSaved: (connection: ConnectionView) => void
  onCancel?: () => void
  /** Settings' unsaved-edit guard; onboarding does not use it. */
  onDirtyChange?: (dirty: boolean) => void
  /** The one-shot focus was applied, so a later reopen does not repeat it. */
  onFocusHandled?: () => void
}

type ProbeStatus = 'idle' | 'probing' | 'ok' | 'cached' | 'empty' | 'error'
type UrlError = 'scheme' | 'path' | null

const DEFAULT_PRESET = presetById('deepseek') ?? PROVIDER_PRESETS[0]!

const LINK_CLASS =
  'rounded px-0.5 py-0.5 text-label text-accent underline underline-offset-2 transition-colors hover:opacity-75 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'

function fieldClasses(hasError: boolean): string {
  return [
    'w-full rounded-token border bg-card px-[11px] py-[9px] text-body text-ink placeholder:text-ink-3/75 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent',
    hasError ? 'border-feedback-line bg-feedback-soft' : 'border-line-strong'
  ].join(' ')
}

/** A catalog-only broadcast is not a record edit the open draft must notice. */
function connectionRecordKey(connection: ConnectionView | null): string {
  if (!connection) return ''
  return stableJson({
    ...connectionEndpointFields(connection),
    name: connection.name,
    modelId: connection.modelId,
    credentialVersion: connection.credentialVersion ?? null,
    verifiedAt: connection.verifiedAt,
    verified: connection.verified,
    requiresKey: connection.requiresKey,
    hasKey: connection.hasKey
  })
}

/**
 * The onboarding provider form, reused inline by Settings. The `advanced`
 * prop adds the escape hatches only on Settings; onboarding never shows them.
 * The form owns its draft so a run-driven `connection:changed` can never
 * clobber what the user is typing.
 */
export function ProviderForm({
  connection,
  advanced = false,
  advancedDefaultOpen = false,
  focusField = null,
  mode = 'onboarding',
  onSaved,
  onCancel,
  onDirtyChange,
  onFocusHandled
}: ProviderFormProps): JSX.Element {
  const { t } = useTranslation()
  const initialPreset = findPresetForConnection(connection) ?? (connection ? null : DEFAULT_PRESET)
  const [presetId, setPresetId] = useState(initialPreset?.id ?? 'custom')
  const [name, setName] = useState(connection?.name ?? initialPreset?.name ?? '')
  const [baseUrl, setBaseUrl] = useState(connection?.baseUrl ?? initialPreset?.baseUrl ?? '')
  const [apiKey, setApiKey] = useState('')
  const [modelId, setModelId] = useState(connection?.modelId ?? '')
  const [manualModel, setManualModel] = useState(
    focusField === 'model' || (connection !== null && savedModelCatalog(connection) === null)
  )
  const [manualTouched, setManualTouched] = useState(focusField === 'model')
  const [models, setModels] = useState<string[]>(() => savedModelCatalog(connection) ?? [])
  /**
   * Efforts the latest probe for this draft explicitly reported. Null means
   * no probe has run for this draft, so a still-current saved catalog's
   * efforts apply instead; a probe that reported none lands as `{}` and
   * replaces them.
   */
  const [probeEfforts, setProbeEffortsState] = useState<Record<string, string[]> | null>(null)
  const probeEffortsRef = useRef<Record<string, string[]> | null>(null)
  function setProbeEfforts(next: Record<string, string[]> | null): void {
    probeEffortsRef.current = next
    setProbeEffortsState(next)
  }
  const [probe, setProbe] = useState<ProbeResult | null>(null)
  const [status, setStatus] = useState<ProbeStatus>(() =>
    savedModelCatalog(connection) !== null ? 'cached' : 'idle'
  )
  const [resolvedBaseUrl, setResolvedBaseUrl] = useState<string | null>(
    connection?.resolvedBaseUrl ?? null
  )
  const [urlError, setUrlError] = useState<UrlError>(null)
  const [nameError, setNameError] = useState(false)
  const [keyError, setKeyError] = useState(false)
  const [modelError, setModelError] = useState(false)
  const [keyUnavailable, setKeyUnavailable] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(advancedDefaultOpen)
  const [advancedDraft, setAdvancedDraft] = useState<AdvancedDraft>(() =>
    advancedDraftFromConnection(connection)
  )
  const [advancedError, setAdvancedError] = useState<AdvancedDraftError | null>(null)
  /** The newest advanced draft, even across an awaited probe or save. */
  const advancedDraftRef = useRef(advancedDraft)
  const modelInputRef = useRef<HTMLInputElement>(null)
  const keyInputRef = useRef<HTMLInputElement>(null)
  const nameInputRef = useRef<HTMLInputElement>(null)
  const baseUrlInputRef = useRef<HTMLInputElement>(null)
  const advancedRef = useRef<AdvancedFieldsHandle>(null)
  const focusManualRef = useRef(false)
  const typedKeyOriginRef = useRef<string | null>(null)
  /** A user gesture wins over the silent legacy-catalog probe. */
  const manualTouchedRef = useRef(focusField === 'model')
  const autoCatalogRef = useRef(false)
  /** Monotonic probe generation; a stale endpoint result can never land. */
  const probeTokenRef = useRef(0)
  /** The connection at mount; a later `connection:changed` is render-visible. */
  const [initialConnection] = useState(connection)
  const nameId = useId()
  const baseUrlId = useId()
  const keyId = useId()
  const modelIdField = useId()
  const nameErrorId = useId()
  const urlErrorId = useId()
  const keyHintId = useId()
  const keyErrorId = useId()
  const keyUnavailableId = useId()
  const modelErrorId = useId()
  const saveErrorId = useId()

  const local = isLocalOrigin(baseUrl)
  const selectedPreset = presetById(presetId)
  // Cloud presets own their base URL; only Custom and local servers expose it.
  const exposeBaseUrl = presetExposesBaseUrl(selectedPreset)
  const originKeyState = connectionKeyState(baseUrl, connection)
  const savedKeyAvailable = originKeyState === 'saved' && connection?.hasKey === true
  const originChanged = originKeyState === 'changed'
  const remoteUpdated =
    connection !== initialConnection &&
    connectionRecordKey(connection) !== connectionRecordKey(initialConnection)

  // A lazy catalog may arrive through `connection:changed` before the probe's
  // own promise resolves. Derive it for this still-unedited draft rather than
  // copying it into state from an effect; an edited endpoint, key, or advanced
  // draft never adopts it.
  const savedCatalog = savedModelCatalog(connection)
  const catalogMatchesDraft =
    connection !== null &&
    baseUrl.trim() === connection.baseUrl &&
    apiKey.trim() === '' &&
    (!advanced || advancedDraftMatchesConnection(advancedDraft, connection))
  const hydratedCatalog =
    catalogMatchesDraft &&
    savedCatalog !== null &&
    (status === 'idle' || status === 'probing' || status === 'cached')
      ? savedCatalog
      : null
  // Endpoint-reported efforts for the resolver: a fresh probe for this draft
  // wins outright; otherwise the saved catalog's map applies while the draft
  // still describes that catalog. An effort-only divergence (picking or
  // clearing an effort, including the switch normalization) does not
  // invalidate it — the map is keyed by model for this same endpoint.
  const catalogMatchesDraftExceptEffort =
    connection !== null &&
    baseUrl.trim() === connection.baseUrl &&
    apiKey.trim() === '' &&
    (!advanced || advancedDraftMatchesConnectionExceptEffort(advancedDraft, connection))
  const savedEfforts = catalogMatchesDraftExceptEffort ? savedModelEfforts(connection) : {}
  const endpointEfforts = probeEfforts ?? savedEfforts
  const effortContext = { baseUrl, endpointEfforts }

  const effectiveModels = models.length > 0 ? models : (hydratedCatalog ?? models)
  const effectiveStatus =
    hydratedCatalog !== null && (status === 'idle' || status === 'probing') ? 'cached' : status
  const effectiveManualModel = manualModel && !(hydratedCatalog !== null && !manualTouched)
  const busy = saving || effectiveStatus === 'probing'

  useEffect(() => {
    if (focusManualRef.current && manualModel) {
      focusManualRef.current = false
      modelInputRef.current?.focus()
      onFocusHandled?.()
    }
  }, [manualModel, status, onFocusHandled])

  useEffect(() => {
    if (advancedError) {
      advancedRef.current?.focus(advancedError)
    }
  }, [advancedError, advancedOpen])

  useEffect(() => {
    if (focusField === 'key') {
      keyInputRef.current?.focus()
      onFocusHandled?.()
      return
    }
    if (focusField === 'model') {
      modelInputRef.current?.focus()
      onFocusHandled?.()
    }
  }, [focusField, onFocusHandled])

  // A record saved before the non-secret catalog existed still has its key.
  // Opening Settings is enough to backfill the picker; `获取模型列表` remains
  // the manual refresh, and a failure changes nothing so reopening retries.
  // The probe itself is shared with the section's forced open-fetch through
  // requestConnectionCatalog, so mounting both in one commit probes once.
  useEffect(() => {
    if (mode !== 'settings') return
    if (!connection || savedModelCatalog(connection) !== null) return
    if (!canAutoFetchModelCatalog(connection)) return
    if (autoCatalogRef.current) return
    autoCatalogRef.current = true

    let cancelled = false
    const token = ++probeTokenRef.current
    void (async () => {
      try {
        const result = await requestConnectionCatalog()
        if (cancelled || token !== probeTokenRef.current) return
        const models = result ? (savedModelCatalog(result.connection) ?? []) : []
        if (result !== null && models.length > 0) {
          setModels(models)
          setProbeEfforts(savedModelEfforts(result.connection))
          setResolvedBaseUrl(result.connection.resolvedBaseUrl)
          setProbe(null)
          setStatus('cached')
          if (!manualTouchedRef.current) setManualModel(false)
        } else {
          setStatus('idle')
        }
      } catch {
        if (!cancelled && token === probeTokenRef.current) setStatus('idle')
      }
    })()

    return () => {
      cancelled = true
    }
  }, [connection, focusField, mode])

  const advancedDirty = advanced && !advancedDraftMatchesConnection(advancedDraft, connection)
  const dirty = connection
    ? name.trim() !== connection.name ||
      baseUrl.trim() !== connection.baseUrl ||
      modelId.trim() !== connection.modelId ||
      apiKey.trim() !== '' ||
      advancedDirty
    : name.trim() !== '' ||
      baseUrl.trim() !== '' ||
      modelId.trim() !== '' ||
      apiKey.trim() !== '' ||
      (advanced && advancedDraftHasData(advancedDraft))

  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])

  function resetProbe(): void {
    probeTokenRef.current += 1
    setProbe(null)
    setProbeEfforts(null)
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
      // Custom is the escape hatch for a proxy or a tweaked preset. Keep the
      // current draft so switching rows never asks for an endpoint from memory.
      if (!name.trim() && selectedPreset) setName(selectedPreset.name)
      if (!baseUrl.trim() && selectedPreset) updateBaseUrl(selectedPreset.baseUrl)
      else resetProbe()
      return
    }
    setName(preset.name)
    applyModel('')
    setManualModel(false)
    updateBaseUrl(preset.baseUrl)
  }

  function requestManualFocus(): void {
    manualTouchedRef.current = true
    setManualTouched(true)
    setManualModel(true)
    focusManualRef.current = true
  }

  /** The single write path for the advanced draft, so save sees the same bytes. */
  function commitAdvanced(next: AdvancedDraft): void {
    advancedDraftRef.current = next
    setAdvancedDraft(next)
  }

  /**
   * Every model change goes through here: the effort ids come from the
   * resolver (endpoint-reported, then the bundled snapshot by provider,
   * canonical, and bare id, then the generic fallback), and an effort the
   * new model does not declare falls back to the provider default. The
   * normalized draft is returned so a save whose probe auto-selected a model
   * validates and persists exactly that draft. `endpointOverride` carries a
   * just-landed probe's efforts, whose state update has not rendered yet.
   */
  function applyModel(
    next: string,
    endpointOverride?: Readonly<Record<string, readonly string[]>>
  ): AdvancedDraft {
    setModelId(next)
    setModelError(false)
    const current = advancedDraftRef.current
    const context =
      endpointOverride !== undefined
        ? { baseUrl, endpointEfforts: endpointOverride }
        : effortContext
    const normalized = normalizeDraftEffortForModel(current, next, context)
    if (normalized !== current) {
      commitAdvanced(normalized)
      setAdvancedError(null)
    }
    return normalized
  }

  function chooseEffort(next: string): void {
    // Unlike a URL/header edit, an effort change does not invalidate the model
    // list: keep the picker hydrated while writing the persisted option.
    commitAdvanced(withReasoningEffort(advancedDraftRef.current, next === '' ? undefined : next))
    setAdvancedError(null)
  }

  function updateAdvanced(next: AdvancedDraft): void {
    commitAdvanced(next)
    setAdvancedError(null)
    resetProbe()
  }

  function showAdvancedError(error: AdvancedDraftError): void {
    setAdvancedOpen(true)
    setAdvancedError(error)
  }

  function validateAdvanced(draft: AdvancedDraft): AdvancedPayload | null {
    if (!advanced) {
      // Onboarding never edits the fields, but it preserves a saved record's
      // advanced data on a 更换 round-trip.
      const parsed = parseAdvancedDraft(draft)
      return parsed.ok ? parsed.value : null
    }
    const parsed = parseAdvancedDraft(draft)
    if (!parsed.ok) {
      showAdvancedError(parsed.error)
      return null
    }
    return parsed.value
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
    const advancedPayload = validateAdvanced(advancedDraftRef.current)
    if (!advancedPayload) return null

    setUrlError(null)
    setKeyError(false)
    setKeyUnavailable(false)
    setModelError(false)
    setSaveError(false)
    setStatus('probing')
    setProbe(null)
    // No fresh result yet: fall back to the saved catalog's efforts. Only an
    // `ok` result overwrites this (its silence replaces the saved map); a
    // failed or empty probe writes nothing in main, so it must not discard
    // the saved efforts in the form either.
    setProbeEfforts(null)
    const token = ++probeTokenRef.current

    try {
      const result = await window.sema.connection.probe({
        baseUrl: normalized.baseUrl,
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        ...(!apiKey.trim() && savedKeyAvailable ? { useStoredKey: true } : {}),
        ...(advancedPayload.headers !== undefined ? { headers: advancedPayload.headers } : {})
      })
      // An edit or a newer probe happened while this request was in flight.
      if (token !== probeTokenRef.current) return null
      setProbe(result)

      switch (result.kind) {
        case 'ok':
          setModels(result.models)
          setProbeEfforts(result.efforts ?? {})
          setResolvedBaseUrl(result.resolvedBaseUrl)
          setStatus('ok')
          setManualModel(false)
          if (!modelId) applyModel(chooseDefaultModel(result.models) ?? '', result.efforts ?? {})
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
      if (token !== probeTokenRef.current) return null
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
    if (invalidName) {
      nameInputRef.current?.focus()
      return
    }
    if (invalidUrl) {
      baseUrlInputRef.current?.focus()
      return
    }
    if (invalidKey) {
      keyInputRef.current?.focus()
      return
    }

    // Keep the exact draft that is validated and saved in one local variable:
    // an awaited probe can auto-select a model and normalize its effort.
    let payloadDraft = advancedDraftRef.current
    const advancedPayload = validateAdvanced(payloadDraft)
    if (!advancedPayload) return

    let modelToSave = modelId.trim()
    // Efforts a probe during this save reports ride along with its models;
    // state alone would still be the pre-probe render's closure.
    let probedEfforts: Record<string, string[]> | undefined
    let probedModels: string[] | undefined
    const reProbe = remoteUpdated
    if (!modelToSave || reProbe) {
      // A default provider needs only a key and one click: save probes itself
      // and fills the first model in the same click. After a mid-edit
      // connection:changed, save always re-probes even with a chosen model.
      const probeResult = await runProbe()
      // The probe itself may auto-select a model, normalizing and committing a
      // new draft while this save was awaiting it.
      payloadDraft = advancedDraftRef.current
      if (!probeResult) {
        if (!modelToSave) {
          setModelError(true)
          requestManualFocus()
          return
        }
      } else if (probeResult.kind === 'ok') {
        probedModels = probeResult.models
        probedEfforts = probeResult.efforts ?? {}
        if (!modelToSave) {
          const preferred = chooseDefaultModel(probeResult.models)
          if (preferred) {
            modelToSave = preferred
            payloadDraft = applyModel(modelToSave, probedEfforts)
          }
        }
      }
      if (!modelToSave) {
        setModelError(true)
        requestManualFocus()
        return
      }
    }

    // Validate the post-probe draft, including any effort reset by auto-select.
    const finalPayload = validateAdvanced(payloadDraft)
    if (!finalPayload) return

    // Endpoint-reported efforts from this save's probe, or the latest probe
    // for this draft; main stores them only beside those fresh models. The
    // models ride along from the same probe: the render closure's
    // `status`/`models` still describe the pre-probe render when this save
    // probed for itself, so efforts must never be sent without them.
    const effortsToSave = probedEfforts ?? probeEffortsRef.current
    const modelsToSave =
      probedModels && probedModels.length > 0
        ? probedModels
        : status === 'ok' && models.length > 0
          ? models
          : undefined
    const draft: ConnectionDraft = {
      name: trimmedName,
      baseUrl: normalized.ok ? normalized.baseUrl : baseUrl,
      modelId: modelToSave,
      ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      // Only a fresh probe for this exact draft may replace the saved catalog.
      ...(modelsToSave ? { models: modelsToSave } : {}),
      ...(modelsToSave && effortsToSave && Object.keys(effortsToSave).length > 0
        ? { modelEfforts: effortsToSave }
        : {}),
      ...finalPayload
    }

    setSaving(true)
    try {
      const saved = await window.sema.connection.save(draft)
      setApiKey('')
      typedKeyOriginRef.current = null
      onSaved(saved)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (message.includes('missing-key')) {
        setKeyError(true)
        keyInputRef.current?.focus()
      } else if (message.includes('key-unavailable')) {
        setKeyUnavailable(true)
        keyInputRef.current?.focus()
      } else if (message.includes('invalid-url')) {
        setUrlError('scheme')
        baseUrlInputRef.current?.focus()
      } else if (message.includes('name')) {
        setNameError(true)
        nameInputRef.current?.focus()
      } else if (message.includes('advanced')) {
        setSaveError(true)
        setAdvancedOpen(true)
      } else if (message.includes('model')) {
        setModelError(true)
        requestManualFocus()
      } else {
        setSaveError(true)
      }
    } finally {
      setSaving(false)
    }
  }

  const presetOptions: PickerOption[] = PROVIDER_PRESETS.map((preset) => ({
    value: preset.id,
    label: preset.id === 'custom' ? t('connection.presetCustom') : preset.name
  }))

  const pickerModels =
    modelId && !effectiveModels.includes(modelId) ? [modelId, ...effectiveModels] : effectiveModels
  const modelOptions: PickerOption[] = pickerModels.map((model) => ({
    value: model,
    label: model
  }))

  const showModelPicker =
    (effectiveStatus === 'ok' || effectiveStatus === 'cached') &&
    modelOptions.length > 0 &&
    !effectiveManualModel
  const showManualModel =
    effectiveManualModel || effectiveStatus === 'empty' || effectiveStatus === 'error' || modelError

  // Settings owns the app-wide effort; onboarding keeps the simpler form. A
  // known non-reasoning (or toggle/budget-only) model has no ids and therefore
  // no picker at all.
  const effortIds = effortIdsForModel(modelId, effortContext)
  const showEffortPicker = advanced && effortIds.length > 0
  const selectedEffort = draftReasoningEffort(advancedDraft)
  const providerOptionsInvalid = !parseConnectionJsonObject(advancedDraft.providerOptions).ok
  const effortOptions: PickerOption[] = [
    { value: '', label: t('connection.providerDefault') },
    ...effortIds.map((id) => ({ value: id, label: effortLabel(t, id) })),
    // A provider-defined id the bundle does not know stays visible and selected.
    ...(selectedEffort !== undefined &&
    selectedEffort.toLowerCase() !== 'default' &&
    !effortIds.includes(selectedEffort)
      ? [{ value: selectedEffort, label: effortLabel(t, selectedEffort) }]
      : [])
  ]

  const probeMessage = probe ? probeCopy(probe, t) : null
  // The ok line is the existing modelsVerified span; invalid URL and missing
  // key render inline under their own field, so neither adds a second line.
  const failureText =
    probeMessage && probeMessage.field === null && probe?.kind !== 'ok' ? probeMessage.text : null
  const keyDescribedBy =
    [keyHintId, keyError ? keyErrorId : null, keyUnavailable ? keyUnavailableId : null]
      .filter((id): id is string => id !== null)
      .join(' ') || undefined

  return (
    <form
      className="mt-3 rounded-[5px] border border-line bg-panel px-3.5 pb-2 pt-3.5"
      onSubmit={(event) => void handleSave(event)}
      noValidate
    >
      {remoteUpdated && (
        <p
          className="mb-3 rounded-token border border-line bg-card px-2.5 py-1.5 text-micro leading-[1.65] text-ink-3"
          role="status"
        >
          {t('connection.draftUpdated')}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 max-[640px]:grid-cols-1">
        <Picker
          label={t('connection.preset')}
          value={presetId}
          options={presetOptions}
          search
          searchPlaceholder={t('connection.searchPresets')}
          onChange={choosePreset}
        />
        <div>
          <label
            htmlFor={nameId}
            className="mb-[5px] block text-micro tracking-[0.02em] text-ink-3"
          >
            {t('connection.name')}
          </label>
          <input
            id={nameId}
            ref={nameInputRef}
            name="connection-name"
            className={fieldClasses(nameError)}
            value={name}
            placeholder={t('connection.namePlaceholder')}
            maxLength={24}
            autoComplete="off"
            aria-invalid={nameError}
            aria-describedby={nameError ? nameErrorId : undefined}
            onChange={(event) => {
              setName(event.target.value)
              setNameError(false)
            }}
          />
          {nameError && (
            <p id={nameErrorId} role="alert" className="mt-1 text-[11px] text-feedback">
              {t('connection.errorName')}
            </p>
          )}
        </div>
      </div>

      {exposeBaseUrl && (
        <div className="mt-[13px]">
          <label
            htmlFor={baseUrlId}
            className="mb-[5px] block text-micro tracking-[0.02em] text-ink-3"
          >
            {t('connection.baseUrl')}
          </label>
          <input
            id={baseUrlId}
            ref={baseUrlInputRef}
            name="connection-base-url"
            className={fieldClasses(Boolean(urlError))}
            value={baseUrl}
            placeholder="https://"
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            aria-invalid={Boolean(urlError)}
            aria-describedby={urlError ? urlErrorId : undefined}
            onChange={(event) => updateBaseUrl(event.target.value)}
          />
          {urlError && (
            <p id={urlErrorId} role="alert" className="mt-1 text-[11px] text-feedback">
              {urlError === 'path' ? t('connection.errorUrlPath') : t('connection.errorUrlScheme')}
            </p>
          )}
        </div>
      )}

      <div className="mt-[13px]">
        <label htmlFor={keyId} className="mb-[5px] block text-micro tracking-[0.02em] text-ink-3">
          {t('connection.apiKey')}
        </label>
        <input
          id={keyId}
          ref={keyInputRef}
          name="connection-api-key"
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
          aria-describedby={keyDescribedBy}
          onChange={(event) => {
            const nextKey = event.target.value
            setApiKey(nextKey)
            typedKeyOriginRef.current = nextKey ? (originOf(baseUrl) ?? 'invalid') : null
            setKeyError(false)
            setKeyUnavailable(false)
            resetProbe()
          }}
        />
        <p id={keyHintId} className="mt-1.5 text-micro leading-[1.65] text-ink-3">
          {originChanged
            ? t('connection.keyOriginHint')
            : local
              ? t('connection.keyLocalHint')
              : t('connection.apiKeyHint')}
        </p>
        {keyError && (
          <p id={keyErrorId} role="alert" className="mt-1 text-[11px] text-feedback">
            {t('connection.errorKey')}
          </p>
        )}
        {keyUnavailable && (
          <p id={keyUnavailableId} role="alert" className="mt-1 text-[11px] text-feedback">
            {t('connection.errorKeyUnavailable')}
          </p>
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
          {effectiveStatus === 'probing' ? (
            <>
              <span
                className="inline-block h-[11px] w-[11px] animate-spin rounded-full border-[1.5px] border-line-strong border-t-ink-2 motion-reduce:animate-none"
                aria-hidden="true"
              />
              {t('connection.fetching')}
            </>
          ) : effectiveStatus === 'error' || effectiveStatus === 'empty' ? (
            t('connection.retry')
          ) : (
            t('connection.fetchModels')
          )}
        </Button>
        {effectiveStatus === 'ok' && effectiveModels.length > 0 && (
          <span className="text-[11px] text-ink-3">
            {t('connection.modelsVerified', { count: effectiveModels.length })}
          </span>
        )}
        {effectiveStatus === 'cached' && effectiveModels.length > 0 && (
          <span className="text-[11px] text-ink-3">
            {t('connection.modelsCached', { count: effectiveModels.length })}
          </span>
        )}
      </div>

      {exposeBaseUrl && resolvedBaseUrl && (
        <p className="mt-1.5 text-micro leading-[1.65] text-ink-3">
          {t('connection.resolvedEndpoint', { url: resolvedBaseUrl })}
        </p>
      )}

      {failureText && (
        <p
          role={probeMessage?.tone === 'error' ? 'alert' : 'status'}
          className={
            probeMessage?.tone === 'info'
              ? 'mt-1.5 text-micro leading-[1.65] text-ink-3'
              : 'mt-1.5 text-[11px] leading-[1.6] text-feedback'
          }
        >
          {failureText}
        </p>
      )}

      {(showModelPicker || showManualModel || showEffortPicker) && (
        <div
          className={cn(
            'mt-3 grid gap-3',
            showEffortPicker ? 'grid-cols-2 max-[640px]:grid-cols-1' : 'grid-cols-1'
          )}
        >
          {showModelPicker && (
            <Picker
              label={t('connection.model')}
              value={modelId}
              options={modelOptions}
              placeholder={t('connection.modelPlaceholder')}
              search
              searchPlaceholder={t('connection.searchModels')}
              onChange={applyModel}
            />
          )}

          {showManualModel && (
            <div>
              <label
                htmlFor={modelIdField}
                className="mb-[5px] block text-micro tracking-[0.02em] text-ink-3"
              >
                {t('connection.manualModel')}
              </label>
              <input
                id={modelIdField}
                ref={modelInputRef}
                name="connection-model-id"
                className={fieldClasses(modelError)}
                value={modelId}
                placeholder={t('connection.manualModelPlaceholder')}
                spellCheck={false}
                autoComplete="off"
                aria-invalid={modelError}
                aria-describedby={modelError ? modelErrorId : undefined}
                onChange={(event) => {
                  manualTouchedRef.current = true
                  setManualTouched(true)
                  applyModel(event.target.value)
                }}
              />
              {modelError && (
                <p id={modelErrorId} role="alert" className="mt-1 text-[11px] text-feedback">
                  {t('connection.errorModel')}
                </p>
              )}
            </div>
          )}

          {showEffortPicker && (
            <div>
              <Picker
                label={t('connection.reasoningEffort')}
                value={selectedEffort ?? ''}
                options={effortOptions}
                onChange={chooseEffort}
                invalid={providerOptionsInvalid}
              />
              {providerOptionsInvalid && (
                <p className="mt-1 text-[11px] leading-[1.6] text-feedback">
                  {t('connection.effortJsonHint')}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {effectiveModels.length > 0 ? (
        <button
          type="button"
          className={`mt-2 ${LINK_CLASS}`}
          onClick={() => {
            manualTouchedRef.current = true
            setManualTouched(true)
            setManualModel((current) => !current)
            setModelError(false)
          }}
        >
          {effectiveManualModel ? t('connection.pickFromList') : t('connection.manualModel')}
        </button>
      ) : (
        !effectiveManualModel && (
          <button
            type="button"
            className={`mt-2 ${LINK_CLASS}`}
            onClick={() => {
              manualTouchedRef.current = true
              setManualTouched(true)
              setManualModel(true)
            }}
          >
            {t('connection.manualModel')}
          </button>
        )
      )}

      {advanced && (
        <div className="mt-3 rounded-token border border-line">
          <button
            type="button"
            className="flex w-full items-center gap-2 px-3 py-2 text-start text-label text-ink-2 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((open) => !open)}
          >
            <span>{t('connection.advanced')}</span>
            {advancedDraftHasData(advancedDraft) && (
              <span className="rounded-full border border-line-strong px-1.5 py-px text-[10px] text-ink-3">
                {t('connection.advancedSet')}
              </span>
            )}
            <span className="ms-auto text-ink-3" aria-hidden="true">
              {advancedOpen ? '−' : '+'}
            </span>
          </button>
          {advancedOpen && (
            <AdvancedFields
              ref={advancedRef}
              draft={advancedDraft}
              error={advancedError}
              onChange={updateAdvanced}
              onClear={() => {
                commitAdvanced(emptyAdvancedDraft())
                setAdvancedError(null)
                resetProbe()
              }}
            />
          )}
        </div>
      )}

      {mode === 'settings' && (
        <p className="mt-3 text-micro leading-[1.65] text-ink-3">{t('settings.saveEffect')}</p>
      )}

      {saveError && (
        <p id={saveErrorId} role="alert" className="mt-2 text-[11px] text-feedback">
          {t('connection.errorSave')}
        </p>
      )}

      <div className="mt-3.5 flex flex-wrap items-center gap-3 pb-1">
        <Button
          type="submit"
          disabled={busy}
          aria-describedby={saveError ? saveErrorId : undefined}
        >
          {saving ? t('connection.saving') : t('connection.save')}
        </Button>
        {onCancel && (
          <button type="button" className={`ms-auto ${LINK_CLASS}`} onClick={onCancel}>
            {t('connection.cancel')}
          </button>
        )}
      </div>
    </form>
  )
}
