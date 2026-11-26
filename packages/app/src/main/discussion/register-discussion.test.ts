import {
  IPC,
  type DiscussionMessage,
  type DiscussionState,
  type Document,
  type DocumentVersion,
  type ProfileSettings
} from '@sema/shared'
import { describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, raw: unknown) => unknown>()
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, raw: unknown) => unknown) => {
      electron.handlers.set(channel, handler)
    }
  },
  BrowserWindow: { getAllWindows: () => [] }
}))

import type { DiscussionProvider } from './provider'
import { registerDiscussionIpc } from './register-discussion'

const profile: ProfileSettings = {
  schemaVersion: 1,
  id: 'p1',
  name: '林',
  l1: 'zh-Hans',
  targetLanguage: 'en',
  uiLanguage: 'zh-Hans',
  level: { framework: 'cefr', level: 'B1' },
  scenarios: []
}

const issue = {
  id: 'i1',
  quote: 'go',
  start: 15,
  end: 17,
  category: '时态',
  suggestedFix: 'went',
  explanationL1: '上周末的事用过去时。'
}

function version(messages: DiscussionMessage[] = []): DocumentVersion {
  return {
    id: 'v1',
    documentId: 'd1',
    reviewedAt: '2026-11-21T08:00:00.000Z',
    text: 'Last weekend I go to a coffee shop.',
    issues: [issue],
    summaryL1: '整体清楚。',
    estimatedLevel: { framework: 'cefr', level: 'B1' },
    wordCount: 7,
    model: 'mock-model',
    elapsedMs: 1000,
    ...(messages.length > 0 ? { discussions: { i1: { messages } } } : {})
  }
}

function fakeDocumentStore(initialMessages: DiscussionMessage[] = []): {
  messages: DiscussionMessage[]
  store: {
    get: () => Promise<Document>
    appendDiscussionMessage: (
      profileId: string,
      documentId: string,
      documentVersionId: string,
      issueId: string,
      message: DiscussionMessage
    ) => Promise<{ document: Document; version: DocumentVersion }>
  }
} {
  const messages = [...initialMessages]
  return {
    messages,
    store: {
      get: () =>
        Promise.resolve({
          schemaVersion: 1,
          id: 'd1',
          meta: {
            title: 'Coffee',
            kind: 'free',
            targetWords: 20,
            unit: 'word',
            createdAt: '2026-11-21T08:00:00.000Z',
            updatedAt: '2026-11-21T08:00:00.000Z'
          },
          working: { type: 'doc', content: [{ type: 'paragraph' }] },
          versions: [version(messages)]
        }),
      appendDiscussionMessage: (_profileId, _documentId, _documentVersionId, _issueId, message) => {
        messages.push(message)
        const nextVersion = version(messages)
        return Promise.resolve({
          version: nextVersion,
          document: {
            schemaVersion: 1,
            id: 'd1',
            meta: {
              title: 'Coffee',
              kind: 'free',
              targetWords: 20,
              unit: 'word',
              createdAt: '2026-11-21T08:00:00.000Z',
              updatedAt: '2026-11-21T08:00:00.000Z'
            },
            working: { type: 'doc', content: [{ type: 'paragraph' }] },
            versions: [nextVersion]
          }
        })
      }
    }
  }
}

function register(
  documents: ReturnType<typeof fakeDocumentStore>,
  stream: DiscussionProvider['stream']
): void {
  registerDiscussionIpc({
    profileStore: {
      list: () => Promise.resolve({ activeId: profile.id, profiles: [profile], warnings: [] })
    } as never,
    connectionStore: {
      load: () =>
        Promise.resolve({
          connection: {
            name: 'Mock',
            baseUrl: 'https://api.example.com',
            resolvedBaseUrl: null,
            modelId: 'mock-model',
            credentialId: 'cred-1',
            verifiedAt: null
          },
          warnings: []
        }),
      save: () => Promise.resolve()
    },
    secretStore: { read: () => Promise.resolve('sk-key') } as never,
    documentStore: documents.store as never,
    logWriter: { writeCall: () => Promise.resolve(), writeError: () => Promise.resolve() } as never,
    broadcastConnection: () => undefined,
    createProvider: () => ({ stream }),
    now: () => '2026-11-21T08:10:00.000Z',
    newMessageId: () => `m${documents.messages.length + 1}`
  })
}

async function start(question?: string): Promise<DiscussionState> {
  const handler = electron.handlers.get(IPC.discussionStart)!
  return (await handler(
    {},
    {
      profileId: profile.id,
      documentId: 'd1',
      documentVersionId: 'v1',
      issueId: 'i1',
      ...(question !== undefined ? { question } : {})
    }
  )) as DiscussionState
}

describe('discussion IPC', () => {
  it('persists the question before the request and retries without duplicating it', async () => {
    const documents = fakeDocumentStore()
    let calls = 0
    register(documents, () => {
      calls += 1
      if (calls === 1) return Promise.reject(new Error('temporary provider failure'))
      return Promise.resolve({ answerL1: '因为这是过去发生的事。' })
    })

    await start('为什么这里用 went？')
    await vi.waitFor(() => expect(documents.messages).toHaveLength(1))
    expect(documents.messages[0]).toMatchObject({
      role: 'user',
      text: '为什么这里用 went？'
    })

    // The first call failed; the saved user message is still the only one.
    await start()
    await vi.waitFor(() => expect(documents.messages).toHaveLength(2))
    expect(documents.messages.map((message) => message.role)).toEqual(['user', 'assistant'])
    expect(documents.messages[0]?.text).toBe('为什么这里用 went？')
    expect(documents.messages[1]?.text).toBe('因为这是过去发生的事。')
  })

  it('refuses a retry when the latest question already has an answer', async () => {
    const documents = fakeDocumentStore([
      {
        id: 'm1',
        role: 'user',
        text: '为什么？',
        createdAt: '2026-11-21T08:10:00.000Z'
      },
      {
        id: 'm2',
        role: 'assistant',
        text: '因为这是过去发生的事。',
        createdAt: '2026-11-21T08:11:00.000Z'
      }
    ])
    let calls = 0
    register(documents, () => {
      calls += 1
      return Promise.resolve({ answerL1: '不应该被调用。' })
    })

    const failed = await start()
    expect(failed.status).toBe('failed')
    expect(calls).toBe(0)
    expect(documents.messages).toHaveLength(2)
  })
})
