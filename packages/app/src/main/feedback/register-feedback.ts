import { BrowserWindow, ipcMain } from 'electron'
import { randomUUID } from 'node:crypto'
import {
  IPC,
  ReviewModeSchema,
  buildFeedbackMessages,
  buildImprovementMessages,
  buildRevisionFeedbackMessages,
  countWritingUnits,
  extractTextFromTipTap,
  normalizeImprovementReason,
  type ConnectionView,
  type JournalEvent,
  type JournalSeenCounts,
  type ReviewMode,
  type RunState
} from '@sema/shared'
import { connectionRunConfiguration } from '../connection/run-config'
import type { ConnectionStore } from '../connection/connections-store'
import type { SecretStore } from '../connection/save'
import type { DocumentStore } from '../documents/document-store'
import type { JournalStore } from '../journal/journal-store'
import type { LogWriter } from '../logging/log-writer'
import type { ProfileStore } from '../profile/profile-store'
import { objectBody, requiredId } from '../ipc-args'
import { createRunVerifier } from '../llm/verification'
import { observeRun } from '../runs/activity'
import {
  createFeedbackProvider,
  createImprovementProvider,
  createRevisionProvider
} from './provider'
import {
  createFeedbackRunController,
  type FeedbackRunSnapshot,
  type RunStartInput
} from './run-controller'
import { planCorrectnessReview } from './selection'
import { settleFeedbackRun, settleImprovementRun } from './settle'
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
  /** Upgrade reconciliation before the report's seen counts. */
  reconcile?: (profileId: string) => Promise<{ events: JournalEvent[] }>
  logWriter: LogWriter
  broadcastConnection: (view: ConnectionView) => void
}

function requestIds(raw: unknown): { profileId: string; documentId: string } {
  const { profileId, documentId } = objectBody(raw, 'feedback-request-invalid')
  return {
    profileId: requiredId(profileId, 'profile-id-invalid'),
    documentId: requiredId(documentId, 'document-id-invalid')
  }
}

function startRequest(raw: unknown): RunStartInput {
  const body = objectBody(raw, 'feedback-request-invalid')
  const mode = ReviewModeSchema.parse(body.mode ?? 'correctness') satisfies ReviewMode
  if (body.reason !== undefined && typeof body.reason !== 'string') {
    throw new Error('feedback-request-invalid')
  }
  // Guidance is any language and never language-checked; only trim/cap it.
  const reason = mode === 'improvement' ? normalizeImprovementReason(body.reason) : undefined
  return {
    profileId: requiredId(body.profileId, 'profile-id-invalid'),
    documentId: requiredId(body.documentId, 'document-id-invalid'),
    mode,
    ...(reason !== undefined ? { reason } : {})
  }
}

function broadcastRun(state: RunState): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.feedbackChanged, state)
  }
}

export function registerFeedbackIpc(deps: FeedbackIpcDeps): void {
  const applyVerification = createRunVerifier({
    connectionStore: deps.connectionStore,
    secretStore: deps.secretStore,
    broadcastConnection: deps.broadcastConnection
  })
  const controller = createFeedbackRunController({
    loadSnapshot: async ({
      profileId,
      documentId,
      mode = 'correctness',
      reason
    }): Promise<FeedbackRunSnapshot> => {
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
      if (wordCount < document.meta.targetWords) throw new Error('document-below-minimum')

      const scenarios = profile.scenarios.map((scenario) =>
        scenario.kind === 'preset' ? scenario.id : scenario.text
      )
      const language = {
        l1: profile.l1,
        targetLanguage: profile.targetLanguage,
        ...(profile.targetVariety !== undefined ? { targetVariety: profile.targetVariety } : {}),
        level: profile.level,
        scenarios
      }

      const correctnessPlan =
        mode === 'correctness' ? planCorrectnessReview(document.versions, text) : null
      const prior =
        correctnessPlan?.action === 'revision'
          ? {
              versionId: correctnessPlan.previous.id,
              text: correctnessPlan.previous.text,
              issues: correctnessPlan.previous.issues
            }
          : undefined

      const messages =
        mode === 'improvement'
          ? buildImprovementMessages({
              text,
              ...language,
              unit: document.meta.unit,
              targetWords: document.meta.targetWords,
              ...(reason !== undefined ? { reason } : {}),
              ...(document.meta.topic !== undefined
                ? { topicPrompt: document.meta.topic.prompt }
                : {})
            })
          : prior
            ? buildRevisionFeedbackMessages({
                text,
                ...language,
                targetWords: document.meta.targetWords,
                unit: document.meta.unit,
                priorIssues: prior.issues,
                previousText: prior.text
              })
            : buildFeedbackMessages({
                text,
                ...language,
                targetWords: document.meta.targetWords,
                unit: document.meta.unit
              })

      // Model and effort are one app-wide default from Settings. Reading the
      // saved connection at run start means every draft uses the current values;
      // the settled version records them as its own provenance.
      const { modelId, effort, providerOptions } = connectionRunConfiguration(connection)
      const providerSnapshot = {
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
      }

      return {
        profileId,
        documentId,
        documentTitle: document.meta.title,
        documentKind: document.meta.kind,
        mode,
        ...(reason !== undefined ? { reason } : {}),
        ...(prior !== undefined ? { prior } : {}),
        text,
        wordCount,
        unit: document.meta.unit,
        framework: profile.level.framework,
        level: profile.level,
        modelId,
        ...(effort !== undefined ? { effort } : {}),
        apiKey,
        connectionId: connection.credentialId,
        endpointHost: new URL(connection.resolvedBaseUrl ?? connection.baseUrl).host,
        baseUrl: connection.baseUrl,
        prompt: messages,
        promptVersion: messages.version,
        provider:
          mode === 'improvement'
            ? createImprovementProvider(providerSnapshot)
            : prior
              ? createRevisionProvider(providerSnapshot)
              : createFeedbackProvider(providerSnapshot)
      }
    },

    settle: (input) => {
      if (input.mode === 'improvement') {
        return settleImprovementRun(
          {
            profileId: input.snapshot.profileId,
            documentId: input.snapshot.documentId,
            text: input.snapshot.text,
            wordCount: input.snapshot.wordCount,
            unit: input.snapshot.unit,
            modelId: input.snapshot.modelId,
            ...(input.snapshot.effort !== undefined ? { effort: input.snapshot.effort } : {}),
            goalLevel: input.snapshot.level,
            improvement: input.improvement,
            ...(input.reason !== undefined ? { reason: input.reason } : {}),
            ...(input.notesWithheld !== undefined ? { notesWithheld: input.notesWithheld } : {}),
            elapsedMs: input.elapsedMs
          },
          { documents: deps.documentStore }
        )
      }

      return settleFeedbackRun(
        {
          profileId: input.snapshot.profileId,
          documentId: input.snapshot.documentId,
          documentTitle: input.snapshot.documentTitle,
          documentKind: input.snapshot.documentKind,
          text: input.snapshot.text,
          wordCount: input.snapshot.wordCount,
          framework: input.snapshot.framework,
          modelId: input.snapshot.modelId,
          ...(input.snapshot.effort !== undefined ? { effort: input.snapshot.effort } : {}),
          feedback: input.feedback,
          reviewKind: input.reviewKind,
          ...(input.snapshot.prior !== undefined
            ? { revisionOf: input.snapshot.prior.versionId }
            : {}),
          resolvedIssues: input.resolvedIssues,
          elapsedMs: input.elapsedMs
        },
        {
          documents: deps.documentStore,
          journal: deps.journalStore,
          newEventId: () => randomUUID(),
          now: () => new Date().toISOString()
        }
      )
    },

    log: async (record) => {
      await deps.logWriter.writeCall(record)
      if (record.failureKind !== null) await deps.logWriter.writeError(record)
    },

    applyVerification,

    onChanged: (state) => observeRun('feedback', state, broadcastRun)
  })

  ipcMain.handle(IPC.feedbackStart, async (_event, raw: unknown) => {
    const input = startRequest(raw)
    const document = await deps.documentStore.get(input.profileId, input.documentId)
    const text = extractTextFromTipTap(document.working)
    const count = countWritingUnits(text, document.meta.unit)
    if (count < document.meta.targetWords) throw new Error('document-below-minimum')

    if (input.mode === 'correctness') {
      const plan = planCorrectnessReview(document.versions, text)
      if (plan.action === 'reuse') {
        // Unchanged text shows the saved report and calls no model. This path
        // deliberately runs before the connection check so a saved report still
        // opens when the endpoint is not configured.
        return controller.reuse(input, {
          documentVersionId: plan.previous.id,
          issueCount: plan.previous.issues.length
        })
      }
    }

    const { connection } = await deps.connectionStore.load()
    if (!connection) throw new Error('connection-missing')
    return controller.start(input)
  })

  ipcMain.handle(IPC.feedbackCancel, async (_event, raw: unknown) => {
    const input = requestIds(raw)
    const runId = requiredId(objectBody(raw, 'feedback-request-invalid')['runId'], 'run-id-invalid')
    return controller.cancel({ ...input, runId })
  })

  ipcMain.handle(IPC.feedbackState, (_event, raw: unknown) => {
    return controller.state(requestIds(raw))
  })

  ipcMain.handle(
    IPC.journalSeenCounts,
    async (_event, raw: unknown): Promise<JournalSeenCounts> => {
      const { profileId, documentId, documentVersionId } = objectBody(
        raw,
        'journal-request-invalid'
      )
      return seenCountsForVersion({
        documents: deps.documentStore,
        journal: deps.journalStore,
        ...(deps.reconcile !== undefined ? { reconcile: deps.reconcile } : {}),
        profileId: requiredId(profileId, 'profile-id-invalid'),
        documentId: requiredId(documentId, 'document-id-invalid'),
        documentVersionId: requiredId(documentVersionId, 'document-version-id-invalid')
      })
    }
  )
}
