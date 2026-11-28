import { BrowserWindow, ipcMain } from 'electron'
import { randomUUID } from 'node:crypto'
import {
  IPC,
  buildSecondOpinionMessages,
  type ConnectionView,
  type JournalIssueEvent,
  type SecondOpinionState
} from '@sema/shared'
import type { ConnectionStore } from '../connection/connections-store'
import type { SecretStore } from '../connection/save'
import type { JournalStore } from '../journal/journal-store'
import type { LogWriter } from '../logging/log-writer'
import type { ProfileStore } from '../profile/profile-store'
import { objectBody, requiredId } from '../ipc-args'
import { createRunVerifier } from '../llm/verification'
import { observeRun } from '../runs/activity'
import { createSecondOpinionProvider } from './provider'
import { createSecondOpinionController, type SecondOpinionSnapshot } from './run-controller'

/**
 * The second opinion's main-process wiring (#9, #25).
 *
 * The renderer names only the event id. Main resolves the active profile, reads
 * the event's stored sentence and span, that profile's L1, and the connection
 * record + key at run start, then owns the run. Nothing here writes a version, document, or journal event; the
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

function requestIds(raw: unknown): { eventId: string } {
  const { eventId } = objectBody(raw, 'second-opinion-request-invalid')
  return { eventId: requiredId(eventId, 'journal-event-id-invalid') }
}

function broadcastState(state: SecondOpinionState): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.journalSecondOpinionChanged, state)
  }
}

export function registerSecondOpinionIpc(deps: SecondOpinionIpcDeps): void {
  /** Main resolves the active profile once, at start; the payload has no id. */
  async function activeProfileId(): Promise<string> {
    const { activeId, profiles } = await deps.profileStore.list()
    if (!activeId || !profiles.some((entry) => entry.id === activeId)) {
      throw new Error('profile-not-found')
    }
    return activeId
  }

  const controller = createSecondOpinionController({
    loadSnapshot: async ({ eventId, profileId }): Promise<SecondOpinionSnapshot> => {
      const { profiles } = await deps.profileStore.list()
      const profile = profiles.find((entry) => entry.id === profileId)
      if (!profile) throw new Error('profile-not-found')

      // The event must belong to the profile resolved at run start; no other
      // profile's row is addressable from this renderer.
      const { events } = await deps.journalStore.read(profile.id)
      const event = events.find(
        (entry): entry is JournalIssueEvent =>
          entry.kind === 'issue' && entry.id === eventId && entry.profileId === profile.id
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
        profileId: profile.id,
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

    log: async (record) => {
      await deps.logWriter.writeCall(record)
      if (record.failureKind !== null) await deps.logWriter.writeError(record)
    },

    applyVerification: createRunVerifier({
      connectionStore: deps.connectionStore,
      secretStore: deps.secretStore,
      broadcastConnection: deps.broadcastConnection
    }),

    onChanged: (state) => observeRun('second-opinion', state, broadcastState)
  })

  ipcMain.handle(IPC.journalSecondOpinion, async (_event, raw: unknown) => {
    const request = requestIds(raw)
    return controller.start({ ...request, profileId: await activeProfileId() })
  })

  ipcMain.handle(IPC.journalSecondOpinionCancel, async (_event, raw: unknown) => {
    const request = requestIds(raw)
    const runId = requiredId(
      objectBody(raw, 'second-opinion-request-invalid')['runId'],
      'run-id-invalid'
    )
    return controller.cancel({ ...request, runId })
  })

  ipcMain.handle(IPC.journalSecondOpinionState, (_event, raw: unknown) => {
    return controller.state(requestIds(raw))
  })
}
