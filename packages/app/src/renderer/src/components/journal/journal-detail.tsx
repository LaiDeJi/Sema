import type { JournalIssueRow, JournalSourceResolution, ProfileSettings } from '@sema/shared'
import { proseAttributes } from '@sema/shared'
import { useEffect, useMemo, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { categoryFilterAfterSelection } from '../../lib/review'
import { journalDate } from '../../lib/journal'
import { copyLanguageFor } from '../../lib/languages'
import { ReportPanel, type ActivationSource } from '../studio/report-panel'
import { ReviewPane } from '../studio/review-pane'

type ResolvedSource = Extract<JournalSourceResolution, { available: true }>

export interface JournalDetailProps {
  row: JournalIssueRow
  source: ResolvedSource
  profile: ProfileSettings
  onBack: () => void
}

/**
 * The immutable review snapshot as a journal detail (#9). It opens the exact
 * version and issue, keeps the matching card expanded, scrolls the active mark
 * into view, and leaves the other cards readable. The rail stays 错题本; the
 * ledger's filters, grouping, expanded row, and scroll are restored on back.
 */
export function JournalDetail({ row, source, profile, onBack }: JournalDetailProps): JSX.Element {
  const { t, i18n } = useTranslation()
  const locale = copyLanguageFor(i18n.language)
  const { version, issue } = source
  const target = proseAttributes(profile.targetLanguage)
  const [activeIssueId, setActiveIssueId] = useState(issue.id)
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null)
  const [showAllMarks, setShowAllMarks] = useState(true)
  const [scrollMarkToken, setScrollMarkToken] = useState(0)
  const [focusCardToken, setFocusCardToken] = useState(0)
  const [scrollCardToken, setScrollCardToken] = useState(0)
  const [announcement, setAnnouncement] = useState<{ text: string; nonce: number } | null>(null)

  // The snapshot's title and kind come from the event, not today's document;
  // the text and issues come from the exact version.
  const document = useMemo(
    () => ({
      ...source.document,
      meta: {
        ...source.document.meta,
        title: row.documentTitle,
        kind: row.documentKind
      }
    }),
    [row.documentKind, row.documentTitle, source.document]
  )

  useEffect(() => {
    // A journal entry opens at that issue: both panes center it and its card
    // takes focus. The nudge lands after paint so child effects see new tokens.
    const timer = window.setTimeout(() => {
      setScrollMarkToken((token) => token + 1)
      setScrollCardToken((token) => token + 1)
      setFocusCardToken((token) => token + 1)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [issue.id, version.id])

  function announce(text: string): void {
    setAnnouncement({ text, nonce: Date.now() })
  }

  function activate(issueId: string, sourceKind: ActivationSource | 'mark'): void {
    const selected = version.issues.find((entry) => entry.id === issueId)
    if (!selected) return
    setActiveIssueId(issueId)
    setCategoryFilter((current) => categoryFilterAfterSelection(current, selected))
    setScrollMarkToken((token) => token + 1)
    setScrollCardToken((token) => token + 1)
    if (sourceKind === 'mark' || sourceKind === 'queue') {
      setFocusCardToken((token) => token + 1)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-desk">
      <header className="shrink-0 border-b border-line px-9 pb-3 pt-4 max-[760px]:px-5">
        <button
          type="button"
          className="rounded px-1 py-0.5 text-[11.5px] text-ink-2 underline decoration-line-strong underline-offset-2 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          onClick={onBack}
        >
          ← {t('journal.backToLedger')}
        </button>
        <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h1 {...target} className="prose-script min-w-0 truncate text-[18px] font-medium">
            {row.documentTitle}
          </h1>
          <p className="text-[10.5px] text-ink-3 tabular-nums">
            {t('journal.detailMeta', {
              kind: row.documentKind === 'practice' ? t('doc.practice') : t('doc.free'),
              version:
                row.documentVersionLabel ??
                t('journal.versionShort', { id: version.id.slice(0, 8) }),
              date: journalDate(version.reviewedAt, locale)
            })}
          </p>
        </div>
      </header>

      <p className="sr-only" role="status" aria-live="polite">
        <span key={announcement?.nonce ?? 'idle'}>{announcement?.text ?? ''}</span>
      </p>

      <div className="flex min-h-0 flex-1 overflow-hidden max-[1100px]:flex-col">
        <ReviewPane
          document={document}
          version={version}
          profile={profile}
          activeIssueId={activeIssueId}
          showAllMarks={showAllMarks}
          scrollMarkToken={scrollMarkToken}
          onActivate={(issueId) => activate(issueId, 'mark')}
        />

        <aside
          aria-label={t('journal.detailLabel')}
          className="flex w-[356px] shrink-0 flex-col border-s border-line bg-panel max-[1100px]:max-h-[46%] max-[1100px]:w-full max-[1100px]:border-s-0 max-[1100px]:border-t"
        >
          <div className="border-b border-line px-4 pb-3 pt-[18px]">
            <h2 className="text-[17px] font-medium">{t('journal.detailLabel')}</h2>
          </div>
          <ReportPanel
            version={version}
            l1={profile.l1}
            targetLanguage={profile.targetLanguage}
            filedIssueCount={null}
            activeIssueId={activeIssueId}
            categoryFilter={categoryFilter}
            onCategoryFilter={setCategoryFilter}
            seenCounts={null}
            showAllMarks={showAllMarks}
            onToggleMarks={() => setShowAllMarks((shown) => !shown)}
            focusCardToken={focusCardToken}
            scrollCardToken={scrollCardToken}
            onActivate={activate}
            onAnnounce={announce}
          />
        </aside>
      </div>
    </div>
  )
}
