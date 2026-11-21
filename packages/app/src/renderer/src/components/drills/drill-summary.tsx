import {
  proseAttributes,
  type DrillAttempt,
  type DrillSession,
  type ProfileSettings
} from '@sema/shared'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { drillTakeaway, verdictKey } from '../../lib/drills'
import { Button } from '../ui/button'
import { PageHeader, PageSurface } from '../shell/page-shell'

export interface DrillSummaryProps {
  profile: ProfileSettings
  session: DrillSession
  /** Completed rounds on this machine, shown on the 练习记录 link. */
  historyCount: number
  /** Same scope + chosen length, straight into a new generation run. */
  onAgain: () => void
  onBack: () => void
}

/**
 * The round summary: the plain save statement, counts, a locally derived
 * takeaway (no second model call), and expandable per-exercise details. Nothing
 * here accepts, applies, or rewrites the user's text.
 */
export function DrillSummary({
  profile,
  session,
  historyCount,
  onAgain,
  onBack
}: DrillSummaryProps): JSX.Element {
  const { t } = useTranslation()
  const counts = session.counts
  const target = proseAttributes(profile.targetLanguage)
  const l1 = proseAttributes(profile.l1)
  const takeaway = drillTakeaway(counts)
  const takeawayKey = `drills.takeaway${takeaway.key.charAt(0).toUpperCase()}${takeaway.key.slice(1)}`
  const lengthLine = session.endedEarly
    ? t('drills.summaryLengthEarly', {
        chosen: session.chosenLength,
        recorded: counts.recorded,
        actual: session.actualLength
      })
    : t('drills.summaryLength', {
        chosen: session.chosenLength,
        actual: session.actualLength
      })
  const countRows = [
    { key: 'countSolved', value: counts.solved },
    { key: 'countPartial', value: counts.partial },
    { key: 'countOffTarget', value: counts.offTarget },
    { key: 'countSkipped', value: counts.skipped }
  ] as const

  function resultLabel(attempt: DrillAttempt): string {
    if (attempt.status === 'skipped') return t('drills.skippedLabel')
    return attempt.verdict ? t(verdictKey(attempt.verdict)) : ''
  }

  return (
    <PageSurface>
      <PageHeader
        title={t('drills.recorded', { count: counts.recorded })}
        sub={lengthLine}
        action={
          <div className="text-end">
            <Button variant="ghost" size="sm" disabled title={t('shell.comingSoon')}>
              {t('drills.viewHistory')} · {historyCount}
            </Button>
          </div>
        }
      />

      <p className="border-s-2 border-line-strong ps-3 text-[12px] leading-[1.8] text-ink-2">
        {t('drills.saved', { count: counts.recorded })}
      </p>

      <dl className="mt-6 grid grid-cols-4 gap-2 max-[620px]:grid-cols-2">
        {countRows.map((row) => (
          <div key={row.key} className="rounded-token border border-line bg-card px-3 py-2.5">
            <dt className="text-[10.5px] text-ink-3">{t(`drills.${row.key}`)}</dt>
            <dd className="mt-0.5 text-[18px] tabular-nums text-ink">{row.value}</dd>
          </div>
        ))}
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
        <h2 className="mb-2 text-[11.5px] font-medium text-ink-2">{t('drills.detailsTitle')}</h2>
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
                <summary className="cursor-pointer text-[11.5px] text-ink-2 marker:text-ink-3">
                  {t('drills.detailLabel', {
                    category: attempt.category,
                    result: resultLabel(attempt)
                  })}
                </summary>
                <div className="mt-3 border-t border-dashed border-line-strong pt-3">
                  <p className="text-[10.5px] text-ink-3">{t('drills.detailOriginal')}</p>
                  <p {...target} className="prose-script mt-1 text-[13px] leading-[1.8] text-ink">
                    {before}
                    <mark className="rounded-[2px] bg-feedback-soft text-ink underline decoration-feedback decoration-[1.5px] underline-offset-2">
                      {marked}
                    </mark>
                    {after}
                  </p>
                  <p className="mt-2.5 text-[10.5px] text-ink-3">{t('drills.detailAnswer')}</p>
                  <p {...target} className="prose-script mt-1 text-[13px] leading-[1.8] text-ink">
                    {attempt.answer}
                  </p>
                  <p className="mt-2.5 text-[10.5px] text-ink-3">{t('drills.detailReference')}</p>
                  <p {...target} className="prose-fix mt-1 text-[13px] leading-[1.8]">
                    {attempt.suggestedFix}
                  </p>
                  {attempt.noteL1 && (
                    <>
                      <p className="mt-2.5 text-[10.5px] text-ink-3">{t('drills.detailNote')}</p>
                      <p {...l1} className="prose-script mt-1 text-[12px] leading-[1.8] text-ink-2">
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

      <div className="mt-8 flex flex-wrap gap-2">
        <Button onClick={onAgain}>{t('drills.again')}</Button>
        <Button variant="outline" onClick={onBack}>
          {t('drills.backJournal')}
        </Button>
      </div>
    </PageSurface>
  )
}
