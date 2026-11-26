import {
  groupJournalRows,
  proseAttributes,
  type JournalExclusionOutcome,
  type JournalGrouping,
  type JournalIssueRow,
  type JournalListResult,
  type JournalRange,
  type JournalSourceResolution,
  type JournalStats,
  type JournalTotals,
  type LevelImpressionsRead,
  type LevelSuggestion,
  type ProfileSettings,
  type RunFailureKind,
  type SecondOpinionState
} from '@sema/shared'
import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { journalRangeKey, monthGroupLabel, paginateJournalGroups } from '../../lib/journal'
import { copyLanguageFor } from '../../lib/languages'
import { bareLevelLabel } from '../../lib/levels'
import type { DrillIntent } from '../../lib/shell'
import { ClearTopicsDialog } from '../topics/clear-topics-dialog'
import { Button } from '../ui/button'
import { JournalDetail } from './journal-detail'
import { JournalRow } from './journal-row'
import type { AppliedLevel } from './level-band'
import { StatsBand } from './stats-band'

type ResolvedSource = Extract<JournalSourceResolution, { available: true }>

/** Long ledgers render in bounded pages; groups keep their full counts. */
const ROW_PAGE_SIZE = 50
/** A keystroke does not start an IPC read until the learner pauses. */
const SEARCH_DEBOUNCE_MS = 200

/**
 * A run's `start` response and its broadcast can cross in flight: the settle
 * may arrive first, then the older `running` snapshot resolves. A run id is
 * monotonic in one direction only, so a terminal state is never replaced by a
 * stale running one, and a cancel-after-settle cannot undo a settle.
 */
function mergeOpinion(
  current: Record<string, SecondOpinionState>,
  next: SecondOpinionState
): Record<string, SecondOpinionState> {
  const existing = current[next.eventId]
  if (
    existing !== undefined &&
    existing.runId === next.runId &&
    existing.status !== 'running' &&
    next.status === 'running'
  ) {
    return current
  }
  if (
    existing !== undefined &&
    existing.runId === next.runId &&
    existing.status === 'settled' &&
    next.status === 'cancelled'
  ) {
    return current
  }
  return { ...current, [next.eventId]: next }
}

export interface JournalPageProps {
  profile: ProfileSettings
  /** `开始专项练习` (常错优先) and `练这一类` (自己挑 + category) hand off to #24. */
  onStartDrills: (intent: DrillIntent) => void
  /** A failed second opinion's `检查连接`; the failure kind picks the field. */
  onCheckConnection: (kind?: RunFailureKind) => void
  /** Level apply/undo/dismiss replies feed the rail card and the next prompts. */
  onProfileUpdated: (profile: ProfileSettings) => void
}

/**
 * 错题本 is one page: the all-time header, a full-width stats band, and the
 * ledger. It opens at 近 8 周 so the canonical read is what is on screen. One
 * range drives the band and the list; the header stays all-time. The band is
 * always the full-range distribution — selecting a category only filters the
 * list. `打开原文` opens the exact version in the journal detail, and
 * `返回错题本` restores this page's filters, grouping, row, and scroll.
 */
export function JournalPage({
  profile,
  onStartDrills,
  onCheckConnection,
  onProfileUpdated
}: JournalPageProps): JSX.Element {
  const { t, i18n } = useTranslation()
  const locale = copyLanguageFor(i18n.language)
  const [range, setRange] = useState<JournalRange>('8w')
  const [grouping, setGrouping] = useState<JournalGrouping>('time')
  const [category, setCategory] = useState<string | null>(null)
  const [queryInput, setQueryInput] = useState('')
  const [query, setQuery] = useState('')
  const [rowLimit, setRowLimit] = useState(ROW_PAGE_SIZE)
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null)
  const [openCategoryGroups, setOpenCategoryGroups] = useState<Set<string>>(new Set())
  const [totals, setTotals] = useState<JournalTotals | null>(null)
  const [list, setList] = useState<JournalListResult | null>(null)
  const [stats, setStats] = useState<JournalStats | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [reloadToken, setReloadToken] = useState(0)
  const [detail, setDetail] = useState<ResolvedSource | null>(null)
  const [openingRowId, setOpeningRowId] = useState<string | null>(null)
  const [missingRowId, setMissingRowId] = useState<string | null>(null)
  const [copiedRowId, setCopiedRowId] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState<{ text: string; nonce: number } | null>(null)
  const [opinions, setOpinions] = useState<Record<string, SecondOpinionState>>({})
  const [startingOpinionId, setStartingOpinionId] = useState<string | null>(null)
  const [decisionBusyId, setDecisionBusyId] = useState<string | null>(null)
  const [levelRead, setLevelRead] = useState<LevelImpressionsRead | null>(null)
  const [levelBusy, setLevelBusy] = useState(false)
  const [appliedLevel, setAppliedLevel] = useState<AppliedLevel | null>(null)
  const [levelEraseOpen, setLevelEraseOpen] = useState(false)
  const pendingLevelRunRef = useRef<(() => void) | null>(null)
  const levelGuardRef = useRef(false)

  const scrollRef = useRef<HTMLDivElement>(null)
  const savedScrollRef = useRef<number | null>(null)
  const copyTimerRef = useRef<number | null>(null)
  const announceNonceRef = useRef(0)
  const categoryEntryRef = useRef(false)

  const rows = list?.rows ?? []
  // An excluded record leaves the ledger's groups and moves to its own section;
  // it stays visible, filterable, and expandable there.
  const activeRows = rows.filter((row) => !row.excluded)
  const excludedRows = rows.filter((row) => row.excluded)
  const groups = groupJournalRows(activeRows, grouping)
  // The ledger is bounded for long histories. Group counts stay the full count,
  // and 显示更多 reveals the next page without re-reading the journal.
  const pagedGroups = paginateJournalGroups(groups, rowLimit, openCategoryGroups)
  const visibleGroups = pagedGroups.groups
  const hiddenActiveCount = pagedGroups.hidden
  const visibleExcludedRows = excludedRows.slice(0, rowLimit)
  const hiddenExcludedCount = excludedRows.length - visibleExcludedRows.length
  const groupSignature = groups.map((group) => group.key).join('\u0000')
  const rangeLabel = t(journalRangeKey(range))
  const activeFilter = category !== null || query.trim().length > 0
  const reviewsText = t('journal.reviewCount', { count: totals?.reviews ?? 0 })
  const excludedText = t('journal.excludedCount', { count: totals?.excluded ?? 0 })
  const header =
    totals && totals.excluded > 0
      ? t('journal.headerExcluded', { count: totals.issues, excluded: excludedText })
      : t('journal.header', { count: totals?.issues ?? 0, reviews: reviewsText })

  const announce = useCallback((text: string): void => {
    announceNonceRef.current += 1
    setAnnouncement({ text, nonce: announceNonceRef.current })
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery(queryInput)
      setRowLimit(ROW_PAGE_SIZE)
    }, SEARCH_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [queryInput])

  // A run can settle while 错题本 is open (feedback survives navigation). Main
  // broadcasts that settle, so the header, band, and list refresh without
  // polling. The studio's own subscription is unmounted while this page is up.
  useEffect(
    () =>
      window.sema.feedback.onChanged((state) => {
        if (state.status === 'settled' || state.status === 'settled-empty') {
          setReloadToken((token) => token + 1)
        }
      }),
    []
  )

  // An exclusion or undo appends one event. Main answers with the new all-time
  // counts; the list/band reload without touching filters, grouping, the
  // expanded row, or the scroll container.
  useEffect(
    () =>
      window.sema.journal.onChanged((change) => {
        if (change.profileId !== profile.id) return
        setTotals(change.totals)
        setReloadToken((token) => token + 1)
      }),
    [profile.id]
  )

  // One run per event: main owns the state, so collapsing a row or navigating
  // away does not cancel it. The page announces exactly one settle/cancel.
  useEffect(
    () =>
      window.sema.journal.secondOpinion.onChanged((state) => {
        if (state.profileId !== profile.id) return
        setOpinions((current) => mergeOpinion(current, state))
        if (state.status === 'settled') {
          announce(
            state.outcome === 'agreed'
              ? t('journal.modelAgreed')
              : state.outcome === 'disagreed'
                ? t('journal.modelDisagreed')
                : t('journal.modelUnavailable')
          )
        } else if (state.status === 'cancelled') {
          announce(t('feedback.cancelled'))
        }
      }),
    [announce, profile.id, t]
  )

  // Rehydrate the expanded row's state after a remount or a collapse; main
  // remains the source of truth for a run started earlier in the session.
  useEffect(() => {
    if (expandedRowId === null) return
    let active = true
    void window.sema.journal.secondOpinion
      .state({ eventId: expandedRowId })
      .then((state) => {
        if (!active || state === null) return
        setOpinions((current) => mergeOpinion(current, state))
      })
      .catch(() => {
        // A missing run state is simply no state; the row offers the action.
      })
    return () => {
      active = false
    }
  }, [expandedRowId, profile.id])

  // Header/totals are all-time, so they must not wait on a filter or a range.
  useEffect(() => {
    let active = true
    void window.sema.journal
      .count({ profileId: profile.id })
      .then((next) => {
        if (active) setTotals(next)
      })
      .catch(() => {
        if (active) setTotals(null)
      })
    return () => {
      active = false
    }
  }, [profile.id, reloadToken])

  useEffect(() => {
    let active = true
    void window.sema.journal
      .stats({ profileId: profile.id, range })
      .then((next) => {
        if (active) setStats(next)
      })
      .catch(() => {
        if (active) setLoadError(true)
      })
    return () => {
      active = false
    }
  }, [profile.id, range, reloadToken])

  // The band's level read follows the profile's framework, level, and stored
  // dismissal. A settle, an exclusion, or a profile switch bumps reloadToken /
  // swaps the profile, so the same read refreshes everywhere it is shown.
  useEffect(() => {
    let active = true
    void window.sema.journal
      .levelImpressions({ profileId: profile.id })
      .then((next) => {
        if (active) setLevelRead(next)
      })
      .catch(() => {
        // The ledger stays usable without the level band; the next reload tries.
      })
    return () => {
      active = false
    }
  }, [profile.id, profile.level, profile.levelSuggestionDismissal, reloadToken])

  // `撤销` is only offered for the level this card applied. A Settings edit or
  // a later apply supersedes it, and the old level must not come back.
  const undoableLevel =
    appliedLevel !== null &&
    profile.level.framework === appliedLevel.to.framework &&
    profile.level.level === appliedLevel.to.level
      ? appliedLevel
      : null

  useEffect(() => {
    let active = true
    void window.sema.journal
      .list({ profileId: profile.id, range, category, query })
      .then((next) => {
        if (!active) return
        setList(next)
        setLoadError(false)
      })
      .catch(() => {
        if (active) setLoadError(true)
      })
    return () => {
      active = false
    }
  }, [profile.id, range, category, query, reloadToken])

  // The top category group opens when 按类别 is entered; a later collapse is
  // the user's choice and is not undone by a re-render.
  useEffect(() => {
    if (grouping !== 'category') {
      categoryEntryRef.current = false
      return
    }
    if (categoryEntryRef.current || groups.length === 0) return
    categoryEntryRef.current = true
    const first = groups[0]
    setOpenCategoryGroups(new Set([...(first ? [first.key] : []), ...(category ? [category] : [])]))
  }, [category, grouping, groups])

  // A filter can leave its only matches inside a collapsed group. Open every
  // group that survived the filter, once per filter result, so no result is
  // hidden behind a fold.
  useEffect(() => {
    if (!activeFilter || groupSignature.length === 0) return
    const keys = groupSignature.split('\u0000')
    const timer = window.setTimeout(() => {
      setOpenCategoryGroups((current) => {
        const next = new Set(current)
        for (const key of keys) next.add(key)
        return next
      })
    }, 0)
    return () => window.clearTimeout(timer)
  }, [activeFilter, groupSignature])

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
    }
  }, [])

  // Back from the review snapshot restores the ledger's scroll position.
  useEffect(() => {
    if (detail !== null) return
    const top = savedScrollRef.current
    if (top === null) return
    savedScrollRef.current = null
    const frame = window.requestAnimationFrame(() => {
      if (scrollRef.current) scrollRef.current.scrollTop = top
    })
    return () => window.cancelAnimationFrame(frame)
  }, [detail])

  function changeRange(next: JournalRange): void {
    if (next === range) return
    setStats(null)
    setList(null)
    setLoadError(false)
    setRowLimit(ROW_PAGE_SIZE)
    // A new range is a new category ranking; open its top group.
    if (grouping === 'category') categoryEntryRef.current = false
    setRange(next)
  }

  function changeGrouping(next: JournalGrouping): void {
    if (next === grouping) return
    setGrouping(next)
  }

  function selectCategory(next: string | null): void {
    setCategory(next)
    setRowLimit(ROW_PAGE_SIZE)
    if (next !== null && grouping === 'category') {
      setOpenCategoryGroups((current) => new Set(current).add(next))
    }
  }

  function clearFilters(): void {
    setCategory(null)
    setQueryInput('')
    setQuery('')
    setRowLimit(ROW_PAGE_SIZE)
  }

  function toggleCategoryGroup(key: string): void {
    setOpenCategoryGroups((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  async function openSource(row: JournalIssueRow): Promise<void> {
    if (openingRowId !== null) return
    setOpeningRowId(row.eventId)
    setMissingRowId(null)
    try {
      const source = await window.sema.journal.resolveSource({
        profileId: profile.id,
        documentId: row.documentId,
        documentVersionId: row.documentVersionId,
        issueId: row.issueId
      })
      if (source.available) {
        savedScrollRef.current = scrollRef.current?.scrollTop ?? 0
        setDetail(source)
      } else {
        setMissingRowId(row.eventId)
        setExpandedRowId(row.eventId)
        announce(t('journal.announceSourceMissing'))
      }
    } catch {
      setMissingRowId(row.eventId)
      setExpandedRowId(row.eventId)
      announce(t('journal.announceSourceMissing'))
    } finally {
      setOpeningRowId(null)
    }
  }

  async function copyFix(row: JournalIssueRow): Promise<void> {
    try {
      await navigator.clipboard.writeText(row.suggestedFix)
      setCopiedRowId(row.eventId)
      announce(t('journal.announceCopied'))
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(() => setCopiedRowId(null), 1600)
    } catch {
      // Clipboard permission is not worth failing the ledger over.
    }
  }

  async function startSecondOpinion(row: JournalIssueRow): Promise<void> {
    if (startingOpinionId !== null) return
    setStartingOpinionId(row.eventId)
    try {
      // The renderer sends only the event id; main reads the stored sentence.
      const state = await window.sema.journal.secondOpinion.start({ eventId: row.eventId })
      setOpinions((current) => mergeOpinion(current, state))
    } catch {
      announce(t('journal.actionFailed'))
    } finally {
      setStartingOpinionId(null)
    }
  }

  async function cancelSecondOpinion(row: JournalIssueRow): Promise<void> {
    const state = opinions[row.eventId]
    if (!state) return
    try {
      const next = await window.sema.journal.secondOpinion.cancel({
        eventId: row.eventId,
        runId: state.runId
      })
      setOpinions((current) => mergeOpinion(current, next))
    } catch {
      // A run that is already gone is a no-op from this row's point of view.
    }
  }

  function keepRow(row: JournalIssueRow): void {
    setOpinions((current) => {
      const next = { ...current }
      delete next[row.eventId]
      return next
    })
    announce(t('journal.announceKept'))
  }

  async function excludeRow(row: JournalIssueRow, outcome: JournalExclusionOutcome): Promise<void> {
    if (decisionBusyId !== null) return
    setDecisionBusyId(row.eventId)
    const reason = opinions[row.eventId]?.reasonL1
    try {
      const result = await window.sema.journal.exclude({
        profileId: profile.id,
        eventId: row.eventId,
        outcome,
        ...(outcome === 'disagreed' && reason !== null && reason !== undefined
          ? { reasonL1: reason }
          : {})
      })
      setTotals(result.totals)
      setOpinions((current) => {
        const next = { ...current }
        delete next[row.eventId]
        return next
      })
      setReloadToken((token) => token + 1)
      announce(t('journal.announceExcluded'))
    } catch {
      announce(t('journal.actionFailed'))
    } finally {
      setDecisionBusyId(null)
    }
  }

  async function unexcludeRow(row: JournalIssueRow): Promise<void> {
    if (decisionBusyId !== null) return
    setDecisionBusyId(row.eventId)
    try {
      const result = await window.sema.journal.unexclude({
        profileId: profile.id,
        eventId: row.eventId
      })
      setTotals(result.totals)
      setReloadToken((token) => token + 1)
      announce(t('journal.announceUnexcluded'))
    } catch {
      announce(t('journal.actionFailed'))
    } finally {
      setDecisionBusyId(null)
    }
  }

  /** Announcements follow the applied copy: bare level, no framework. */
  function bareLevel(entry: {
    framework: LevelImpressionsRead['framework']
    level: string
  }): string {
    return bareLevelLabel(entry.framework, entry.level, locale === 'zh-CN' ? 'zh' : 'en')
  }

  /** A level change invalidates the saved Topics batch; warn before it does. */
  async function guardLevelAction(run: () => Promise<void>): Promise<void> {
    if (levelBusy || levelGuardRef.current || levelEraseOpen) return
    levelGuardRef.current = true
    setLevelBusy(true)
    try {
      // A failed check is treated as "a batch may exist": never clear silently.
      const saved = await window.sema.topics
        .surface({ profileId: profile.id })
        .catch(() => 'unknown' as const)
      setLevelBusy(false)
      if (saved === 'unknown' || saved.batch) {
        pendingLevelRunRef.current = () => void run()
        setLevelEraseOpen(true)
      } else {
        await run()
      }
    } finally {
      levelGuardRef.current = false
      setLevelBusy(false)
    }
  }

  // Every level action is an explicit click through `profile:update`. The
  // journal is read-only evidence here; applying never rewrites an event.
  async function applyLevelSuggestion(suggestion: LevelSuggestion): Promise<void> {
    if (levelBusy) return
    setLevelBusy(true)
    const previous = profile.level
    try {
      const updated = await window.sema.profiles.update(profile.id, {
        level: { framework: suggestion.framework, level: suggestion.suggestedLevel }
      })
      setAppliedLevel({ from: previous, to: updated.level })
      setLevelRead((current) =>
        current === null
          ? current
          : { ...current, currentLevel: updated.level, suggestion: null, dismissed: false }
      )
      onProfileUpdated(updated)
      announce(t('journal.announceLevelApplied', { level: bareLevel(updated.level) }))
      setReloadToken((token) => token + 1)
    } catch {
      announce(t('journal.actionFailed'))
    } finally {
      setLevelBusy(false)
    }
  }

  async function undoLevelChange(): Promise<void> {
    if (levelBusy || undoableLevel === null) return
    const previous = undoableLevel.from
    setLevelBusy(true)
    try {
      const updated = await window.sema.profiles.update(profile.id, { level: previous })
      setAppliedLevel(null)
      setLevelRead((current) =>
        current === null ? current : { ...current, currentLevel: updated.level }
      )
      onProfileUpdated(updated)
      announce(t('journal.announceLevelUndone', { level: bareLevel(previous) }))
      setReloadToken((token) => token + 1)
    } catch {
      announce(t('journal.actionFailed'))
    } finally {
      setLevelBusy(false)
    }
  }

  async function dismissLevelSuggestion(suggestion: LevelSuggestion): Promise<void> {
    if (levelBusy) return
    setLevelBusy(true)
    const dismissal = {
      at: new Date().toISOString(),
      framework: suggestion.framework,
      level: suggestion.suggestedLevel
    }
    try {
      const updated = await window.sema.profiles.update(profile.id, {
        levelSuggestionDismissal: dismissal
      })
      setLevelRead((current) =>
        current === null ? current : { ...current, suggestion: null, dismissal, dismissed: true }
      )
      onProfileUpdated(updated)
      announce(t('journal.announceLevelDismissed'))
    } catch {
      announce(t('journal.actionFailed'))
    } finally {
      setLevelBusy(false)
    }
  }

  async function reviewLevelSuggestion(): Promise<void> {
    if (levelBusy) return
    setLevelBusy(true)
    try {
      // 重新查看: null clears the stored dismissal; the read then shows the
      // same suggestion again if the evidence still supports it.
      const updated = await window.sema.profiles.update(profile.id, {
        levelSuggestionDismissal: null
      })
      setLevelRead((current) =>
        current === null ? current : { ...current, dismissal: null, dismissed: false }
      )
      onProfileUpdated(updated)
      announce(t('journal.announceLevelReview'))
      setReloadToken((token) => token + 1)
    } catch {
      announce(t('journal.actionFailed'))
    } finally {
      setLevelBusy(false)
    }
  }

  function rowElement(row: JournalIssueRow): JSX.Element {
    return (
      <JournalRow
        key={row.eventId}
        row={row}
        l1={profile.l1}
        targetLanguage={profile.targetLanguage}
        locale={locale}
        expanded={expandedRowId === row.eventId}
        sourceMissing={missingRowId === row.eventId}
        openingSource={openingRowId === row.eventId}
        copied={copiedRowId === row.eventId}
        secondOpinion={opinions[row.eventId] ?? null}
        decisionBusy={decisionBusyId === row.eventId || startingOpinionId === row.eventId}
        onToggle={() =>
          setExpandedRowId((current) => (current === row.eventId ? null : row.eventId))
        }
        onOpenSource={() => void openSource(row)}
        onPracticeCategory={() => onStartDrills({ mode: 'pick', category: row.category })}
        onCopyFix={() => void copyFix(row)}
        onStartSecondOpinion={() => void startSecondOpinion(row)}
        onCancelSecondOpinion={() => void cancelSecondOpinion(row)}
        onCheckConnection={onCheckConnection}
        onExclude={(outcome) => void excludeRow(row, outcome)}
        onKeep={() => keepRow(row)}
        onUnexclude={() => void unexcludeRow(row)}
      />
    )
  }

  // Find the ledger row that owns this resolved source; the detail keeps the
  // event's title/kind snapshot rather than today's document.
  const detailRow = detail
    ? (rows.find(
        (row) =>
          row.documentId === detail.document.id &&
          row.documentVersionId === detail.version.id &&
          row.issueId === detail.issue.id
      ) ?? null)
    : null

  if (detail && detailRow) {
    return (
      <JournalDetail
        row={detailRow}
        source={detail}
        profile={profile}
        onBack={() => setDetail(null)}
      />
    )
  }

  if (loadError && (list === null || stats === null)) {
    return (
      <div className="grid min-h-0 flex-1 place-items-center bg-desk px-6">
        <div className="text-center">
          <p className="mb-3 text-[12.5px] text-ink-3">{t('journal.loadError')}</p>
          <Button variant="outline" onClick={() => setReloadToken((token) => token + 1)}>
            {t('connection.retry')}
          </Button>
        </div>
      </div>
    )
  }

  if (stats === null || list === null) {
    return (
      <div className="grid min-h-0 flex-1 place-items-center bg-desk px-6">
        <p className="text-[12.5px] text-ink-3">{t('journal.loading')}</p>
      </div>
    )
  }

  const noIssueRecords = totals !== null && totals.issues + totals.excluded === 0
  const segmented =
    'inline-flex items-center gap-0.5 rounded-token border border-line bg-panel/70 p-0.5'
  const segment = (active: boolean): string =>
    `rounded-[3px] px-2.5 py-1 text-[11.5px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent ${
      active ? 'bg-card text-ink shadow-[var(--shadow-raise)]' : 'text-ink-3 hover:text-ink'
    }`

  return (
    <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-desk">
      <div className="mx-auto w-full max-w-[1060px] px-9 pb-20 pt-[38px] max-[760px]:px-5 max-[760px]:pt-[30px]">
        <header className="mb-6 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="mb-1.5 text-[22px] font-medium tracking-[-0.005em]">
              {t('shell.navJournal')}
            </h1>
            <p className="text-[12px] leading-[1.7] text-ink-3 tabular-nums">{header}</p>
          </div>
          {totals !== null && totals.issues > 0 && (
            <div className="shrink-0">
              <Button onClick={() => onStartDrills({ mode: 'weak-first' })}>
                {t('journal.startDrill')}
              </Button>
            </div>
          )}
        </header>

        <StatsBand
          range={range}
          l1={profile.l1}
          stats={stats}
          selectedCategory={category}
          onSelectCategory={selectCategory}
          levelRead={levelRead}
          levelBusy={levelBusy}
          appliedLevel={undoableLevel}
          onApplyLevel={(suggestion) =>
            void guardLevelAction(() => applyLevelSuggestion(suggestion))
          }
          onUndoLevel={() => void guardLevelAction(undoLevelChange)}
          onDismissLevel={(suggestion) => void dismissLevelSuggestion(suggestion)}
          onReviewLevel={() => void reviewLevelSuggestion()}
        />

        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <div role="group" aria-label={t('journal.rangeLabel')} className={segmented}>
            {(['8w', '6m', 'all'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={range === value}
                className={segment(range === value)}
                onClick={() => changeRange(value)}
              >
                {t(journalRangeKey(value))}
              </button>
            ))}
          </div>

          <div role="group" aria-label={t('journal.groupLabel')} className={segmented}>
            {(['time', 'category'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={grouping === value}
                className={segment(grouping === value)}
                onClick={() => changeGrouping(value)}
              >
                {value === 'time' ? t('journal.groupTime') : t('journal.groupCategory')}
              </button>
            ))}
          </div>

          <label className="ms-auto flex items-center gap-2">
            <span className="sr-only">{t('journal.categoryFilter')}</span>
            <select
              name="journal-category"
              value={category ?? ''}
              className="max-w-[220px] rounded-token border border-line bg-card px-2 py-1 text-[11.5px] text-ink-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
              onChange={(event) => selectCategory(event.target.value || null)}
            >
              <option value="">{t('journal.allCategories')}</option>
              {stats.categories.map((row) => (
                <option key={row.category} value={row.category}>
                  {row.category} · {row.count}
                </option>
              ))}
              {category !== null && !stats.categories.some((row) => row.category === category) && (
                <option value={category}>{category}</option>
              )}
            </select>
          </label>

          <label className="flex items-center gap-2">
            <span className="sr-only">{t('journal.searchLabel')}</span>
            <input
              type="search"
              name="journal-search"
              value={queryInput}
              placeholder={t('journal.searchPlaceholder')}
              autoComplete="off"
              spellCheck={false}
              className="w-[260px] rounded-token border border-line bg-card px-2.5 py-1 text-[11.5px] text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent max-[760px]:w-[190px]"
              onChange={(event) => setQueryInput(event.target.value)}
            />
          </label>
        </div>

        <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[10.5px] text-ink-3">
          <span className="tabular-nums">
            {t('journal.filterLine', { count: list.filteredCount, range: rangeLabel })}
          </span>
          {category !== null && <span>{t('journal.filterCategory', { category })}</span>}
          {query.trim().length > 0 && (
            <span>{t('journal.filterQuery', { query: query.trim() })}</span>
          )}
          {activeFilter && (
            <button
              type="button"
              className="rounded px-1 py-0.5 text-[10.5px] text-ink-2 underline decoration-line-strong underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
              onClick={clearFilters}
            >
              {t('journal.clearFilters')}
            </button>
          )}
        </div>

        <p className="sr-only" role="status" aria-live="polite">
          <span key={announcement?.nonce ?? 'idle'}>{announcement?.text ?? ''}</span>
        </p>

        <div className="max-w-[760px]">
          {rows.length === 0 ? (
            <div className="rounded-token border border-dashed border-line-strong px-6 py-10 text-center">
              <p className="text-[12.5px] leading-[1.8] text-ink-2">
                {noIssueRecords ? t('journal.emptyJournal') : t('journal.noResults')}
              </p>
              {!noIssueRecords && activeFilter && (
                <button
                  type="button"
                  className="mt-2 rounded px-1 py-0.5 text-[11.5px] text-ink-2 underline decoration-line-strong underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                  onClick={clearFilters}
                >
                  {t('journal.clearFilters')}
                </button>
              )}
            </div>
          ) : (
            <>
              {visibleGroups.map((group) => {
                if (group.kind === 'month') {
                  return (
                    <section key={group.key} className="mb-6">
                      <h2 className="mb-2 flex items-baseline gap-2 text-[11.5px] font-medium text-ink-2">
                        <span>{monthGroupLabel(group.year, group.month, locale)}</span>
                        <span className="text-[10.5px] font-normal tabular-nums text-ink-3">
                          {t('journal.groupCount', { count: group.count })}
                        </span>
                      </h2>
                      <ul className="flex flex-col gap-2">{group.rows.map(rowElement)}</ul>
                    </section>
                  )
                }

                const open = openCategoryGroups.has(group.key)
                return (
                  <section key={group.key} className="mb-3">
                    <button
                      type="button"
                      aria-expanded={open}
                      className="mb-2 flex w-full items-baseline gap-2 rounded-token px-1 py-1 text-start text-[11.5px] font-medium text-ink-2 transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                      onClick={() => toggleCategoryGroup(group.key)}
                    >
                      <span aria-hidden="true" className="w-3 text-ink-3">
                        {open ? '▾' : '▸'}
                      </span>
                      <span
                        {...proseAttributes(profile.l1)}
                        className="prose-script min-w-0 truncate"
                      >
                        {group.category}
                      </span>
                      <span className="text-[10.5px] font-normal tabular-nums text-ink-3">
                        {t('journal.groupCount', { count: group.count })}
                      </span>
                    </button>
                    {open && <ul className="flex flex-col gap-2">{group.rows.map(rowElement)}</ul>}
                  </section>
                )
              })}

              {hiddenActiveCount > 0 && (
                <button
                  type="button"
                  className="mt-1 rounded-token border border-line px-3 py-1.5 text-[11.5px] text-ink-2 transition-colors hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                  onClick={() => setRowLimit((limit) => limit + ROW_PAGE_SIZE)}
                >
                  {t('journal.showMore', { count: hiddenActiveCount })}
                </button>
              )}

              {excludedRows.length > 0 && (
                <section
                  aria-labelledby="journal-excluded-heading"
                  className="mt-7 border-t border-line pt-4"
                >
                  <h2
                    id="journal-excluded-heading"
                    className="mb-2 flex items-baseline gap-2 text-[11.5px] font-medium text-ink-2"
                  >
                    <span>{t('journal.excluded')}</span>
                    <span className="text-[10.5px] font-normal tabular-nums text-ink-3">
                      {t('journal.groupCount', { count: excludedRows.length })}
                    </span>
                  </h2>
                  <ul className="flex flex-col gap-2">{visibleExcludedRows.map(rowElement)}</ul>
                  {hiddenExcludedCount > 0 && (
                    <button
                      type="button"
                      className="mt-2 rounded-token border border-line px-3 py-1.5 text-[11.5px] text-ink-2 transition-colors hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
                      onClick={() => setRowLimit((limit) => limit + ROW_PAGE_SIZE)}
                    >
                      {t('journal.showMore', { count: hiddenExcludedCount })}
                    </button>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </div>
      {levelEraseOpen && (
        <ClearTopicsDialog
          onCancel={() => {
            pendingLevelRunRef.current = null
            setLevelEraseOpen(false)
          }}
          onConfirm={() => {
            const action = pendingLevelRunRef.current
            pendingLevelRunRef.current = null
            setLevelEraseOpen(false)
            action?.()
          }}
        />
      )}
    </div>
  )
}
