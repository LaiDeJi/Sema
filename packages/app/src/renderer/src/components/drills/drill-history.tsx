import type { DrillSession, DrillSessionSummary, ProfileSettings } from '@sema/shared'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { drillLengthLine, drillScopeLabel } from '../../lib/drills'
import { journalDate } from '../../lib/journal'
import { copyLanguageFor } from '../../lib/languages'
import { Button } from '../ui/button'
import { PageHeader, PageSurface } from '../shell/page-shell'
import { DrillSummary } from './drill-summary'

export interface DrillHistoryProps {
  /** Newest first from `drills.history`; null while the read is in flight. */
  sessions: DrillSessionSummary[] | null
  error: boolean
  onOpen: (sessionId: string) => void
  onBack: () => void
  onRetry: () => void
}

/**
 * 练习记录: one row per completed round, read from the same
 * `drills/<sessionId>.json` records the range screen writes. There is no second
 * store, no score, and no pagination in v1.
 */
export function DrillHistory({
  sessions,
  error,
  onOpen,
  onBack,
  onRetry
}: DrillHistoryProps): JSX.Element {
  const { t, i18n } = useTranslation()
  const locale = copyLanguageFor(i18n.language)

  function lengthText(session: DrillSessionSummary): string {
    const line = drillLengthLine(session)
    return t(line.key, line.values)
  }

  function countsLine(session: DrillSessionSummary): JSX.Element {
    const rows = [
      { key: 'drills.countSolved', value: session.counts.solved },
      { key: 'drills.countPartial', value: session.counts.partial },
      { key: 'drills.countOffTarget', value: session.counts.offTarget },
      { key: 'drills.countSkipped', value: session.counts.skipped }
    ] as const

    return (
      <span className="col-start-2 col-span-2 row-start-2 flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-[10.5px] text-ink-3 max-[560px]:col-start-1 max-[560px]:col-span-1 max-[560px]:row-start-3">
        {rows.map((row) => (
          <span key={row.key} className={row.value === 0 ? 'opacity-55' : undefined}>
            <span className="font-medium tabular-nums text-ink-2">{row.value}</span> {t(row.key)}
          </span>
        ))}
        <span className="ms-auto text-[10px] text-ink-3">
          {session.counts.hinted > 0
            ? t('drills.hintedLine', { count: session.counts.hinted })
            : t('drills.notHinted')}
        </span>
      </span>
    )
  }

  return (
    <PageSurface>
      <PageHeader
        title={t('drills.history')}
        sub={t('drills.localNote')}
        action={
          <Button variant="outline" size="sm" onClick={onBack}>
            {t('drills.backRange')}
          </Button>
        }
      />

      {sessions === null && !error && (
        <p className="text-[12px] text-ink-3">{t('drills.historyLoading')}</p>
      )}

      {error && (
        <div className="rounded-token border border-dashed border-line-strong px-6 py-10 text-center">
          <p className="text-[12.5px] leading-[1.8] text-ink-2">{t('drills.historyError')}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>
            {t('feedback.retry')}
          </Button>
        </div>
      )}

      {sessions !== null && !error && sessions.length === 0 && (
        <div className="rounded-token border border-dashed border-line-strong px-6 py-10 text-center">
          <p className="text-[12.5px] leading-[1.8] text-ink-2">{t('drills.historyEmpty')}</p>
          <Button className="mt-3" onClick={onBack}>
            {t('drills.start')}
          </Button>
        </div>
      )}

      {sessions !== null && !error && sessions.length > 0 && (
        <ul className="overflow-hidden rounded-token border border-line bg-card">
          {sessions.map((session) => (
            <li key={session.id} className="border-b border-line last:border-b-0">
              <button
                type="button"
                onClick={() => onOpen(session.id)}
                className="grid w-full grid-cols-[104px_minmax(0,1fr)_16px] items-baseline gap-x-3 gap-y-1 px-4 py-3 text-start transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent max-[560px]:grid-cols-[minmax(0,1fr)_16px]"
              >
                <span className="col-start-1 row-start-1 text-[11px] tabular-nums text-ink-3 max-[560px]:col-start-1 max-[560px]:row-start-1">
                  {journalDate(session.endedAt, locale)}
                </span>
                <span className="col-start-2 row-start-1 min-w-0 text-[13px] leading-[1.5] text-ink max-[560px]:col-start-1 max-[560px]:row-start-2">
                  {drillScopeLabel(session.scope, t)}
                  <span className="ms-1.5 text-[10.5px] whitespace-nowrap text-ink-3">
                    {lengthText(session)}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className="col-start-3 row-span-2 row-start-1 self-center text-end text-[13px] text-ink-3 max-[560px]:col-start-2 max-[560px]:row-span-3"
                >
                  ›
                </span>
                {countsLine(session)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </PageSurface>
  )
}

export interface DrillHistoryDetailProps {
  profile: ProfileSettings
  /** The stored round; null while `drills.get` is in flight. */
  session: DrillSession | null
  error: boolean
  onBack: () => void
  onRetry: () => void
}

/**
 * One stored round opened from 练习记录: the same summary, read-only. It only
 * calls `drills.get`; there is no re-judge, no edit, and no document write.
 * `再练一轮` and `回到错题本` belong to the live summary, so they are absent.
 */
export function DrillHistoryDetail({
  profile,
  session,
  error,
  onBack,
  onRetry
}: DrillHistoryDetailProps): JSX.Element {
  const { t, i18n } = useTranslation()
  const locale = copyLanguageFor(i18n.language)

  if (error || session === null) {
    return (
      <PageSurface>
        <PageHeader
          title={t('drills.history')}
          sub={t('drills.localNote')}
          action={
            <Button variant="outline" size="sm" onClick={onBack}>
              {t('drills.backHistory')}
            </Button>
          }
        />
        {error ? (
          <div className="rounded-token border border-dashed border-line-strong px-6 py-10 text-center">
            <p className="text-[12.5px] leading-[1.8] text-ink-2">{t('drills.historyError')}</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>
              {t('feedback.retry')}
            </Button>
          </div>
        ) : (
          <p className="text-[12px] text-ink-3">{t('drills.historyLoading')}</p>
        )}
      </PageSurface>
    )
  }

  const date = journalDate(session.endedAt, locale)
  const length = drillLengthLine(session)
  return (
    <DrillSummary
      profile={profile}
      session={session}
      sub={`${date} · ${drillScopeLabel(session.scope, t)} · ${t(length.key, length.values)}`}
      crumb={
        <div className="mb-3 flex items-baseline gap-1.5 text-[11px] text-ink-3">
          <button
            type="button"
            className="rounded px-1 py-0.5 text-[11px] text-ink-2 underline decoration-line-strong underline-offset-2 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            onClick={onBack}
          >
            {t('drills.history')}
          </button>
          <span aria-hidden="true">/</span>
          <span className="tabular-nums">{date}</span>
        </div>
      }
      onBack={onBack}
      backLabel={t('drills.backHistory')}
    />
  )
}
