import { BrowserWindow, ipcMain } from 'electron'
import { randomUUID } from 'node:crypto'
import {
  IPC,
  ShadowAttemptSchema,
  assessImprovement,
  buildShadowJudgeMessages,
  countWritingUnits,
  type ConnectionView,
  type ShadowJudgeState
} from '@sema/shared'
import { connectionRunConfiguration } from '../connection/run-config'
import type { ConnectionStore } from '../connection/connections-store'
import type { SecretStore } from '../connection/save'
import type { DocumentStore } from '../documents/document-store'
import type { LogWriter } from '../logging/log-writer'
import type { ProfileStore } from '../profile/profile-store'
import { objectBody, requiredId } from '../ipc-args'
import { createRunVerifier } from '../llm/verification'
import { observeRun } from '../runs/activity'
import { createShadowJudgeProvider } from './provider'
import {
  createShadowJudgeController,
  type ShadowJudgeSnapshot,
  type ShadowJudgeStart
} from './run-controller'

/**
 * 自己写一遍's judgement wiring. The renderer sends ids, the attempt, and a
 * run id; main resolves the profile, the complete improvement version, the
 * connection, and the key, then owns the call. Nothing here writes a document,
 * version, journal event, or practice record.
 */
export interface ShadowJudgeIpcDeps {
  profileStore: ProfileStore
  connectionStore: ConnectionStore
  secretStore: SecretStore
  documentStore: DocumentStore
  logWriter: LogWriter
  broadcastConnection: (view: ConnectionView) => void
}

function startRequest(raw: unknown): ShadowJudgeStart {
  const body = objectBody(raw, 'shadow-judge-request-invalid')
  return {
    profileId: requiredId(body.profileId, 'profile-id-invalid'),
    documentId: requiredId(body.documentId, 'document-id-invalid'),
    documentVersionId: requiredId(body.documentVersionId, 'document-version-id-invalid'),
    attempt: ShadowAttemptSchema.parse(body.attempt),
    runId: requiredId(body.runId, 'run-id-invalid')
  }
}

function runIdRequest(raw: unknown): string {
  return requiredId(objectBody(raw, 'shadow-judge-request-invalid').runId, 'run-id-invalid')
}

function broadcastState(state: ShadowJudgeState): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.improvementShadowJudgeChanged, state)
  }
}

export function registerShadowJudgeIpc(deps: ShadowJudgeIpcDeps): void {
  const controller = createShadowJudgeController({
    loadSnapshot: async ({
      profileId,
      documentId,
      documentVersionId,
      attempt
    }): Promise<ShadowJudgeSnapshot> => {
      const { profiles } = await deps.profileStore.list()
      const profile = profiles.find((entry) => entry.id === profileId)
      if (!profile) throw new Error('profile-not-found')

      const document = await deps.documentStore.get(profileId, documentId)
      const version = document.versions.find((entry) => entry.id === documentVersionId)
      if (!version || version.mode !== 'improvement' || !version.improvement) {
        throw new Error('shadow-version-not-found')
      }

      // The activity is offered only for a complete exemplar; enforce the same
      // rule here so a renderer cannot judge against a legacy or broken model.
      const assessment = assessImprovement({
        sourceText: version.text,
        improvedText: version.improvement.text,
        notesL1: version.improvement.notesL1,
        unit: document.meta.unit
      })
      if (!assessment.complete || assessment.droppedNotes.length > 0) {
        throw new Error('shadow-version-not-complete')
      }

      const { connection } = await deps.connectionStore.load()
      if (!connection) throw new Error('connection-missing')
      const apiKey = await deps.secretStore.read(connection.credentialId)

      const messages = buildShadowJudgeMessages({
        l1: profile.l1,
        targetLanguage: profile.targetLanguage,
        ...(profile.targetVariety !== undefined ? { targetVariety: profile.targetVariety } : {}),
        level: version.improvement.goalLevel,
        scenarios: profile.scenarios.map((scenario) =>
          scenario.kind === 'preset' ? scenario.id : scenario.text
        ),
        originalText: version.text,
        exemplar: version.improvement.text,
        attempt
      })
      const { modelId, providerOptions } = connectionRunConfiguration(connection)

      return {
        profileId,
        documentId,
        documentVersionId,
        attemptUnits: countWritingUnits(attempt, document.meta.unit),
        modelId,
        apiKey,
        connectionId: connection.credentialId,
        endpointHost: new URL(connection.resolvedBaseUrl ?? connection.baseUrl).host,
        baseUrl: connection.baseUrl,
        prompt: messages,
        provider: createShadowJudgeProvider({
          name: connection.name,
          baseUrl: connection.baseUrl,
          resolvedBaseUrl: connection.resolvedBaseUrl,
          modelId,
          apiKey,
          runSessionId: randomUUID(),
          ...(connection.headers !== undefined ? { headers: connection.headers } : {}),
          ...(connection.requestBody !== undefined ? { requestBody: connection.requestBody } : {}),
          ...(providerOptions !== undefined ? { providerOptions } : {}),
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

    onChanged: (state) => observeRun('shadow-judge', state, broadcastState)
  })

  ipcMain.handle(IPC.improvementShadowJudge, async (_event, raw: unknown) => {
    return controller.start(startRequest(raw))
  })

  ipcMain.handle(IPC.improvementShadowJudgeCancel, async (_event, raw: unknown) => {
    return controller.cancel({ runId: runIdRequest(raw) })
  })

  ipcMain.handle(IPC.improvementShadowJudgeState, (_event, raw: unknown) => {
    return controller.state(runIdRequest(raw))
  })
}
