import { BrowserWindow, ipcMain } from 'electron'
import {
  IPC,
  buildSecondOpinionMessages,
  toConnectionView,
  type ConnectionView,
  type JournalIssueEvent,
  type SecondOpinionState
} from '@sema/shared'
import { applyRunVerification } from '../connection/verify'
import type { ConnectionStore } from '../connection/connections-store'
import type { SecretStore } from '../connection/save'
import type { JournalStore } from '../journal/journal-store'
import type { LogWriter } from '../logging/log-writer'
import type { ProfileStore } from '../profile/profile-store'
import { createSecondOpinionProvider } from './provider'
import { createSecondOpinionController, type SecondOpinionSnapshot } from './run-controller'

/**
 * The second opinion's main-process wiring (#9, #25).
 *
 * The renderer names only the event. Main reads the event's stored sentence and
 * span, the profile's L1, and the connection record + key at run start, then
 * owns the run. Nothing here writes a version, document, or journal event; the
 * only side effect outside the log is the shared connection verification stamp.
 */
export interface SecondOpinionIpcDeps {
  profileStore: ProfileStore
  connectionStore: ConnectionStore
  secretStore: SecretStore
  journalStore: JournalStore
  logWriter: LogWriter
  broadcastConnection: (view: ConnectionView) => void
}

function requiredId(value: unknown, code: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new Error(code)
  return value
}

function requestIds(raw: unknown): { profileId: string; eventId: string } {
  if (typeof raw !== 'object' || raw === null) throw new Error('second-opinion-request-invalid')
  const { profileId, eventId } = raw as { profileId?: unknown; eventId?: unknown }
  return {
    profileId: requiredId(profileId, 'profile-id-invalid'),
    eventId: requiredId(eventId, 'journal-event-id-invalid')
  }
}

function broadcastState(state: SecondOpinionState): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.journalSecondOpinionChanged, state)
  }
}

export function registerSecondOpinionIpc(deps: SecondOpinionIpcDeps): void {
  const controller = createSecondOpinionController({
    loadSnapshot: async ({ profileId, eventId }): Promise<SecondOpinionSnapshot> => {
      const { profiles } = await deps.profileStore.list()
      const profile = profiles.find((entry) => entry.id === profileId)
      if (!profile) throw new Error('profile-not-found')

      const { events } = await deps.journalStore.read(profileId)
      const event = events.find(
        (entry): entry is JournalIssueEvent =>
          entry.kind === 'issue' && entry.id === eventId && entry.profileId === profileId
      )
      if (!event) throw new Error('journal-event-not-found')

      const { connection } = await deps.connectionStore.load()
      if (!connection) throw new Error('connection-missing')

      // Snapshot the record and key once. A retry is a new run and reads them
      // again, so fixing the key and retrying works without restarting the app.
      const apiKey = await deps.secretStore.read(connection.credentialId)
      const sentence = event.sentence
      const target = sentence.slice(event.targetStart, event.targetEnd)
      const messages = buildSecondOpinionMessages({
        sentence,
        target,
        l1: profile.l1
      })

      return {
        profileId,
        eventId,
        sentence,
        targetStart: event.targetStart,
        targetEnd: event.targetEnd,
        l1: profile.l1,
        modelId: connection.modelId,
        apiKey,
        connectionId: connection.credentialId,
        endpointHost: new URL(connection.resolvedBaseUrl ?? connection.baseUrl).host,
        baseUrl: connection.baseUrl,
        prompt: messages,
        provider: createSecondOpinionProvider({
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

    onChanged: broadcastState
  })

  ipcMain.handle(IPC.journalSecondOpinion, (_event, raw: unknown) => {
    return controller.start(requestIds(raw))
  })

  ipcMain.handle(IPC.journalSecondOpinionCancel, async (_event, raw: unknown) => {
    const request = requestIds(raw)
    if (typeof raw !== 'object' || raw === null) throw new Error('second-opinion-request-invalid')
    const runId = requiredId((raw as { runId?: unknown }).runId, 'run-id-invalid')
    return controller.cancel({ ...request, runId })
  })

  ipcMain.handle(IPC.journalSecondOpinionState, (_event, raw: unknown) => {
    return controller.state(requestIds(raw))
  })
}
