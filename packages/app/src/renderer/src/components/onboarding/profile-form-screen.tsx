import { useEffect, useId, useRef, useState, type FormEvent, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import {
  LANGUAGES,
  PROFILE_NAME_MAX,
  PROFILE_SCENARIO_CUSTOM_MAX,
  ProfileNameSchema,
  SCENARIOS,
  defaultVarietyFor,
  frameworkForLanguage,
  l1Languages,
  languageById,
  targetLanguages,
  type Appearance,
  type LanguageId,
  type ProfileDraft,
  type ProfileScenario,
  type ProfileSettings,
  type ScenarioId,
  type VarietyId
} from '@sema/shared'
import {
  applyUiLanguage,
  copyLanguageFor,
  uiLanguageOption,
  usesFallbackCopy
} from '../../lib/languages'
import {
  applyLanguageSwap,
  isPracticeLanguage,
  withTargetLanguage
} from '../../lib/profile-language-swap'
import { BrandLockup } from '../brand/brand-lockup'
import { AppearancePicker } from '../ui/appearance-picker'
import { Button } from '../ui/button'
import { Picker, type PickerOption } from '../ui/picker'
import { VarietyPicker } from '../ui/variety-picker'
import { StepIndicator } from './step-indicator'

export type ProfileFormMode = 'first-run' | 'add'

export interface ProfileFormScreenProps {
  /** First run continues screen 1; add-profile skips it entirely. */
  mode: ProfileFormMode
  draft: ProfileDraft
  onDraftChange: (draft: ProfileDraft) => void
  /** The app-wide Appearance choice (ADR-0008); not part of the draft. */
  appearance: Appearance
  onAppearanceChange: (appearance: Appearance) => Promise<boolean>
  onBack: () => void
  onCreated: (profile: ProfileSettings) => void
}

type CustomScenario = Extract<ProfileScenario, { kind: 'custom' }>

function focusAndReveal(element: HTMLElement | null): void {
  if (!element) return
  element.focus({ preventScroll: true })
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  element.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' })
}

const FIELD_CLASS =
  'w-full rounded-token border bg-card px-[11px] py-[9px] text-body text-ink placeholder:text-ink-3/75 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'

const CHIP_CLASS =
  'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-caption transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'

/**
 * Screen 2 — 先建一个档案, and the add-profile variant 再建一个档案.
 * It writes nothing until 开始写作 succeeds; add-profile never touches the
 * app-level connection.
 */
export function ProfileFormScreen({
  mode,
  draft,
  onDraftChange,
  appearance,
  onAppearanceChange,
  onBack,
  onCreated
}: ProfileFormScreenProps): JSX.Element {
  const { t } = useTranslation()
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const [customScenario, setCustomScenario] = useState('')
  const nameRef = useRef<HTMLInputElement>(null)
  const targetRef = useRef<HTMLButtonElement>(null)
  const savingRef = useRef(false)
  const nameId = useId()
  const nameErrorId = useId()
  const pairErrorId = useId()
  const swapHintId = useId()

  useEffect(() => {
    applyUiLanguage(draft.uiLanguage)
  }, [draft.uiLanguage])

  const copy = copyLanguageFor(draft.uiLanguage)
  const labelLanguage = copy === 'zh-CN' ? 'zh' : 'en'
  const framework = frameworkForLanguage(draft.targetLanguage)
  const goalLevelEntry = framework.levels.find((level) => level.code === draft.level.level)
  const selectedVariety = draft.targetVariety ?? defaultVarietyFor(draft.targetLanguage)?.id
  const nameValid = ProfileNameSchema.safeParse(draft.name).success
  const pairValid = draft.l1 !== draft.targetLanguage
  const nameInvalid = attempted && !nameValid
  const pairInvalid = attempted && !pairValid
  const canSwap = isPracticeLanguage(draft.l1)
  const swapHint = canSwap
    ? t('profile.swap')
    : t('profile.swapUnavailable', { language: languageById(draft.l1).endonym })

  const l1Options: PickerOption[] = l1Languages.map((language) => ({
    value: language.id,
    label: language.endonym,
    sub: language.englishName,
    disabled: language.id === draft.targetLanguage,
    ...(language.id === draft.targetLanguage ? { badge: t('profile.alreadyTarget') } : {})
  }))

  const targetOptions: PickerOption[] = targetLanguages.map((language) => ({
    value: language.id,
    label: language.endonym,
    sub: language.englishName,
    disabled: language.id === draft.l1,
    ...(language.id === draft.l1 ? { badge: t('profile.alreadyL1') } : {})
  }))

  const uiOptions: PickerOption[] = LANGUAGES.map((language) => ({
    value: language.id,
    label: language.endonym,
    sub: language.englishName
  }))

  const levelOptions: PickerOption[] = framework.levels.map((level) => ({
    value: level.code,
    label: level.label[labelLanguage],
    sub: level.descriptor[labelLanguage]
  }))

  const customScenarios = draft.scenarios.filter(
    (scenario): scenario is CustomScenario => scenario.kind === 'custom'
  )

  function update(next: Partial<ProfileDraft>): void {
    onDraftChange({ ...draft, ...next })
  }

  function chooseL1(value: string): void {
    if (value === draft.targetLanguage) return
    update({ l1: value as LanguageId })
  }

  function chooseTarget(value: string): void {
    const targetLanguage = value as LanguageId
    if (targetLanguage === draft.targetLanguage || targetLanguage === draft.l1) return
    // Switching the practice language resets the level to its middle band.
    update(withTargetLanguage(draft, targetLanguage))
  }

  function chooseVariety(value: string): void {
    if (value === selectedVariety) return
    update({ targetVariety: value as VarietyId })
  }

  function swapLanguages(): void {
    applyLanguageSwap(draft, onDraftChange)
  }

  function isPresetSelected(id: ScenarioId): boolean {
    return draft.scenarios.some((scenario) => scenario.kind === 'preset' && scenario.id === id)
  }

  function togglePreset(id: ScenarioId): void {
    const without = draft.scenarios.filter(
      (scenario) => !(scenario.kind === 'preset' && scenario.id === id)
    )
    const selected = without.length !== draft.scenarios.length
    update({
      scenarios: selected ? without : [...draft.scenarios, { kind: 'preset', id }]
    })
  }

  function addCustomScenario(): void {
    const text = customScenario.trim().slice(0, PROFILE_SCENARIO_CUSTOM_MAX)
    if (!text) return
    if (!draft.scenarios.some((scenario) => scenario.kind === 'custom' && scenario.text === text)) {
      update({ scenarios: [...draft.scenarios, { kind: 'custom', text }] })
    }
    setCustomScenario('')
  }

  function removeCustomScenario(text: string): void {
    update({
      scenarios: draft.scenarios.filter(
        (scenario) => !(scenario.kind === 'custom' && scenario.text === text)
      )
    })
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (savingRef.current) return

    setAttempted(true)
    setSaveError(false)
    if (!nameValid) {
      focusAndReveal(nameRef.current)
      return
    }
    if (!pairValid) {
      focusAndReveal(targetRef.current)
      return
    }

    savingRef.current = true
    setSaving(true)
    try {
      const created = await window.sema.profiles.create({ ...draft, name: draft.name.trim() })
      onCreated(created)
    } catch {
      setSaveError(true)
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  const announcements = attempted
    ? [
        nameInvalid ? t('profile.errorName') : null,
        pairInvalid ? t('profile.errorSame') : null,
        saveError ? t('profile.errorSave') : null
      ]
        .filter((message): message is string => message !== null)
        .join(' ')
    : saveError
      ? t('profile.errorSave')
      : ''

  return (
    <div className="quiet-scroll h-full overflow-auto bg-desk">
      <div className="mx-auto flex min-h-full w-full max-w-[480px] flex-col justify-center px-6 pb-[60px] pt-9">
        <BrandLockup className="mb-[22px]" />

        {mode === 'add' && (
          <button
            type="button"
            className="mb-3.5 inline-flex items-center gap-1 text-label text-ink-3 underline underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            onClick={() => {
              if (!saving) onBack()
            }}
          >
            ← {t('profile.backToApp')}
          </button>
        )}

        <h1 className="mb-2 text-[25px] font-medium tracking-[-0.01em]">
          {mode === 'add' ? t('profile.addTitle') : t('profile.firstTitle')}
        </h1>
        <p className="mb-[22px] text-[12.5px] leading-[1.8] text-ink-3">
          {mode === 'add' ? t('profile.addSub') : t('profile.sub')}
        </p>

        {mode === 'first-run' && <StepIndicator current={2} />}

        <p className="sr-only" aria-live="assertive">
          {announcements}
        </p>

        <form noValidate onSubmit={(event) => void handleSubmit(event)}>
          <div className="mb-[13px]">
            <label
              htmlFor={nameId}
              className="mb-[5px] block text-micro tracking-[0.02em] text-ink-3"
            >
              {t('profile.name')}
            </label>
            <input
              ref={nameRef}
              id={nameId}
              name="profile-name"
              className={`${FIELD_CLASS} ${nameInvalid ? 'border-feedback-line bg-feedback-soft' : 'border-line-strong'}`}
              value={draft.name}
              maxLength={PROFILE_NAME_MAX}
              placeholder={t('profile.namePlaceholder')}
              autoComplete="off"
              aria-invalid={nameInvalid || undefined}
              aria-describedby={nameInvalid ? nameErrorId : undefined}
              onChange={(event) => update({ name: event.target.value })}
            />
            {nameInvalid && (
              <p id={nameErrorId} className="mt-[5px] text-[11px] leading-[1.6] text-feedback">
                {t('profile.errorName')}
              </p>
            )}
          </div>

          <div className="mb-[13px]">
            <div className="relative grid grid-cols-2 gap-3 max-[560px]:grid-cols-1 max-[560px]:gap-0">
              <Picker
                label={t('profile.l1')}
                value={draft.l1}
                options={l1Options}
                onChange={chooseL1}
                search
                searchPlaceholder={t('profile.searchLanguages')}
                invalid={pairInvalid}
                describedBy={pairInvalid ? pairErrorId : undefined}
              />
              <span
                className="absolute left-1/2 top-[calc(50%+8px)] z-10 block -translate-x-1/2 -translate-y-1/2 max-[560px]:static max-[560px]:mx-auto max-[560px]:my-2 max-[560px]:w-fit max-[560px]:translate-x-0 max-[560px]:translate-y-0"
                title={swapHint}
              >
                <button
                  type="button"
                  aria-label={t('profile.swap')}
                  aria-describedby={canSwap ? undefined : swapHintId}
                  title={canSwap ? swapHint : undefined}
                  disabled={!canSwap}
                  className="grid h-7 w-7 place-items-center rounded-full border border-line-strong bg-card text-ink-2 shadow-[var(--shadow-raise)] transition-colors hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-default disabled:text-ink-3 disabled:opacity-55 disabled:hover:bg-card disabled:hover:text-ink-3"
                  onClick={swapLanguages}
                >
                  <svg
                    viewBox="0 0 16 16"
                    className="h-[13px] w-[13px]"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M2.5 5.5h10M10 3l2.5 2.5L10 8M13.5 10.5h-10M6 8l-2.5 2.5L6 13" />
                  </svg>
                </button>
                {!canSwap && (
                  <span id={swapHintId} className="sr-only">
                    {swapHint}
                  </span>
                )}
              </span>
              <Picker
                label={t('profile.target')}
                value={draft.targetLanguage}
                options={targetOptions}
                onChange={chooseTarget}
                search
                searchPlaceholder={t('profile.searchLanguages')}
                buttonRef={targetRef}
                invalid={pairInvalid}
                describedBy={pairInvalid ? pairErrorId : undefined}
              />
            </div>
            {pairInvalid && (
              <p id={pairErrorId} className="mt-[5px] text-[11px] leading-[1.6] text-feedback">
                {t('profile.errorSame')}
              </p>
            )}
          </div>

          <VarietyPicker
            className="mb-[13px]"
            language={draft.targetLanguage}
            value={selectedVariety}
            onChange={chooseVariety}
          />

          <div className="mb-[13px]">
            <Picker
              label={t('profile.uiLanguage')}
              value={draft.uiLanguage}
              options={uiOptions}
              selectedLabel={uiLanguageOption(draft.uiLanguage).label}
              onChange={(value) => update({ uiLanguage: value })}
            />
            {usesFallbackCopy(draft.uiLanguage) && (
              <p className="mt-1.5 text-micro leading-[1.65] text-ink-3">
                {t('onboarding.uiFallback')}
              </p>
            )}
          </div>

          <div className="mb-[13px]">
            <AppearancePicker value={appearance} onAppearanceChange={onAppearanceChange} />
          </div>

          <div className="mb-[13px]">
            <Picker
              label={t('profile.levelWithFramework', { framework: framework.name })}
              value={draft.level.level}
              options={levelOptions}
              selectedLabel={
                goalLevelEntry
                  ? `${goalLevelEntry.label[labelLanguage]} · ${goalLevelEntry.descriptor[labelLanguage]}`
                  : undefined
              }
              onChange={(value) => update({ level: { framework: framework.id, level: value } })}
            />
            <p className="mt-1.5 text-micro leading-[1.65] text-ink-3">{t('profile.levelHint')}</p>
          </div>

          <div>
            <p className="mb-[5px] block text-micro tracking-[0.02em] text-ink-3">
              {t('profile.scenarios')}{' '}
              <span className="text-ink-3 opacity-75">{t('profile.optional')}</span>
            </p>
            <div className="flex flex-wrap gap-1.5">
              {SCENARIOS.map((scenario) => {
                const selected = isPresetSelected(scenario.id)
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
                  aria-label={t('profile.removeScenario', { text: scenario.text })}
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
              placeholder={t('profile.customScenario')}
              aria-label={t('profile.customScenario')}
              autoComplete="off"
              onChange={(event) => setCustomScenario(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  addCustomScenario()
                }
              }}
            />
            <p className="mt-1.5 text-micro leading-[1.65] text-ink-3">
              {t('profile.scenariosHint')}
            </p>
          </div>

          {saveError && (
            <p className="mt-4 text-[11px] leading-[1.6] text-feedback" role="alert">
              {t('profile.errorSave')}
            </p>
          )}

          <div
            className={
              mode === 'first-run'
                ? 'mt-[26px] flex items-center justify-between gap-3'
                : 'mt-[22px]'
            }
          >
            {mode === 'first-run' && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  if (!saving) onBack()
                }}
              >
                {t('profile.back')}
              </Button>
            )}
            <Button
              type="submit"
              className={mode === 'add' ? 'w-full' : undefined}
              aria-busy={saving || undefined}
            >
              {t('profile.start')}
            </Button>
          </div>
          <p className="mt-2.5 text-micro leading-[1.65] text-ink-3">{t('profile.note')}</p>
        </form>
      </div>
    </div>
  )
}
