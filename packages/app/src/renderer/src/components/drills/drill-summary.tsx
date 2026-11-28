import {
  proseAttributes,
  type DrillAttempt,
  type DrillSession,
  type ProfileSettings
} from '@sema/shared'
import type { JSX, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { drillLengthLine, drillTakeaway, verdictKey } from '../../lib/drills'
import { cn } from '../../lib/utils'
import { Button } from '../ui/button'
import { PageHeader, PageSurface } from '../shell/page-shell'

export interface DrillSummaryProps {
  profile: ProfileSettings
  session: DrillSession
  /** History detail replaces the length-only sub with date · scope · length. */
  sub?: string
  /** A breadcrumb above the header; used only by the stored-round detail. */
  crumb?: ReactNode
  /** Same scope + chosen length, straight into a new generation run. */
  onAgain?: () => void
  /** Live: `回到错题本`; history: `返回练习记录`. */
  onBack?: () => void
  backLabel?: string
  /** Live only: opens 练习记录. A stored round cannot start another round. */
  onHistory?: () => void
}

/**
 * The round summary: the plain save statement, counts, a locally derived
 * takeaway (no second model call), and expandable per-exercise details. Nothing
 * here accepts, applies, or rewrites the user's text. On a stored round the
 * actions are optional, so the history detail passes only `返回练习记录`.
 */
export function DrillSummary({
  profile,
  session,
  sub,
  crumb,
  onAgain,
  onBack,
  backLabel,
  onHistory
}: DrillSummaryProps): JSX.Element {
  const { t } = useTranslation()
  const counts = session.counts
  const target = proseAttributes(profile.targetLanguage)
  const l1 = proseAttributes(profile.l1)
  const takeaway = drillTakeaway(counts)
  const takeawayKey = `drills.takeaway${takeaway.key.charAt(0).toUpperCase()}${takeaway.key.slice(1)}`
  const length = drillLengthLine(session)
  const lengthLine = t(length.key, length.values)
  const countRows = [
    { key: 'countSolved', value: counts.solved },
    { key: 'countPartial', value: counts.partial },
    { key: 'countOffTarget', value: counts.offTarget },
    { key: 'countSkipped', value: counts.skipped }
  ] as const
  // One divided band: four columns wide, two rows narrow. Fixed is the only
  // primary figure; the other three outcomes stay secondary.
  const cellBorders = [
    '',
    'border-s',
    'border-s max-[620px]:border-s-0 max-[620px]:border-t',
    'border-s max-[620px]:border-t'
  ] as const

  function resultLabel(attempt: DrillAttempt): string {
    if (attempt.status === 'skipped') return t('drills.skippedLabel')
    return attempt.verdict ? t(verdictKey(attempt.verdict)) : ''
  }

  return (
    <PageSurface>
      {crumb}
      <PageHeader
        title={t('drills.recorded', { count: counts.recorded })}
        sub={sub ?? lengthLine}
        action={
          onHistory ? (
            <Button variant="ghost" size="sm" onClick={onHistory}>
              {t('drills.viewHistory')}
            </Button>
          ) : undefined
        }
      />

      <p className="border-s-2 border-line-strong ps-3 text-label leading-[1.8] text-ink-2">
        {t('drills.saved', { count: counts.recorded })}
      </p>

      <dl className="mt-6 grid grid-cols-4 overflow-hidden rounded-token border border-line bg-card max-[620px]:grid-cols-2">
        {countRows.map((row, index) => {
          const primary = row.key === 'countSolved'
          return (
            <div key={row.key} className={cn('border-line px-3 py-2.5', cellBorders[index])}>
              <dt className={cn('text-micro', primary ? 'text-ink-2' : 'text-ink-3')}>
                {t(`drills.${row.key}`)}
              </dt>
              <dd
                className={cn(
                  'mt-0.5 tabular-nums',
                  primary ? 'text-section text-ink' : 'text-control text-ink-3'
                )}
              >
                {row.value}
              </dd>
            </div>
          )
        })}
      </dl>

      <p className="mt-4 text-[11px] text-ink-3">
        {counts.hinted > 0
          ? t('drills.hintedLine', { count: counts.hinted })
          : t('drills.notHinted')}
      </p>

      <p className="mt-6 rounded-token border border-line bg-panel px-4 py-3 text-[12.5px] leading-[1.8] text-ink-2">
        {t(takeawayKey, takeaway.values)}
      </p>

      <section className="mt-8">
        <h2 className="mb-2 text-label font-medium text-ink-2">{t('drills.detailsTitle')}</h2>
        <div className="flex flex-col gap-2">
          {session.attempts.map((attempt) => {
            const before = attempt.sentence.slice(0, attempt.targetStart)
            const marked = attempt.sentence.slice(attempt.targetStart, attempt.targetEnd)
            const after = attempt.sentence.slice(attempt.targetEnd)
            return (
              <details
                key={attempt.sourceEventId}
                className="rounded-token border border-line bg-card px-4 py-2.5"
              >
                <summary className="cursor-pointer rounded px-1.5 py-0.5 text-label text-ink-2 marker:text-ink-3 transition-colors hover:bg-hover hover:text-ink focus-ring">
                  {t('drills.detailLabel', {
                    category: attempt.category,
                    result: resultLabel(attempt)
                  })}
                </summary>
                <div className="mt-3 border-t border-line pt-3">
                  <p className="text-micro text-ink-3">{t('drills.detailOriginal')}</p>
                  <p {...target} className="prose-script mt-1 text-control leading-[1.8] text-ink">
                    {before}
                    <mark className="rounded-token bg-feedback-soft text-ink underline decoration-feedback decoration-[1.5px] underline-offset-2">
                      {marked}
                    </mark>
                    {after}
                  </p>
                  <p className="mt-2.5 text-micro text-ink-3">{t('drills.detailAnswer')}</p>
                  <p {...target} className="prose-script mt-1 text-control leading-[1.8] text-ink">
                    {attempt.answer}
                  </p>
                  <p className="mt-2.5 text-micro text-ink-3">{t('drills.detailReference')}</p>
                  <p {...target} className="prose-script prose-fix mt-1 text-control leading-[1.8]">
                    {attempt.suggestedFix}
                  </p>
                  {attempt.noteL1 && (
                    <>
                      <p className="mt-2.5 text-micro text-ink-3">{t('drills.detailNote')}</p>
                      <p {...l1} className="prose-script mt-1 text-label leading-[1.8] text-ink-2">
                        {attempt.noteL1}
                      </p>
                    </>
                  )}
                </div>
              </details>
            )
          })}
        </div>
      </section>

      {(onAgain || onBack) && (
        <div className="mt-8 flex flex-wrap gap-2">
          {onAgain && <Button onClick={onAgain}>{t('drills.again')}</Button>}
          {onBack && (
            <Button variant={onAgain ? 'outline' : 'default'} onClick={onBack}>
              {backLabel ?? t('drills.backJournal')}
            </Button>
          )}
        </div>
      )}
    </PageSurface>
  )
}
