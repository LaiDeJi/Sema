import {
  failureActions,
  failureCopy,
  type DrillGenerationState,
  type DrillLength,
  type DrillMode,
  type DrillPreview,
  type DrillScope,
  type RunFailureKind
} from '@sema/shared'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { SurfaceId } from '../../lib/shell'
import { Button } from '../ui/button'
import { Picker } from '../ui/picker'
import { PageHeader, PageSurface } from '../shell/page-shell'

export interface DrillRangeProps {
  scope: DrillScope
  length: DrillLength
  preview: DrillPreview | null
  previewError: boolean
  historyCount: number
  generation: DrillGenerationState | null
  startError: boolean
  onScope: (mode: DrillMode) => void
  onCategory: (category: string) => void
  onLength: (length: DrillLength) => void
  onStart: () => void
  onCancel: () => void
  onRetryPreview: () => void
  onRetryGeneration: () => void
  onHistory: () => void
  onNavigate: (surface: SurfaceId) => void
  onCheckConnection: (kind?: RunFailureKind) => void
}

const SCOPE_KEYS: Record<DrillMode, { label: string; note: string }> = {
  'weak-first': { label: 'drills.scopeWeak', note: 'drills.scopeWeakNote' },
  all: { label: 'drills.scopeAll', note: 'drills.scopeAllNote' },
  pick: { label: 'drills.scopePick', note: 'drills.scopePickNote' }
}

/**
 * The range screen: three scopes, the dedupe/count statement, the 3/6/12
 * choice, and the one start action. An empty journal is blocked with 去写作;
 * generation reports only `已准备 n / N` and cancels back here.
 */
export function DrillRange({
  scope,
  length,
  preview,
  previewError,
  historyCount,
  generation,
  startError,
  onScope,
  onCategory,
  onLength,
  onStart,
  onCancel,
  onRetryPreview,
  onRetryGeneration,
  onHistory,
  onNavigate,
  onCheckConnection
}: DrillRangeProps): JSX.Element {
  const { t, i18n } = useTranslation()
  const running = generation?.status === 'running'
  const blocked = preview !== null && preview.journalTotal === 0
  const noMatches = preview !== null && preview.eligible === 0 && !blocked
  const segmented =
    'inline-flex items-center gap-0.5 rounded-token border border-line bg-panel/70 p-0.5'
  const segment = (active: boolean): string =>
    `rounded-[3px] px-2.5 py-1 text-label transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:opacity-55 ${
      active ? 'bg-card text-ink shadow-[var(--shadow-raise)]' : 'text-ink-3 hover:text-ink'
    }`
  const categoryOptions = (preview?.categories ?? []).map((row) => ({
    value: row.category,
    label: row.category,
    sub: t('drills.categoryCount', { count: row.count })
  }))
  if (
    scope.mode === 'pick' &&
    scope.category !== undefined &&
    !categoryOptions.some((option) => option.value === scope.category)
  ) {
    categoryOptions.unshift({
      value: scope.category,
      label: scope.category,
      sub: t('drills.categoryCount', { count: 0 })
    })
  }

  return (
    <PageSurface>
      <PageHeader
        title={t('shell.navDrills')}
        sub={t('drills.sub')}
        action={
          <Button variant="ghost" size="sm" onClick={onHistory}>
            {t('drills.historyCount', { count: historyCount })}
          </Button>
        }
      />

      {preview === null && !previewError && (
        <p className="text-caption text-ink-3" role="status" aria-live="polite">
          {t('drills.loading')}
        </p>
      )}

      {previewError && preview === null && (
        <div className="border-s-2 border-feedback py-0.5 ps-3" role="alert">
          <p className="text-[12.5px] leading-[1.8] text-ink-2">{t('drills.loadError')}</p>
          <Button variant="outline" size="sm" className="mt-2" onClick={onRetryPreview}>
            {t('feedback.retry')}
          </Button>
        </div>
      )}

      {blocked && (
        <div
          className="rounded-token border border-dashed border-line-strong px-6 py-10 text-center"
          role="status"
        >
          <p className="text-control font-medium text-ink">{t('drills.blockedTitle')}</p>
          <p className="mt-1.5 text-label leading-[1.8] text-ink-3">{t('drills.blockedBody')}</p>
          <Button className="mt-3" onClick={() => onNavigate('writing')}>
            {t('drills.goWrite')}
          </Button>
        </div>
      )}

      {preview !== null && !blocked && (
        <section aria-busy={running} aria-label={t('drills.scopeLabel')}>
          <div role="group" aria-label={t('drills.scopeLabel')} className={segmented}>
            {(['weak-first', 'all', 'pick'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={scope.mode === mode}
                disabled={running || (mode === 'pick' && preview.categories.length === 0)}
                className={segment(scope.mode === mode)}
                onClick={() => onScope(mode)}
              >
                {t(SCOPE_KEYS[mode].label)}
              </button>
            ))}
          </div>
          <p className="mt-2 text-label leading-[1.8] text-ink-3">
            {t(SCOPE_KEYS[scope.mode].note)}
          </p>

          {scope.mode === 'pick' && (
            <div className="mt-3 max-w-[320px]">
              <Picker
                label={t('drills.categoryLabel')}
                value={scope.category ?? ''}
                options={categoryOptions}
                onChange={onCategory}
                placeholder={t('drills.categoryLabel')}
              />
            </div>
          )}

          <div className="mt-4 rounded-token border border-line bg-card px-4 py-4">
            <p className="text-control font-medium tabular-nums text-ink">
              {noMatches
                ? t('drills.countZero')
                : t('drills.countLine', { count: preview.eligible })}
            </p>
            <p className="mt-1 text-label leading-[1.8] text-ink-3">{t('drills.dedupeRule')}</p>
            {preview.excluded > 0 && (
              <p className="mt-1 text-label tabular-nums leading-[1.8] text-ink-3">
                {t('drills.excludedLine', {
                  count: preview.journalTotal,
                  excluded: preview.excluded
                })}
              </p>
            )}
            <p className="mt-2.5 border-s-2 border-line-strong ps-2.5 text-[11px] leading-[1.8] text-ink-3">
              {t('drills.localNote')}
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="text-micro text-ink-3">{t('drills.lengthLabel')}</span>
              <div role="group" aria-label={t('drills.lengthLabel')} className={segmented}>
                {([3, 6, 12] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={length === value}
                    disabled={running}
                    className={segment(length === value)}
                    onClick={() => onLength(value)}
                  >
                    {t('drills.lengthOption', { count: value })}
                  </button>
                ))}
              </div>
              {preview.roundLength < length && preview.eligible > 0 && (
                <span className="text-micro text-ink-3">
                  {t('drills.lengthCapped', { count: preview.roundLength })}
                </span>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button disabled={running || preview.eligible === 0} onClick={onStart}>
                {t('drills.start')}
              </Button>
              <span className="text-micro tabular-nums text-ink-3">
                {t('drills.roundLine', { count: preview.roundLength })}
              </span>
            </div>
            {startError && (
              <p role="alert" className="mt-2 text-[11px] text-feedback">
                {t('drills.startError')}
              </p>
            )}
            {generation?.status === 'cancelled' && (
              <p className="mt-2 text-label text-ink-3">{t('feedback.cancelled')}</p>
            )}
          </div>
        </section>
      )}

      {running && generation && (
        <section
          aria-busy="true"
          aria-label={t('drills.generating')}
          className="mt-5 rounded-token border border-line bg-panel px-4 py-3"
        >
          <div className="run-hairline" aria-hidden="true" />
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-[12.5px] text-ink-2">{t('drills.generating')}</span>
            <span className="text-label tabular-nums text-ink-3">
              {t('drills.prepared', {
                prepared: generation.prepared,
                total: generation.total
              })}
            </span>
            <Button variant="outline" size="sm" className="ms-auto" onClick={onCancel}>
              {t('drills.cancel')}
            </Button>
          </div>
          {generation.slow && (
            <p className="mt-2 text-label leading-[1.8] text-ink-3">{t('drills.slow')}</p>
          )}
        </section>
      )}

      {generation?.status === 'failed' && generation.failure && (
        <div className="mt-5 border-s-2 border-feedback py-0.5 ps-3">
          <h3 className="text-control font-medium text-feedback">
            {failureCopy(generation.failure, i18n.language).headline}
          </h3>
          <p className="mt-1 text-caption leading-[1.8] text-ink-2">
            {failureCopy(generation.failure, i18n.language).sentence}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {failureActions(generation.failure.kind).map((action, index) =>
              action === 'retry' ? (
                <Button
                  key={action}
                  variant={index === 0 ? 'default' : 'outline'}
                  size="sm"
                  onClick={onRetryGeneration}
                >
                  {t('feedback.retry')}
                </Button>
              ) : (
                <Button
                  key={action}
                  variant={index === 0 ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => onCheckConnection(generation.failure?.kind)}
                >
                  {t('feedback.checkConnection')}
                </Button>
              )
            )}
          </div>
        </div>
      )}

      {generation?.status === 'empty' && (
        <div className="mt-5 rounded-token border border-dashed border-line-strong px-6 py-8 text-center">
          <p className="text-[12.5px] leading-[1.8] text-ink-2">{t('drills.noExercises')}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={onRetryGeneration}>
            {t('feedback.retry')}
          </Button>
        </div>
      )}
    </PageSurface>
  )
}
