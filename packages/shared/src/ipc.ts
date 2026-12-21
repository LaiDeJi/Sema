import type { Appearance } from './appearance'
import type {
  ConnectionCatalogRequest,
  ConnectionDraft,
  ConnectionModelsCacheRequest,
  ConnectionView,
  ProbeRequest,
  ProbeResult
} from './connection'
import type {
  Document,
  DocumentCreateDraft,
  DocumentFromTopicDraft,
  DocumentSummary,
  OwnTopicDraft,
  TipTapDocument
} from './documents'
import type { ReviewMode } from './feedback'
import type { DiscussionState } from './discussion'
import type {
  DrillAttempt,
  DrillGenerationState,
  DrillJudgeState,
  DrillLength,
  DrillPreview,
  DrillRoundState,
  DrillScope,
  DrillSession,
  DrillSessionSummary
} from './drills'
import type {
  JournalIssueRow,
  JournalRange,
  JournalSourceResolution,
  JournalStats,
  JournalTopCategories,
  JournalTotals
} from './journal-reads'
import type { JournalExclusionOutcome } from './journal'
import type { LevelImpressionsRead } from './level-impressions'
import type { ProfileDraft, ProfileList, ProfileSettings, ProfileUpdateChanges } from './profile'
import type { RunFailure, RunState } from './run'
import type { SecondOpinionState } from './second-opinion'
import type { ShadowJudgeState } from './shadow'
import type { TopicGenerateRequest, TopicRunState, TopicSurfaceSnapshot } from './topics'
import type { ModelAttemptNoteOutput, ModelText, ModelTextRunState } from './model-text'
import type { TopicDocumentBlock } from './topics'

/**
 * Typed IPC contract. The renderer never touches files, keys, or the network:
 * everything goes through these channels, implemented in the main process.
 */
export const IPC = {
  appInfo: 'app:info',
  connectionGet: 'connection:get',
  connectionProbe: 'connection:probe',
  connectionSave: 'connection:save',
  connectionVerify: 'connection:verify',
  /** Probes a saved connection's models: lazily when its catalog is stale, or forced when asked. */
  connectionEnsureCatalog: 'connection:ensureCatalog',
  /** Saves a fresh `/models` result for the current saved connection. */
  connectionCacheModels: 'connection:cacheModels',
  /** main → renderer; carries the renderer-safe view, never a key. */
  connectionChanged: 'connection:changed',
  profileList: 'profile:list',
  profileCreate: 'profile:create',
  profileSetActive: 'profile:set-active',
  /** The one partial-update channel for the active profile's preferences. */
  profileUpdate: 'profile:update',
  /** Persists the app-wide Appearance choice (ADR-0008) and repaints native chrome. */
  appearanceSet: 'appearance:set',
  logsInfo: 'logs:info',
  logsClear: 'logs:clear',
  logsOpenFolder: 'logs:openFolder',
  documentsList: 'documents:list',
  documentsCreate: 'documents:create',
  /** 自拟题目: a learner-authored topic becomes a practice document (ADR-0011). */
  documentsCreateFromOwnTopic: 'documents:createFromOwnTopic',
  /** #26: idempotent for `(profileId, topic.key)`. */
  documentsOpenOrCreateFromTopic: 'documents:openOrCreateFromTopic',
  documentsGet: 'documents:get',
  documentsSaveWorking: 'documents:save-working',
  feedbackStart: 'feedback:start',
  feedbackCancel: 'feedback:cancel',
  feedbackState: 'feedback:state',
  /** main → renderer; one run's whole renderer-safe state, keyed by run id. */
  feedbackChanged: 'feedback:changed',
  /** 自己写一遍's opt-in judgement; one attempt, one call, writes nothing. */
  improvementShadowJudge: 'improvement:shadowJudge',
  improvementShadowJudgeCancel: 'improvement:shadowJudgeCancel',
  improvementShadowJudgeState: 'improvement:shadowJudgeState',
  /** main → renderer; one judgement run's renderer-safe state, keyed by run id. */
  improvementShadowJudgeChanged: 'improvement:shadowJudgeChanged',
  /** Saved per-issue follow-up; the question is persisted before the call. */
  discussionStart: 'discussion:start',
  discussionCancel: 'discussion:cancel',
  discussionState: 'discussion:state',
  /** main → renderer; one follow-up run's renderer-safe state. */
  discussionChanged: 'discussion:changed',
  journalSeenCounts: 'journal:seenCounts',
  journalList: 'journal:list',
  journalStats: 'journal:stats',
  journalCount: 'journal:count',
  /** The band's level read: first analyses of six essays within 90 days, suggestion, dismissal. */
  journalLevelImpressions: 'journal:levelImpressions',
  journalResolveSource: 'journal:resolveSource',
  journalTopCategories: 'journal:topCategories',
  /** Append-only false-positive decisions; the ledger is never rewritten. */
  journalExclude: 'journal:exclude',
  journalUnexclude: 'journal:unexclude',
  /** main → renderer after either decision, so every count refreshes. */
  journalChanged: 'journal:changed',
  /** One lightweight second-opinion run over an event's stored sentence. */
  journalSecondOpinion: 'journal:secondOpinion',
  journalSecondOpinionCancel: 'journal:secondOpinion:cancel',
  journalSecondOpinionState: 'journal:secondOpinion:state',
  /** main → renderer; one run's renderer-safe state, keyed by run id. */
  journalSecondOpinionChanged: 'journal:secondOpinion:changed',
  drillsPreview: 'drills:preview',
  drillsStart: 'drills:start',
  drillsCancel: 'drills:cancel',
  /** main → renderer; `已准备 n / N`, then ready/empty/failed. */
  drillsChanged: 'drills:changed',
  /** Null when this app session has no generation state for the profile. */
  drillsGenerationState: 'drills:generationState',
  /** The profile's live round (or one addressed by session id), with attempts. */
  drillsRoundState: 'drills:roundState',
  /** Null when this app session has no state for the judge run id. */
  drillsJudgeState: 'drills:judgeState',
  /** main → renderer; every judge state change, including terminal ones. */
  drillsJudgeChanged: 'drills:judgeChanged',
  drillsJudge: 'drills:judge',
  drillsJudgeCancel: 'drills:judgeCancel',
  drillsSkip: 'drills:skip',
  drillsFinish: 'drills:finish',
  drillsAbandon: 'drills:abandon',
  drillsGet: 'drills:get',
  drillsHistory: 'drills:history',
  topicsGenerate: 'topics:generate',
  topicsCancel: 'topics:cancel',
  /** Null when this app session has no topic run state for the profile. */
  topicsState: 'topics:state',
  /** The durable visible batch. */
  topicsSurface: 'topics:surface',
  /** main → renderer; one topic run's renderer-safe state, keyed by run id. */
  topicsChanged: 'topics:changed',
  /** One durable model text per (profile, topic key); explicit generation only. */
  modelTextStart: 'modelText:start',
  modelTextCancel: 'modelText:cancel',
  modelTextState: 'modelText:state',
  /** The stored model for one topic key, or null; opening it never calls a model. */
  modelTextGet: 'modelText:get',
  /** main → renderer; one model-text run's renderer-safe state, keyed by run id. */
  modelTextChanged: 'modelText:changed',
  /** Typing practice's opt-in note; the attempt is renderer session state only. */
  modelTextAttemptNote: 'modelText:attemptNote',
  modelTextAttemptNoteCancel: 'modelText:attemptNoteCancel',
  modelTextAttemptNoteState: 'modelText:attemptNoteState',
  /** main → renderer; one attempt-note run's renderer-safe state, keyed by run id. */
  modelTextAttemptNoteChanged: 'modelText:attemptNoteChanged'
} as const

export type IpcChannel = (typeof IPC)[keyof typeof IPC]

export interface AppInfo {
  version: string
  platform: string
  electron: string
}

/** `connection:verify` result: the fresh view plus what the probe proved. */
export interface ConnectionVerifyResult {
  connection: ConnectionView
  probe: ProbeResult
}

/** `connection:ensureCatalog`: the view plus the probe, if one ran. */
export interface ConnectionCatalogResult {
  connection: ConnectionView
  probe: ProbeResult | null
}

export interface ConnectionApi {
  /** The one app-level connection, or null on first run. Never includes a key. */
  get(): Promise<ConnectionView | null>
  /** `获取模型列表`: a read-only `/models` probe; writes nothing. */
  probe(request: ProbeRequest): Promise<ProbeResult>
  /** Commits the record; the key crosses the bridge only here and on probe. */
  save(draft: ConnectionDraft): Promise<ConnectionView>
  /**
   * Caches a fresh `/models` result for the saved connection. Main verifies the
   * endpoint and key itself; a result for another endpoint is ignored.
   */
  cacheModels(request: ConnectionModelsCacheRequest): Promise<ConnectionView | null>
  /**
   * Ensures the saved record's model catalog: lazily probes with the stored
   * key only when it has no current catalog, or probes and rewrites anyway
   * when a caller forces a refresh on open. A failure changes nothing, so
   * the next form, picker, or open retries.
   */
  ensureCatalog(request?: ConnectionCatalogRequest): Promise<ConnectionCatalogResult | null>
  /** `测试连接` / `重试`: re-probes the saved record and stamps the result. */
  verify(): Promise<ConnectionVerifyResult>
  /** Subscribes to main's `connection:changed`; returns the unsubscribe. */
  onChanged(listener: (connection: ConnectionView) => void): () => void
}

export interface ProfileApi {
  /** Scans the profile directory and reads the persisted active pointer. */
  list(): Promise<ProfileList>
  /** Writes one profile atomically and makes it active. */
  create(draft: ProfileDraft): Promise<ProfileSettings>
  /** Persists the active profile across restarts; returns that profile. */
  setActive(id: string): Promise<ProfileSettings>
  /**
   * Saves the given preferences only, atomically, and returns the merged
   * profile. The language pair and provider data are not writable here.
   */
  update(id: string, changes: ProfileUpdateChanges): Promise<ProfileSettings>
}

/** The app-wide Appearance choice (ADR-0008); profiles carry no appearance. */
export interface AppearanceApi {
  /** Persists the choice and applies it to native window chrome; returns it. */
  set(appearance: Appearance): Promise<Appearance>
}

/** One log family's row in Settings: active + rotated segments on disk. */
export interface LogFileInfo {
  id: 'calls' | 'errors'
  name: string
  /** The rotation limit for one segment, in bytes. */
  maxBytes: number
  /** How many rotated segments this family keeps. */
  rotated: number
  /** Active file plus every rotated segment. */
  totalBytes: number
}

export interface LogsInfo {
  files: LogFileInfo[]
  totalBytes: number
}

/** The global call-log row; logs never belong to one profile. */
export interface LogsApi {
  /** Sizes of the active and rotated segments; zero when nothing is written. */
  info(): Promise<LogsInfo>
  /** Deletes every segment through the log writer, then reports the empty row. */
  clear(): Promise<LogsInfo>
  /** Opens the log folder in the OS file manager, through main. */
  openFolder(): Promise<void>
}

/**
 * Document storage for one profile. Main owns the paths, ids, unit and
 * timestamps; the renderer only sends the draft and the live working JSON.
 */
export interface DocumentsApi {
  /** Scans `profiles/<id>/documents/`, newest first. */
  list(profileId: string): Promise<DocumentSummary[]>
  /** One blank draft at the chosen target; empty title becomes 无标题. */
  create(profileId: string, draft: DocumentCreateDraft): Promise<Document>
  /**
   * `用这篇` (#26): returns the existing practice document for this topic key,
   * otherwise creates exactly one. Main writes the topic block as metadata and
   * starts the TipTap body blank.
   */
  openOrCreateFromTopic(profileId: string, draft: DocumentFromTopicDraft): Promise<Document>
  /** 自拟题目 (ADR-0011): one practice document carrying the learner's topic. */
  createFromOwnTopic(profileId: string, draft: OwnTopicDraft): Promise<Document>
  get(profileId: string, documentId: string): Promise<Document>
  /**
   * Autosave: replaces only `working`, and bumps `updatedAt` only when the
   * draft actually changed (an unchanged autosave is a no-op).
   */
  saveWorking(profileId: string, documentId: string, working: TipTapDocument): Promise<Document>
}

/**
 * One feedback run per document. Main owns the run registry, so a run keeps
 * going across navigation and profile switches; the renderer rehydrates with
 * `state` and follows `onChanged`. A run id is required to cancel, so a late
 * cancel for an older run cannot touch a newer one. Cancel after settle is a
 * no-op that returns the settled state.
 */
export interface FeedbackIdentity {
  profileId: string
  documentId: string
}

export interface FeedbackStartRequest extends FeedbackIdentity {
  /**
   * The explicit mode. Correctness reuses a saved report for unchanged text
   * without a call; improvement always starts from the live original draft.
   */
  mode: ReviewMode
  /**
   * Improvement only: optional learner guidance for a re-run. Any language,
   * trimmed and capped by main. It steers the prompt but never overrides the
   * fidelity requirements, and it is stored on the settled improvement version.
   */
  reason?: string
}

export interface FeedbackCancelRequest extends FeedbackIdentity {
  runId: string
}

export interface FeedbackApi {
  /** Starts the run, or returns the live one for this document unchanged. */
  start(request: FeedbackStartRequest): Promise<RunState>
  cancel(request: FeedbackCancelRequest): Promise<RunState>
  /** Null when this app session has no run state for the document. */
  state(request: FeedbackIdentity): Promise<RunState | null>
  /** Subscribes to every run's state changes; returns the unsubscribe. */
  onChanged(listener: (state: RunState) => void): () => void
}

/**
 * 自己写一遍's opt-in judgement. The attempt exists only in the renderer
 * session; it crosses the bridge for this one call and is never stored. Main
 * reads the profile, document, improvement version, connection, and key.
 */
export interface ShadowJudgeRequest {
  profileId: string
  documentId: string
  /** The complete improvement version the attempt answers. */
  documentVersionId: string
  /** The learner's own version; trimmed and capped by main, never persisted. */
  attempt: string
  /** Renderer-supplied so cancel can address the call before it settles. */
  runId: string
}

export interface ShadowJudgeCancelRequest {
  runId: string
}

export interface ImprovementApi {
  /** One judgement call; settles as judged, cancelled, or failed. */
  shadowJudge(request: ShadowJudgeRequest): Promise<ShadowJudgeState>
  /** Aborts a pending judgement; the attempt stays with the learner. */
  cancelShadowJudge(request: ShadowJudgeCancelRequest): Promise<ShadowJudgeState>
  /** Null when this app session has no state for the run id. */
  shadowJudgeState(runId: string): Promise<ShadowJudgeState | null>
  /** Subscribes to every judgement transition, including terminal ones. */
  onShadowJudgeChanged(listener: (state: ShadowJudgeState) => void): () => void
}

/**
 * One saved follow-up conversation about a reviewed issue. Sending a question
 * appends it atomically before the request; omitting it retries the latest
 * unanswered question, so a retry never duplicates the learner's message.
 */
export interface DiscussionStartRequest {
  profileId: string
  documentId: string
  documentVersionId: string
  issueId: string
  /** A new question; absent or null retries the latest unanswered one. */
  question?: string | null
}

export interface DiscussionStateRequest {
  profileId: string
  documentId: string
  documentVersionId: string
  issueId: string
}

export interface DiscussionCancelRequest extends DiscussionStateRequest {
  runId: string
}

export interface DiscussionApi {
  /** Saves a new question, or retries the last unanswered one, then streams. */
  start(request: DiscussionStartRequest): Promise<DiscussionState>
  cancel(request: DiscussionCancelRequest): Promise<DiscussionState>
  /** Null when this app session has no run state for the issue. */
  state(request: DiscussionStateRequest): Promise<DiscussionState | null>
  /** Subscribes to every follow-up run's state changes; returns the unsubscribe. */
  onChanged(listener: (state: DiscussionState) => void): () => void
}

export interface JournalSeenCountsRequest {
  profileId: string
  documentId: string
  /** The settled version whose issues are asked about. */
  documentVersionId: string
}

/** `见过 N 次`: issue id → count, including the current issue. */
export type JournalSeenCounts = Record<string, number>

export interface JournalListRequest {
  profileId: string
  range: JournalRange
  /** One exact trimmed category string; absent or null means every category. */
  category?: string | null
  /** Free text over quote, fix, category, explanation, and document title. */
  query?: string | null
}

/** One ledger read: rows, the filtered count, and the all-time header totals. */
export interface JournalListResult {
  rows: JournalIssueRow[]
  /** Rows after the category and free-text filters, inside the range. */
  filteredCount: number
  totals: JournalTotals
  range: JournalRange
  /** Non-excluded issues in the range before the list filters. */
  rangeTotal: number
  /** Excluded records in the range. */
  rangeExcluded: number
}

export interface JournalStatsRequest {
  profileId: string
  range: JournalRange
}

export interface JournalCountRequest {
  profileId: string
}

/**
 * The level band's read (#29): main resolves the profile's goal level, then
 * projects the journal's `level` events. Level events never become ledger
 * rows, and this read never writes.
 */
export interface JournalLevelImpressionsRequest {
  profileId: string
}

/** `仍然排除` / `照样标记`: one append-only exclusion with its second opinion. */
export interface JournalExcludeRequest {
  profileId: string
  eventId: string
  outcome: JournalExclusionOutcome
  /** The model's short L1 reason when it disagreed; absent otherwise. */
  reasonL1?: string
}

/** `撤销排除`: one append-only undo; no call, no re-ask. */
export interface JournalUnexcludeRequest {
  profileId: string
  eventId: string
}

/** The decision's result and the new all-time counts (header and rail badge). */
export interface JournalDecisionResult {
  eventId: string
  excluded: boolean
  totals: JournalTotals
}

/** main → renderer after an exclusion/undo; the page keeps its own view state. */
export interface JournalChanged {
  profileId: string
  totals: JournalTotals
}

export interface JournalResolveSourceRequest {
  profileId: string
  documentId: string
  documentVersionId: string
  issueId: string
}

export interface JournalTopCategoriesRequest {
  profileId: string
  /** Defaults to 3; the canonical 8-week read. */
  limit?: number
}

/**
 * The renderer sends only the event id (#25). Main resolves the active profile,
 * loads that event, and keeps the ownership check; no sentence or profile id
 * crosses the bridge.
 */
export interface JournalSecondOpinionRequest {
  eventId: string
}

export interface JournalSecondOpinionCancelRequest extends JournalSecondOpinionRequest {
  runId: string
}

/**
 * The second opinion's run API (#25). The renderer sends only the event id.
 * Main reads the event's stored sentence + span and the active profile's L1;
 * the run never writes a version, document, or event. Cancel after the settle
 * is a no-op.
 */
export interface JournalSecondOpinionApi {
  start(request: JournalSecondOpinionRequest): Promise<SecondOpinionState>
  cancel(request: JournalSecondOpinionCancelRequest): Promise<SecondOpinionState>
  /** Null when this app session has no state for the event. */
  state(request: JournalSecondOpinionRequest): Promise<SecondOpinionState | null>
  /** Subscribes to every second-opinion state change; returns the unsubscribe. */
  onChanged(listener: (state: SecondOpinionState) => void): () => void
}

export interface JournalApi {
  /** Main reads the journal and normalizes quotes; the renderer never aggregates. */
  seenCounts(request: JournalSeenCountsRequest): Promise<JournalSeenCounts>
  /** One range for the band and the list; level events never become rows. */
  list(request: JournalListRequest): Promise<JournalListResult>
  /** Buckets, exact category rows, excluded/total counts, no average. */
  stats(request: JournalStatsRequest): Promise<JournalStats>
  /** All-time non-excluded and excluded issue counts, plus settled reviews. */
  count(request: JournalCountRequest): Promise<JournalTotals>
  /** The first analyses of six essays within 90 days for the goal framework, plus the rule. */
  levelImpressions(request: JournalLevelImpressionsRequest): Promise<LevelImpressionsRead>
  /** The exact version + issue, never a fuzzy match. */
  resolveSource(request: JournalResolveSourceRequest): Promise<JournalSourceResolution>
  /** The canonical 8-week top categories (#23, #24): names + counts only. */
  topCategories(request: JournalTopCategoriesRequest): Promise<JournalTopCategories>
  /** `仍然排除` / `照样标记`: appends an exclusion with the recorded outcome. */
  exclude(request: JournalExcludeRequest): Promise<JournalDecisionResult>
  /** `撤销排除`: appends an undo; no call, no re-ask. */
  unexclude(request: JournalUnexcludeRequest): Promise<JournalDecisionResult>
  /** Subscribes to exclusion/undo counts so the page and rail stay current. */
  onChanged(listener: (change: JournalChanged) => void): () => void
  /** One lightweight second-opinion run; it settles once and writes nothing. */
  secondOpinion: JournalSecondOpinionApi
}

/**
 * 专项练习: the range preview, one generation call, one judging call per
 * answer, and the round record. Main builds the set from the journal, owns both
 * LLM calls, and writes `profiles/<id>/drills/<sessionId>.json`; the renderer
 * sends ids, scope, length, and the answer only. Leaving the surface keeps the
 * round and any in-flight judge alive in main: navigation never cancels, and
 * the narrow reads restore the round and its verdict on return.
 */
export interface DrillPreviewRequest {
  profileId: string
  scope: DrillScope
  length: DrillLength
}

/** Starting is the preview's scope + length; main recomputes the set. */
export type DrillStartRequest = DrillPreviewRequest

export interface DrillCancelRequest {
  profileId: string
  runId: string
}

export interface DrillJudgeRequest {
  profileId: string
  sessionId: string
  /** The round's exercise key; one judging call per answer. */
  sourceEventId: string
  answer: string
  /** Whether `当时的解释` was opened for this exercise. */
  hintUsed: boolean
  /** Renderer-supplied so cancel can address this call before it settles. */
  runId: string
}

export interface DrillJudgeCancelRequest {
  profileId: string
  runId: string
}

export interface DrillSkipRequest {
  profileId: string
  sessionId: string
  sourceEventId: string
  answer: string
  hintUsed: boolean
}

export interface DrillFinishRequest {
  profileId: string
  sessionId: string
}

/** `session` is null when nothing was judged or skipped, so nothing is saved. */
export interface DrillFinishResult {
  session: DrillSession | null
  recorded: number
}

export interface DrillAbandonRequest {
  profileId: string
  sessionId: string
}

export interface DrillGetRequest {
  profileId: string
  sessionId: string
}

/**
 * Without a session id, main returns the profile's active (unfinished) round,
 * most recent first. A named round is returned only if the profile owns it.
 */
export interface DrillRoundStateRequest {
  profileId: string
  sessionId?: string
}

export interface DrillHistoryRequest {
  profileId: string
}

/** Newest first, no pagination in v1 (docs/design/drill-mode.md:115-138). */
export interface DrillHistoryResult {
  sessions: DrillSessionSummary[]
  total: number
}

export interface DrillsApi {
  /** Counts, dedupe rule, capped round length, and the history count. */
  preview(request: DrillPreviewRequest): Promise<DrillPreview>
  /** One generation run; progressive states arrive on `onGenerationChanged`. */
  start(request: DrillStartRequest): Promise<DrillGenerationState>
  /** The only exit from generation; returns the range. */
  cancel(request: DrillCancelRequest): Promise<DrillGenerationState>
  /** Subscribes to every generation state; returns the unsubscribe. */
  onGenerationChanged(listener: (state: DrillGenerationState) => void): () => void
  /** Null when this app session has no generation state for the profile. */
  generationState(profileId: string): Promise<DrillGenerationState | null>
  /** Rehydrates the live round, its attempts, and its in-flight judge run id. */
  roundState(request: DrillRoundStateRequest): Promise<DrillRoundState | null>
  /** One model call per answer; the unchanged sentence never leaves the app. */
  judge(request: DrillJudgeRequest): Promise<DrillJudgeState>
  /** Aborts a pending judging call; the answer stays with the user. */
  cancelJudge(request: DrillJudgeCancelRequest): Promise<void>
  /** Retains running and terminal states for app-session rehydration. */
  judgeState(runId: string): Promise<DrillJudgeState | null>
  /** Subscribes to every judge transition, including terminal ones. */
  onJudgeChanged(listener: (state: DrillJudgeState) => void): () => void
  /** Records a skip and reveals the explanation + reference. */
  skip(request: DrillSkipRequest): Promise<DrillAttempt>
  /** Atomic session write; resolves with null when nothing was recorded. */
  finish(request: DrillFinishRequest): Promise<DrillFinishResult>
  /** Drops an unrecorded round without writing anything. */
  abandon(request: DrillAbandonRequest): Promise<void>
  /** Reads one stored round; #28 renders it read-only. */
  get(request: DrillGetRequest): Promise<DrillSession>
  history(request: DrillHistoryRequest): Promise<DrillHistoryResult>
}

/** Shape exposed on window.sema by the preload bridge. */
export interface SemaApi {
  appInfo(): Promise<AppInfo>
  connection: ConnectionApi
  profiles: ProfileApi
  appearance: AppearanceApi
  logs: LogsApi
  documents: DocumentsApi
  feedback: FeedbackApi
  improvement: ImprovementApi
  discussion: DiscussionApi
  journal: JournalApi
  drills: DrillsApi
  topics: TopicsApi
  modelText: ModelTextApi
}

/**
 * Topic generation (docs/design/topics.md). The renderer sends only ids,
 * options, the replacement row, and the current batch's keys; main reads the
 * profile, the journal's 8-week top categories, used topic keys, builds the
 * prompt, and owns the latest visible batch.
 */
export interface TopicsCancelRequest {
  profileId: string
  runId: string
}

export interface TopicsStateRequest {
  profileId: string
}

export interface TopicsApi {
  /** Starts a batch, or returns the live one for this profile unchanged. */
  generate(request: TopicGenerateRequest): Promise<TopicRunState>
  /** Leaving 选题 cancels an in-flight run; a late cancel is a no-op. */
  cancel(request: TopicsCancelRequest): Promise<TopicRunState>
  /** Null when this app session has no topic run state for the profile. */
  state(request: TopicsStateRequest): Promise<TopicRunState | null>
  /** The durable visible batch. */
  surface(request: TopicsStateRequest): Promise<TopicSurfaceSnapshot>
  /** Subscribes to every topic run's state changes; returns the unsubscribe. */
  onChanged(listener: (state: TopicRunState) => void): () => void
}

/**
 * A topic's durable model text (ADR-0011). The renderer sends the topic
 * snapshot (a document's stored topic block, or a Topics candidate converted
 * to one) plus ids; main reads the profile and connection, builds the prompt,
 * owns the run, and stores the settled model atomically. One live run per
 * `(profileId, topic.key)`; a settled run replaces the stored model one-way.
 */
export interface ModelTextTopicInput {
  /** The topic snapshot the model must fulfil; fenced as task data in main. */
  topic: TopicDocumentBlock
  /** The topic's practice target, used as the model's length aim and guard. */
  targetWords: number
}

export interface ModelTextStartRequest extends ModelTextTopicInput {
  profileId: string
  /**
   * Optional guidance for this generation. Any language, trimmed and capped
   * by main to 200 characters; honored only within the topic requirements.
   */
  guidance?: string
}

export interface ModelTextIdentity {
  profileId: string
  topicKey: string
}

export interface ModelTextCancelRequest extends ModelTextIdentity {
  runId: string
}

export interface ModelTextGetRequest {
  profileId: string
  /** A stored topic block (`meta.topic`) or a candidate carried by Topics. */
  topic: TopicDocumentBlock
}

export interface ModelTextApi {
  /** Starts generation, or returns the live run for this topic unchanged. */
  start(request: ModelTextStartRequest): Promise<ModelTextRunState>
  cancel(request: ModelTextCancelRequest): Promise<ModelTextRunState>
  /** Null when this app session has no run state for the topic. */
  state(request: ModelTextIdentity): Promise<ModelTextRunState | null>
  /** The durable stored model for the topic, or null when none exists yet. */
  get(request: ModelTextGetRequest): Promise<ModelText | null>
  /** Subscribes to every model-text run's state changes; returns the unsubscribe. */
  onChanged(listener: (state: ModelTextRunState) => void): () => void
  /** Typing practice's one short L1 note; writes nothing anywhere. */
  attemptNote(request: ModelTextAttemptNoteRequest): Promise<ModelTextAttemptNoteState>
  cancelAttemptNote(request: ModelTextAttemptNoteCancelRequest): Promise<ModelTextAttemptNoteState>
  /** Null when this app session has no state for the run id. */
  attemptNoteState(runId: string): Promise<ModelTextAttemptNoteState | null>
  /** Subscribes to every attempt-note transition, including terminal ones. */
  onAttemptNoteChanged(listener: (state: ModelTextAttemptNoteState) => void): () => void
}

/** The typing practice's opt-in note over a stored model text. */
export interface ModelTextAttemptNoteRequest {
  profileId: string
  /** The stored model's topic key; main resolves the stored model text. */
  topicKey: string
  /** The learner's typed reproduction; session state only, never persisted. */
  attempt: string
  /** Renderer-supplied so cancel can address the call before it settles. */
  runId: string
}

export interface ModelTextAttemptNoteCancelRequest {
  runId: string
}

export const MODEL_ATTEMPT_NOTE_STATUSES = ['running', 'noted', 'cancelled', 'failed'] as const
export type ModelTextAttemptNoteStatus = (typeof MODEL_ATTEMPT_NOTE_STATUSES)[number]

/** The renderer-safe attempt-note run; it carries no attempt or prompt text. */
export interface ModelTextAttemptNoteState {
  runId: string
  profileId: string
  topicKey: string
  status: ModelTextAttemptNoteStatus
  slow: boolean
  note: ModelAttemptNoteOutput | null
  failure: RunFailure | null
}
