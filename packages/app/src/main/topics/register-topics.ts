import { BrowserWindow, ipcMain } from 'electron'
import { randomUUID } from 'node:crypto'
import {
  IPC,
  TopicGenerateRequestSchema,
  TopicUndoRequestSchema,
  replaceTopicCandidate,
  sameTopicRefinement,
  topicBasisMatchesSettings,
  type ConnectionView,
  type DocumentSummary,
  type ProfileSettings,
  type TopicBatch,
  type TopicGenerateRequest,
  type TopicRunState,
  type TopicSurfaceSnapshot
} from '@sema/shared'
import type { ConnectionStore } from '../connection/connections-store'
import type { SecretStore } from '../connection/save'
import type { DocumentStore } from '../documents/document-store'
import type { JournalReader } from '../journal/journal-reader'
import type { LogWriter } from '../logging/log-writer'
import type { ProfileStore } from '../profile/profile-store'
import { objectBody, requiredId } from '../ipc-args'
import { createRunVerifier } from '../llm/verification'
import { observeRun } from '../runs/activity'
import { finalizeTopicBatch, prepareTopicBatch, type PreparedTopicBatch } from './batch'
import type { TopicBatchStore } from './batch-store'
import { createTopicsProvider, type TopicsProvider } from './provider'
import { createTopicRunController, type TopicRunSnapshot } from './run-controller'

/**
 * Wires topic generation to typed IPC (docs/design/topics.md,
 * docs/design/llm-call-states.md:214-222).
 *
 * The renderer sends only ids, options, the replacement row, and the current
 * batch's keys. Main reads the profile, the connection record and key, the
 * journal's canonical 8-week top categories, and the used topic keys on
 * practice documents; it builds the prompt, owns every identity field, and
 * persists only the visible batch it authored.
 */
export interface TopicsIpcDeps {
  connectionStore: ConnectionStore
  secretStore: SecretStore
  profileStore: ProfileStore
  documentStore: DocumentStore
  journalReader: Pick<JournalReader, 'topCategories'>
  logWriter: LogWriter
  batchStore: TopicBatchStore
  broadcastConnection: (view: ConnectionView) => void
}

interface RegisteredTopicSnapshot extends TopicRunSnapshot {
  prepared: PreparedTopicBatch
  provider: TopicsProvider
  /** A settings invalidation after this point must discard the settle. */
  epoch: number
}

interface UsedTopics {
  keys: string[]
  titles: string[]
  prompts: string[]
}

/** Recent title list bound; the duplicate filter still sees every prompt. */
const AVOID_TITLE_LIMIT = 12

function usedTopics(documents: readonly DocumentSummary[]): UsedTopics {
  const seen = new Set<string>()
  const used: UsedTopics = { keys: [], titles: [], prompts: [] }
  for (const document of documents) {
    if (document.meta.kind !== 'practice') continue
    const topic = document.meta.topic
    if (!topic || seen.has(topic.key)) continue
    seen.add(topic.key)
    used.keys.push(topic.key)
    if (used.titles.length < AVOID_TITLE_LIMIT) used.titles.push(topic.title)
    used.prompts.push(topic.prompt)
  }
  return used
}

function sendTopicState(state: TopicRunState): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.topicsChanged, state)
  }
}

export interface TopicsIpc {
  /**
   * Drops a saved batch once a topic-relevant profile setting changes. A live
   * run is never aborted here: it keeps its immutable snapshot and settles
   * once, while the bumped epoch stops that stale settle from being written.
   * Pass `resetRun = true` only for a deliberate invalidation (e.g. undo).
   */
  syncProfile(profile: ProfileSettings, resetRun?: boolean): Promise<void>
}

export function registerTopicsIpc(deps: TopicsIpcDeps): TopicsIpc {
  /** profileId → the one visible batch; main is its only writer. */
  const visible = new Map<string, TopicBatch>()
  /** Same app session only: the one-step `上一批` undo target. */
  const previous = new Map<string, TopicBatch>()
  /** One in-flight/resolved cache read per profile, shared by concurrent callers. */
  const loading = new Map<string, Promise<void>>()
  /** False only while a visible batch exists solely in memory. */
  const durable = new Map<string, boolean>()
  /** Incremented whenever saved topics are invalidated; stale settles lose. */
  const epochs = new Map<string, number>()

  function epoch(profileId: string): number {
    return epochs.get(profileId) ?? 0
  }

  function surfaceFor(profileId: string): TopicSurfaceSnapshot {
    return {
      batch: visible.get(profileId) ?? null,
      previousBatch: previous.get(profileId) ?? null,
      cacheSaved: durable.get(profileId) ?? true
    }
  }

  /** Every broadcast carries main's authoritative visible/previous pair. */
  function broadcastRun(state: TopicRunState): void {
    sendTopicState({ ...state, surface: surfaceFor(state.profileId) })
  }

  function ensureLoaded(profileId: string): Promise<void> {
    const pending = loading.get(profileId)
    if (pending) return pending
    const load = deps.batchStore.load(profileId).then((batch) => {
      if (batch) {
        visible.set(profileId, batch)
        durable.set(profileId, true)
      }
    })
    loading.set(profileId, load)
    return load
  }

  /**
   * Invalidates the visible surface and the durable cache file. With
   * `resetRun = false` (syncProfile's default) a live run is left running and
   * its settle is discarded by the epoch guard in `onSettled`; `true` is kept
   * for deliberate invalidations that must also drop the run.
   */
  async function forget(profileId: string, resetRun = true): Promise<void> {
    epochs.set(profileId, epoch(profileId) + 1)
    visible.delete(profileId)
    previous.delete(profileId)
    durable.delete(profileId)
    if (resetRun) controller.reset({ profileId })
    try {
      await deps.batchStore.clear(profileId)
    } catch (error) {
      console.warn('[sema] stale topic batch file was not removed', error)
    }
  }

  async function syncProfile(profile: ProfileSettings, resetRun = false): Promise<void> {
    await ensureLoaded(profile.id)
    const batch = visible.get(profile.id)
    if (!batch) {
      previous.delete(profile.id)
      return
    }
    if (topicBasisMatchesSettings(batch.basis, profile)) return
    await forget(profile.id, resetRun)
  }

  async function profileFor(profileId: string): Promise<ProfileSettings> {
    const { profiles } = await deps.profileStore.list()
    const profile = profiles.find((entry) => entry.id === profileId)
    if (!profile) throw new Error('profile-not-found')
    return profile
  }

  async function currentSurface(profileId: string): Promise<TopicSurfaceSnapshot> {
    const profile = await profileFor(profileId)
    // Re-check on every read: a stale settle may have finished after an
    // invalidation, and the surface must report the cleared batch.
    await syncProfile(profile)
    return surfaceFor(profileId)
  }

  const applyVerification = createRunVerifier({
    connectionStore: deps.connectionStore,
    secretStore: deps.secretStore,
    broadcastConnection: deps.broadcastConnection
  })

  const controller = createTopicRunController<RegisteredTopicSnapshot>({
    loadSnapshot: async (request): Promise<RegisteredTopicSnapshot> => {
      const profile = await profileFor(request.profileId)
      await syncProfile(profile, false)
      const baseBatch = visible.get(request.profileId) ?? null
      if (request.count === 1 && (!baseBatch || request.replaceIndex === undefined)) {
        throw new Error('topic-batch-missing')
      }

      const { connection } = await deps.connectionStore.load()
      if (!connection) throw new Error('connection-missing')

      // Snapshot the record and key once: an in-flight run is never retargeted.
      const apiKey = await deps.secretStore.read(connection.credentialId)
      const top = await deps.journalReader.topCategories({
        profileId: request.profileId,
        limit: 3
      })
      const documents = await deps.documentStore.list(request.profileId)
      const used = usedTopics(documents)
      const currentPrompts = request.excludeCurrentKeys
        .map((key) => baseBatch?.candidates.find((candidate) => candidate.key === key)?.prompt)
        .filter((prompt): prompt is string => typeof prompt === 'string')

      const prepared = prepareTopicBatch({
        profile,
        topCategories: top.categories,
        usedTopicKeys: used.keys,
        usedTopicTitles: used.titles,
        usedTopicPrompts: used.prompts,
        currentKeys: request.excludeCurrentKeys,
        currentPrompts,
        request,
        now: new Date().toISOString(),
        newBatchId: () => randomUUID(),
        newCandidateKey: () => randomUUID()
      })

      return {
        profileId: request.profileId,
        request,
        modelId: connection.modelId,
        apiKey,
        connectionId: connection.credentialId,
        endpointHost: new URL(connection.resolvedBaseUrl ?? connection.baseUrl).host,
        baseUrl: connection.baseUrl,
        prepared,
        epoch: epoch(request.profileId),
        provider: createTopicsProvider({
          name: connection.name,
          baseUrl: connection.baseUrl,
          resolvedBaseUrl: connection.resolvedBaseUrl,
          modelId: connection.modelId,
          apiKey,
          runSessionId: randomUUID(),
          ...(connection.headers !== undefined ? { headers: connection.headers } : {}),
          ...(connection.requestBody !== undefined ? { requestBody: connection.requestBody } : {}),
          ...(connection.providerOptions !== undefined
            ? { providerOptions: connection.providerOptions }
            : {}),
          ...(connection.quirks !== undefined ? { quirks: connection.quirks } : {})
        })
      }
    },

    generate: async (snapshot, input) => {
      const output = await snapshot.provider.generate({
        system: snapshot.prepared.prompt.system,
        prompt: snapshot.prepared.prompt.prompt,
        signal: input.signal,
        onBytes: input.onBytes,
        onFinishReason: input.onFinishReason
      })
      return finalizeTopicBatch(snapshot.prepared, output)
    },

    onSettled: async (snapshot, batch) => {
      // A settings change after start bumps the epoch without touching the
      // run, so this guard drops the stale settle: nothing is written and the
      // controller reports `cacheSaved: false`. TopicRunState already carries
      // both fields we need — `batch` keeps the provider's result for review
      // while `surface` (broadcast by `onChanged`) is the cleared authoritative
      // visible/previous pair — so no schema change or weakening is needed.
      if (snapshot.epoch !== epoch(snapshot.profileId)) return false
      await ensureLoaded(snapshot.profileId)
      const current = visible.get(snapshot.profileId)
      let next: TopicBatch
      if (snapshot.request.count === 1) {
        const replacement = batch.candidates[0]
        if (!current || snapshot.request.replaceIndex === undefined || !replacement) return false
        next = replaceTopicCandidate(current, snapshot.request.replaceIndex, replacement)
      } else {
        if (current && sameTopicRefinement(current.basis.refinement, batch.basis.refinement)) {
          previous.set(snapshot.profileId, current)
        } else {
          previous.delete(snapshot.profileId)
        }
        next = batch
      }
      visible.set(snapshot.profileId, next)
      try {
        await deps.batchStore.save(snapshot.profileId, next)
        durable.set(snapshot.profileId, true)
        return true
      } catch (error) {
        console.warn('[sema] topic batch was not saved', error)
        durable.set(snapshot.profileId, false)
        return false
      }
    },

    log: async (record) => {
      await deps.logWriter.writeCall(record)
      if (record.failureKind !== null) await deps.logWriter.writeError(record)
    },

    applyVerification,
    onChanged: (state) => observeRun('topics', state, broadcastRun)
  })

  ipcMain.handle(IPC.topicsGenerate, async (_event, raw: unknown): Promise<TopicRunState> => {
    const request: TopicGenerateRequest = TopicGenerateRequestSchema.parse(raw)
    // A missing connection is blocked, not a failure: no request leaves and the
    // surface keeps whatever batch it has.
    const { connection } = await deps.connectionStore.load()
    if (!connection) throw new Error('connection-missing')
    return controller.start(request)
  })

  ipcMain.handle(IPC.topicsCancel, async (_event, raw: unknown): Promise<TopicRunState> => {
    const { profileId, runId } = objectBody(raw, 'topics-request-invalid')
    return controller.cancel({
      profileId: requiredId(profileId, 'profile-id-invalid'),
      runId: requiredId(runId, 'run-id-invalid')
    })
  })

  ipcMain.handle(IPC.topicsState, (_event, raw: unknown): TopicRunState | null => {
    const { profileId } = objectBody(raw, 'topics-request-invalid')
    return controller.state({ profileId: requiredId(profileId, 'profile-id-invalid') })
  })

  ipcMain.handle(IPC.topicsSurface, async (_event, raw: unknown): Promise<TopicSurfaceSnapshot> => {
    const { profileId } = objectBody(raw, 'topics-request-invalid')
    return currentSurface(requiredId(profileId, 'profile-id-invalid'))
  })

  ipcMain.handle(IPC.topicsUndo, async (_event, raw: unknown): Promise<TopicSurfaceSnapshot> => {
    const { profileId, expectedVisibleBatchId } = TopicUndoRequestSchema.parse(raw)
    const profile = await profileFor(profileId)
    // Undo is a deliberate user action: a settings mismatch here may drop a run.
    await syncProfile(profile, true)
    await ensureLoaded(profileId)
    const current = visible.get(profileId)
    const restored = previous.get(profileId)
    if (!current || !restored || current.id !== expectedVisibleBatchId) {
      return surfaceFor(profileId)
    }

    try {
      await deps.batchStore.save(profileId, restored)
    } catch (error) {
      console.warn('[sema] restored topic batch was not saved', error)
      return surfaceFor(profileId)
    }
    visible.set(profileId, restored)
    previous.delete(profileId)
    durable.set(profileId, true)
    controller.reset({ profileId })
    return { batch: restored, previousBatch: null, cacheSaved: true }
  })

  return { syncProfile }
}
