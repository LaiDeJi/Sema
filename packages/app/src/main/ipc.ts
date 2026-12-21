import { app, BrowserWindow, ipcMain, safeStorage } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import {
  AppearanceSchema,
  ConnectionCatalogRequestSchema,
  ConnectionDraftSchema,
  ConnectionModelsCacheRequestSchema,
  DocumentCreateDraftSchema,
  DocumentFromTopicDraftSchema,
  OwnTopicDraftSchema,
  IPC,
  ProbeRequestSchema,
  ProfileDraftSchema,
  ProfileUpdatePayloadSchema,
  TipTapDocumentSchema,
  isLocalOrigin,
  normalizeBaseUrl,
  originOf,
  toConnectionView,
  type AppInfo,
  type Appearance,
  type ConnectionCatalogResult,
  type ConnectionView,
  type ConnectionVerifyResult,
  type Document,
  type DocumentSummary,
  type DrillGenerationState,
  type JournalChanged,
  type ProbeResult,
  type ProfileList,
  type ProfileSettings
} from '@sema/shared'
import { createConnectionStore } from './connection/connections-store'
import { catalogRecordWithModels, syncConnectionCatalog } from './connection/catalog'
import { probeModels, type FetchLike } from './connection/probe'
import {
  ConnectionSaveError,
  fingerprintHeaders,
  fingerprintSecret,
  saveConnection,
  type ProbeEvidence
} from './connection/save'
import { createSafeStorageSecretStore, type SafeStorageAdapter } from './connection/secret-store'
import { upgradeConnectionRecord } from './connection/upgrade'
import { applyVerification } from './connection/verify'
import { createDocumentStore } from './documents/document-store'
import { createDrillService } from './drills/drill-service'
import { createDrillStore } from './drills/drill-store'
import { registerDiscussionIpc } from './discussion/register-discussion'
import { createDrillProvider } from './drills/provider'
import { broadcastDrillJudge, registerDrillsIpc } from './drills/register-drills'
import { registerFeedbackIpc } from './feedback/register-feedback'
import { createRunVerifier } from './llm/verification'
import { objectBody, requiredId } from './ipc-args'
import { createJournalDecisions } from './journal/journal-decisions'
import { createJournalReader } from './journal/journal-reader'
import { createJournalStore } from './journal/journal-store'
import { createJournalReconciler } from './journal/reconcile'
import { registerJournalIpc } from './journal/register-journal'
import { createKeyedQueue } from './keyed-queue'
import { createLogWriter } from './logging/log-writer'
import { probeLogRecord } from './logging/probe-log'
import { registerLogsIpc } from './logging/register-logs'
import type { ProfileStore } from './profile/profile-store'
import { applyAppearance } from './appearance'
import { runActivity } from './runs/activity'
import { registerSecondOpinionIpc } from './second-opinion/register-second-opinion'
import { registerShadowJudgeIpc } from './shadow/register-shadow-judge'
import { createModelTextStore } from './model-text/model-store'
import { registerModelTextIpc } from './model-text/register-model-text'
import { createTopicBatchStore } from './topics/batch-store'
import { registerTopicsIpc } from './topics/register-topics'

/** Keeps the rail dot and Settings in sync after a user-initiated change. */
function broadcastConnection(view: ConnectionView): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.connectionChanged, view)
  }
}

/** `已准备 n / N`: the drill range follows one generation run's states. */
function broadcastDrillGeneration(state: DrillGenerationState): void {
  runActivity.observe({ runId: state.runId, surface: 'drill-generation', status: state.status })
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.drillsChanged, state)
  }
}

/** The page header, band, list, and rail badge share this refresh signal. */
function broadcastJournal(change: JournalChanged): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.journalChanged, change)
  }
}

async function safeStorageAvailable(): Promise<boolean> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) return false
  if (process.platform === 'linux') {
    try {
      return safeStorage.getSelectedStorageBackend() !== 'basic_text'
    } catch {
      return false
    }
  }
  return true
}

function createAdapter(): SafeStorageAdapter {
  return {
    isAvailable: safeStorageAvailable,
    encryptString: (value) => safeStorage.encryptStringAsync(value),
    decryptString: async (value) => (await safeStorage.decryptStringAsync(value)).result
  }
}

/**
 * All privileged work is registered here. The renderer only ever sees
 * typed request/response shapes from packages/shared.
 */
export function registerIpc(profileStore: ProfileStore): void {
  const userData = app.getPath('userData')
  const connectionStore = createConnectionStore(join(userData, 'connections.json'))
  const secretStore = createSafeStorageSecretStore(
    join(userData, 'connection-secrets.json'),
    createAdapter()
  )
  /** The one renderer-safe projection; the secret itself stays in safeStorage. */
  async function viewOf(record: Parameters<typeof toConnectionView>[0]): Promise<ConnectionView> {
    const key = await secretStore.read(record.credentialId)
    return toConnectionView(record, key !== null)
  }
  const documentStore = createDocumentStore(join(userData, 'profiles'))
  const journalStore = createJournalStore(join(userData, 'profiles'))
  const journalReconciler = createJournalReconciler({
    journal: journalStore,
    documents: documentStore,
    newEventId: () => randomUUID()
  })
  const drillStore = createDrillStore(join(userData, 'profiles'))
  const topicBatchStore = createTopicBatchStore(join(userData, 'profiles'))
  /** Assigned once the topics IPC is registered below. */
  let topicsIpc: ReturnType<typeof registerTopicsIpc> | null = null
  const journalReader = createJournalReader({
    journal: journalStore,
    documents: documentStore,
    profiles: profileStore,
    reconcile: (profileId) => journalReconciler.reconcile(profileId),
    // `练过 n 次` counts rounds, not attempts (#28 reads the same records).
    practiceCounts: async ({ profileId }) => drillStore.practiceCounts(profileId)
  })
  const logsDir = join(userData, 'logs')
  const logWriter = createLogWriter({
    dir: logsDir,
    appVersion: app.getVersion()
  })
  registerLogsIpc({ logWriter, dir: logsDir })
  const fetchImpl: FetchLike = (url, init) => fetch(url, init)

  /** Evidence from the last successful probe, never a stamp on its own. */
  let lastProbe: ProbeEvidence | null = null

  /**
   * Settings save, verify, and a background catalog write all read-modify-write
   * the one record. One queue keeps the last write from resurrecting an older
   * snapshot (and its secret lifecycle decision).
   */
  const connectionQueue = createKeyedQueue()
  function serializeConnectionWrite<T>(task: () => Promise<T>): Promise<T> {
    return connectionQueue('connection', task)
  }

  /** One idempotent upgrade on every read/write path that needs the record. */
  function loadUpgradedConnection() {
    return upgradeConnectionRecord({
      loadRecord: async () => (await connectionStore.load()).connection,
      writeRecord: (record) => connectionStore.save(record),
      newCredentialVersion: () => randomUUID()
    })
  }

  // The installed app may carry a record saved before the generation token
  // existed; upgrade it once at startup as well as on every later read.
  void serializeConnectionWrite(loadUpgradedConnection).catch((error: unknown) => {
    console.warn('[sema] connection upgrade failed', error)
  })

  /** A failed probe writes one `surface: 'settings'` line; success writes none. */
  async function logProbeFailure(input: {
    result: ProbeResult
    baseUrl: string
    model: string
    elapsedMs: number
    providerMessage?: string | null
    secrets?: readonly string[]
  }): Promise<void> {
    const record = probeLogRecord(input)
    if (record) await logWriter.writeError(record)
  }

  ipcMain.handle(IPC.appInfo, (): AppInfo => ({
    version: app.getVersion(),
    platform: process.platform,
    electron: process.versions.electron
  }))

  ipcMain.handle(IPC.connectionGet, async (): Promise<ConnectionView | null> => {
    return serializeConnectionWrite(async () => {
      const { record } = await loadUpgradedConnection()
      if (!record) return null
      return viewOf(record)
    })
  })

  ipcMain.handle(IPC.connectionProbe, async (_event, raw: unknown): Promise<ProbeResult> => {
    const request = ProbeRequestSchema.parse(raw)
    const normalized = normalizeBaseUrl(request.baseUrl)
    if (!normalized.ok) {
      await logProbeFailure({
        result: { kind: 'invalid-url', reason: normalized.kind },
        baseUrl: request.baseUrl,
        model: '',
        elapsedMs: 0
      })
      return { kind: 'invalid-url', reason: normalized.kind }
    }
    const baseUrl = normalized.baseUrl

    let apiKey = request.apiKey?.trim() || undefined
    if (!apiKey && request.useStoredKey) {
      const { connection } = await connectionStore.load()
      // Only a credential whose origin matches may answer; the old secret is
      // never sent to a new origin.
      if (connection && originOf(connection.baseUrl) === originOf(baseUrl)) {
        apiKey = (await secretStore.read(connection.credentialId)) ?? undefined
      }
    }
    if (!apiKey && !isLocalOrigin(baseUrl)) {
      const result: ProbeResult = { kind: 'missing-key' }
      await logProbeFailure({ result, baseUrl, model: '', elapsedMs: 0 })
      return result
    }

    const started = Date.now()
    let providerMessage: string | null = null
    const result = await probeModels(
      { baseUrl, apiKey, headers: request.headers },
      { fetch: fetchImpl, onProviderMessage: (message) => (providerMessage = message) }
    )
    await logProbeFailure({
      result,
      baseUrl,
      model: '',
      elapsedMs: Date.now() - started,
      providerMessage,
      ...(apiKey !== undefined ? { secrets: [apiKey] } : {})
    })

    if (result.kind === 'ok') {
      lastProbe = {
        baseUrl,
        keyFingerprint: apiKey ? fingerprintSecret(apiKey) : null,
        headersFingerprint: fingerprintHeaders(request.headers),
        resolvedBaseUrl: result.resolvedBaseUrl,
        modelCount: result.models.length
      }
    } else {
      // A later failure is not evidence for a save; only a success is.
      lastProbe = null
    }

    return result
  })

  ipcMain.handle(IPC.connectionSave, async (_event, raw: unknown): Promise<ConnectionView> => {
    const draft = ConnectionDraftSchema.parse(raw)

    return serializeConnectionWrite(async () => {
      try {
        const record = await saveConnection(draft, {
          loadRecord: async () => (await connectionStore.load()).connection,
          writeRecord: (next) => connectionStore.save(next),
          secrets: secretStore,
          newCredentialId: () => randomUUID(),
          now: () => new Date().toISOString(),
          probeEvidence: (baseUrl) => (lastProbe?.baseUrl === baseUrl ? lastProbe : null)
        })

        lastProbe = null
        const view = await viewOf(record)
        broadcastConnection(view)
        return view
      } catch (error) {
        if (error instanceof ConnectionSaveError) {
          // The renderer maps this stable code back to its field and copy.
          throw new Error(error.code, { cause: error })
        }
        throw error
      }
    })
  })

  ipcMain.handle(
    IPC.connectionEnsureCatalog,
    async (_event, raw: unknown): Promise<ConnectionCatalogResult | null> => {
      const request = ConnectionCatalogRequestSchema.parse(raw ?? {})
      return serializeConnectionWrite(async () => {
        const upgraded = await loadUpgradedConnection()
        if (!upgraded.record) return null

        const result = await syncConnectionCatalog(
          upgraded.record,
          {
            writeRecord: (record) => connectionStore.save(record),
            secrets: secretStore,
            probe: async (record, apiKey) => {
              const baseUrl = record.resolvedBaseUrl ?? record.baseUrl
              const started = Date.now()
              let providerMessage: string | null = null
              const probe = await probeModels(
                {
                  baseUrl,
                  ...(apiKey !== null ? { apiKey } : {}),
                  ...(record.headers !== undefined ? { headers: record.headers } : {})
                },
                { fetch: fetchImpl, onProviderMessage: (message) => (providerMessage = message) }
              )
              await logProbeFailure({
                result: probe,
                baseUrl,
                model: record.modelId,
                elapsedMs: Date.now() - started,
                providerMessage,
                ...(apiKey !== null ? { secrets: [apiKey] } : {})
              })
              return probe
            }
          },
          { force: request.force }
        )

        const view = await viewOf(result.record)
        if (upgraded.upgraded || result.changed) broadcastConnection(view)
        return { connection: view, probe: result.probe }
      })
    }
  )

  ipcMain.handle(
    IPC.connectionCacheModels,
    async (_event, raw: unknown): Promise<ConnectionView | null> => {
      const request = ConnectionModelsCacheRequestSchema.parse(raw)
      return serializeConnectionWrite(async () => {
        const { record: connection } = await loadUpgradedConnection()
        if (!connection) return null

        const normalized = normalizeBaseUrl(request.baseUrl)
        if (!normalized.ok) return null
        // A probe for an endpoint or credential generation the connection no
        // longer targets is stale.
        if (
          normalized.baseUrl !== (connection.resolvedBaseUrl ?? connection.baseUrl) ||
          request.credentialVersion !== connection.credentialVersion
        ) {
          return null
        }

        const updated = catalogRecordWithModels(connection, request.models, request.modelEfforts)
        if (updated === null) return null
        const key = await secretStore.read(connection.credentialId)
        await connectionStore.save(updated)
        // Settings may be opened after a footer fetch; the App-level view must
        // carry the new catalog. A form already mounted keeps its draft.
        const view = toConnectionView(updated, key !== null)
        broadcastConnection(view)
        return view
      })
    }
  )

  ipcMain.handle(IPC.connectionVerify, (): Promise<ConnectionVerifyResult> => {
    return serializeConnectionWrite(async () => {
      const { record: connection } = await loadUpgradedConnection()
      if (!connection) throw new Error('connection-missing')

      const storedKey = await secretStore.read(connection.credentialId)
      // A remote origin cannot be verified without its key; report it without a
      // network call and leave the stored evidence untouched.
      const started = Date.now()
      let providerMessage: string | null = null
      const probe: ProbeResult =
        storedKey === null && !isLocalOrigin(connection.baseUrl)
          ? { kind: 'missing-key' }
          : await probeModels(
              {
                baseUrl: connection.baseUrl,
                ...(storedKey !== null ? { apiKey: storedKey } : {}),
                ...(connection.headers !== undefined ? { headers: connection.headers } : {})
              },
              { fetch: fetchImpl, onProviderMessage: (message) => (providerMessage = message) }
            )
      await logProbeFailure({
        result: probe,
        baseUrl: connection.baseUrl,
        model: connection.modelId,
        elapsedMs: Date.now() - started,
        providerMessage,
        ...(storedKey !== null ? { secrets: [storedKey] } : {})
      })

      const update = applyVerification(connection, probe, new Date().toISOString())
      if (update.changed) await connectionStore.save(update.record)

      const view = await viewOf(update.record)
      broadcastConnection(view)
      return { connection: view, probe }
    })
  })

  ipcMain.handle(IPC.profileList, async (): Promise<ProfileList> => {
    const { activeId, profiles, appearance } = await profileStore.list()
    // Warnings stay in main's log; the renderer only needs the usable list.
    return { activeId, profiles, appearance }
  })

  ipcMain.handle(IPC.profileCreate, async (_event, raw: unknown): Promise<ProfileSettings> => {
    const draft = ProfileDraftSchema.parse(raw)
    return profileStore.create(draft)
  })

  ipcMain.handle(IPC.profileSetActive, async (_event, raw: unknown): Promise<ProfileSettings> => {
    if (typeof raw !== 'string' || raw.length === 0) throw new Error('profile-id-invalid')
    return profileStore.setActive(raw)
  })

  ipcMain.handle(IPC.profileUpdate, async (_event, raw: unknown): Promise<ProfileSettings> => {
    // The strict payload turns `l1`, `targetLanguage`, or `provider` into an
    // error before the store reads a file.
    const { id, ...changes } = ProfileUpdatePayloadSchema.parse(raw)
    const updated = await profileStore.update(id, changes)
    // Settings already saved; a failed cache removal must not undo that save.
    await topicsIpc?.syncProfile(updated).catch((error: unknown) => {
      console.warn('[sema] topic batch was not invalidated after a profile update', error)
    })
    return updated
  })

  ipcMain.handle(IPC.appearanceSet, async (_event, raw: unknown): Promise<Appearance> => {
    const appearance = AppearanceSchema.parse(raw)
    const saved = await profileStore.setAppearance(appearance)
    applyAppearance(saved)
    return saved
  })

  // Documents are always scoped to one profile; every call names it and the
  // store validates that the profile exists before touching a path.
  ipcMain.handle(
    IPC.documentsList,
    async (_event, rawProfileId: unknown): Promise<DocumentSummary[]> =>
      documentStore.list(requiredId(rawProfileId, 'profile-id-invalid'))
  )

  ipcMain.handle(IPC.documentsCreate, async (_event, raw: unknown): Promise<Document> => {
    const body = objectBody(raw, 'document-draft-invalid')
    const { profileId, draft } = body
    return documentStore.create(
      requiredId(profileId, 'profile-id-invalid'),
      DocumentCreateDraftSchema.parse(draft)
    )
  })

  ipcMain.handle(
    IPC.documentsOpenOrCreateFromTopic,
    async (_event, raw: unknown): Promise<Document> => {
      const body = objectBody(raw, 'document-draft-invalid')
      const { profileId, draft } = body
      return documentStore.openOrCreateFromTopic(
        requiredId(profileId, 'profile-id-invalid'),
        DocumentFromTopicDraftSchema.parse(draft)
      )
    }
  )

  ipcMain.handle(
    IPC.documentsCreateFromOwnTopic,
    async (_event, raw: unknown): Promise<Document> => {
      const body = objectBody(raw, 'document-draft-invalid')
      const { profileId, draft } = body
      return documentStore.createFromOwnTopic(
        requiredId(profileId, 'profile-id-invalid'),
        OwnTopicDraftSchema.parse(draft)
      )
    }
  )

  ipcMain.handle(IPC.documentsGet, async (_event, raw: unknown): Promise<Document> => {
    const body = objectBody(raw, 'document-request-invalid')
    const { profileId, documentId } = body
    return documentStore.get(
      requiredId(profileId, 'profile-id-invalid'),
      requiredId(documentId, 'document-id-invalid')
    )
  })

  ipcMain.handle(IPC.documentsSaveWorking, async (_event, raw: unknown): Promise<Document> => {
    const body = objectBody(raw, 'document-request-invalid')
    const { profileId, documentId, working } = body
    return documentStore.saveWorking(
      requiredId(profileId, 'profile-id-invalid'),
      requiredId(documentId, 'document-id-invalid'),
      TipTapDocumentSchema.parse(working)
    )
  })

  registerJournalIpc({
    reader: journalReader,
    decisions: createJournalDecisions({ journal: journalStore }),
    onChanged: broadcastJournal
  })

  registerSecondOpinionIpc({
    profileStore,
    connectionStore,
    secretStore,
    journalStore,
    logWriter,
    broadcastConnection
  })

  registerModelTextIpc({
    profileStore,
    connectionStore,
    secretStore,
    modelStore: createModelTextStore(join(userData, 'profiles')),
    logWriter,
    broadcastConnection
  })

  registerShadowJudgeIpc({
    profileStore,
    connectionStore,
    secretStore,
    documentStore,
    logWriter,
    broadcastConnection
  })

  const verifyDrillRun = createRunVerifier({
    connectionStore,
    secretStore,
    broadcastConnection
  })
  const drillService = createDrillService({
    journal: journalStore,
    reconcile: (profileId) => journalReconciler.reconcile(profileId),
    drills: drillStore,
    loadContext: async (profileId) => {
      const { profiles } = await profileStore.list()
      const profile = profiles.find((entry) => entry.id === profileId)
      if (!profile) throw new Error('profile-not-found')

      // Snapshot the record and key at call start; a retry is a new call.
      const { connection } = await connectionStore.load()
      if (!connection) throw new Error('connection-missing')
      const apiKey = await secretStore.read(connection.credentialId)

      return {
        profile: {
          l1: profile.l1,
          targetLanguage: profile.targetLanguage,
          level: profile.level
        },
        provider: createDrillProvider({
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
        }),
        modelId: connection.modelId,
        apiKey,
        connectionId: connection.credentialId,
        endpointHost: new URL(connection.resolvedBaseUrl ?? connection.baseUrl).host,
        baseUrl: connection.baseUrl
      }
    },
    log: async (record) => {
      await logWriter.writeCall(record)
      if (record.failureKind !== null) await logWriter.writeError(record)
    },
    applyVerification: verifyDrillRun,
    onGenerationChanged: broadcastDrillGeneration,
    onJudgeChanged: broadcastDrillJudge
  })
  registerDrillsIpc(drillService)

  topicsIpc = registerTopicsIpc({
    connectionStore,
    secretStore,
    profileStore,
    documentStore,
    journalReader,
    logWriter,
    batchStore: topicBatchStore,
    broadcastConnection
  })

  registerFeedbackIpc({
    connectionStore,
    secretStore,
    profileStore,
    documentStore,
    journalStore,
    reconcile: (profileId) => journalReconciler.reconcile(profileId),
    logWriter,
    broadcastConnection
  })

  registerDiscussionIpc({
    connectionStore,
    secretStore,
    profileStore,
    documentStore,
    logWriter,
    broadcastConnection
  })
}
