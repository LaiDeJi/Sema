import { BrowserWindow, ipcMain } from 'electron'
import { randomUUID } from 'node:crypto'
import {
  IPC,
  buildFeedbackMessages,
  countWritingUnits,
  extractTextFromTipTap,
  toConnectionView,
  type ConnectionView,
  type JournalSeenCounts,
  type RunState
} from '@sema/shared'
import { applyRunVerification } from '../connection/verify'
import type { ConnectionStore } from '../connection/connections-store'
import type { SecretStore } from '../connection/save'
import type { DocumentStore } from '../documents/document-store'
import type { JournalStore } from '../journal/journal-store'
import type { LogWriter } from '../logging/log-writer'
import type { ProfileStore } from '../profile/profile-store'
import { createFeedbackProvider } from './provider'
import { createFeedbackRunController, type FeedbackRunSnapshot } from './run-controller'
import { settleFeedbackRun } from './settle'
import { seenCountsForVersion } from '../journal/seen-counts'

/**
 * Wires the run engine to the studio's typed IPC. The renderer sends only
 * profile/document ids and a run id; main reads the document, profile, record,
 * and key, builds the prompt, and owns every write.
 */
export interface FeedbackIpcDeps {
  connectionStore: ConnectionStore
  secretStore: SecretStore
  profileStore: ProfileStore
  documentStore: DocumentStore
  journalStore: JournalStore
  logWriter: LogWriter
  broadcastConnection: (view: ConnectionView) => void
}

function requiredId(value: unknown, code: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new Error(code)
  return value
}

function requestIds(raw: unknown): { profileId: string; documentId: string } {
  if (typeof raw !== 'object' || raw === null) throw new Error('feedback-request-invalid')
  const { profileId, documentId } = raw as { profileId?: unknown; documentId?: unknown }
  return {
    profileId: requiredId(profileId, 'profile-id-invalid'),
    documentId: requiredId(documentId, 'document-id-invalid')
  }
}

function broadcastRun(state: RunState): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.feedbackChanged, state)
  }
}

export function registerFeedbackIpc(deps: FeedbackIpcDeps): void {
  const controller = createFeedbackRunController({
    loadSnapshot: async ({ profileId, documentId }): Promise<FeedbackRunSnapshot> => {
      const { profiles } = await deps.profileStore.list()
      const profile = profiles.find((entry) => entry.id === profileId)
      if (!profile) throw new Error('profile-not-found')

      const { connection } = await deps.connectionStore.load()
      if (!connection) throw new Error('connection-missing')

      // Snapshot the record and key once: an in-flight run is never retargeted.
      const apiKey = await deps.secretStore.read(connection.credentialId)
      const document = await deps.documentStore.get(profileId, documentId)
      const text = extractTextFromTipTap(document.working)
      const wordCount = countWritingUnits(text, document.meta.unit)
      if (wordCount < document.meta.targetWords) throw new Error('document-below-target')

      const messages = buildFeedbackMessages({
        text,
        l1: profile.l1,
        targetLanguage: profile.targetLanguage,
        level: profile.level,
        scenarios: profile.scenarios.map((scenario) =>
          scenario.kind === 'preset' ? scenario.id : scenario.text
        )
      })

      return {
        profileId,
        documentId,
        documentTitle: document.meta.title,
        documentKind: document.meta.kind,
        text,
        wordCount,
        framework: profile.level.framework,
        level: profile.level,
        modelId: connection.modelId,
        apiKey,
        connectionId: connection.credentialId,
        endpointHost: new URL(connection.resolvedBaseUrl ?? connection.baseUrl).host,
        baseUrl: connection.baseUrl,
        prompt: messages,
        provider: createFeedbackProvider({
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

    settle: (input) =>
      settleFeedbackRun(
        {
          profileId: input.snapshot.profileId,
          documentId: input.snapshot.documentId,
          documentTitle: input.snapshot.documentTitle,
          documentKind: input.snapshot.documentKind,
          text: input.snapshot.text,
          wordCount: input.snapshot.wordCount,
          framework: input.snapshot.framework,
          modelId: input.snapshot.modelId,
          feedback: input.feedback,
          elapsedMs: input.elapsedMs
        },
        {
          documents: deps.documentStore,
          journal: deps.journalStore,
          newEventId: () => randomUUID(),
          now: () => new Date().toISOString()
        }
      ),

    log: async (record) => {
      await deps.logWriter.writeCall(record)
      if (record.failureKind !== null) await deps.logWriter.writeError(record)
    },

    applyVerification: async (outcome, snapshot) => {
      const { connection } = await deps.connectionStore.load()
      if (!connection) return
      // A Settings save during the run must not be verified by the old snapshot.
      if (
        connection.credentialId !== snapshot.connectionId ||
        connection.modelId !== snapshot.modelId ||
        connection.baseUrl !== snapshot.baseUrl
      ) {
        return
      }
      // A same-origin key rotation keeps the credential id; the run used the
      // old key, so its evidence must not stamp the new one.
      const currentKey = await deps.secretStore.read(connection.credentialId)
      if (currentKey !== snapshot.apiKey) return

      const update = applyRunVerification(connection, outcome, new Date().toISOString())
      if (!update.changed) return
      await deps.connectionStore.save(update.record)
      const hasKey = (await deps.secretStore.read(update.record.credentialId)) !== null
      deps.broadcastConnection(toConnectionView(update.record, hasKey))
    },

    onChanged: (state) => broadcastRun(state)
  })

  ipcMain.handle(IPC.feedbackStart, async (_event, raw: unknown) => {
    const input = requestIds(raw)
    const { connection } = await deps.connectionStore.load()
    if (!connection) throw new Error('connection-missing')
    const document = await deps.documentStore.get(input.profileId, input.documentId)
    const count = countWritingUnits(extractTextFromTipTap(document.working), document.meta.unit)
    if (count < document.meta.targetWords) throw new Error('document-below-target')
    return controller.start(input)
  })

  ipcMain.handle(IPC.feedbackCancel, async (_event, raw: unknown) => {
    const input = requestIds(raw)
    if (typeof raw !== 'object' || raw === null) throw new Error('feedback-request-invalid')
    const runId = requiredId((raw as { runId?: unknown }).runId, 'run-id-invalid')
    return controller.cancel({ ...input, runId })
  })

  ipcMain.handle(IPC.feedbackState, (_event, raw: unknown) => {
    return controller.state(requestIds(raw))
  })

  ipcMain.handle(
    IPC.journalSeenCounts,
    async (_event, raw: unknown): Promise<JournalSeenCounts> => {
      if (typeof raw !== 'object' || raw === null) throw new Error('journal-request-invalid')
      const { profileId, documentId, documentVersionId } = raw as {
        profileId?: unknown
        documentId?: unknown
        documentVersionId?: unknown
      }
      return seenCountsForVersion({
        documents: deps.documentStore,
        journal: deps.journalStore,
        profileId: requiredId(profileId, 'profile-id-invalid'),
        documentId: requiredId(documentId, 'document-id-invalid'),
        documentVersionId: requiredId(documentVersionId, 'document-version-id-invalid')
      })
    }
  )
}
