import { BrowserWindow, ipcMain } from 'electron'
import { randomUUID } from 'node:crypto'
import {
  DISCUSSION_MESSAGE_MAX,
  IPC,
  buildIssueDiscussionMessages,
  canRetryDiscussion,
  discussionMessages,
  type ConnectionView,
  type DiscussionMessage,
  type DiscussionState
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
import { createDiscussionProvider } from './provider'
import { createDiscussionController, type DiscussionSnapshot } from './run-controller'

/**
 * Follow-up Q&A's main-process wiring (docs/design/feedback-studio.md).
 *
 * The renderer sends ids and, when asking, the question. Main resolves the
 * profile, document, immutable version, and issue; validates that the issue
 * belongs to that version; appends the learner's question before the request;
 * and appends the assistant answer only after a complete structured response.
 * No renderer file access and no direct LLM call ever crosses the bridge.
 */
export interface DiscussionIpcDeps {
  profileStore: ProfileStore
  connectionStore: ConnectionStore
  secretStore: SecretStore
  documentStore: DocumentStore
  logWriter: LogWriter
  broadcastConnection: (view: ConnectionView) => void
  /** Test seam; the real path uses the shared provider adapter. */
  createProvider?: typeof createDiscussionProvider
  now?: () => string
  newMessageId?: () => string
}

export function registerDiscussionIpc(deps: DiscussionIpcDeps): void {
  const now = deps.now ?? (() => new Date().toISOString())
  const newMessageId = deps.newMessageId ?? (() => randomUUID())
  const providerFactory = deps.createProvider ?? createDiscussionProvider

  const controller = createDiscussionController({
    loadSnapshot: async (input): Promise<DiscussionSnapshot> => {
      const { profiles } = await deps.profileStore.list()
      const profile = profiles.find((entry) => entry.id === input.profileId)
      if (!profile) throw new Error('profile-not-found')

      const document = await deps.documentStore.get(input.profileId, input.documentId)
      const version = document.versions.find((entry) => entry.id === input.documentVersionId)
      if (!version) throw new Error('document-version-not-found')
      const issue = version.issues.find((entry) => entry.id === input.issueId)
      if (!issue) throw new Error('issue-not-found')

      let messages = discussionMessages(version.discussions, input.issueId)
      let question: string
      if (input.question !== null) {
        const message: DiscussionMessage = {
          id: newMessageId(),
          role: 'user',
          text: input.question,
          createdAt: now()
        }
        // The learner's question is durable before any request leaves main.
        const appended = await deps.documentStore.appendDiscussionMessage(
          input.profileId,
          input.documentId,
          input.documentVersionId,
          input.issueId,
          message
        )
        messages = discussionMessages(appended.version.discussions, input.issueId)
        question = message.text
      } else {
        // Retry only the latest unanswered question; never append it again.
        if (!canRetryDiscussion(messages)) throw new Error('discussion-nothing-to-retry')
        question = messages.at(-1)!.text
      }

      const { connection } = await deps.connectionStore.load()
      if (!connection) throw new Error('connection-missing')
      const apiKey = await deps.secretStore.read(connection.credentialId)
      const { modelId, effort, providerOptions } = connectionRunConfiguration(connection)
      const prompt = buildIssueDiscussionMessages({
        text: version.text,
        category: issue.category,
        quote: issue.quote,
        suggestedFix: issue.suggestedFix,
        explanationL1: issue.explanationL1,
        l1: profile.l1,
        targetLanguage: profile.targetLanguage,
        level: profile.level,
        previousMessages: messages.slice(0, -1),
        question
      })

      return {
        profileId: input.profileId,
        documentId: input.documentId,
        documentVersionId: input.documentVersionId,
        issueId: input.issueId,
        question,
        modelId,
        ...(effort !== undefined ? { effort } : {}),
        apiKey,
        connectionId: connection.credentialId,
        endpointHost: new URL(connection.resolvedBaseUrl ?? connection.baseUrl).host,
        baseUrl: connection.baseUrl,
        prompt,
        provider: providerFactory({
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

    appendAnswer: async (snapshot, answerL1) => {
      const message: DiscussionMessage = {
        id: newMessageId(),
        role: 'assistant',
        text: answerL1,
        createdAt: now()
      }
      await deps.documentStore.appendDiscussionMessage(
        snapshot.profileId,
        snapshot.documentId,
        snapshot.documentVersionId,
        snapshot.issueId,
        message
      )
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

    onChanged: (state) => observeRun('discussion', state, broadcastDiscussion)
  })

  ipcMain.handle(IPC.discussionStart, async (_event, raw: unknown) => {
    const body = objectBody(raw, 'discussion-request-invalid')
    const ids = requestIds(body)
    const question = questionFrom(body['question'])
    return controller.start({ ...ids, question })
  })

  ipcMain.handle(IPC.discussionCancel, async (_event, raw: unknown) => {
    const body = objectBody(raw, 'discussion-request-invalid')
    return controller.cancel({
      ...requestIds(body),
      runId: requiredId(body['runId'], 'run-id-invalid')
    })
  })

  ipcMain.handle(IPC.discussionState, (_event, raw: unknown) => {
    return controller.state(requestIds(objectBody(raw, 'discussion-request-invalid')))
  })
}

function requestIds(body: Record<string, unknown>): {
  profileId: string
  documentId: string
  documentVersionId: string
  issueId: string
} {
  return {
    profileId: requiredId(body['profileId'], 'profile-id-invalid'),
    documentId: requiredId(body['documentId'], 'document-id-invalid'),
    documentVersionId: requiredId(body['documentVersionId'], 'document-version-id-invalid'),
    issueId: requiredId(body['issueId'], 'issue-id-invalid')
  }
}

function questionFrom(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') throw new Error('discussion-question-invalid')
  const question = value.trim()
  if (question.length === 0 || question.length > DISCUSSION_MESSAGE_MAX) {
    throw new Error('discussion-question-invalid')
  }
  return question
}

function broadcastDiscussion(state: DiscussionState): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.discussionChanged, state)
  }
}
