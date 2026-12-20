import { z } from 'zod'
import type { JournalEvent } from './journal'
import { visibleJournalEvents } from './journal-reads'
import { FRAMEWORK_IDS, LevelRefSchema, frameworkById, type FrameworkId } from './levels'

/**
 * Level impressions and the raise-only, one-step suggestion
 * (docs/design/journal-stats.md §Level impressions). Every settled review
 * files one framework-qualified `level` event; this module is the read-only
 * projection and the threshold rule. The profile's one stored level is its
 * goal level — the level the learner wants to write at — and an estimate is
 * only evidence of where an essay currently reads. The band's evidence is
 * each essay's FIRST settled analysis: improvement loops re-review the same
 * document, and later estimates would skew the band toward the improved
 * draft. Re-reviews stay in the append-only journal and on the studio
 * report; only this projection dedupes. Nothing here writes a profile, and
 * an estimate never moves the goal level on its own.
 */

/** The band read looks at the first analyses of the last six essays inside 90 days. */
export const LEVEL_IMPRESSION_EVIDENCE_SIZE = 6
export const LEVEL_IMPRESSION_WINDOW_DAYS = 90
/** Five of the six must agree on one band above the goal level. */
export const LEVEL_IMPRESSION_AGREEMENT = 5
/** A suggestion needs the six to cover at least two weeks of real history. */
export const LEVEL_IMPRESSION_MIN_SPAN_DAYS = 14

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * `先不改`: suppresses the same `{ framework, level }` suggestion until five
 * further essays' first analyses arrive. Stored on the profile and written
 * through the one `profile:update` channel; `null` there clears it for
 * `重新查看`.
 */
export const LevelSuggestionDismissalSchema = z.object({
  at: z.iso.datetime(),
  framework: z.enum(FRAMEWORK_IDS),
  level: z.string().min(1)
})
export type LevelSuggestionDismissal = z.infer<typeof LevelSuggestionDismissalSchema>

/** One essay's first settled analysis, framework-qualified; never a bare level. */
export const LevelImpressionSchema = z.object({
  /** The earliest `level` journal event for the document; the band only reads it. */
  eventId: z.string().min(1),
  /** `filedAt`: when the first analysis settled. */
  at: z.iso.datetime(),
  framework: z.enum(FRAMEWORK_IDS),
  level: z.string().min(1)
})
export type LevelImpression = z.infer<typeof LevelImpressionSchema>

/**
 * The rule's answer. `evidenceLevel` is what at least five of the six said,
 * above the goal level; `suggestedLevel` is the next band up — always
 * exactly one step up, never down.
 */
export const LevelSuggestionSchema = z.object({
  framework: z.enum(FRAMEWORK_IDS),
  evidenceLevel: z.string().min(1),
  suggestedLevel: z.string().min(1),
  /** How many of the last six point at `evidenceLevel` (5 or 6). */
  count: z.number().int().min(LEVEL_IMPRESSION_AGREEMENT).max(LEVEL_IMPRESSION_EVIDENCE_SIZE),
  /** Whole days between the oldest and newest of the six. */
  spanDays: z.number().int().min(LEVEL_IMPRESSION_MIN_SPAN_DAYS)
})
export type LevelSuggestion = z.infer<typeof LevelSuggestionSchema>

/** `journal:levelImpressions`: the band read, suggestion, and dismissal state. */
export const LevelImpressionsReadSchema = z.object({
  framework: z.enum(FRAMEWORK_IDS),
  goalLevel: LevelRefSchema,
  /** Newest first, at most six, one per essay, the goal framework and the 90-day window only. */
  impressions: z.array(LevelImpressionSchema).max(LEVEL_IMPRESSION_EVIDENCE_SIZE),
  /** `再积累 N 篇`: further first analyses needed to reach six. */
  remaining: z.number().int().min(0).max(LEVEL_IMPRESSION_EVIDENCE_SIZE),
  /** Null while dismissed, as well as when the thresholds do not fire. */
  suggestion: LevelSuggestionSchema.nullable(),
  dismissal: LevelSuggestionDismissalSchema.nullable(),
  /** True when the stored dismissal is what hides today's suggestion. */
  dismissed: z.boolean()
})
export type LevelImpressionsRead = z.infer<typeof LevelImpressionsReadSchema>

function parseTime(value: string): number | null {
  const time = new Date(value).getTime()
  return Number.isFinite(time) ? time : null
}

/**
 * Local calendar day as a whole number. The 14-day span is a calendar span, not
 * a 336-hour stopwatch: a DST change between the oldest and newest impression
 * must not turn 14 calendar days into 13.
 */
function localDayNumber(value: string): number | null {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS
}

/**
 * The latest `size` impressions for the profile's framework inside the window,
 * newest first. Another framework's events (for example after a target change)
 * never enter the evidence. A missing or malformed timestamp is skipped.
 */
function recentImpressions(
  impressions: readonly LevelImpression[],
  framework: FrameworkId,
  now: Date,
  size = LEVEL_IMPRESSION_EVIDENCE_SIZE
): LevelImpression[] {
  const nowMs = now.getTime()
  const earliest = nowMs - LEVEL_IMPRESSION_WINDOW_DAYS * DAY_MS

  return impressions
    .filter((impression) => impression.framework === framework)
    .map((impression) => ({ impression, time: parseTime(impression.at) }))
    .filter(
      (entry): entry is { impression: LevelImpression; time: number } =>
        entry.time !== null && entry.time <= nowMs && entry.time >= earliest
    )
    .sort(
      (left, right) =>
        right.time - left.time || right.impression.eventId.localeCompare(left.impression.eventId)
    )
    .slice(0, size)
    .map((entry) => entry.impression)
}

/**
 * The pure suggestion rule (#29, docs/design/journal-stats.md §Level impressions):
 * the last six framework-qualified impressions within 90 days; at least five of
 * them pointing at one band above the profile's goal level; and the six
 * spanning at least 14 days. Estimates at or below the goal level still show
 * as band evidence but never produce a suggestion. The answer moves exactly
 * one step up, even when the estimates point farther. Anything else returns
 * null.
 */
export function suggestLevel(
  impressions: readonly LevelImpression[],
  goalLevel: { framework: FrameworkId; level: string },
  now: Date
): LevelSuggestion | null {
  const framework = frameworkById(goalLevel.framework)
  const evidence = recentImpressions(impressions, goalLevel.framework, now)
  if (evidence.length < LEVEL_IMPRESSION_EVIDENCE_SIZE) return null

  const goalIndex = framework.levels.findIndex((level) => level.code === goalLevel.level)
  if (goalIndex < 0) return null

  const counts = new Map<string, number>()
  for (const entry of evidence) {
    const entryIndex = framework.levels.findIndex((level) => level.code === entry.level)
    // Raise only: estimates at or below the goal level are evidence, not a suggestion.
    if (entryIndex <= goalIndex) continue
    counts.set(entry.level, (counts.get(entry.level) ?? 0) + 1)
  }

  const agreed = [...counts.entries()]
    .filter(([, count]) => count >= LEVEL_IMPRESSION_AGREEMENT)
    .sort((left, right) => right[1] - left[1])[0]
  if (!agreed) return null
  const [evidenceLevel, count] = agreed

  const newest = localDayNumber(evidence[0]!.at)
  const oldest = localDayNumber(evidence[evidence.length - 1]!.at)
  if (newest === null || oldest === null) return null
  const spanDays = newest - oldest
  if (spanDays < LEVEL_IMPRESSION_MIN_SPAN_DAYS) return null

  // Exactly one step up toward the evidence, even when it is several bands away.
  const step = framework.levels[goalIndex + 1]
  if (!step) return null

  return {
    framework: goalLevel.framework,
    evidenceLevel,
    suggestedLevel: step.code,
    count,
    spanDays
  }
}

type LevelJournalEvent = Extract<JournalEvent, { kind: 'level' }>

function impressionFor(event: LevelJournalEvent): LevelImpression {
  return {
    eventId: event.id,
    at: event.filedAt,
    framework: event.framework,
    level: event.level
  }
}

interface FirstLevelEvent {
  event: LevelJournalEvent
  time: number
}

function byTimeThenId(left: FirstLevelEvent, right: FirstLevelEvent): number {
  return left.time - right.time || left.event.id.localeCompare(right.event.id)
}

/**
 * One essay contributes one impression: its earliest visible `level` event,
 * ordered by `filedAt` then id. Re-reviews of a later version never add
 * evidence, and a review retraction has already removed its targets from the
 * visible stream, so the essay's next valid analysis becomes the first. A
 * malformed timestamp cannot be placed in time and is skipped here, as it is by
 * the window filter anyway, so it cannot shadow a valid first analysis. Dedupe
 * is per document and runs before the framework filter, so a later re-review
 * under a changed target does not replace the essay's first analysis.
 */
function firstLevelEventPerDocument(events: readonly JournalEvent[]): LevelJournalEvent[] {
  const first = new Map<string, FirstLevelEvent>()
  for (const event of events) {
    if (event.kind !== 'level') continue
    const time = parseTime(event.filedAt)
    if (time === null) continue
    const candidate = { event, time }
    const current = first.get(event.documentId)
    if (current === undefined || byTimeThenId(candidate, current) < 0) {
      first.set(event.documentId, candidate)
    }
  }
  return [...first.values()].sort(byTimeThenId).map((entry) => entry.event)
}

/**
 * The band read and its suggestion state. Impressions are read-only evidence:
 * the projection never writes, reorders, or rewrites a journal event, so an
 * applied or undone goal level leaves the history untouched. Only each essay's first
 * settled analysis enters the band, so re-reviewing an improved draft does not
 * compound its evidence.
 *
 * `先不改` hides only the same suggestion, and only until five further essays'
 * first analyses for this framework arrive after `at`. `重新查看` clears the
 * dismissal through `profile:update`, which is handled before this read runs.
 */
export function levelImpressions(
  events: readonly JournalEvent[],
  goalLevel: { framework: FrameworkId; level: string },
  dismissal: LevelSuggestionDismissal | null,
  now: Date
): LevelImpressionsRead {
  const visible = visibleJournalEvents(events)
  const firstPerDocument = firstLevelEventPerDocument(visible)
  const impressions = recentImpressions(
    firstPerDocument.map(impressionFor),
    goalLevel.framework,
    now
  )

  const candidate = suggestLevel(impressions, goalLevel, now)
  let dismissed = false
  if (candidate !== null && dismissal !== null) {
    const dismissalTime = parseTime(dismissal.at)
    const matches =
      dismissal.framework === candidate.framework && dismissal.level === candidate.suggestedLevel
    if (matches && dismissalTime !== null) {
      const newer = firstPerDocument.filter(
        (event) =>
          event.framework === goalLevel.framework && (parseTime(event.filedAt) ?? 0) > dismissalTime
      ).length
      dismissed = newer < 5
    }
  }

  return {
    framework: goalLevel.framework,
    goalLevel: { framework: goalLevel.framework, level: goalLevel.level },
    impressions,
    remaining: Math.max(0, LEVEL_IMPRESSION_EVIDENCE_SIZE - impressions.length),
    suggestion: dismissed ? null : candidate,
    dismissal,
    dismissed
  }
}
