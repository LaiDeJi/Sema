import {
  filterJournalRows,
  journalCount,
  journalRows,
  journalStats,
  journalTopCategories,
  levelImpressions as readLevelImpressions,
  resolveJournalSource,
  type JournalListRequest,
  type JournalListResult,
  type JournalSourceResolution,
  type JournalStats,
  type JournalTopCategories,
  type JournalTotals,
  type JournalEvent,
  type Document,
  type Issue,
  type LevelImpressionsRead,
  type ProfileSettings
} from '@sema/shared'
import type { DocumentStore } from '../documents/document-store'
import type { JournalStore } from './journal-store'

/**
 * The journal's read service (docs/design/journal-stats.md).
 *
 * Both reads reconstruct from `journal/events.jsonl`; `index.db` is never
 * needed for correctness. The renderer sends only ids, a range, and filters.
 * Practice counts are a read-time attachment (#28); until drills exist the
 * hook returns nothing and every row's slot stays 0.
 */
export interface JournalReaderDeps {
  journal: Pick<JournalStore, 'read'>
  documents: Pick<DocumentStore, 'get'>
  /** The level band reads the profile's current framework, level and dismissal. */
  profiles: { list(): Promise<{ profiles: ProfileSettings[] }> }
  now?: () => Date
  practiceCounts?: (input: {
    profileId: string
    events: readonly JournalEvent[]
  }) => Promise<Record<string, number>>
}

export interface JournalReader {
  list(request: JournalListRequest): Promise<JournalListResult>
  stats(request: { profileId: string; range: JournalListRequest['range'] }): Promise<JournalStats>
  count(request: { profileId: string }): Promise<JournalTotals>
  levelImpressions(request: { profileId: string }): Promise<LevelImpressionsRead>
  resolveSource(request: {
    profileId: string
    documentId: string
    documentVersionId: string
    issueId: string
  }): Promise<JournalSourceResolution>
  topCategories(request: { profileId: string; limit?: number }): Promise<JournalTopCategories>
}

export function createJournalReader(deps: JournalReaderDeps): JournalReader {
  const now = deps.now ?? (() => new Date())

  async function read(profileId: string): Promise<JournalEvent[]> {
    const { events } = await deps.journal.read(profileId)
    return events
  }

  return {
    async list(request) {
      const events = await read(request.profileId)
      const at = now()
      const stats = journalStats(events, request.range, at)
      const practiceCounts =
        (await deps.practiceCounts?.({ profileId: request.profileId, events })) ?? {}

      // The band and the list share one range; the bucket edges are the exact
      // local week/month boundaries the band drew.
      const start = stats.buckets[0] ? new Date(stats.buckets[0].start).getTime() : null
      const end = stats.buckets.at(-1) ? new Date(stats.buckets.at(-1)!.end).getTime() : null
      const rows = journalRows(events, practiceCounts).filter((row) => {
        if (start === null || end === null) return false
        const filed = new Date(row.filedAt).getTime()
        return Number.isFinite(filed) && filed >= start && filed < end
      })

      // `vN` is document order, which the event does not store. Read each
      // source document once; a deleted document leaves the label null and the
      // row keeps its own title/quote/fix/explanation snapshot.
      const versions = new Map<string, Document | null>()
      for (const row of rows) {
        if (versions.has(row.documentId)) continue
        try {
          versions.set(row.documentId, await deps.documents.get(request.profileId, row.documentId))
        } catch {
          versions.set(row.documentId, null)
        }
      }
      const labeled = rows.map((row) => {
        const document = versions.get(row.documentId) ?? null
        const index =
          document?.versions.findIndex((entry) => entry.id === row.documentVersionId) ?? -1
        return { ...row, documentVersionLabel: index >= 0 ? `v${index + 1}` : null }
      })

      const filtered = filterJournalRows(labeled, {
        category: request.category ?? null,
        query: request.query ?? null
      })

      return {
        rows: filtered,
        filteredCount: filtered.length,
        totals: stats.totals,
        range: request.range,
        rangeTotal: stats.rangeTotal,
        rangeExcluded: stats.rangeExcluded
      }
    },

    async stats(request) {
      return journalStats(await read(request.profileId), request.range, now())
    },

    async count(request) {
      return journalCount(await read(request.profileId))
    },

    async levelImpressions(request) {
      const { profiles } = await deps.profiles.list()
      const profile = profiles.find((entry) => entry.id === request.profileId)
      if (!profile) throw new Error('profile-not-found')

      // The band always follows today's framework and level. Another
      // framework's events (after a target change) stay out of the evidence,
      // and a stored `先不改` only hides its own suggestion.
      return readLevelImpressions(
        await read(request.profileId),
        profile.level,
        profile.levelSuggestionDismissal ?? null,
        now()
      )
    },

    async resolveSource(request) {
      let document: Document | null
      try {
        document = await deps.documents.get(request.profileId, request.documentId)
      } catch {
        // A deleted document, or a profile whose file is gone: the row keeps
        // its snapshot and the page says 原文已不可用 · 记录仍保留.
        document = null
      }
      const exact = resolveJournalSource(document, request.documentVersionId, request.issueId)
      // An unchanged re-review replaces the report in place and may drop an
      // issue that was already filed. The journal's issue events for this exact
      // version are then the only remaining copy of that report. Rebuild the
      // view from those snapshots by id; never re-anchor a quote or span.
      if (exact.available || exact.reason !== 'issue-missing') return exact
      const { events } = await deps.journal.read(request.profileId)
      const filed = new Map<string, Issue>()
      for (const event of events) {
        if (
          event.kind === 'issue' &&
          event.documentId === request.documentId &&
          event.documentVersionId === request.documentVersionId &&
          !filed.has(event.issue.id)
        ) {
          filed.set(event.issue.id, event.issue)
        }
      }
      return resolveJournalSource(document, request.documentVersionId, request.issueId, [
        ...filed.values()
      ])
    },

    async topCategories(request) {
      const limit = request.limit ?? 3
      return journalTopCategories(await read(request.profileId), now(), limit)
    }
  }
}
