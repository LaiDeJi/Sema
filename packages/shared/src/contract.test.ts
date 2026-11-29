import { describe, expect, it } from 'vitest'
import { DocumentSchema, DocumentVersionSchema, type DocumentVersion } from './documents'
import { buildIssueJournalEvent, buildLevelJournalEvent, JournalEventSchema } from './journal'
import { buildFeedbackMessages } from './prompts'

/**
 * Cross-contract smoke: one settled review must be representable in the
 * document file, the journal union, and the prompt inputs without a shape
 * mismatch. Focused behavior lives in documents.test.ts, feedback.test.ts,
 * journal.test.ts, and prompts.test.ts.
 */
const version: DocumentVersion = DocumentVersionSchema.parse({
  id: 'v1',
  documentId: 'd1',
  reviewedAt: '2026-11-21T08:10:00.000Z',
  text: 'Last weekend I go to a coffee shop. Then I stayed home.',
  issues: [
    {
      id: 'i1',
      quote: 'go',
      start: 15,
      end: 17,
      category: '时态',
      suggestedFix: 'went',
      explanationL1: '上周末的事用过去时。'
    }
  ],
  summaryL1: '整体清楚，问题集中在过去时。',
  estimatedLevel: { framework: 'cefr', level: 'B1' },
  wordCount: 10,
  model: 'deepseek-chat',
  elapsedMs: 4200
})

describe('settled review contract', () => {
  it('stores the flat version on the document file', () => {
    const document = DocumentSchema.parse({
      schemaVersion: 1,
      id: 'd1',
      meta: {
        title: 'A Late Latte',
        kind: 'free',
        targetWords: 100,
        unit: 'word',
        createdAt: '2026-11-21T08:00:00.000Z',
        updatedAt: '2026-11-21T08:10:00.000Z'
      },
      working: { type: 'doc', content: [{ type: 'paragraph' }] },
      versions: [version]
    })
    expect(document.versions).toHaveLength(1)
    expect(document.versions[0]?.text).toBe(version.text)
  })

  it('files an issue event whose snapshot slices back to the issue', () => {
    const event = JournalEventSchema.parse(
      buildIssueJournalEvent({
        id: 'evt-1',
        profileId: 'p1',
        documentId: 'd1',
        documentVersionId: version.id,
        documentTitle: 'A Late Latte',
        documentKind: 'free',
        filedAt: '2026-11-21T08:10:01.000Z',
        text: version.text,
        issue: version.issues[0]!
      })
    )
    if (event.kind !== 'issue') throw new Error('expected issue')
    expect(event.sentence).toBe('Last weekend I go to a coffee shop.')
    expect(version.text.slice(event.sentenceStart, event.sentenceEnd)).toBe(event.sentence)
    expect(event.sentence.slice(event.targetStart, event.targetEnd)).toBe('go')
  })

  it('files one level event carrying the framework-qualified estimate', () => {
    const event = JournalEventSchema.parse(
      buildLevelJournalEvent({
        id: 'evt-2',
        profileId: 'p1',
        documentId: 'd1',
        documentVersionId: version.id,
        filedAt: '2026-11-21T08:10:01.000Z',
        framework: version.estimatedLevel!.framework,
        level: version.estimatedLevel!.level
      })
    )
    expect(event.kind).toBe('level')
  })

  it('builds a prompt over the same immutable text and profile level', () => {
    const { system, prompt } = buildFeedbackMessages({
      text: version.text,
      l1: '简体中文',
      targetLanguage: 'en',
      level: version.estimatedLevel!,
      scenarios: ['daily']
    })
    expect(prompt).toContain(version.text)
    expect(system).toContain('CEFR B1')
  })
})
