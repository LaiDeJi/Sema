import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import {
  PROFILE_NAME_MAX,
  PROFILE_SCENARIO_CUSTOM_MAX,
  ProfileNameSchema,
  SCENARIOS,
  defaultVarietyFor,
  frameworkForLanguage,
  languageById,
  topicGenerationSettingsChanged,
  type Appearance,
  type ProfileScenario,
  type ProfileSettings,
  type ProfileUpdateChanges,
  type ScenarioId,
  type VarietyId
} from '@sema/shared'
import {
  UI_LANGUAGE_OPTIONS,
  applyUiLanguage,
  copyLanguageFor,
  uiLanguageOption,
  usesFallbackCopy
} from '../../lib/languages'
import { settingsSectionId } from '../../lib/shell'
import { ClearTopicsDialog } from '../topics/clear-topics-dialog'
import { AppearancePicker } from '../ui/appearance-picker'
import { Picker, type PickerOption } from '../ui/picker'
import { VarietyPicker } from '../ui/variety-picker'

export interface ProfileSettingsSectionProps {
  profile: ProfileSettings
  onProfileUpdated: (profile: ProfileSettings) => void
  /** The app-wide Appearance choice (ADR-0008); not a profile preference. */
  appearance: Appearance
  onAppearanceChange: (appearance: Appearance) => Promise<boolean>
  /** `＋新建档案…`: App snapshots the current Settings surface and returns to it. */
  onAddProfile: () => void
}

type PreferenceError = 'name' | 'save' | null

const FIELD_CLASS =
  'w-full rounded-token border bg-card px-[11px] py-[9px] text-body text-ink placeholder:text-ink-3/75 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'

const CHIP_CLASS =
  'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-caption transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'

const ROW_LABEL_CLASS = 'mb-[5px] block text-micro tracking-[0.02em] text-ink-3'
const HINT_CLASS = 'mt-1.5 text-micro leading-[1.65] text-ink-3'

/**
 * One preference save queue for the whole section. The main store already
 * serializes writes, but queuing here keeps this page's optimistic state and
 * the replies in the same order, so two quick chip changes cannot lose one.
 */
function useProfilePreferences(
  profile: ProfileSettings,
  onProfileUpdated: (profile: ProfileSettings) => void,
  confirmTopicChange: (current: ProfileSettings, next: ProfileSettings) => Promise<boolean>
): {
  draft: ProfileSettings
  nameDraft: string
  error: PreferenceError
  changeName: (value: string) => void
  commitName: () => void
  chooseUiLanguage: (code: string) => void
  chooseLevel: (code: string) => void
  chooseVariety: (code: string) => void
  togglePreset: (id: ScenarioId) => void
  addCustomScenario: (text: string) => boolean
  removeCustomScenario: (text: string) => void
} {
  const [draftState, setDraftState] = useState(profile)
  const [nameDraft, setNameDraft] = useState(profile.name)
  const [error, setError] = useState<PreferenceError>(null)
  const draftRef = useRef(profile)
  const savedRef = useRef(profile)
  const activeIdRef = useRef(profile.id)
  const pendingRef = useRef(0)
  const queueRef = useRef<Promise<void>>(Promise.resolve())
  const nameDirtyRef = useRef(false)
  const mountedRef = useRef(true)
  const guardPendingRef = useRef(false)
  const queuedGuardsRef = useRef<Array<() => void>>([])

  const setDraft = useCallback((next: ProfileSettings) => {
    draftRef.current = next
    setDraftState(next)
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      queuedGuardsRef.current = []
    }
  }, [])

  // A profile switch swaps only 当前档案; drop the old draft and its identity.
  useEffect(() => {
    if (profile.id === activeIdRef.current) return
    activeIdRef.current = profile.id
    savedRef.current = profile
    pendingRef.current = 0
    nameDirtyRef.current = false
    setDraft(profile)
    setNameDraft(profile.name)
    setError(null)
  }, [profile, setDraft])

  // Our own final reply and any external update reconcile the optimistic draft.
  useEffect(() => {
    if (profile.id !== activeIdRef.current || pendingRef.current !== 0) return
    savedRef.current = profile
    setDraft(profile)
    if (!nameDirtyRef.current) setNameDraft(profile.name)
  }, [profile, setDraft])

  const enqueue = useCallback(
    (patch: ProfileUpdateChanges, revert: () => void): void => {
      const profileId = activeIdRef.current
      pendingRef.current += 1
      const run = queueRef.current.then(async () => {
        try {
          const updated = await window.sema.profiles.update(profileId, patch)
          // A stale reply belongs to a profile that is no longer open here.
          if (activeIdRef.current !== profileId) return
          savedRef.current = updated
          onProfileUpdated(updated)
          if (mountedRef.current) setError(null)
        } catch {
          if (activeIdRef.current !== profileId) return
          revert()
          if (mountedRef.current) setError('save')
        } finally {
          pendingRef.current = Math.max(0, pendingRef.current - 1)
        }
      })
      queueRef.current = run.then(
        () => undefined,
        () => undefined
      )
    },
    [onProfileUpdated]
  )

  /**
   * Topic-relevant controls wait for the saved-batch guard before committing.
   * Other preferences (name, UI language) never touch the Topics cache.
   */
  function guardTopicChange(next: ProfileSettings, commit: () => void): void {
    if (guardPendingRef.current) {
      // Queue rather than drop: every preference edit still gets its turn.
      queuedGuardsRef.current.push(() => guardTopicChange(next, commit))
      return
    }
    guardPendingRef.current = true
    const profileId = activeIdRef.current
    void confirmTopicChange(savedRef.current, next)
      .then((allowed) => {
        if (allowed && mountedRef.current && activeIdRef.current === profileId) commit()
      })
      .finally(() => {
        guardPendingRef.current = false
        const queued = queuedGuardsRef.current.shift()
        queued?.()
      })
  }

  function changeName(value: string): void {
    setNameDraft(value)
    nameDirtyRef.current = value !== savedRef.current.name
    if (error === 'name') setError(null)
  }

  function commitName(): void {
    const trimmed = nameDraft.trim()
    const current = draftRef.current
    nameDirtyRef.current = false

    if (trimmed === current.name) {
      setNameDraft(trimmed)
      setError(null)
      return
    }
    if (!ProfileNameSchema.safeParse(trimmed).success) {
      setNameDraft(current.name)
      setError('name')
      return
    }

    setError(null)
    setDraft({ ...current, name: trimmed })
    setNameDraft(trimmed)
    enqueue({ name: trimmed }, () => {
      if (draftRef.current.name === trimmed) {
        setDraft({ ...draftRef.current, name: savedRef.current.name })
      }
      setNameDraft((value) => (value === trimmed ? savedRef.current.name : value))
    })
  }

  function chooseUiLanguage(code: string): void {
    if (code === draftRef.current.uiLanguage) return
    // Applied immediately; a failure puts the previous copy back.
    applyUiLanguage(code)
    setError(null)
    setDraft({ ...draftRef.current, uiLanguage: code })
    enqueue({ uiLanguage: code }, () => {
      if (draftRef.current.uiLanguage !== code) return
      applyUiLanguage(savedRef.current.uiLanguage)
      setDraft({ ...draftRef.current, uiLanguage: savedRef.current.uiLanguage })
    })
  }

  function chooseLevel(code: string): void {
    const framework = frameworkForLanguage(draftRef.current.targetLanguage)
    const level = { framework: framework.id, level: code }
    const current = draftRef.current.level
    if (current.framework === level.framework && current.level === level.level) return

    const next = { ...draftRef.current, level }
    guardTopicChange(next, () => {
      setError(null)
      // Rebuild from the latest draft so a name typed during confirmation wins.
      setDraft({ ...draftRef.current, level })
      enqueue({ level }, () => {
        if (
          draftRef.current.level.framework === level.framework &&
          draftRef.current.level.level === level.level
        ) {
          setDraft({ ...draftRef.current, level: savedRef.current.level })
        }
      })
    })
  }

  function chooseVariety(code: string): void {
    const current = draftRef.current
    const selected = current.targetVariety ?? defaultVarietyFor(current.targetLanguage)?.id
    if (code === selected) return

    const next = { ...current, targetVariety: code as VarietyId }
    guardTopicChange(next, () => {
      setError(null)
      setDraft({ ...draftRef.current, targetVariety: code as VarietyId })
      enqueue({ targetVariety: code as VarietyId }, () => {
        if (draftRef.current.targetVariety !== code) return
        const reverted = { ...draftRef.current }
        if (savedRef.current.targetVariety === undefined) {
          delete reverted.targetVariety
        } else {
          reverted.targetVariety = savedRef.current.targetVariety
        }
        setDraft(reverted)
      })
    })
  }

  function saveScenarios(next: ProfileScenario[]): void {
    const nextProfile = { ...draftRef.current, scenarios: next }
    guardTopicChange(nextProfile, () => {
      setError(null)
      setDraft({ ...draftRef.current, scenarios: next })
      enqueue({ scenarios: next }, () => {
        // A newer scenario edit is already queued; leave its optimistic value.
        if (draftRef.current.scenarios === next) {
          setDraft({ ...draftRef.current, scenarios: savedRef.current.scenarios })
        }
      })
    })
  }

  function togglePreset(id: ScenarioId): void {
    const scenarios = draftRef.current.scenarios
    const without = scenarios.filter(
      (scenario) => !(scenario.kind === 'preset' && scenario.id === id)
    )
    const selected = without.length !== scenarios.length
    saveScenarios(selected ? without : [...scenarios, { kind: 'preset', id }])
  }

  function addCustomScenario(text: string): boolean {
    const trimmed = text.trim().slice(0, PROFILE_SCENARIO_CUSTOM_MAX)
    if (!trimmed) return false
    const scenarios = draftRef.current.scenarios
    if (scenarios.some((scenario) => scenario.kind === 'custom' && scenario.text === trimmed)) {
      return true
    }
    saveScenarios([...scenarios, { kind: 'custom', text: trimmed }])
    return true
  }

  function removeCustomScenario(text: string): void {
    saveScenarios(
      draftRef.current.scenarios.filter(
        (scenario) => !(scenario.kind === 'custom' && scenario.text === text)
      )
    )
  }

  return {
    draft: draftState,
    nameDraft,
    error,
    changeName,
    commitName,
    chooseUiLanguage,
    chooseLevel,
    chooseVariety,
    togglePreset,
    addCustomScenario,
    removeCustomScenario
  }
}

/**
 * 当前档案: name, the fixed language pair, level, UI language and scenarios.
 * Every preference writes through `profile:update`; there is no save button,
 * and a failed write keeps the old value with an inline `--feedback` line.
 */
export function ProfileSettingsSection({
  profile,
  onProfileUpdated,
  appearance,
  onAppearanceChange,
  onAddProfile
}: ProfileSettingsSectionProps): JSX.Element {
  const { t } = useTranslation()
  const [eraseOpen, setEraseOpen] = useState(false)
  const eraseResolveRef = useRef<((allowed: boolean) => void) | null>(null)

  useEffect(
    () => () => {
      eraseResolveRef.current?.(false)
      eraseResolveRef.current = null
    },
    []
  )

  const askBeforeErase = useCallback((): Promise<boolean> => {
    return new Promise<boolean>((resolve) => {
      eraseResolveRef.current = resolve
      setEraseOpen(true)
    })
  }, [])

  const confirmTopicChange = useCallback(
    async (current: ProfileSettings, next: ProfileSettings): Promise<boolean> => {
      if (!topicGenerationSettingsChanged(current, next)) return true
      // A failed check is treated as "a batch may exist": never clear silently.
      const saved = await window.sema.topics
        .surface({ profileId: current.id })
        .catch(() => 'unknown' as const)
      if (saved !== 'unknown' && !saved.batch) return true
      return askBeforeErase()
    },
    [askBeforeErase]
  )

  function finishErasePrompt(allowed: boolean): void {
    const resolve = eraseResolveRef.current
    eraseResolveRef.current = null
    setEraseOpen(false)
    resolve?.(allowed)
  }

  const {
    draft,
    nameDraft,
    error,
    changeName,
    commitName,
    chooseUiLanguage,
    chooseLevel,
    chooseVariety,
    togglePreset,
    addCustomScenario,
    removeCustomScenario
  } = useProfilePreferences(profile, onProfileUpdated, confirmTopicChange)
  const [customScenario, setCustomScenario] = useState('')

  const copy = copyLanguageFor(draft.uiLanguage)
  const labelLanguage = copy === 'zh-CN' ? 'zh' : 'en'
  const framework = frameworkForLanguage(draft.targetLanguage)
  const goalLevelEntry = framework.levels.find((level) => level.code === draft.level.level)
  const l1 = languageById(draft.l1)
  const target = languageById(draft.targetLanguage)
  const selectedVariety = draft.targetVariety ?? defaultVarietyFor(draft.targetLanguage)?.id

  const levelOptions: PickerOption[] = framework.levels.map((level) => ({
    value: level.code,
    label: level.label[labelLanguage],
    sub: level.descriptor[labelLanguage]
  }))

  const uiOptions: PickerOption[] = UI_LANGUAGE_OPTIONS.map((option) => ({
    value: option.code,
    label: option.label,
    sub: option.english
  }))

  const customScenarios = draft.scenarios.filter(
    (scenario): scenario is Extract<ProfileScenario, { kind: 'custom' }> =>
      scenario.kind === 'custom'
  )

  function submitCustomScenario(): void {
    if (addCustomScenario(customScenario)) setCustomScenario('')
  }

  const sectionId = settingsSectionId('profile')
  const nameErrorId = `${sectionId}-name-error`

  return (
    <section id={sectionId} aria-labelledby={`${sectionId}-title`} className="mb-9 scroll-mt-6">
      <h2 id={`${sectionId}-title`} className="text-control font-medium tracking-[0.01em]">
        {t('settings.sectionProfile')}
      </h2>
      <p className={HINT_CLASS}>{t('settings.profileHint')}</p>

      <div className="mt-4 space-y-4 border-t border-line pt-4">
        <div>
          <label htmlFor={`${sectionId}-name`} className={ROW_LABEL_CLASS}>
            {t('settings.name')}
          </label>
          <input
            id={`${sectionId}-name`}
            name="profile-name"
            className={`${FIELD_CLASS} max-w-[360px] ${
              error === 'name' ? 'border-feedback-line bg-feedback-soft' : 'border-line-strong'
            }`}
            value={nameDraft}
            maxLength={PROFILE_NAME_MAX}
            autoComplete="off"
            aria-invalid={error === 'name' || undefined}
            aria-describedby={error === 'name' ? nameErrorId : undefined}
            onChange={(event) => changeName(event.target.value)}
            onBlur={commitName}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                event.currentTarget.blur()
              }
            }}
          />
          {error === 'name' && (
            <p id={nameErrorId} className="mt-[5px] text-[11px] leading-[1.6] text-feedback">
              {t('profile.errorName')}
            </p>
          )}
        </div>

        <div>
          <p className={ROW_LABEL_CLASS}>{t('settings.languagePair')}</p>
          <p className="text-body text-ink">
            <span title={l1.englishName}>{l1.endonym}</span>
            <span className="mx-1.5 text-ink-3" aria-hidden="true">
              →
            </span>
            <span title={target.englishName}>{target.endonym}</span>
          </p>
          <p className={HINT_CLASS}>{t('settings.languagePairHint')}</p>
          <button
            type="button"
            className="mt-1.5 text-label text-ink-2 underline underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            onClick={onAddProfile}
          >
            {t('settings.newProfile')}
          </button>
        </div>

        <div>
          <Picker
            label={t('profile.levelWithFramework', { framework: framework.name })}
            value={draft.level.level}
            options={levelOptions}
            selectedLabel={
              goalLevelEntry
                ? `${goalLevelEntry.label[labelLanguage]} · ${goalLevelEntry.descriptor[labelLanguage]}`
                : undefined
            }
            onChange={chooseLevel}
          />
          <p className={HINT_CLASS}>{t('profile.levelHint')}</p>
        </div>

        <VarietyPicker
          language={draft.targetLanguage}
          value={selectedVariety}
          onChange={chooseVariety}
        />

        <div>
          <Picker
            label={t('settings.uiLanguage')}
            value={draft.uiLanguage}
            options={uiOptions}
            selectedLabel={uiLanguageOption(draft.uiLanguage).label}
            onChange={chooseUiLanguage}
          />
          {usesFallbackCopy(draft.uiLanguage) && (
            <p className={HINT_CLASS}>{t('onboarding.uiFallback')}</p>
          )}
        </div>

        <div>
          <AppearancePicker value={appearance} onAppearanceChange={onAppearanceChange} />
        </div>

        <div>
          <p className={ROW_LABEL_CLASS}>
            {t('settings.scenarios')}{' '}
            <span className="text-ink-3 opacity-75">{t('profile.optional')}</span>
          </p>
          <div className="flex flex-wrap gap-1.5">
            {SCENARIOS.map((scenario) => {
              const selected = draft.scenarios.some(
                (entry) => entry.kind === 'preset' && entry.id === scenario.id
              )
              return (
                <button
                  key={scenario.id}
                  type="button"
                  aria-pressed={selected}
                  className={`${CHIP_CLASS} ${
                    selected
                      ? 'border-accent bg-accent text-accent-ink'
                      : 'border-line-strong bg-card text-ink-2 hover:bg-hover'
                  }`}
                  onClick={() => togglePreset(scenario.id)}
                >
                  {scenario.label[labelLanguage]}
                </button>
              )
            })}
            {customScenarios.map((scenario) => (
              <button
                key={`custom:${scenario.text}`}
                type="button"
                className={`${CHIP_CLASS} border-accent bg-accent text-accent-ink`}
                aria-label={t('settings.removeScenario', { text: scenario.text })}
                onClick={() => removeCustomScenario(scenario.text)}
              >
                {scenario.text}
                <span className="text-[10px] opacity-75" aria-hidden="true">
                  ×
                </span>
              </button>
            ))}
          </div>
          <input
            className={`${FIELD_CLASS} mt-2 border-line-strong text-[12.5px]`}
            name="profile-custom-scenario"
            value={customScenario}
            maxLength={PROFILE_SCENARIO_CUSTOM_MAX}
            placeholder={t('settings.customScenario')}
            aria-label={t('settings.customScenario')}
            autoComplete="off"
            onChange={(event) => setCustomScenario(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                submitCustomScenario()
              }
            }}
          />
          <p className={HINT_CLASS}>{t('settings.scenariosHint')}</p>
        </div>

        {error === 'save' && (
          <p role="alert" className="text-[11px] leading-[1.6] text-feedback">
            {t('settings.saveFailed')}
          </p>
        )}
      </div>

      {eraseOpen && (
        <ClearTopicsDialog
          onCancel={() => finishErasePrompt(false)}
          onConfirm={() => finishErasePrompt(true)}
        />
      )}
    </section>
  )
}
