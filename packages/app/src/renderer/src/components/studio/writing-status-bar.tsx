import {
  REASONING_EFFORTS,
  connectionEndpointIdentity,
  type ConnectionView,
  type Document,
  type DocumentRunSettings,
  type LanguageId,
  type ReasoningEffort
} from '@sema/shared'
import { useEffect, useRef, useState, type FormEvent, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { unitLabel } from '../../lib/documents'
import { savedModelCatalog } from '../../lib/model-choice'
import { cn } from '../../lib/utils'

export interface WritingStatusBarProps {
  document: Document
  wordCount: number
  connection: ConnectionView | null
  targetLanguage: LanguageId
  /** A streaming review is read-only; its run configuration is locked. */
  disabled: boolean
  onChange: (settings: DocumentRunSettings) => Promise<void>
}

type Menu = 'model' | 'effort' | null

const TRIGGER_CLASS =
  'flex h-[29px] max-w-[172px] items-center gap-1.5 rounded-token border border-line bg-card px-2 text-[11px] text-ink-2 transition-colors hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-55'

const MENU_CLASS =
  'absolute bottom-[calc(100%+6px)] right-0 z-40 flex max-h-[300px] w-[280px] max-w-[calc(100vw-32px)] flex-col rounded-[5px] border border-line-strong bg-card p-1.5 shadow-[var(--shadow-menu)]'

const ROW_CLASS =
  'flex w-full items-baseline gap-2 rounded px-2 py-1.5 text-start text-[12px] text-ink transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'

/**
 * The writing surface's fixed footer: the live count stays visible while the
 * prose scrolls, and the next review's model/effort live with the document.
 */
export function WritingStatusBar({
  document,
  wordCount,
  connection,
  targetLanguage,
  disabled,
  onChange
}: WritingStatusBarProps): JSX.Element {
  const { t } = useTranslation()
  const [menu, setMenu] = useState<Menu>(null)
  const [manualModel, setManualModel] = useState('')
  const [busy, setBusy] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  const connectionSource = connection
    ? `${connectionEndpointIdentity(connection)}\u0000${connection.credentialVersion ?? ''}`
    : ''
  const catalogKey = connection?.modelCatalog?.models.join('\u0000') ?? ''
  const modelKey = `${connectionSource}\u0000${catalogKey}`

  // Model state is keyed by the connection it was fetched for. An old endpoint's
  // result can finish later, but this render reads the current key and ignores
  // it; the saved catalog is the fallback until a new probe settles.
  const [loadedModels, setLoadedModels] = useState<{
    key: string
    models: string[] | null
    loading: boolean
    failed: boolean
  }>(() => ({
    key: modelKey,
    models: savedModelCatalog(connection),
    loading: false,
    failed: false
  }))
  const activeModels =
    loadedModels.key === modelKey
      ? loadedModels
      : { key: modelKey, models: savedModelCatalog(connection), loading: false, failed: false }
  const models = activeModels.models
  const loadingModels = activeModels.loading
  const modelsFailed = activeModels.failed
  const modelKeyRef = useRef(modelKey)

  useEffect(() => {
    modelKeyRef.current = modelKey
  }, [modelKey])

  useEffect(() => {
    if (!menu) return
    const onPointerDown = (event: PointerEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) setMenu(null)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMenu(null)
    }
    window.document.addEventListener('pointerdown', onPointerDown)
    window.document.addEventListener('keydown', onKeyDown)
    return () => {
      window.document.removeEventListener('pointerdown', onPointerDown)
      window.document.removeEventListener('keydown', onKeyDown)
    }
  }, [menu])

  const unit = unitLabel(t, targetLanguage, document.meta.unit, wordCount)
  const modelId = document.meta.modelId ?? connection?.modelId ?? null
  const effort = document.meta.effort ?? null
  const modelOptions = models ?? []
  const includesSelectedModel = modelId !== null && modelOptions.includes(modelId)
  const effortLabel = (level: ReasoningEffort): string => t(`writingStatus.effort.${level}`)

  async function loadModels(): Promise<void> {
    if (models !== null || loadingModels || !connection) return
    const key = modelKey
    setLoadedModels({ key, models: null, loading: true, failed: false })
    try {
      // Main probes with the stored key and persists the non-secret list, so a
      // connection saved before the catalog existed hydrates on first open.
      const result = await window.sema.connection.ensureCatalog()
      if (key !== modelKeyRef.current) return
      const next = result?.connection.modelCatalog?.models ?? null
      if (next !== null && next.length > 0) {
        setLoadedModels({ key, models: next, loading: false, failed: false })
      } else {
        setLoadedModels({ key, models: null, loading: false, failed: true })
      }
    } catch {
      if (key !== modelKeyRef.current) return
      setLoadedModels({ key, models: null, loading: false, failed: true })
    }
  }

  function toggleMenu(next: Exclude<Menu, null>): void {
    if (disabled) return
    setSaveFailed(false)
    setMenu((current) => (current === next ? null : next))
    if (next === 'model') void loadModels()
  }

  async function save(next: DocumentRunSettings): Promise<void> {
    if (busy) return
    setBusy(true)
    setSaveFailed(false)
    try {
      await onChange(next)
      setMenu(null)
      setManualModel('')
    } catch {
      setSaveFailed(true)
    } finally {
      setBusy(false)
    }
  }

  function chooseModel(next: string | null): void {
    void save({ modelId: next, effort })
  }

  function chooseEffort(next: ReasoningEffort | null): void {
    void save({ modelId: document.meta.modelId ?? null, effort: next })
  }

  function submitManualModel(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const next = manualModel.trim()
    if (!next) return
    chooseModel(next)
  }

  const countLabel =
    document.meta.kind === 'practice'
      ? t('writingStatus.progress', {
          count: wordCount,
          target: document.meta.targetWords,
          unit
        })
      : t('writingStatus.count', { count: wordCount, unit })

  return (
    <footer
      aria-label={t('writingStatus.label')}
      data-footer="writing"
      className="flex h-[var(--chrome-footer)] shrink-0 items-center justify-between gap-3 border-t border-line bg-card px-4 max-[760px]:gap-2 max-[760px]:px-2.5"
    >
      <div className="flex min-w-0 items-center gap-2.5 whitespace-nowrap">
        <span className="text-[11.5px] tabular-nums text-ink-2">{countLabel}</span>
        {saveFailed && (
          <span role="alert" className="truncate text-[10.5px] text-feedback">
            {t('writingStatus.saveFailed')}
          </span>
        )}
      </div>

      <div ref={rootRef} className="flex shrink-0 items-center gap-1.5">
        <div className="relative">
          <button
            type="button"
            className={TRIGGER_CLASS}
            aria-label={t('writingStatus.modelLabel')}
            title={
              models ? t('writingStatus.availableModels', { count: models.length }) : undefined
            }
            aria-haspopup="listbox"
            aria-expanded={menu === 'model'}
            disabled={disabled || busy}
            onClick={() => toggleMenu('model')}
          >
            <span
              aria-hidden="true"
              className="h-[13px] w-[13px] shrink-0 rounded-[3px] border border-line-strong relative after:absolute after:inset-x-[3px] after:top-[5px] after:border-t after:border-ink-3"
            />
            <span className="truncate">{modelId ?? t('writingStatus.noModel')}</span>
            <span aria-hidden="true" className="text-[9px] text-ink-3">
              ▴
            </span>
          </button>

          {menu === 'model' && (
            <div className={MENU_CLASS} role="listbox" aria-label={t('writingStatus.modelMenu')}>
              <p className="px-2 pb-1 pt-1.5 text-[10px] text-ink-3">
                {t('writingStatus.modelMenu')}
              </p>
              <button
                type="button"
                role="option"
                aria-selected={document.meta.modelId === undefined}
                className={cn(ROW_CLASS, document.meta.modelId === undefined && 'font-medium')}
                onClick={() => chooseModel(null)}
              >
                <span className="truncate">
                  {connection
                    ? t('writingStatus.appDefaultModel', { model: connection.modelId })
                    : t('writingStatus.appDefault')}
                </span>
                {document.meta.modelId === undefined && (
                  <span className="ms-auto text-[11px] text-ink-2" aria-hidden="true">
                    ✓
                  </span>
                )}
              </button>

              <div className="mx-1 my-1 h-px bg-line" />

              <div className="min-h-0 overflow-y-auto overscroll-contain">
                {loadingModels && (
                  <p className="px-2 py-2 text-[11px] text-ink-3">
                    {t('writingStatus.loadingModels')}
                  </p>
                )}
                {!loadingModels &&
                  modelOptions.map((option) => {
                    const selected = option === document.meta.modelId
                    return (
                      <button
                        key={option}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        className={cn(ROW_CLASS, selected && 'font-medium')}
                        onClick={() => chooseModel(option)}
                      >
                        <span className="min-w-0 truncate">{option}</span>
                        {selected && (
                          <span className="ms-auto text-[11px] text-ink-2" aria-hidden="true">
                            ✓
                          </span>
                        )}
                      </button>
                    )
                  })}
                {!loadingModels &&
                  modelId !== null &&
                  document.meta.modelId !== undefined &&
                  !includesSelectedModel && (
                    <p className="px-2 py-1.5 text-[10.5px] text-ink-3">
                      {t('writingStatus.currentCustom', { model: modelId })}
                    </p>
                  )}
              </div>

              {modelsFailed && (
                <p className="px-2 py-1.5 text-[10.5px] leading-[1.5] text-ink-3">
                  {t('writingStatus.modelsFailed')}
                </p>
              )}

              <form
                className="mt-1 flex gap-1 border-t border-line pt-1.5"
                onSubmit={submitManualModel}
              >
                <input
                  value={manualModel}
                  name="writing-model-id"
                  onChange={(event) => setManualModel(event.target.value)}
                  placeholder={t('writingStatus.manualPlaceholder')}
                  aria-label={t('writingStatus.manualModel')}
                  autoComplete="off"
                  spellCheck={false}
                  className="min-w-0 flex-1 rounded-token border border-line bg-panel px-2 py-1.5 text-[11px] text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                />
                <button
                  type="submit"
                  disabled={!manualModel.trim() || busy}
                  className="rounded-token border border-line-strong px-2 text-[10.5px] text-ink-2 transition-colors hover:bg-hover hover:text-ink disabled:opacity-50"
                >
                  {t('writingStatus.useModel')}
                </button>
              </form>
            </div>
          )}
        </div>

        <div className="relative">
          <button
            type="button"
            className={TRIGGER_CLASS}
            aria-label={t('writingStatus.effortLabel')}
            aria-haspopup="listbox"
            aria-expanded={menu === 'effort'}
            disabled={disabled || busy}
            onClick={() => toggleMenu('effort')}
          >
            <span className="truncate">
              {t('writingStatus.effortShort', {
                effort: effort ? effortLabel(effort) : t('writingStatus.providerDefault')
              })}
            </span>
            <span aria-hidden="true" className="text-[9px] text-ink-3">
              ▴
            </span>
          </button>

          {menu === 'effort' && (
            <div
              className={cn(MENU_CLASS, 'w-[190px]')}
              role="listbox"
              aria-label={t('writingStatus.effortMenu')}
            >
              <button
                type="button"
                role="option"
                aria-selected={effort === null}
                className={cn(ROW_CLASS, effort === null && 'font-medium')}
                onClick={() => chooseEffort(null)}
              >
                <span>{t('writingStatus.providerDefault')}</span>
                {effort === null && (
                  <span className="ms-auto text-[11px] text-ink-2" aria-hidden="true">
                    ✓
                  </span>
                )}
              </button>
              {REASONING_EFFORTS.map((level) => {
                const selected = level === effort
                return (
                  <button
                    key={level}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={cn(ROW_CLASS, selected && 'font-medium')}
                    onClick={() => chooseEffort(level)}
                  >
                    <span>{effortLabel(level)}</span>
                    {selected && (
                      <span className="ms-auto text-[11px] text-ink-2" aria-hidden="true">
                        ✓
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </footer>
  )
}
