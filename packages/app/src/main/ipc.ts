import { app, BrowserWindow, ipcMain, safeStorage } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import {
  ConnectionDraftSchema,
  DocumentCreateDraftSchema,
  DocumentFromTopicDraftSchema,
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
import { probeModels, type FetchLike } from './connection/probe'
import {
  ConnectionSaveError,
  fingerprintHeaders,
  fingerprintSecret,
  saveConnection,
  type ProbeEvidence
} from './connection/save'
import { createSafeStorageSecretStore, type SafeStorageAdapter } from './connection/secret-store'
import { applyRunVerification, applyVerification } from './connection/verify'
import { createDocumentStore } from './documents/document-store'
import { createDrillService } from './drills/drill-service'
import { createDrillStore } from './drills/drill-store'
import { createDrillProvider } from './drills/provider'
import { registerDrillsIpc } from './drills/register-drills'
import { registerFeedbackIpc } from './feedback/register-feedback'
import { createJournalDecisions } from './journal/journal-decisions'
import { createJournalReader } from './journal/journal-reader'
import { createJournalStore } from './journal/journal-store'
import { registerJournalIpc } from './journal/register-journal'
import { createLogWriter } from './logging/log-writer'
import { probeLogRecord } from './logging/probe-log'
import { registerLogsIpc } from './logging/register-logs'
import { createProfileStore } from './profile/profile-store'
import { registerSecondOpinionIpc } from './second-opinion/register-second-opinion'
import { registerTopicsIpc } from './topics/register-topics'

/** Keeps the rail dot and Settings in sync after a user-initiated change. */
function broadcastConnection(view: ConnectionView): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.connectionChanged, view)
  }
}

/** `已准备 n / N`: the drill range follows one generation run's states. */
function broadcastDrillGeneration(state: DrillGenerationState): void {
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
export function registerIpc(): void {
  const userData = app.getPath('userData')
  const connectionStore = createConnectionStore(join(userData, 'connections.json'))
  const secretStore = createSafeStorageSecretStore(
    join(userData, 'connection-secrets.json'),
    createAdapter()
  )
  const profileStore = createProfileStore(
    join(userData, 'profiles'),
    join(userData, 'profiles.json')
  )
  const documentStore = createDocumentStore(join(userData, 'profiles'))
  const journalStore = createJournalStore(join(userData, 'profiles'))
  const drillStore = createDrillStore(join(userData, 'profiles'))
  const journalReader = createJournalReader({
    journal: journalStore,
    documents: documentStore,
    profiles: profileStore,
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
    const { connection } = await connectionStore.load()
    if (!connection) return null
    const hasKey = (await secretStore.read(connection.credentialId)) !== null
    return toConnectionView(connection, hasKey)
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
      const hasKey = (await secretStore.read(record.credentialId)) !== null
      const view = toConnectionView(record, hasKey)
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

  ipcMain.handle(IPC.connectionVerify, async (): Promise<ConnectionVerifyResult> => {
    const { connection } = await connectionStore.load()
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

    const hasKey = (await secretStore.read(update.record.credentialId)) !== null
    const view = toConnectionView(update.record, hasKey)
    broadcastConnection(view)
    return { connection: view, probe }
  })

  ipcMain.handle(IPC.profileList, async (): Promise<ProfileList> => {
    const { activeId, profiles } = await profileStore.list()
    // Warnings stay in main's log; the renderer only needs the usable list.
    return { activeId, profiles }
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
    return profileStore.update(id, changes)
  })

  function requiredId(raw: unknown, code: string): string {
    if (typeof raw !== 'string' || raw.length === 0) throw new Error(code)
    return raw
  }

  // Documents are always scoped to one profile; every call names it and the
  // store validates that the profile exists before touching a path.
  ipcMain.handle(
    IPC.documentsList,
    async (_event, rawProfileId: unknown): Promise<DocumentSummary[]> =>
      documentStore.list(requiredId(rawProfileId, 'profile-id-invalid'))
  )

  ipcMain.handle(IPC.documentsCreate, async (_event, raw: unknown): Promise<Document> => {
    if (typeof raw !== 'object' || raw === null) throw new Error('document-draft-invalid')
    const { profileId, draft } = raw as { profileId?: unknown; draft?: unknown }
    return documentStore.create(
      requiredId(profileId, 'profile-id-invalid'),
      DocumentCreateDraftSchema.parse(draft)
    )
  })

  ipcMain.handle(
    IPC.documentsOpenOrCreateFromTopic,
    async (_event, raw: unknown): Promise<Document> => {
      if (typeof raw !== 'object' || raw === null) throw new Error('document-draft-invalid')
      const { profileId, draft } = raw as { profileId?: unknown; draft?: unknown }
      return documentStore.openOrCreateFromTopic(
        requiredId(profileId, 'profile-id-invalid'),
        DocumentFromTopicDraftSchema.parse(draft)
      )
    }
  )

  ipcMain.handle(IPC.documentsGet, async (_event, raw: unknown): Promise<Document> => {
    if (typeof raw !== 'object' || raw === null) throw new Error('document-request-invalid')
    const { profileId, documentId } = raw as { profileId?: unknown; documentId?: unknown }
    return documentStore.get(
      requiredId(profileId, 'profile-id-invalid'),
      requiredId(documentId, 'document-id-invalid')
    )
  })

  ipcMain.handle(IPC.documentsSaveWorking, async (_event, raw: unknown): Promise<Document> => {
    if (typeof raw !== 'object' || raw === null) throw new Error('document-request-invalid')
    const { profileId, documentId, working } = raw as {
      profileId?: unknown
      documentId?: unknown
      working?: unknown
    }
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

  const drillService = createDrillService({
    journal: journalStore,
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
    applyVerification: async (outcome, context) => {
      const { connection } = await connectionStore.load()
      if (!connection) return
      // A Settings save during the call must not be verified by the old snapshot.
      if (
        connection.credentialId !== context.connectionId ||
        connection.modelId !== context.modelId ||
        connection.baseUrl !== context.baseUrl
      ) {
        return
      }
      const currentKey = await secretStore.read(connection.credentialId)
      if (currentKey !== context.apiKey) return

      const update = applyRunVerification(connection, outcome, new Date().toISOString())
      if (!update.changed) return
      await connectionStore.save(update.record)
      const hasKey = (await secretStore.read(update.record.credentialId)) !== null
      broadcastConnection(toConnectionView(update.record, hasKey))
    },
    onGenerationChanged: broadcastDrillGeneration
  })
  registerDrillsIpc(drillService)

  registerTopicsIpc({
    connectionStore,
    secretStore,
    profileStore,
    documentStore,
    journalReader,
    logWriter,
    broadcastConnection
  })

  registerFeedbackIpc({
    connectionStore,
    secretStore,
    profileStore,
    documentStore,
    journalStore,
    logWriter,
    broadcastConnection
  })
}
