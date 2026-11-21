import { BrowserWindow, ipcMain } from 'electron'
import { randomUUID } from 'node:crypto'
import {
  IPC,
  TopicGenerateRequestSchema,
  type ConnectionView,
  type DocumentSummary,
  type TopicCandidate,
  type TopicGenerateRequest,
  type TopicRunState
} from '@sema/shared'
import type { ConnectionStore } from '../connection/connections-store'
import type { SecretStore } from '../connection/save'
import type { DocumentStore } from '../documents/document-store'
import type { JournalReader } from '../journal/journal-reader'
import type { LogWriter } from '../logging/log-writer'
import type { ProfileStore } from '../profile/profile-store'
import { createRunVerifier } from '../llm/verification'
import { finalizeTopicBatch, prepareTopicBatch, type PreparedTopicBatch } from './batch'
import { createTopicsProvider, type TopicsProvider } from './provider'
import { createTopicRunController, type TopicRunSnapshot } from './run-controller'

/**
 * Wires topic generation to typed IPC (docs/design/topics.md,
 * docs/design/llm-call-states.md:214-222).
 *
 * The renderer sends only ids, options, and the current batch's keys. Main
 * reads the profile, the connection record and key, the journal's canonical
 * 8-week top categories, and the used topic keys on practice documents; it
 * builds the prompt and owns every identity field. Nothing is persisted.
 */
export interface TopicsIpcDeps {
  connectionStore: ConnectionStore
  secretStore: SecretStore
  profileStore: ProfileStore
  documentStore: DocumentStore
  journalReader: Pick<JournalReader, 'topCategories'>
  logWriter: LogWriter
  broadcastConnection: (view: ConnectionView) => void
}

interface RegisteredTopicSnapshot extends TopicRunSnapshot {
  prepared: PreparedTopicBatch
  provider: TopicsProvider
}

interface UsedTopics {
  keys: string[]
  titles: string[]
  prompts: string[]
}

/** Recent title list bound; the duplicate filter still sees every prompt. */
const AVOID_TITLE_LIMIT = 12
/** One app session's emitted candidates; current-key prompts are resolved here. */
const EMITTED_LIMIT = 200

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

function requiredId(value: unknown, code: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new Error(code)
  return value
}

function broadcastRun(state: TopicRunState): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.topicsChanged, state)
  }
}

export function registerTopicsIpc(deps: TopicsIpcDeps): void {
  /** profileId → every candidate emitted this app session, by stable key. */
  const emitted = new Map<string, Map<string, TopicCandidate>>()

  function remember(profileId: string, candidates: readonly TopicCandidate[]): void {
    const cache = emitted.get(profileId) ?? new Map<string, TopicCandidate>()
    for (const candidate of candidates) {
      cache.delete(candidate.key)
      cache.set(candidate.key, candidate)
    }
    while (cache.size > EMITTED_LIMIT) {
      const oldest = cache.keys().next().value
      if (oldest === undefined) break
      cache.delete(oldest)
    }
    emitted.set(profileId, cache)
  }

  const applyVerification = createRunVerifier({
    connectionStore: deps.connectionStore,
    secretStore: deps.secretStore,
    broadcastConnection: deps.broadcastConnection
  })

  const controller = createTopicRunController<RegisteredTopicSnapshot>({
    loadSnapshot: async (request): Promise<RegisteredTopicSnapshot> => {
      const { profiles } = await deps.profileStore.list()
      const profile = profiles.find((entry) => entry.id === request.profileId)
      if (!profile) throw new Error('profile-not-found')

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
      const cache = emitted.get(request.profileId)
      const currentPrompts = request.excludeCurrentKeys
        .map((key) => cache?.get(key)?.prompt)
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
        provider: createTopicsProvider({
          name: connection.name,
          baseUrl: connection.baseUrl,
          resolvedBaseUrl: connection.resolvedBaseUrl,
          modelId: connection.modelId,
          apiKey,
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
        onBytes: input.onBytes
      })
      const batch = finalizeTopicBatch(snapshot.prepared, output)
      if (batch) remember(snapshot.profileId, batch.candidates)
      return batch
    },

    log: async (record) => {
      await deps.logWriter.writeCall(record)
      if (record.failureKind !== null) await deps.logWriter.writeError(record)
    },

    applyVerification,
    onChanged: broadcastRun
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
    if (typeof raw !== 'object' || raw === null) throw new Error('topics-request-invalid')
    const { profileId, runId } = raw as { profileId?: unknown; runId?: unknown }
    return controller.cancel({
      profileId: requiredId(profileId, 'profile-id-invalid'),
      runId: requiredId(runId, 'run-id-invalid')
    })
  })

  ipcMain.handle(IPC.topicsState, (_event, raw: unknown): TopicRunState | null => {
    if (typeof raw !== 'object' || raw === null) throw new Error('topics-request-invalid')
    const { profileId } = raw as { profileId?: unknown }
    return controller.state({ profileId: requiredId(profileId, 'profile-id-invalid') })
  })
}
