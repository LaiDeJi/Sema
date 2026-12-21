import { BrowserWindow, ipcMain } from 'electron'
import { randomUUID } from 'node:crypto'
import {
  DocumentTargetSchema,
  IPC,
  ModelAttemptSchema,
  TopicDocumentBlockSchema,
  buildModelAttemptNoteMessages,
  buildModelTextMessages,
  countWritingUnits,
  normalizeImprovementReason,
  targetUnit,
  type ConnectionView,
  type ModelText,
  type ModelTextAttemptNoteState,
  type ModelTextRunState,
  type TopicDocumentBlock
} from '@sema/shared'
import { connectionRunConfiguration } from '../connection/run-config'
import type { ConnectionStore } from '../connection/connections-store'
import type { SecretStore } from '../connection/save'
import type { LogWriter } from '../logging/log-writer'
import type { ProfileStore } from '../profile/profile-store'
import { objectBody, requiredId } from '../ipc-args'
import { createRunVerifier } from '../llm/verification'
import { observeRun } from '../runs/activity'
import {
  createModelAttemptNoteController,
  type ModelAttemptNoteSnapshot
} from './attempt-note-controller'
import type { ModelTextStore } from './model-store'
import { createModelAttemptNoteProvider, createModelTextProvider } from './provider'
import { createModelTextController } from './run-controller'

/**
 * Topic model-text wiring (ADR-0011). The renderer sends the profile id, the
 * topic snapshot, the target, and optional guidance; main reads the profile
 * and connection, builds the prompt from the topic alone (never a draft), owns
 * the run, and stores the settled model atomically. The attempt note resolves
 * the stored model by topic key and writes nothing.
 */
export interface ModelTextIpcDeps {
  profileStore: ProfileStore
  connectionStore: ConnectionStore
  secretStore: SecretStore
  modelStore: ModelTextStore
  logWriter: LogWriter
  broadcastConnection: (view: ConnectionView) => void
}

interface ModelTextStartInput {
  profileId: string
  topic: TopicDocumentBlock
  targetWords: number
  guidance?: string
}

function broadcastModelState(state: ModelTextRunState): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.modelTextChanged, state)
  }
}

function broadcastAttemptNoteState(state: ModelTextAttemptNoteState): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.modelTextAttemptNoteChanged, state)
  }
}

export function registerModelTextIpc(deps: ModelTextIpcDeps): void {
  const applyVerification = createRunVerifier({
    connectionStore: deps.connectionStore,
    secretStore: deps.secretStore,
    broadcastConnection: deps.broadcastConnection
  })
  const log = async (record: Parameters<LogWriter['writeCall']>[0]): Promise<void> => {
    await deps.logWriter.writeCall(record)
    if (record.failureKind !== null) await deps.logWriter.writeError(record)
  }

  async function profileFor(profileId: string) {
    const { profiles } = await deps.profileStore.list()
    const profile = profiles.find((entry) => entry.id === profileId)
    if (!profile) throw new Error('profile-not-found')
    return profile
  }

  function requireConnection(
    connection: Awaited<ReturnType<ConnectionStore['load']>>['connection']
  ) {
    if (!connection) throw new Error('connection-missing')
    return connection
  }

  const controller = createModelTextController({
    log,
    applyVerification: async (outcome, snapshot) => {
      await applyVerification(outcome, snapshot)
    },
    saveModel: async (snapshot, model: ModelText) => {
      await deps.modelStore.save(snapshot.profileId, model)
    },
    onChanged: (state) => observeRun('model-text', state, broadcastModelState)
  })

  const attemptNoteController = createModelAttemptNoteController({
    loadSnapshot: async (input): Promise<ModelAttemptNoteSnapshot> => {
      const profile = await profileFor(input.profileId)
      const stored = await deps.modelStore.load(input.profileId, input.topicKey)
      if (!stored) throw new Error('model-text-not-found')

      const { connection } = await deps.connectionStore.load()
      const record = requireConnection(connection)
      const apiKey = await deps.secretStore.read(record.credentialId)
      const { modelId, providerOptions } = connectionRunConfiguration(record)
      const messages = buildModelAttemptNoteMessages({
        l1: profile.l1,
        targetLanguage: profile.targetLanguage,
        ...(profile.targetVariety !== undefined ? { targetVariety: profile.targetVariety } : {}),
        level: stored.goalLevel,
        scenarios: profile.scenarios.map((scenario) =>
          scenario.kind === 'preset' ? scenario.id : scenario.text
        ),
        topicPrompt: stored.topic.prompt,
        modelText: stored.text,
        attempt: input.attempt
      })

      return {
        profileId: input.profileId,
        topicKey: input.topicKey,
        attemptUnits: countWritingUnits(input.attempt, stored.basis.unit),
        modelId,
        apiKey,
        connectionId: record.credentialId,
        endpointHost: new URL(record.resolvedBaseUrl ?? record.baseUrl).host,
        baseUrl: record.baseUrl,
        prompt: messages,
        provider: createModelAttemptNoteProvider({
          name: record.name,
          baseUrl: record.baseUrl,
          resolvedBaseUrl: record.resolvedBaseUrl,
          modelId,
          apiKey,
          runSessionId: randomUUID(),
          ...(record.headers !== undefined ? { headers: record.headers } : {}),
          ...(record.requestBody !== undefined ? { requestBody: record.requestBody } : {}),
          ...(providerOptions !== undefined ? { providerOptions } : {}),
          ...(record.quirks !== undefined ? { quirks: record.quirks } : {})
        })
      }
    },
    log,
    applyVerification: async (outcome, snapshot) => {
      await applyVerification(outcome, snapshot)
    },
    onChanged: (state) => observeRun('model-text', state, broadcastAttemptNoteState)
  })

  function startInput(raw: unknown): ModelTextStartInput {
    const body = objectBody(raw, 'model-text-request-invalid')
    const guidance = normalizeImprovementReason(
      typeof body.guidance === 'string' ? body.guidance : undefined
    )
    return {
      profileId: requiredId(body.profileId, 'profile-id-invalid'),
      topic: TopicDocumentBlockSchema.parse(body.topic),
      targetWords: DocumentTargetSchema.parse(body.targetWords),
      ...(guidance !== undefined ? { guidance } : {})
    }
  }

  ipcMain.handle(IPC.modelTextStart, async (_event, raw: unknown): Promise<ModelTextRunState> => {
    const input = startInput(raw)
    // A missing connection is blocked, not a failure (the topics pattern).
    const { connection } = await deps.connectionStore.load()
    if (!connection) throw new Error('connection-missing')
    return controller.start({
      profileId: input.profileId,
      topicKey: input.topic.key,
      loadSnapshot: async () => {
        const profile = await profileFor(input.profileId)
        const { connection: record } = await deps.connectionStore.load()
        const resolved = requireConnection(record)
        const apiKey = await deps.secretStore.read(resolved.credentialId)
        const { modelId, effort, providerOptions } = connectionRunConfiguration(resolved)
        const unit = targetUnit(profile.targetLanguage)
        const messages = buildModelTextMessages({
          l1: profile.l1,
          targetLanguage: profile.targetLanguage,
          ...(profile.targetVariety !== undefined ? { targetVariety: profile.targetVariety } : {}),
          level: profile.level,
          scenarios: profile.scenarios.map((scenario) =>
            scenario.kind === 'preset' ? scenario.id : scenario.text
          ),
          topicPrompt: input.topic.prompt,
          topicTitle: input.topic.title,
          unit,
          targetWords: input.targetWords,
          ...(input.guidance !== undefined ? { guidance: input.guidance } : {})
        })
        return {
          profileId: input.profileId,
          topicKey: input.topic.key,
          basis: {
            l1: profile.l1,
            targetLanguage: profile.targetLanguage,
            ...(profile.targetVariety !== undefined
              ? { targetVariety: profile.targetVariety }
              : {}),
            unit,
            targetWords: input.targetWords
          },
          topic: input.topic,
          goalLevel: profile.level,
          ...(input.guidance !== undefined ? { guidance: input.guidance } : {}),
          modelId,
          ...(effort !== undefined ? { effort } : {}),
          apiKey,
          connectionId: resolved.credentialId,
          endpointHost: new URL(resolved.resolvedBaseUrl ?? resolved.baseUrl).host,
          baseUrl: resolved.baseUrl,
          prompt: messages,
          provider: createModelTextProvider({
            name: resolved.name,
            baseUrl: resolved.baseUrl,
            resolvedBaseUrl: resolved.resolvedBaseUrl,
            modelId,
            apiKey,
            runSessionId: randomUUID(),
            ...(resolved.headers !== undefined ? { headers: resolved.headers } : {}),
            ...(resolved.requestBody !== undefined ? { requestBody: resolved.requestBody } : {}),
            ...(providerOptions !== undefined ? { providerOptions } : {}),
            ...(resolved.quirks !== undefined ? { quirks: resolved.quirks } : {})
          })
        }
      }
    })
  })

  ipcMain.handle(IPC.modelTextCancel, async (_event, raw: unknown): Promise<ModelTextRunState> => {
    const body = objectBody(raw, 'model-text-request-invalid')
    return controller.cancel({
      profileId: requiredId(body.profileId, 'profile-id-invalid'),
      topicKey: requiredId(body.topicKey, 'topic-key-invalid'),
      runId: requiredId(body.runId, 'run-id-invalid')
    })
  })

  ipcMain.handle(IPC.modelTextState, (_event, raw: unknown): ModelTextRunState | null => {
    const body = objectBody(raw, 'model-text-request-invalid')
    return controller.state({
      profileId: requiredId(body.profileId, 'profile-id-invalid'),
      topicKey: requiredId(body.topicKey, 'topic-key-invalid')
    })
  })

  ipcMain.handle(IPC.modelTextGet, async (_event, raw: unknown): Promise<ModelText | null> => {
    const body = objectBody(raw, 'model-text-request-invalid')
    const topic = TopicDocumentBlockSchema.parse(body.topic)
    return deps.modelStore.load(requiredId(body.profileId, 'profile-id-invalid'), topic.key)
  })

  ipcMain.handle(
    IPC.modelTextAttemptNote,
    async (_event, raw: unknown): Promise<ModelTextAttemptNoteState> => {
      const body = objectBody(raw, 'model-text-request-invalid')
      const attempt = ModelAttemptSchema.parse(body.attempt)
      // A missing connection is blocked, not a failure — the same pre-check
      // the generation start makes, so the note never settles as `invalid`.
      const { connection } = await deps.connectionStore.load()
      if (!connection) throw new Error('connection-missing')
      return attemptNoteController.start({
        profileId: requiredId(body.profileId, 'profile-id-invalid'),
        topicKey: requiredId(body.topicKey, 'topic-key-invalid'),
        attempt,
        runId: requiredId(body.runId, 'run-id-invalid')
      })
    }
  )

  ipcMain.handle(
    IPC.modelTextAttemptNoteCancel,
    async (_event, raw: unknown): Promise<ModelTextAttemptNoteState> => {
      const body = objectBody(raw, 'model-text-request-invalid')
      return attemptNoteController.cancel({ runId: requiredId(body.runId, 'run-id-invalid') })
    }
  )

  ipcMain.handle(
    IPC.modelTextAttemptNoteState,
    (_event, raw: unknown): ModelTextAttemptNoteState | null => {
      const body = objectBody(raw, 'model-text-request-invalid')
      return attemptNoteController.state(requiredId(body.runId, 'run-id-invalid'))
    }
  )
}
